/* Smoke Frente A (21/12/2026) — defeitos do teste real do Carlos:
   1) Gift Card gera (sem indicador obrigatório, erro real, código
      visível, WhatsApp no toque — sem popup automático);
   2) Fatura: compra positiva (traço separador e "compra a crédito"
      não viram estorno), pagamento de fatura e crédito saldo parc.
      fora da soma, estabelecimento lido, soma fecha ou trava;
   3) Guia home care baixa PDF de verdade;
   4) Orçamento PDF bonito (dourado/roxo, lótus) + mensagem pronta
      junto no WhatsApp, sem número interno.
   Fixtures SINTÉTICAS marcadas de teste; nenhuma escrita no Neon.
   Roda com: node scripts/smoke-frente-a-20261221.mjs */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { validateInvoiceImport } from '../functions/api/_lib/invoice-import.js';

const read = rel => readFile(new URL('../' + rel, import.meta.url), 'utf8');
let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; console.log('PASS', label); };
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

function loadRuntime(source, extra = {}) {
  const sandbox = { console, setTimeout, clearTimeout, Blob, URL, ...extra };
  sandbox.window = sandbox;
  sandbox.navigator = extra.navigator || { userAgent: 'Mozilla/5.0' };
  sandbox.document = {
    readyState: 'complete',
    getElementById: () => null,
    createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
    head: { appendChild() {} }, body: { appendChild() {} },
    addEventListener() {}
  };
  sandbox.window.views = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return sandbox;
}

/* ---------- 1) Gift Card ---------- */
const auditoria = await read('master/runtime-auditoria-modulos.js');
const bridge = await read('master/neon-live-bridge.js');
const sbGift = loadRuntime(auditoria, { crypto: globalThis.crypto });
const G = sbGift.EDDU_AUDITORIA_MODULOS;
const giftPayload = G.buildGiftCardPayload({ code: 'eddu-corte-ind-teste1', gift: 'corte', referred_name: 'Pessoa Teste' });
ok(giftPayload.value === 0 && giftPayload.status === 'Disponível', 'gift: value 0 explícito (não null)');
ok(!auditoria.includes('Selecione a cliente que indica (cadastro real do Neon) para os pontos'),
  'gift: gerar não trava sem cliente indicadora');
ok(auditoria.includes('Sem indicador vinculado (vincula depois)') && auditoria.includes('Gerar Gift Card no Neon'),
  'gift: formulário diz indicador opcional e botão gera');
ok(auditoria.includes('Gift Card gerado no Neon') && auditoria.includes('data-eddu-gift-copy') &&
   auditoria.includes('Enviar pelo WhatsApp'),
  'gift: cartão de sucesso com código, copiar e WhatsApp no toque');
ok(!/shareReferralWhatsApp\(referral, giftRow\)/.test(auditoria),
  'gift: sem window.open automático após rede (popup bloqueado no celular)');
ok(G.isDuplicateCodeError(new Error('duplicate key value violates unique constraint gift_cards_code_key')) &&
   !G.isDuplicateCodeError(new Error('FORBIDDEN')),
  'gift: retry só em código duplicado; outro erro aparece na hora');
ok(auditoria.includes('Não foi possível gerar o Gift Card no Neon') && auditoria.includes('role="alert"'),
  'gift: erro real na tela');
ok(bridge.includes('result.message || result.error'),
  'gift: ponte Neon mostra a mensagem real do servidor, não só o código');
ok(auditoria.includes('edduRefLink-') && auditoria.includes('Vincular cliente indicadora'),
  'gift: validação vincula indicador depois, pontos não travam');

/* ---------- 2) Fatura ---------- */
const ocrSource = await read('master/runtime-invoice-ocr.js');
const sbOcr = loadRuntime(ocrSource);
const parse = sbOcr.edduInvoiceOcrParse;
ok(typeof parse === 'function', 'fatura: parser exposto');

/* Inter (TESTE): traço separador colado no valor em TODAS as compras
   + pagamento da fatura e crédito saldo parc. na seção. */
const inter = parse([
  'Banco Inter',
  'Cartão final 9876',
  'Vencimento 11/01/2027',
  'Total da fatura R$ 384,82',
  'Lançamentos',
  '28/11 MERCADOLIVRE TESTE OSASCO BR - Virtual - 1742 -34,82',
  '05/12 MERCADO TESTE -350,00',
  '01/12 Pagamento de fatura -1.261,08',
  '02/12 Crédito saldo parc -150,00'
].join('\n'), 'fatura-inter-teste.pdf');
ok(inter.purchases.length === 2, 'inter: só as 2 compras viram lançamento: ' + JSON.stringify(inter.purchases.map(p => p.merchant + ' ' + p.amount)));
ok(inter.purchases.every(p => p.amount > 0 && p.kind === 'compra'), 'inter: compra positiva (traço separador não é sinal)');
ok(eq(inter.divergence, 0), 'inter: soma fecha com o total');
ok(inter.excluded.length === 2 && inter.excluded.every(x => x.kind === 'pagamento'),
  'inter: pagamento de fatura + crédito saldo parc. fora da soma, classificados');
ok(inter.purchases[0].merchant.includes('MERCADOLIVRE'), 'inter: estabelecimento lido: ' + inter.purchases[0].merchant);

/* "Compra a crédito" (TESTE) não vira estorno; estorno nomeado sim. */
const credito = parse([
  'Nubank',
  'Vencimento 10/01/2027',
  'Total da fatura R$ 320,55',
  'Transações',
  '05/12 Compra a crédito MERCADO TESTE R$ 350,00',
  '08/12 Estorno LOJA TESTE -R$ 29,45',
  '01/12 Pagamento recebido R$ 900,00'
].join('\n'), 'fatura-nubank-teste.pdf');
ok(credito.purchases.length === 2 && credito.purchases[0].amount === 350 && credito.purchases[0].kind === 'compra',
  'nubank: "compra a crédito" é compra positiva');
ok(credito.purchases.some(p => p.kind === 'estorno' && eq(p.amount, -29.45)), 'nubank: estorno nomeado continua negativo');
ok(eq(credito.divergence, 0) && credito.excluded.length === 1, 'nubank: pagamento recebido fora, soma fecha');

/* Soma divergente: trava honesta, sem forçar (tela e servidor). */
ok(!ocrSource.includes('Lançar mesmo assim com divergência') && ocrSource.includes('forceDivergence:false'),
  'fatura: tela não oferece lançar com soma divergente');
const validated = validateInvoiceImport({
  invoice: { card_name: 'Inter', due_at: '2027-01-11', total: 384.82 },
  purchases: [{ merchant: 'MERCADO TESTE', amount: 350 }],
  forceDivergence: true
});
ok(validated.forceDivergence === false, 'fatura: servidor ignora forceDivergence (trava honesta)');
assert.throws(() => validateInvoiceImport({
  invoice: { card_name: 'Inter', due_at: '2027-01-11', total: 384.82 },
  purchases: [{ merchant: 'Pagamento de fatura', amount: -1261.08 }]
}), /não compra deste mês/);
n++; console.log('PASS fatura: servidor recusa pagamento de fatura como lançamento');

/* ---------- 3) Guia home care PDF ---------- */
const homeCare = await read('master/runtime-home-care.js');
const sbHc = loadRuntime(homeCare);
const HC = sbHc.EDDU_HOME_CARE;
const guide = HC.buildGuidePayload({
  clientName: 'Cliente Teste Silva',
  itemIds: ['shampoo-johnson-amarelinho', 'leavein-novex-blindagem', 'oleo-argan-inoar'],
  sectionIds: HC.SECTIONS.map(s => s.id),
  therapyIds: ['resistencia'],
  notes: 'Recado teste'
});
const guidePdf = HC.buildGuidePdf(guide);
ok(guidePdf.text.startsWith('%PDF-1.4') && guidePdf.text.includes('%%EOF'), 'guia: PDF válido gerado');
ok(guidePdf.text.includes('ED & DU') && guidePdf.text.includes('Guia home care de Cliente'),
  'guia: PDF com identidade e nome da cliente');
ok(guidePdf.text.includes('shampoo') || guidePdf.text.includes('Shampoo'), 'guia: PDF traz os itens');
ok(guidePdf.bytes.length > 3000 && guidePdf.pages >= 1, 'guia: PDF com conteúdo (' + guidePdf.bytes.length + ' bytes, ' + guidePdf.pages + ' pág.)');
ok(homeCare.includes('data-eddu-download-guide-pdf') && homeCare.includes('Baixar PDF do guia'),
  'guia: botão Baixar PDF do guia na tela do documento');
ok(!homeCare.includes("window.open(url,'_blank'"), 'guia: download sem window.open/about:blank');

/* ---------- 4) Orçamento PDF + WhatsApp ---------- */
const orcamento = await read('master/runtime-orcamento-pdf.js');
const sbQuote = loadRuntime(homeCare + '\n' + orcamento, {
  localStorage: {
    getItem: key => key === 'eddu_block11_v17' ? JSON.stringify({
      lastQuote: {
        id: 'ORC-TESTE1', client: 'Cliente Teste Silva', clientPhone: '(11) 99999-1234',
        service: 'Bio Reconstrução Teste', length: 'Longo',
        base: 500, discount: 50, finalValue: 450,
        notes: 'Avaliação incluída (teste).', validUntil: '2027-01-15'
      }
    }) : null
  }
});
const Q = sbQuote.EDDU_ORCAMENTO;
const quote = Q.readQuote();
ok(quote && quote.finalValue === 450, 'orçamento: lê o orçamento criado pela tela (lastQuote)');
const quotePdf = Q.buildQuotePdf(quote);
ok(quotePdf.text.startsWith('%PDF-1.4') && quotePdf.text.includes('Orçamento ED & DU') ||
   quotePdf.text.includes('Or') && quotePdf.text.includes('ED & DU'), 'orçamento: PDF válido com identidade');
ok(quotePdf.text.includes('450,00') && quotePdf.text.includes('Bio Reconstru'),
  'orçamento: PDF com serviço e total');
ok(!/custo interno|comiss|lucro/i.test(quotePdf.text), 'orçamento: PDF sem número interno (custo/comissão/lucro)');
const waText = Q.quoteWhatsAppText(quote, true);
ok(waText.includes('Cliente') && waText.includes('Bio Reconstrução Teste') && waText.includes('R$ 450,00') &&
   waText.includes('15/01/2027') && waText.includes('PDF do orçamento em anexo'),
  'orçamento: mensagem pronta completa (nome, serviço, total, validade, anexo)');
ok(!/custo|comiss|lucro/i.test(waText), 'orçamento: mensagem sem número interno');
ok(orcamento.includes('navigator.share') && orcamento.includes('files: [file]'),
  'orçamento: WhatsApp com PDF junto via compartilhamento do aparelho');
ok(orcamento.includes('anexe o PDF na conversa'), 'orçamento: fallback honesto baixa PDF + mensagem pronta');
ok(sbQuote.v17DownloadQuotePDF && sbQuote.v17ShareQuoteWhatsApp, 'orçamento: botões da tela substituídos');
const build = await read('scripts/build.mjs');
ok(build.split('runtime-orcamento-pdf').length - 1 >= 2, 'orçamento: runtime entra no build (validação + injeção)');

console.log('\nsmoke-frente-a-20261221: PASS (' + n + ' checks)');
