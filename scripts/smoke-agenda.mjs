// Smoke da agenda inteligente — fixtures sintéticas marcadas como teste.
// Nenhum dado real, nenhum Neon, nenhuma chamada de rede de verdade
// (o espelho do Google é testado com fetch falso).
import assert from 'node:assert/strict';
import {
  AGENDA_DEFAULTS, agendaConfig, appointmentOccupies, busyIntervals,
  dayWindow, epochToLocal, fitsAt, freeSlots, localToEpoch,
  nextFreeSlots, parseMarker, reservationState, serviceDuration, setMarker
} from '../functions/api/_lib/agenda-availability.js';
import { googleCalendarConfigured, mirrorAppointmentToGoogle } from '../functions/api/_lib/google-calendar.js';
import { constantTimeEqual } from '../functions/api/_lib/agenda-reservations.js';

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log('ok -', label); };
const checkAsync = async (label, fn) => { await fn(); passed++; console.log('ok -', label); };

const config = agendaConfig({});
// 2026-12-14 é segunda-feira; 2026-12-13 é domingo (fechado no padrão).
const MON = '2026-12-14';
const SUN = '2026-12-13';
const at = (date, time) => localToEpoch(date, time);

check('config padrão: descanso 15, reserva 120, grade 15', () => {
  assert.equal(config.restMinutes, 15);
  assert.equal(config.holdMinutes, 120);
  assert.equal(config.slotStepMinutes, 15);
  assert.equal(agendaConfig({ AGENDA_DESCANSO_MIN: '30' }).restMinutes, 30);
  assert.equal(agendaConfig({ AGENDA_EXPEDIENTE_JSON: '{"0":["10:00","14:00"]}' }).workingHours[0][0], '10:00');
  assert.equal(agendaConfig({ AGENDA_EXPEDIENTE_JSON: 'lixo' }).workingHours[0], null);
});

check('fuso America/Sao_Paulo: ida e volta sem deslocar', () => {
  const epoch = at(MON, '14:00');
  assert.equal(new Date(epoch).toISOString(), '2026-12-14T17:00:00.000Z');
  assert.deepEqual(epochToLocal(epoch), { date: MON, time: '14:00', weekday: 1 });
  assert.equal(at('data-ruim', '14:00'), null);
});

check('duração do serviço: cadastro manda; sem cadastro é estimada', () => {
  assert.deepEqual(serviceDuration([{ duration_minutes: 90 }, { duration_minutes: 30 }], config),
    { minutes: 120, estimated: false });
  assert.deepEqual(serviceDuration([{ duration_minutes: null }], config),
    { minutes: 60, estimated: true });
  assert.deepEqual(serviceDuration([], config), { minutes: 60, estimated: true });
});

check('expediente: domingo fechado, segunda 09–19', () => {
  assert.equal(dayWindow(SUN, config), null);
  const w = dayWindow(MON, config);
  assert.equal(w.opensAt, '09:00');
  assert.equal(w.closesAt, '19:00');
  assert.equal(freeSlots({ dateStr: SUN, durationMinutes: 60, config, nowMs: 0 }).open, false);
});

check('descanso: cliente 10:00–11:00 bloqueia início antes das 11:15', () => {
  const busy = busyIntervals({
    appointments: [{ id: 'a1', starts_at: new Date(at(MON, '10:00')).toISOString(), ends_at: new Date(at(MON, '11:00')).toISOString(), status: 'confirmed', notes: '' }],
    restMinutes: 15
  });
  const window = dayWindow(MON, config);
  const fits = time => fitsAt({ startMs: at(MON, time), durationMinutes: 60, busy, dayWindow: window, restMinutes: 15 });
  assert.equal(fits('08:45'), false); // fora do expediente / descanso invade o das 10:00
  assert.equal(fits('09:00'), false); // 09:00–10:00 + descanso até 10:15 invade o próximo
  assert.equal(fits('11:00'), false); // colado, sem descanso
  assert.equal(fits('11:15'), true);  // descanso respeitado
});

check('último cliente pode terminar no fechamento', () => {
  const window = dayWindow(MON, config);
  assert.equal(fitsAt({ startMs: at(MON, '18:00'), durationMinutes: 60, busy: [], dayWindow: window, restMinutes: 15 }), true);
  assert.equal(fitsAt({ startMs: at(MON, '18:15'), durationMinutes: 60, busy: [], dayWindow: window, restMinutes: 15 }), false);
});

check('bloqueio (almoço) fecha a janela sem descanso extra', () => {
  const busy = busyIntervals({
    blocks: [{ starts_at: new Date(at(MON, '12:00')).toISOString(), ends_at: new Date(at(MON, '13:00')).toISOString() }],
    restMinutes: 15
  });
  const { slots } = freeSlots({ dateStr: MON, durationMinutes: 60, busy, config, nowMs: at(MON, '08:00') });
  const times = slots.map(s => epochToLocal(s).time);
  assert.ok(!times.includes('11:15')); // descanso invadiria o almoço
  assert.ok(times.includes('13:00'));
  assert.ok(!times.includes('12:00'));
});

check('horário passado não é oferecido', () => {
  const { slots } = freeSlots({ dateStr: MON, durationMinutes: 60, config, nowMs: at(MON, '15:07') });
  assert.equal(epochToLocal(slots[0]).time, '15:15');
});

check('próximas vagas reais quando o dia está cheio', () => {
  const full = busyIntervals({
    blocks: [{ starts_at: new Date(at(MON, '09:00')).toISOString(), ends_at: new Date(at(MON, '19:00')).toISOString() }],
    restMinutes: 15
  });
  const next = nextFreeSlots({
    fromDateStr: MON, durationMinutes: 60, busyByDate: { [MON]: full }, config,
    nowMs: at(MON, '08:00'), limit: 3
  });
  assert.equal(next.length, 3);
  assert.equal(epochToLocal(next[0]).date, '2026-12-15');
  assert.equal(epochToLocal(next[0]).time, '09:00');
});

check('marcador da reserva: construir, ler, trocar sem duplicar', () => {
  let notes = setMarker('Reserva pedida pela IA do WhatsApp.', 'whatsapp-ia', 'aguardando-aprovacao',
    { expira: '2026-12-14T20:00:00.000Z', descanso: 15, duracao: 90, estimada: 0 });
  const marker = parseMarker(notes, 'whatsapp-ia');
  assert.equal(marker.state, 'aguardando-aprovacao');
  assert.equal(marker.fields.descanso, '15');
  notes = setMarker(notes, 'whatsapp-ia', 'aprovada', { em: '2026-12-14T18:00:00.000Z', por: 'Carlos' });
  assert.equal((notes.match(/\[whatsapp-ia:/g) || []).length, 1);
  assert.equal(parseMarker(notes, 'whatsapp-ia').state, 'aprovada');
  assert.ok(notes.includes('Reserva pedida'));
});

check('estado da reserva: aguardando, expirada, aprovada, recusada', () => {
  const base = { status: 'requested', notes: '' };
  const waiting = { ...base, notes: setMarker('', 'whatsapp-ia', 'aguardando-aprovacao', { expira: '2026-12-14T20:00:00.000Z' }) };
  assert.equal(reservationState(waiting, Date.parse('2026-12-14T19:00:00Z')), 'aguardando');
  assert.equal(reservationState(waiting, Date.parse('2026-12-14T20:00:01Z')), 'expirada');
  assert.equal(reservationState({ ...base, notes: setMarker('', 'whatsapp-ia', 'recusada', {}) }), 'recusada');
  assert.equal(reservationState({ status: 'confirmed', notes: setMarker('', 'whatsapp-ia', 'aprovada', {}) }), 'aprovada');
  assert.equal(reservationState({ status: 'requested', notes: 'pedido do visitante' }), null);
});

check('ocupação: reserva aguardando segura; expirada/recusada libera', () => {
  const waiting = { status: 'requested', notes: setMarker('', 'whatsapp-ia', 'aguardando-aprovacao', { expira: '2026-12-14T20:00:00.000Z' }) };
  assert.equal(appointmentOccupies(waiting, Date.parse('2026-12-14T19:00:00Z')), true);
  assert.equal(appointmentOccupies(waiting, Date.parse('2026-12-14T21:00:00Z')), false);
  assert.equal(appointmentOccupies({ status: 'cancelled', notes: '' }), false);
  assert.equal(appointmentOccupies({ status: 'requested', notes: '' }), true); // visitante aguardando
  assert.equal(appointmentOccupies({ status: 'confirmed', notes: '' }), true);
});

check('token em tempo constante', () => {
  assert.equal(constantTimeEqual('segredo-teste', 'segredo-teste'), true);
  assert.equal(constantTimeEqual('segredo-teste', 'segredo-testf'), false);
  assert.equal(constantTimeEqual('', 'segredo'), false);
  assert.equal(constantTimeEqual('curto', 'bem-mais-longo'), false);
});

await checkAsync('Google Agenda sem OAuth: pendente honesto, sem fingir', async () => {
  assert.equal(googleCalendarConfigured({}), false);
  const out = await mirrorAppointmentToGoogle({}, { id: 'x', startsAt: at(MON, '10:00'), endsAt: at(MON, '11:00') });
  assert.deepEqual(out, { status: 'pending', reason: 'GOOGLE_CALENDAR_NOT_CONFIGURED', eventId: null });
});

await checkAsync('Google Agenda com OAuth (fetch falso): cria evento com Edgard convidado', async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('oauth2.googleapis.com')) {
      return { ok: true, json: async () => ({ access_token: 'token-de-teste' }) };
    }
    return { ok: true, json: async () => ({ id: 'evento-teste-1' }) };
  };
  const env = { GOOGLE_CALENDAR_CLIENT_ID: 'id-teste', GOOGLE_CALENDAR_CLIENT_SECRET: 'segredo-teste', GOOGLE_CALENDAR_REFRESH_TOKEN: 'refresh-teste' };
  const out = await mirrorAppointmentToGoogle(env,
    { id: 'apt-teste', startsAt: at(MON, '10:00'), endsAt: at(MON, '11:30'), summary: 'ED & DU — Cliente Teste' },
    { fetchImpl: fakeFetch });
  assert.equal(out.status, 'synced');
  assert.equal(out.eventId, 'evento-teste-1');
  const eventBody = JSON.parse(calls[1].options.body);
  assert.equal(eventBody.attendees[0].email, 'fedgard67@gmail.com');
  assert.equal(eventBody.start.timeZone, 'America/Sao_Paulo');
  assert.equal(eventBody.extendedProperties.private.edduAppointmentId, 'apt-teste');
});

await checkAsync('Google Agenda com falha da API: pendente com motivo real', async () => {
  const fakeFetch = async url => url.includes('oauth2')
    ? { ok: true, json: async () => ({ access_token: 'token-de-teste' }) }
    : { ok: false, status: 403, json: async () => ({ error: { message: 'Calendar API has not been used' } }) };
  const env = { GOOGLE_CALENDAR_CLIENT_ID: 'id', GOOGLE_CALENDAR_CLIENT_SECRET: 's', GOOGLE_CALENDAR_REFRESH_TOKEN: 'r' };
  const out = await mirrorAppointmentToGoogle(env,
    { id: 'apt', startsAt: at(MON, '10:00'), endsAt: at(MON, '11:00') }, { fetchImpl: fakeFetch });
  assert.equal(out.status, 'pending');
  assert.ok(out.reason.includes('Calendar API'));
});

console.log(`smoke-agenda: ${passed}/${passed} PASS`);
