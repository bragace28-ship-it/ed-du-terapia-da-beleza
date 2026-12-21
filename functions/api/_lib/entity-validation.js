// ED & DU — validação pura da API genérica de dados (auditoria 21/12/2026).
// Regra central: PATCH parcial NÃO é criação — campo ausente fica como está
// no Neon (nunca zera total, nunca exige name/starts_at de novo). Campo
// presente é validado; valor negativo em campo monetário/estoque é recusado.
import { validateAnamnesisFiles, isValidGalleryRef } from './anamnesis-media.js';
import { validateDocumentPayload } from './home-care.js';

export const REQUIRED_FIELDS = {
  clients: ['name'], professionals: ['name'], services: ['name'], products: ['name'],
  appointments: ['starts_at', 'ends_at'], appointment_services: ['appointment_id', 'service_id'],
  financial_transactions: ['type', 'direction', 'amount', 'description']
};

// Campos que nunca podem ser negativos (profit e points de ajuste ficam de
// fora de propósito: prejuízo e estorno de pontos são reais).
export const NON_NEGATIVE_FIELDS = new Set([
  'loyalty_points', 'commission_rate', 'price', 'price_base', 'price_long', 'service_cost',
  'sale_price', 'cost_price', 'stock', 'minimum_stock', 'discount', 'subtotal', 'total',
  'total_cost', 'commission', 'quantity', 'unit_price', 'unit_cost', 'commission_percent',
  'amount', 'value', 'usage_limit', 'usage_count', 'points_balance', 'points_awarded',
  'credit_limit', 'total_amount', 'paid_amount', 'installments', 'installment_no',
  'payment_installments', 'payment_estimated_fee', 'payment_estimated_net',
  'payment_installment_amount'
]);

export function validCpf(value) {
  const cpf = String(value ?? '').replace(/\D/g, '');
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const pos of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < pos; i++) sum += Number(cpf[i]) * (pos + 1 - i);
    const digit = (sum * 10) % 11 % 10;
    if (digit !== Number(cpf[pos])) return false;
  }
  return true;
}

export function parsePagination(searchParams) {
  const rawLimit = searchParams.get('limit');
  const rawOffset = searchParams.get('offset');
  let limit = 100, offset = 0;
  if (rawLimit != null && rawLimit !== '') {
    if (!/^\d+$/.test(rawLimit.trim())) throw new Error('INVALID_LIMIT');
    limit = Number(rawLimit);
    if (limit < 1 || limit > 500) throw new Error('INVALID_LIMIT');
  }
  if (rawOffset != null && rawOffset !== '') {
    if (!/^\d+$/.test(rawOffset.trim())) throw new Error('INVALID_OFFSET');
    offset = Number(rawOffset);
    if (offset > 100000) throw new Error('INVALID_OFFSET');
  }
  return { limit, offset };
}

// DELETE físico protegido: catálogo/cadastro vira soft (active=false),
// registro financeiro/histórico é recusado (cancele, não apague), e só
// vínculo/bloqueio/aviso pode sair de verdade.
const SOFT_DELETE = new Set(['clients', 'professionals', 'services', 'products', 'coupons']);
const HARD_DELETE = new Set(['agenda_blocks', 'notifications', 'appointment_services']);
export function deletePolicy(table) {
  if (SOFT_DELETE.has(table)) return 'soft';
  if (HARD_DELETE.has(table)) return 'hard';
  return 'refuse';
}

export function cleanEntityPayload(table, body, allowedFields, { partial = false } = {}) {
  const allowed = new Set(allowedFields || []);
  const row = {};
  for (const [key, value] of Object.entries(body || {})) if (allowed.has(key)) row[key] = value;
  if (table === 'notifications') {
    if (row.message == null && body?.body != null) row.message = body.body;
    if (row.metadata == null && body?.payload != null) row.metadata = body.payload;
  }
  for (const field of REQUIRED_FIELDS[table] || []) {
    if (!partial && (row[field] == null || row[field] === '')) throw new Error(field + '_required');
    if (partial && field in row && (row[field] == null || row[field] === '')) throw new Error(field + '_required');
  }
  // Negativos e não-numéricos em campo numérico conhecido: recusados com
  // erro visível, nunca gravados nem convertidos em zero em silêncio.
  for (const [key, value] of Object.entries(row)) {
    if (value == null || value === '') continue;
    if (NON_NEGATIVE_FIELDS.has(key)) {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error('INVALID_NUMBER:' + key);
      if (n < 0) throw new Error('NEGATIVE_VALUE:' + key);
      row[key] = n;
    }
  }
  if (row.duration_minutes != null && row.duration_minutes !== '') {
    const d = Number(row.duration_minutes);
    if (!Number.isFinite(d) || d <= 0) throw new Error('INVALID_DURATION');
    row.duration_minutes = d;
  }
  if (row.email != null && row.email !== '') {
    const email = String(row.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('INVALID_EMAIL');
    row.email = email;
  }
  if (table === 'clients' && row.cpf != null && row.cpf !== '') {
    if (!validCpf(row.cpf)) throw new Error('INVALID_CPF');
    row.cpf = String(row.cpf).replace(/\D/g, ''); // dígitos: unicidade compara igual
  }
  if (table === 'financial_transactions' && row.direction != null && !['in', 'out'].includes(row.direction)) {
    throw new Error('INVALID_TRANSACTION_DIRECTION');
  }
  if (table === 'appointments') {
    if (row.status != null && !['requested', 'confirmed', 'rescheduled', 'in_progress', 'completed', 'cancelled', 'no_show'].includes(String(row.status))) {
      throw new Error('INVALID_APPOINTMENT_STATUS');
    }
    // Período só é conferido aqui quando os dois lados vieram; PATCH de um
    // lado só é conferido contra o registro existente no handler.
    if (row.starts_at != null && !Number.isFinite(Date.parse(row.starts_at))) throw new Error('INVALID_APPOINTMENT_PERIOD');
    if (row.ends_at != null && !Number.isFinite(Date.parse(row.ends_at))) throw new Error('INVALID_APPOINTMENT_PERIOD');
    if (row.starts_at != null && row.ends_at != null && Date.parse(row.ends_at) <= Date.parse(row.starts_at)) {
      throw new Error('INVALID_APPOINTMENT_PERIOD');
    }
  }
  if (table === 'anamneses' && row.files != null && !validateAnamnesisFiles(row.files)) throw new Error('INVALID_MEDIA_REFERENCE');
  if (table === 'before_after_gallery') {
    for (const field of ['before_ref', 'after_ref', 'collage_ref']) {
      if (row[field] != null && !isValidGalleryRef(row[field])) throw new Error('INVALID_MEDIA_REFERENCE');
    }
  }
  if (table === 'terms') {
    const invalid = validateDocumentPayload(row, { partial });
    if (invalid) throw new Error(invalid);
  }
  // Total da comanda: só nasce zerado na criação sem total informado.
  // Em PATCH parcial, total ausente NUNCA entra no UPDATE.
  if (table === 'commands' && !partial && row.total == null) row.total = 0;
  return row;
}
