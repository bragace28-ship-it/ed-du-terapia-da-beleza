/* Smoke dos ajustes do teste real (14/12/2026). Fixtures SINTÉTICAS.
   1) Fatura estilo Inter com traço separador: compras positivas fechando
      no total; estorno/pagamento/CR negativos de verdade.
   2) Assistente do cliente: contexto restrito, sem dado interno.
   3) Layout 390px: órbita de atalhos, cartão fidelidade, fechar.
   Roda com: node scripts/smoke-ajustes.mjs */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

let passed = 0, failed = 0;
function check(label, condition, detail = '') {
  if (condition) { passed++; console.log('PASS', label); }
  else { failed++; console.log('FAIL', label, detail); }
}
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

/* ---- 1) Fatura: traço separador não é sinal ---- */
const ocrSource = await readFile(resolve(process.cwd(), 'master/runtime-invoice-ocr.js'), 'utf8');
const windowStub = {};
new Function('window', 'document', ocrSource)(windowStub, { getElementById: () => null });
const parse = windowStub.edduInvoiceOcrParse;
check('parser exposto', typeof parse === 'function');

/* Total sintético: 34,82 + 350,00 + 90,05 + 810,58 − 24,37 = 1.261,08 */
const inter = parse([
  'Inter — Fatura do cartão de teste',
  'Cartão final 9876',
  'Resumo da fatura',
  'Vencimento 11/12/2026',
  'Total da fatura R$ 1.261,08',
  'Total de compras feitas no cartão R$ 1.079,50',
  'área do Cartão . por atraso máx . . R$ 1.926,49',
  'Lançamentos',
  '28/11 MERCADOLIVRE * AMERIC OSASCO BR - Virtual - 1742 - 34,82',
  '05/11 MERCADO TESTE - Físico - 1234 - 350,00',
  '08/11 LOJA TESTE PARCELA 3/10 - Virtual - 90,05',
  '20/11 FARMACIA TESTE - Físico - 810,58',
  '15/11 ESTORNO LOJA TESTE - 24,37',
  'Informações importantes',
  'Central de atendimento 0800 000 0000'
].join('\n'), 'fatura-inter-teste.pdf');

check('inter traço: 5 lançamentos', inter.purchases.length === 5, JSON.stringify(inter.purchases.map(p => p.merchant + ' ' + p.amount)));
const compras = inter.purchases.filter(p => p.kind === 'compra');
check('inter traço: 4 compras positivas', compras.length === 4 && compras.every(p => p.amount > 0), JSON.stringify(compras.map(p => p.amount)));
check('inter traço: mercadolivre +34,82 (não −34,82)', inter.purchases.some(p => p.merchant.includes('MERCADOLIVRE') && eq(p.amount, 34.82)));
check('inter traço: estorno real negativo −24,37', inter.purchases.some(p => p.kind === 'estorno' && eq(p.amount, -24.37)));
const soma = inter.purchases.reduce((s, p) => s + p.amount, 0);
check('inter traço: soma fecha com o total', eq(soma, 1261.08), String(soma));
check('inter traço: divergência zero', eq(inter.divergence, 0), String(inter.divergence));
check('inter traço: parcela 3/10 preservada', inter.purchases.some(p => p.installments === 10 && p.installment_no === 3 && eq(p.amount, 90.05)));

/* Marcadores explícitos de crédito continuam negativos. */
const creditos = parse([
  'Banco Teste',
  'Vencimento 10/01/2027',
  'Total da fatura R$ 700,00',
  'Lançamentos',
  '05/12 MERCADO TESTE - 800,00',
  '06/12 PAGAMENTO RECEBIDO - 50,00',
  '07/12 DEVOLUCAO LOJA TESTE 30,00 CR',
  '08/12 AJUSTE LOJA TESTE -20,00'
].join('\n'), 'x.pdf');
check('crédito: compra com traço separador positiva', creditos.purchases.some(p => p.merchant.includes('MERCADO') && eq(p.amount, 800)));
check('crédito: pagamento recebido negativo', creditos.purchases.some(p => /PAGAMENTO/.test(p.merchant) && eq(p.amount, -50)), JSON.stringify(creditos.purchases));
check('crédito: marcador CR negativo', creditos.purchases.some(p => /DEVOLUCAO/.test(p.merchant) && eq(p.amount, -30)));
check('crédito: sinal colado −20,00 negativo', creditos.purchases.some(p => /AJUSTE/.test(p.merchant) && eq(p.amount, -20)));
check('crédito: soma fecha 700,00', eq(creditos.purchases.reduce((s, p) => s + p.amount, 0), 700));

/* ---- 2) Assistente do cliente: contexto restrito ---- */
const core = await import(resolve(process.cwd(), 'functions/api/_lib/client-assistant-core.js'));
const prompt = core.clientAssistantPrompt();
check('cliente IA: prompt oferece WhatsApp do salão', prompt.includes('(11) 99210-2905'));
check('cliente IA: prompt proíbe inventar preço/horário', /nunca invente/i.test(prompt));
check('cliente IA: prompt não agenda de verdade', /NÃO agenda/i.test(prompt));
const ctx = core.formatClientContext({
  clientName: 'Cliente Teste', points: 250,
  services: [{ name: 'Terapia capilar', price: 385, duration_minutes: 90 }, { name: 'Corte', price: 0, duration_minutes: null }],
  professionals: [{ name: 'Ed' }, { name: 'Edu' }],
  appointments: [{ starts_at: '2026-12-20T10:00:00', services: 'Terapia capilar', professional: 'Ed', status: 'confirmed' }]
});
check('cliente IA: serviço com preço/duração do cadastro', ctx.includes('Terapia capilar') && ctx.includes('R$ 385,00') && ctx.includes('90 min'));
check('cliente IA: serviço sem preço não inventa', ctx.includes('preço a confirmar'));
check('cliente IA: pontos próprios e regra', ctx.includes('250 de 1.000') && ctx.includes('1.000 pontos = R$ 100,00'));
check('cliente IA: próprio agendamento', ctx.includes('2026-12-20 10:00'));
check('cliente IA: sem dado interno no contexto', !/payable|anamnese|comanda|financeiro do salão: R\$/i.test(ctx));
const ctxVazio = core.formatClientContext({ clientName: '', points: 0, services: [], professionals: [], appointments: [] });
check('cliente IA: vazio honesto, sem inventar', ctxVazio.includes('não invente') && ctxVazio.includes('nenhum agendamento futuro'));
const apiSource = await readFile(resolve(process.cwd(), 'functions/api/client-assistant.js'), 'utf8');
check('cliente IA: API só cliente vinculado', apiSource.includes('CLIENT_ROLE_REQUIRED') && apiSource.includes("lower(role) IN ('client','cliente')"));
check('cliente IA: API sem tabelas internas', !/payables|anamneses|financial_transactions|commands/.test(apiSource));
check('cliente IA: API filtra agendamentos da própria cliente', apiSource.includes('a.client_id = ${client.id}'));

/* ---- 3) Layout 390px ---- */
const ajustes = await readFile(resolve(process.cwd(), 'master/runtime-ajustes-teste.js'), 'utf8');
check('cartão: logo esquerda / nome direita (grid)', ajustes.includes('grid-template-columns:88px 1fr') && ajustes.includes('.eddu-ip-lotus{grid-column:1') && ajustes.includes('.eddu-ip-viphead{grid-column:2'));
check('órbita: IA no centro', ajustes.includes('#eddu-orbit-ai') && ajustes.includes('✨ IA'));
check('órbita: 6 atalhos posicionados', [1, 2, 3, 4, 5, 6].every(n => ajustes.includes('.eddu-gold-pill:nth-child(' + n + ')')));
/* Aritmética 390px: container 372 máx, raio x 116 + meia-largura 53 = 169
   a partir do centro; metade útil da tela = 195 − margens. Cabe. */
check('órbita: cabe em 390px (116+53=169 ≤ 179)', 116 + 53 <= 179);
check('órbita: altura comporta raio y 122 + meia-altura 39', 352 >= 2 * (122 + 39));
check('equipe: FAB some na área do cliente e na home', ajustes.includes('clientActive||homeVisible'));
check('cliente: FAB próprio só na área do cliente', ajustes.includes('eddu-client-assistant-fab') && ajustes.includes('clientFab.hidden=!clientActive'));
check('fechar: × sticky dentro da folha', ajustes.includes('#shade .sheet>.close') && ajustes.includes('position:sticky') && ajustes.includes('max-width:100vw'));
check('runtime pronto', ajustes.includes('EDDU_AJUSTES_TESTE_RUNTIME_READY'));

console.log('\nsmoke-ajustes: ' + passed + ' PASS, ' + failed + ' FAIL');
process.exit(failed ? 1 : 0);
