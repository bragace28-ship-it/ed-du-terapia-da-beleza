/* Smoke da fatura de outros bancos (15/12/2026) — fixtures SINTÉTICAS
   dos layouts comuns de Nubank, Itaú, Bradesco, Santander, Banco do
   Brasil, C6, PagBank e Inter, com valores inventados só para teste
   (nunca vão para o Neon). Cada fixture fecha a soma no total:
   compras positivas, estorno/crédito negativo só com marcador
   explícito, parcela no formato do banco, texto legal/resumo/limite/
   juros e lançamentos futuros fora. Layout desconhecido é honesto.
   Roda com: node scripts/smoke-fatura-bancos.mjs */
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

function assertBank(label, parsed, expected) {
  check(label + ': layout reconhecido ' + expected.bank,
    parsed.layout_recognized === true && parsed.card_name === expected.bank && parsed.layout_label === expected.bank,
    JSON.stringify({ card: parsed.card_name, layout: parsed.layout_label, recognized: parsed.layout_recognized }));
  check(label + ': vencimento ' + expected.due, parsed.due_at === expected.due, String(parsed.due_at));
  check(label + ': total explícito ' + expected.total,
    eq(parsed.total, expected.total) && parsed.total_explicit === true, String(parsed.total));
  if (expected.last4) check(label + ': final do cartão ' + expected.last4, parsed.card_last4 === expected.last4, String(parsed.card_last4));
  check(label + ': ' + expected.count + ' lançamentos', parsed.purchases.length === expected.count,
    JSON.stringify(parsed.purchases.map(p => p.merchant + ' ' + p.amount)));
  const soma = parsed.purchases.reduce((s, p) => s + p.amount, 0);
  check(label + ': soma fecha com o total', eq(soma, expected.total), String(soma));
  check(label + ': divergência zero', eq(parsed.divergence, 0), String(parsed.divergence));
  check(label + ': compras positivas', parsed.purchases.filter(p => p.kind === 'compra').every(p => p.amount > 0));
  if (expected.parcel) {
    const parc = parsed.purchases.find(p => p.installments === expected.parcel[1]);
    check(label + ': parcela ' + expected.parcel[0] + '/' + expected.parcel[1],
      !!parc && parc.installment_no === expected.parcel[0], JSON.stringify(parsed.purchases));
  }
  if (expected.credit) {
    check(label + ': estorno/crédito negativo ' + expected.credit,
      parsed.purchases.some(p => p.kind === 'estorno' && eq(p.amount, expected.credit)),
      JSON.stringify(parsed.purchases.map(p => p.merchant + ' ' + p.amount)));
  }
  for (const bad of expected.forbidden || []) {
    check(label + ': valor de resumo/legal/futuro ' + bad + ' fora',
      !parsed.purchases.some(p => eq(Math.abs(p.amount), bad)));
  }
}

/* Nubank (TESTE): "Transações", Parcela 3 de 10, estorno -R$, duplicada fora. */
assertBank('nubank', parse([
  'Nubank',
  'Nu Pagamentos S.A.',
  'Fatura de dezembro',
  'Cartão •••• 4321',
  'Vencimento 10/01/2027',
  'Total da fatura R$ 1.250,50',
  'Pagamento mínimo R$ 187,57',
  'Limite total do cartão R$ 5.000,00',
  'Transações',
  '05/12 MERCADO TESTE R$ 350,00',
  '08/12 LOJA TESTE - Parcela 3 de 10 R$ 90,05',
  '12/12 STREAMING TESTE R$ 39,90',
  '15/12 Estorno LOJA TESTE -R$ 29,45',
  '20/12 FARMACIA TESTE R$ 800,00',
  '20/12 FARMACIA TESTE R$ 800,00',
  'Resumo da fatura',
  'Juros rotativo 15,99% ao mês R$ 45,10',
  'Em caso de atraso serão cobrados multa e juros de mora R$ 99,99'
].join('\n'), 'fatura-nubank-teste.pdf'),
  { bank: 'Nubank', due: '2027-01-10', total: 1250.50, last4: '4321', count: 5, parcel: [3, 10], credit: -29.45, forbidden: [187.57, 5000, 45.10, 99.99] });

/* Nubank app/print (TESTE): estabelecimento numa linha, data/valor na
   outra; total na linha seguinte ao rótulo; vencimento por extenso. */
const nubankApp = parse([
  'Nubank',
  'Total da fatura',
  'R$ 440,05',
  'Vencimento 10 de janeiro de 2027',
  'Transações',
  'Mercado Teste',
  '05 dez • R$ 350,00',
  'Loja Teste Parcela 3 de 10',
  '08 dez • R$ 90,05'
].join('\n'), 'print-teste.png');
assertBank('nubank-app', nubankApp,
  { bank: 'Nubank', due: '2027-01-10', total: 440.05, count: 2, parcel: [3, 10] });
check('nubank-app: datas com mês por extenso lidas', nubankApp.purchases.every(p => !!p.date),
  JSON.stringify(nubankApp.purchases.map(p => p.date)));

/* Itaú (TESTE): "Lançamentos atuais", parcela solta 03/10 e PARC 02/06,
   estorno com sinal no fim, lançamentos futuros fora. */
assertBank('itau', parse([
  'Itaú Unibanco',
  'Fatura do cartão Itaucard final 1234',
  'Vencimento 15/01/2027',
  'Total desta fatura R$ 1.000,00',
  'Pagamento mínimo R$ 150,00',
  'Limite de crédito R$ 5.000,00',
  'Lançamentos atuais',
  'Data Estabelecimento Valor em R$',
  '05/12 MERCADO TESTE 400,00',
  '08/12 LOJA TESTE 03/10 90,00',
  '10/12 FARMACIA TESTE PARC 02/06 110,00',
  '12/12 ESTORNO LOJA TESTE 50,00-',
  '18/12 RESTAURANTE TESTE 450,00',
  'Subtotal R$ 1.000,00',
  'Lançamentos futuros',
  '08/01 LOJA TESTE 04/10 90,00',
  '10/01 FARMACIA TESTE PARC 03/06 110,00',
  'Total de lançamentos futuros R$ 200,00',
  'Encargos',
  'Juros rotativo R$ 33,33'
].join('\n'), 'fatura-itau-teste.pdf'),
  { bank: 'Itaú', due: '2027-01-15', total: 1000, last4: '1234', count: 5, parcel: [3, 10], credit: -50, forbidden: [150, 5000, 200, 33.33] });

/* Bradesco (TESTE): "Lançamentos", PARCELA 01/03, pagamento recebido CR
   FORA da soma (acerto do saldo anterior, 21/12), resumo fora. */
assertBank('bradesco', parse([
  'Bradesco Cartões',
  'Cartão final 5678',
  'Data de vencimento 20/01/2027',
  'Total da fatura R$ 1.000,00',
  'Saldo anterior R$ 700,00',
  'Pagamentos efetuados R$ 700,00',
  'Limite disponível R$ 4.000,00',
  'Lançamentos',
  'Data Histórico Valor',
  '03/12 SUPERMERCADO TESTE 300,00',
  '07/12 LOJA TESTE PARCELA 01/03 200,00',
  '11/12 POSTO TESTE 150,00',
  '14/12 PAGAMENTO RECEBIDO 100,00 CR',
  '19/12 FARMACIA TESTE 350,00',
  'Resumo da fatura',
  'Parcele sua fatura: entrada de R$ 270,00 + 2 x R$ 340,00'
].join('\n'), 'fatura-bradesco-teste.pdf'),
  { bank: 'Bradesco', due: '2027-01-20', total: 1000, last4: '5678', count: 4, parcel: [1, 3], forbidden: [700, 4000, 270, 340, 100] });

/* Santander (TESTE): "Detalhamento da fatura" + "Compras e saques",
   parcela 02/05, crédito no início da linha, encargos fora. */
assertBank('santander', parse([
  'Santander Brasil',
  'Cartão **** **** **** 9012',
  'Vencimento: 12/01/2027',
  'Valor total da fatura R$ 750,00',
  'Pagamento mínimo R$ 112,50',
  'Detalhamento da fatura',
  'Compras e saques',
  '04/12 MERCADO TESTE 250,00',
  '09/12 LOJA TESTE 02/05 100,00',
  '13/12 CRÉDITO LOJA TESTE 25,00',
  '17/12 RESTAURANTE TESTE 425,00',
  'Encargos',
  'IOF R$ 12,34',
  'Juros de mora R$ 8,88'
].join('\n'), 'fatura-santander-teste.pdf'),
  { bank: 'Santander', due: '2027-01-12', total: 750, last4: '9012', count: 4, parcel: [2, 5], credit: -25, forbidden: [112.50, 12.34, 8.88] });

/* Banco do Brasil (TESTE): Ourocard, "Movimentação", PARC. 04/08,
   devolução entre parênteses, texto legal fora. */
assertBank('bb', parse([
  'Banco do Brasil',
  'Ourocard final 3456',
  'Vencimento 08/01/2027',
  'Total a pagar R$ 600,00',
  'Limite total R$ 3.000,00',
  'Movimentação',
  '02/12 MERCADO TESTE 200,00',
  '06/12 LOJA TESTE PARC. 04/08 75,00',
  '10/12 FARMACIA TESTE 350,00',
  '15/12 DEVOLUÇÃO LOJA TESTE (25,00)',
  'Informações importantes',
  'Em caso de atraso, multa de 2% e juros de mora R$ 44,44'
].join('\n'), 'fatura-bb-teste.pdf'),
  { bank: 'Banco do Brasil', due: '2027-01-08', total: 600, last4: '3456', count: 4, parcel: [4, 8], credit: -25, forbidden: [3000, 44.44] });

/* C6 (TESTE): "Transações", data com mês abreviado, Parcela 2 de 4. */
const c6 = parse([
  'C6 Bank',
  'Cartão C6 Carbon final 7890',
  'Vencimento 18/01/2027',
  'Valor total R$ 500,00',
  'Pagamento mínimo R$ 75,00',
  'Transações',
  '05 dez MERCADO TESTE R$ 180,00',
  '09 dez LOJA TESTE Parcela 2 de 4 R$ 70,00',
  '12 dez STREAMING TESTE R$ 50,00',
  '16 dez ESTORNO STREAMING TESTE -R$ 50,00',
  '20 dez FARMACIA TESTE R$ 250,00',
  'Limites de crédito',
  'Limite disponível R$ 2.500,00'
].join('\n'), 'fatura-c6-teste.pdf');
assertBank('c6', c6,
  { bank: 'C6 Bank', due: '2027-01-18', total: 500, last4: '7890', count: 5, parcel: [2, 4], credit: -50, forbidden: [75, 2500] });
check('c6: datas dez lidas com ano do vencimento', c6.purchases.every(p => p.date && p.date.startsWith('2026-12-')),
  JSON.stringify(c6.purchases.map(p => p.date)));

/* PagBank (TESTE): vencimento na linha seguinte, "3 de 10 parcelas",
   reembolso com marcador C (coluna D/C). */
assertBank('pagbank', parse([
  'PagBank',
  'PagSeguro',
  'Cartão final 2345',
  'Data de vencimento',
  '22/01/2027',
  'Total da fatura R$ 420,00',
  'Pagamento mínimo R$ 63,00',
  'Transações',
  '03/12 MERCADO TESTE 150,00',
  '08/12 LOJA TESTE 3 de 10 parcelas 60,00',
  '12/12 TRANSPORTE TESTE 90,00',
  '15/12 REEMBOLSO TRANSPORTE TESTE 30,00 C',
  '19/12 FARMACIA TESTE 150,00',
  'Central de atendimento 0800 000 0000'
].join('\n'), 'fatura-pagbank-teste.pdf'),
  { bank: 'PagBank', due: '2027-01-22', total: 420, last4: '2345', count: 5, parcel: [3, 10], credit: -30, forbidden: [63] });

/* Inter (TESTE, regressão): traço separador não é sinal — compra positiva. */
const inter = parse([
  'Banco Inter',
  'Cartão final 9876',
  'Vencimento 11/12/2026',
  'Total da fatura R$ 384,82',
  'Lançamentos',
  '28/11 MERCADOLIVRE TESTE OSASCO BR - Virtual - 1742 - 34,82',
  '05/12 MERCADO TESTE 350,00'
].join('\n'), 'fatura-inter-teste.pdf');
assertBank('inter', inter,
  { bank: 'Inter', due: '2026-12-11', total: 384.82, last4: '9876', count: 2 });
check('inter: separador não vira negativo', inter.purchases.some(p => eq(p.amount, 34.82) && p.kind === 'compra'));

/* Layout não reconhecido: honesto, sem chutar banco; menção a banco no
   nome de um estabelecimento não reconhece layout nenhum. */
const desconhecido = parse([
  'Banco Teste Desconhecido',
  'Vencimento 10/01/2027',
  'Total da fatura R$ 300,00',
  '05/12 MERCADO TESTE 200,00',
  '06/12 SANTANDER LOJA TESTE 100,00'
].join('\n'), 'fatura-teste.pdf');
check('desconhecido: layout não reconhecido', desconhecido.layout_recognized === false && desconhecido.card_name === '',
  JSON.stringify({ card: desconhecido.card_name, recognized: desconhecido.layout_recognized }));
check('desconhecido: aviso honesto', /Layout não reconhecido — confira com atenção/.test(desconhecido.layout_message),
  desconhecido.layout_message);
check('desconhecido: compras ainda lidas e soma fecha',
  desconhecido.purchases.length === 2 && eq(desconhecido.divergence, 0), JSON.stringify(desconhecido.purchases));

/* Nome do arquivo ajuda a reconhecer quando o texto não traz o banco. */
const peloArquivo = parse([
  'Fatura do cartão final 1111',
  'Vencimento 10/01/2027',
  'Total da fatura R$ 200,00',
  '05/12 MERCADO TESTE 200,00'
].join('\n'), 'fatura-itau-janeiro.pdf');
check('arquivo: Itaú reconhecido pelo nome do arquivo',
  peloArquivo.layout_recognized === true && peloArquivo.card_name === 'Itaú', peloArquivo.card_name);

/* Bordas (TESTE): cabeçalho de cartão com subtotal não é compra,
   compra internacional vale pelo valor em reais, "PARC 03/10" sem data
   da compra não inventa data, limite/pagamento mínimo dentro da seção
   não viram crédito nem compra. */
const bordas = parse([
  'Itaú Unibanco',
  'Vencimento 15/01/2027',
  'Total desta fatura R$ 645,00',
  'Lançamentos atuais',
  'Cartão final 1234 R$ 645,00',
  '05/12 LOJA INTERNACIONAL TESTE US$ 10,00 R$ 55,00',
  'LOJA TESTE PARC 03/10 90,00',
  'Limite de crédito R$ 5.000,00',
  'Pagamento mínimo R$ 96,75',
  '18/12 MERCADO TESTE 500,00'
].join('\n'), 'fatura-itau-teste.pdf');
check('bordas: 3 lançamentos (subtotal/limite/mínimo fora)', bordas.purchases.length === 3,
  JSON.stringify(bordas.purchases.map(p => p.merchant + ' ' + p.amount)));
check('bordas: internacional pelo valor em R$', bordas.purchases.some(p => eq(p.amount, 55)));
const parcSemData = bordas.purchases.find(p => p.installments === 10);
check('bordas: PARC 03/10 sem inventar data', !!parcSemData && parcSemData.installment_no === 3 && !parcSemData.date,
  JSON.stringify(parcSemData));
check('bordas: soma fecha', eq(bordas.divergence, 0), String(bordas.divergence));
check('bordas: estabelecimento sem resíduo PARC', bordas.purchases.every(p => !/\bPARC\b/.test(p.merchant)),
  bordas.purchases.map(p => p.merchant).join(' | '));

/* Revisão mostra o layout; senha do PDF continua só no aparelho. */
check('revisão: banco/layout detectado aparece', ocrSource.includes('Banco/layout detectado:'));
check('revisão: layout não reconhecido aparece', ocrSource.includes('Layout não reconhecido — confira com atenção'));
check('senha do PDF continua só no aparelho',
  ocrSource.includes('options.password=pdfPassword') && ocrSource.includes("passwordEl.value=''"));
check('trava soma×total continua', ocrSource.includes('forceDivergence') && ocrSource.includes('A soma NÃO fecha com o total da fatura'));


/* PicPay (fixture sintética derivada do layout real 12/2026, valores
   inventados): duas colunas fundidas numa linha, encargos datados
   (juros/IOF/multa) compondo o total, IOF repetido legítimo,
   pagamento de fatura fora da soma, crédito saldoparc e estorno
   compondo, limite de saque e total geral fora. */
const picpay = parse([
  'PicPay Mastercard BLACK',
  'Vencimento: 20/01/2027 | Fechamento: 14/01/2027',
  'Total da fatura R$ 1.000,00',
  '25/12 IOF ADICIONAL PARCELADO 2,00',
  'Tarifas',
  'Transações Nacionais',
  'Data Estabelecimento Valor (R$)',
  '10/12 LOJA TESTE UM 400,00 11/12 LOJA TESTE DOIS 300,00',
  '12/12 JUROS CREDITO ROTATIVO 50,00',
  '12/12 MULTA POR ATRASO 20,00',
  '25/12 IOF ADICIONAL PARCELADO 2,00',
  '25/12 IOF ADICIONAL PARCELADO 2,00',
  '13/12 ENTRADA PARCELAMENTO A 200,00',
  '14/12 PAGAMENTO DE FATURA -500,00',
  '14/12 CREDITO SALDOPARC AUT -100,00',
  '15/12 ESTORNO LOJA TESTE -26,00',
  '15/12 MERCADO TESTE 150,00',
  'Subtotal dos lançamentos 1.126,00',
  'Total geral dos lançamentos 1.126,00',
  'Total parcelado - próximas faturas',
  'Valor consolidado das parcelas futuras R$ 300,00 Saques R$ 2.728,00'
].join('\n'), 'PicPay_Fatura_teste.pdf');
check('picpay: layout reconhecido', picpay.layout_recognized === true && picpay.card_name === 'PicPay', picpay.card_name);
check('picpay: vencimento', picpay.due_at === '2027-01-20', String(picpay.due_at));
check('picpay: total explícito', eq(picpay.total, 1000) && picpay.total_explicit === true, String(picpay.total));
check('picpay: soma fecha com o total', eq(picpay.divergence, 0), String(picpay.divergence));
check('picpay: duas colunas separadas', picpay.purchases.some(p => eq(p.amount, 400)) && picpay.purchases.some(p => eq(p.amount, 300)),
  JSON.stringify(picpay.purchases.map(p => p.amount)));
check('picpay: encargos datados dentro', [50, 20].every(v => picpay.purchases.some(p => eq(p.amount, v))));
check('picpay: IOF repetido legítimo 3x', picpay.purchases.filter(p => eq(p.amount, 2)).length === 3,
  JSON.stringify(picpay.purchases.map(p => p.amount)));
check('picpay: pagamento fora da soma', picpay.excluded.length === 1 && eq(picpay.excluded[0].amount, -500),
  JSON.stringify(picpay.excluded));
check('picpay: crédito saldoparc e estorno compondo', picpay.purchases.some(p => eq(p.amount, -100)) && picpay.purchases.some(p => eq(p.amount, -26)));
check('picpay: limite de saque fora', !picpay.purchases.some(p => eq(p.amount, 2728)));
check('picpay: compras positivas', picpay.purchases.filter(p => p.kind === 'compra').every(p => p.amount > 0));


/* Layouts reais 09-12/2026 (fixtures sintéticas, valores inventados):
   Nubank TRANSAÇÕES DE + subtotal titular + pagamento em data;
   PicPay saldo anterior não pago + subtotal fundido na linha;
   Sicredi total fatura de mês + encargos do resumo;
   Digio demonstrativo + Digio Cash em sub-linhas. */
assertBank('nubank-real', parse([
  'Nubank','Esta é a sua fatura de','janeiro, no valor de','R$ 300,00',
  'Data de vencimento: 13 JAN 2027',
  'Total a pagar R$ 406,76 R$ 459,86',
  'TRANSAÇÕES DE 06 DEZ A 06 JAN',
  'Titular Teste R$ 200,00',
  '07 DEZ •••• 1234 LOJA TESTE - Parcela 1/12 R$ 120,00',
  '15 DEZ •••• 1234 MERCADO TESTE R$ 80,00',
  'Pagamentos e Financiamentos R$ 100,00',
  '13 DEZ Pagamento em 13 DEZ −R$ 50,00',
  '06 DEZ SERVICO TESTE - Parcela 2/2 R$ 100,00',
  'Total a pagar: R$ 210,00 (valor da transação de R$ 200,00 + juros)'
].join('\n'), 'Nubank_teste.pdf'),
  { bank: 'Nubank', due: '2027-01-13', total: 300, count: 3, parcel: [1, 12], forbidden: [406.76, 459.86, 50] });
assertBank('picpay-saldo', parse([
  'PicPay Mastercard BLACK','Vencimento: 20/01/2027 | Fechamento: 14/01/2027',
  'Fatura anterior 1.000,00 Limite total 5.000,00',
  'Pagamento recebido -600,00 Limite disponível 4.000,00',
  'Despesas do mês 800,00','Total da fatura R$ 1.200,00',
  'Transações Nacionais','Data Estabelecimento Valor (R$)',
  '10/01 LOJA TESTE 500,00 Subtotal dos lançamentos 500,00',
  'Subtotal dos lançamentos 500,00 11/01 MERCADO TESTE 300,00'
].join('\n'), 'PicPay_teste.pdf'),
  { bank: 'PicPay', due: '2027-01-20', total: 1200, count: 3 });
assertBank('sicredi-real', parse([
  'Total fatura de janeiro R$ 1.010,00 Total de parcelas em próximas faturas R$ 200,00',
  'Vencimento 18/jan','Resumo da fatura Valor (R$)',
  'Total da fatura anterior 2.000,00','Pagamentos | Créditos -2.000,00',
  'Encargos rotativos 8,00','IOF 2,00','Total desta Fatura 1"010,00',
  'Titular Vencimento 18/01/2027','Visa Gold final 4321 Total fatura de janeiro R$ 1.010,00',
  'Transações','Cartão Titular (final 4321)',
  'Data e hora Cidade Compra Descrição Parcela Valor em reais',
  '02/ jan 10:00 Cidade Online LOJA TESTE R$ 600,00',
  '03/ jan 11:00 Cidade Presencial MERCADO TESTE 01/02 R$ 400,00',
  'Total cartão (final 4321) R$ 1.000,00',
  'sicredi.com.br'
].join('\n'), 'Fatura_teste.pdf'),
  { bank: 'Sicredi', due: '2027-01-18', total: 1010, count: 4, parcel: [1, 2] });
assertBank('digio-real', parse([
  'Nome: Titular Valor da fatura: R$ 200,00','Vencimento: 20 JAN',
  'Transações nacionais R$ 150,00','Parcelamento',
  'Demonstrativo - 14/12/26 a 15/01/27','Digio virtual Final 4321 - Titular Gold',
  'Data Descrição Parcela Valor (R$)',
  '02/01/2027 Inclusao Pgto fatura QRCode -50,00',
  '10/01/2027 LOJA TESTE 2/10 100,00',
  '11/01/2027 Digio Cash 1/2','Principal Parcelado 40,00','Juros Parcelado 5,00',
  'Principal IOF Financiado 3,00','Juros IOF Financiado 2,00',
  '15/01/2027 Anuidade Basica 50,00','Encargos'
].join('\n'), 'Fatura_digio_teste.pdf'),
  { bank: 'Digio', due: '2027-01-20', total: 200, count: 6, parcel: [2, 10] });

console.log('\nsmoke-fatura-bancos: ' + passed + ' PASS, ' + failed + ' FAIL');
process.exit(failed ? 1 : 0);
