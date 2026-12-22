/* Smoke importação histórica — fixtures SINTÉTICAS.
   node scripts/smoke-historico.mjs */
import { consolidateHistory, validateHistoricalCommand, isInvoicePaymentDescription } from '../functions/api/_lib/historical-import.js';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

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
check('fatura paga casada, despesa uma vez via pagamento', r.totals.invoice_payments_matched === 1 && eq(r.totals.out, 1000));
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


/* Regressão 21/12/2026: fatura junto com extrato NÃO vira venda.
   Antes: compras da fatura lidas como extrato saltaram vendas de
   R$ 93.756,02 para R$ 167.944,75 e período recuou a 2023. */
const runtimeSource = await readFile(resolve(process.cwd(), 'master/runtime-bank-reconciliation.js'), 'utf8');
const windowStub = { views: {} };
const documentStub = { getElementById: () => null,
  createElement: () => ({ style: {}, set textContent(v) {}, set id(v) {} }), head: { appendChild() {} } };
new Function('window', 'document', runtimeSource)(windowStub, documentStub);
const faturaTexto = ['PicPay Fatura','Total da fatura R$ 3.973,48','Vencimento 20/12/2026',
  'Pagamento mínimo R$ 595,00','21/12/2023 COMPRA ANTIGA PARC 01/12 500,00',
  '10/12 MERCADO TESTE 800,00'].join('\n');
check('front: fatura detectada como fatura, não extrato',
  windowStub.edduIsInvoiceDocument('PicPay_Fatura_122026.pdf', faturaTexto) === true);
const extratoTexto = ['Movimentações','Total de entradas 1.000,00','10 DEZ 2026',
  'Transferência recebida Cliente 1.000,00','Pagamento de fatura 800,00'].join('\n');
check('front: extrato Nubank não é fatura',
  windowStub.edduIsInvoiceDocument('extrato.pdf', extratoTexto) === false);

const bug = consolidateHistory([
  { account: 'Nubank', filename: 'extrato.pdf', kind: 'statement', entries: [
    { date: '2026-12-10', description: 'Transferência recebida Cliente', amount: 1000 },
    { date: '2026-12-17', description: 'Pix enviado PicPay', amount: -1500, classification: 'transferencia' },
    { date: '2026-12-19', description: 'Pix enviado PicPay', amount: -1538.98, classification: 'transferencia' }
  ]},
  { account: 'PicPay', filename: 'fatura.pdf', kind: 'invoice', entries: [
    { date: '2023-12-21', description: 'COMPRA ANTIGA PARC', amount: 500, classification: 'venda' },
    { date: '2026-12-10', description: 'MERCADO TESTE', amount: 800, classification: 'venda' }
  ]}
], [
  { card_name: 'PicPay', total: 3973.48, due_at: '2026-12-20' },
  { card_name: 'PicPay', total: 3973.48, due_at: '2026-12-20' },
  { card_name: 'Digio', total: 201.30, due_at: '2027-01-20' }
]);
check('bug: item de fatura nunca é venda', eq(bug.totals.sales, 1000) && bug.totals.sales_count === 1, JSON.stringify(bug.totals));
check('bug: período não recua por data de fatura', bug.period.from === '2026-12-10');
check('bug: fatura repetida deduplicada', bug.invoices.length === 2);
check('bug: pagamento parcial casado, despesa uma vez', eq(bug.totals.out, 3038.98) && eq(bug.totals.transfers, 0));
check('bug: exceção só real (parcial), futura sem exceção',
  bug.exceptions.length === 1 && bug.exceptions[0].kind === 'fatura_parcial', JSON.stringify(bug.exceptions));

console.log(`\nsmoke-historico: ${passed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
