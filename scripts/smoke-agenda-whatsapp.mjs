// Smoke do contrato agenda + IA do WhatsApp (rota A) e do webhook da
// rota B — fixtures sintéticas marcadas como teste. Nenhum dado real,
// nenhum Neon, nenhuma rede: gate, frases prontas, idempotência,
// catálogo, expiração e verificação do webhook são lógica pura; o motor
// de disponibilidade é o mesmo usado pelo endpoint.
import assert from 'node:assert/strict';
import {
  agendaConfig, busyIntervals, epochToLocal, freeSlots, localToEpoch,
  reservationState, setMarker
} from '../functions/api/_lib/agenda-availability.js';
import {
  SAY_FALLBACK, catalogPayload, expiryLocal, findReusableReservation,
  normalizeIdempotencyKey, sayAvailability, sayReserved, sayStatus,
  whatsappGate
} from '../functions/api/_lib/whatsapp-contract.js';
import { cloudApiConfigured, onRequest as webhook } from '../functions/api/whatsapp/webhook.js';

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log('ok -', label); };
const checkAsync = async (label, fn) => { await fn(); passed++; console.log('ok -', label); };

const config = agendaConfig({});
const MON = '2026-12-14'; // segunda-feira
const at = (date, time) => localToEpoch(date, time);
const req = (headers = {}) => new Request('https://exemplo.test/api/whatsapp/availability', { headers });

check('gate: sem token no painel = 503 honesto, sem prometer horário', () => {
  const gate = whatsappGate(req(), {});
  assert.equal(gate.status, 503);
  assert.equal(gate.body.error, 'WHATSAPP_IA_NOT_CONFIGURED');
  assert.equal(gate.body.say_to_client, SAY_FALLBACK);
});

check('gate: token errado ou ausente = 401 com mensagem em português', () => {
  const env = { WHATSAPP_IA_TOKEN: 'token-de-teste-longo', NEON_DATABASE_URL: 'postgres://teste' };
  assert.equal(whatsappGate(req({ 'x-whatsapp-ia-token': 'errado' }), env).status, 401);
  assert.equal(whatsappGate(req(), env).status, 401);
  assert.ok(whatsappGate(req(), env).body.message.includes('inválido'));
});

check('gate: token certo sem banco = 503; com banco = libera (header ou Bearer)', () => {
  const semBanco = { WHATSAPP_IA_TOKEN: 'token-de-teste-longo' };
  const gate = whatsappGate(req({ 'x-whatsapp-ia-token': 'token-de-teste-longo' }), semBanco);
  assert.equal(gate.status, 503);
  assert.equal(gate.body.error, 'DATABASE_NOT_CONFIGURED');
  const env = { ...semBanco, NEON_DATABASE_URL: 'postgres://teste' };
  assert.equal(whatsappGate(req({ 'x-whatsapp-ia-token': 'token-de-teste-longo' }), env), null);
  assert.equal(whatsappGate(req({ Authorization: 'Bearer token-de-teste-longo' }), env), null);
});

check('frases prontas: antes da aprovação é "já confirmo", nunca "agendado"', () => {
  const reserved = sayReserved({ date: MON, time: '14:00', professionalName: 'Ed', serviceNames: 'Corte' });
  assert.ok(reserved.includes('Segurei o horário'));
  assert.ok(reserved.includes('já te retorno'));
  assert.ok(!/agendado|confirmado/.test(reserved));
  const waiting = sayStatus('aguardando', { date: MON, time: '14:00' });
  assert.ok(!/está confirmado/.test(waiting));
  assert.ok(sayStatus('aprovada', { date: MON, time: '14:00' }).includes('está confirmado'));
  assert.ok(sayStatus('recusada', { date: MON, time: '14:00' }).includes('outra vaga'));
  assert.ok(sayStatus('expirada', { date: MON, time: '14:00' }).includes('expirando'));
});

check('frase de disponibilidade lista vagas reais e alternativas', () => {
  const slots = [{ date: MON, time: '09:00' }, { date: MON, time: '10:30' }];
  const say = sayAvailability({ date: MON, slots, open: true });
  assert.ok(say.includes('14/12') && say.includes('09:00') && say.includes('já confirmo'));
  const closed = sayAvailability({ date: '2026-12-13', slots: [], alternatives: slots, open: false });
  assert.ok(closed.includes('não abre') && closed.includes('09:00'));
});

check('catálogo: só cadastro real, duração sem cadastro marcada estimada', () => {
  const payload = catalogPayload({
    professionals: [{ id: 'prof-1', name: 'Ed' }],
    services: [
      { id: 'svc-1', name: 'Corte', duration_minutes: 45, price_base: 80 },
      { id: 'svc-2', name: 'Tratamento', duration_minutes: null, price: null }
    ],
    config
  });
  assert.equal(payload.services[0].duration_minutes, 45);
  assert.equal(payload.services[0].duration_estimated, false);
  assert.equal(payload.services[1].duration_minutes, 60);
  assert.equal(payload.services[1].duration_estimated, true);
  assert.equal(payload.services[1].price, null);
  assert.equal(payload.working_hours.domingo, null);
  assert.deepEqual(payload.working_hours.segunda, { abre: '09:00', fecha: '19:00' });
  assert.equal(payload.rest_minutes, 15);
  assert.equal(payload.hold_minutes, 120);
});

const waitingApt = (overrides = {}) => ({
  id: 'reserva-teste-1', client_id: 'cliente-1', professional_id: 'prof-1',
  starts_at: new Date(at(MON, '14:00')).toISOString(),
  ends_at: new Date(at(MON, '15:00')).toISOString(),
  status: 'requested',
  notes: setMarker('', 'whatsapp-ia', 'aguardando-aprovacao',
    { expira: '2026-12-14T19:00:00.000Z', chave: 'conversa-teste-123' }),
  ...overrides
});
const NOW = Date.parse('2026-12-14T17:30:00Z'); // 14:30 local, reserva viva

check('idempotência: mesmo pedido repetido reaproveita a mesma reserva', () => {
  const apt = waitingApt();
  const bySlot = findReusableReservation([apt],
    { clientId: 'cliente-1', professionalId: 'prof-1', startMs: at(MON, '14:00'), nowMs: NOW });
  assert.equal(bySlot.id, 'reserva-teste-1');
  const byKey = findReusableReservation([apt],
    { clientId: 'outra', professionalId: 'prof-2', startMs: at(MON, '16:00'), idempotencyKey: 'conversa-teste-123', nowMs: NOW });
  assert.equal(byKey.id, 'reserva-teste-1');
});

check('idempotência: outra cliente/horário não reaproveita; expirada também não', () => {
  const apt = waitingApt();
  assert.equal(findReusableReservation([apt],
    { clientId: 'cliente-2', professionalId: 'prof-1', startMs: at(MON, '14:00'), nowMs: NOW }), null);
  assert.equal(findReusableReservation([apt],
    { clientId: 'cliente-1', professionalId: 'prof-1', startMs: at(MON, '15:30'), nowMs: NOW }), null);
  const expired = waitingApt({
    notes: setMarker('', 'whatsapp-ia', 'aguardando-aprovacao', { expira: '2026-12-14T17:00:00.000Z' })
  });
  assert.equal(findReusableReservation([expired],
    { clientId: 'cliente-1', professionalId: 'prof-1', startMs: at(MON, '14:00'), nowMs: NOW }), null);
  assert.equal(normalizeIdempotencyKey('conversa-teste-123'), 'conversa-teste-123');
  assert.equal(normalizeIdempotencyKey('curta'), null);
  assert.equal(normalizeIdempotencyKey('com espaço e ]colchete'), null);
});

check('reserva segura 2h e expira visível; aprovar/recusar mudam o estado', () => {
  const apt = waitingApt();
  assert.equal(reservationState(apt, NOW), 'aguardando');
  assert.equal(reservationState(apt, Date.parse('2026-12-14T19:00:01Z')), 'expirada');
  const approved = { ...apt, status: 'confirmed', notes: setMarker(apt.notes, 'whatsapp-ia', 'aprovada', { em: '2026-12-14T17:40:00.000Z' }) };
  assert.equal(reservationState(approved, NOW), 'aprovada');
  const rejected = { ...apt, status: 'cancelled', notes: setMarker(apt.notes, 'whatsapp-ia', 'recusada', { em: '2026-12-14T17:40:00.000Z' }) };
  assert.equal(reservationState(rejected, NOW), 'recusada');
  assert.equal(expiryLocal('2026-12-14T19:00:00.000Z').label, '14/12 às 16:00');
});

check('disponibilidade do contrato respeita duração, descanso e bloqueio', () => {
  const busy = busyIntervals({
    appointments: [{
      id: 'a1', status: 'confirmed', notes: '',
      starts_at: new Date(at(MON, '10:00')).toISOString(),
      ends_at: new Date(at(MON, '11:00')).toISOString()
    }],
    blocks: [{
      starts_at: new Date(at(MON, '12:00')).toISOString(),
      ends_at: new Date(at(MON, '13:00')).toISOString()
    }],
    restMinutes: config.restMinutes
  });
  const { slots } = freeSlots({ dateStr: MON, durationMinutes: 60, busy, config, nowMs: at(MON, '08:00') });
  const times = slots.map(s => epochToLocal(s).time);
  assert.ok(!times.includes('09:00')); // descanso invadiria o cliente das 10:00
  assert.ok(!times.includes('11:00')); // sem descanso depois do das 10:00
  assert.ok(times.includes('11:15') === false); // 11:15+60+descanso invade o almoço
  assert.ok(times.includes('13:00'));
});

await checkAsync('webhook rota B sem credencial: 503 honesto em GET e POST', async () => {
  const get = await webhook({ request: new Request('https://exemplo.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=123'), env: {} });
  assert.equal(get.status, 503);
  const post = await webhook({ request: new Request('https://exemplo.test/api/whatsapp/webhook', { method: 'POST', body: '{}' }), env: {} });
  assert.equal(post.status, 503);
  assert.equal(cloudApiConfigured({}), false);
});

await checkAsync('webhook rota B: verificação devolve challenge só com token certo', async () => {
  const env = { WHATSAPP_CLOUD_VERIFY_TOKEN: 'verifica-teste-longo' };
  const ok = await webhook({
    request: new Request('https://exemplo.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verifica-teste-longo&hub.challenge=desafio-42'),
    env
  });
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), 'desafio-42');
  const bad = await webhook({
    request: new Request('https://exemplo.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=desafio-42'),
    env
  });
  assert.equal(bad.status, 403);
});

console.log(`smoke-agenda-whatsapp: ${passed}/${passed} PASS`);
