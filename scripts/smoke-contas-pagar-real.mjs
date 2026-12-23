/* Smoke Contas a Pagar REAL (23/12/2026): falta só obrigação com
   fonte; provável/a confirmar fora; desativada no histórico. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
// Runtime é script clássico do navegador: carrega como os outros smokes.
eval(readFileSync(new URL('../master/runtime-contas-pagar-real.js', import.meta.url), 'utf8'));
const { buildModel, renderHtml } = globalThis.EDDU_CONTAS_PAGAR_REAL;

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; console.log('PASS', msg); };
const stmt = (id, date, description, amount, meta = {}) => ({
  id, type: 'bank_statement', direction: 'out', description,
  amount: Math.abs(amount), paid_at: date, status: 'statement',
  metadata: { kind: 'bank_statement', account: 'Nubank', signed_amount: amount, classification: 'despesa', ...meta }
});

const data = {
  payables: [
    // 7 prováveis mantidas: a confirmar, fora da falta
    { id: 'f-aluguel', description: 'Aluguel — Suely', supplier: 'Aluguel — Suely', amount: 1850, paid_amount: 0,
      due_at: '2027-01-17', status: 'Aberta', classification: 'Salão',
      metadata: { kind: 'fixed_bill', fixed_key: 'aluguel-suely', confirmation_state: 'a_confirmar',
        history: [{ month: '2026-01', total: 1850 }, { month: '2026-07', total: 1440 }] } },
    { id: 'f-william', description: 'William Pamfilli Pagamentos', supplier: 'William', amount: 360, paid_amount: 0,
      due_at: '2027-01-19', status: 'Aberta', classification: 'Casa',
      metadata: { kind: 'fixed_bill', fixed_key: 'rec-william-pamfilli-pagamentos', confirmation_state: 'a_confirmar',
        scope_note: 'pessoal', history: [{ month: '2026-11', total: 360 }, { month: '2026-12', total: 360 }] } },
    // falsa desativada: histórico com motivo, fora de tudo
    { id: 'f-picpay', description: 'Picpay Instituicao Pagamento', supplier: 'Picpay', amount: 1206.75, paid_amount: 0,
      due_at: '2026-12-24', status: 'Cancelada', classification: 'Salão',
      cancelled_reason: 'Desativada: pagamento de fatura, não é conta fixa',
      metadata: { kind: 'fixed_bill', fixed_key: 'rec-picpay-instituicao-pagamento', confirmation_state: 'desativada' } },
    // boleto BRB pago: histórico
    { id: 'brb', description: 'Boleto cartão BRB — pago', supplier: 'Cartão BRB', amount: 912.94, paid_amount: 912.94,
      due_at: '2026-12-22', status: 'Paga', classification: 'Casa',
      metadata: { kind: 'boleto_pago', source_note: 'Extrato Nubank 17–23/12: boleto BRB pago em 22/12' } },
    // manual real vencida
    { id: 'm1', description: 'Boleto fornecedor', supplier: 'Distribuidora', amount: 250, paid_amount: 50,
      due_at: '2026-12-10', status: 'Parcial', metadata: {} }
  ],
  cardInvoices: [
    // PicPay dez QUITADA: pagamentos registrados somam o total
    { id: 'inv-picpay', card_name: 'PicPay', amount: 3973.48, due_at: '2026-12-20', status: 'Paga',
      metadata: { invoice_key: 'picpay-2026-12', confirmation_state: 'confirmada', paid_total: 3973.48,
        source_note: 'Fatura PicPay 12/2026 conferida + extrato',
        payments: [
          { date: '2026-12-17', amount: 861.40 }, { date: '2026-12-17', amount: 710.73 },
          { date: '2026-12-18', amount: 531.58 }, { date: '2026-12-20', amount: 935.27 },
          { date: '2026-12-22', amount: 934.50 }] } },
    // Digio provável aberta + Inter sem quitação confirmada: a confirmar
    { id: 'inv-digio', card_name: 'Digio', amount: 201.30, due_at: '2026-12-20', status: 'A confirmar',
      metadata: { invoice_key: 'digio-2026-12', confirmation_state: 'a_confirmar' } },
    { id: 'inv-inter', card_name: 'Inter', amount: 1261.08, due_at: '2026-12-11', status: 'A confirmar',
      metadata: { invoice_key: 'inter-2026-12', confirmation_state: 'a_confirmar' } }
  ],
  financialTransactions: [
    stmt('s1', '2026-12-17', 'Transferência enviada pelo Pix PICPAY INSTITUICAO DE PAGAMENTO S A', -861.40,
      { invoice_key: 'picpay-2026-12', invoice_match_confirmed: true, invoice_payment: true }),
    // transferência para si mesmo e pagamento de cartão nunca viram provável
    stmt('s2', '2026-10-11', 'Transferência enviada pelo Pix Carlos Eduardo Braga - NEON', -500, { classification: 'transferencia' }),
    stmt('s3', '2026-11-11', 'Transferência enviada pelo Pix Carlos Eduardo Braga - NEON', -600, { classification: 'transferencia' }),
    stmt('s4', '2026-12-11', 'Transferência enviada pelo Pix Carlos Eduardo Braga - NEON', -700, { classification: 'transferencia' }),
    stmt('s5', '2026-10-07', 'Pagamento de boleto efetuado CARTAO BRB SA', -700),
    stmt('s6', '2026-11-07', 'Pagamento de boleto efetuado CARTAO BRB SA', -800),
    stmt('s7', '2026-12-07', 'Pagamento de boleto efetuado CARTAO BRB SA', -900),
    // provável de verdade: Vivo 3 meses
    stmt('s8', '2026-10-08', 'VIVO FIBRA', -180), stmt('s9', '2026-11-08', 'VIVO FIBRA', -180),
    stmt('s10', '2026-12-08', 'VIVO FIBRA', -185)
  ]
};

const m = buildModel(data, { today: '2026-12-23', dismissedKeys: ['rec-picpay-instituicao-pagamento'] });

// Falta de verdade: só manual 200. PicPay quitada, Digio/Inter a confirmar, fixas previstas fora.
ok(m.totals.faltaReal === 200, 'falta real só obrigação com fonte = 200');
ok(m.reais.length === 1 && m.reais[0].kind === 'manual', 'só a manual é falta real');
ok(m.historico.some(x => x.label === 'Fatura PicPay' && x.kind === 'paga' && x.missing === 0),
  'PicPay dez quitada no histórico, falta zero (não 934,50)');
ok(m.aConfirmar.length === 4, 'a confirmar: aluguel + William + Digio + Inter');
ok(m.totals.aConfirmarValor === undefined, 'sem total misto de meses a confirmar');
ok(JSON.stringify(m.totals.aConfirmarPorMes) === JSON.stringify([
  { month: '2026-12', label: 'Dezembro/2026', count: 2, valor: 1462.38 },
  { month: '2027-01', label: 'Janeiro/2027', count: 2, valor: 2210 }]),
  'a confirmar separado por mês: dez 1.462,38 × jan 2.210,00');
ok(m.aConfirmar[0].due === '2026-12-11', 'a confirmar ordenado por vencimento (Inter primeiro)');
ok(m.historico.some(x => x.kind === 'desativada' && /não é conta fixa/.test(x.source)),
  'falsa desativada no histórico com motivo, sem apagar');
ok(m.historico.some(x => /BRB/.test(x.label) && x.kind === 'paga'), 'boleto BRB pago no histórico');
ok(m.provaveis.length === 1 && m.provaveis[0].key === 'internet-vivo',
  'provável só Vivo; transferência própria e pagamento de cartão não viram fixa');
const html = renderHtml(m);
for (const trecho of ['FALTA DE VERDADE', 'A confirmar — fora da falta', 'Fixas confirmadas',
  'Prováveis — a confirmar', 'Histórico e desativadas', 'Origem:', 'Fatura PicPay',
  'É falta real — confirmar', 'Já paguei — quitar', 'Nova conta manual']) {
  ok(html.includes(trecho), 'tela mostra: ' + trecho);
}
ok(!html.includes('Neon'), 'tela sem jargão do banco de dados');

// Pagamento provável de fatura não abate; confirmado abate sem somar.
const data2 = JSON.parse(JSON.stringify(data));
data2.cardInvoices = [{ id: 'inv-x', card_name: 'Nubank', amount: 1000, due_at: '2026-12-20',
  status: 'Analisada', metadata: { invoice_key: 'nu-dez' } }];
data2.payables = [];
data2.financialTransactions = [stmt('sx', '2026-12-19', 'Pagamento de fatura Nubank', -400)];
const m2 = buildModel(data2, { today: '2026-12-23' });
ok(m2.reais[0].missing === 1000 && m2.reais[0].probablePaid === 400 &&
  m2.reais[0].missingIfProbableConfirmed === 600, 'provável não abate; mostra falta se confirmar');
data2.financialTransactions[0].metadata.invoice_key = 'nu-dez';
data2.financialTransactions[0].metadata.invoice_match_confirmed = true;
const m3 = buildModel(data2, { today: '2026-12-23' });
ok(m3.reais[0].missing === 600, 'confirmado abate uma vez só');

/* ===== Testes A–G da reconstrução financeira ===== */
// A: fatura é UMA obrigação; itens são detalhe, nunca contas separadas.
const dataA = { payables: [1, 2, 3].map(i => ({
    id: 'item' + i, description: 'Compra ' + i, supplier: 'Loja', amount: 100 * i, paid_amount: 0,
    due_at: '2026-12-20', status: 'Aberta', card_invoice: true,
    metadata: { kind: 'invoice_purchase', invoice_key: 'inv-a', card_name: 'PicPay' } })),
  cardInvoices: [{ id: 'inv-a-id', card_name: 'PicPay', amount: 600, due_at: '2026-12-20',
    status: 'Analisada', metadata: { invoice_key: 'inv-a',
      breakdown: { previous_balance: 150, charges: { juros: 42.10, iof: 3.20, multa: 12 } } } }],
  financialTransactions: [] };
const mA = buildModel(dataA, { today: '2026-12-23' });
ok(mA.reais.length === 1 && mA.reais[0].total === 600, 'A: fatura uma só, total oficial');
// B: parcial provável não abate; confirmado abate sem duplicar (acima, m2/m3).
ok(m2.reais[0].probablePaid === 400 && m3.reais[0].missing === 600, 'B: conciliação parcial provável × confirmado');
// C: quitada com pagamentos registrados soma o total, saldo zero.
ok(m.historico.find(x => x.label === 'Fatura PicPay').paid === 3973.48, 'C: pagamentos parciais quitam, saldo zero');
// D: a confirmar fora da falta.
ok(m.totals.faltaReal === 200 && m.totals.aConfirmarCount === 4, 'D: a confirmar fora da falta real');
// E: desativada no histórico com motivo e não volta como provável.
ok(!m.provaveis.some(g => /picpay/i.test(g.key)) &&
  m.historico.some(x => x.kind === 'desativada'), 'E: falsa desativada guardada, sem apagar, não volta');
// F: juros/custo do crédito só com fonte; saldo anterior sinalizado.
ok(mA.reais[0].creditCost === 57.30 && mA.reais[0].previousBalance === 150,
  'F: custo do crédito da fatura (juros+IOF+multa) e saldo anterior');
ok(/Custo do crédito nesta fatura/.test(mA.reais[0].evidence) &&
  /rotativo/.test(mA.reais[0].evidence), 'F: evidência de juros e rotativo na linha');
ok(/não informado na fatura — não inventado/.test(
  m.aConfirmar.find(x => x.label === 'Fatura Digio').evidence), 'F: sem fonte, custo não é inventado');
// G: inteligência rastreável + compromisso futuro separado + ordem.
ok(mA.insights.some(i => /vencida com falta/.test(i.text)), 'G: alerta de fatura vencida e risco de juros');
ok(m.insights.some(i => /Dezembro\/2026: 2 item\(ns\) a confirmar somando R\$ 1\.462,38/.test(i.text)) &&
  m.insights.some(i => /Janeiro\/2027: 2 item\(ns\) a confirmar somando R\$ 2\.210,00/.test(i.text)),
  'G: leitura dos a confirmar separada por mês');
ok(!html.includes('3.672,38'), 'tela nunca mostra total misto dez+jan');
ok(/Rastreio: fatura picpay-2026-12/.test(
  m.historico.find(x => x.label === 'Fatura PicPay').trace), 'G: rastreio da fatura e pagamentos');
ok(renderHtml(mA).includes('Leitura do sistema'), 'G: leitura do sistema na tela');

/* Cenário real 23/12 (correção do Carlos: não falta 4 mil esse mês):
   dez a confirmar 1.462,38 × jan/2027 provável 3.445,46; o misto
   4.907,84 nunca aparece como falta nem como total da tela. */
const jan7 = [['Faculdade', 424, '2027-01-07'], ['Condomínio', 314.16, '2027-01-09'],
  ['DAS — Simples Nacional', 87.05, '2027-01-15'], ['Aluguel — Suely', 1850, '2027-01-17'],
  ['William Pamfilli Pagamentos', 360, '2027-01-19'], ['Luz — Enel (casa + salão)', 246.29, '2027-01-19'],
  ['Água — Sabesp (casa + salão)', 163.96, '2027-01-19']];
const mReal = buildModel({
  payables: jan7.map(([description, amount, due_at], i) => ({
    id: 'jan' + i, description, supplier: description, amount, paid_amount: 0, due_at,
    status: 'Aberta', classification: 'Salão',
    metadata: { kind: 'fixed_bill', fixed_key: 'k' + i, confirmation_state: 'a_confirmar', expected: true } })),
  cardInvoices: data.cardInvoices, financialTransactions: []
}, { today: '2026-12-23' });
ok(mReal.totals.faltaReal === 0, 'real: falta de verdade dezembro = R$ 0,00');
ok(JSON.stringify(mReal.totals.aConfirmarPorMes) === JSON.stringify([
  { month: '2026-12', label: 'Dezembro/2026', count: 2, valor: 1462.38 },
  { month: '2027-01', label: 'Janeiro/2027', count: 7, valor: 3445.46 }]),
  'real: dez a confirmar 1.462,38 × jan/2027 provável 3.445,46');
const htmlReal = renderHtml(mReal);
ok(htmlReal.includes('Dezembro/2026 — a confirmar') && htmlReal.includes('R$ 1.462,38') &&
  htmlReal.includes('Janeiro/2027 — a confirmar') && htmlReal.includes('R$ 3.445,46'),
  'real: tela separa dezembro × janeiro/2027 com subtotal de cada mês');
ok(!htmlReal.includes('4.907,84') &&
  !mReal.insights.some(i => i.text.includes('4.907,84')),
  'real: 4.907,84 (misto) nunca aparece na tela nem na leitura');

console.log('\nSMOKE CONTAS A PAGAR REAL: PASS (' + n + ')');
