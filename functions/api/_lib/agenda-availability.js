// ED & DU — Agenda inteligente: motor de disponibilidade (lógica pura, testável).
//
// Pedido do Carlos (13/12/2026): a IA do WhatsApp só oferece horários que
// respeitam (1) a duração aproximada do procedimento, (2) um descanso entre
// um cliente e outro e (3) a aprovação dele antes de confirmar. Este módulo
// é só a matemática: expediente − agendamentos (Neon) − descansos − bloqueios.
// Quem consulta o Neon e grava são os endpoints; aqui nada é inventado —
// sem dado, o resultado é "não sei" (erro), nunca "livre".
//
// Convenções:
// - Instantes são epoch em milissegundos; durações/descansos em minutos.
// - O fuso do salão é America/Sao_Paulo. O expediente é definido em hora
//   local ("09:00"–"19:00") e convertido com o offset real do dia (Intl),
//   sem presumir -03:00 fixo para sempre.

export const AGENDA_TIMEZONE = 'America/Sao_Paulo';

export const AGENDA_DEFAULTS = {
  // Descanso mínimo depois de cada atendimento (minutos). Carlos ajusta.
  restMinutes: 15,
  // Quanto tempo a reserva da IA segura o horário aguardando aprovação.
  holdMinutes: 120,
  // Duração usada quando o serviço não tem duration_minutes cadastrado.
  // É marcada como estimada em tudo que sai daqui — nunca vira "precisa".
  fallbackDurationMinutes: 60,
  // Grade de horários oferecidos à IA (minutos).
  slotStepMinutes: 15,
  // Expediente padrão por dia da semana (0=domingo … 6=sábado), hora local.
  // null = fechado. Sobrescrevível por AGENDA_EXPEDIENTE_JSON no painel.
  workingHours: {
    0: null,
    1: ['09:00', '19:00'],
    2: ['09:00', '19:00'],
    3: ['09:00', '19:00'],
    4: ['09:00', '19:00'],
    5: ['09:00', '19:00'],
    6: ['09:00', '19:00']
  }
};

const MIN = 60_000;

export function agendaConfig(env = {}) {
  const num = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  let workingHours = AGENDA_DEFAULTS.workingHours;
  if (env.AGENDA_EXPEDIENTE_JSON) {
    try {
      const parsed = JSON.parse(env.AGENDA_EXPEDIENTE_JSON);
      if (parsed && typeof parsed === 'object') workingHours = { ...workingHours, ...parsed };
    } catch { /* JSON inválido no painel: mantém o padrão, sem quebrar a agenda */ }
  }
  return {
    restMinutes: num(env.AGENDA_DESCANSO_MIN, AGENDA_DEFAULTS.restMinutes),
    holdMinutes: num(env.AGENDA_RESERVA_MIN, AGENDA_DEFAULTS.holdMinutes) || AGENDA_DEFAULTS.holdMinutes,
    fallbackDurationMinutes: num(env.AGENDA_DURACAO_PADRAO_MIN, AGENDA_DEFAULTS.fallbackDurationMinutes) || AGENDA_DEFAULTS.fallbackDurationMinutes,
    slotStepMinutes: num(env.AGENDA_GRADE_MIN, AGENDA_DEFAULTS.slotStepMinutes) || AGENDA_DEFAULTS.slotStepMinutes,
    workingHours
  };
}

// Offset (minutos) do fuso num instante, via Intl — sem tabela manual.
export function tzOffsetMinutes(epochMs, timeZone = AGENDA_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(new Date(epochMs));
  const get = type => Number(parts.find(p => p.type === type)?.value || 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - epochMs) / MIN);
}

// "2026-12-15" + "09:00" (hora local do salão) → epoch ms.
export function localToEpoch(dateStr, timeStr, timeZone = AGENDA_TIMEZONE) {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  const tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(timeStr || ''));
  if (!dm || !tm) return null;
  const naiveUtc = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]));
  // Primeira aproximação com o offset do próprio instante; refina uma vez
  // para atravessar viradas de horário de verão sem erro de 1h.
  let epoch = naiveUtc - tzOffsetMinutes(naiveUtc, timeZone) * MIN;
  epoch = naiveUtc - tzOffsetMinutes(epoch, timeZone) * MIN;
  return epoch;
}

export function epochToLocal(epochMs, timeZone = AGENDA_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short'
  }).formatToParts(new Date(epochMs));
  const get = type => parts.find(p => p.type === type)?.value || '';
  const weekday = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[get('weekday')] ?? null;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
    weekday
  };
}

// Duração total dos serviços pedidos. Serviço sem duration_minutes usa o
// padrão configurável e marca estimated=true (a IA avisa "aproximadamente").
export function serviceDuration(services, config = AGENDA_DEFAULTS) {
  const list = Array.isArray(services) ? services : [];
  let minutes = 0;
  let estimated = false;
  for (const service of list) {
    const d = Number(service?.duration_minutes);
    if (Number.isFinite(d) && d > 0) minutes += Math.round(d);
    else { minutes += config.fallbackDurationMinutes; estimated = true; }
  }
  if (!list.length) { minutes = config.fallbackDurationMinutes; estimated = true; }
  return { minutes, estimated };
}

// Intervalo ocupado por um atendimento: [início, fim + descanso).
// O descanso é DEPOIS do cliente (o profissional para para descansar),
// então o próximo só pode começar quando o descanso termina — e o próprio
// atendimento novo também precisa caber com o descanso dele antes do
// próximo compromisso (ver fitsAt).
export function busyInterval(startMs, endMs, restMinutes) {
  return { start: startMs, end: endMs + Math.max(0, restMinutes) * MIN };
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

// Um atendimento [start, start+duration) cabe se:
// - está dentro do expediente do dia;
// - não colide com nenhum intervalo ocupado (agendamento+descanso, bloqueio);
// - o descanso DELE (fim → fim+descanso) também não colide com o próximo
//   compromisso nem passa do fim do expediente... com uma exceção honesta:
//   o último cliente do dia pode terminar no fechamento; o descanso dele
//   cai depois do expediente e isso é aceito (ninguém espera depois).
export function fitsAt({ startMs, durationMinutes, busy = [], dayWindow = null, restMinutes = AGENDA_DEFAULTS.restMinutes }) {
  if (!Number.isFinite(startMs) || !(durationMinutes > 0)) return false;
  const endMs = startMs + durationMinutes * MIN;
  if (dayWindow) {
    if (startMs < dayWindow.start || endMs > dayWindow.end) return false;
  }
  const restEndMs = endMs + Math.max(0, restMinutes) * MIN;
  for (const interval of busy) {
    if (overlaps(startMs, endMs, interval.start, interval.end)) return false;
    // Descanso deste atendimento não pode invadir o próximo compromisso.
    if (overlaps(endMs, restEndMs, interval.start, interval.end)) return false;
  }
  return true;
}

// Janela do expediente de um dia local ("2026-12-15") ou null se fechado.
export function dayWindow(dateStr, config = AGENDA_DEFAULTS) {
  const noon = localToEpoch(dateStr, '12:00');
  if (noon == null) return null;
  const { weekday } = epochToLocal(noon);
  const hours = config.workingHours?.[weekday] ?? config.workingHours?.[String(weekday)] ?? null;
  if (!Array.isArray(hours) || hours.length !== 2) return null;
  const start = localToEpoch(dateStr, hours[0]);
  const end = localToEpoch(dateStr, hours[1]);
  if (start == null || end == null || end <= start) return null;
  return { start, end, opensAt: hours[0], closesAt: hours[1], weekday };
}

// Horários livres de um dia para um procedimento de durationMinutes.
// busy: intervalos já expandidos com descanso (busyInterval) + bloqueios crus.
// nowMs: não oferece horário no passado (com folga mínima configurável).
export function freeSlots({ dateStr, durationMinutes, busy = [], config = AGENDA_DEFAULTS, nowMs = Date.now(), minLeadMinutes = 0 }) {
  const window = dayWindow(dateStr, config);
  if (!window) return { open: false, slots: [], window: null };
  const step = Math.max(5, config.slotStepMinutes || 15) * MIN;
  const earliest = nowMs + Math.max(0, minLeadMinutes) * MIN;
  const slots = [];
  for (let start = window.start; start + durationMinutes * MIN <= window.end; start += step) {
    if (start < earliest) continue;
    if (fitsAt({ startMs: start, durationMinutes, busy, dayWindow: window, restMinutes: config.restMinutes })) {
      slots.push(start);
    }
  }
  return { open: true, slots, window };
}

// Próximas vagas reais a partir de um dia, varrendo até maxDays dias.
// Usado quando o horário pedido está ocupado: a IA oferece alternativas
// verdadeiras, nunca inventadas.
export function nextFreeSlots({ fromDateStr, durationMinutes, busyByDate = {}, config = AGENDA_DEFAULTS, nowMs = Date.now(), maxDays = 14, limit = 6 }) {
  const out = [];
  const base = localToEpoch(fromDateStr, '12:00');
  if (base == null) return out;
  for (let offset = 0; offset < maxDays && out.length < limit; offset++) {
    const dateStr = epochToLocal(base + offset * 24 * 60 * MIN).date;
    const { slots } = freeSlots({ dateStr, durationMinutes, busy: busyByDate[dateStr] || [], config, nowMs });
    for (const start of slots) {
      out.push(start);
      if (out.length >= limit) break;
    }
  }
  return out;
}

// ---- Reserva aguardando aprovação -------------------------------------
// A reserva é um appointment status='requested' com um marcador legível em
// notes (appointments não tem coluna metadata no allowlist atual; o mesmo
// padrão de marcador já é usado na foto de referência do visitante).
// Formato: [whatsapp-ia:aguardando-aprovacao expira=2026-12-14T01:00:00.000Z descanso=15 duracao=90 estimada=0]
//         [whatsapp-ia:aprovada em=... por=...] / [whatsapp-ia:recusada ...]
//         [google-agenda:sincronizado evento=...] / [google-agenda:pendente motivo=...]

export const WHATSAPP_MARKER = 'whatsapp-ia';
export const GOOGLE_MARKER = 'google-agenda';

export function buildMarker(kind, state, fields = {}) {
  const parts = Object.entries(fields)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}=${String(v).replace(/[\s\]]+/g, '_')}`);
  return `[${kind}:${state}${parts.length ? ' ' + parts.join(' ') : ''}]`;
}

export function parseMarker(notes, kind) {
  const match = new RegExp(`\\[${kind}:([a-z-]+)((?:\\s+[^\\]]*)?)\\]`).exec(String(notes || ''));
  if (!match) return null;
  const fields = {};
  for (const pair of (match[2] || '').trim().split(/\s+/).filter(Boolean)) {
    const eq = pair.indexOf('=');
    if (eq > 0) fields[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return { state: match[1], fields };
}

export function setMarker(notes, kind, state, fields = {}) {
  const clean = String(notes || '').replace(new RegExp(`\\s*\\[${kind}:[^\\]]*\\]`, 'g'), '').trim();
  const marker = buildMarker(kind, state, fields);
  return clean ? `${clean}\n${marker}` : marker;
}

// Estado da reserva derivado do appointment + marcador + relógio.
// 'aguardando' | 'expirada' | 'aprovada' | 'recusada' | null (não é reserva da IA)
export function reservationState(appointment, nowMs = Date.now()) {
  const marker = parseMarker(appointment?.notes, WHATSAPP_MARKER);
  if (!marker) return null;
  if (marker.state === 'aprovada') return 'aprovada';
  if (marker.state === 'recusada') return 'recusada';
  if (marker.state === 'aguardando-aprovacao') {
    const expires = Date.parse(marker.fields.expira || '');
    if (Number.isFinite(expires) && expires <= nowMs) return 'expirada';
    if (String(appointment.status || '') !== 'requested') return 'aprovada';
    return 'aguardando';
  }
  return null;
}

// Um appointment ocupa a agenda se está confirmado/em andamento/concluído,
// ou se é reserva da IA ainda aguardando aprovação (segura o horário).
// Reserva expirada/recusada/cancelada NÃO ocupa — libera o horário.
export function appointmentOccupies(appointment, nowMs = Date.now()) {
  const status = String(appointment?.status || '').toLowerCase();
  if (['confirmed', 'rescheduled', 'in_progress', 'completed'].includes(status)) return true;
  if (status === 'requested') {
    const state = reservationState(appointment, nowMs);
    // 'requested' sem marcador é pedido do visitante aguardando confirmação:
    // também segura o horário (não oferecer o mesmo slot a outra pessoa).
    return state === null || state === 'aguardando';
  }
  return false;
}

// Intervalos ocupados de uma lista de appointments + bloqueios, já com o
// descanso expandido nos atendimentos (bloqueio é pausa cadastrada: vale
// como está, sem descanso extra).
export function busyIntervals({ appointments = [], blocks = [], restMinutes = AGENDA_DEFAULTS.restMinutes, nowMs = Date.now(), excludeAppointmentId = null }) {
  const out = [];
  for (const apt of appointments) {
    if (excludeAppointmentId && String(apt.id) === String(excludeAppointmentId)) continue;
    if (!appointmentOccupies(apt, nowMs)) continue;
    const start = Date.parse(apt.starts_at);
    const end = Date.parse(apt.ends_at);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      out.push(busyInterval(start, end, restMinutes));
    }
  }
  for (const block of blocks) {
    const start = Date.parse(block.starts_at);
    const end = Date.parse(block.ends_at);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) out.push({ start, end });
  }
  return out.sort((a, b) => a.start - b.start);
}
