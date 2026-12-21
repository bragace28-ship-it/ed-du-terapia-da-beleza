/* Smoke importação histórica — fixtures SINTÉTICAS.
   node scripts/smoke-historico.mjs */
import { consolidateHistory, validateHistoricalCommand, isInvoicePaymentDescription } from '../functions/api/_lib/historical-import.js';

let passed = 0, failed = 0;
const check = (label, cond, detail = '') => {
  if (cond) { passed++; console.log('PASS', label); }
  else { failed++; console.log('FAIL', label, detail); }
};
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

const nubankA = { account: 'Nubank', filename: 'nu-out-nov.pdf', entries: [
  { date: '2026-10-05', description: 'Transferência recebida Cliente A', amount: 500 },
  { date: '2026-10-10', description: 'Pagamento de fatura Nubank', amount: -800 },
  { date: '2026-10-12', description: 'Pix enviado PagBank', amount: -300, classification: 'transferencia' },
  { date: '2026-11-03', description: 'Transferência recebida Cliente B', amount: 700 }
]};
const nubankOverlap = { account: 'Nubank', filename: 'nu-nov-dez.pdf', entries: [
  { date: '2026-11-03', description: 'Transferência recebida Cliente B', amount: 700 },
  { date: '2026-12-02', description: 'Transferência recebida Cliente C', amount: 900 },
  { date: '2026-12-05', description: 'Compra mercado', amount: -200 }
]};
const invoices = [{ card_name: 'Nubank', total: 800, due_at: '2026-10-10' }];

const r = consolidateHistory([nubankA, nubankOverlap], invoices);
check('dedupe período sobreposto', r.unique === 6 && r.duplicates_in_files === 1, JSON.stringify(r));
check('vendas consolidadas', eq(r.totals.sales, 2100) && r.totals.sales_count === 3);
check('fatura paga casada fora da despesa', r.totals.invoice_payments_matched === 1 && eq(r.totals.out, 200));
check('transferência fora', eq(r.totals.transfers, -300) && eq(r.totals.in, 2100));
check('selo conferido sem exceção', r.checked === true && r.exceptions.length === 0 && /Conferido/.test(r.seal));
check('mês a mês', r.by_month.length === 3 && eq(r.by_month[2].sales, 900));
check('período', r.period.from === '2026-10-05' && r.period.to === '2026-12-05');

const r2 = consolidateHistory([nubankA], []);
check('fatura sem casamento vira exceção', r2.checked === false && r2.exceptions.some(e => e.kind === 'fatura_sem_casamento'));
const r3 = consolidateHistory([nubankOverlap], invoices);
check('fatura sem pagamento vira exceção', r3.exceptions.some(e => e.kind === 'fatura_sem_pagamento'));
check('descrição fatura', isInvoicePaymentDescription('Pagamento de fatura') && !isInvoicePaymentDescription('Compra mercado'));

const v = validateHistoricalCommand({ from: '2026-10-05', to: '2026-12-05', confirm: true }, { total: 2100, count: 3 });
check('comanda histórica validada', eq(v.total, 2100) && v.marker.includes('2026-10-05'));
let threw = false;
try { validateHistoricalCommand({ from: '2026-10-05', to: '2026-12-05' }, { total: 2100, count: 3 }); } catch { threw = true; }
check('sem sim final não gera', threw);
threw = false;
try { validateHistoricalCommand({ from: '2026-10-05', to: '2026-12-05', confirm: true }, { total: 0, count: 0 }); } catch { threw = true; }
check('sem venda guardada não gera', threw);

console.log(`\nsmoke-historico: ${passed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
