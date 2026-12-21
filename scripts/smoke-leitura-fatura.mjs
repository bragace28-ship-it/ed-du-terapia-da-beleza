/* Smoke da correção da leitura da fatura + botão da IA (14/12/2026).
   Fixture SINTÉTICA estilo Inter reproduzindo os padrões do defeito real:
   textos legais com valores, resumo, oferta de parcelamento, fragmento
   sem estabelecimento e linhas duplicadas — nenhum pode virar lançamento.
   Nunca usa a fatura real do Carlos. Roda com:
   node scripts/smoke-leitura-fatura.mjs */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

let passed = 0, failed = 0;
function check(label, condition, detail = '') {
  if (condition) { passed++; console.log('PASS', label); }
  else { failed++; console.log('FAIL', label, detail); }
}
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

const ocrSource = await readFile(resolve(process.cwd(), 'master/runtime-invoice-ocr.js'), 'utf8');
const windowStub = {};
new Function('window', 'document', ocrSource)(windowStub, { getElementById: () => null });
const parse = windowStub.edduInvoiceOcrParse;
check('parser exposto', typeof parse === 'function');

/* Fatura sintética estilo Inter (TESTE). Total R$ 1.261,08 fecha com as
   compras reais sintéticas: 350,00 + 90,05 + 39,90 − 29,45 + 810,58. */
const inter = parse([
  'Inter — Fatura do cartão de teste',
  'Cartão final 9876',
  'Resumo da fatura',
  'Vencimento 11/12/2026',
  'Total da fatura R$ 1.261,08',
  'Pagamento mínimo R$ 189,16',
  'Limite total do cartão R$ 3.070,00',
  'Limite disponível R$ 1.808,92',
  'Total de compras feitas no cartão R$ 1.079,50',
  'área do Cartão . por atraso máx . . R$ 1.926,49',
  'ativar o débito automático e outras opções de . Abaixo do mínimo , R$ 1.116,04',
  'Parcele sua fatura: R$ 1.545,77 Entrada de R$ 603,15 + 2 x R$ 628,20',
  '2 x R$ 603,15',
  'Entrada de R$ 628,20',
  'Juros rotativo 15,99% ao mês R$ 45,10',
  'Lançamentos',
  '05/11 MERCADO TESTE 350,00',
  '08/11 LOJA TESTE PARCELA 3/10 90,05',
  '12/11 STREAMING TESTE 39,90',
  '15/11 ESTORNO LOJA TESTE - 29,45',
  '20/11 FARMACIA TESTE 810,58',
  '20/11 FARMACIA TESTE 810,58',
  'Informações importantes',
  'área do Cartão . por atraso máx . . R$ 1.926,49',
  'ativar o débito automático e outras opções de . Abaixo do mínimo , R$ 1.116,04',
  'Central de atendimento 0800 000 0000'
].join('\n'), 'fatura-inter-teste.pdf');

check('inter: cartão', inter.card_name === 'Inter', inter.card_name);
check('inter: vencimento', inter.due_at === '2026-12-11', String(inter.due_at));
check('inter: total explícito 1.261,08', eq(inter.total, 1261.08) && inter.total_explicit === true, String(inter.total));
check('inter: só 5 lançamentos reais', inter.purchases.length === 5, JSON.stringify(inter.purchases.map(p => p.merchant + ' ' + p.amount)));
const merchants = inter.purchases.map(p => p.merchant).join(' | ');
for (const [label, frag] of [
  ['texto legal atraso fora', 'atraso'],
  ['débito automático fora', 'débito automático'],
  ['total de compras fora', 'Total de compras'],
  ['fragmento 2 x fora', '2 x'],
  ['entrada de fora', 'Entrada'],
  ['A conferir fantasma fora', 'A conferir']
]) check('inter: ' + label, !merchants.includes(frag), merchants);
for (const bad of [1926.49, 1116.04, 1079.50, 603.15, 628.20, 3070.00, 1545.77, 1808.92, 189.16, 45.10])
  check('inter: valor de resumo/legal ' + bad + ' fora', !inter.purchases.some(p => eq(Math.abs(p.amount), bad)));
check('inter: sem duplicar farmácia', inter.purchases.filter(p => p.merchant.includes('FARMACIA')).length === 1);
const somaInter = inter.purchases.reduce((s, p) => s + p.amount, 0);
check('inter: soma fecha com o total', eq(somaInter, 1261.08), String(somaInter));
check('inter: divergência zero', eq(inter.divergence, 0), String(inter.divergence));
check('inter: linhas ignoradas contadas', inter.ignored_lines >= 8, String(inter.ignored_lines));
const parcInter = inter.purchases.find(p => p.installments === 10);
check('inter: parcela 3/10 preservada', !!parcInter && parcInter.installment_no === 3 && eq(parcInter.amount, 90.05));
check('inter: estorno negativo preservado', inter.purchases.some(p => p.kind === 'estorno' && eq(p.amount, -29.45)));

/* Sem seção de lançamentos: regra linha a linha continua valendo e os
   mesmos padrões de defeito também ficam fora. */
const semSecao = parse([
  'Banco Teste',
  'Vencimento 10/01/2027',
  'Total da fatura R$ 200,00',
  'área do Cartão . por atraso máx . . R$ 1.926,49',
  'Total de compras feitas no cartão R$ 180,00',
  '2 x R$ 603,15',
  '05/12 MERCADO TESTE 200,00',
  '05/12 MERCADO TESTE 200,00'
].join('\n'), 'x.pdf');
check('sem seção: só a compra real, sem duplicar', semSecao.purchases.length === 1 && eq(semSecao.purchases[0].amount, 200), JSON.stringify(semSecao.purchases));
check('sem seção: soma fecha', eq(semSecao.divergence, 0), String(semSecao.divergence));

/* Divergência é calculada e exposta, nunca maquiada com lançamento inventado. */
const divergente = parse([
  'Banco Teste',
  'Vencimento 10/01/2027',
  'Total da fatura R$ 500,00',
  '05/12 MERCADO TESTE 200,00'
].join('\n'), 'x.pdf');
check('divergente: 1 lançamento só, sem inventar', divergente.purchases.length === 1);
check('divergente: divergência -300 exposta', eq(divergente.divergence, -300), String(divergente.divergence));

/* Conferência na tela + trava de confirmação com divergência. */
check('revisão: aviso forte de soma que não fecha', ocrSource.includes('A soma NÃO fecha com o total da fatura — a confirmação fica travada'));
check('revisão: linhas ignoradas avisadas', ocrSource.includes('linha(s) de resumo, avisos e textos da fatura foram ignoradas'));
check('confirmar: trava com divergência, sem forçar', ocrSource.includes('Nada foi lançado. Corrija os lançamentos') && !ocrSource.includes('Lançar mesmo assim com divergência'));
check('senha do PDF continua só no aparelho', ocrSource.includes('options.password=pdfPassword') && ocrSource.includes("passwordEl.value=''"));

/* Botão Assistente acima da barra inferior de 142px (390px: nada coberto). */
const assistantSource = await readFile(resolve(process.cwd(), 'master/runtime-assistant.js'), 'utf8');
const fabBottom = assistantSource.match(/#eddu-assistant-fab\{position:fixed;left:14px;bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/);
check('fab: acima da barra de 142px', !!fabBottom && Number(fabBottom[1]) >= 152, fabBottom ? fabBottom[1] : 'sem match');
check('fab: não volta para 18px sobre a barra', !assistantSource.includes('#eddu-assistant-fab{position:fixed;left:14px;bottom:18px'));
check('fab: identidade dourada mantida', assistantSource.includes('linear-gradient(165deg,#fbeea9 0%,#f3d97a 35%,#d4af37 65%,#b8912a 100%)'));
check('fab: respiro de rolagem do conteúdo', assistantSource.includes('.eddu-gold-scroll{padding-bottom:calc(72px + env(safe-area-inset-bottom))'));

console.log('\nsmoke-leitura-fatura: ' + passed + ' PASS, ' + failed + ' FAIL');
process.exit(failed ? 1 : 0);
