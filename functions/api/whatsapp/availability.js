// ED & DU — Endpoint da IA do WhatsApp (rota A): catálogo, disponibilidade,
// reserva e status. Contrato completo em docs/agenda-whatsapp-contrato.md.
//
// A IA pergunta ANTES de prometer qualquer horário. A agenda do Neon é a
// única autoridade; a resposta nunca traz dado pessoal de terceiros e
// nunca inventa "livre": sem Neon/token, erro honesto e a IA diz que vai
// confirmar. Reserva criada aqui NÃO é agendamento confirmado: entra como
// 'requested' aguardando aprovação do Carlos no app (descanso entre
// clientes e duração do procedimento já contabilizados). Toda resposta
// traz say_to_client: frase em português que a IA pode repetir palavra
// por palavra — "já confirmo", nunca "está agendado" antes da aprovação.
//
// Autenticação: token próprio WHATSAPP_IA_TOKEN (valor só no painel da
// Cloudflare), header 'x-whatsapp-ia-token' ou Authorization: Bearer,
// comparado em tempo constante. Sem token configurado: 503 honesto.
//
// GET  /api/whatsapp/availability?action=catalog
// GET  /api/whatsapp/availability?date=2026-12-15&professional_id=...&service_ids=id1,id2
// POST /api/whatsapp/availability { action:'catalog' }
// POST /api/whatsapp/availability { action:'availability', date, professional_id, service_ids }
// POST /api/whatsapp/availability { action:'reserve', date, time, professional_id,
//                                   service_ids, client_name, client_phone,
//                                   idempotency_key? }
// POST /api/whatsapp/availability { action:'status', reservation_id }

import { neon } from '@neondatabase/serverless';
import {
  agendaConfig, busyIntervals, dayWindow, epochToLocal, freeSlots,
  localToEpoch, nextFreeSlots, reservationState, serviceDuration
} from '../_lib/agenda-availability.js';
import {
  createReservation, findOrCreateClientByPhone, json, loadBusyRows,
  loadCatalog, loadProfessionals, loadServices
} from '../_lib/agenda-reservations.js';
import {
  SAY_FALLBACK, catalogPayload, expiryLocal, normalizeIdempotencyKey,
  reservationExpiry, sayAvailability, sayReserved, sayStatus, whatsappGate
} from '../_lib/whatsapp-contract.js';

function parseServiceIds(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return String(value || '').split(',').map(s => s.trim()).filter(Boolean);
}

function errorJson(error, message, status, extra = {}) {
  return json({ ok: false, error, message, say_to_client: SAY_FALLBACK, ...extra }, status);
}

async function catalog(sql, env) {
  const config = agendaConfig(env);
  const { professionals, services } = await loadCatalog(sql);
  return json(catalogPayload({ professionals, services, config }));
}

async function availability(sql, env, { date, professionalId, serviceIds }) {
  const config = agendaConfig(env);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
    return errorJson('INVALID_DATE', 'Informe a data no formato AAAA-MM-DD.', 400);
  }
  const professionals = await loadProfessionals(sql);
  const professional = professionalId
    ? professionals.find(p => String(p.id) === String(professionalId))
    : (professionals.length === 1 ? professionals[0] : null);
  if (!professional) {
    return errorJson('PROFESSIONAL_REQUIRED', 'Informe com qual profissional a cliente quer agendar.', 400, {
      professionals: professionals.map(p => ({ id: p.id, name: p.name }))
    });
  }
  const services = await loadServices(sql, serviceIds);
  if (serviceIds.length && services.length !== serviceIds.length) {
    return errorJson('SERVICE_NOT_FOUND', 'Algum serviço informado não existe no cadastro. Consulte action catalog.', 400);
  }
  const duration = serviceDuration(services, config);
  const window = dayWindow(date, config);
  const todayLocal = epochToLocal(Date.now()).date;
  const pastDate = date < todayLocal;
  // Janela larga para enxergar descansos de atendimentos vizinhos e as
  // próximas vagas quando o dia pedido está cheio/fechado/passado.
  const anchor = window ? window.start : localToEpoch(date, '12:00');
  const { appointments, blocks } = await loadBusyRows(sql, {
    professionalId: professional.id,
    fromMs: anchor - 24 * 3600_000,
    toMs: anchor + 15 * 24 * 3600_000
  });
  const busy = busyIntervals({ appointments, blocks, restMinutes: config.restMinutes });
  const alternativesFrom = pastDate
    ? todayLocal
    : epochToLocal(anchor + 24 * 3600_000).date;
  const alternatives = () => {
    const busyByDate = {};
    for (let offset = 0; offset <= 14; offset++) {
      busyByDate[epochToLocal(localToEpoch(alternativesFrom, '12:00') + offset * 24 * 3600_000).date] = busy;
    }
    return nextFreeSlots({
      fromDateStr: alternativesFrom,
      durationMinutes: duration.minutes, busyByDate, config, limit: 6
    }).map(startMs => {
      const local = epochToLocal(startMs);
      return { date: local.date, time: local.time, starts_at: new Date(startMs).toISOString() };
    });
  };

  if (!window || pastDate) {
    const alts = alternatives();
    return json({
      ok: true, open: false, date,
      professional: { id: professional.id, name: professional.name },
      duration_minutes: duration.minutes, duration_estimated: duration.estimated,
      rest_minutes: config.restMinutes, slots: [], alternatives: alts,
      message: pastDate
        ? 'Essa data já passou. Ofereça as alternativas reais.'
        : 'O salão não abre nesse dia. Ofereça as alternativas reais.',
      say_to_client: pastDate
        ? sayAvailability({ date, slots: [], alternatives: alts, open: true })
        : sayAvailability({ date, slots: [], alternatives: alts, open: false })
    });
  }
  const { slots } = freeSlots({ dateStr: date, durationMinutes: duration.minutes, busy, config });
  const slotList = slots.map(startMs => ({
    date, time: epochToLocal(startMs).time,
    starts_at: new Date(startMs).toISOString(),
    ends_at: new Date(startMs + duration.minutes * 60_000).toISOString()
  }));
  const alts = slotList.length ? [] : alternatives();
  return json({
    ok: true, open: true, date,
    professional: { id: professional.id, name: professional.name },
    services: services.map(s => ({ id: s.id, name: s.name, duration_minutes: s.duration_minutes })),
    duration_minutes: duration.minutes, duration_estimated: duration.estimated,
    rest_minutes: config.restMinutes,
    opens_at: window.opensAt, closes_at: window.closesAt,
    slots: slotList,
    alternatives: alts,
    message: slotList.length
      ? 'Horários livres já considerando a duração do procedimento e o descanso entre clientes. Ao reservar, o horário fica aguardando a aprovação do Carlos — não confirme para a cliente antes da aprovação.'
      : 'Sem horários livres nesse dia para esse procedimento. Ofereça as alternativas reais.',
    say_to_client: sayAvailability({ date, slots: slotList, alternatives: alts, open: true })
  });
}

async function reserve(sql, env, body) {
  const config = agendaConfig(env);
  const { date, time, professional_id: professionalId } = body || {};
  const serviceIds = parseServiceIds(body?.service_ids);
  const startMs = localToEpoch(date, time);
  if (startMs == null) {
    return errorJson('INVALID_DATETIME', 'Informe data (AAAA-MM-DD) e horário (HH:MM) válidos.', 400);
  }
  if (startMs <= Date.now()) {
    return errorJson('PAST_DATETIME', 'Esse horário já passou. Consulte a disponibilidade e ofereça uma vaga real.', 400);
  }
  const professionals = await loadProfessionals(sql);
  const professional = professionalId
    ? professionals.find(p => String(p.id) === String(professionalId))
    : (professionals.length === 1 ? professionals[0] : null);
  if (!professional) {
    return errorJson('PROFESSIONAL_REQUIRED', 'Informe com qual profissional a cliente quer agendar.', 400, {
      professionals: professionals.map(p => ({ id: p.id, name: p.name }))
    });
  }
  const services = await loadServices(sql, serviceIds);
  if (serviceIds.length && services.length !== serviceIds.length) {
    return errorJson('SERVICE_NOT_FOUND', 'Algum serviço informado não existe no cadastro. Consulte action catalog.', 400);
  }
  const client = await findOrCreateClientByPhone(sql, { name: body?.client_name, phone: body?.client_phone });
  if (!client) {
    return errorJson('CLIENT_REQUIRED', 'Informe nome e WhatsApp da cliente para reservar.', 400);
  }
  const duration = serviceDuration(services, config);
  const result = await createReservation(sql, env, {
    client, professionalId: professional.id, services, duration, startMs,
    idempotencyKey: normalizeIdempotencyKey(body?.idempotency_key)
  });
  if (!result.ok) return errorJson(result.error, result.message, 409);
  const local = epochToLocal(Date.parse(result.appointment.starts_at) || startMs);
  const expiry = expiryLocal(result.expiresAt);
  return json({
    ok: true,
    reservation_id: result.appointment.id,
    status: 'aguardando_aprovacao',
    idempotent: Boolean(result.idempotent),
    date: local.date, time: local.time,
    professional: { id: professional.id, name: professional.name },
    duration_minutes: duration.minutes, duration_estimated: duration.estimated,
    rest_minutes: config.restMinutes,
    hold_minutes: config.holdMinutes,
    expires_at: result.expiresAt,
    expires_at_local: expiry ? expiry.label : null,
    message: result.idempotent
      ? 'Esta reserva já existia aguardando a aprovação do Carlos (pedido repetido) — é a mesma reserva, sem duplicar. Diga à cliente que você já confirma — NÃO diga que está agendado ainda.'
      : 'Horário segurado aguardando a aprovação do Carlos. Diga à cliente que você já confirma — NÃO diga que está agendado ainda.',
    say_to_client: sayReserved({
      date: local.date, time: local.time,
      professionalName: professional.name,
      serviceNames: services.map(s => s.name).join(' + ') || null
    })
  }, result.idempotent ? 200 : 201);
}

async function reservationStatusResponse(sql, body) {
  const id = String(body?.reservation_id || '');
  if (!id) return errorJson('RESERVATION_REQUIRED', 'Informe o reservation_id.', 400);
  const rows = await sql`SELECT id, starts_at, ends_at, status, notes FROM public.appointments WHERE id = ${id} LIMIT 1`;
  if (!rows.length) return errorJson('NOT_FOUND', 'Reserva não encontrada.', 404);
  const state = reservationState(rows[0]);
  if (state === null) return errorJson('NOT_A_RESERVATION', 'Este agendamento não é uma reserva da IA.', 400);
  const local = epochToLocal(Date.parse(rows[0].starts_at));
  const expiresAt = reservationExpiry(rows[0]);
  const expiry = expiryLocal(expiresAt);
  const minutesLeft = expiresAt
    ? Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 60_000))
    : null;
  const messages = {
    aguardando: 'Ainda aguardando a aprovação do Carlos. Não confirme para a cliente ainda.',
    aprovada: 'Aprovado pelo Carlos. Pode confirmar o agendamento para a cliente.',
    recusada: 'O Carlos não pôde aprovar esse horário. Ofereça outra vaga real da disponibilidade.',
    expirada: 'A reserva expirou e o horário foi liberado. Consulte a disponibilidade e reserve de novo se a cliente quiser.'
  };
  return json({
    ok: true, reservation_id: rows[0].id, status: state,
    date: local.date, time: local.time,
    expires_at: state === 'aguardando' ? expiresAt : null,
    expires_at_local: state === 'aguardando' && expiry ? expiry.label : null,
    hold_minutes_left: state === 'aguardando' ? minutesLeft : null,
    message: messages[state],
    say_to_client: sayStatus(state, { date: local.date, time: local.time })
  });
}

export async function onRequest({ request, env }) {
  const gate = whatsappGate(request, env);
  if (gate) return json(gate.body, gate.status);
  try {
    const sql = neon(env.NEON_DATABASE_URL);
    if (request.method === 'GET') {
      const url = new URL(request.url);
      if (url.searchParams.get('action') === 'catalog') return catalog(sql, env);
      return availability(sql, env, {
        date: url.searchParams.get('date'),
        professionalId: url.searchParams.get('professional_id'),
        serviceIds: parseServiceIds(url.searchParams.get('service_ids'))
      });
    }
    if (request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch {
        return errorJson('INVALID_BODY', 'Corpo da requisição inválido (JSON esperado).', 400);
      }
      if (body?.action === 'catalog') return catalog(sql, env);
      if (body?.action === 'reserve') return reserve(sql, env, body);
      if (body?.action === 'status') return reservationStatusResponse(sql, body);
      if (body?.action && body.action !== 'availability') {
        return errorJson('UNKNOWN_ACTION', 'Ação desconhecida. Use catalog, availability, reserve ou status.', 400);
      }
      return availability(sql, env, {
        date: body?.date,
        professionalId: body?.professional_id,
        serviceIds: parseServiceIds(body?.service_ids)
      });
    }
    return errorJson('METHOD_NOT_ALLOWED', 'Método não permitido. Use GET ou POST.', 405);
  } catch (error) {
    console.error('[EDDU] whatsapp availability failed', error);
    return errorJson('AVAILABILITY_FAILED', 'Não consegui consultar a agenda agora. Não prometa horário à cliente; tente de novo em instantes.', 500);
  }
}
