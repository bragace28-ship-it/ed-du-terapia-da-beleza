// ED & DU — Google Agenda como espelho (nunca autoridade).
//
// O Neon decide a agenda; ao confirmar um agendamento, este módulo cria ou
// atualiza o evento correspondente no Google Calendar do Carlos
// (bragace28@gmail.com), com o Edgard (fedgard67@gmail.com) como convidado.
// Sem OAuth configurado no painel, devolve { status:'pending',
// reason:'GOOGLE_CALENDAR_NOT_CONFIGURED' } — pendência visível, nunca
// sincronização fingida. Credenciais só por variáveis de ambiente:
// GOOGLE_CALENDAR_CLIENT_ID / GOOGLE_CALENDAR_CLIENT_SECRET /
// GOOGLE_CALENDAR_REFRESH_TOKEN / GOOGLE_CALENDAR_ID (padrão 'primary').

export const GOOGLE_CALENDAR_GUEST = 'fedgard67@gmail.com';

export function googleCalendarConfigured(env = {}) {
  return Boolean(env.GOOGLE_CALENDAR_CLIENT_ID && env.GOOGLE_CALENDAR_CLIENT_SECRET && env.GOOGLE_CALENDAR_REFRESH_TOKEN);
}

async function accessToken(env, fetchImpl) {
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CALENDAR_CLIENT_ID,
      client_secret: env.GOOGLE_CALENDAR_CLIENT_SECRET,
      refresh_token: env.GOOGLE_CALENDAR_REFRESH_TOKEN,
      grant_type: 'refresh_token'
    })
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) {
    const detail = String(out.error_description || out.error || res.status || '').slice(0, 160);
    throw new Error('GOOGLE_CALENDAR_AUTH_FAILED' + (detail ? ': ' + detail : ''));
  }
  return out.access_token;
}

// Cria (ou atualiza, se eventId vier) o evento-espelho de um agendamento
// confirmado. Retorna sempre um objeto de estado; nunca lança para o
// chamador — falha de espelho não desfaz o agendamento no Neon, só fica
// registrada como pendente para tentar de novo.
export async function mirrorAppointmentToGoogle(env, appointment, { fetchImpl = fetch } = {}) {
  if (!googleCalendarConfigured(env)) {
    return { status: 'pending', reason: 'GOOGLE_CALENDAR_NOT_CONFIGURED', eventId: null };
  }
  const calendarId = encodeURIComponent(env.GOOGLE_CALENDAR_ID || 'primary');
  const summary = appointment.summary || 'Atendimento ED & DU';
  // Id determinístico derivado do agendamento: repetir o espelho (retry,
  // aprovação refeita) atualiza o MESMO evento em vez de duplicar no Google.
  const deterministicId = 'eddu' + String(appointment.id || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const body = {
    ...(appointment.eventId ? {} : { id: deterministicId }),
    summary,
    description: appointment.description || 'Agendamento confirmado no ED & DU | Terapia da Beleza. A agenda oficial é a do aplicativo.',
    start: { dateTime: new Date(appointment.startsAt).toISOString(), timeZone: 'America/Sao_Paulo' },
    end: { dateTime: new Date(appointment.endsAt).toISOString(), timeZone: 'America/Sao_Paulo' },
    attendees: [{ email: GOOGLE_CALENDAR_GUEST }],
    extendedProperties: { private: { edduAppointmentId: String(appointment.id || '') } }
  };
  try {
    const token = await accessToken(env, fetchImpl);
    const isUpdate = Boolean(appointment.eventId);
    const url = `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events${isUpdate ? '/' + encodeURIComponent(appointment.eventId) : ''}?sendUpdates=none`;
    let res = await fetchImpl(url, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    let out = await res.json().catch(() => ({}));
    if (!isUpdate && res.status === 409) {
      // Evento já criado numa tentativa anterior: atualiza o mesmo id.
      const { id: _ignored, ...patchBody } = body;
      res = await fetchImpl(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${encodeURIComponent(deterministicId)}?sendUpdates=none`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(patchBody)
      });
      out = await res.json().catch(() => ({}));
    }
    if (!res.ok || !out.id) {
      const detail = String(out?.error?.message || res.status || '').slice(0, 160);
      return { status: 'pending', reason: 'GOOGLE_CALENDAR_SYNC_FAILED' + (detail ? ': ' + detail : ''), eventId: appointment.eventId || null };
    }
    return { status: 'synced', reason: null, eventId: out.id };
  } catch (error) {
    return { status: 'pending', reason: String(error?.message || 'GOOGLE_CALENDAR_SYNC_FAILED').slice(0, 200), eventId: appointment.eventId || null };
  }
}
