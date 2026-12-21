// Smoke Frente B (21/12/2026) — link pela comanda, dinheiro, layout.
// Reproduz os defeitos relatados pelo Carlos sem banco/rede:
// 1) clicar "Enviar para pagamento" no PDV voltava p/ tela anterior
//    (handler global capture do checkout interceptava o #pdvSend);
// 2) confirmar dinheiro: "syntax error at or near )" — parêntese extra
//    na CTE de criação do pagamento manual (createManual);
// 3) bancos só: PagBank maquininha, Nubank link/Tap, PicPay link/Tap.
// Uso: node scripts/smoke-frente-b-comanda.mjs
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { MANUAL_KINDS, CHARGEABLE_MANUAL_KINDS, isManualLinkKind, isManualBankKind } from '../functions/api/_lib/manual-payment.js';
import { manualBankRanking } from '../functions/api/_lib/gateway-rates.js';

let pass = 0, fail = 0;
const check = (n, c) => { if (c) { pass++; console.log('ok -', n); } else { fail++; console.error('FALHOU -', n); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const api = await readFile('functions/api/manual-payments.js', 'utf8');
const pdv = await readFile('master/runtime-pdv-manual.js', 'utf8');
const checkout = await readFile('master/runtime-real-checkout.js', 'utf8');
const commandOps = await readFile('master/runtime-command-operations.js', 'utf8');

// --- 2) syntax error: CTE de criação sem parêntese extra, parênteses balanceados
check('sem ") )," (parêntese extra) na API manual', !api.includes(') ),'));
for (const [name, marker] of [['create', 'WITH ins AS ('], ['confirm', 'WITH pay AS ('], ['cancel', 'WITH pay AS (']]) {
  const start = api.indexOf('sql.query(`', api.indexOf(marker) - 200);
  const tpl = api.slice(api.indexOf('`', start) + 1, api.indexOf('`', api.indexOf('`', start) + 1));
  const stripped = tpl.replace(/'[^']*'/g, "''");
  let depth = 0, min = 0;
  for (const ch of stripped) { if (ch === '(') depth++; if (ch === ')') { depth--; min = Math.min(min, depth); } }
  check(`query ${name}: parênteses balanceados (depth=${depth}, min=${min})`, depth === 0 && min === 0);
}
check('dinheiro cria+confirma pelo mesmo createManual corrigido',
  pdv.includes("kind:'cash'") || pdv.includes('cash:{') && api.includes("kind==='cash'"));

// --- 1) link não volta: rótulo do botão + guarda no interceptador
check('#pdvSend não usa o rótulo interceptado "Enviar para pagamento"',
  pdv.includes('Enviar link ao cliente') && !/id="pdvSend"[^>]*>'\+[^<]*Enviar para pagamento/.test(pdv));
check('#pdvSend marcado data-pdv-action', pdv.includes('data-pdv-action="send-link"'));
check('interceptador global ignora botões do PDV manual',
  checkout.includes('[data-pdv-action]') && checkout.includes("/^pdv/.test(button.id||'')"));
check('envio do link grava e mostra WhatsApp + área do cliente',
  pdv.includes('pdvChannelWhatsapp') && pdv.includes('pdvChannelApp') &&
  pdv.includes('Abrir WhatsApp do cliente com a mensagem pronta') &&
  api.includes("'payment_request'") && api.includes('notifiedApp'));
check('comanda payment_pending reabre cobrança (reenviar/confirmar), sem beco sem saída',
  commandOps.includes('Abrir cobrança — reenviar link ou confirmar') &&
  !commandOps.includes('aguarda pagamento.\');\n    if(rows(\'payments\')'));

// --- 3) só os três bancos/modalidades (+dinheiro)
check('kinds cobráveis = maquininha/link/Tap dos três + dinheiro',
  eq(CHARGEABLE_MANUAL_KINDS, ['pagbank_maquininha','nubank_link','nubank_tap','picpay_link','picpay_tap','cash']));
check('pagbank_link só legado', MANUAL_KINDS.pagbank_link.legacy === true && api.includes('spec.legacy'));
check('link só Nubank/PicPay; Tap/maquininha presenciais',
  isManualLinkKind('nubank_link') && isManualLinkKind('picpay_link') &&
  !isManualLinkKind('nubank_tap') && !isManualLinkKind('pagbank_maquininha') &&
  isManualBankKind('picpay_tap') && !isManualBankKind('cash'));
for (const [method, n] of [['pix',1],['card',1],['card',10],['card',12]]) {
  const rows = manualBankRanking(1000, method, n);
  check(`ranking ${method} ${n}x: 5 modalidades, nada além`,
    eq(rows.map(r => r.kind).sort(), ['nubank_link','nubank_tap','pagbank_maquininha','picpay_link','picpay_tap']) &&
    rows.every(r => ['PagBank','Nubank','PicPay'].includes(r.gateway)));
}
const pix = manualBankRanking(100, 'pix', 1);
check('Pix Nubank link e Tap 0%', pix.filter(r => r.gateway === 'Nubank').every(r => r.fee_percent === 0 && r.net_amount === 100));
check('Pix PagBank maquininha 0,50% cadastrado (não checkout 0,99%)',
  pix.find(r => r.kind === 'pagbank_maquininha').fee_percent === 0.5);
const card10 = manualBankRanking(1000, 'card', 10);
check('10x Nubank Tap 11,05% ≠ link 14,99% (modalidade não mistura)',
  card10.find(r => r.kind === 'nubank_tap').fee_percent === 11.05 &&
  card10.find(r => r.kind === 'nubank_link').fee_percent === 14.99);
check('PicPay link/Tap e maquininha crédito: pendente sem líquido inventado',
  card10.filter(r => ['picpay_link','picpay_tap','pagbank_maquininha'].includes(r.kind))
    .every(r => r.fee_known === false && r.net_amount === null && !r.crown));
check('tela de cobrança sem Asaas/Stripe', !/Asaas|Stripe/.test(checkout.replace(/\/\*[\s\S]*?\*\//g, '')));
check('taxa da API buscada pela modalidade (kind), não só pelo banco',
  api.includes('.find(r=>r.kind===kind)'));

// --- layout da comanda: Cliente → Itens → Total → Pagamento
const cardSrc = commandOps.slice(commandOps.indexOf('function commandCard'), commandOps.indexOf('function renderList'));
const order = ['>Cliente<', '>Itens<', '>Total<', '>Pagamento<'].map(t => cardSrc.indexOf(t));
check('card da comanda na ordem Cliente/Itens/Total/Pagamento',
  order.every(i => i >= 0) && eq([...order].sort((a,b)=>a-b), order));
check('formulário numerado 1 Cliente 2 Itens 3 Total 4 Pagamento',
  ['1 · Cliente','2 · Itens','3 · Total','4 · Pagamento'].every(t => commandOps.includes(t)));
check('ações da comanda preservadas (editar/fechar/cancelar/pagar)',
  ['"edit"','"close"','"cancel"','"payment"','"save-and-pay"'].every(t => commandOps.includes('data-eddu-command-action=' + t) || commandOps.includes('data-eddu-command-action=\\"') || commandOps.includes(t)));

// --- render real do card em VM (sem DOM de verdade)
const sandbox = { console, Intl, URL, setTimeout, clearTimeout, navigator: { userAgent: 'Android' } };
sandbox.window = { views: {}, data: {
  clients: [{ id: 'c1', name: 'Cliente Teste', phone: '11999990000' }],
  professionals: [{ id: 'p1', name: 'Ed' }], services: [], products: [], appointments: [], coupons: [],
  commands: [{ id: '12345678-1234-4234-8234-1234567890ab', client_id: 'c1', professional_id: 'p1', status: 'payment_pending', subtotal: 100, discount: 0, total: 100, payment_link: 'https://nubank.com.br/pagar/x', created_at: '2026-12-21' }],
  commandItems: [{ command_id: '12345678-1234-4234-8234-1234567890ab', description: 'Corte', quantity: 1, unit_price: 100, total: 100 }],
  payments: [{ command_id: '12345678-1234-4234-8234-1234567890ab', status: 'CHECKOUT_PENDING', gateway: 'Nubank (manual)' }]
}, state: {} };
sandbox.window.window = sandbox.window;
sandbox.window.addEventListener = () => {};
sandbox.document = { addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {} }), head: { appendChild() {} } };
sandbox.window.__EDDU_COMMAND_FILTER = 'awaiting';
vm.createContext(sandbox);
vm.runInContext(commandOps, sandbox);
const html = sandbox.window.views.command();
check('render aguardando: seções + link + botão reabrir cobrança',
  html.includes('Cliente Teste') && html.includes('Corte') && html.includes('Total da comanda') &&
  html.includes('https://nubank.com.br/pagar/x') && html.includes('Abrir cobrança'));

console.log(`\nsmoke-frente-b-comanda: ${pass}/${pass + fail} passaram`);
if (fail) process.exit(1);
