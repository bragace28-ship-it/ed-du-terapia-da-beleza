// ED & DU — Endpoint da IA do WhatsApp: disponibilidade + reserva.
//
// A IA pergunta ANTES de prometer qualquer horário. A agenda do Neon é a
// única autoridade; a resposta nunca traz dado pessoal de terceiros e
// nunca inventa "livre": sem Neon/token, erro honesto e a IA diz que vai
// confirmar. Reserva criada aqui NÃO é agendamento confirmado: entra como
// 'requested' aguardando aprovação do Carlos no app (descanso entre
// clientes e duração do procedimento já contabilizados).
//
// Autenticação: token próprio WHATSAPP_IA_TOKEN (valor só no painel da
// Cloudflare), header 'x-whatsapp-ia-token' ou Authorization: Bearer,
// comparado em tempo constante. Sem token configurado: 503 honesto.
//
// GET  /api/whatsapp/availability?date=2026-12-15&professional_id=...&service_ids=id1,id2
// POST /api/whatsapp/availability { action:'availability', date, professional_id, service_ids }
// POST /api/whatsapp/availability { action:'reserve', date, time, professional_id,
//                                   service_ids, client_name, client_phone }
// POST /api/whatsapp/availability { action:'status', reservation_id }

import { neon } from '@neondatabase/serverless';
import {
  agendaConfig, busyIntervals, dayWindow, epochToLocal, freeSlots,
  localToEpoch, nextFreeSlots, reservationState, serviceDuration
} from '../_lib/agenda-availability.js';
import {
  constantTimeEqual, createReservation, findOrCreateClientByPhone, json,
  loadBusyRows, loadProfessionals, loadServices
} from '../_lib/agenda-reservations.js';

function authorized(request, env) {
  if (!env.WHATSAPP_IA_TOKEN) return false;
  const header = request.headers.get('x-whatsapp-ia-token')
    || String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  return constantTimeEqual(header, env.WHATSAPP_IA_TOKEN);
}

function parseServiceIds(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return String(value || '').split(',').map(s => s.trim()).filter(Boolean);
}

async function availability(sql, env, { date, professionalId, serviceIds }) {
  const config = agendaConfig(env);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
    return json({ ok: false, error: 'INVALID_DATE', message: 'Informe a data no formato AAAA-MM-DD.' }, 400);
  }
  const professionals = await loadProfessionals(sql);
  const professional = professionalId
    ? professionals.find(p => String(p.id) === String(professionalId))
    : (professionals.length === 1 ? professionals[0] : null);
  if (!professional) {
    return json({
      ok: false, error: 'PROFESSIONAL_REQUIRED',
      message: 'Informe com qual profissional a cliente quer agendar.',
      professionals: professionals.map(p => ({ id: p.id, name: p.name }))
    }, 400);
  }
  const services = await loadServices(sql, serviceIds);
  if (serviceIds.length && services.length !== serviceIds.length) {
    return json({ ok: false, error: 'SERVICE_NOT_FOUND', message: 'Algum serviço informado não existe no cadastro.' }, 400);
  }
  const duration = serviceDuration(services, config);
  const window = dayWindow(date, config);
  if (!window) {
    return json({
      ok: true, open: false, date, professional: { id: professional.id, name: professional.name },
      duration_minutes: duration.minutes, duration_estimated: duration.estimated,
      rest_minutes: config.restMinutes, slots: [],
      message: 'O salão não abre nesse dia.'
    });
  }
  // Janela larga para enxergar descansos de atendimentos vizinhos e as
  // próximas vagas quando o dia pedido está cheio.
  const { appointments, blocks } = await loadBusyRows(sql, {
    professionalId: professional.id,
    fromMs: window.start - 24 * 3600_000,
    toMs: window.end + 15 * 24 * 3600_000
  });
  const busy = busyIntervals({ appointments, blocks, restMinutes: config.restMinutes });
  const { slots } = freeSlots({ dateStr: date, durationMinutes: duration.minutes, busy, config });
  const slotList = slots.map(startMs => ({
    date, time: epochToLocal(startMs).time,
    starts_at: new Date(startMs).toISOString(),
    ends_at: new Date(startMs + duration.minutes * 60_000).toISOString()
  }));
  let alternatives = [];
  if (!slotList.length) {
    const busyByDate = {};
    for (let offset = 1; offset <= 14; offset++) {
      const d = epochToLocal(window.start + offset * 24 * 3600_000).date;
      busyByDate[d] = busy;
    }
    alternatives = nextFreeSlots({
      fromDateStr: epochToLocal(window.start + 24 * 3600_000).date,
      durationMinutes: duration.minutes, busyByDate, config, limit: 6
    }).map(startMs => {
      const local = epochToLocal(startMs);
      return { date: local.date, time: local.time, starts_at: new Date(startMs).toISOString() };
    });
  }
  return json({
    ok: true, open: true, date,
    professional: { id: professional.id, name: professional.name },
    services: services.map(s => ({ id: s.id, name: s.name, duration_minutes: s.duration_minutes })),
    duration_minutes: duration.minutes, duration_estimated: duration.estimated,
    rest_minutes: config.restMinutes,
    opens_at: window.opensAt, closes_at: window.closesAt,
    slots: slotList,
    alternatives,
    message: slotList.length
      ? 'Horários livres já considerando a duração do procedimento e o descanso entre clientes. Ao reservar, o horário fica aguardando a aprovação do Carlos — não confirme para a cliente antes da aprovação.'
      : 'Sem horários livres nesse dia para esse procedimento. Ofereça as alternativas reais.'
  });
}

async function reserve(sql, env, body) {
  const config = agendaConfig(env);
  const { date, time, professional_id: professionalId } = body || {};
  const serviceIds = parseServiceIds(body?.service_ids);
  const startMs = localToEpoch(date, time);
  if (startMs == null) {
    return json({ ok: false, error: 'INVALID_DATETIME', message: 'Informe data (AAAA-MM-DD) e horário (HH:MM) válidos.' }, 400);
  }
  if (startMs <= Date.now()) {
    return json({ ok: false, error: 'PAST_DATETIME', message: 'Esse horário já passou.' }, 400);
  }
  const professionals = await loadProfessionals(sql);
  const professional = professionalId
    ? professionals.find(p => String(p.id) === String(professionalId))
    : (professionals.length === 1 ? professionals[0] : null);
  if (!professional) {
    return json({
      ok: false, error: 'PROFESSIONAL_REQUIRED',
      message: 'Informe com qual profissional a cliente quer agendar.',
      professionals: professionals.map(p => ({ id: p.id, name: p.name }))
    }, 400);
  }
  const services = await loadServices(sql, serviceIds);
  if (serviceIds.length && services.length !== serviceIds.length) {
    return json({ ok: false, error: 'SERVICE_NOT_FOUND', message: 'Algum serviço informado não existe no cadastro.' }, 400);
  }
  const client = await findOrCreateClientByPhone(sql, { name: body?.client_name, phone: body?.client_phone });
  if (!client) {
    return json({ ok: false, error: 'CLIENT_REQUIRED', message: 'Informe nome e WhatsApp da cliente para reservar.' }, 400);
  }
  const duration = serviceDuration(services, config);
  const result = await createReservation(sql, env, {
    client, professionalId: professional.id, services, duration, startMs
  });
  if (!result.ok) return json({ ok: false, error: result.error, message: result.message }, 409);
  const local = epochToLocal(startMs);
  return json({
    ok: true,
    reservation_id: result.appointment.id,
    status: 'aguardando_aprovacao',
    date: local.date, time: local.time,
    duration_minutes: duration.minutes, duration_estimated: duration.estimated,
    rest_minutes: config.restMinutes,
    expires_at: result.expiresAt,
    message: 'Horário segurado aguardando a aprovação do Carlos. Diga à cliente que você já confirma — NÃO diga que está agendado ainda.'
  }, 201);
}

async function reservationStatus(sql, body) {
  const id = String(body?.reservation_id || '');
  if (!id) return json({ ok: false, error: 'RESERVATION_REQUIRED', message: 'Informe o reservation_id.' }, 400);
  const rows = await sql`SELECT id, starts_at, ends_at, status, notes FROM public.appointments WHERE id = ${id} LIMIT 1`;
  if (!rows.length) return json({ ok: false, error: 'NOT_FOUND', message: 'Reserva não encontrada.' }, 404);
  const state = reservationState(rows[0]);
  if (state === null) return json({ ok: false, error: 'NOT_A_RESERVATION', message: 'Este agendamento não é uma reserva da IA.' }, 400);
  const local = epochToLocal(Date.parse(rows[0].starts_at));
  const messages = {
    aguardando: 'Ainda aguardando a aprovação do Carlos. Não confirme para a cliente ainda.',
    aprovada: 'Aprovado pelo Carlos. Pode confirmar o agendamento para a cliente.',
    recusada: 'O Carlos não pôde aprovar esse horário. Ofereça outra vaga real da disponibilidade.',
    expirada: 'A reserva expirou e o horário foi liberado. Consulte a disponibilidade e reserve de novo se a cliente quiser.'
  };
  return json({
    ok: true, reservation_id: rows[0].id, status: state,
    date: local.date, time: local.time, message: messages[state]
  });
}

export async function onRequest({ request, env }) {
  if (!env.WHATSAPP_IA_TOKEN) {
    return json({ ok: false, error: 'WHATSAPP_IA_NOT_CONFIGURED', message: 'A integração com a IA do WhatsApp ainda não foi configurada no painel. Não prometa horário à cliente.' }, 503);
  }
  if (!authorized(request, env)) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
  if (!env.NEON_DATABASE_URL) {
    return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED', message: 'Agenda indisponível no momento. Não prometa horário à cliente.' }, 503);
  }
  try {
    const sql = neon(env.NEON_DATABASE_URL);
    if (request.method === 'GET') {
      const url = new URL(request.url);
      return availability(sql, env, {
        date: url.searchParams.get('date'),
        professionalId: url.searchParams.get('professional_id'),
        serviceIds: parseServiceIds(url.searchParams.get('service_ids'))
      });
    }
    if (request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_BODY' }, 400); }
      if (body?.action === 'reserve') return reserve(sql, env, body);
      if (body?.action === 'status') return reservationStatus(sql, body);
      return availability(sql, env, {
        date: body?.date,
        professionalId: body?.professional_id,
        serviceIds: parseServiceIds(body?.service_ids)
      });
    }
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  } catch (error) {
    console.error('[EDDU] whatsapp availability failed', error);
    return json({ ok: false, error: 'AVAILABILITY_FAILED', message: 'Não consegui consultar a agenda agora. Não prometa horário à cliente; tente de novo em instantes.' }, 500);
  }
}
