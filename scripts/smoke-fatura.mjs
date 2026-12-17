/* Smoke da frente fatura+análise — fixtures SINTÉTICAS de teste,
   nunca dados de produção. Roda com: node scripts/smoke-fatura.mjs */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validateInvoiceImport, buildInvoiceItems, invoiceFingerprint, addMonthsClamped } from '../functions/api/_lib/invoice-import.js';
import { computePayablesAnalysis } from '../functions/api/_lib/payables-analysis.js';

let passed = 0, failed = 0;
function check(label, condition, detail = '') {
  if (condition) { passed++; console.log('PASS', label); }
  else { failed++; console.log('FAIL', label, detail); }
}
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

/* Parser: carrega o runtime com stub de window (sem DOM). */
const ocrSource = await readFile(resolve(process.cwd(), 'master/runtime-invoice-ocr.js'), 'utf8');
const windowStub = {};
new Function('window', 'document', ocrSource)(windowStub, { getElementById: () => null });
const parse = windowStub.edduInvoiceOcrParse;
check('parser exposto', typeof parse === 'function');

/* Fixture sintética estilo Nubank (TESTE) */
const nubank = parse([
  'FATURA DE TESTE — Nubank',
  'Cartão final 4321',
  'Vencimento 10/01/2027',
  'Total da fatura R$ 1.250,50',
  'Pagamento mínimo R$ 187,57',
  '05/12 MERCADO TESTE 350,00',
  '08/12 LOJA TESTE PARCELA 3/10 90,05',
  '12/12 STREAMING TESTE 39,90',
  '15/12 ESTORNO LOJA TESTE - 29,45',
  '20/12 FARMACIA TESTE 800,00'
].join('\n'), 'fatura-teste.pdf');
check('nubank: cartão', nubank.card_name === 'Nubank', nubank.card_name);
check('nubank: final do cartão', nubank.card_last4 === '4321', String(nubank.card_last4));
check('nubank: vencimento', nubank.due_at === '2027-01-10', String(nubank.due_at));
check('nubank: total explícito', eq(nubank.total, 1250.50) && nubank.total_explicit === true, String(nubank.total));
check('nubank: 5 lançamentos (mínimo fora)', nubank.purchases.length === 5, JSON.stringify(nubank.purchases.map(p => p.merchant)));
const parc = nubank.purchases.find(p => p.installments === 10);
check('nubank: parcela 3/10', !!parc && parc.installment_no === 3 && eq(parc.amount, 90.05));
const estorno = nubank.purchases.find(p => p.kind === 'estorno');
check('nubank: estorno negativo', !!estorno && eq(estorno.amount, -29.45));
const soma = nubank.purchases.reduce((s, p) => s + p.amount, 0);
check('nubank: soma confere com total', eq(soma, 1250.50), String(soma));

/* Fixture sintética estilo PicPay (TESTE), vencimento na linha seguinte */
const picpay = parse([
  'PicPay Card — fatura de teste',
  'Data de vencimento',
  '15/01/2027',
  'Valor total a pagar 499,90',
  '02/01 RESTAURANTE TESTE 3x 99,98',
  '03/01 TRANSPORTE TESTE 200,00'
].join('\n'), 'picpay.pdf');
check('picpay: vencimento linha seguinte', picpay.due_at === '2027-01-15', String(picpay.due_at));
check('picpay: total', eq(picpay.total, 499.90));
check('picpay: 3x vira parcela 1/3', picpay.purchases[0].installments === 3 && picpay.purchases[0].installment_no === null);

/* Linha ilegível vira "A conferir", nunca inventa */
const ilegivel = parse('Banco Teste\n10/01 ??? 123,45\nTotal da fatura 123,45', 'x.pdf');
check('ilegível: A conferir', ilegivel.purchases.length === 1 && ilegivel.purchases[0].merchant === 'A conferir');

/* Projeção de parcelas + resumo */
const { invoice, purchases } = validateInvoiceImport({
  invoice: { card_name: 'Nubank', card_last4: '4321', due_at: '2027-01-10', total: 1250.50, classification: 'Salão' },
  purchases: nubank.purchases.map(p => ({ merchant: p.merchant, amount: p.amount, date: p.date, installments: p.installments, installment_no: p.installment_no }))
});
const key = invoiceFingerprint(invoice);
const { items, summary } = buildInvoiceItems(invoice, purchases, key);
check('projeção: 4 atuais + 7 futuras', summary.current_count === 4 && summary.future_count === 7, JSON.stringify(summary));
check('projeção: divergência zero', eq(summary.divergence, 0), String(summary.divergence));
check('projeção: futuro total 7×90,05', eq(summary.future_total, 630.35));
const futuras = items.filter(i => i.metadata.projected);
check('projeção: primeira futura fev/2027 parcela 4/10', futuras[0].due_at === '2027-02-10' && futuras[0].metadata.installment_no === 4, futuras[0].due_at);
check('projeção: última futura ago/2027 parcela 10/10', futuras[6].due_at === '2027-08-10' && futuras[6].metadata.installment_no === 10, futuras[6].due_at);
check('projeção: atuais vencem no vencimento da fatura', items.filter(i => !i.metadata.projected).every(i => i.due_at === '2027-01-10'));
check('addMonthsClamped: 31/jan +1 = 28/fev', addMonthsClamped('2027-01-31', 1) === '2027-02-28');
check('fingerprint estável', invoiceFingerprint(invoice) === key);
check('fingerprint muda com total', invoiceFingerprint({ ...invoice, total: 1250.51 }) !== key);

/* Validação rejeita o que não pode entrar */
for (const [label, body] of [
  ['sem cartão', { invoice: { due_at: '2027-01-10', total: 10 }, purchases: [{ merchant: 'X', amount: 10 }] }],
  ['sem vencimento', { invoice: { card_name: 'Nubank', total: 10 }, purchases: [{ merchant: 'X', amount: 10 }] }],
  ['A conferir', { invoice: { card_name: 'Nubank', due_at: '2027-01-10', total: 10 }, purchases: [{ merchant: 'A conferir', amount: 10 }] }],
  ['parcela inválida', { invoice: { card_name: 'Nubank', due_at: '2027-01-10', total: 10 }, purchases: [{ merchant: 'X', amount: 10, installments: 3, installment_no: 4 }] }]
]) {
  let threw = false;
  try { validateInvoiceImport(body); } catch { threw = true; }
  check('validação rejeita: ' + label, threw);
}

/* Análise a partir de linhas sintéticas (TESTE) */
const rows = [
  ...items.map(i => ({ description: i.description, supplier: i.supplier, amount: i.amount, paid_amount: 0, due_at: i.due_at, status: 'Aberta', category: i.category, card_invoice: true, metadata: i.metadata })),
  { description: 'Aluguel teste', supplier: 'Imobiliária Teste', amount: 2000, paid_amount: 2000, due_at: '2026-12-20', status: 'Paga', category: 'Aluguel', card_invoice: false, metadata: {} },
  { description: 'Conta vencida teste', supplier: 'Fornecedor Teste', amount: 300, paid_amount: 100, due_at: '2027-01-02', status: 'Parcial', category: 'Produtos', card_invoice: false, metadata: {} },
  { description: 'Cancelada teste', supplier: 'X', amount: 9999, paid_amount: 0, due_at: '2027-01-05', status: 'Cancelada', category: 'Outros', card_invoice: false, metadata: {} }
];
const a = computePayablesAnalysis(rows, '2027-01-05');
check('análise: total jan/2027', eq(a.month_total, 1250.50 + 300), String(a.month_total)); /* compras atuais líquidas do estorno abatido (1.250,50 = total da fatura) + conta parcial 300 — varredura 15/12/2026 */
check('análise: cancelada fora', a.month_total < 9000);
check('análise: vencida 200 restante', eq(a.overdue_total, 200) && a.overdue_count === 1, String(a.overdue_total));
check('análise: próximos 7 dias inclui fatura dia 10', eq(a.upcoming.next_7.total, 1250.50), String(a.upcoming.next_7.total));
check('análise: parcelas futuras 7 meses', a.future_installments.length === 7 && eq(a.future_installments_total, 630.35));
check('análise: por cartão Nubank', a.by_card.length === 1 && a.by_card[0].name === 'Nubank' && eq(a.by_card[0].total, 1250.50), JSON.stringify(a.by_card));
check('análise: maior gasto farmácia', a.top_expenses[0].name.includes('FARMACIA') && eq(a.top_expenses[0].total, 800));
check('análise: mês anterior dez/2026', eq(a.previous_total, 2000) && a.month_change_percent !== null);
const empty = computePayablesAnalysis([], '2027-01-05');
check('análise vazia honesta', empty.month_total === 0 && empty.future_installments.length === 0 && empty.month_change_percent === null);

console.log('\nsmoke-fatura: ' + passed + ' PASS, ' + failed + ' FAIL');
process.exit(failed ? 1 : 0);
