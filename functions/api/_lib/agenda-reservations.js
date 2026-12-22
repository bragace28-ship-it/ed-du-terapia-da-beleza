// ED & DU — Agenda inteligente: acesso ao Neon compartilhado entre o
// endpoint da IA do WhatsApp e a fila de aprovações do app.
// Neon é a autoridade; reserva = appointment 'requested' com marcador
// [whatsapp-ia:aguardando-aprovacao ...] em notes (ver agenda-availability).

import {
  agendaConfig, busyIntervals, epochToLocal, fitsAt, dayWindow,
  parseMarker, reservationState, setMarker, WHATSAPP_MARKER, GOOGLE_MARKER
} from './agenda-availability.js';
import { mirrorAppointmentToGoogle } from './google-calendar.js';
import { findReusableReservation, reservationExpiry } from './whatsapp-contract.js';
import { onAppointmentApproved, onAppointmentRejected, runChainSafely } from './automation-chains.js';

export { constantTimeEqual } from './whatsapp-contract.js';

export const json = (data, status = 200) => Response.json(data, {
  status,
  headers: { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Cookie, Authorization' }
});

export async function loadProfessionals(sql) {
  return sql`SELECT id, name, active FROM public.professionals WHERE active IS DISTINCT FROM false ORDER BY name`;
}

export async function loadServices(sql, serviceIds) {
  const ids = (Array.isArray(serviceIds) ? serviceIds : []).map(String).filter(Boolean);
  if (!ids.length) return [];
  return sql`SELECT id, name, duration_minutes, price_base, price FROM public.services WHERE id = ANY(${ids}::uuid[])`;
}

// Catálogo real para a IA do WhatsApp não adivinhar IDs nem inventar
// serviço: profissionais ativos + serviços ativos do cadastro.
export async function loadCatalog(sql) {
  const professionals = await loadProfessionals(sql);
  const services = await sql`SELECT id, name, duration_minutes, price_base, price
    FROM public.services WHERE active IS DISTINCT FROM false ORDER BY name`;
  return { professionals, services };
}

// Reservas aguardando que podem ser a MESMA de um pedido repetido
// (idempotência): mesma chave, ou mesma cliente+profissional+início.
async function loadReusableCandidates(sql, { clientId, professionalId, startMs, idempotencyKey }) {
  const startIso = new Date(startMs).toISOString();
  const keyPattern = idempotencyKey ? `%chave=${idempotencyKey}%` : null;
  return sql`SELECT id, client_id, professional_id, starts_at, ends_at, status, notes
    FROM public.appointments
    WHERE status = 'requested'
      AND notes LIKE '%[whatsapp-ia:aguardando-aprovacao%'
      AND (
        (${keyPattern}::text IS NOT NULL AND notes LIKE ${keyPattern})
        OR (client_id = ${clientId}::uuid
            AND professional_id IS NOT DISTINCT FROM ${professionalId}::uuid
            AND starts_at = ${startIso}::timestamptz)
      )
    ORDER BY starts_at ASC LIMIT 10`;
}

// Appointments + bloqueios que tocam a janela [fromMs, toMs), de um
// profissional (ou de todos, quando professionalId é null).
export async function loadBusyRows(sql, { professionalId = null, fromMs, toMs }) {
  const from = new Date(fromMs).toISOString();
  const to = new Date(toMs).toISOString();
  const appointments = professionalId
    ? await sql`SELECT id, client_id, professional_id, starts_at, ends_at, status, notes
        FROM public.appointments
        WHERE professional_id = ${professionalId} AND starts_at < ${to} AND ends_at > ${from}`
    : await sql`SELECT id, client_id, professional_id, starts_at, ends_at, status, notes
        FROM public.appointments
        WHERE starts_at < ${to} AND ends_at > ${from}`;
  const blocks = professionalId
    ? await sql`SELECT id, professional_id, starts_at, ends_at, reason FROM public.agenda_blocks
        WHERE (professional_id = ${professionalId} OR professional_id IS NULL) AND starts_at < ${to} AND ends_at > ${from}`
    : await sql`SELECT id, professional_id, starts_at, ends_at, reason FROM public.agenda_blocks
        WHERE starts_at < ${to} AND ends_at > ${from}`;
  return { appointments, blocks };
}

export async function notifyAdmins(sql, { title, message, type, metadata }) {
  const admins = await sql`SELECT id FROM public.app_users
    WHERE lower(coalesce(role,'')) IN ('admin','owner','super_admin','administrator')
      AND lower(coalesce(status,'')) IN ('active','ativo')`;
  for (const admin of admins) {
    await sql`INSERT INTO public.notifications (user_id, title, message, type, metadata)
      VALUES (${admin.id}, ${title}, ${message}, ${type}, ${JSON.stringify(metadata || {})}::jsonb)`;
  }
  return admins.length;
}

// Cliente pelo WhatsApp: casa pelos dígitos do telefone; se não existir,
// cadastra o mínimo real que a conversa deu (nome + telefone). Nada inventado.
export async function findOrCreateClientByPhone(sql, { name, phone }) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const rows = await sql`SELECT id, name, phone FROM public.clients
    WHERE regexp_replace(coalesce(phone,''), '\\D', '', 'g') LIKE ${'%' + digits.slice(-10)}
    ORDER BY created_at ASC NULLS LAST LIMIT 1`;
  if (rows.length) return rows[0];
  const cleanName = String(name || '').trim().slice(0, 120);
  if (!cleanName) return null;
  const created = await sql`INSERT INTO public.clients (name, phone, active)
    VALUES (${cleanName}, ${digits}, true) RETURNING id, name, phone`;
  return created[0] || null;
}

// Cria a reserva aguardando aprovação, com a checagem de conflito refeita
// dentro da transação (nunca confiar só na consulta de disponibilidade).
// Idempotente: pedido repetido (retry do conector, cliente chamando de
// novo) devolve a MESMA reserva aguardando com idempotent:true — nunca
// duplica e nunca dá 409 contra a própria reserva.
// Retorna { ok:true, appointment, expiresAt, idempotent } ou { ok:false, error }.
export async function createReservation(sql, env, { client, professionalId, services, duration, startMs, idempotencyKey = null }) {
  const config = agendaConfig(env);
  const endMs = startMs + duration.minutes * 60_000;
  const dateStr = epochToLocal(startMs).date;
  const window = dayWindow(dateStr, config);
  if (!window) return { ok: false, error: 'SALON_CLOSED', message: 'O salão não abre nesse dia.' };

  const reusable = async () => {
    const candidates = await loadReusableCandidates(sql, {
      clientId: client.id, professionalId, startMs, idempotencyKey
    });
    return findReusableReservation(candidates, {
      clientId: client.id, professionalId, startMs, idempotencyKey
    });
  };
  const existing = await reusable();
  if (existing) {
    return { ok: true, appointment: existing, expiresAt: reservationExpiry(existing), idempotent: true, config };
  }

  const expiresAt = new Date(Date.now() + config.holdMinutes * 60_000);
  const serviceNames = services.map(s => s.name).join(' + ');
  const notes = setMarker(
    `Reserva pedida pela IA do WhatsApp — aguardando aprovação do Carlos.${serviceNames ? ' Serviço: ' + serviceNames + '.' : ''}`,
    WHATSAPP_MARKER, 'aguardando-aprovacao',
    {
      expira: expiresAt.toISOString(),
      descanso: config.restMinutes,
      duracao: duration.minutes,
      estimada: duration.estimated ? 1 : 0,
      chave: idempotencyKey || undefined
    }
  );

  // Uma única instrução atômica (o driver HTTP do Neon não tem transação
  // interativa): trava consultiva por profissional+dia serializa reservas
  // simultâneas, a checagem de conflito espelha fitsAt (atendimento +
  // descanso contra agendamentos+descanso e bloqueios; reserva expirada
  // não ocupa) e os inserts só acontecem se couber.
  if (!fitsAt({ startMs, durationMinutes: duration.minutes, busy: [], dayWindow: window, restMinutes: config.restMinutes })) {
    return { ok: false, error: 'OUTSIDE_WORKING_HOURS', message: 'Esse horário está fora do expediente do salão.' };
  }
  const lockKey = `eddu-agenda-${professionalId || 'geral'}-${dateStr}`;
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(endMs).toISOString();
  const restInterval = `${config.restMinutes} minutes`;
  const serviceIds = services.map(s => s.id);
  const servicePrices = services.map(s => Number(s.price_base ?? s.price ?? 0));
  const serviceDurations = services.map(s => Number(s.duration_minutes) > 0 ? Number(s.duration_minutes) : config.fallbackDurationMinutes);
  const inserted = await sql`
    WITH lock AS (SELECT pg_advisory_xact_lock(hashtext(${lockKey}))),
    conflict AS (
      SELECT 1 FROM public.appointments a, lock
      WHERE a.professional_id IS NOT DISTINCT FROM ${professionalId}::uuid
        AND (
          a.status IN ('confirmed','rescheduled','in_progress','completed')
          OR (a.status = 'requested' AND NOT (
            a.notes LIKE '%[whatsapp-ia:aguardando-aprovacao%'
            AND coalesce((regexp_match(a.notes, 'expira=([0-9T:.Z+-]+)'))[1]::timestamptz, 'infinity'::timestamptz) <= now()
          ) AND a.notes NOT LIKE '%[whatsapp-ia:recusada]%')
        )
        AND ${startIso}::timestamptz < a.ends_at + ${restInterval}::interval
        AND a.starts_at < ${endIso}::timestamptz + ${restInterval}::interval
      UNION ALL
      SELECT 1 FROM public.agenda_blocks b, lock
      WHERE (b.professional_id IS NULL OR b.professional_id IS NOT DISTINCT FROM ${professionalId}::uuid)
        AND ${startIso}::timestamptz < b.ends_at
        AND b.starts_at < ${endIso}::timestamptz + ${restInterval}::interval
    ),
    apt AS (
      INSERT INTO public.appointments (client_id, professional_id, starts_at, ends_at, status, notes)
      SELECT ${client.id}::uuid, ${professionalId}::uuid, ${startIso}::timestamptz, ${endIso}::timestamptz, 'requested', ${notes}
      WHERE NOT EXISTS (SELECT 1 FROM conflict)
      RETURNING id, client_id, professional_id, starts_at, ends_at, status, notes
    ),
    links AS (
      INSERT INTO public.appointment_services (appointment_id, service_id, price, duration_minutes)
      SELECT apt.id, svc.service_id, svc.price, svc.duration_minutes
      FROM apt
      JOIN unnest(${serviceIds}::uuid[], ${servicePrices}::numeric[], ${serviceDurations}::int[])
        AS svc(service_id, price, duration_minutes) ON true
      RETURNING appointment_id
    )
    SELECT * FROM apt`;
  if (!inserted.length) {
    // Corrida entre dois pedidos iguais: quem perdeu reaproveita a reserva
    // de quem ganhou em vez de responder conflito para a mesma cliente.
    const raced = await reusable().catch(() => null);
    if (raced) {
      return { ok: true, appointment: raced, expiresAt: reservationExpiry(raced), idempotent: true, config };
    }
    return { ok: false, error: 'SLOT_UNAVAILABLE', message: 'Esse horário acabou de ser ocupado ou não respeita o descanso entre clientes.' };
  }
  const result = { ok: true, appointment: inserted[0] };

  const when = epochToLocal(startMs);
  await notifyAdmins(sql, {
    title: 'Agendamento aguardando sua aprovação',
    message: `${client.name} pediu ${serviceNames || 'atendimento'} em ${when.date} às ${when.time} pelo WhatsApp. Aprove ou recuse no app — o horário fica segurado por ${config.holdMinutes} min.`,
    type: 'whatsapp_booking_approval',
    metadata: { appointment_id: result.appointment.id, expires_at: expiresAt.toISOString() }
  }).catch(error => console.error('[EDDU] notifyAdmins reserva falhou', error));

  return { ok: true, appointment: result.appointment, expiresAt: expiresAt.toISOString(), idempotent: false, config };
}

// Aprova ou recusa uma reserva. Aprovar refaz a checagem de conflito
// (outro agendamento pode ter entrado), confirma no Neon e espelha no
// Google Agenda; o estado do espelho fica no marcador [google-agenda:...].
// Pré-checagem SEM mutação: estado, expediente (ou exceção) e conflito.
// A fila chama isto ANTES de completar/vincular cliente e antes do espelho
// no Google — nada muda no Neon se a aprovação vai ser recusada.
export async function checkReservationApproval(sql, env, { appointmentId, override = false, overrideReason = '', professionalId = null }) {
  const config = agendaConfig(env);
  const rows = await sql`SELECT a.id, a.client_id, a.professional_id, a.starts_at, a.ends_at, a.status, a.notes
    FROM public.appointments a WHERE a.id = ${appointmentId} LIMIT 1`;
  if (!rows.length) return { ok: false, error: 'NOT_FOUND', message: 'Reserva não encontrada.' };
  const appointment = rows[0];
  const fromCalendar = String(appointment.notes || '').includes('[calendario-ia:');
  const state = reservationState(appointment);
  if (state === null) return { ok: false, error: 'NOT_A_RESERVATION', message: 'Este agendamento não é uma reserva da IA do WhatsApp.' };
  if (state === 'aprovada') return { ok: false, error: 'ALREADY_APPROVED', message: 'Esta reserva já foi aprovada.' };
  if (state === 'recusada') return { ok: false, error: 'ALREADY_REJECTED', message: 'Esta reserva já foi recusada.' };
  if (state === 'expirada') {
    const startMs0 = Date.parse(appointment.starts_at);
    if (!(fromCalendar && Number.isFinite(startMs0) && startMs0 > Date.now() - 12 * 3600_000)) {
      return { ok: false, error: 'RESERVATION_EXPIRED', message: 'A reserva expirou e o horário foi liberado. Peça para a cliente chamar de novo no WhatsApp.' };
    }
  }
  const startMs = Date.parse(appointment.starts_at);
  const endMs = Date.parse(appointment.ends_at);
  const durationMinutes = Math.max(1, Math.round((endMs - startMs) / 60_000));
  const window = dayWindow(epochToLocal(startMs).date, config);
  const outsideHours = !window || startMs < window.start || endMs > window.end;
  const reason = String(overrideReason || '').trim().slice(0, 200);
  // Domingo, 7h, depois das 18h, agenda personalizada: só com exceção
  // explícita + motivo registrado — nunca aprovação silenciosa fora do
  // expediente, e nunca recusa seca sem caminho para o Carlos decidir.
  if (outsideHours && !(override === true && reason.length >= 3)) {
    return { ok: false, error: 'OUTSIDE_WORKING_HOURS', needs_override: true,
      message: 'Esse horário está fora do expediente (domingo/feriado, antes das 9h ou agenda personalizada). Para aprovar como exceção, confirme com override e escreva o motivo — nada foi confirmado ainda.' };
  }
  const effectiveProfessional = professionalId || appointment.professional_id;
  const { appointments, blocks } = await loadBusyRows(sql, {
    professionalId: effectiveProfessional,
    fromMs: startMs - 12 * 3600_000, toMs: endMs + 12 * 3600_000
  });
  // Aprovar é a decisão do Carlos: outro pedido ainda 'requested' na fila
  // não bloqueia (senão Liz 15h nunca aprova por causa da Talita 16h
  // pendente + descanso). Conflito de verdade é atendimento confirmado/
  // em andamento/concluído ou bloqueio. Profissional 'a definir' só
  // bloqueia se TODOS os profissionais estiverem ocupados no horário.
  const confirmed = appointments.filter(a =>
    ['confirmed', 'rescheduled', 'in_progress', 'completed'].includes(String(a.status || '').toLowerCase()));
  let busy = busyIntervals({ appointments: confirmed, blocks, restMinutes: config.restMinutes, excludeAppointmentId: appointmentId });
  let capacity = 1;
  if (!effectiveProfessional) {
    const pros = await loadProfessionals(sql).catch(() => []);
    capacity = Math.max(1, pros.length);
    const overlapping = busy.filter(b => startMs < b.end && b.start < endMs + config.restMinutes * 60_000);
    // Bloqueios globais continuam valendo; atendimentos só contam lotação.
    const blockBusy = busyIntervals({ appointments: [], blocks, restMinutes: config.restMinutes });
    busy = overlapping.length >= capacity ? busy : blockBusy;
  }
  if (!fitsAt({ startMs, durationMinutes, busy, dayWindow: outsideHours ? null : window, restMinutes: config.restMinutes })) {
    return { ok: false, error: 'SLOT_CONFLICT', message: 'O horário entrou em conflito com outro compromisso (ou com o descanso entre clientes), então não aprovei por cima. Recuse e peça outro horário à cliente, ou ajuste o evento no Google Agenda.' };
  }
  return { ok: true, appointment, fromCalendar, outsideHours, overrideReason: outsideHours ? reason : null, config, startMs, endMs, capacity };
}

export async function decideReservation(sql, env, { appointmentId, decision, decidedBy, override = false, overrideReason = '' }) {
  const config = agendaConfig(env);
  const rows = await sql`SELECT a.id, a.client_id, a.professional_id, a.starts_at, a.ends_at, a.status, a.notes,
      c.name AS client_name, p.name AS professional_name
    FROM public.appointments a
    LEFT JOIN public.clients c ON c.id = a.client_id
    LEFT JOIN public.professionals p ON p.id = a.professional_id
    WHERE a.id = ${appointmentId} LIMIT 1`;
  if (!rows.length) return { ok: false, error: 'NOT_FOUND', message: 'Reserva não encontrada.' };
  const appointment = rows[0];
  // Origem calendário: pedido que a IA do WhatsApp agendou no Google
  // Agenda do Carlos e o importador trouxe para a fila (calendar-import).
  const fromCalendar = String(appointment.notes || '').includes('[calendario-ia:');
  const state = reservationState(appointment);
  if (state === null) return { ok: false, error: 'NOT_A_RESERVATION', message: 'Este agendamento não é uma reserva da IA do WhatsApp.' };
  if (state === 'aprovada') return { ok: false, error: 'ALREADY_APPROVED', message: 'Esta reserva já foi aprovada.' };
  if (state === 'recusada') return { ok: false, error: 'ALREADY_REJECTED', message: 'Esta reserva já foi recusada.' };
  if (state === 'expirada') {
    // Pedido do calendário fica pendente até o horário; se o Carlos só
    // abrir a fila no dia, ainda pode aprovar nas 12h seguintes ao início.
    const startMs = Date.parse(appointment.starts_at);
    if (!(fromCalendar && Number.isFinite(startMs) && startMs > Date.now() - 12 * 3600_000)) {
      return { ok: false, error: 'RESERVATION_EXPIRED', message: 'A reserva expirou e o horário foi liberado. Peça para a cliente chamar de novo no WhatsApp.' };
    }
  }

  const nowIso = new Date().toISOString();
  if (decision === 'reject') {
    const notes = setMarker(appointment.notes, WHATSAPP_MARKER, 'recusada', { em: nowIso, por: decidedBy || 'admin' });
    const updated = await sql`UPDATE public.appointments SET status = 'cancelled', notes = ${notes}
      WHERE id = ${appointmentId} AND status = 'requested' RETURNING id, status, notes`;
    if (!updated.length) return { ok: false, error: 'STATE_CHANGED', message: 'A reserva mudou de estado; atualize a fila.' };
    // Recusar NÃO apaga o evento do Google Agenda: só sai da fila, e o
    // dedupe por UID impede que a próxima importação o traga de volta.
    // Cadeia: cliente avisada no app (uma vez só).
    const chain = await runChainSafely('appointment-rejected', () => onAppointmentRejected(sql, appointmentId));
    return { ok: true, decision: 'rejected', appointment: updated[0], fromCalendar, automation: chain };
  }

  // Aprovar: conflito e expediente refeitos ANTES de qualquer mutação ou
  // espelho; a confirmação no Neon é atômica (trava por profissional+dia
  // + NOT EXISTS conflito na mesma instrução) e o Google vem DEPOIS —
  // espelho nunca nasce de agendamento que o Neon recusou.
  const check = await checkReservationApproval(sql, env, { appointmentId, override, overrideReason });
  if (!check.ok) return check;
  const { outsideHours } = check;
  const restInterval = `${config.restMinutes} minutes`;
  const lockKey = `eddu-agenda-${appointment.professional_id || 'geral'}-${epochToLocal(check.startMs).date}`;
  let notes = setMarker(appointment.notes, WHATSAPP_MARKER, 'aprovada', {
    em: nowIso, por: decidedBy || 'admin',
    ...(outsideHours ? { excecao: check.overrideReason, fora_expediente: 1 } : {})
  });
  const updated = await sql`
    WITH lock AS (SELECT pg_advisory_xact_lock(hashtext(${lockKey}))),
    conflict AS (
      SELECT 1 FROM lock
      WHERE (SELECT count(*) FROM public.appointments a
        WHERE a.id <> ${appointmentId}::uuid
          AND (${appointment.professional_id}::uuid IS NULL
               OR a.professional_id IS NOT DISTINCT FROM ${appointment.professional_id}::uuid)
          AND a.status IN ('confirmed','rescheduled','in_progress','completed')
          AND ${appointment.starts_at}::timestamptz < a.ends_at + ${restInterval}::interval
          AND a.starts_at < ${appointment.ends_at}::timestamptz + ${restInterval}::interval
      ) >= ${check.capacity || 1}::int
      UNION ALL
      SELECT 1 FROM public.agenda_blocks b, lock
      WHERE (b.professional_id IS NULL OR b.professional_id IS NOT DISTINCT FROM ${appointment.professional_id}::uuid)
        AND ${appointment.starts_at}::timestamptz < b.ends_at
        AND b.starts_at < ${appointment.ends_at}::timestamptz + ${restInterval}::interval
    )
    UPDATE public.appointments SET status = 'confirmed', notes = ${notes}
    WHERE id = ${appointmentId} AND status = 'requested'
      AND NOT EXISTS (SELECT 1 FROM conflict)
    RETURNING id, status, notes, starts_at, ends_at`;
  if (!updated.length) {
    const [nowRow] = await sql`SELECT status FROM public.appointments WHERE id = ${appointmentId} LIMIT 1`;
    if (nowRow && nowRow.status !== 'requested') return { ok: false, error: 'STATE_CHANGED', message: 'A reserva mudou de estado; atualize a fila.' };
    return { ok: false, error: 'SLOT_CONFLICT', message: 'O horário entrou em conflito com outro compromisso (ou com o descanso entre clientes), então não aprovei por cima.' };
  }

  const serviceRows = await sql`SELECT s.name FROM public.appointment_services aps
    JOIN public.services s ON s.id = aps.service_id WHERE aps.appointment_id = ${appointmentId}`;
  const serviceNames = serviceRows.map(r => r.name).join(' + ');
  const googleMarker = parseMarker(appointment.notes, GOOGLE_MARKER);
  const calendarKey = /\[calendario-ia:[a-z-]+\s[^\]]*chave=([^\s\]]+)/.exec(String(appointment.notes || ''))?.[1];
  const mirror = fromCalendar
    ? { status: 'synced', eventId: calendarKey ? decodeURIComponent(calendarKey).split('@')[0] : null, reason: 'evento já está no Google Agenda (origem do pedido)' }
    : await mirrorAppointmentToGoogle(env, {
    id: appointment.id,
    startsAt: appointment.starts_at,
    endsAt: appointment.ends_at,
    eventId: googleMarker?.fields?.evento || null,
    summary: `ED & DU — ${appointment.client_name || 'Cliente'}${serviceNames ? ' · ' + serviceNames : ''}`,
    description: `Atendimento confirmado no ED & DU | Terapia da Beleza.\nCliente: ${appointment.client_name || '—'}\nProfissional: ${appointment.professional_name || '—'}\nServiço: ${serviceNames || '—'}\nA agenda oficial é a do aplicativo.`
  });
  notes = mirror.status === 'synced'
    ? setMarker(notes, GOOGLE_MARKER, 'sincronizado', { evento: mirror.eventId, em: nowIso })
    : setMarker(notes, GOOGLE_MARKER, 'pendente', { motivo: mirror.reason, em: nowIso });
  const marked = await sql`UPDATE public.appointments SET notes = ${notes}
    WHERE id = ${appointmentId} AND status = 'confirmed' RETURNING id, status, notes, starts_at, ends_at`
    .catch(error => { console.error('[EDDU] marcador google falhou', error); return []; });
  if (marked.length) updated[0] = marked[0];
  // Cadeia A→B→C: aprovação (confirmação do Carlos, acima) gera comanda
  // rascunho com os serviços aprovados + aviso à cliente, idempotente.
  const chain = await runChainSafely('appointment-approved', () => onAppointmentApproved(sql, appointmentId));
  return { ok: true, decision: 'approved', appointment: updated[0], google: mirror, fromCalendar, automation: chain };
}
