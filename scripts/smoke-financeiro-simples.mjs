/* Smoke Financeiro simples (22/12/2026) — fixtures SINTÉTICAS,
   nenhum dado de produção. Confere: bruto/taxa/líquido pela
   estimativa guardada e confirmação manual, origem banco/forma,
   extrato sem duplicar comanda, saiu/sobra, gastos por categoria e
   salão×pessoal×casa+salão×a classificar, contas vencidas/hoje/
   7/30, fatura agrupada com parcial do extrato casado com
   evidência (e sem casamento a confirmar), fixo×recorrente×
   variável com evidência de meses, categoria/lado por item de
   fatura no servidor e leitura do extrato categorizada. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateInvoiceImport, buildInvoiceItems, invoiceFingerprint } from '../functions/api/_lib/invoice-import.js';
import { categorizeExpense } from '../functions/api/_lib/expense-categories.js';
import { validateStatementImport } from '../functions/api/_lib/bank-reconciliation.js';
import { consolidateHistory } from '../functions/api/_lib/historical-import.js';

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };
const eq = (a, b, label) => { assert.ok(Math.abs(Number(a) - Number(b)) < 0.005, label + ' (' + a + ' != ' + b + ')'); n++; };

const src = readFileSync(new URL('../master/runtime-financeiro-simples.js', import.meta.url), 'utf8');
globalThis.window = {
  views: {
    finance: () => 'gestao antiga',
    gestaoFinanceira: () => 'gestao',
    payables: () => '<div>Gestão de Contas a Pagar · contas do Neon</div>'
  },
  data: {},
  __EDDU_NEON_CONNECTED: true,
  __EDDU_FIN_MONTH: '2026-12'
};
globalThis.document = { addEventListener: () => {}, getElementById: () => null, head: null };
eval(src);
const F = globalThis.window.__EDDU_FIN_SIMPLES__;
ok(F && globalThis.window.EDDU_FINANCEIRO_SIMPLES_READY, 'runtime registra núcleo puro');
ok(typeof globalThis.window.views.finance === 'function', 'views.finance simples existe');
ok(globalThis.window.views.financeGestao() === 'gestao antiga', 'gestão anterior preservada acessível');

const uuid = s => '00000000-0000-4000-8000-' + String(s).padStart(12, '0');
const stmt = (id, date, description, amount, account, classification, extra = {}) => ({
  id: uuid(id), type: 'bank_statement', direction: amount < 0 ? 'out' : 'in',
  description, amount: Math.abs(amount), paid_at: date, due_date: date,
  status: 'statement', category: classification,
  metadata: { kind: 'bank_statement', account, signed_amount: amount, classification, ...extra }
});
const invItem = (id, supplier, amount, due, extra = {}) => ({
  id: uuid(id), description: supplier, supplier, amount, paid_amount: extra.paid || 0,
  due_at: due, status: 'Aberta', category: extra.category || 'Cartão',
  classification: extra.classification || 'Salão', card_invoice: true,
  metadata: {
    kind: extra.projected ? 'installment_projection' : 'invoice_purchase',
    invoice_key: extra.invoice_key, invoice_id: extra.invoice_id || null,
    card_name: extra.card, invoice_due_at: extra.invoice_due || due,
    projected: !!extra.projected, installments: extra.installments || null,
    installment_no: extra.installment_no || null,
    purchase_key: extra.purchase_key || null,
    expense_scope: extra.scope || null, expense_category: extra.category || null,
    classification_source: extra.scope ? 'pelo estabelecimento' : null
  }
});

const data = {
  payments: [
    { id: uuid(1), status: 'PAID', amount: 399.90, method: 'MANUAL_LINK', gateway: 'Nubank (manual)', paid_at: '2026-12-22T10:00:00',
      metadata: { manual: true, kind: 'nubank_link', bank: 'Nubank', chargeMethod: 'card',
        feeEstimate: { fee_known: true, fee_amount: 12.00, net_amount: 387.90 },
        manualConfirmation: { chargedAmount: 399.90, receivedAmount: 399.90, settledAmount: 399.90 } } },
    { id: uuid(2), status: 'PAID', amount: 379.90, method: 'MANUAL_LINK', gateway: 'PicPay (manual)', paid_at: '2026-12-22T11:00:00',
      metadata: { manual: true, kind: 'picpay_link', bank: 'PicPay', chargeMethod: 'card',
        feeEstimate: { fee_known: false, fee_amount: null, net_amount: null },
        manualConfirmation: { chargedAmount: 379.90, receivedAmount: 379.90, settledAmount: 379.90 } } },
    { id: uuid(3), status: 'PAID', amount: 190, method: 'CASH', gateway: 'Dinheiro (manual)', paid_at: '2026-12-22T12:00:00',
      metadata: { manual: true, kind: 'cash', chargeMethod: 'cash', feeEstimate: { fee_known: true, fee_amount: 0, net_amount: 190 } } },
    { id: uuid(4), status: 'PAID', amount: 99, method: 'MANUAL_LINK', gateway: 'Nubank (manual)', paid_at: '2026-12-22T13:00:00',
      metadata: { manual: true, kind: 'nubank_link', bank: 'Nubank', chargeMethod: 'pix',
        manualConfirmation: { chargedAmount: 99, receivedAmount: 99, settledAmount: 99 } } },
    { id: uuid(5), status: 'PAID', amount: 108888, method: 'Histórico consolidado', gateway: 'historico', paid_at: '2026-12-22T12:00:00',
      idempotency_key: 'historical-command:x', metadata: { kind: 'historical_consolidated' } }
  ],
  financialTransactions: [
    stmt(101, '2026-12-22', 'Transferência recebida pelo Pix Cliente Yve', 99, 'Nubank', 'venda'),
    stmt(102, '2026-12-20', 'Vendas - Disponivel CREDITO VISA', 300, 'PagBank', 'venda'),
    stmt(103, '2026-12-21', 'Transferência recebida Carlos Eduardo Braga', 500, 'Nubank', 'transferencia'),
    stmt(104, '2026-12-19', 'Transferência enviada pelo Pix PICPAY INSTITUICAO DE PAGAMENTO', -1000, 'Nubank', 'despesa'),
    stmt(105, '2026-12-10', 'Pagamento de fatura Nubank', -500, 'Nubank', 'despesa'),
    stmt(106, '2026-12-15', 'Pagamento de fatura Inter', -777, 'Nubank', 'despesa'),
    stmt(107, '2026-10-05', 'Pix enviado Suely Aparecida', -1440, 'Nubank', 'despesa'),
    stmt(108, '2026-11-05', 'Pix enviado Suely Aparecida', -1850, 'Nubank', 'despesa'),
    stmt(109, '2026-12-05', 'Pix enviado Suely Aparecida', -1850, 'Nubank', 'despesa'),
    stmt(110, '2026-10-10', 'VIVO FIBRA', -129.90, 'Nubank', 'despesa'),
    stmt(111, '2026-11-10', 'VIVO FIBRA', -129.90, 'Nubank', 'despesa'),
    stmt(112, '2026-12-10', 'VIVO FIBRA', -129.90, 'Nubank', 'despesa'),
    stmt(113, '2026-10-12', 'Compra mercado', -180, 'Nubank', 'despesa'),
    stmt(114, '2026-11-12', 'Compra mercado', -350, 'Nubank', 'despesa'),
    stmt(115, '2026-12-12', 'Compra mercado', -200, 'Nubank', 'despesa'),
    stmt(116, '2026-10-08', 'ENEL DISTRIBUICAO', -213.58, 'Nubank', 'despesa'),
    stmt(117, '2026-11-08', 'ENEL DISTRIBUICAO', -230, 'Nubank', 'despesa'),
    stmt(118, '2026-12-21', 'Pix enviado Edgard Ferreira da Silva', -300, 'Nubank', 'despesa'),
    stmt(119, '2026-12-18', 'Pix enviado Fornecedor Produtos', -100, 'Nubank', 'despesa'),
    { id: uuid(120), type: 'commission', direction: 'out', description: 'Baixa de comissão — Edgard Ferreira',
      amount: 300, paid_at: '2026-12-21', status: 'paid', category: 'commission',
      metadata: { kind: 'commission_payment' } },
    { id: uuid(121), type: 'payable', direction: 'out', description: 'Fornecedor de produtos do salão',
      amount: 100, paid_at: '2026-12-18', status: 'paid', category: 'Produtos do salão',
      metadata: { kind: 'payment', payable_id: uuid(202) } }
  ],
  payables: [
    { id: uuid(201), description: 'Aluguel — Suely', supplier: 'Suely', amount: 1850, paid_amount: 0,
      due_at: '2026-12-28', status: 'Aberta', category: 'Aluguel', classification: 'Salão', card_invoice: false,
      metadata: { kind: 'fixed_bill', fixed_key: 'aluguel-suely', expected_amount: 1850,
        history: [{ month: '2026-10', total: 1440 }, { month: '2026-11', total: 1850 }] } },
    { id: uuid(202), description: 'Fornecedor de produtos do salão', supplier: 'Fornecedor Produtos', amount: 600, paid_amount: 100,
      due_at: '2026-12-18', status: 'Parcial', category: 'Produtos do salão', classification: 'Salão', card_invoice: false, metadata: {} },
    { id: uuid(203), description: 'Luz — Enel (casa + salão)', supplier: 'Enel', amount: 220, paid_amount: 0,
      due_at: '2026-12-22', status: 'Aberta', category: 'Luz', classification: 'Híbrida', card_invoice: false, metadata: {} },
    { id: uuid(204), description: 'Faculdade', supplier: 'Faculdade', amount: 499, paid_amount: 0,
      due_at: '2027-01-05', status: 'Aberta', category: 'Faculdade', classification: 'Casa', card_invoice: false, metadata: {} },
    /* Fatura PicPay dez: itens somam o total lançado */
    invItem(301, 'NETFLIX.COM', 39.90, '2026-12-20', { card: 'PicPay', invoice_key: 'inv-picpay-dez', category: 'Assinaturas', scope: 'pessoal', classification: 'Casa' }),
    invItem(302, 'MERCADO TESTE', 800, '2026-12-20', { card: 'PicPay', invoice_key: 'inv-picpay-dez', category: 'Mercado', scope: 'pessoal', classification: 'Casa' }),
    invItem(303, 'FARMACIA TESTE', 500, '2026-12-20', { card: 'PicPay', invoice_key: 'inv-picpay-dez', category: 'Farmácia/saúde', scope: 'pessoal', classification: 'Casa' }),
    invItem(304, 'LOJA TESTE', 90.05, '2026-12-20', { card: 'PicPay', invoice_key: 'inv-picpay-dez', installments: 10, installment_no: 3, purchase_key: 'pur-loja', scope: 'a_classificar' }),
    invItem(305, 'DISTRIBUIDORA BELEZA TESTE', 2543.53, '2026-12-20', { card: 'PicPay', invoice_key: 'inv-picpay-dez', category: 'Produtos do salão', scope: 'salao' }),
    invItem(306, 'LOJA TESTE', 90.05, '2027-01-20', { card: 'PicPay', invoice_key: 'inv-picpay-dez', invoice_due: '2026-12-20', projected: true, installments: 10, installment_no: 4, purchase_key: 'pur-loja', scope: 'a_classificar' }),
    invItem(307, 'LOJA TESTE', 90.05, '2027-02-20', { card: 'PicPay', invoice_key: 'inv-picpay-dez', invoice_due: '2026-12-20', projected: true, installments: 10, installment_no: 5, purchase_key: 'pur-loja', scope: 'a_classificar' }),
    /* Histórico do mesmo cartão: Netflix todo mês */
    invItem(311, 'NETFLIX.COM', 39.90, '2026-09-20', { card: 'PicPay', invoice_key: 'inv-picpay-set', paid: 39.90, category: 'Assinaturas', scope: 'pessoal', classification: 'Casa' }),
    invItem(312, 'NETFLIX.COM', 39.90, '2026-10-20', { card: 'PicPay', invoice_key: 'inv-picpay-out', paid: 39.90, category: 'Assinaturas', scope: 'pessoal', classification: 'Casa' }),
    invItem(313, 'NETFLIX.COM', 39.90, '2026-11-20', { card: 'PicPay', invoice_key: 'inv-picpay-nov', paid: 39.90, category: 'Assinaturas', scope: 'pessoal', classification: 'Casa' }),
    invItem(314, 'MERCADO TESTE', 600, '2026-11-20', { card: 'PicPay', invoice_key: 'inv-picpay-nov', paid: 600, category: 'Mercado', scope: 'pessoal', classification: 'Casa' }),
    /* Fatura Nubank jan, parcial já pago no extrato em dez */
    invItem(321, 'MERCADO TESTE', 320.55, '2027-01-10', { card: 'Nubank', invoice_key: 'inv-nu-jan', category: 'Mercado', scope: 'pessoal', classification: 'Casa' }),
    invItem(322, 'FARMACIA TESTE', 800, '2027-01-10', { card: 'Nubank', invoice_key: 'inv-nu-jan', category: 'Farmácia/saúde', scope: 'pessoal', classification: 'Casa' }),
    invItem(323, 'STREAMING TESTE', 39.90, '2027-01-10', { card: 'Nubank', invoice_key: 'inv-nu-jan', category: 'Assinaturas', scope: 'pessoal', classification: 'Casa' }),
    invItem(324, 'LOJA TESTE', 90.05, '2027-01-10', { card: 'Nubank', invoice_key: 'inv-nu-jan', installments: 10, installment_no: 3, purchase_key: 'pur-loja-nu', scope: 'a_classificar' })
  ],
  cardInvoices: [
    { id: uuid(401), card_name: 'PicPay', amount: 3973.48, due_at: '2026-12-20', category: 'Cartão', status: 'Analisada',
      metadata: { invoice_key: 'inv-picpay-dez', card_last4: '1234' } },
    { id: uuid(402), card_name: 'Nubank', amount: 1250.50, due_at: '2027-01-10', category: 'Cartão', status: 'Analisada',
      metadata: { invoice_key: 'inv-nu-jan', card_last4: '4321' } },
    { id: uuid(403), card_name: 'PicPay', amount: 639.90, due_at: '2026-11-20', category: 'Cartão', status: 'Analisada',
      metadata: { invoice_key: 'inv-picpay-nov' } }
  ]
};

const NOW = new Date(2026, 11, 22, 15, 0, 0);
const x = F.computeFinance(data, '2026-12', NOW);

/* Entrou: bruto/taxa/líquido, histórico fora, extrato sem duplicar */
eq(x.entrou.bruto, 1068.80, 'bruto do mês');
eq(x.entrou.taxas, 12.00, 'taxa conhecida pela estimativa guardada');
eq(x.entrou.liquido, 976.90, 'líquido conhecido (inclui caiu pelo extrato)');
eq(x.entrou.brutoTaxaAConfirmar, 379.90, 'taxa PicPay a confirmar, sem percentual inventado');
eq(x.entrou.caiuSemDetalhe, 300, 'maquininha pelo extrato sem comanda');
eq(x.historicoConsolidado, 108888, 'histórico consolidado fora do mês');
ok(x.entrou.origens.some(o => o.bank === 'Nubank' && o.method === 'Cartão pelo link' && Math.abs(o.taxas - 12) < 0.005), 'origem Nubank cartão com taxa');
ok(x.entrou.origens.some(o => o.bank === 'PicPay' && o.brutoTaxaAConfirmar === 379.90), 'origem PicPay taxa a confirmar');
ok(x.entrou.origens.some(o => o.bank === 'Dinheiro' && o.liquido === 190), 'origem dinheiro');
ok(x.entrou.origens.some(o => o.bank === 'PagBank' && o.caiuSemDetalhe === 300), 'origem PagBank pelo extrato');

/* Saiu/sobra: fatura casada é liquidação, sem casamento é gasto */
eq(x.saiu.total, 4856.90, 'saiu da conta sem duplicar comissão/fornecedor');
eq(x.saiu.faturaPagaCasada, 1500, 'fatura paga casada (PicPay parcial + Nubank parcial)');
eq(x.saiu.faturaPagaSemCasamento, 777, 'fatura Inter sem casamento');
eq(x.sobra, -3500.10, 'sobra antes da taxa a confirmar');

/* Gastos por categoria e lado */
eq(x.gastos.total, 8050.38, 'gastos do mês');
const cat = name => x.gastos.porCategoria.find(c => c.name === name)?.total || 0;
eq(cat('Produtos do salão'), 3143.53, 'categoria produtos');
eq(cat('Mercado'), 1000, 'categoria mercado fatura+extrato');
eq(cat('Fatura de cartão'), 777, 'fatura sem casamento vira gasto uma vez');
const escopo = s => x.gastos.porEscopo.find(e => e.scope === s)?.total || 0;
eq(escopo('salao'), 5293.53, 'gasto do salão');
eq(escopo('pessoal'), 1539.90, 'gasto pessoal');
eq(escopo('compartilhada'), 1126.90, 'casa+salão sem rateio inventado');
eq(escopo('a_classificar'), 90.05, 'a classificar visível');

/* Fixo × recorrente × variável com evidência */
eq(x.recorrentes.totaisMes.fixo, 2239.80, 'fixo provável do mês');
eq(x.recorrentes.totaisMes.recorrente, 1590.05, 'recorrente do mês');
eq(x.recorrentes.totaisMes.variavel, 4220.53, 'variável do mês');
const grupo = name => x.recorrentes.gruposMes.find(g => g.name.includes(name));
ok(grupo('Suely').tipo === 'fixo' && grupo('Suely').monthsCount === 3, 'aluguel fixo provável com 3 meses');
ok(/1\.440,00/.test(grupo('Suely').evidence) && /variação/.test(grupo('Suely').evidence), 'evidência do aluguel mostra valores e variação');
ok(grupo('Vivo').tipo === 'fixo' && grupo('Vivo').monthsCount === 3, 'Vivo fixo provável');
ok(grupo('Netflix').tipo === 'fixo' && grupo('Netflix').monthsCount === 4, 'Netflix do cartão fixo provável');
ok(grupo('Mercado')?.tipo === 'recorrente' || x.recorrentes.gruposMes.some(g => g.category === 'Mercado' && g.tipo === 'recorrente'), 'mercado recorrente, não fixo');
ok(x.recorrentes.gruposMes.some(g => /parcelada/.test(g.badge) && g.tipo === 'recorrente'), 'parcela é recorrente parcelado, não fixo');
ok(x.recorrentes.gruposMes.filter(g => /parcelada/.test(g.badge)).every(g => !/180,10/.test(g.evidence)),
  'parcelas iguais de cartões diferentes não juntam na evidência');
ok(grupo('DISTRIBUIDORA')?.tipo === 'variavel' || x.recorrentes.gruposMes.some(g => g.totalMes === 2543.53 && g.tipo === 'variavel'), 'compra grande única é variável');

/* Contas agora */
eq(x.contas.vencidas.total, 4473.48, 'vencidas: fornecedor + fatura PicPay (provável não abate)');
ok(x.contas.vencidas.count === 2, 'vencidas contadas com fatura como uma conta');
eq(x.contas.hoje.total, 220, 'vence hoje');
eq(x.contas.proximos7.total, 0, 'próximos 7 dias: previsão de aluguel fora da falta');
eq(x.contas.proximos30.total, 1749.50, 'de 8 a 30 dias: faculdade + fatura Nubank, sem projeção e sem abater provável');

/* Faturas agrupadas e cruzamento com extrato */
const picpay = x.faturas.find(g => g.cardName === 'PicPay' && g.due === '2026-12-20');
eq(picpay.total, 3973.48, 'total oficial da fatura PicPay');
eq(picpay.statementPaid, 1000, 'parcial do extrato casado');
eq(picpay.missing, 3973.48, 'falta da fatura PicPay sem abater pagamento provável');
eq(picpay.probablePaid, 1000, 'pagamento provável separado');
eq(picpay.missingIfProbableConfirmed, 2973.48, 'falta se o provável confirmar');
ok(!picpay.partial && picpay.statementPayments.length === 1, 'provável listado, sem virar parcial confirmado');
ok(/cartão nomeado|ligado/.test(picpay.statementPayments[0].evidence), 'evidência do casamento');
ok(picpay.statementPayments[0].confidence.includes('a confirmar'), 'casamento provável marcado a confirmar');
eq(picpay.byCategory[0].total, 2543.53, 'maior categoria da fatura');
ok(picpay.largest[0].supplier.includes('DISTRIBUIDORA'), 'maior compra da fatura');
const nubank = x.faturas.find(g => g.cardName === 'Nubank');
eq(nubank.paidShown, 0, 'provável Nubank ainda não abatido');
eq(nubank.missing, 1250.50, 'falta Nubank sem abater provável');
ok(x.pagamentosFaturaSemCasamento.length === 1 && x.pagamentosFaturaSemCasamento[0].amount === 777,
  'pagamento sem casamento listado a confirmar, sem vínculo inventado');
ok(x.faturas.some(g => g.projected && g.due === '2027-01-20'), 'parcela projetada agrupada no vencimento dela');

/* Item de fatura antiga sem categoria guardada não herda "salão" */
const antigo = F.computeFinance({
  payments: [], financialTransactions: [], cardInvoices: [],
  payables: [{ id: uuid(901), description: 'MERCADO TESTE', supplier: 'MERCADO TESTE', amount: 100,
    paid_amount: 0, due_at: '2026-12-20', status: 'Aberta', category: 'Cartão',
    classification: 'Salão', card_invoice: true,
    metadata: { kind: 'invoice_purchase', invoice_key: 'inv-antiga', card_name: 'PicPay' } }]
}, '2026-12', NOW);
ok(antigo.gastos.porEscopo.some(e => e.scope === 'pessoal' && e.total === 100),
  'item antigo de mercado cai em pessoal pela regra do estabelecimento');

/* Topo das contas a pagar agrupado por vencimento */
const top = F.payablesTopGroups(data, []);
const topDez20 = top.find(g => g.due === '2026-12-20');
ok(topDez20.count === 1 && Math.abs(topDez20.total - 3973.48) < 0.005 && Math.abs(topDez20.missing - 3973.48) < 0.005,
  'topo: fatura como uma conta por vencimento');
const topDez28 = top.find(g => g.due === '2026-12-28');
ok(!topDez28, 'topo: previsão de aluguel fora da falta de verdade');

/* Tela: linguagem simples, sem jargão nem nome do banco de dados */
globalThis.window.data = data;
const html = globalThis.window.views.finance();
for (const trecho of ['Entrou bruto', 'Taxa que o banco ficou', 'Entrou líquido', 'Saiu da conta',
  'De onde veio o dinheiro', 'Gastos do mês por categoria', 'Salão × pessoal',
  'Fixo, recorrente ou variável?', 'Evidência:', 'Contas a pagar agora', 'Vencidas',
  'Fatura PicPay', 'Já pago', 'Falta pagar', 'Pagamentos que apareceram no extrato',
  'Pagamento de fatura a confirmar', 'a confirmar']) {
  ok(html.includes(trecho), 'tela mostra: ' + trecho);
}
ok(!/Neon|\bDRE\b|\bCPV\b|recebíveis|metadata/i.test(html.replace(/onclick="[^"]*"/g, '')), 'sem jargão no texto da tela simples');
const payablesHtml = globalThis.window.views.payables();
ok(payablesHtml.includes('Resumo por vencimento') && payablesHtml.includes('Gestão de Contas a Pagar'),
  'contas a pagar com topo agrupado e tela antiga preservada');
ok(!/Neon/.test(payablesHtml), 'topo das contas sem nome do banco de dados');

/* Servidor: categoria/lado por item da fatura */
const { invoice, purchases } = validateInvoiceImport({
  invoice: { card_name: 'PicPay', card_last4: '1234', due_at: '2027-01-20', total: 1339.90, classification: 'Salão', category: 'Cartão' },
  purchases: [
    { merchant: 'MERCADO TESTE', amount: 800, date: '2026-12-10' },
    { merchant: 'NETFLIX.COM', amount: 39.90, date: '2026-12-11' },
    { merchant: 'DISTRIBUIDORA BELEZA TESTE', amount: 400, date: '2026-12-12' },
    { merchant: 'LOJA DESCONHECIDA XYZ', amount: 100, date: '2026-12-13' }
  ]
});
const byMerchant = m => purchases.find(p => p.merchant === m);
ok(byMerchant('MERCADO TESTE').category === 'Mercado' && byMerchant('MERCADO TESTE').classification === 'Casa',
  'item mercado é pessoal, não salão');
ok(byMerchant('NETFLIX.COM').category === 'Assinaturas' && byMerchant('NETFLIX.COM').expense_scope === 'pessoal',
  'item streaming é assinatura pessoal');
ok(byMerchant('DISTRIBUIDORA BELEZA TESTE').classification === 'Salão', 'produto do salão continua salão');
ok(byMerchant('LOJA DESCONHECIDA XYZ').expense_scope === 'a_classificar' &&
  byMerchant('LOJA DESCONHECIDA XYZ').classification_source === 'a_confirmar',
  'item sem regra fica a classificar, sem chute');
const built = buildInvoiceItems(invoice, purchases, invoiceFingerprint(invoice));
ok(built.items.every(i => i.metadata.expense_scope && i.metadata.expense_category),
  'contas da fatura guardam categoria e lado por item');
ok(built.items.find(i => i.supplier === 'MERCADO TESTE').classification === 'Casa',
  'conta do item mercado nasce pessoal');

/* Servidor: leitura do extrato categorizada atravessa a validação */
const validated = validateStatementImport({
  account: 'Nubank', filename: 'extrato.pdf',
  entries: [
    { date: '2026-12-10', description: 'VIVO FIBRA', amount: -129.90, classification: 'despesa',
      expense_category: 'Internet Vivo (casa + salão)', expense_scope: 'compartilhada' },
    { date: '2026-12-19', description: 'Pagamento de fatura PicPay', amount: -1000, classification: 'despesa',
      invoice_payment: true, invoice_matched: 'PicPay · venc. 2026-12-20' }
  ]
});
ok(validated.entries[0].expense_scope === 'compartilhada', 'categoria/lado do extrato preservados');
ok(validated.entries[1].invoice_payment && validated.entries[1].invoice_matched.includes('PicPay'),
  'casamento de fatura preservado para guardar');
const historico = consolidateHistory([
  { account: 'Nubank', filename: 'nu.pdf', entries: [
    { date: '2026-12-10', description: 'Pagamento de fatura PicPay', amount: -1000 }
  ] }
], [{ card_name: 'PicPay', total: 1000, due_at: '2026-12-20' }]);
ok(historico.entries[0].expense_category === 'Fatura paga (liquidação)',
  'fatura casada guardada como liquidação, não despesa nova');
/* Espelho cliente × servidor não pode divergir nos casos-chave */
for (const desc of ['VIVO FIBRA', 'PETLOVE SEGURO SAUDE', 'SMART FIT ACADEMIA', 'MERCADO TESTE', 'NETFLIX.COM']) {
  const server = categorizeExpense(desc);
  const client = F.categorizeExpense(desc);
  ok(server.category === client.category && server.scope === client.scope, 'categoria igual cliente/servidor: ' + desc);
}

console.log('SMOKE FINANCEIRO SIMPLES: PASS (' + n + ')');
