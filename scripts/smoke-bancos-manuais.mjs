// Smoke — bancos manuais PagBank/Nubank/PicPay (decisão do Carlos, 15/12/2026).
// Lógica pura + contrato de fonte, sem banco e sem rede. Fixtures locais.
// Uso: node scripts/smoke-bancos-manuais.mjs
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import {
  MANUAL_BANKS, MANUAL_KINDS, isManualLinkKind, bankAppOpenUrl,
  validateManualLink, manualConfirmOutcome, manualCheckoutMessage, whatsappLink
} from '../functions/api/_lib/manual-payment.js';
import { manualBankRanking, MANUAL_BANK_GATEWAYS } from '../functions/api/_lib/gateway-rates.js';

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log('ok -', name); } else { fail++; console.error('FALHOU -', name); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Só os três bancos + dinheiro ----------
check('bancos manuais = PagBank/Nubank/PicPay', eq(MANUAL_BANK_GATEWAYS, ['PagBank', 'Nubank', 'PicPay']));
check('kinds dos três bancos + dinheiro', eq(Object.keys(MANUAL_KINDS).sort(), ['cash', 'nubank_link', 'pagbank_link', 'picpay_link']));
check('gateway manual honesto (sem fingir integração)',
  MANUAL_KINDS.pagbank_link.gateway === 'PagBank (manual)' &&
  MANUAL_KINDS.nubank_link.gateway === 'Nubank (manual)' &&
  MANUAL_KINDS.picpay_link.gateway === 'PicPay (manual)' &&
  MANUAL_KINDS.cash.gateway === 'Dinheiro (manual)');
check('isManualLinkKind', isManualLinkKind('pagbank_link') && isManualLinkKind('picpay_link') && !isManualLinkKind('cash') && !isManualLinkKind('asaas'));

// ---------- Ranking só três, maior líquido, cores, coroa ----------
const pix = manualBankRanking(100, 'pix', 1);
check('ranking Pix: exatamente três linhas, sem Asaas/Stripe',
  pix.length === 3 && eq(pix.map(r => r.gateway).sort(), ['Nubank', 'PagBank', 'PicPay']));
check('Pix Nubank 0% coroa com líquido integral', pix[0].gateway === 'Nubank' && pix[0].fee_percent === 0 && pix[0].net_amount === 100 && pix[0].crown === true && pix[0].color_position === 1 && pix[0].pix_zero === true);
check('Pix PagBank 0,99% pendente, fora da coroa, laranja', pix[1].gateway === 'PagBank' && pix[1].fee_percent === 0.99 && pix[1].net_amount === 99.01 && pix[1].rate_status === 'pendente' && pix[1].crown === false && pix[1].color_position === 2);
check('Pix PicPay taxa pendente sem líquido inventado', pix[2].gateway === 'PicPay' && pix[2].fee_known === false && pix[2].net_amount === null && pix[2].crown === false);

const card1 = manualBankRanking(100, 'card', 1);
check('cartão 1x ordenado pelo maior líquido (PagBank 97,01 > Nubank link 96,01)',
  card1[0].gateway === 'PagBank' && card1[0].net_amount === 97.01 && card1[1].gateway === 'Nubank' && card1[1].net_amount === 96.01);
check('cartão 1x: pendente no topo não ganha coroa nem verde', card1[0].crown === false && card1[0].color_position === 2 && card1.every(r => !r.crown));
check('cartão 1x PicPay pendente sem líquido (conflito não vira número)', card1[2].gateway === 'PicPay' && card1[2].fee_known === false);

const card10 = manualBankRanking(1000, 'card', 10);
check('cartão 10x: Nubank link 14,99% coroa (líquido 850,10)', card10[0].gateway === 'Nubank' && card10[0].fee_percent === 14.99 && card10[0].net_amount === 850.10 && card10[0].crown === true);
check('cartão 10x: PagBank 2x–11x pendente sem líquido inventado', card10.find(r => r.gateway === 'PagBank').fee_known === false);
const card12 = manualBankRanking(3759.60, 'card', 12);
check('cartão 12x completo: PagBank operativo 8,49% líquido 3.440,41 pendente fora da coroa',
  card12[0].gateway === 'PagBank' && card12[0].net_amount === 3440.41 && card12[0].crown === false);
check('ranking sempre manual e não cobrável automático', [...pix, ...card1, ...card10].every(r => r.manual === true && r.chargeable === false));
check('kind por banco para abrir o fluxo manual', eq(pix.map(r => r.kind).sort(), ['nubank_link', 'pagbank_link', 'picpay_link']));

// ---------- Abrir o app do banco (Android intent; iOS instrução) ----------
const androidUA = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const iosUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
check('intent Android PagBank pelo pacote', bankAppOpenUrl('pagbank', androidUA).includes('package=br.com.uol.ps.myaccount'));
check('intent Android Nubank pelo pacote', bankAppOpenUrl('nubank', androidUA).includes('package=com.nu.production'));
check('intent Android PicPay pelo pacote', bankAppOpenUrl('picpay', androidUA).includes('package=com.picpay'));
check('iOS sem deep link inventado (instrução manual na tela)', bankAppOpenUrl('nubank', iosUA) === '' && bankAppOpenUrl('pagbank', iosUA) === '');
check('instrução clara por banco', Object.values(MANUAL_BANKS).every(b => b.instruction.includes('copie o link')));

// ---------- Colar link: validação por banco ----------
check('link PagBank válido', validateManualLink('https://pagbank.com.br/pagar/abc', 'pagbank').ok === true);
check('link Nubank válido', validateManualLink('https://nubank.com.br/pagar/abc', 'nubank').ok === true);
check('link PicPay válido', validateManualLink('https://picpay.com/pagar/abc', 'picpay').ok === true);
const wrongBank = validateManualLink('https://nubank.com.br/pagar/abc', 'pagbank');
check('link de outro banco recusado com nomes', wrongBank.ok === false && wrongBank.error.includes('Nubank') && wrongBank.error.includes('PagBank'));
check('http recusado em PT', validateManualLink('http://picpay.com/x', 'picpay').error.includes('https://'));
check('texto qualquer recusado nomeando o banco', validateManualLink('paga aqui', 'picpay').error.includes('PicPay'));
check('vazio pede o link do banco escolhido', validateManualLink('', 'pagbank').error.includes('PagBank'));
const unknownHost = validateManualLink('https://encurtador.exemplo/abc', 'nubank');
check('domínio desconhecido aceito com aviso visível', unknownHost.ok === true && !!unknownHost.warning && unknownHost.hostKnown === false);
check('javascript: recusado', validateManualLink('javascript:alert(1)', 'nubank').ok === false);

// ---------- Envio: canais e mensagem pronta ----------
const msg = manualCheckoutMessage({ clientName: 'Renata Alves', amountLabel: 'R$ 385,00', checkoutUrl: 'https://picpay.com/pagar/x', bankName: 'PicPay', methodLabel: 'Pix' });
check('mensagem WhatsApp com banco, forma, valor e link', msg.includes('Renata') && msg.includes('PicPay') && msg.includes('Pix') && msg.includes('https://picpay.com/pagar/x'));
check('mensagem padrão continua Nubank (compatível)', manualCheckoutMessage({ clientName: 'Ana', amountLabel: 'R$ 10,00', checkoutUrl: 'https://nubank.com.br/x' }).includes('Nubank'));
check('wa.me montado com a mensagem', whatsappLink('(11) 99999-0000', msg).startsWith('https://wa.me/5511999990000?text='));

// ---------- Confirmação manual e divergência (três bancos + dinheiro) ----------
for (const kind of ['pagbank_link', 'nubank_link', 'picpay_link']) {
  const exact = manualConfirmOutcome({ kind, charged: 385, received: 385 });
  const less = manualConfirmOutcome({ kind, charged: 385, received: 350 });
  const more = manualConfirmOutcome({ kind, charged: 385, received: 400 });
  check(kind + ': exato baixa', exact.settles === true && exact.state === 'exact');
  check(kind + ': a menos é divergência e não baixa', less.settles === false && less.diffAmount === -35);
  check(kind + ': a mais também é divergência', more.settles === false && more.diffAmount === 15);
}
const cash = manualConfirmOutcome({ kind: 'cash', charged: 385, received: 400 });
check('dinheiro continua com troco', cash.settles === true && cash.changeAmount === 15);

// ---------- Contrato de fonte: tela, API e canais ----------
const checkout = await readFile('master/runtime-real-checkout.js', 'utf8');
const pdv = await readFile('master/runtime-pdv-manual.js', 'utf8');
const api = await readFile('functions/api/manual-payments.js', 'utf8');
const payments = await readFile('functions/api/payments.js', 'utf8');
check('tela de cobrança só três bancos + dinheiro', checkout.includes("['PagBank','Nubank','PicPay']") && checkout.includes('data-manual-bank') && checkout.includes('data-pdv-manual="cash"'));
check('tela sem botão Asaas/Stripe e com aviso', !checkout.includes('data-gateway="Asaas"') && checkout.includes('Asaas e Stripe estão fora da cobrança por enquanto'));
check('tela Pix Nubank 0% em destaque dourado', checkout.includes('Pix 0% — sem taxa') && checkout.includes('#c9a227'));
check('parcelas 1x–12x na tela', checkout.includes('<option value="12">12x</option>') && checkout.includes('<option value="7">7x</option>'));
check('canais WhatsApp/app/ambos preservados, sem e-mail', checkout.includes('name="v52Channel"') && !/value="email"/.test(checkout));
check('fluxo do banco: abrir app, colar link, canais, confirmar', pdv.includes('Abrir o app do') && pdv.includes('Cole o link do') && pdv.includes('pdvChannelWhatsapp') && pdv.includes('pdvChannelApp') && pdv.includes('Confirmar que caiu no'));
check('instrução manual quando não abre o app', pdv.includes('manualmente') && pdv.includes('a comanda continua aberta aqui'));
check('divergência visível na tela do banco', pdv.includes('Divergência registrada') && pdv.includes('não foi baixada'));
check('api aceita os três kinds e grava banco/forma/taxa do cadastro', api.includes('isManualLinkKind(kind)') && api.includes('manualBankRanking(amount,chargeMethod,installments)') && api.includes('bank:spec.bank'));
check('api notifica app do cliente para qualquer banco manual', api.includes("isManualLinkKind(kind)&&channels.includes('app')") && api.includes("'payment_request'"));
check('api divergência registrada e baixar exige motivo', api.includes('recordDivergence') && api.includes('escreva o motivo'));
check('api nunca busca o link colado', !api.includes('fetch(checkoutUrl') && !api.includes('fetch(link'));
check('ranking da API é o dos bancos manuais', payments.includes('manualBankRanking(amount,method,installments)'));
check('Asaas/Stripe bloqueados na criação automática com erro em PT', payments.includes("está fora da cobrança por enquanto") && payments.includes("provider==='Asaas'||provider==='Stripe'"));
check('código automático antigo não apagado (histórico)', payments.includes('createAsaas') && payments.includes('createStripe') && payments.includes('createPagBank'));

// ---------- Front do banco manual em VM (helpers reais) ----------
const sandbox = { console, Intl, URL, setTimeout, clearTimeout, navigator: { userAgent: androidUA } };
sandbox.window = { views: {} };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(pdv, sandbox);
const H = sandbox.window.__edduManualBankHelpers;
check('helpers do front expostos', !!H && sandbox.window.EDDU_PDV_MANUAL_READY === true);
check('front intent Android PicPay', H.bankAppOpenUrl('picpay_link', androidUA).includes('package=com.picpay'));
check('front iOS sem intent inventado', H.bankAppOpenUrl('pagbank_link', iosUA) === '');
check('front recusa link de outro banco', H.validateLinkClient('https://picpay.com/x', 'nubank_link').ok === false);
check('front aceita link do banco certo', H.validateLinkClient('https://pagbank.com.br/x', 'pagbank_link').ok === true);
check('front mensagem com banco escolhido', H.checkoutMessage({ client: { name: 'Ana' }, amount: 100 }, 'https://pagbank.com.br/x', { kind: 'pagbank_link', method: 'pix', installments: 1 }).includes('PagBank'));

console.log(`\nsmoke-bancos-manuais: ${pass}/${pass + fail} passaram`);
if (fail) process.exit(1);
