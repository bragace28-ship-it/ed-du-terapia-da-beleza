/* Smoke — varredura financeiro/comandas/catálogo (15/12/2026).
   Fixtures SINTÉTICAS de teste, nunca dados de produção.
   Roda com: node scripts/smoke-varredura-financeiro.mjs */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { computeCommissionRows, commissionDiscountFactor } from '../functions/api/_lib/commission.js';
import { validateInvoiceImport, buildInvoiceItems, invoicePurchaseKey } from '../functions/api/_lib/invoice-import.js';
import { dedupeKey, validateStatementImport, matchEntries, recordBankAffinity } from '../functions/api/_lib/bank-reconciliation.js';

let passed = 0, failed = 0;
function check(label, condition, detail = '') {
  if (condition) { passed++; console.log('PASS', label); }
  else { failed++; console.log('FAIL', label, detail); }
}
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
const read = f => readFile(resolve(process.cwd(), f), 'utf8');
const UUID1 = '11111111-1111-4111-8111-111111111111';
const UUID2 = '22222222-2222-4222-8222-222222222222';

/* ---------- D3: comissão por item com rateio de desconto ---------- */
const commRows = computeCommissionRows([
  { professional_id: UUID1, total: 200, commission_percent: 30 },
  { professional_id: UUID1, total: 100, commission_percent: 10 },
  { professional_id: UUID2, total: 100, commission_percent: 0, professional_rate: 20 }
], 360); /* bruto 400, desconto 40 → fator 0,9 */
check('comissão: fator de desconto 0,9', eq(commissionDiscountFactor(400, 360), 0.9));
const pro1 = commRows.find(r => r.professional_id === UUID1);
const pro2 = commRows.find(r => r.professional_id === UUID2);
check('comissão: Σ item×% com rateio (não max% sobre soma)',
  eq(pro1.commission_amount, (200 * 0.3 + 100 * 0.1) * 0.9) && eq(pro1.base_amount, 270),
  JSON.stringify(pro1));
check('comissão: percentual do profissional como fallback',
  eq(pro2.commission_amount, 100 * 0.9 * 0.2), JSON.stringify(pro2));
check('comissão: sem desconto fator 1', eq(commissionDiscountFactor(400, 400), 1));
check('comissão: total maior que bruto não vira acréscimo', eq(commissionDiscountFactor(400, 500), 1));

/* ---------- D5: fatura — dedupe, estorno, divergência ---------- */
const invoiceJan = { card_name: 'Nubank', card_last4: '4321', due_at: '2027-01-10', total: 100, classification: 'Salão', category: 'Cartão' };
const purchase = { merchant: 'LOJA TESTE', amount: 90, date: '2026-11-08', installments: 3, installment_no: 2, category: 'Cartão' };
const jan = buildInvoiceItems(invoiceJan, [purchase,
  { merchant: 'LOJA TESTE', amount: -30, date: null, installments: null, installment_no: null, category: 'Cartão' },
  { merchant: 'MERCADO TESTE', amount: 40, date: null, installments: null, installment_no: null, category: 'Cartão' }], 'inv-jan');
check('fatura: estorno abate conta do mês (soma = total)',
  eq(jan.summary.current_total, 100) && eq(jan.summary.credits_applied, 30) && eq(jan.summary.divergence, 0),
  JSON.stringify(jan.summary));
check('fatura: abatimento visível na descrição e metadata',
  jan.items[0].description.includes('estorno abatido') && eq(jan.items[0].metadata.credit_applied, 30) &&
  eq(jan.items[0].metadata.gross_amount, 90) && eq(jan.items[0].amount, 60));
const invoiceFeb = { ...invoiceJan, due_at: '2027-02-10', total: 90 };
const febPurchase = { ...purchase, installment_no: 3 };
check('fatura: mesma compra tem mesma purchase_key entre meses',
  invoicePurchaseKey(invoiceJan, purchase) === invoicePurchaseKey(invoiceFeb, febPurchase));
const feb = buildInvoiceItems(invoiceFeb, [febPurchase], 'inv-fev');
check('fatura: parcela real de fev casa com a projeção de jan (mesma chave+parcela)',
  feb.items[0].metadata.purchase_key === jan.items[1].metadata.purchase_key &&
  feb.items[0].metadata.installment_no === jan.items[1].metadata.installment_no &&
  jan.items[1].metadata.projected === true && feb.items[0].metadata.projected === false);
const dupInFile = buildInvoiceItems(invoiceJan, [purchase, purchase], 'inv-dup');
check('fatura: mesma compra/parcela repetida na leitura entra uma vez',
  dupInFile.items.filter(i => !i.metadata.projected).length === 1);
const validated = validateInvoiceImport({
  invoice: invoiceJan, purchases: [{ merchant: 'LOJA TESTE', amount: 90 }],
  force: true, forceDivergence: true
});
check('fatura: divergência nunca é forçada (trava honesta 21/12)', validated.forceDivergence === false && validated.force === true);
const payablesApi = await read('functions/api/payables.js');
check('fatura: servidor exige forceDivergence',
  payablesApi.includes('DIVERGENCIA_FATURA') && payablesApi.includes('!forceDivergence'));
check('fatura: servidor substitui projeção e ignora duplicada',
  payablesApi.includes('superseded') && payablesApi.includes('skipped_duplicate_count') &&
  payablesApi.includes("cancelled_reason='Projeção substituída"));
const ocrRuntime = await read('master/runtime-invoice-ocr.js');
check('fatura UI: duplicada força só a duplicidade, divergência trava',
  ocrRuntime.includes('edduInvoiceOcrConfirm(true,true)') &&
  ocrRuntime.includes('forceDivergence:false') &&
  !ocrRuntime.includes('Lançar mesmo assim com divergência'));

/* ---------- D7: conciliação — afinidade, dinheiro, dedupe ---------- */
check('conciliação: afinidade Nubank identificada',
  recordBankAffinity({ gateway: 'Nubank (manual)', method: 'MANUAL_LINK' }) === 'Nubank');
check('conciliação: dinheiro identificado', recordBankAffinity({ gateway: 'Dinheiro (manual)', method: 'CASH' }) === 'cash');
const affinityMatch = matchEntries(
  [{ account: 'PagBank', date: '2026-12-10', description: 'Pix recebido', amount: 100, classification: 'venda', dedupe_key: 'k-pb' }],
  [
    { kind: 'payment', id: 'pay-nubank', date: '2026-12-10', amount: 100, gateway: 'Nubank (manual)', description: 'Pagamento Nubank' },
    { kind: 'payment', id: 'pay-cash', date: '2026-12-10', amount: 100, gateway: 'Dinheiro (manual)', method: 'CASH', description: 'Pagamento dinheiro' }
  ]);
check('conciliação: Pix Nubank/dinheiro não casam no extrato PagBank',
  affinityMatch.matchedByKey.size === 0 && affinityMatch.unmatchedApp.length === 2);
const sameBankMatch = matchEntries(
  [{ account: 'Nubank', date: '2026-12-10', description: 'Pix recebido', amount: 100, classification: 'venda', dedupe_key: 'k-nu' }],
  [{ kind: 'payment', id: 'pay-nubank', date: '2026-12-10', amount: 100, gateway: 'Nubank (manual)', description: 'Pagamento Nubank' }]);
check('conciliação: mesmo banco casa', sameBankMatch.matchedByKey.get('k-nu')?.id === 'pay-nubank');
const twoPix = validateStatementImport({
  account: 'Nubank', filename: 'x.csv',
  entries: [
    { date: '2026-12-10', description: 'Pix recebido CLIENTE', amount: 50 },
    { date: '2026-12-10', description: 'Pix recebido CLIENTE', amount: 50 }
  ]
});
check('dedupe: dois Pix iguais sem id entram os dois, chaves distintas',
  twoPix.entries.length === 2 && twoPix.entries[0].dedupe_key !== twoPix.entries[1].dedupe_key,
  JSON.stringify(twoPix.entries.map(e => e.dedupe_key)));
const twoPixAgain = validateStatementImport({
  account: 'Nubank', filename: 'x.csv',
  entries: [
    { date: '2026-12-10', description: 'Pix recebido CLIENTE', amount: 50 },
    { date: '2026-12-10', description: 'Pix recebido CLIENTE', amount: 50 }
  ]
});
check('dedupe: re-upload gera as mesmas chaves (não duplica)',
  JSON.stringify(twoPixAgain.entries.map(e => e.dedupe_key)) ===
  JSON.stringify(twoPix.entries.map(e => e.dedupe_key)));
check('dedupe: saldo diferente separa Pix iguais',
  dedupeKey('Nubank', { date: '2026-12-10', description: 'Pix', amount: 50, balance: 1000 }) !==
  dedupeKey('Nubank', { date: '2026-12-10', description: 'Pix', amount: 50, balance: 1050 }));
const bankRuntime = await read('master/runtime-bank-reconciliation.js');
check('conciliação UI: contadores do mês, não globais',
  bankRuntime.includes('counts_month') && bankRuntime.includes('monthEntries.reduce'));
const bankApi = await read('functions/api/bank-reconciliation.js');
check('conciliação API: gateway/método p/ afinidade + counts_month + truncated',
  bankApi.includes('gateway: p.gateway') && bankApi.includes('counts_month') && bankApi.includes('truncated'));

/* ---------- D6: bancos manuais ---------- */
const paymentsApi = await read('functions/api/payments.js');
check('bancos: PagBank automático bloqueado como Asaas/Stripe/PicPay',
  paymentsApi.includes("provider==='PagBank'") && paymentsApi.includes('PagBank automático está fora da cobrança'));
const manualApi = await read('functions/api/manual-payments.js');
check('bancos: replay renotifica e informa entrega no app',
  manualApi.includes('RENOTIFICA') &&
  manualApi.includes('notifiedApp') && manualApi.includes('clientHasAppAccount'));
check('bancos: baixa divergente lança recebido (settledAmount)',
  manualApi.includes('settledAmount') && manualApi.includes("amount=$4"));
check('bancos: comissão por item no SQL da baixa manual',
  manualApi.includes('Comissão por item') && !manualApi.includes('max(ci.commission_percent)'));
const pdvRuntime = await read('master/runtime-pdv-manual.js');
check('bancos UI: área pendente guarda link, sem erro de não entregue',
  pdvRuntime.includes('delivery.notifiedApp') && pdvRuntime.includes('pendente de ativação') &&
  !pdvRuntime.includes('não foi entregue no app'));

/* ---------- Runtime financeiro real (D2/D10/D3/D4/catálogo/PIN) ---------- */
const finSource = await read('master/runtime-varredura-financeiro.js');
const windowStub = {
  views: {}, data: {
    commands: [{ id: UUID1, status: 'paid', subtotal: 200, discount: 20, total: 180, closed_at: new Date().toISOString() }],
    commandItems: [{ command_id: UUID1, unit_cost: 10, quantity: 2 }],
    payments: [{ status: 'PAID', amount: 180, paid_at: new Date().toISOString() }],
    payables: [], financialTransactions: [], professionals: [], clients: [],
    receivables: [{ id: 'r2', client: 'Juliana', total_amount: 280, paid_amount: 0, due_at: new Date().toISOString().slice(0, 10) }],
    commissions: [{ id: 'local-seed', commission_amount: 180, paid_amount: 0, created_at: new Date().toISOString() }],
    services: [{ id: 'SRV-001', name: 'Corte Fem', price_base: 110 }]
  },
  addEventListener() {}, openSheet() {}, render() {}
};
const documentStub = {
  head: { appendChild() {} }, createElement: () => ({ style: {} }),
  getElementById: () => null, body: { classList: { add() {} } }
};
new Function('window', 'document', 'localStorage', finSource)(
  windowStub, documentStub, { getItem: () => null, setItem() {} });
const month = new Date().toISOString().slice(0, 7);
const x = windowStub.__EDDU_VARREDURA_FIN.computeMonth(windowStub.data, month);
check('financeiro: vendas reais do mês (sem 1280/8 fixos)',
  eq(x.grossSales, 200) && eq(x.netSales, 180) && x.attendances === 1 && eq(x.received, 180));
check('financeiro: CPV real (custo itens), sem 18%',
  eq(x.cpv, 20) && eq(x.grossResult, 160));
check('fiado: seed r2 fora do cálculo', eq(x.receivablesOpen, 0) && x.receivablesMonth.length === 0);
check('comissões: seed local fora do cálculo', eq(x.commissionsGenerated, 0));
const financeHtml = windowStub.views.finance();
check('financeiro: mês atual, sem setembro/2026 nem meta inventada',
  !financeHtml.includes('Setembro') && financeHtml.includes('Sem meta definida') &&
  !financeHtml.includes('7.000'));
const reportsHtml = windowStub.views.reports();
check('relatórios: sem fictício da pílula',
  !reportsHtml.includes('1.280') && !reportsHtml.includes('Receita líquida teste') &&
  reportsHtml.includes('Atendimentos pagos'));
const openFinanceHtml = windowStub.views.openFinance();
check('open finance: honesto, sem saldo seed',
  openFinanceHtml.includes('não está conectado') && !openFinanceHtml.includes('18.420') &&
  openFinanceHtml.includes('bankReconciliation'));
check('catálogo: SRV-001 fora da fonte legada',
  windowStub.__EDDU_VARREDURA_FIN.syncLegacyCatalog().length === 0);
const catalogHtml = windowStub.views.serviceCatalog();
check('catálogo: vazio honesto sem tabela fixa',
  catalogHtml.includes('Nenhum serviço cadastrado no Neon') && !catalogHtml.includes('Corte Fem'));
const routes = windowStub.__EDDU_VARREDURA_FIN.FINANCE_ROUTES;
check('PIN: rotas que escapavam agora dentro',
  ['bankReconciliation', 'payableNew', 'payablePayment', 'payableDetails',
   'commissionsFinance', 'commissionPaymentV14', 'performance', 'reports']
    .every(r => routes.includes(r)));
check('PIN: comanda/cobrança fora do PIN',
  !routes.includes('command') && !routes.includes('gatewayRanking') && !routes.includes('pdvManual'));
const gateHtml = windowStub.views.financePinGate();
check('PIN: padrão nunca exibido na tela', !gateHtml.includes('1234'));

/* ---------- Write-through / servidor: seed barrado ---------- */
const persistence = await read('master/runtime-neon-persistence.js');
check('write-through: seed fiado/catálogo barrado no snapshot e no setItem',
  persistence.includes('isSeedRow') && persistence.includes('seed-skipped') &&
  persistence.includes("withoutSeed('receivables'") &&
  persistence.includes("withoutSeed('services'"));
check('write-through: catálogo legado não substitui services do Neon',
  persistence.includes('não substitui nem duplica'));
const dataApi = await read('functions/api/data/[entity].js');
check('servidor: id não-UUID recusado + serviço duplicado recusado + truncated',
  dataApi.includes('NON_UUID_ID_REJECTED') && dataApi.includes('SERVICE_ALREADY_EXISTS') &&
  dataApi.includes('truncated'));
const bridge = await read('master/neon-live-bridge.js');
check('recorte 500: bridge expõe entidades truncadas',
  bridge.includes('__EDDU_NEON_TRUNCATED') && bridge.includes('truncated'));
check('recorte 500: telas financeiras avisam',
  finSource.includes('Recorte de sincronização'));
const payablesDashboard = await read('master/runtime-payables-dashboard.js');
check('recorte 500: Contas a Pagar avisa', payablesDashboard.includes('Lista recortada'));
const navHardening = await read('master/runtime-navigation-hardening.js');
check('PIN: fonte única no navigation-hardening',
  navHardening.includes('__EDDU_FINANCE_ROUTES') && navHardening.includes("'payableDetails'"));

console.log('\nsmoke-varredura-financeiro: ' + passed + ' PASS, ' + failed + ' FAIL');
process.exit(failed ? 1 : 0);
