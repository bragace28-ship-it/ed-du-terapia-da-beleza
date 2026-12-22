/* Smoke da frente conciliação bancária + histórico — fixtures
   SINTÉTICAS de teste, nunca dados de produção.
   Roda com: node scripts/smoke-conciliacao.mjs */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  parseOFX, parseCSV, parseStatementText, detectAndParseStatement, parseNubankStatementText, parsePagBankStatementText,
  dedupeKey, suggestClassification, validateStatementImport,
  matchEntries, entryState, computeHistoryAnalysis
} from '../functions/api/_lib/bank-reconciliation.js';

let passed = 0, failed = 0;
function check(label, condition, detail = '') {
  if (condition) { passed++; console.log('PASS', label); }
  else { failed++; console.log('FAIL', label, detail); }
}
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

/* Parser do front em paridade com o do servidor */
const runtimeSource = await readFile(resolve(process.cwd(), 'master/runtime-bank-reconciliation.js'), 'utf8');
const windowStub = { views: {} };
const documentStub = {
  getElementById: () => null,
  createElement: () => ({ style: {}, set textContent(v) {}, set id(v) {} }),
  head: { appendChild() {} }
};
new Function('window', 'document', runtimeSource)(windowStub, documentStub);
check('front: parser exposto', typeof windowStub.edduStatementParse === 'function');
check('front: view registrada', typeof windowStub.views.bankReconciliation === 'function');

/* OFX sintético estilo Nubank (TESTE) */
const ofx = [
  'OFXHEADER:100', 'DATA:OFXSGML', '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>',
  '<BANKTRANLIST>',
  '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261210120000[-3:BRT]<TRNAMT>385.00<FITID>teste-pix-1<MEMO>Pix recebido CLIENTE TESTE</STMTTRN>',
  '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261211<TRNAMT>-1200.00<FITID>teste-aluguel<MEMO>Pagamento aluguel TESTE</STMTTRN>',
  '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261212<TRNAMT>-500.00<FITID>teste-transf<MEMO>Transferência enviada PagBank</STMTTRN>',
  '</BANKTRANLIST>',
  '<LEDGERBAL><BALAMT>2685.00<DTASOF>20261212</LEDGERBAL>',
  '</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>'
].join('\n');
const parsedOfx = parseOFX(ofx);
check('ofx: 3 movimentações', parsedOfx.entries.length === 3, JSON.stringify(parsedOfx.entries));
check('ofx: entrada com sinal e id do banco', eq(parsedOfx.entries[0].amount, 385) && parsedOfx.entries[0].bank_id === 'teste-pix-1' && parsedOfx.entries[0].date === '2026-12-10');
check('ofx: saída negativa', eq(parsedOfx.entries[1].amount, -1200));
check('ofx: saldo final', eq(parsedOfx.final_balance, 2685));
check('ofx: front = servidor', JSON.stringify(windowStub.edduStatementParse(ofx, 'extrato.ofx')) === JSON.stringify(parsedOfx));

/* CSV sintético estilo Nubank (TESTE) */
const csvNubank = [
  'Data,Valor,Identificador,Descrição',
  '10/12/2026,385.00,teste-pix-1,Pix recebido CLIENTE TESTE',
  '11/12/2026,-1200.00,teste-aluguel,Pagamento aluguel TESTE',
  '12/12/2026,-500.00,teste-transf,Transferência enviada PagBank'
].join('\n');
const parsedCsv = parseCSV(csvNubank);
check('csv nubank: 3 movimentações', parsedCsv.entries.length === 3, JSON.stringify(parsedCsv.entries));
check('csv nubank: valor e data', eq(parsedCsv.entries[0].amount, 385) && parsedCsv.entries[0].date === '2026-12-10');

/* CSV sintético estilo PagBank com ; e pt-BR (TESTE) */
const csvPagbank = [
  'Data;Descrição;Valor;Saldo',
  '10/12/2026;Recebimento maquininha TESTE;1.234,56;3.000,00',
  '11/12/2026;Tarifa TESTE;-12,90;2.987,10',
  '12/12/2026;Transferência recebida Nubank;500,00;3.487,10'
].join('\n');
const parsedPagbank = parseCSV(csvPagbank);
check('csv pagbank: 3 movimentações', parsedPagbank.entries.length === 3, JSON.stringify(parsedPagbank.entries));
check('csv pagbank: pt-BR com milhar', eq(parsedPagbank.entries[0].amount, 1234.56));
check('csv pagbank: saldo final da última linha', eq(parsedPagbank.final_balance, 3487.10));
check('csv: front = servidor', JSON.stringify(windowStub.edduStatementParse(csvPagbank, 'extrato.csv')) === JSON.stringify(parsedPagbank));

/* Texto de PDF/foto sintético (TESTE): saldo na linha, aviso fora */
const texto = parseStatementText([
  'Extrato de teste — período 01/12/2026 a 12/12/2026',
  'Saldo anterior 2.000,00',
  '10/12/2026 Pix recebido CLIENTE TESTE 385,00 2.385,00',
  '11/12/2026 Pagamento aluguel TESTE 1.200,00 D 1.185,00',
  'Saldo final 1.185,00'
].join('\n'), 2026);
check('texto: 2 movimentações (saldo anterior fora)', texto.entries.length === 2, JSON.stringify(texto.entries));
check('texto: valor é o penúltimo, saldo é o último', eq(texto.entries[0].amount, 385) && eq(texto.entries[0].balance, 2385));
check('texto: sufixo D vira saída', eq(texto.entries[1].amount, -1200));
check('texto: saldo final capturado', eq(texto.final_balance, 1185));
check('detect: ofx pelo conteúdo', detectAndParseStatement(ofx, 'sem-extensao').format === 'ofx');
check('detect: csv pelo cabeçalho', detectAndParseStatement(csvNubank, 'sem-extensao').format === 'csv');

/* Classificação sugerida */
check('classifica: pix de cliente = venda', suggestClassification('Nubank', parsedOfx.entries[0]) === 'venda');
check('classifica: saída = despesa', suggestClassification('Nubank', parsedOfx.entries[1]) === 'despesa');
check('classifica: Nubank→PagBank = transferência', suggestClassification('Nubank', parsedOfx.entries[2]) === 'transferencia');
check('classifica: PagBank←Nubank = transferência', suggestClassification('PagBank', parsedPagbank.entries[2]) === 'transferencia');
check('classifica: tarifa = taxa', suggestClassification('PagBank', parsedPagbank.entries[1]) === 'taxa');

/* Dedupe: mesmo período subido de novo não duplica */
const importBody = {
  account: 'Nubank', filename: 'extrato-teste.ofx',
  entries: parsedOfx.entries.map(e => ({ ...e, classification: suggestClassification('Nubank', e) }))
};
const first = validateStatementImport(importBody);
const second = validateStatementImport(importBody);
check('dedupe: chaves estáveis entre uploads', JSON.stringify(first.entries.map(e => e.dedupe_key)) === JSON.stringify(second.entries.map(e => e.dedupe_key)));
check('dedupe: chave usa id do banco', first.entries[0].dedupe_key.includes('teste-pix-1'));
const semId = { date: '2026-12-10', description: 'Pix recebido CLIENTE TESTE', amount: 385, bank_id: null };
check('dedupe: sem id usa data+valor+descrição', dedupeKey('Nubank', semId) === dedupeKey('Nubank', { ...semId, description: 'pix recebido cliente teste' }));
check('dedupe: contas diferentes não colidem', dedupeKey('Nubank', semId) !== dedupeKey('PagBank', semId));
const duplicadoNoArquivo = validateStatementImport({
  account: 'Nubank', filename: 'x.csv',
  entries: [parsedCsv.entries[0], parsedCsv.entries[0]]
});
check('dedupe: duplicada dentro do arquivo entra uma vez', duplicadoNoArquivo.entries.length === 1);

/* Validação rejeita o que não pode entrar */
for (const [label, body] of [
  ['conta inválida', { account: 'Banco X', entries: [{ date: '2026-12-10', description: 'X', amount: 10 }] }],
  ['sem movimentações', { account: 'Nubank', entries: [] }],
  ['sem data', { account: 'Nubank', entries: [{ description: 'X', amount: 10 }] }],
  ['valor zero', { account: 'Nubank', entries: [{ date: '2026-12-10', description: 'X', amount: 0 }] }],
  ['sem descrição', { account: 'Nubank', entries: [{ date: '2026-12-10', description: '', amount: 10 }] }]
]) {
  let threw = false;
  try { validateStatementImport(body); } catch { threw = true; }
  check('validação rejeita: ' + label, threw);
}

/* Conciliação: casa pagamento e conta paga; transferência fora;
   divergência dos dois lados visível */
const entries = [
  ...first.entries.map(e => ({ ...e, account: 'Nubank' })),
  { date: '2026-12-13', description: 'Pix recebido SEM COMANDA TESTE', amount: 200, account: 'Nubank', classification: 'venda', dedupe_key: 'k-sem-comanda' }
];
const appRecords = [
  { kind: 'payment', id: 'pay-1', date: '2026-12-09', amount: 385, description: 'Pagamento · Pix · CLIENTE TESTE' },
  { kind: 'payable_payment', id: 'pp-1', date: '2026-12-11', amount: 1200, description: 'Conta paga · Aluguel TESTE' },
  { kind: 'payment', id: 'pay-2', date: '2026-12-10', amount: 999, description: 'Pagamento · Cartão · SEM EXTRATO TESTE' }
];
const { matchedByKey, unmatchedApp } = matchEntries(entries, appRecords);
check('concilia: entrada casa com pagamento (liquidação +1 dia)', matchedByKey.get(first.entries[0].dedupe_key)?.id === 'pay-1');
check('concilia: saída casa com conta paga', matchedByKey.get(first.entries[1].dedupe_key)?.id === 'pp-1');
check('concilia: transferência não casa', !matchedByKey.has(first.entries[2].dedupe_key)
  && entryState(entries[2], null) === 'transferencia');
check('concilia: extrato sem comanda fica sem correspondente',
  entryState(entries[3], matchedByKey.get('k-sem-comanda') || null) === 'sem_correspondente');
check('concilia: app sem extrato é divergência registrada',
  unmatchedApp.length === 1 && unmatchedApp[0].id === 'pay-2');
const foraDaJanela = matchEntries(
  [{ date: '2026-12-20', description: 'Pix TESTE', amount: 385, classification: 'venda', dedupe_key: 'k-longe' }],
  [appRecords[0]]
);
check('concilia: fora da janela de 5 dias não casa', foraDaJanela.matchedByKey.size === 0);

/* Análise do histórico: transferência fora de venda/despesa */
const history = [
  ...entries,
  { date: '2026-11-10', description: 'Pix recebido NOVEMBRO TESTE', amount: 1000, account: 'Nubank', classification: 'venda', balance: 2000, dedupe_key: 'k-nov' },
  { date: '2026-12-12', description: 'Transferência recebida Nubank', amount: 500, account: 'PagBank', classification: 'transferencia', balance: 3487.10, dedupe_key: 'k-pb-transf' },
  { date: '2026-12-10', description: 'Recebimento maquininha TESTE', amount: 1234.56, account: 'PagBank', classification: 'venda', balance: 3000, dedupe_key: 'k-pb-venda' }
];
const a = computeHistoryAnalysis(history, '2026-12-14');
check('análise: entradas dez sem transferência', eq(a.current.in, 385 + 200 + 1234.56), String(a.current.in));
check('análise: saídas dez sem transferência', eq(a.current.out, 1200), String(a.current.out));
check('análise: resultado dez', eq(a.current.net, 385 + 200 + 1234.56 - 1200), String(a.current.net));
check('análise: mês anterior nov', eq(a.previous.in, 1000) && eq(a.previous.net, 1000));
check('análise: por conta com saldo', a.by_account.find(x => x.account === 'PagBank').last_balance === 3487.10
  && a.by_account.find(x => x.account === 'PicPay').total_count === 0);
check('análise: maior saída é o aluguel', a.top_expenses[0].description.includes('aluguel') && eq(a.top_expenses[0].amount, 1200));
check('análise: por dia presente', a.by_day.length >= 3 && a.by_day[0].date >= a.by_day[1].date);
const empty = computeHistoryAnalysis([], '2026-12-14');
check('análise vazia honesta', empty.current.in === 0 && empty.total_entries === 0 && empty.by_account.every(x => x.last_balance === null));

/* Extrato PDF Nubank SINTÉTICO (layout dia + entradas/saídas, sem sinal) */
const nubankPdf = [
  'Movimentações',
  '23 OUT 2026 Total de entradas + 190,00',
  'Transferência recebida pelo Pix CLIENTE TESTE 190,00',
  'Total de saídas - 482,83',
  'Transferência enviada pelo Pix PICPAY INSTITUICAO DE PAGAMENTO S A 482,83',
  'Saldo do dia 0,00',
  '24 OUT 2026 Total de entradas + 291,83',
  'Crédito em conta 291,83',
  'Saldo final do período 0,00'
].join('\n');
const parsedNu = parseNubankStatementText(nubankPdf);
check('nubank-pdf: 3 movimentações', parsedNu.entries.length === 3, JSON.stringify(parsedNu.entries));
check('nubank-pdf: sinais entrada/saída/crédito', eq(parsedNu.entries[0].amount, 190) && eq(parsedNu.entries[1].amount, -482.83) && eq(parsedNu.entries[2].amount, 291.83));
check('nubank-pdf: datas do cabeçalho do dia', parsedNu.entries[0].date === '2026-10-23' && parsedNu.entries[2].date === '2026-10-24');
check('nubank-pdf: detectado pelo detectAndParse', detectAndParseStatement(nubankPdf, 'extrato.pdf').format === 'nubank-pdf');
check('nubank-pdf: front em paridade', windowStub.edduStatementParse(nubankPdf, 'extrato.pdf').entries.length === 3);
check('nubank-pdf: pagamento à instituição PicPay é despesa de fatura', suggestClassification('Nubank', parsedNu.entries[1]) === 'despesa');

/* Extrato PDF PagBank SINTÉTICO */
const pagbankPdf = [
  'Extrato da conta',
  '31/08/2026 Pix enviado - TITULAR TESTE -R$ 192,73',
  '31/08/2026 Vendas - Disponivel CREDITO VISA R$ 192,73',
  '31/08/2026 Saldo do dia R$ 0,00'
].join('\n');
const parsedPb = parsePagBankStatementText(pagbankPdf);
check('pagbank-pdf: 2 movimentações sem saldo', parsedPb.entries.length === 2);
check('pagbank-pdf: sinais -/+', eq(parsedPb.entries[0].amount, -192.73) && eq(parsedPb.entries[1].amount, 192.73));
check('pagbank-pdf: detectado', detectAndParseStatement(pagbankPdf, 'extrato.pdf').format === 'pagbank-pdf');
check('pagbank-pdf: front paridade', windowStub.edduStatementParse(pagbankPdf, 'extrato.pdf').entries.length === 2);
check('pagbank: pix enviado é transferência, vendas é venda',
  suggestClassification('PagBank', parsedPb.entries[0]) === 'transferencia'
  && suggestClassification('PagBank', parsedPb.entries[1]) === 'venda');

console.log('\nsmoke-conciliacao: ' + passed + ' PASS, ' + failed + ' FAIL');
process.exit(failed ? 1 : 0);
