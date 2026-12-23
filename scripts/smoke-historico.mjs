/* Smoke importação histórica — fixtures SINTÉTICAS.
   node scripts/smoke-historico.mjs */
import { consolidateHistory, validateHistoricalCommand, isInvoicePaymentDescription } from '../functions/api/_lib/historical-import.js';
import { readFile } from 'node:fs/promises';
import { payableClassification, validateFixedBillConfirm } from '../functions/api/_lib/fixed-bills.js';
import { computeHistoryAnalysis } from '../functions/api/_lib/bank-reconciliation.js';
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


/* Contas fixas: aluguel Suely com desconto, Vivo/luz/água conta única,
   condomínio e faculdade detectados; confirmação exige sim e rateio. */
const { detectFixedBills } = await import('../functions/api/_lib/fixed-bills.js');
const fixas = detectFixedBills([
  {date:'2026-01-28',description:'Pix enviado Suely Aparecida Lugli',amount:-1850},
  {date:'2026-07-01',description:'Pix enviado Suely Aparecida Lugli',amount:-1440},
  {date:'2026-09-04',description:'Pix enviado Suely Aparecida Lugli',amount:-1200},
  {date:'2026-09-10',description:'VIVO FIBRA',amount:-129.9},
  {date:'2026-10-10',description:'VIVO FIBRA',amount:-129.9},
  {date:'2026-09-05',description:'ENEL DISTRIBUICAO',amount:-213.58},
  {date:'2026-10-05',description:'ENEL DISTRIBUICAO',amount:-220},
  {date:'2026-09-15',description:'SABESP SAO PAULO',amount:-168.17},
  {date:'2026-10-15',description:'SABESP SAO PAULO',amount:-170},
  {date:'2026-02-09',description:'CONDOMINIO EDIFICIO ADA',amount:-314.16},
  {date:'2026-06-10',description:'CONDOMINIO EDIFICIO ADA',amount:-314.16},
  {date:'2026-09-08',description:'FACULDADE ANHANGUERA',amount:-499},
  {date:'2026-10-08',description:'FACULDADE ANHANGUERA',amount:-499},
]);
const aluguel = fixas.find(b=>b.key==='aluguel-suely');
check('fixas: aluguel esperado cheio 1850', !!aluguel && eq(aluguel.expected_amount,1850));
check('fixas: desconto/benfeitoria sinalizado', aluguel.history.some(h=>h.total===1440&&/benfeitoria/.test(h.note)));
check('fixas: vivo/luz/agua conta unica pede rateio', ['internet-vivo','luz-enel','agua-sabesp'].every(k=>fixas.find(b=>b.key===k)?.needs_split_confirmation));
check('fixas: condominio e faculdade', !!fixas.find(b=>b.key==='condominio') && !!fixas.find(b=>b.key==='faculdade'));
let threwFix=false; try{ validateFixedBillConfirm({bills:[{key:'x',expected_amount:10}]}); }catch{ threwFix=true; }
check('fixas: sem confirmacao nao cadastra', threwFix);
let threwEvidence=false; try{ validateFixedBillConfirm({confirm:true,bills:[{key:'internet-vivo',expected_amount:129.9,history:[{month:'2026-09',total:129.9}]}]}); }catch{ threwEvidence=true; }
check('fixas: conhecida com 1 mes so nao cadastra (lote falso 22/12)', threwEvidence);
check('fixas: rateio configuravel validado', validateFixedBillConfirm({confirm:true,bills:[{key:'internet-vivo',expected_amount:129.9,due_day:10,salon_share_pct:60,history:[{month:'2026-09',total:129.9},{month:'2026-10',total:129.9}]}]})[0].salon_share_pct===60);

/* Regressão 21/12/2026 noite: transferência própria não é venda/despesa.
   Tela deu vendas R$125.466,15; conferência provada R$93.756,02. */
const proprio = consolidateHistory([
  { account:'Nubank', filename:'nu.pdf', entries:[
    {date:'2026-12-10',description:'Transferência recebida pelo Pix Cliente Maria',amount:1000,classification:'venda'},
    {date:'2026-12-10',description:'Transferência recebida pelo Pix 58.902.726 CARLOS EDUARDO BRAGA',amount:500,classification:'venda'},
    {date:'2026-12-11',description:'Transferência Recebida Carlos Eduardo Braga',amount:300,classification:'venda'},
    {date:'2026-12-11',description:'Transferência enviada pelo Pix Carlos Eduardo Braga - PICPAY',amount:-700,classification:'despesa'},
    {date:'2026-12-12',description:'Transferência enviada pelo Pix PICPAY INSTITUICAO DE PAGAMENTO S A',amount:-400,classification:'transferencia'},
    {date:'2026-12-12',description:'Transferência enviada pelo Pix William Panfilli',amount:-360},
    {date:'2026-12-13',description:'PETLOVE SEGURO SAUDE PET',amount:-120},
    {date:'2026-12-13',description:'PETZ COMERCIO DE ARTIGOS PET',amount:-200},
    {date:'2026-12-14',description:'SMART FIT ACADEMIA',amount:-100}
  ]},
  { account:'PagBank', filename:'pag.pdf', entries:[
    {date:'2026-12-09',description:'Vendas - Disponivel CREDITO VISA',amount:500},
    {date:'2026-12-10',description:'Pix enviado - Carlos Eduardo Braga',amount:-500}
  ]}
],[{card_name:'PicPay',total:1000,due_at:'2026-12-20'}]);
check('próprio: venda só cliente/maquininha', eq(proprio.totals.sales,1500)&&proprio.totals.sales_count===2,JSON.stringify(proprio.totals));
check('próprio: saída própria fora da despesa, fatura PicPay uma vez', eq(proprio.totals.out,1180),JSON.stringify(proprio.totals));
check('próprio: parcial PicPay exceção real', proprio.exceptions.some(e=>e.kind==='fatura_parcial'));
check('taxonomia pessoal: terapia/academia/pet', eq(proprio.by_scope.pessoal,780)&&eq(proprio.by_expense_category['Terapia — William Panfigli'],360)
  &&eq(proprio.by_expense_category['Seguro saúde pet — Petlove'],120)
  &&eq(proprio.by_expense_category['Ração e medicamentos pet'],200)
  &&eq(proprio.by_expense_category['Academia'],100),JSON.stringify(proprio.by_expense_category));

/* Regressão 21/12/2026 22:33: três botões sem persistir.
   Causas reais no Neon: type_check sem bank_statement, payables
   classification 'despesa' fora do check, command_items service
   sem service_id. */
check('fixa compartilhada = Híbrida (check do Neon)', payableClassification({shared:true,category:'Luz'})==='Híbrida');
check('fixa pessoal = Casa', payableClassification({category:'Terapia (pessoal)'})==='Casa');
check('fixa salão = Salão', payableClassification({category:'Aluguel'})==='Salão');
check('validate preserva shared', validateFixedBillConfirm({confirm:true,bills:[{key:'luz-enel',name:'Luz',category:'Luz',shared:true,expected_amount:200,due_day:10,history:[{month:'2026-09',total:213.58},{month:'2026-10',total:220}]}]})[0].shared===true);
const apiSrc=await readFile(new URL('../functions/api/bank-reconciliation.js',import.meta.url),'utf8');
check('API corrige type_check p/ bank_statement', apiSrc.includes('ensureBankStatementType')&&apiSrc.includes("'bank_statement']"));
check('API não insere classification despesa em payables', !apiSrc.includes("::jsonb,'despesa',0"));
check('comanda histórica sem item service sem service_id', !apiSrc.includes('INSERT INTO public.command_items'));
check('comanda importa histórico antes (idempotente)', apiSrc.includes('historicalImport(sql,auth,{...body,confirm:true})'));
const frontSrc=await readFile(new URL('../master/runtime-bank-reconciliation.js',import.meta.url),'utf8');
check('erro real na tela (não só toast)', frontSrc.includes('state.histError')&&frontSrc.includes('Não guardou:')&&frontSrc.includes('Não cadastrou:'));
check('confirmação de gravação na tela', frontSrc.includes('Histórico guardado no banco')&&frontSrc.includes('Comanda histórica única gerada e guardada'));

/* Regressão 22/12/2026: comanda histórica "could not determine data
   type of parameter $9" (jsonb_build_object sem cast) e Consultar
   histórico R$ 0 com 890 guardadas (paid_at Date -> String quebra mês). */
check('comanda: params jsonb com cast', apiSrc.includes("${marker}::text,'from',${v.from}::text,'to',${v.to}::text,'sales_count',${v.count}::int"));
check('API normaliza data do Neon', apiSrc.includes('function isoDate(value)')&&apiSrc.includes('date: isoDate(row.paid_at'));
const analiseDate=computeHistoryAnalysis([
 {date:new Date('2026-12-10T12:00:00Z'),amount:1000,classification:'venda',account:'Nubank',description:'Cliente',balance:1000},
 {date:new Date('2026-11-10T12:00:00Z'),amount:500,classification:'venda',account:'Nubank',description:'Cliente',balance:500},
 {date:'2026-12-11',amount:-200,classification:'mercado',account:'Nubank',description:'Mercado',balance:800}
],'2026-12-22');
check('histórico exibe mês com Date do Neon', eq(analiseDate.current.in,1000)&&eq(analiseDate.current.out,200)&&eq(analiseDate.previous.in,500),JSON.stringify(analiseDate.current));
console.log(`\nsmoke-historico: ${passed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);

