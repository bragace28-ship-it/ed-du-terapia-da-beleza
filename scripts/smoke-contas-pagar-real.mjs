/* Smoke Contas a Pagar REAL (23/12/2026): falta só obrigação com
   fonte; provável/a confirmar fora; desativada no histórico. */
import assert from 'node:assert';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { buildModel, renderHtml } = require('../master/runtime-contas-pagar-real.js');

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
ok(m.totals.aConfirmarValor === 1850 + 360 + 201.30 + 1261.08, 'valor a confirmar separado da falta');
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

console.log('\nSMOKE CONTAS A PAGAR REAL: PASS (' + n + ')');
