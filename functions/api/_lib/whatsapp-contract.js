// ED & DU — Contrato da IA do WhatsApp (rota A): lógica pura, testável.
//
// A IA da Meta (Meta Business Agent) não lê a agenda sozinha; se o painel
// dela aceitar conector/ferramenta externa, ela chama
// /api/whatsapp/availability com o token WHATSAPP_IA_TOKEN. Este módulo é
// o contrato dessa conversa:
// - gate de token com erro honesto (503 sem token, 401 token errado);
// - frases prontas em português (say_to_client) que a IA pode repetir
//   palavra por palavra — "já confirmo", NUNCA "está agendado" antes da
//   aprovação do Carlos;
// - idempotência: reserva repetida (retry da Meta, cliente chamando de
//   novo) devolve a MESMA reserva aguardando, sem duplicar nem dar 409
//   contra a própria reserva;
// - catálogo (profissionais + serviços reais do Neon) para a IA não
//   precisar adivinhar IDs nem inventar serviço/preço/duração.
//
// Nada aqui acessa banco ou rede; quem consulta o Neon é o endpoint.

import { epochToLocal, parseMarker, reservationState, WHATSAPP_MARKER } from './agenda-availability.js';

// Comparação em tempo constante (token da IA nunca vaza por timing).
export function constantTimeEqual(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export const SAY_FALLBACK = 'Vou confirmar aqui e já te retorno, tá? Não quero te prometer um horário sem certeza.';

// Gate de entrada do endpoint. Retorna null quando pode seguir, ou
// { status, body } com o erro honesto que a IA deve respeitar.
export function whatsappGate(request, env = {}) {
  if (!env.WHATSAPP_IA_TOKEN) {
    return {
      status: 503,
      body: {
        ok: false, error: 'WHATSAPP_IA_NOT_CONFIGURED',
        message: 'A integração com a IA do WhatsApp ainda não foi configurada no painel. Não prometa horário à cliente.',
        say_to_client: SAY_FALLBACK
      }
    };
  }
  const header = request.headers.get('x-whatsapp-ia-token')
    || String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!constantTimeEqual(header, env.WHATSAPP_IA_TOKEN)) {
    return {
      status: 401,
      body: {
        ok: false, error: 'UNAUTHORIZED',
        message: 'Token da IA do WhatsApp inválido. Não prometa horário à cliente.',
        say_to_client: SAY_FALLBACK
      }
    };
  }
  if (!env.NEON_DATABASE_URL) {
    return {
      status: 503,
      body: {
        ok: false, error: 'DATABASE_NOT_CONFIGURED',
        message: 'Agenda indisponível no momento. Não prometa horário à cliente.',
        say_to_client: SAY_FALLBACK
      }
    };
  }
  return null;
}

export function formatDateBR(dateStr) {
  const p = String(dateStr || '').split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}` : String(dateStr || '');
}

// Chave de idempotência opcional que o conector pode mandar (ex.: id da
// conversa/mensagem). Só aceita formato seguro para caber no marcador.
export function normalizeIdempotencyKey(value) {
  const key = String(value || '').trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(key) ? key : null;
}

// Reserva aguardando que pode ser reaproveitada num pedido repetido:
// mesma chave de idempotência, OU mesma cliente + profissional + horário
// de início. Reserva expirada/recusada/aprovada NÃO reaproveita — o
// pedido novo segue o fluxo normal (e pode dar conflito honesto).
export function findReusableReservation(appointments, { clientId, professionalId, startMs, idempotencyKey = null, nowMs = Date.now() } = {}) {
  for (const apt of appointments || []) {
    if (reservationState(apt, nowMs) !== 'aguardando') continue;
    const marker = parseMarker(apt.notes, WHATSAPP_MARKER);
    if (idempotencyKey && marker?.fields?.chave === idempotencyKey) return apt;
    const sameSlot = String(apt.client_id || '') === String(clientId || '')
      && String(apt.professional_id || '') === String(professionalId || '')
      && Date.parse(apt.starts_at) === startMs;
    if (sameSlot) return apt;
  }
  return null;
}

export function reservationExpiry(appointment) {
  const marker = parseMarker(appointment?.notes, WHATSAPP_MARKER);
  return marker?.fields?.expira || null;
}

// ---- Frases prontas para a IA repetir ---------------------------------
// Regra de ouro: antes da aprovação do Carlos, a frase é "segurei o
// horário e já confirmo" — nunca "está agendado/confirmado".

export function sayAvailability({ date, slots = [], alternatives = [], open = true }) {
  if (!open) {
    return alternatives.length
      ? `Nesse dia o salão não abre. Tenho esses horários livres: ${listSlots(alternatives)}. Algum fica bom pra você? Eu seguro e já confirmo.`
      : 'Nesse dia o salão não abre. Quer que eu veja outro dia pra você?';
  }
  if (slots.length) {
    return `No dia ${formatDateBR(date)} tenho esses horários livres: ${listSlots(slots)}. Qual fica melhor pra você? Eu seguro o horário e já confirmo.`;
  }
  if (alternatives.length) {
    return `No dia ${formatDateBR(date)} não tenho mais horário livre pra esse procedimento. Tenho esses: ${listSlots(alternatives)}. Algum fica bom pra você? Eu seguro e já confirmo.`;
  }
  return `No dia ${formatDateBR(date)} não tenho horário livre pra esse procedimento. Quer que eu veja outro dia?`;
}

function listSlots(slots) {
  return slots.slice(0, 6).map(s => `${formatDateBR(s.date)} às ${s.time}`).join(', ');
}

export function sayReserved({ date, time, professionalName = null, serviceNames = null }) {
  const what = serviceNames ? ` pra ${serviceNames}` : '';
  const who = professionalName ? ` com ${professionalName}` : '';
  return `Segurei o horário de ${formatDateBR(date)} às ${time}${who}${what} pra você. Vou confirmar aqui e já te retorno, tá?`;
}

export function sayStatus(state, { date, time } = {}) {
  const when = date && time ? ` de ${formatDateBR(date)} às ${time}` : '';
  switch (state) {
    case 'aguardando':
      return `Seu horário${when} está segurado pra você. Vou confirmar aqui e já te retorno, tá?`;
    case 'aprovada':
      return `Pronto, seu horário${when} está confirmado. Te esperamos no ED & DU!`;
    case 'recusada':
      return `Infelizmente não consegui confirmar esse horário${when}. Quer que eu veja outra vaga pra você?`;
    case 'expirada':
      return `Aquele horário${when} que eu tinha segurado acabou expirando. Quer que eu veja as vagas de novo pra você?`;
    default:
      return SAY_FALLBACK;
  }
}

// Catálogo real para a IA: profissionais, serviços (duração/preço do
// cadastro, estimativa marcada), expediente e regras da reserva.
export function catalogPayload({ professionals = [], services = [], config }) {
  const weekdayNames = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const workingHours = {};
  for (let day = 0; day <= 6; day++) {
    const hours = config.workingHours?.[day] ?? config.workingHours?.[String(day)] ?? null;
    workingHours[weekdayNames[day]] = Array.isArray(hours)
      ? { abre: hours[0], fecha: hours[1] }
      : null;
  }
  return {
    ok: true,
    professionals: professionals.map(p => ({ id: p.id, name: p.name })),
    services: services.map(s => {
      const duration = Number(s.duration_minutes);
      const price = Number(s.price_base ?? s.price);
      return {
        id: s.id,
        name: s.name,
        duration_minutes: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : config.fallbackDurationMinutes,
        duration_estimated: !(Number.isFinite(duration) && duration > 0),
        price: Number.isFinite(price) && price > 0 ? price : null
      };
    }),
    working_hours: workingHours,
    rest_minutes: config.restMinutes,
    hold_minutes: config.holdMinutes,
    message: 'Use só estes profissionais e serviços reais. Para ver horários: action availability com date, professional_id e service_ids. Para segurar: action reserve com nome e WhatsApp da cliente — o horário fica aguardando a aprovação do Carlos; diga "já confirmo", nunca "está agendado" antes da aprovação.'
  };
}

// Resumo local da expiração para a IA/tela ("segura até 15/12 às 14:32").
export function expiryLocal(expiresAtIso) {
  const ms = Date.parse(expiresAtIso || '');
  if (!Number.isFinite(ms)) return null;
  const local = epochToLocal(ms);
  return { date: local.date, time: local.time, label: `${formatDateBR(local.date)} às ${local.time}` };
}
