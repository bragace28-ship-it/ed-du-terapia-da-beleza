// Smoke do importador do Google Agenda -> fila de aprovações.
// Fixtures sintéticas marcadas como teste; nenhum Neon, nenhuma rede real
// (fetch e sql são falsos). Prova: parse ICS (simples/TZID/UTC/flutuante/
// recorrente com EXDATE e override cancelado), extração nome/CPF/e-mail,
// dedupe por UID, cancelado/alterado sem apagar histórico aprovado,
// aprovação com conflito e fora do expediente, sem segredo = honesto e
// endereço secreto nunca vazado em erro.
import assert from 'node:assert/strict';
import {
  WHATSAPP_IA_INSTRUCTION, calendarConfigured, completeClientForApproval,
  eventHash, eventKey, extractClientData, fetchCalendarIcs,
  importCalendarEvents, looksLikeSalonBooking, manualFieldsOf, parseCalendarMarker,
  parseICS, planImport, resetCalendarCacheForTest, setCalendarMarker, validCpf
} from '../functions/api/_lib/calendar-import.js';
import { epochToLocal, setMarker } from '../functions/api/_lib/agenda-availability.js';
import { decideReservation } from '../functions/api/_lib/agenda-reservations.js';

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log('ok -', label); };
const checkAsync = async (label, fn) => { await fn(); passed++; console.log('ok -', label); };

const NOW = Date.parse('2026-12-15T12:00:00Z'); // terça 09:00 no salão
const CPF_OK = '529.982.247-25'; // CPF sintético de teste, dígito válido

const ICS_SIMPLES = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//teste//smoke//PT',
  'BEGIN:VEVENT',
  'UID:evento-teste-1@google.com',
  'DTSTART;TZID=America/Sao_Paulo:20261216T140000',
  'DTEND;TZID=America/Sao_Paulo:20261216T150000',
  'SUMMARY:Agendamento ED & DU - Maria Teste Silva',
  'DESCRIPTION:Nome completo: Maria Teste Silva\\nCPF: ' + CPF_OK +
    '\\nE-mail: Maria.Teste@Exemplo.com\\nServiço: Corte\\nProfissional: Edgard' +
    '\\nWhatsApp: 11 99999-0000',
  'STATUS:CONFIRMED',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:evento-utc@google.com',
  'DTSTART:20261217T170000Z', // 14:00 no salão
  'DTEND:20261217T180000Z',
  'SUMMARY:Atendimento ED & DU',
  'DESCRIPTION:Cliente: Ana Teste\\nCPF: 52998224725\\nE-mail: ana@exemplo.com',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:evento-flutuante@google.com',
  'DTSTART:20261218T100000', // sem fuso = hora do salão
  'DURATION:PT45M',
  'SUMMARY:Agendamento - Bia Teste',
  'DESCRIPTION:Nome completo: Bia Teste',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:aniversario-teste@google.com',
  'DTSTART;VALUE=DATE:20261220',
  'DTEND;VALUE=DATE:20261221',
  'SUMMARY:Aniversário da mãe',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:pessoal-teste@google.com',
  'DTSTART;TZID=America/Sao_Paulo:20261216T090000',
  'DTEND;TZID=America/Sao_Paulo:20261216T100000',
  'SUMMARY:Consulta no dentista',
  'DESCRIPTION:Levar carteirinha',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:espelho-teste@google.com',
  'DTSTART;TZID=America/Sao_Paulo:20261216T160000',
  'DTEND;TZID=America/Sao_Paulo:20261216T170000',
  'SUMMARY:ED & DU — Maria Teste Silva · Corte',
  'DESCRIPTION:Atendimento confirmado no ED & DU | Terapia da Beleza.\\nA agenda oficial é a do aplicativo.',
  'END:VEVENT',
  'END:VCALENDAR'
].join('\r\n');

check('parse ICS: TZID, UTC e flutuante caem na hora certa do salão', () => {
  const events = parseICS(ICS_SIMPLES, { nowMs: NOW });
  const byUid = Object.fromEntries(events.map(e => [e.uid, e]));
  assert.equal(epochToLocal(byUid['evento-teste-1@google.com'].startMs).time, '14:00');
  assert.equal(epochToLocal(byUid['evento-utc@google.com'].startMs).time, '14:00');
  assert.equal(epochToLocal(byUid['evento-flutuante@google.com'].startMs).time, '10:00');
  assert.equal(byUid['evento-flutuante@google.com'].durationMs, 45 * 60_000);
  assert.equal(byUid['aniversario-teste@google.com'].allDay, true);
});

check('extração: nome/CPF/e-mail/serviço/profissional das linhas rotuladas', () => {
  const [first] = parseICS(ICS_SIMPLES, { nowMs: NOW })
    .filter(e => e.uid === 'evento-teste-1@google.com');
  const data = extractClientData(first);
  assert.equal(data.name, 'Maria Teste Silva');
  assert.equal(data.cpf, '52998224725');
  assert.equal(data.email, 'maria.teste@exemplo.com');
  assert.equal(data.service, 'Corte');
  assert.equal(data.professional, 'Edgard');
  assert.equal(data.phone, '11999990000');
  assert.deepEqual(data.missing, []);
  assert.equal(validCpf(CPF_OK), true);
  assert.equal(validCpf('111.111.111-11'), false);
  assert.equal(validCpf('529.982.247-24'), false);
});

check('extração: campo ausente vira pendência, CPF inválido não é aceito', () => {
  const data = extractClientData({
    summary: 'Agendamento ED & DU - Bia Teste',
    description: 'Nome completo: Bia Teste\nCPF: 123.456.789-00'
  });
  assert.equal(data.name, 'Bia Teste');
  assert.equal(data.cpf, null);
  assert.equal(data.cpfInvalid, true);
  assert.deepEqual(data.missing, ['cpf', 'email']);
  const bare = extractClientData({ summary: 'Atendimento', description: 'contato 52998224725 fim' });
  assert.equal(bare.cpf, '52998224725'); // 11 dígitos só com dígito verificador válido
  const phone = extractClientData({ summary: 'Atendimento', description: 'ligar 11999990000' });
  assert.equal(phone.cpf, null); // telefone não vira CPF
});

check('filtro: evento pessoal, dia inteiro e espelho do app não entram na fila', () => {
  const events = parseICS(ICS_SIMPLES, { nowMs: NOW });
  const actions = planImport(events, [], { nowMs: NOW });
  const byUid = Object.fromEntries(actions.map(a => [a.event.uid, a]));
  assert.equal(byUid['evento-teste-1@google.com'].type, 'create');
  assert.equal(byUid['pessoal-teste@google.com'].type, 'ignore');
  assert.equal(byUid['aniversario-teste@google.com'].type, 'ignore');
  assert.equal(byUid['espelho-teste@google.com'].type, 'ignore');
  assert.equal(looksLikeSalonBooking({ summary: 'Consulta no dentista', description: '' },
    extractClientData({ summary: 'Consulta no dentista', description: '' })), false);
});

check('filtro pessoal: William terapia e Jô pessoal fora; homônimo com serviço do salão dentro', () => {
  const fora = [
    { summary: 'Agendamento William', description: 'Terapia' },
    { summary: 'Terapia com William', description: '' },
    { summary: 'William', description: 'Sessão de terapia\nE-mail: william@exemplo.com' },
    { summary: 'Jô', description: '' },
    { summary: 'Agendamento Jô', description: '' },
    { summary: 'Jô terapia', description: '' }
  ];
  for (const ev of fora) {
    assert.equal(looksLikeSalonBooking(ev, extractClientData(ev)), false, ev.summary);
  }
  const dentro = [
    { summary: 'William selagem', description: '' },
    { summary: 'Jô corte', description: '' },
    { summary: 'Combo Terapia Maria Teste', description: '' },
    { summary: 'Talita Escova progressiva', description: '' }
  ];
  for (const ev of dentro) {
    assert.equal(looksLikeSalonBooking(ev, extractClientData(ev)), true, ev.summary);
  }
});

check('pessoal já importado pendente sai da fila; aprovado não é tocado', () => {
  const ev = { uid: 'william-pessoal@google.com', summary: 'Agendamento William', description: 'Terapia',
    location: '', status: 'CONFIRMED', startMs: NOW + 86400_000, endMs: NOW + 90000_000, allDay: false, occurrenceStartMs: null };
  const key = eventKey(ev);
  const pendente = planImport([ev], [{ id: 'a1', key, state: 'aguardando', hash: 'x', startMs: ev.startMs }], { nowMs: NOW });
  assert.equal(pendente[0].type, 'cancel-pending');
  assert.equal(pendente[0].reason, 'evento-pessoal-fora-do-salao');
  const aprovado = planImport([ev], [{ id: 'a2', key, state: 'aprovada', hash: 'x', startMs: ev.startMs }], { nowMs: NOW });
  assert.equal(aprovado[0].type, 'ignore');
  const sumiu = planImport([{ ...ev, uid: 'outro@google.com', summary: 'Maria selagem' }],
    [{ id: 'a3', key: 'chave-antiga', state: 'aguardando', hash: 'x', startMs: NOW - 86400_000, personalTitle: true }], { nowMs: NOW });
  assert.ok(sumiu.some(a => a.type === 'cancel-pending' && a.reason === 'evento-pessoal-fora-do-salao'));
});

const ICS_RECORRENTE = [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:serie-teste@google.com',
  'DTSTART;TZID=America/Sao_Paulo:20261216T140000', // quarta
  'DTEND;TZID=America/Sao_Paulo:20261216T150000',
  'RRULE:FREQ=WEEKLY;COUNT=6;BYDAY=WE,FR',
  'EXDATE;TZID=America/Sao_Paulo:20261218T140000',
  'SUMMARY:Agendamento ED & DU - Cliente Serie Teste',
  'DESCRIPTION:Nome completo: Cliente Serie Teste\\nCPF: ' + CPF_OK + '\\nE-mail: serie@exemplo.com',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:serie-teste@google.com',
  'RECURRENCE-ID;TZID=America/Sao_Paulo:20261223T140000',
  'DTSTART;TZID=America/Sao_Paulo:20261223T140000',
  'DTEND;TZID=America/Sao_Paulo:20261223T150000',
  'SUMMARY:Agendamento ED & DU - Cliente Serie Teste',
  'STATUS:CANCELLED',
  'END:VEVENT',
  'END:VCALENDAR'
].join('\r\n');

check('parse ICS recorrente: expande, EXDATE sai, override cancelado marca', () => {
  const events = parseICS(ICS_RECORRENTE, { nowMs: NOW });
  const dates = events.map(e => epochToLocal(e.startMs).date + ' ' + e.status);
  assert.ok(!dates.some(d => d.startsWith('2026-12-18')), 'EXDATE fora: ' + dates.join(','));
  assert.ok(dates.includes('2026-12-16 CONFIRMED'));
  assert.ok(dates.includes('2026-12-23 CANCELLED'));
  const keys = events.map(e => eventKey(e));
  assert.equal(new Set(keys).size, keys.length, 'chave por ocorrência única');
});

check('dedupe por UID: reimportar igual não cria; recusado não volta', () => {
  const events = parseICS(ICS_SIMPLES, { nowMs: NOW })
    .filter(e => e.uid === 'evento-teste-1@google.com');
  const existing = [{
    id: 'apt-1', key: eventKey(events[0]), hash: eventHash(events[0]),
    state: 'aguardando', startMs: events[0].startMs
  }];
  assert.equal(planImport(events, existing, { nowMs: NOW })[0].type, 'skip');
  const rejected = [{ ...existing[0], state: 'recusada', hash: 'outro' }];
  assert.equal(planImport(events, rejected, { nowMs: NOW })[0].type, 'skip');
  const changed = [{ ...existing[0], hash: 'outro' }];
  assert.equal(planImport(events, changed, { nowMs: NOW })[0].type, 'update');
});


check('edição manual vence reimportação: hash igual não repara por cima, cancelamento Google vale', () => {
  const events = parseICS(ICS_SIMPLES, { nowMs: NOW })
    .filter(e => e.uid === 'evento-teste-1@google.com');
  const notes = setCalendarMarker('Pedido', 'importado', {
    chave: eventKey(events[0]), hash: eventHash(events[0]),
    nome: 'Talita', servico: 'Avaliação Técnica para Orçamento',
    profissional: 'Edu', manual: 'servico,profissional,horario,cliente'
  });
  const manual = manualFieldsOf(notes);
  assert.ok(manual.has('servico') && manual.has('profissional') && manual.has('horario'));
  const existing = [{
    id: 'apt-talita', key: eventKey(events[0]), hash: eventHash(events[0]),
    state: 'aguardando', startMs: events[0].startMs, manual, needsRepair: true
  }];
  const [action] = planImport(events, existing, { nowMs: NOW });
  assert.equal(action.type, 'skip');
  assert.equal(action.reason, 'editado-manualmente-no-app');
  // Google mudou o evento: update acontece, mas a execução preserva os
  // campos manuais (assert de fonte abaixo) e cancelamento continua.
  const changed = [{ ...existing[0], hash: 'outro' }];
  assert.equal(planImport(events, changed, { nowMs: NOW })[0].type, 'update');
  const cancelled = { ...events[0], status: 'CANCELLED' };
  assert.equal(planImport([cancelled], existing, { nowMs: NOW })[0].type, 'cancel-pending');
});

check('cancelado/alterado/apagado: pendente sai, aprovado só é sinalizado', () => {
  const base = parseICS(ICS_SIMPLES, { nowMs: NOW })
    .filter(e => e.uid === 'evento-teste-1@google.com')[0];
  const cancelled = { ...base, status: 'CANCELLED' };
  const pending = [{ id: 'a', key: eventKey(base), hash: eventHash(base), state: 'aguardando', startMs: base.startMs }];
  assert.equal(planImport([cancelled], pending, { nowMs: NOW })[0].type, 'cancel-pending');
  const approved = [{ ...pending[0], state: 'aprovada' }];
  assert.equal(planImport([cancelled], approved, { nowMs: NOW })[0].type, 'flag-cancelled-approved');
  const moved = { ...base, startMs: base.startMs + 3600_000, endMs: base.endMs + 3600_000 };
  assert.equal(planImport([moved], approved, { nowMs: NOW })[0].type, 'flag-changed-approved');
  // Sumiu do calendário (leitura com outros eventos): pendente cancela.
  const other = parseICS(ICS_SIMPLES, { nowMs: NOW }).filter(e => e.uid === 'evento-utc@google.com');
  const actions = planImport(other, pending, { nowMs: NOW });
  assert.ok(actions.some(a => a.type === 'cancel-pending' && a.reason === 'apagado-no-calendario'));
  // Leitura vazia não cancela nada por engano.
  assert.equal(planImport([], pending, { nowMs: NOW }).length, 0);
});

await checkAsync('sem segredo: estado honesto, nada importado, sem fingir', async () => {
  assert.equal(calendarConfigured({}), false);
  const result = await importCalendarEvents(async () => [], {});
  assert.equal(result.ok, false);
  assert.equal(result.configured, false);
  assert.ok(result.message.includes('Calendário não ligado'));
  await assert.rejects(fetchCalendarIcs({}), /Calendário não ligado/);
});

await checkAsync('endereço secreto nunca vaza em erro (rede, HTTP, host errado)', async () => {
  resetCalendarCacheForTest();
  const secret = 'https://calendar.google.com/calendar/ical/teste%40exemplo.com/private-SEGREDO-TESTE-NAO-VAZAR/basic.ics';
  const env = { GOOGLE_CALENDAR_ICS_URL: secret };
  const boom = async () => { throw new Error('fetch failed for ' + secret); };
  await assert.rejects(fetchCalendarIcs(env, { fetchImpl: boom, force: true }), (error) => {
    assert.ok(!error.message.includes('SEGREDO-TESTE-NAO-VAZAR'), error.message);
    assert.ok(!error.message.includes('calendar.google.com'), error.message);
    return true;
  });
  const refused = async () => ({ ok: false, status: 404, text: async () => 'not found ' + secret });
  await assert.rejects(fetchCalendarIcs(env, { fetchImpl: refused, force: true }), (error) => {
    assert.ok(error.message.includes('404'));
    assert.ok(!error.message.includes('SEGREDO-TESTE-NAO-VAZAR'));
    return true;
  });
  await assert.rejects(
    fetchCalendarIcs({ GOOGLE_CALENDAR_ICS_URL: 'https://exemplo.com/SEGREDO-TESTE-NAO-VAZAR.ics' },
      { fetchImpl: boom, force: true }),
    (error) => !error.message.includes('SEGREDO-TESTE-NAO-VAZAR'));
  resetCalendarCacheForTest();
});

// SQL falso: registra consultas e responde pelo formato da consulta.
function fakeSql(state) {
  const calls = [];
  const sql = async (strings, ...values) => {
    const q = strings.join(' ? ').replace(/\s+/g, ' ');
    calls.push({ q, values });
    if (q.includes('FROM public.appointments') && q.includes('LIKE')) return state.existingRows || [];
    if (q.includes('FROM public.professionals WHERE active')) {
      return state.professionals || [{ id: 'prof-edgard', name: 'Edgard Ferreira da Silva', active: true }];
    }
    if (q.includes('FROM public.services WHERE active')) {
      return state.services || [{ id: 'svc-corte', name: 'Corte', duration_minutes: 60, price_base: 100, price: 100 }];
    }
    if (q.includes('FROM public.clients')) return state.clientRows || [];
    if (q.includes('INSERT INTO public.clients')) {
      return [{ id: 'cliente-novo', name: values[0], cpf: values[1], email: values[2], phone: values[3] }];
    }
    if (q.includes('INSERT INTO public.appointments')) {
      return state.insertBlocked ? [] : [{ id: 'apt-importado' }];
    }
    if (q.includes('FROM public.app_users')) return [{ id: 'admin-1' }];
    if (q.includes('FROM public.appointments a') && q.includes('LEFT JOIN public.clients')) {
      return state.decideRows || [];
    }
    if (q.includes('FROM public.appointments a WHERE a.id')) return state.decideRows || state.appointmentRows || [];
    if (q.includes('UPDATE public.appointments')) return [{ id: 'apt-1', status: 'confirmed', notes: '' }];
    if (q.includes('FROM public.agenda_blocks')) return state.blockRows || [];
    if (q.includes('FROM public.appointments') && q.includes('starts_at <')) return state.busyRows || [];
    if (q.includes('FROM public.appointment_services aps')) return [];
    if (q.includes('FROM public.appointments WHERE id')) return state.appointmentRows || [];
        return [];
  };
  sql.calls = calls;
  return sql;
}

const SECRET_ENV = {
  GOOGLE_CALENDAR_ICS_URL: 'https://calendar.google.com/calendar/ical/teste%40exemplo.com/private-teste/basic.ics'
};
const fetchIcs = (text) => async () => ({ ok: true, status: 200, text: async () => text });

await checkAsync('importação: cria pendente com cliente/profissional/serviço casados', async () => {
  resetCalendarCacheForTest();
  const sql = fakeSql({});
  const result = await importCalendarEvents(sql, SECRET_ENV,
    { fetchImpl: fetchIcs(ICS_SIMPLES), force: true, nowMs: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.counts.created, 3); // 3 pedidos do salão; pessoal/aniversário/espelho fora
  assert.equal(result.counts.ignored, 3);
  const insert = sql.calls.find(c => c.q.includes('INSERT INTO public.appointments'));
  assert.ok(insert.q.includes("'requested'") && !/appointments \([^)]*service_id/.test(insert.q));
  assert.ok(insert.q.includes('position('), 'dedupe atômico por chave do evento');
  const notes = insert.values.find(v => typeof v === 'string' && v.includes('[calendario-ia:'));
  const marker = parseCalendarMarker(notes);
  assert.equal(marker.fields.nome, 'Maria Teste Silva');
  assert.equal(marker.fields.cpf, '52998224725');
  assert.ok(notes.includes('[whatsapp-ia:aguardando-aprovacao'));
  resetCalendarCacheForTest();
});

await checkAsync('importação de novo com o mesmo evento: dedupe, zero duplicado', async () => {
  resetCalendarCacheForTest();
  const [event] = parseICS(ICS_SIMPLES, { nowMs: NOW })
    .filter(e => e.uid === 'evento-teste-1@google.com');
  let notes = setMarker('Pedido pelo WhatsApp', 'whatsapp-ia', 'aguardando-aprovacao',
    { expira: new Date(event.startMs).toISOString(), descanso: 15, origem: 'calendario' });
  notes = setCalendarMarker(notes, 'importado',
    { chave: eventKey(event), hash: eventHash(event), nome: 'Maria Teste Silva' });
  const onlyOne = ICS_SIMPLES.replace(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g, (block) =>
    block.includes('evento-teste-1') ? block : '');
  const sql = fakeSql({
    existingRows: [{
      id: 'apt-1', client_id: null, professional_id: null,
      starts_at: new Date(event.startMs).toISOString(),
      ends_at: new Date(event.endMs).toISOString(),
      status: 'requested', notes
    }]
  });
  const result = await importCalendarEvents(sql, SECRET_ENV,
    { fetchImpl: fetchIcs(onlyOne), force: true, nowMs: NOW });
  assert.equal(result.counts.created, 0);
  assert.ok(!sql.calls.some(c => c.q.includes('INSERT INTO public.appointments')));
  resetCalendarCacheForTest();
});

function calendarAppointment(overrides = {}) {
  const startMs = Date.parse('2027-01-06T17:00:00Z'); // quarta 14:00 local (futuro: não expira)
  let notes = setMarker('Pedido pelo WhatsApp, agendado pela IA no Google Agenda',
    'whatsapp-ia', 'aguardando-aprovacao',
    { expira: new Date(startMs).toISOString(), descanso: 15, origem: 'calendario' });
  notes = setCalendarMarker(notes, 'importado', {
    chave: 'evento-teste-1@google.com', hash: 'abc',
    nome: 'Maria Teste Silva', cpf: '52998224725', email: 'maria.teste@exemplo.com'
  });
  return {
    id: 'apt-1', client_id: null, professional_id: 'prof-edgard',
    starts_at: new Date(startMs).toISOString(),
    ends_at: new Date(startMs + 3600_000).toISOString(),
    status: 'requested', notes,
    client_name: 'Maria Teste Silva', professional_name: 'Edgard',
    ...overrides
  };
}

await checkAsync('aprovação simultânea mesmo profissional: aprova (descanso é só sugestão)', async () => {
  const apt = calendarAppointment();
  const sql = fakeSql({
    decideRows: [apt],
    busyRows: [{
      id: 'outro', client_id: 'c2', professional_id: 'prof-edgard',
      starts_at: apt.starts_at, ends_at: apt.ends_at, status: 'confirmed', notes: ''
    }]
  });
  const result = await decideReservation(sql, {}, { appointmentId: 'apt-1', decision: 'approve', decidedBy: 'Carlos' });
  assert.equal(result.ok, true);
  assert.ok(sql.calls.some(c => c.q.includes("SET status = 'confirmed'")));
});

await checkAsync('aprovação fora do expediente (domingo): erro claro', async () => {
  const sunday = Date.parse('2027-01-10T17:00:00Z'); // domingo 14:00 local
  const apt = calendarAppointment({
    starts_at: new Date(sunday).toISOString(),
    ends_at: new Date(sunday + 3600_000).toISOString()
  });
  const sql = fakeSql({ decideRows: [apt], busyRows: [] });
  const result = await decideReservation(sql, {}, { appointmentId: 'apt-1', decision: 'approve', decidedBy: 'Carlos' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'OUTSIDE_WORKING_HOURS');
});

await checkAsync('aprovação do calendário: confirma sem duplicar evento no Google', async () => {
  const apt = calendarAppointment();
  const sql = fakeSql({ decideRows: [apt], busyRows: [] });
  // Sem OAuth do Google no env: se tentasse espelhar, viria pendente.
  const result = await decideReservation(sql, {}, { appointmentId: 'apt-1', decision: 'approve', decidedBy: 'Carlos' });
  assert.equal(result.ok, true);
  assert.equal(result.fromCalendar, true);
  assert.equal(result.google.status, 'synced');
  assert.equal(result.google.eventId, 'evento-teste-1');
});

await checkAsync('completar cliente na aprovação: cadastra pelo CPF/e-mail/nome', async () => {
  const apt = calendarAppointment();
  const sql = fakeSql({ appointmentRows: [apt], clientRows: [] });
  const result = await completeClientForApproval(sql, { appointmentId: 'apt-1', overrides: {} });
  assert.equal(result.ok, true);
  assert.equal(result.client.id, 'cliente-novo');
  assert.deepEqual(result.missing, []);
  const link = sql.calls.find(c => c.q.includes('UPDATE public.appointments') && c.q.includes('client_id'));
  assert.ok(link, 'vincula a cliente ao agendamento');
});

await checkAsync('completar cliente: sem nome bloqueia; CPF inválido vira aviso, não bloqueia', async () => {
  const semNome = calendarAppointment();
  semNome.notes = setCalendarMarker(semNome.notes, 'importado', { chave: 'x@google.com', hash: 'abc' });
  const sql1 = fakeSql({ appointmentRows: [semNome] });
  const r1 = await completeClientForApproval(sql1, { appointmentId: 'apt-1', overrides: {} });
  assert.equal(r1.ok, false);
  assert.equal(r1.error, 'CLIENT_NAME_REQUIRED');
  const sql2 = fakeSql({ appointmentRows: [calendarAppointment()], clientRows: [] });
  const r2 = await completeClientForApproval(sql2,
    { appointmentId: 'apt-1', overrides: { cpf: '123.456.789-00', email: 'invalido' } });
  assert.equal(r2.ok, true, 'CPF/e-mail inválidos não travam o atendimento');
  assert.ok(r2.warnings.length >= 2);
  assert.deepEqual(r2.missing, ['cpf', 'email']);
});

await checkAsync('aprovar só com nome, sem CPF/e-mail e profissional a definir (caso Liz 22/12)', async () => {
  const apt = calendarAppointment({ professional_id: null });
  apt.notes = setCalendarMarker(apt.notes, 'importado', {
    chave: 'liz@google.com', hash: 'abc', nome: 'Liz', servico: 'Selagem 3d', profissional: 'a definir'
  });
  const sql = fakeSql({ appointmentRows: [apt], clientRows: [] });
  const result = await completeClientForApproval(sql, { appointmentId: 'apt-1', overrides: { name: 'Liz' } });
  assert.equal(result.ok, true);
  assert.equal(result.client.name, 'Liz');
  assert.deepEqual(result.missing, ['cpf', 'email']);
  const insert = sql.calls.find(c => c.q.includes('INSERT INTO public.clients'));
  assert.equal(insert.values[1], null, 'CPF nulo, nada inventado');
  assert.equal(insert.values[2], null, 'e-mail nulo, nada inventado');
});

await checkAsync('aprovação não é bloqueada por outro pedido pendente na fila', async () => {
  const apt = calendarAppointment({ professional_id: null });
  const sql = fakeSql({
    decideRows: [apt],
    busyRows: [{
      id: 'talita-16h', client_id: null, professional_id: null,
      starts_at: new Date(Date.parse(apt.ends_at)).toISOString(),
      ends_at: new Date(Date.parse(apt.ends_at) + 3600_000).toISOString(),
      status: 'requested', notes: apt.notes
    }],
    professionals: [
      { id: 'prof-edgard', name: 'Edgard', active: true },
      { id: 'prof-edu', name: 'Edu', active: true }
    ]
  });
  const result = await decideReservation(sql, {}, { appointmentId: 'apt-1', decision: 'approve', decidedBy: 'Carlos' });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.decision, 'approved');
});

check('instrução pronta: pede nome completo, CPF e e-mail na descrição', () => {
  assert.ok(WHATSAPP_IA_INSTRUCTION.includes('nome completo'));
  assert.ok(WHATSAPP_IA_INSTRUCTION.includes('CPF: <CPF da cliente>'));
  assert.ok(WHATSAPP_IA_INSTRUCTION.includes('E-mail: <e-mail da cliente>'));
  assert.ok(WHATSAPP_IA_INSTRUCTION.includes('NÃO diga que está confirmado'));
});


{
  const { readFileSync } = await import('node:fs');
  const importer = readFileSync(new URL('../functions/api/_lib/calendar-import.js', import.meta.url), 'utf8');
  assert.ok(importer.includes("manual.has('horario') ? action.existing.row.starts_at"), 'horário manual preservado no update');
  assert.ok(importer.includes("if (service && !manual.has('servico'))"), 'serviço manual não é trocado no update');
  assert.ok(importer.includes("manual.has('profissional')"), 'profissional manual preservado no update');
  const dataApi = readFileSync(new URL('../functions/api/data/[entity].js', import.meta.url), 'utf8');
  assert.ok(dataApi.includes('stampManualEdit'), 'PATCH manual carimba marcador');
  passed++; console.log('ok - execução do update preserva campos editados manualmente');
}

console.log(`smoke-calendario-importacao: ${passed}/${passed} PASS`);
