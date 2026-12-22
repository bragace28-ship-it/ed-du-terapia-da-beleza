// ED & DU — Importador do Google Agenda do Carlos para a fila de aprovações.
//
// Ideia do Carlos (15/12/2026): a IA do WhatsApp (Meta Business Agent) pede
// nome completo, CPF e e-mail, agenda no Google Calendar dele
// (bragace28@gmail.com, já conectado à IA da Meta) e o app puxa esse
// calendário pelo endereço secreto iCal, lançando cada evento novo como
// agendamento PENDENTE na fila "Aprovações da IA do WhatsApp". Nada vira
// agendamento confirmado sem o Carlos aprovar; recusar não apaga o evento
// do Google. Eventos do Edgard compartilhados nesse calendário entram igual,
// sem conectar a conta do Edgard.
//
// O endereço secreto vive só no segredo GOOGLE_CALENDAR_ICS_URL da
// Cloudflare (Carlos cadastra no painel, nunca no chat). Ele nunca é
// logado, nunca volta para a tela e nunca aparece em mensagem de erro.
// Sem o segredo: estado honesto "calendário não ligado", sem fingir importação.
//
// A reserva importada é um appointment 'requested' com os marcadores
// [whatsapp-ia:aguardando-aprovacao ...] (a fila que já existe) e
// [calendario-ia:importado chave=<UID> hash=<...> nome=... cpf=... ...]
// (dedupe por UID do evento + dados extraídos da descrição/título).
// Sem DDL novo: appointments real NÃO tem service_id nem source
// (confirmado em produção 21/12/2026) — serviço vive em
// appointment_services; origem vai nos marcadores em notes.

import {
  agendaConfig, epochToLocal, localToEpoch, parseMarker, reservationState,
  setMarker, WHATSAPP_MARKER, AGENDA_TIMEZONE
} from './agenda-availability.js';
import { loadCatalog, notifyAdmins } from './agenda-reservations.js';

export const CALENDAR_MARKER = 'calendario-ia';
export const CALENDAR_SECRET_NAME = 'GOOGLE_CALENDAR_ICS_URL';
const CACHE_TTL_MS = 60_000; // cache curto: abrir a fila não martela o Google
const HORIZON_DAYS = 90;

// Texto pronto para o Carlos colar nas Instruções da IA do WhatsApp.
// A tela de conexões mostra o mesmo texto com botão de copiar.
export const WHATSAPP_IA_INSTRUCTION = [
  'Quando uma cliente quiser agendar um horário no salão ED & DU | Terapia da Beleza, siga estas regras:',
  '',
  '1. Antes de agendar, peça e confirme três dados da cliente: nome completo, CPF e e-mail. Se ela não informar algum deles, peça de novo com gentileza. Só agende depois de receber os três.',
  '2. Pergunte também qual serviço ela quer e, se ela souber, com qual profissional (Carlos ou Edgard). Se ela não souber o profissional, não invente: deixe sem profissional.',
  '3. Ao criar o evento no Google Agenda, coloque no título: "Agendamento ED & DU - <nome completo da cliente>".',
  '4. Na descrição do evento, escreva exatamente estas linhas, uma em cada linha, preenchidas com os dados reais da conversa:',
  'Nome completo: <nome completo da cliente>',
  'CPF: <CPF da cliente>',
  'E-mail: <e-mail da cliente>',
  'Serviço: <serviço pedido>',
  'Profissional: <Carlos ou Edgard, somente se a cliente tiver escolhido>',
  'WhatsApp: <número de WhatsApp da cliente, com DDD>',
  '5. Nunca invente nome, CPF, e-mail, serviço ou profissional. Se algum dado faltar, escreva a linha com "não informado" em vez de chutar.',
  '6. Depois de criar o evento, NÃO diga que está confirmado. Diga: "Segurei o horário para você e já te retorno confirmando, tá?" A confirmação final é sempre do Carlos, pelo aplicativo do salão.',
  '7. Se a cliente pedir para cancelar ou mudar o horário, apague ou altere o evento no Google Agenda e avise que vai confirmar o retorno.'
].join('\n');

export function calendarConfigured(env = {}) {
  return Boolean(String(env[CALENDAR_SECRET_NAME] || '').trim());
}

export function normalizeText(value) {
  return String(value || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

// ---- CPF -----------------------------------------------------------------
export function validCpf(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(digits[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return (rest === 10 ? 0 : rest) === Number(digits[len]);
  };
  return check(9) && check(10);
}

// ---- Extração nome/CPF/e-mail/serviço/profissional -----------------------
// A IA do WhatsApp é instruída a escrever linhas rotuladas na descrição.
// Campo ausente vira pendência visível para completar na aprovação —
// nunca é inventado aqui.
function labeled(text, labels) {
  for (const label of labels) {
    const match = new RegExp('^\\s*' + label + '\\s*[:\\-]\\s*(.+?)\\s*$', 'im').exec(text);
    if (match) {
      const value = match[1].replace(/[.;]+$/, '').trim();
      if (value && normalizeText(value) !== 'nao informado') return value;
    }
  }
  return null;
}

export function extractClientData({ summary = '', description = '' } = {}) {
  const text = `${summary}\n${description}`;
  let name = labeled(text, ['nome completo', 'nome da cliente', 'nome do cliente', 'nome', 'cliente']);
  if (!name) {
    // Título no padrão instruído: "Agendamento ED & DU - Maria Silva".
    const title = /agendamento[^-\n]*[-–—]\s*(.+)$/i.exec(String(summary || '').trim());
    if (title && /[a-zà-ÿ]{2,}/i.test(title[1])) name = title[1].trim();
  }
  if (name && !/[a-zà-ÿ]{2,}/i.test(name)) name = null;

  let cpfRaw = labeled(text, ['cpf']);
  if (!cpfRaw) {
    const formatted = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/.exec(text);
    if (formatted) cpfRaw = formatted[0];
  }
  if (!cpfRaw) {
    // 11 dígitos soltos só valem se passarem no dígito verificador
    // (senão é telefone disfarçado, não CPF).
    const bare = /\b\d{11}\b/.exec(text);
    if (bare && validCpf(bare[0])) cpfRaw = bare[0];
  }
  const cpfDigits = cpfRaw ? cpfRaw.replace(/\D/g, '') : '';
  const cpfOk = cpfDigits.length === 11 && validCpf(cpfDigits);

  const emailMatch = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.exec(text);
  const email = (labeled(text, ['e-?mail']) || (emailMatch ? emailMatch[0] : '') || '')
    .trim().toLowerCase().replace(/[.,;]+$/, '') || null;
  const emailOk = Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));

  const phoneRaw = labeled(text, ['whatsapp', 'telefone', 'celular']);
  const phoneDigits = phoneRaw ? phoneRaw.replace(/\D/g, '') : '';

  const data = {
    name: name ? name.slice(0, 120) : null,
    cpf: cpfOk ? cpfDigits : null,
    cpfInvalid: Boolean(cpfRaw && !cpfOk),
    email: emailOk ? email : null,
    phone: phoneDigits.length >= 10 ? phoneDigits : null,
    service: labeled(text, ['servico', 'serviço', 'procedimento']),
    professional: labeled(text, ['profissional', 'com'])
  };
  if (!data.name || !data.service) {
    const manual = extractManualSalonTitle(summary);
    if (manual) {
      if (!data.name) data.name = manual.name;
      if (!data.service) data.service = manual.service;
      data.manual = true;
    }
  }
  data.missing = [
    ...(data.name ? [] : ['nome']),
    ...(data.cpf ? [] : ['cpf']),
    ...(data.email ? [] : ['email'])
  ];
  return data;
}

// Evento pessoal do Carlos (dentista, aniversário...) não entra na fila:
// só entra o que parece agendamento do salão — dados rotulados da instrução
// ou palavras do salão no título/descrição.
const SALON_SERVICES = [
  'coloracao raiz + corte','escova progressiva','progressiva franja','bio reconstrucao',
  'bio nutricao','tratamento capilar','coloracao raiz','coloracao','descoloracao',
  'mechas','progressiva','selagem','alisamento','escova','corte','franja','combo terapia','avaliacao tecnica',
  'reconstrucao','nutricao','hidratacao','cauterizacao','luzes','balayage','ombre',
  'retoque','raiz','lavagem','secagem','penteado','maquiagem','manicure','pedicure',
  'sobrancelha','depilacao','barba'
];
const PERSONAL_WORDS = /aniversario|dentista|medico|consulta medica|consulta com|faculdade|aula|reuniao|compromisso pessoal|folga|feriado|viagem|academia|psicolog|psicoterapia|sessao de terapia|terapia com william|william[^a-z]{0,20}terapia|terapia[^a-z]{0,20}william|exame|banco|cartorio|igreja|culto|almoco em familia|jantar em familia/;
// Serviço do salão de verdade no texto ("terapia" sozinha NÃO conta: é a
// terapia pessoal do Carlos com o William, não o Combo Terapia do salão).
export function salonServiceIn(text) {
  const norm = normalizeText(text);
  return SALON_SERVICES.some(service => norm.includes(service));
}
// Evento pessoal vence qualquer sinal genérico ("agendamento", e-mail na
// descrição): só um serviço do salão explícito salva homônimo — cliente
// William/Jô com selagem/corte entra; William da terapia e Jô pessoal, não.
export function isPersonalEvent(event, extracted = null) {
  const text = normalizeText(`${event?.summary || ''} ${event?.description || ''} ${event?.location || ''}`);
  if (salonServiceIn(`${event?.summary || ''} ${extracted?.service || ''}`)) return false;
  if (PERSONAL_WORDS.test(text)) return true;
  if (/\bwilliam\b/.test(text)) return true; // terapeuta do Carlos, sem serviço do salão
  return false;
}
// Evento manual do Carlos no Google ("Liz selagem", "Progressiva Talita"):
// serviço conhecido do salão + nome da cliente no título, em qualquer ordem.
export function extractManualSalonTitle(summary = '') {
  const title = String(summary || '').trim();
  const norm = normalizeText(title);
  if (!title || PERSONAL_WORDS.test(norm)) return null;
  if (title.includes('|')) {
    const [left, ...rest] = title.split('|').map(v => v.trim());
    const right = rest.join(' | ');
    const svc = extractManualSalonTitle(right.replace(/^agendamento de\s+/i, ''));
    if (left && svc) return { name: left, service: svc.service };
    if (left && /agendamento|atendimento/i.test(right)) return { name: left, service: right.replace(/^agendamento de\s+/i, '') };
  }
  for (const service of SALON_SERVICES) {
    const idx = norm.indexOf(service);
    if (idx < 0) continue;
    // Recorta pelo título original usando contagem de palavras do trecho.
    const before = norm.slice(0, idx).trim();
    const after = norm.slice(idx + service.length).trim();
    let name = '';
    let serviceLabel = service;
    if (after && !before) {
      // "Progressiva franja yve" / "Selagem liz": nome é a última palavra
      // quando o resto ainda é serviço; senão tudo depois é nome.
      const words = after.split(' ');
      if (words.length > 1 && SALON_SERVICES.some(sv => after.startsWith(sv))) {
        name = words[words.length - 1];
        serviceLabel = service + ' ' + words.slice(0, -1).join(' ');
      } else name = after;
    } else if (before && !after) name = before;
    else if (before && after) {
      // "Coloração Raiz + Corte Zulmira": serviço composto até o nome final.
      const words = after.split(' ');
      name = words[words.length - 1];
      serviceLabel = (before + ' ' + service + ' ' + words.slice(0, -1).join(' ')).trim();
    }
    name = name.replace(/^[+\-–—|:]+|[+\-–—|:]+$/g, '').trim();
    if (!name || name.length < 2 || SALON_SERVICES.includes(name)) continue;
    const cap = (v) => v.replace(/\b\p{L}/gu, c => c.toUpperCase());
    return { name: cap(name), service: cap(serviceLabel.replace(/\s+/g, ' ')) };
  }
  return null;
}
export function looksLikeSalonBooking(event, extracted) {
  if (isPersonalEvent(event, extracted)) return false;
  const text = normalizeText(`${event?.summary || ''} ${event?.description || ''}`);
  if (extracted && (extracted.cpf || extracted.email)) return true;
  if (extracted?.service && salonServiceIn(extracted.service)) return true;
  if (extractManualSalonTitle(event?.summary || '')) return true;
  // Padrão da IA do WhatsApp: marca do salão ou dados rotulados da cliente.
  // "Agendamento" sozinho ou só um nome (Jô, William) NÃO basta — é assim
  // que a agenda pessoal vazava para a fila.
  if (/ed\s*&\s*du|terapia da beleza/.test(text)) return true;
  if (/nome completo\s*[:\-]/.test(text) && /agendamento|atendimento|cliente\s*[:\-]/.test(text)) return true;
  return false;
}

// O espelho que o próprio app cria no Google (aprovação da rota antiga)
// não pode voltar como pedido novo — seria duplicar o agendamento.
export function isMirrorEvent(event) {
  const text = normalizeText(`${event?.summary || ''} ${event?.description || ''}`);
  return text.includes('atendimento confirmado no ed & du')
    || text.includes('a agenda oficial e a do aplicativo');
}

// ---- Marcador [calendario-ia:...] -----------------------------------------
const enc = (v) => encodeURIComponent(String(v));
export function buildCalendarMarker(state, fields = {}) {
  const parts = Object.entries(fields)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}=${enc(v)}`);
  return `[${CALENDAR_MARKER}:${state}${parts.length ? ' ' + parts.join(' ') : ''}]`;
}
export function parseCalendarMarker(notes) {
  const match = new RegExp(`\\[${CALENDAR_MARKER}:([a-z-]+)((?:\\s+[^\\]]*)?)\\]`).exec(String(notes || ''));
  if (!match) return null;
  const fields = {};
  for (const pair of (match[2] || '').trim().split(/\s+/).filter(Boolean)) {
    const eq = pair.indexOf('=');
    if (eq > 0) {
      try { fields[pair.slice(0, eq)] = decodeURIComponent(pair.slice(eq + 1)); }
      catch { fields[pair.slice(0, eq)] = pair.slice(eq + 1); }
    }
  }
  return { state: match[1], fields };
}
// Edição manual no app vence a reimportação do Google (Carlos 22/12:
// editou Talita p/ DU + Avaliação Técnica, salvou, e o sync voltou
// Escova progressiva sem profissional). Campos editados na mão vão no
// marcador manual=servico,profissional,horario,cliente e o importador
// nunca sobrescreve esses campos; só atualiza o resto e o cancelamento
// vindo do Google continua valendo.
export function manualFieldsOf(notes) {
  const marker = parseCalendarMarker(notes);
  return new Set(String(marker?.fields?.manual || '').split(',').map(v => v.trim()).filter(Boolean));
}
export function setCalendarMarker(notes, state, fields = {}) {
  const clean = String(notes || '')
    .replace(new RegExp(`\\s*\\[${CALENDAR_MARKER}:[^\\]]*\\]`, 'g'), '').trim();
  const marker = buildCalendarMarker(state, fields);
  return clean ? `${clean}\n${marker}` : marker;
}

// ---- Parse ICS -------------------------------------------------------------
function unfoldIcs(text) {
  return String(text || '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
}
function unescapeIcs(value) {
  return String(value || '')
    .replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\').trim();
}

// DTSTART/DTEND: "...Z" (UTC), ";TZID=America/Sao_Paulo:..." (fuso nomeado),
// flutuante sem fuso (hora do salão) ou VALUE=DATE (dia inteiro).
function parseIcsDateTime(rawValue, params = {}) {
  const value = String(rawValue || '').trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly || params.VALUE === 'DATE') {
    const m = dateOnly || /^(\d{4})(\d{2})(\d{2})/.exec(value);
    if (!m) return null;
    const ms = localToEpoch(`${m[1]}-${m[2]}-${m[3]}`, '00:00');
    return ms == null ? null : { ms, allDay: true };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (z) return { ms: Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0)), allDay: false };
  const tz = params.TZID || AGENDA_TIMEZONE;
  let ms;
  try { ms = localToEpoch(`${y}-${mo}-${d}`, `${h}:${mi}`, tz); }
  catch { ms = localToEpoch(`${y}-${mo}-${d}`, `${h}:${mi}`); }
  if (ms == null) return null;
  return { ms: ms + Number(s || 0) * 1000, allDay: false };
}

function parseDurationMs(value) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(value || '').trim());
  if (!m) return null;
  return ((Number(m[1] || 0) * 24 + Number(m[2] || 0)) * 60 + Number(m[3] || 0)) * 60_000
    + Number(m[4] || 0) * 1000;
}

function parseRrule(value) {
  const rule = {};
  for (const part of String(value || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).toUpperCase();
  }
  return rule;
}

const DAY_CODES = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

// Expande RRULE simples (DAILY/WEEKLY+BYDAY/MONTHLY/YEARLY, INTERVAL,
// COUNT, UNTIL) dentro da janela. Teto de ocorrências para não explodir.
function expandStarts(startMs, rruleValue, fromMs, toMs) {
  if (!rruleValue) return [startMs];
  const rule = parseRrule(rruleValue);
  const freq = rule.FREQ;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [startMs];
  const interval = Math.max(1, Number(rule.INTERVAL || 1));
  const count = rule.COUNT ? Math.max(1, Number(rule.COUNT)) : Infinity;
  const until = rule.UNTIL ? parseIcsDateTime(rule.UNTIL, {})?.ms : null;
  const local = epochToLocal(startMs);
  const starts = [];
  let generated = 0;
  const push = (ms) => {
    generated++;
    if (ms >= fromMs - 24 * 3600_000 && ms <= toMs) starts.push(ms);
  };
  if (freq === 'WEEKLY' && rule.BYDAY) {
    const days = rule.BYDAY.split(',').map(d => DAY_CODES[d.replace(/^[+-]?\d+/, '')])
      .filter(d => d != null).sort((a, b) => a - b);
    // Segunda-feira da semana do início, em data local.
    const startLocalDate = local.date;
    let weekBase = localToEpoch(startLocalDate, local.time) - ((local.weekday + 6) % 7) * 24 * 3600_000;
    for (let week = 0; week < 120 && generated < count; week++) {
      for (const day of days) {
        const offsetDays = (day + 6) % 7;
        const ms = weekBase + offsetDays * 24 * 3600_000;
        if (ms < startMs) continue;
        if (until != null && ms > until) return starts;
        if (ms > toMs && generated >= count) return starts;
        push(ms);
        if (generated >= count || ms > toMs + 7 * 24 * 3600_000) break;
      }
      if (weekBase > toMs) break;
      weekBase += interval * 7 * 24 * 3600_000;
    }
    return starts;
  }
  const stepDays = freq === 'DAILY' ? interval : freq === 'WEEKLY' ? interval * 7 : null;
  let cursor = startMs;
  for (let i = 0; i < 400 && generated < count; i++) {
    if (until != null && cursor > until) break;
    if (cursor > toMs && i > 0) { push(cursor); break; }
    push(cursor);
    if (stepDays) {
      // Avança mantendo a hora local (atravessa virada de fuso sem deslizar).
      const cur = epochToLocal(cursor);
      const nextDate = epochToLocal(localToEpoch(cur.date, '12:00') + stepDays * 24 * 3600_000).date;
      cursor = localToEpoch(nextDate, cur.time);
    } else {
      const cur = epochToLocal(cursor);
      const [y, mo, d] = cur.date.split('-').map(Number);
      const months = freq === 'MONTHLY' ? interval : interval * 12;
      const target = new Date(Date.UTC(y, mo - 1 + months, 1));
      const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      const dateStr = `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
      cursor = localToEpoch(dateStr, cur.time);
    }
    if (cursor == null) break;
  }
  return starts;
}

export function eventKey(event) {
  return event.recurrenceIdMs != null
    ? `${event.uid}@${new Date(event.recurrenceIdMs).toISOString()}`
    : (event.occurrenceStartMs != null && event.recurring
        ? `${event.uid}@${new Date(event.occurrenceStartMs).toISOString()}`
        : event.uid);
}

export function eventHash(event) {
  const raw = ['manual-v2', event.summary, event.description, event.startMs, event.endMs, event.status].join('|');
  let hash = 5381;
  for (let i = 0; i < raw.length; i++) hash = ((hash << 5) + hash + raw.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

// Parse completo: devolve ocorrências (recorrentes expandidas, EXDATE fora,
// override RECURRENCE-ID aplicado, canceladas marcadas) dentro da janela.
export function parseICS(text, { nowMs = Date.now(), horizonDays = HORIZON_DAYS } = {}) {
  const fromMs = nowMs - 24 * 3600_000;
  const toMs = nowMs + horizonDays * 24 * 3600_000;
  const lines = unfoldIcs(text).split(/\r?\n/);
  const rawEvents = [];
  let current = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { current = []; continue; }
    if (line === 'END:VEVENT') { if (current) rawEvents.push(current); current = null; continue; }
    if (!current) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const [name, ...paramParts] = head.split(';');
    const params = {};
    for (const part of paramParts) {
      const eq = part.indexOf('=');
      if (eq > 0) params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, '');
    }
    current.push({ name: name.toUpperCase(), params, value });
  }

  const toEvent = (props) => {
    const get = (name) => props.filter(p => p.name === name);
    const first = (name) => get(name)[0] || null;
    const uid = first('UID')?.value?.trim();
    const startProp = first('DTSTART');
    if (!uid || !startProp) return null;
    const start = parseIcsDateTime(startProp.value, startProp.params);
    if (!start) return null;
    const endProp = first('DTEND');
    const end = endProp ? parseIcsDateTime(endProp.value, endProp.params) : null;
    const durationMs = parseDurationMs(first('DURATION')?.value);
    let endMs = end?.ms ?? (durationMs != null ? start.ms + durationMs : null);
    if (endMs == null || endMs <= start.ms) {
      endMs = start.ms + (start.allDay ? 24 * 3600_000 : 60 * 60_000);
    }
    const recurrenceProp = first('RECURRENCE-ID');
    const recurrence = recurrenceProp ? parseIcsDateTime(recurrenceProp.value, recurrenceProp.params) : null;
    return {
      uid,
      summary: unescapeIcs(first('SUMMARY')?.value || ''),
      description: unescapeIcs(first('DESCRIPTION')?.value || ''),
      location: unescapeIcs(first('LOCATION')?.value || ''),
      status: String(first('STATUS')?.value || 'CONFIRMED').toUpperCase(),
      startMs: start.ms,
      endMs,
      allDay: start.allDay,
      durationMs: endMs - start.ms,
      rrule: first('RRULE')?.value || null,
      exdates: get('EXDATE').flatMap(p => p.value.split(',')
        .map(v => parseIcsDateTime(v.trim(), p.params)?.ms).filter(ms => ms != null)),
      recurrenceIdMs: recurrence?.ms ?? null,
      recurring: Boolean(first('RRULE'))
    };
  };

  const parsed = rawEvents.map(toEvent).filter(Boolean);
  const overrides = new Map();
  for (const event of parsed) {
    if (event.recurrenceIdMs != null) overrides.set(`${event.uid}@${event.recurrenceIdMs}`, event);
  }

  const out = [];
  const emit = (event) => {
    if (event.endMs >= fromMs && event.startMs <= toMs) out.push(event);
  };
  for (const event of parsed) {
    if (event.recurrenceIdMs != null) continue; // override entra pela expansão
    if (!event.rrule) { emit({ ...event, occurrenceStartMs: null }); continue; }
    const exdateSet = new Set(event.exdates);
    for (const occurrenceStartMs of expandStarts(event.startMs, event.rrule, fromMs, toMs)) {
      if (exdateSet.has(occurrenceStartMs)) continue;
      const override = overrides.get(`${event.uid}@${occurrenceStartMs}`);
      if (override) {
        emit({ ...override, recurring: true, occurrenceStartMs });
      } else {
        emit({
          ...event,
          startMs: occurrenceStartMs,
          endMs: occurrenceStartMs + event.durationMs,
          occurrenceStartMs
        });
      }
    }
  }
  // Override cuja ocorrência caiu fora da expansão (ex.: série encurtada):
  // ainda assim vale como evento próprio dentro da janela.
  const emittedKeys = new Set(out.map(e => eventKey(e)));
  for (const event of parsed) {
    if (event.recurrenceIdMs == null) continue;
    const candidate = { ...event, recurring: true, occurrenceStartMs: event.recurrenceIdMs };
    if (!emittedKeys.has(eventKey(candidate))) emit(candidate);
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

// ---- Plano de importação (lógica pura, testável) ---------------------------
// existing: [{ id, key, state, hash, startMs }] com state em
// aguardando|expirada|aprovada|recusada|cancelada.
export function planImport(events, existing, { nowMs = Date.now(), horizonDays = HORIZON_DAYS } = {}) {
  const horizonMs = nowMs + horizonDays * 24 * 3600_000;
  const byKey = new Map(existing.map(item => [item.key, item]));
  const presentKeys = new Set();
  const actions = [];
  for (const event of events) {
    const key = eventKey(event);
    presentKeys.add(key);
    const foundEarly = byKey.get(key) || null;
    if (event.allDay || isMirrorEvent(event)) {
      // Dia inteiro pessoal já importado como pendente sai da fila.
      if (event.allDay && foundEarly && (foundEarly.state === 'aguardando' || foundEarly.state === 'expirada')) {
        actions.push({ type: 'cancel-pending', event, key, existing: foundEarly, reason: 'evento-pessoal-fora-do-salao' });
      } else {
        actions.push({ type: 'ignore', event, key, reason: event.allDay ? 'dia-inteiro' : 'espelho-do-app' });
      }
      continue;
    }
    const extracted = extractClientData(event);
    if (!looksLikeSalonBooking(event, extracted)) {
      // Pessoal já importado antes do filtro reforçado: pendente sai da
      // fila/agenda/IA (histórico mantido); aprovado/real não é tocado.
      if (foundEarly && (foundEarly.state === 'aguardando' || foundEarly.state === 'expirada')) {
        actions.push({ type: 'cancel-pending', event, key, existing: foundEarly, reason: 'evento-pessoal-fora-do-salao' });
      } else {
        actions.push({ type: 'ignore', event, key, reason: 'nao-parece-agendamento-do-salao' });
      }
      continue;
    }
    const found = byKey.get(key) || null;
    const hash = eventHash(event);
    if (event.status === 'CANCELLED') {
      if (!found) actions.push({ type: 'skip', event, key, reason: 'cancelado-sem-registro' });
      else if (found.state === 'aguardando' || found.state === 'expirada') {
        actions.push({ type: 'cancel-pending', event, key, existing: found, reason: 'cancelado-no-calendario' });
      } else if (found.state === 'aprovada' && found.hash !== hash) {
        actions.push({ type: 'flag-cancelled-approved', event, key, existing: found, hash });
      } else actions.push({ type: 'skip', event, key, reason: 'cancelado-ja-refletido' });
      continue;
    }
    if (event.startMs < nowMs - 12 * 3600_000) {
      // Evento pendente movido para o passado: sai da fila como cancelado.
      if (found && (found.state === 'aguardando' || found.state === 'expirada')) {
        actions.push({ type: 'cancel-pending', event, key, existing: found, reason: 'movido-para-o-passado' });
      } else actions.push({ type: 'skip', event, key, reason: 'passado' });
      continue;
    }
    if (!found) { actions.push({ type: 'create', event, key, hash, extracted }); continue; }
    if (found.state === 'recusada' || found.state === 'cancelada') {
      // Recusado pelo Carlos não volta sozinho, mesmo com o evento ainda
      // no Google (recusar não apaga o evento de lá).
      actions.push({ type: 'skip', event, key, reason: 'ja-recusado-ou-cancelado' });
      continue;
    }
    if (found.hash === hash && (!found.needsRepair || found.manual?.size)) { actions.push({ type: 'skip', event, key, reason: found.manual?.size ? 'editado-manualmente-no-app' : 'sem-mudanca' }); continue; }
    if (found.hash === hash && found.needsRepair && found.state !== 'aprovada') {
      // Mesmo evento, mas pedido antigo ficou sem vínculo de serviço/cliente
      // (ex.: "Progressiva franja yve" sem serviço do catálogo): repara na
      // sincronização em vez de pular para sempre como "sem mudança".
      actions.push({ type: 'update', event, key, hash, extracted, existing: found, repair: true });
      continue;
    }
    if (found.state === 'aprovada') {
      // Alterado depois de aprovado: reflete com aviso, sem tocar no
      // agendamento confirmado nem apagar o histórico.
      actions.push({ type: 'flag-changed-approved', event, key, existing: found, hash, extracted });
      continue;
    }
    actions.push({ type: 'update', event, key, hash, extracted, existing: found });
  }
  // Evento pendente que sumiu do calendário (apagado no Google): sai da
  // fila como cancelado, com histórico. Só dentro do horizonte e só se a
  // leitura trouxe eventos (leitura vazia não cancela nada por engano).
  if (events.length) {
    for (const item of existing) {
      if (presentKeys.has(item.key)) continue;
      if (item.state !== 'aguardando' && item.state !== 'expirada') continue;
      if (item.personalTitle) {
        actions.push({ type: 'cancel-pending', event: null, key: item.key, existing: item, reason: 'evento-pessoal-fora-do-salao' });
        continue;
      }
      if (item.startMs < nowMs || item.startMs > horizonMs) continue;
      actions.push({ type: 'cancel-pending', event: null, key: item.key, existing: item, reason: 'apagado-no-calendario' });
    }
  }
  return actions;
}

// ---- Busca do ICS (segredo nunca vaza) -------------------------------------
let icsCache = { at: 0, text: null };

export function resetCalendarCacheForTest() { icsCache = { at: 0, text: null }; }

function calendarError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export async function fetchCalendarIcs(env = {}, { fetchImpl = globalThis.fetch, force = false } = {}) {
  const secret = String(env[CALENDAR_SECRET_NAME] || '').trim();
  if (!secret) {
    throw calendarError('CALENDAR_NOT_CONFIGURED',
      'Calendário não ligado: falta o endereço secreto iCal no painel da Cloudflare (segredo GOOGLE_CALENDAR_ICS_URL).');
  }
  let url;
  try { url = new URL(secret); } catch { url = null; }
  if (!url || url.protocol !== 'https:' || url.hostname !== 'calendar.google.com') {
    // Nunca ecoar o valor cadastrado: ele é a chave do calendário.
    throw calendarError('CALENDAR_URL_INVALID',
      'O endereço secreto do calendário cadastrado no painel não parece um endereço iCal do Google. Confira o segredo GOOGLE_CALENDAR_ICS_URL na Cloudflare (sem colar o endereço no chat).');
  }
  if (!force && icsCache.text && Date.now() - icsCache.at < CACHE_TTL_MS) {
    return { text: icsCache.text, cached: true };
  }
  let response;
  try {
    response = await fetchImpl(url.toString(), {
      headers: { Accept: 'text/calendar, text/plain' },
      cf: { cacheTtl: 60 }
    });
  } catch {
    throw calendarError('CALENDAR_FETCH_FAILED',
      'Não consegui ler o Google Agenda agora (falha de rede). Tente importar de novo em instantes.');
  }
  if (!response || !response.ok) {
    throw calendarError('CALENDAR_FETCH_FAILED',
      `O Google Agenda recusou a leitura (HTTP ${response?.status || 'sem resposta'}). Confira se o endereço secreto iCal continua válido no Google Agenda.`);
  }
  const text = await response.text();
  if (!String(text).includes('BEGIN:VCALENDAR')) {
    throw calendarError('CALENDAR_INVALID_CONTENT',
      'O endereço cadastrado não devolveu um calendário iCal válido. Confira o segredo GOOGLE_CALENDAR_ICS_URL na Cloudflare.');
  }
  icsCache = { at: Date.now(), text };
  return { text, cached: false };
}

// ---- Casamento com cadastro real -------------------------------------------
export function matchByName(rows, wanted, text = '') {
  const target = normalizeText(wanted);
  const haystack = normalizeText(text);
  if (target) {
    const exact = rows.find(row => normalizeText(row.name) === target);
    if (exact) return exact;
    const contained = rows.filter(row => {
      const name = normalizeText(row.name);
      return name && (target.includes(name) || name.includes(target));
    });
    if (contained.length === 1) return contained[0];
    const firstName = target.split(' ')[0];
    const byFirst = rows.filter(row => normalizeText(row.name).split(' ')[0] === firstName);
    if (byFirst.length === 1) return byFirst[0];
    // Apelidos reais do salão -> serviço do catálogo (22/12: "Progressiva
    // Franja" da Yve não casava com "Escova progressiva" e vinha sem serviço).
    const aliases = [
      [/progressiva/, 'escova progressiva'],
      [/selagem/, 'selagem'],
      [/coloracao|raiz/, 'coloracao'],
      [/tratamento capilar|terapia capilar/, 'bio nutricao'],
      [/^escova$/, 'escova']
    ];
    for (const [pattern, catalogName] of aliases) {
      if (!pattern.test(target)) continue;
      const hit = rows.filter(row => normalizeText(row.name).includes(catalogName));
      if (hit.length === 1) return hit[0];
      if (hit.length > 1) {
        const exactish = hit.filter(row => normalizeText(row.name) === catalogName);
        if (exactish.length === 1) return exactish[0];
      }
    }
    return null;
  }
  if (haystack) {
    const inText = rows.filter(row => {
      const name = normalizeText(row.name);
      return name.length >= 3 && haystack.includes(name);
    });
    if (inText.length === 1) return inText[0];
  }
  return null;
}

async function findClient(sql, { cpf, email, name }) {
  if (cpf) {
    const rows = await sql`SELECT id, name, email, cpf, phone FROM public.clients
      WHERE regexp_replace(coalesce(cpf,''), '\\D', '', 'g') = ${cpf}
      ORDER BY created_at ASC NULLS LAST LIMIT 1`;
    if (rows.length) return rows[0];
  }
  if (email) {
    const rows = await sql`SELECT id, name, email, cpf, phone FROM public.clients
      WHERE lower(coalesce(email,'')) = ${email}
      ORDER BY created_at ASC NULLS LAST LIMIT 1`;
    if (rows.length) return rows[0];
  }
  if (name) {
    const rows = await sql`SELECT id, name, email, cpf, phone FROM public.clients
      WHERE lower(name) = ${name.toLowerCase()}
      ORDER BY created_at ASC NULLS LAST LIMIT 2`;
    if (rows.length === 1) return rows[0];
  }
  return null;
}

function existingState(row, nowMs) {
  const calendar = parseCalendarMarker(row.notes);
  if (calendar?.state === 'cancelado') return 'cancelada';
  const state = reservationState(row, nowMs);
  if (state) return state;
  if (['confirmed', 'rescheduled', 'in_progress', 'completed'].includes(String(row.status || '').toLowerCase())) {
    return 'aprovada';
  }
  return 'cancelada';
}

function importNotes(event, extracted, key, hash, config) {
  const missingLabel = { nome: 'nome completo', cpf: 'CPF', email: 'e-mail' };
  const lines = [
    'Pedido pelo WhatsApp, agendado pela IA no Google Agenda — aguardando aprovação do Carlos.',
    event.summary ? `Evento no calendário: ${event.summary}` : null,
    `Nome completo: ${extracted.name || 'não informado'}`,
    `CPF: ${extracted.cpf || (extracted.cpfInvalid ? 'informado, mas inválido — conferir' : 'não informado')}`,
    `E-mail: ${extracted.email || 'não informado'}`,
    extracted.service ? `Serviço: ${extracted.service}` : null,
    extracted.professional ? `Profissional: ${extracted.professional}` : 'Profissional: a definir',
    extracted.missing.length
      ? `Pendência para completar na aprovação: ${extracted.missing.map(m => missingLabel[m]).join(', ')}.`
      : null
  ].filter(Boolean);
  let notes = lines.join('\n');
  // Pendente até o horário do atendimento (não expira em 2h como a reserva
  // da rota A): o evento já está no Google; quem decide é o Carlos.
  notes = setMarker(notes, WHATSAPP_MARKER, 'aguardando-aprovacao', {
    expira: new Date(event.startMs).toISOString(),
    descanso: config.restMinutes,
    duracao: Math.max(1, Math.round(event.durationMs / 60_000)),
    estimada: extracted.service ? 0 : 1,
    origem: 'calendario'
  });
  notes = setCalendarMarker(notes, 'importado', {
    chave: key, hash,
    nome: extracted.name || undefined,
    cpf: extracted.cpf || undefined,
    email: extracted.email || undefined,
    telefone: extracted.phone || undefined,
    servico: extracted.service || undefined,
    profissional: extracted.professional || 'a definir',
    titulo: event.summary || undefined
  });
  return notes;
}

// ---- Importação de verdade (Neon é a autoridade) ----------------------------
let importInFlight = null;
export function importCalendarEvents(sql, env = {}, options = {}) {
  // Abertura do app dispara sync + fila ao mesmo tempo: uma importação por
  // vez neste isolate; chamadas concorrentes esperam o mesmo resultado em
  // vez de disputar updates/links no Neon (500 na abertura, 22/12).
  if (importInFlight) return importInFlight;
  importInFlight = importCalendarEventsOnce(sql, env, options)
    .finally(() => { importInFlight = null; });
  return importInFlight;
}
async function importCalendarEventsOnce(sql, env = {}, { fetchImpl, force = false, nowMs = Date.now() } = {}) {
  if (!calendarConfigured(env)) {
    return {
      ok: false, configured: false, error: 'CALENDAR_NOT_CONFIGURED',
      message: 'Calendário não ligado: falta o endereço secreto iCal no painel da Cloudflare (segredo GOOGLE_CALENDAR_ICS_URL). Nada foi importado.'
    };
  }
  let fetched;
  try {
    fetched = await fetchCalendarIcs(env, { fetchImpl, force });
  } catch (error) {
    return { ok: false, configured: true, error: error.code || 'CALENDAR_FETCH_FAILED', message: error.message };
  }
  const config = agendaConfig(env);
  const events = parseICS(fetched.text, { nowMs });
  const sinceIso = new Date(nowMs - 30 * 24 * 3600_000).toISOString();
  const existingRows = await sql`SELECT a.id, a.client_id, a.professional_id, a.starts_at, a.ends_at, a.status, a.notes,
      (SELECT count(*)::int FROM public.appointment_services aps WHERE aps.appointment_id = a.id) AS service_links
    FROM public.appointments a
    WHERE a.notes LIKE ${'%[' + CALENDAR_MARKER + ':%'} AND a.starts_at > ${sinceIso}
    ORDER BY a.starts_at ASC LIMIT 1000`;
  const existing = existingRows.map(row => {
    const marker = parseCalendarMarker(row.notes);
    return {
      id: row.id, row,
      key: marker?.fields?.chave || '',
      hash: marker?.fields?.hash || '',
      state: existingState(row, nowMs),
      manual: manualFieldsOf(row.notes),
      needsRepair: String(row.status || '') === 'requested' && Number(row.service_links || 0) === 0,
      personalTitle: isPersonalEvent({ summary: marker?.fields?.titulo || '' }),
      startMs: Date.parse(row.starts_at)
    };
  }).filter(item => item.key);

  const actions = planImport(events, existing, { nowMs });
  const { professionals, services } = await loadCatalog(sql);
  const counts = { created: 0, updated: 0, cancelled: 0, flagged: 0, ignored: 0, skipped: 0 };
  const createdLabels = [];

  for (const action of actions) {
    if (action.type === 'ignore') { counts.ignored++; continue; }
    if (action.type === 'skip') { counts.skipped++; continue; }
    const { event, key } = action;

    if (action.type === 'create' || action.type === 'update') {
      const extracted = action.extracted;
      const text = `${event.summary}\n${event.description}`;
      const professional = matchByName(professionals, extracted.professional, text);
      const service = matchByName(services, extracted.service, '') || matchByName(services, null, text);
      const client = await findClient(sql, extracted);
      const notes = importNotes(event, extracted, key, action.hash, config);
      const startIso = new Date(event.startMs).toISOString();
      const endIso = new Date(event.endMs).toISOString();
      if (action.type === 'create') {
        // Dedupe atômico por chave do evento: importar de novo (ou duas
        // aberturas da fila ao mesmo tempo) nunca duplica a pendência.
        const fragment = `chave=${enc(key)}`;
        // Atômico: pendência + serviço na mesma instrução, sob a trava da
        // chave do evento — auto-sync repetido/concorrente não duplica
        // nem deixa pendência sem serviço.
        const inserted = await sql`
          WITH lock AS (SELECT pg_advisory_xact_lock(hashtext(${`eddu-calendario-${key}`}))),
          apt AS (
            INSERT INTO public.appointments (client_id, professional_id, starts_at, ends_at, status, notes)
            SELECT ${client?.id || null}::uuid, ${professional?.id || null}::uuid,
                   ${startIso}::timestamptz, ${endIso}::timestamptz, 'requested', ${notes}
            FROM lock
            WHERE NOT EXISTS (
              SELECT 1 FROM public.appointments WHERE position(${fragment} in coalesce(notes,'')) > 0
            )
            RETURNING id
          ), link AS (
            INSERT INTO public.appointment_services (appointment_id, service_id, price, duration_minutes)
            SELECT apt.id, ${service?.id || null}::uuid,
                   ${Number(service?.price_base ?? service?.price ?? 0)},
                   ${Number(service?.duration_minutes) > 0 ? Number(service.duration_minutes) : Math.round(event.durationMs / 60_000)}
            FROM apt WHERE ${service?.id || null}::uuid IS NOT NULL
            RETURNING appointment_id
          )
          SELECT id FROM apt`;
        if (!inserted.length) { counts.skipped++; continue; }
        counts.created++;
        const local = epochToLocal(event.startMs);
        createdLabels.push(`${extracted.name || event.summary || 'Cliente'} em ${local.date} às ${local.time}`);
      } else {
        // Campo editado manualmente no app não é sobrescrito pelo Google:
        // horário/profissional/cliente/serviço editados ficam; o resto
        // (nome/cpf/email do evento, hash) atualiza normalmente.
        const manual = action.existing.manual || new Set();
        const oldMarker = parseCalendarMarker(action.existing.row?.notes);
        let mergedNotes = notes;
        if (manual.size) {
          const marker = parseCalendarMarker(notes);
          const fields = { ...(marker?.fields || {}), manual: [...manual].join(',') };
          if (manual.has('servico') && oldMarker?.fields?.servico) fields.servico = oldMarker.fields.servico;
          if (manual.has('profissional') && oldMarker?.fields?.profissional) fields.profissional = oldMarker.fields.profissional;
          if (manual.has('cliente') && oldMarker?.fields?.nome) fields.nome = oldMarker.fields.nome;
          mergedNotes = setCalendarMarker(notes, marker?.state || 'importado', fields);
          mergedNotes = `Editado manualmente no app (${[...manual].join(', ')}) — a sincronização do Google não sobrescreve esses campos.\n${mergedNotes}`;
        }
        const keepStart = manual.has('horario') ? action.existing.row.starts_at : startIso;
        const keepEnd = manual.has('horario') ? action.existing.row.ends_at : endIso;
        const updated = await sql`UPDATE public.appointments
          SET starts_at = ${keepStart}::timestamptz, ends_at = ${keepEnd}::timestamptz,
              client_id = CASE WHEN ${manual.has('cliente')}::boolean THEN client_id
                ELSE coalesce(client_id, ${client?.id || null}::uuid) END,
              professional_id = CASE WHEN ${manual.has('profissional')}::boolean THEN professional_id
                ELSE coalesce(${professional?.id || null}::uuid, professional_id) END,
              notes = ${mergedNotes}
          WHERE id = ${action.existing.id} AND status = 'requested'
          RETURNING id`;
        if (updated.length) {
          counts.updated++;
          if (service && !manual.has('servico')) {
            await sql`DELETE FROM public.appointment_services WHERE appointment_id = ${action.existing.id}`;
            await sql`INSERT INTO public.appointment_services (appointment_id, service_id, price, duration_minutes)
              VALUES (${action.existing.id}, ${service.id},
                      ${Number(service.price_base ?? service.price ?? 0)},
                      ${Number(service.duration_minutes) > 0 ? Number(service.duration_minutes) : Math.round(event.durationMs / 60_000)})`;
          }
        } else counts.skipped++;
      }
      continue;
    }

    if (action.type === 'cancel-pending') {
      const row = action.existing.row;
      const marker = parseCalendarMarker(row.notes);
      let notes = setMarker(row.notes, WHATSAPP_MARKER, 'recusada', {
        em: new Date(nowMs).toISOString(), por: 'calendario', motivo: action.reason
      });
      notes = setCalendarMarker(notes, 'cancelado', { ...(marker?.fields || {}), motivo: action.reason });
      const reasonLine = action.reason === 'evento-pessoal-fora-do-salao'
        ? 'Evento pessoal do Carlos (fora do salão): retirado da fila de aprovações e da agenda do salão (histórico mantido).'
        : action.reason === 'apagado-no-calendario'
        ? 'Evento apagado no Google Agenda: saiu da fila de aprovações (histórico mantido).'
        : 'Evento cancelado no Google Agenda: saiu da fila de aprovações (histórico mantido).';
      notes = `${reasonLine}\n${notes}`;
      const updated = await sql`UPDATE public.appointments SET status = 'cancelled', notes = ${notes}
        WHERE id = ${action.existing.id} AND status = 'requested' RETURNING id`;
      if (updated.length) counts.cancelled++; else counts.skipped++;
      continue;
    }

    if (action.type === 'flag-changed-approved' || action.type === 'flag-cancelled-approved') {
      const row = action.existing.row;
      const marker = parseCalendarMarker(row.notes);
      const cancelled = action.type === 'flag-cancelled-approved';
      const local = epochToLocal(event.startMs);
      const warning = cancelled
        ? 'Atenção: o evento foi CANCELADO no Google Agenda depois da aprovação. O agendamento confirmado no app foi mantido — decida você se cancela aqui também.'
        : `Atenção: o evento foi ALTERADO no Google Agenda depois da aprovação (agora ${local.date} às ${local.time}). O agendamento confirmado no app foi mantido como aprovado — ajuste aqui se for o caso.`;
      let notes = setCalendarMarker(row.notes,
        cancelled ? 'cancelado-apos-aprovacao' : 'alterado-apos-aprovacao',
        { ...(marker?.fields || {}), hash: action.hash, em: new Date(nowMs).toISOString() });
      notes = `${warning}\n${notes}`;
      await sql`UPDATE public.appointments SET notes = ${notes} WHERE id = ${action.existing.id}`;
      counts.flagged++;
      await notifyAdmins(sql, {
        title: cancelled ? 'Evento aprovado foi cancelado no Google Agenda' : 'Evento aprovado mudou no Google Agenda',
        message: warning,
        type: 'calendar_import_warning',
        metadata: { appointment_id: action.existing.id }
      }).catch(error => console.error('[EDDU] notifyAdmins calendário falhou', error));
      continue;
    }
  }

  if (counts.created) {
    await notifyAdmins(sql, {
      title: 'Agendamento do WhatsApp aguardando sua aprovação',
      message: `${counts.created} pedido(s) novo(s) vieram do Google Agenda: ${createdLabels.slice(0, 3).join('; ')}. Aprove ou recuse na fila do app — nada está confirmado ainda.`,
      type: 'whatsapp_booking_approval',
      metadata: { source: 'whatsapp-calendario', created: counts.created }
    }).catch(error => console.error('[EDDU] notifyAdmins importação falhou', error));
  }

  return {
    ok: true, configured: true, cached: fetched.cached, counts,
    message: counts.created || counts.updated || counts.cancelled
      ? `Calendário lido: ${counts.created} pedido(s) novo(s) na fila, ${counts.updated} atualizado(s), ${counts.cancelled} cancelado(s) no Google.`
      : 'Calendário lido: nenhum pedido novo — a fila já estava em dia (importar de novo não duplica).'
  };
}

// ---- Completar/vincular a cliente na aprovação ------------------------------
// Nome é obrigatório para aprovar; CPF/e-mail faltando viram pendência
// registrada (não travam o salão), mas CPF informado inválido bloqueia
// com erro claro. Cliente existente é vinculada por CPF → e-mail → nome
// exato; cadastro novo só com dados reais do evento/tela.
export async function completeClientForApproval(sql, { appointmentId, overrides = {} }) {
  const rows = await sql`SELECT id, client_id, professional_id, starts_at, ends_at, status, notes
    FROM public.appointments WHERE id = ${appointmentId} LIMIT 1`;
  if (!rows.length) return { ok: false, error: 'NOT_FOUND', message: 'Reserva não encontrada.' };
  const appointment = rows[0];
  const marker = parseCalendarMarker(appointment.notes);
  if (!marker) return { ok: true, appointment, client: null, missing: [], calendar: false };

  const clean = (v) => String(v ?? '').trim();
  const name = clean(overrides.name) || marker.fields.nome || '';
  const cpfRaw = clean(overrides.cpf) || marker.fields.cpf || '';
  let cpfDigits = cpfRaw.replace(/\D/g, '');
  let email = (clean(overrides.email) || marker.fields.email || '').toLowerCase();
  const warnings = [];
  const phone = (clean(overrides.phone) || marker.fields.telefone || '').replace(/\D/g, '');

  if (!name) {
    return {
      ok: false, error: 'CLIENT_NAME_REQUIRED', calendar: true,
      message: 'Falta o nome completo da cliente neste pedido do calendário. Complete o nome no cartão e aprove de novo — nada foi confirmado ainda.'
    };
  }
  // CPF/e-mail só são exigidos quando a cliente baixar o app e se
  // cadastrar (regra do Carlos, 22/12, cliente na cadeira): faltando ou
  // inválido aqui vira aviso e NÃO bloqueia aprovar/abrir atendimento.
  // Dado inválido não é gravado.
  if (cpfDigits && !validCpf(cpfDigits)) {
    warnings.push('o CPF informado não passou na conferência e não foi gravado — complete quando a cliente se cadastrar no app');
    cpfDigits = '';
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    warnings.push('o e-mail informado não parece válido e não foi gravado — complete quando a cliente se cadastrar no app');
    email = '';
  }

  let client = await findClient(sql, {
    cpf: cpfDigits || null, email: email || null, name
  });
  if (client) {
    const storedCpf = String(client.cpf || '').replace(/\D/g, '');
    if (cpfDigits && storedCpf && storedCpf !== cpfDigits) {
      warnings.push(`o CPF do pedido difere do CPF já cadastrado de ${client.name} — mantive o cadastrado, confira na ficha depois`);
      cpfDigits = '';
    }
    // Completa só campo vazio do cadastro; nunca sobrescreve dado existente.
    await sql`UPDATE public.clients SET
        cpf = CASE WHEN coalesce(cpf,'') = '' AND ${cpfDigits || null}::text IS NOT NULL THEN ${cpfDigits || null} ELSE cpf END,
        email = CASE WHEN coalesce(email,'') = '' AND ${email || null}::text IS NOT NULL THEN ${email || null} ELSE email END,
        phone = CASE WHEN coalesce(phone,'') = '' AND ${phone || null}::text IS NOT NULL THEN ${phone || null} ELSE phone END
      WHERE id = ${client.id}`;
    if (email && client.email && String(client.email).toLowerCase() !== email) {
      warnings.push('o e-mail do pedido é diferente do e-mail já cadastrado da cliente (mantive o cadastrado)');
    }
  } else {
    const created = await sql`INSERT INTO public.clients (name, cpf, email, phone, active)
      VALUES (${name.slice(0, 120)}, ${cpfDigits || null}, ${email || null}, ${phone || null}, true)
      RETURNING id, name, email, cpf, phone`;
    client = created[0];
  }

  const professionalId = clean(overrides.professional_id) || null;
  const serviceId = clean(overrides.service_id) || null;
  if (professionalId) {
    const found = await sql`SELECT id FROM public.professionals WHERE id = ${professionalId} LIMIT 1`;
    if (!found.length) return { ok: false, error: 'PROFESSIONAL_NOT_FOUND', calendar: true, message: 'Profissional escolhido não existe no cadastro. Atualize a fila e tente de novo.' };
  }
  let effectiveServiceId = serviceId;
  if (!effectiveServiceId && marker.fields.servico) {
    // Serviço veio em texto no evento (ex.: Progressiva Franja) mas sem
    // vínculo: casa com o catálogo na aprovação, sem exigir escolha manual.
    const links = await sql`SELECT count(*)::int AS n FROM public.appointment_services WHERE appointment_id = ${appointmentId}`;
    if (!Number(links[0]?.n || 0)) {
      const catalog = await loadCatalog(sql).catch(() => ({ services: [] }));
      effectiveServiceId = matchByName(catalog.services, marker.fields.servico, marker.fields.titulo || '')?.id || null;
    }
  }
  if (effectiveServiceId) {
    const found = await sql`SELECT id, duration_minutes, price_base, price FROM public.services WHERE id = ${effectiveServiceId} LIMIT 1`;
    if (!found.length) return { ok: false, error: 'SERVICE_NOT_FOUND', calendar: true, message: 'Serviço escolhido não existe no cadastro. Atualize a fila e tente de novo.' };
    await sql`DELETE FROM public.appointment_services WHERE appointment_id = ${appointmentId}`;
    await sql`INSERT INTO public.appointment_services (appointment_id, service_id, price, duration_minutes)
      VALUES (${appointmentId}, ${effectiveServiceId},
              ${Number(found[0].price_base ?? found[0].price ?? 0)},
              ${Number(found[0].duration_minutes) > 0 ? Number(found[0].duration_minutes) : 60})`;
  }
  await sql`UPDATE public.appointments SET
      client_id = ${client.id}::uuid,
      professional_id = coalesce(${professionalId}::uuid, professional_id)
    WHERE id = ${appointmentId}`;

  const missing = [
    ...(cpfDigits ? [] : ['cpf']),
    ...(email ? [] : ['email'])
  ];
  return { ok: true, appointment, client, missing, warnings, calendar: true };
}
