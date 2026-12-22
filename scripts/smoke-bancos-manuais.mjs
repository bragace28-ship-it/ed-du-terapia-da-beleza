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
check('kinds: PagBank maquininha, Nubank/PicPay link+Tap, dinheiro (+legado pagbank_link)', eq(Object.keys(MANUAL_KINDS).sort(), ['cash','nubank_link','nubank_tap','pagbank_link','pagbank_maquininha','picpay_link','picpay_tap']));
check('gateway manual honesto (sem fingir integração)',
  MANUAL_KINDS.pagbank_link.gateway === 'PagBank (manual)' &&
  MANUAL_KINDS.nubank_link.gateway === 'Nubank (manual)' &&
  MANUAL_KINDS.picpay_link.gateway === 'PicPay (manual)' &&
  MANUAL_KINDS.cash.gateway === 'Dinheiro (manual)');
check('isManualLinkKind só link Nubank/PicPay', isManualLinkKind('nubank_link') && isManualLinkKind('picpay_link') && !isManualLinkKind('nubank_tap') && !isManualLinkKind('pagbank_maquininha') && !isManualLinkKind('cash') && !isManualLinkKind('asaas'));

// ---------- Ranking só três, maior líquido, cores, coroa ----------
const pix = manualBankRanking(100, 'pix', 1);
check('ranking Pix: 5 modalidades dos três bancos, sem Asaas/Stripe/PagBank link',
  pix.length === 5 && eq(pix.map(r => r.kind).sort(), ['nubank_link','nubank_tap','pagbank_maquininha','picpay_link','picpay_tap']));
check('Pix Nubank link 0% coroa com líquido integral', pix[0].kind === 'nubank_link' && pix[0].fee_percent === 0 && pix[0].net_amount === 100 && pix[0].crown === true && pix[0].color_position === 1 && pix[0].pix_zero === true);
check('Pix PagBank maquininha 0,50% cadastrado', pix.find(r=>r.kind==='pagbank_maquininha').fee_percent === 0.5 && pix.find(r=>r.kind==='pagbank_maquininha').net_amount === 99.5);
check('Pix PicPay link/Tap taxa pendente sem líquido inventado', pix.filter(r=>r.gateway==='PicPay').every(r=>r.fee_known===false&&r.net_amount===null&&r.crown===false));
const card1 = manualBankRanking(100, 'card', 1);
check('cartão 1x ordenado pelo maior líquido (Nubank Tap 96,91 > link 96,01)',
  card1[0].kind === 'nubank_tap' && card1[0].net_amount === 96.91 && card1[1].kind === 'nubank_link' && card1[1].net_amount === 96.01);
check('cartão 1x: coroa só taxa confirmada no topo', card1[0].crown === true && card1[0].color_position === 1);
check('cartão 1x PicPay/maquininha pendente sem líquido', card1.filter(r=>['picpay_link','picpay_tap','pagbank_maquininha'].includes(r.kind)).every(r=>r.fee_known===false));
const card10 = manualBankRanking(1000, 'card', 10);
check('cartão 10x: Nubank Tap 11,05% coroa (889,50); link 14,99% (850,10)',
  card10[0].kind === 'nubank_tap' && card10[0].net_amount === 889.5 && card10[0].crown === true &&
  card10.find(r=>r.kind==='nubank_link').net_amount === 850.1);
check('cartão 10x: PagBank maquininha pendente sem líquido inventado', card10.find(r => r.kind === 'pagbank_maquininha').fee_known === false);
const card12 = manualBankRanking(3759.60, 'card', 12);
check('cartão 12x: sem taxa de checkout misturada (PagBank maquininha pendente)',
  card12.find(r=>r.kind==='pagbank_maquininha').fee_known === false);
check('ranking sempre manual e não cobrável automático', [...pix, ...card1, ...card10].every(r => r.manual === true && r.chargeable === false));
check('kind por modalidade para abrir o fluxo manual', eq(pix.map(r => r.kind).sort(), ['nubank_link','nubank_tap','pagbank_maquininha','picpay_link','picpay_tap']));

// ---------- Abrir o app do banco (Android intent; iOS instrução) ----------
const androidUA = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const iosUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
check('intent Android PagBank pelo pacote', bankAppOpenUrl('pagbank', androidUA).includes('package=br.com.uol.ps.myaccount'));
check('intent Android Nubank pelo pacote', bankAppOpenUrl('nubank', androidUA).includes('package=com.nu.production'));
check('intent Android PicPay pelo pacote', bankAppOpenUrl('picpay', androidUA).includes('package=com.picpay'));
check('iOS sem deep link inventado (instrução manual na tela)', bankAppOpenUrl('nubank', iosUA) === '' && bankAppOpenUrl('pagbank', iosUA) === '');
check('instrução clara por banco (link copia)', MANUAL_BANKS.nubank.instruction.includes('copie o link') && MANUAL_BANKS.picpay.instruction.includes('copie o link'));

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
for (const kind of ['pagbank_maquininha','nubank_link','nubank_tap','picpay_link','picpay_tap']) {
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
check('tela de cobrança sem Asaas/Stripe', !checkout.includes('data-gateway="Asaas"') && !checkout.includes('Asaas e Stripe'));
check('tela Pix Nubank 0% em destaque dourado', checkout.includes('Pix 0% — sem taxa') && checkout.includes('#c9a227'));
check('parcelas até Nx na tela', checkout.includes('<option value="12">Até 12x</option>') && checkout.includes('<option value="7">Até 7x</option>'));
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

check('casts explícitos nos parâmetros jsonb (erro $12 Zulmira 22/12)', api.includes("'kind',$12::text") && api.includes("'idempotency_key',$7::text") && api.includes('COALESCE($9::numeric,0)') && api.includes('$14::boolean') && payments.includes("'idempotency_key',$8::text"));
check('nenhum parâmetro sem cast dentro de jsonb_build_object', !/jsonb_build_object\([^)]*,\$\d+[,)]/.test(api) && !/jsonb_build_object\([^)]*,\$\d+[,)]/.test(payments));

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

// até Nx (Carlos 22/12): link é teto, cliente escolhe
const pdvSrc=await import('node:fs').then(m=>m.readFileSync(new URL('../master/runtime-pdv-manual.js',import.meta.url),'utf8'));
console.log(pdvSrc.includes('em até ')&&pdvSrc.includes('Cliente pode pagar em até')?'PASS link até Nx':'FAIL link até Nx');
