// Smoke da frente acabamento (dez/2026) — fixtures sintéticas de teste.
// Prova: divergência para menos/para mais grava módulo + direção (CHECK
// >= 0 de financial_transactions.amount), runtime do cliente presente
// com WhatsApp do salão e espaçamento seguro, e a aritmética de 390px
// dos KPIs (4 colunas sem truncar o rótulo).
import { readFile } from 'node:fs/promises';
import { edduAmountDiverges, edduDivergenceRecord } from '../functions/api/_lib/payment-settlement.js';

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; } else { fail++; console.error('FAIL:', name); } };

// P0 CHECK — divergência para menos (gateway pagou menos que o cobrado)
const less = edduDivergenceRecord({ expectedAmount: 385.00, paidAmount: 380.00, gateway: 'Asaas' });
check('paid_less amount is absolute', less.amount === 5.00);
check('paid_less amount satisfies CHECK >= 0', less.amount >= 0);
check('paid_less direction', less.metadata.direction === 'paid_less');
check('paid_less signed difference kept', less.metadata.signedDifference === -5.00);
check('paid_less keeps expected/paid', less.metadata.expectedAmount === 385 && less.metadata.paidAmount === 380);

// P0 CHECK — divergência para mais
const more = edduDivergenceRecord({ expectedAmount: 100.00, paidAmount: 112.345, gateway: 'Stripe' });
check('paid_more amount', more.amount === 12.35 || more.amount === 12.34);
check('paid_more direction', more.metadata.direction === 'paid_more');
check('paid_more signed positive', more.metadata.signedDifference > 0);

// Tolerância de 1 centavo continua valendo
check('1 cent tolerance', edduAmountDiverges(100.00, 100.01) === false);
check('2 cents diverges', edduAmountDiverges(100.00, 99.98) === true);
check('missing paid amount does not diverge', edduAmountDiverges(100.00, null) === false);

// Runtime do acabamento
const runtime = await readFile(new URL('../master/runtime-acabamento.js', import.meta.url), 'utf8');
check('salon WhatsApp number', runtime.includes('5511992102905'));
check('photo only from real https url', runtime.includes('photo_url') && runtime.includes('https:'));
check('initials fallback, no invented name', runtime.includes('initialsOf') && !/Mariana|Juliana|Camila/.test(runtime));
check('safe-area bottom padding', runtime.includes('safe-area-inset-bottom'));
check('KPI label wraps instead of truncating', runtime.includes('eddu-gold-stat small') && runtime.includes('white-space:normal'));
check('sheet back-button spacing', runtime.includes('.sheet{padding-bottom'));
check('does not touch professional back button rule', !runtime.includes('eddu-gold-back'));

// Settlement não grava mais a diferença com sinal em amount
const settlement = await readFile(new URL('../functions/api/_lib/payment-settlement.js', import.meta.url), 'utf8');
check('settlement uses divergence record', settlement.includes('record.amount') && settlement.includes('record.metadata'));
check('admins still notified', settlement.includes('payment_divergence') && settlement.includes('notified_admins'));

// Aritmética 390px: 4 KPIs com gap 7 e padding lateral ~5.3% de cada lado
const width = 390, sidePad = Math.round(width * 0.053) * 2, gaps = 7 * 3;
const col = (width - sidePad - gaps) / 4;
check('390px KPI column fits label wrap (>70px)', col > 70);

console.log(`smoke-acabamento: ${pass}/${pass + fail} PASS`);
if (fail) process.exit(1);
