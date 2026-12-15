// ED & DU — Fila de aprovações da agenda inteligente (lado do Carlos).
//
// A IA do WhatsApp reserva; nada vira agendamento confirmado sem o Carlos
// aprovar aqui. GET lista as reservas aguardando (e expiradas recentes,
// para ele ver o que perdeu); POST aprova/recusa com a checagem de
// conflito refeita e o espelho no Google Agenda. Autenticação: mesmo
// padrão de functions/api/drive/photo-upload.js (Neon Auth + admin ativo).

import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from './_lib/neon-jwt.js';
import { epochToLocal, parseMarker, reservationState, GOOGLE_MARKER, WHATSAPP_MARKER } from './_lib/agenda-availability.js';
import { decideReservation, json } from './_lib/agenda-reservations.js';

function checkOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

async function applicationAdmin(sql, authUser) {
  const rows = await sql`SELECT id, auth_user_id, name, email, role, status FROM public.app_users WHERE auth_user_id = ${authUser.id} OR lower(email) = ${authUser.email} ORDER BY CASE WHEN auth_user_id = ${authUser.id} THEN 0 ELSE 1 END LIMIT 1`;
  if (rows.length !== 1) return null;
  const user = rows[0];
  if (!['active', 'ativo'].includes(String(user.status || '').toLowerCase())) return null;
  if (user.auth_user_id && String(user.auth_user_id) !== authUser.id) return null;
  if (!['admin', 'owner', 'super_admin', 'administrator'].includes(String(user.role || '').toLowerCase())) return null;
  return user;
}

async function listQueue(sql, env) {
  const rows = await sql`SELECT a.id, a.starts_at, a.ends_at, a.status, a.notes,
      c.name AS client_name, c.phone AS client_phone, p.name AS professional_name,
      coalesce(string_agg(s.name, ' + ' ORDER BY s.name), '') AS service_names
    FROM public.appointments a
    LEFT JOIN public.clients c ON c.id = a.client_id
    LEFT JOIN public.professionals p ON p.id = a.professional_id
    LEFT JOIN public.appointment_services aps ON aps.appointment_id = a.id
    LEFT JOIN public.services s ON s.id = aps.service_id
    WHERE a.notes LIKE '%[whatsapp-ia:aguardando-aprovacao%'
    GROUP BY a.id, c.name, c.phone, p.name
    ORDER BY a.starts_at ASC
    LIMIT 100`;
  const now = Date.now();
  const items = rows.map(row => {
    const marker = parseMarker(row.notes, WHATSAPP_MARKER);
    const google = parseMarker(row.notes, GOOGLE_MARKER);
    const startMs = Date.parse(row.starts_at);
    const local = epochToLocal(startMs);
    return {
      id: row.id,
      state: reservationState(row, now),
      client_name: row.client_name || 'Cliente',
      client_phone: row.client_phone || null,
      professional_name: row.professional_name || null,
      service_names: row.service_names || null,
      date: local.date,
      time: local.time,
      duration_minutes: Math.max(1, Math.round((Date.parse(row.ends_at) - startMs) / 60_000)),
      duration_estimated: marker?.fields?.estimada === '1',
      rest_minutes: Number(marker?.fields?.descanso || 15),
      expires_at: marker?.fields?.expira || null,
      google: google ? { state: google.state, reason: google.fields?.motivo || null } : null
    };
  }).filter(item => item.state === 'aguardando' || item.state === 'expirada');
  // Expirada só aparece se for recente (7 dias): sem isso a fila acumula
  // reserva velha para sempre e empurra as aguardando para fora do LIMIT.
  const recentExpired = items.filter(i => i.state === 'expirada'
    && Date.parse(i.expires_at || '') > now - 7 * 24 * 3600_000);
  return json({
    ok: true,
    pending: items.filter(i => i.state === 'aguardando'),
    expired: recentExpired,
    // Estado honesto das integrações: token/credencial no painel NÃO é o
    // mesmo que "ligado e funcionando" do outro lado (Meta/Google). A
    // tela mostra exatamente o que o app consegue saber.
    integrations: {
      whatsapp_ia: Boolean(env.WHATSAPP_IA_TOKEN),
      whatsapp_ia_detail: env.WHATSAPP_IA_TOKEN
        ? 'token pronto no painel — confirme a ligação no painel da Meta'
        : 'falta o token WHATSAPP_IA_TOKEN no painel',
      whatsapp_cloud: Boolean(env.WHATSAPP_CLOUD_VERIFY_TOKEN && env.WHATSAPP_CLOUD_APP_SECRET
        && env.WHATSAPP_CLOUD_ACCESS_TOKEN && env.WHATSAPP_CLOUD_PHONE_NUMBER_ID),
      google_calendar: Boolean(env.GOOGLE_CALENDAR_CLIENT_ID && env.GOOGLE_CALENDAR_CLIENT_SECRET && env.GOOGLE_CALENDAR_REFRESH_TOKEN),
      google_calendar_detail: (env.GOOGLE_CALENDAR_CLIENT_ID && env.GOOGLE_CALENDAR_CLIENT_SECRET && env.GOOGLE_CALENDAR_REFRESH_TOKEN)
        ? 'credenciais no painel — o espelho prova na primeira aprovação'
        : 'falta o OAuth GOOGLE_CALENDAR_* no painel',
      google_drive: Boolean(env.GOOGLE_DRIVE_CLIENT_ID && env.GOOGLE_DRIVE_CLIENT_SECRET && env.GOOGLE_DRIVE_REFRESH_TOKEN)
    }
  });
}

export async function onRequest({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED', message: 'Banco não configurado neste ambiente.' }, 503);
  if (request.method !== 'GET' && !checkOrigin(request)) return json({ ok: false, error: 'INVALID_ORIGIN' }, 403);
  try {
    const sql = neon(env.NEON_DATABASE_URL);
    const authUser = await getNeonAuthUser(request, env);
    if (!authUser) return json({ ok: false, error: 'UNAUTHORIZED', message: 'Entre no app para ver as aprovações.' }, 401);
    const admin = await applicationAdmin(sql, authUser);
    if (!admin) return json({ ok: false, error: 'FORBIDDEN', message: 'Só administradores aprovam agendamentos da IA.' }, 403);

    if (request.method === 'GET') return listQueue(sql, env);
    if (request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_BODY' }, 400); }
      const decision = body?.decision === 'approve' ? 'approve' : body?.decision === 'reject' ? 'reject' : null;
      if (!decision || !body?.appointment_id) {
        return json({ ok: false, error: 'INVALID_DECISION', message: 'Informe appointment_id e decision (approve/reject).' }, 400);
      }
      const result = await decideReservation(sql, env, {
        appointmentId: String(body.appointment_id),
        decision,
        decidedBy: admin.name || admin.email || 'admin'
      });
      if (!result.ok) return json({ ok: false, error: result.error, message: result.message }, 409);
      return json({
        ok: true,
        decision: result.decision,
        appointment: result.appointment,
        google: result.google
          ? { status: result.google.status, reason: result.google.reason }
          : null,
        message: result.decision === 'approved'
          ? (result.google?.status === 'synced'
              ? 'Agendamento confirmado e espelhado no Google Agenda. A IA já pode confirmar para a cliente.'
              : 'Agendamento confirmado no app. Google Agenda ficou pendente: ' + (result.google?.reason || 'não configurado') + '. A IA já pode confirmar para a cliente.')
          : 'Reserva recusada e horário liberado. A IA deve oferecer outra vaga à cliente.'
      });
    }
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  } catch (error) {
    console.error('[EDDU] agenda approvals failed', error);
    return json({ ok: false, error: 'APPROVALS_FAILED', message: 'Não consegui carregar as aprovações: ' + String(error?.message || error).slice(0, 160) }, 500);
  }
}
