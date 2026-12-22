// Smoke — auditoria backend PR #79 (21/12/2026). Só lógica pura + leitura
// de fonte: não toca Neon, gateway nem Google reais.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert';
import { cleanEntityPayload, parsePagination, deletePolicy, validCpf } from '../functions/api/_lib/entity-validation.js';
import { clientSafeDocument, sanitizeAuraAnswers, sanitizeHomeCareChecklist } from '../functions/api/_lib/home-care.js';
import { recheckGatewayPayment, settlementDecision } from '../functions/api/_lib/gateway-recheck.js';
import { invoiceFingerprint, buildInvoiceItems } from '../functions/api/_lib/invoice-import.js';

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; console.log('ok -', label); };
const throws = (fn, re, label) => { assert.throws(fn, re, label); n++; console.log('ok -', label); };

const FIELDS = {
  commands: ['client_id', 'status', 'discount', 'subtotal', 'total'],
  appointments: ['client_id', 'professional_id', 'starts_at', 'ends_at', 'status'],
  clients: ['name', 'email', 'cpf', 'loyalty_points'],
  products: ['name', 'sale_price', 'stock', 'minimum_stock'],
  services: ['name', 'price', 'duration_minutes']
};

/* P0: PATCH parcial não zera total nem exige campos de criação */
const patchCmd = cleanEntityPayload('commands', { status: 'awaiting_payment' }, FIELDS.commands, { partial: true });
ok(!('total' in patchCmd) && patchCmd.status === 'awaiting_payment', 'PATCH commands status não zera total');
const patchAppt = cleanEntityPayload('appointments', { status: 'confirmed' }, FIELDS.appointments, { partial: true });
ok(patchAppt.status === 'confirmed', 'PATCH appointments sem starts_at/ends_at passa');
ok(cleanEntityPayload('clients', { loyalty_points: 10 }, FIELDS.clients, { partial: true }).loyalty_points === 10,
  'PATCH clients sem name passa');
ok(cleanEntityPayload('products', { stock: 3 }, FIELDS.products, { partial: true }).stock === 3,
  'PATCH products sem name passa');
ok(cleanEntityPayload('services', { price: 99 }, FIELDS.services, { partial: true }).price === 99,
  'PATCH services sem name passa');
throws(() => cleanEntityPayload('clients', {}, FIELDS.clients), /name_required/, 'POST clients sem name recusa');
throws(() => cleanEntityPayload('clients', { name: '' }, FIELDS.clients, { partial: true }), /name_required/,
  'PATCH clients name vazio recusa');
ok(cleanEntityPayload('commands', { status: 'open' }, FIELDS.commands).total === 0, 'POST commands sem total nasce 0');

/* validações: negativos, CPF, e-mail, limit */
throws(() => cleanEntityPayload('products', { stock: -1 }, FIELDS.products, { partial: true }), /NEGATIVE_VALUE:stock/, 'estoque negativo recusado');
throws(() => cleanEntityPayload('commands', { total: -5 }, FIELDS.commands, { partial: true }), /NEGATIVE_VALUE:total/, 'total negativo recusado');
throws(() => cleanEntityPayload('services', { price: 'abc' }, FIELDS.services, { partial: true }), /INVALID_NUMBER:price/, 'preço não-numérico recusado');
ok(validCpf('529.982.247-25') && !validCpf('111.111.111-11') && !validCpf('529.982.247-24'), 'CPF dígito verificador');
ok(cleanEntityPayload('clients', { cpf: '529.982.247-25' }, FIELDS.clients, { partial: true }).cpf === '52998224725',
  'CPF normalizado p/ unicidade');
throws(() => cleanEntityPayload('clients', { cpf: '123' }, FIELDS.clients, { partial: true }), /INVALID_CPF/, 'CPF inválido recusado');
throws(() => cleanEntityPayload('clients', { email: 'sem-arroba' }, FIELDS.clients, { partial: true }), /INVALID_EMAIL/, 'e-mail inválido recusado');
ok(parsePagination(new URLSearchParams('limit=500&offset=1000')).offset === 1000, 'paginação backup offset');
throws(() => parsePagination(new URLSearchParams('limit=abc')), /INVALID_LIMIT/, 'limit inválido recusado');
throws(() => parsePagination(new URLSearchParams('limit=0')), /INVALID_LIMIT/, 'limit zero recusado');
throws(() => parsePagination(new URLSearchParams('limit=501')), /INVALID_LIMIT/, 'limit acima do teto recusado');
throws(() => parsePagination(new URLSearchParams('offset=-1')), /INVALID_OFFSET/, 'offset negativo recusado');
ok(deletePolicy('products') === 'soft' && deletePolicy('commands') === 'refuse' && deletePolicy('agenda_blocks') === 'hard',
  'DELETE físico protegido (soft/recusa)');

/* Aura + checklist da cliente real */
const guide = clientSafeDocument({ id: 'g1', client_id: 'c1', payload: {
  kind: 'home_care_guide', title: 'Guia', items: [{ id: 'a', name: 'Óleo' }],
  homeCareChecklist: { '2026-12-21': ['a', 'a'], 'lixo': ['x'] }, internal: 'segredo' } });
ok(guide.payload.homeCareChecklist['2026-12-21'].join() === 'a' && !('internal' in guide.payload),
  'clientSafeDocument inclui checklist sanitizado, sem campo interno');
ok(sanitizeAuraAnswers({ washFrequency: '2', nested: { x: 1 }, big: 'y'.repeat(500) }).big.length === 300
  && !('nested' in sanitizeAuraAnswers({ nested: {} })), 'answers Aura sanitizadas');
ok(Object.keys(sanitizeHomeCareChecklist({ '2026-12-21': ['a'] })).length === 1, 'checklist sanitizado');

const dashboard = await readFile(new URL('../functions/api/client/dashboard.js', import.meta.url), 'utf8');
ok(dashboard.includes("body.action==='save_aura_questionnaire'"), 'action save_aura_questionnaire existe');
ok(dashboard.includes("body.action==='home_care_checklist'"), 'action home_care_checklist existe');
ok(dashboard.includes("payload->>'kind'='aura_questionnaire'") && dashboard.includes('client_id=${client.id}'),
  'aura escopada à dona');
ok(dashboard.includes("payload->>'kind' IS NULL OR payload->>'kind'='responsibility_term'"),
  'Aura/guia fora dos termos assináveis');

/* dedupe fatura */
const inv = { card_name: 'Inter', card_last4: '1234', due_at: '2027-01-10', total: 100, classification: 'Salão', category: 'Cartão' };
ok(invoiceFingerprint(inv) === invoiceFingerprint({ ...inv, card_name: ' inter ' }), 'fingerprint fatura estável (dedupe)');
const items = buildInvoiceItems(inv, [
  { merchant: 'Loja', amount: 50, date: '2026-12-01', installments: 2, installment_no: 1, category: 'Cartão' },
  { merchant: 'Loja', amount: 50, date: '2026-12-01', installments: 2, installment_no: 1, category: 'Cartão' }
], invoiceFingerprint(inv));
ok(items.items.length === 2, 'parcela repetida na leitura não duplica');
const payables = await readFile(new URL('../functions/api/payables.js', import.meta.url), 'utf8');
ok(payables.includes('eddu-fatura-') && payables.includes('ATTACHMENT_STORAGE_NOT_CONFIGURED')
  && !payables.includes('storage_ref,extracted_data,status)\n    VALUES(${payableId},${filename},${mimeType},${data}'),
  'fatura com trava de dedupe; anexo sem base64 no Postgres');

/* webhook sem reconsulta não liquida */
ok(settlementDecision(true, { verified: false, reason: 'X' }).paid === false
  && settlementDecision(true, { verified: false }).status === 'PENDING_VERIFICATION',
  'webhook pago sem reconsulta não liquida');
ok(settlementDecision(true, { verified: true, paid: true, paidAmount: 10 }).paid === true,
  'reconsulta oficial paga liquida');
const picpayRecheck = await recheckGatewayPayment({}, 'PicPay', { merchantChargeId: 'abc' });
ok(picpayRecheck.verified === false && picpayRecheck.reason === 'PICPAY_RECHECK_NOT_CONFIGURED',
  'PicPay sem endpoint configurado não liquida (sem URL inventada)');
for (const gw of ['picpay', 'stripe', 'asaas', 'pagbank']) {
  const src = await readFile(new URL(`../functions/api/webhooks/${gw}.js`, import.meta.url), 'utf8');
  ok(src.includes('recheckGatewayPayment') && src.includes('settlementDecision'), `webhook ${gw} reconsulta antes de liquidar`);
}

/* agenda: override + ordem + fila */
const approvals = await readFile(new URL('../functions/api/agenda-approvals.js', import.meta.url), 'utf8');
ok(approvals.includes('checkReservationApproval') && approvals.includes('override_reason'), 'fila: pré-checagem + override com motivo');
ok(approvals.indexOf("a.status = 'requested'") < approvals.indexOf('LIMIT 200'), 'fila filtra antes do LIMIT');
const reservations = await readFile(new URL('../functions/api/_lib/agenda-reservations.js', import.meta.url), 'utf8');
ok(reservations.indexOf("status = 'confirmed'") < reservations.indexOf('mirrorAppointmentToGoogle(env'),
  'confirma no Neon antes do espelho Google');
ok(reservations.includes('needs_override') && reservations.includes('fora_expediente'), 'exceção domingo/7h registrada');
const entity = await readFile(new URL('../functions/api/data/[entity].js', import.meta.url), 'utf8');
ok(entity.includes('SIMULTANEAMENTE') && entity.includes('assertNoDoubleBooking'), 'simultâneo permitido no servidor (descanso só sugestão)');
ok(entity.includes('emailVerified') && entity.includes('DELETE_PROTECTED') && entity.includes('next_offset'),
  'vínculo verificado, DELETE protegido, paginação backup');
const settlement = await readFile(new URL('../functions/api/_lib/payment-settlement.js', import.meta.url), 'utf8');
const manual = await readFile(new URL('../functions/api/manual-payments.js', import.meta.url), 'utf8');
ok(settlement.includes('stock_decrement') && manual.includes('stock_decrement'), 'baixa de estoque na venda (gateway + manual)');

console.log(`\nsmoke-auditoria-backend: ${n} checks PASS`);
