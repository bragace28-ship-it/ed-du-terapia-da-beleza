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
import { decideReservation, checkReservationApproval, json, loadCatalog } from './_lib/agenda-reservations.js';
import {
  calendarConfigured, completeClientForApproval, importCalendarEvents,
  parseCalendarMarker, WHATSAPP_IA_INSTRUCTION
} from './_lib/calendar-import.js';

function checkOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

async function applicationAdmin(sql, authUser) {
  const rows = await sql`SELECT id, auth_user_id, name, email, role, status FROM public.app_users WHERE auth_user_id = ${authUser.id} OR lower(email) = ${authUser.email} ORDER BY CASE WHEN auth_user_id = ${authUser.id} THEN 0 ELSE 1 END LIMIT 2`;
  if (rows.length !== 1) return null;
  if (!rows[0].auth_user_id && !authUser.emailVerified) return null; // casou só pelo e-mail
  const user = rows[0];
  if (!['active', 'ativo'].includes(String(user.status || '').toLowerCase())) return null;
  if (user.auth_user_id && String(user.auth_user_id) !== authUser.id) return null;
  if (!['admin', 'owner', 'super_admin', 'administrator'].includes(String(user.role || '').toLowerCase())) return null;
  return user;
}

async function listQueue(sql, env, calendarImport = null) {
  const rows = await sql`SELECT a.id, a.starts_at, a.ends_at, a.status, a.notes, a.professional_id,
      c.name AS client_name, c.phone AS client_phone, p.name AS professional_name,
      coalesce(string_agg(s.name, ' + ' ORDER BY s.name), '') AS service_names
    FROM public.appointments a
    LEFT JOIN public.clients c ON c.id = a.client_id
    LEFT JOIN public.professionals p ON p.id = a.professional_id
    LEFT JOIN public.appointment_services aps ON aps.appointment_id = a.id
    LEFT JOIN public.services s ON s.id = aps.service_id
    WHERE a.status = 'requested'
      AND a.notes LIKE '%[whatsapp-ia:aguardando-aprovacao%'
      -- Filtra ANTES do LIMIT: expirada velha não empurra pendente para
      -- fora da fila. Fica quem ainda aguarda, expirou há <7 dias, ou é
      -- pedido do calendário de até 12h atrás.
      AND (
        coalesce(CASE WHEN (regexp_match(a.notes, 'expira=([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z)'))[1] IS NOT NULL
          THEN (regexp_match(a.notes, 'expira=([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z)'))[1]::timestamptz
          ELSE 'infinity'::timestamptz END, 'infinity'::timestamptz) > now() - interval '7 days'
        OR a.starts_at > now() - interval '12 hours'
      )
    GROUP BY a.id, c.name, c.phone, p.name
    ORDER BY a.starts_at ASC
    LIMIT 200`;
  const now = Date.now();
  const items = rows.map(row => {
    const marker = parseMarker(row.notes, WHATSAPP_MARKER);
    const google = parseMarker(row.notes, GOOGLE_MARKER);
    const calendar = parseCalendarMarker(row.notes);
    const startMs = Date.parse(row.starts_at);
    const local = epochToLocal(startMs);
    // Dados lidos do evento do calendário (só a equipe vê; CPF/e-mail
    // nunca saem daqui para a cliente nem para fora do app).
    const calendarData = calendar ? {
      name: calendar.fields.nome || null,
      cpf: calendar.fields.cpf || null,
      email: calendar.fields.email || null,
      phone: calendar.fields.telefone || null,
      service: calendar.fields.servico || null,
      professional: calendar.fields.profissional || 'a definir',
      title: calendar.fields.titulo || null,
      missing: [
        ...(calendar.fields.nome ? [] : ['nome']),
        ...(calendar.fields.cpf ? [] : ['cpf']),
        ...(calendar.fields.email ? [] : ['email'])
      ]
    } : null;
    const rawState = reservationState(row, now);
    // Pedido do calendário continua aprovável nas 12h depois do início
    // (Carlos abrindo a fila no dia do atendimento).
    const state = calendar && rawState === 'expirada' && startMs > now - 12 * 3600_000
      ? 'aguardando' : rawState;
    return {
      id: row.id,
      state,
      origin: calendar ? 'calendario' : 'whatsapp',
      calendar: calendarData,
      client_name: row.client_name || calendarData?.name || 'Cliente',
      client_phone: row.client_phone || calendarData?.phone || null,
      professional_name: row.professional_name || null,
      service_names: row.service_names || calendarData?.service || null,
      date: local.date,
      time: local.time,
      duration_minutes: Math.max(1, Math.round((Date.parse(row.ends_at) - startMs) / 60_000)),
      duration_estimated: marker?.fields?.estimada === '1',
      rest_minutes: Number(marker?.fields?.descanso || 15),
      expires_at: marker?.fields?.expira || null,
      has_professional: Boolean(row.professional_id),
      has_service: Boolean(row.service_names || calendarData?.service),
      service_linked: Boolean(row.service_names),
      google: google ? { state: google.state, reason: google.fields?.motivo || null } : null
    };
  }).filter(item => item.state === 'aguardando' || item.state === 'expirada');
  // Expirada só aparece se for recente (7 dias): sem isso a fila acumula
  // reserva velha para sempre e empurra as aguardando para fora do LIMIT.
  const recentExpired = items.filter(i => i.state === 'expirada'
    && Date.parse(i.expires_at || '') > now - 7 * 24 * 3600_000);
  const catalog = await loadCatalog(sql).catch(() => ({ professionals: [], services: [] }));
  return json({
    ok: true,
    pending: items.filter(i => i.state === 'aguardando'),
    expired: recentExpired,
    professionals: catalog.professionals.map(p => ({ id: p.id, name: p.name })),
    services: catalog.services.map(s => ({ id: s.id, name: s.name })),
    calendar_import: calendarImport
      ? {
          ok: calendarImport.ok,
          configured: calendarImport.configured,
          counts: calendarImport.counts || null,
          message: calendarImport.message || null
        }
      : null,
    whatsapp_ia_instruction: WHATSAPP_IA_INSTRUCTION,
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
      google_drive: Boolean(env.GOOGLE_DRIVE_CLIENT_ID && env.GOOGLE_DRIVE_CLIENT_SECRET && env.GOOGLE_DRIVE_REFRESH_TOKEN),
      // Importador do calendário: o endereço secreto nunca volta para a
      // tela — só se ele existe no painel e o resultado da última leitura.
      calendar_import: calendarConfigured(env),
      calendar_import_detail: calendarConfigured(env)
        ? 'endereço secreto iCal no painel — a leitura prova ao importar'
        : 'calendário não ligado: falta o segredo GOOGLE_CALENDAR_ICS_URL no painel da Cloudflare'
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

    if (request.method === 'GET') {
      // Abrir a agenda/fila puxa o calendário quando o segredo existe
      // (cache curto no importador). Falha de leitura não esconde a fila:
      // o erro real vai junto, em português, sem o endereço secreto.
      let calendarImport = null;
      if (calendarConfigured(env)) {
        calendarImport = await importCalendarEvents(sql, env).catch(error => ({
          ok: false, configured: true, error: 'CALENDAR_IMPORT_FAILED',
          message: 'Não consegui importar do calendário agora: ' + String(error?.message || error).slice(0, 160)
        }));
      }
      try {
        return await listQueue(sql, env, calendarImport);
      } catch (queueError) {
        // Falha transitória de banco na abertura não vira 500 seco:
        // uma nova tentativa; se repetir, o erro real sobe.
        console.warn('[EDDU] agenda queue retry', String(queueError?.message || queueError).slice(0, 160));
        return listQueue(sql, env, calendarImport);
      }
    }
    if (request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_BODY' }, 400); }
      if (body?.action === 'import_calendar') {
        const result = await importCalendarEvents(sql, env, { force: true });
        if (!result.ok) {
          return json({ ok: false, error: result.error, message: result.message, configured: result.configured },
            result.configured ? 502 : 503);
        }
        return json({ ok: true, counts: result.counts, message: result.message });
      }
      const decision = body?.decision === 'approve' ? 'approve' : body?.decision === 'reject' ? 'reject' : null;
      if (!decision || !body?.appointment_id) {
        return json({ ok: false, error: 'INVALID_DECISION', message: 'Informe appointment_id e decision (approve/reject).' }, 400);
      }
      // Pedido vindo do calendário: completar/vincular a cliente pelo
      // CPF/e-mail/nome (campos do cartão corrigem o que a IA escreveu)
      // antes de confirmar. Nome faltando ou CPF inválido bloqueia aqui,
      // com erro claro na tela — nada é confirmado pela metade.
      let completion = null;
      if (decision === 'approve') {
        // Conflito/expediente ANTES de completar cliente ou espelhar:
        // recusa aqui não deixa mutação pela metade.
        const precheck = await checkReservationApproval(sql, env, {
          appointmentId: String(body.appointment_id),
          override: body.override === true,
          overrideReason: body.override_reason || body.overrideReason || '',
          professionalId: body.professional_id || null
        });
        if (!precheck.ok) {
          return json({ ok: false, error: precheck.error, message: precheck.message, needs_override: !!precheck.needs_override }, 409);
        }
        completion = await completeClientForApproval(sql, {
          appointmentId: String(body.appointment_id),
          overrides: {
            name: body.client_name, cpf: body.client_cpf, email: body.client_email,
            phone: body.client_phone,
            professional_id: body.professional_id, service_id: body.service_id
          }
        });
        if (!completion.ok) {
          return json({ ok: false, error: completion.error, message: completion.message }, 409);
        }
      }
      const result = await decideReservation(sql, env, {
        appointmentId: String(body.appointment_id),
        decision,
        decidedBy: admin.name || admin.email || 'admin',
        override: body.override === true,
        overrideReason: body.override_reason || body.overrideReason || ''
      });
      if (!result.ok) return json({ ok: false, error: result.error, message: result.message, needs_override: !!result.needs_override }, 409);
      const missingLabel = { cpf: 'CPF', email: 'e-mail' };
      const pendingNote = completion?.missing?.length
        ? ` ${completion.missing.map(m => missingLabel[m]).join(' e ')} fica para quando a cliente baixar o app e se cadastrar — não bloqueou o atendimento.`
        : '';
      const warningNote = completion?.warnings?.length
        ? ' Atenção: ' + completion.warnings.join('; ') + '.'
        : '';
      return json({
        ok: true,
        decision: result.decision,
        appointment: result.appointment,
        google: result.google
          ? { status: result.google.status, reason: result.google.reason }
          : null,
        automation: result.automation || null,
        message: (result.decision === 'approved' && result.automation?.draft_command?.created
            ? 'Comanda rascunho criada com os serviços aprovados — confira antes de cobrar. '
            : '') + (result.decision === 'approved'
          ? (result.fromCalendar
              ? 'Agendamento confirmado no app, com a cliente vinculada/cadastrada. O evento já estava no Google Agenda, nada foi duplicado. A IA já pode confirmar para a cliente.' + pendingNote + warningNote
              : result.google?.status === 'synced'
                ? 'Agendamento confirmado e espelhado no Google Agenda. A IA já pode confirmar para a cliente.'
                : 'Agendamento confirmado no app. Google Agenda ficou pendente: ' + (result.google?.reason || 'não configurado') + '. A IA já pode confirmar para a cliente.')
          : (result.fromCalendar
              ? 'Pedido recusado e fora da fila. O evento continua no Google Agenda (recusar aqui não apaga lá) — apague ou altere lá se quiser liberar o horário para a IA oferecer de novo.'
              : 'Reserva recusada e horário liberado. A IA deve oferecer outra vaga à cliente.'))
      });
    }
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  } catch (error) {
    console.error('[EDDU] agenda approvals failed', error);
    return json({ ok: false, error: 'APPROVALS_FAILED', message: 'Não consegui carregar as aprovações: ' + String(error?.message || error).slice(0, 160) }, 500);
  }
}
