// Smoke test do cadastro oficial de taxas (dez/2026).
// Uso: node scripts/smoke-taxas.mjs
// Verifica: registro único backend × front-end idênticos, matemática do
// ranking com valores conhecidos, PIX Asaas fora, PIX Nubank 0%, PicPay não
// cobrável, faixas/conflitos como pendentes (nunca estimados).
// Não toca em Neon, Drive ou gateway.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import vm from 'node:vm';
import {
  GATEWAY_RATES_REGISTRY,
  operativeRate,
  onlineChargeableGateways,
  manualAlternatives,
  simulationOptions
} from '../functions/api/_lib/gateway-rates.js';

const root = process.cwd();
let pass = 0, fail = 0;
const check = (label, ok) => {
  if (ok) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('  FALHOU  ' + label); }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Registro: completude da tabela consolidada ----------
const byModality = (g, m) => GATEWAY_RATES_REGISTRY.filter(e => e.gateway === g && e.modality === m);
check('Registro: 71 tarifas cadastradas', GATEWAY_RATES_REGISTRY.length === 71);
check('PagBank maquininha por bandeira (16)', byModality('PagBank', 'maquininha').length === 16);
check('PagBank Tap On (4, faixas como faixas)', byModality('PagBank', 'tap').length === 4);
check('Asaas Tap (4)', byModality('Asaas', 'tap').length === 4);
check('Nubank NuTap parcela a parcela 1x–12x + débito + Pix (14)', byModality('Nubank', 'tap').length === 14);
check('Nubank Link parcela a parcela 1x–12x + Pix + boleto (14)', byModality('Nubank', 'link').length === 14);
check('PicPay Checkout por prazo + prints + Tap sem tabela (6)', byModality('PicPay', 'checkout').length === 5 && byModality('PicPay', 'tap').length === 1);
check('Nenhuma maquininha PicPay', byModality('PicPay', 'maquininha').length === 0);
check('IDs únicos', new Set(GATEWAY_RATES_REGISTRY.map(e => e.id)).size === GATEWAY_RATES_REGISTRY.length);
check('Toda tarifa tem fonte e status', GATEWAY_RATES_REGISTRY.every(e => e.source && ['confirmada', 'pendente'].includes(e.status)));

// ---------- Decisões do Carlos ----------
check('PIX Nubank 0% (NuTap e Link)', GATEWAY_RATES_REGISTRY.filter(e => e.gateway === 'Nubank' && e.type === 'pix').every(e => e.percent === 0));
check('PIX Asaas nunca cobrável nem operativo', GATEWAY_RATES_REGISTRY.filter(e => e.gateway === 'Asaas' && e.type === 'pix').every(e => !e.chargeable && !e.operative));
check('onlineChargeableGateways pix = só PagBank', eq(onlineChargeableGateways('pix', 1), ['PagBank']));
check('onlineChargeableGateways cartão 1x = PagBank/Asaas/Stripe', eq(onlineChargeableGateways('card', 1), ['PagBank', 'Asaas', 'Stripe']));
check('onlineChargeableGateways cartão 12x = PagBank/Asaas', eq(onlineChargeableGateways('card', 12), ['PagBank', 'Asaas']));
check('onlineChargeableGateways cartão 6x = nenhum (sem taxa online verificada)', eq(onlineChargeableGateways('card', 6), []));
check('operativeRate Asaas Pix = null', operativeRate('Asaas', 'pix', 1) === null);
check('operativeRate PagBank Pix = 0,99%', operativeRate('PagBank', 'pix', 1)?.percent === 0.99);
check('PicPay nunca cobrável', GATEWAY_RATES_REGISTRY.filter(e => e.gateway === 'PicPay').every(e => !e.chargeable && !e.operative));
check('Manual nunca cobrável automático', GATEWAY_RATES_REGISTRY.filter(e => e.manual).every(e => !e.chargeable));

// ---------- Matemática conhecida ----------
// R$ 100 cartão 1x: operativas online 2,99% => líquido R$ 97,01 no topo.
const sim100 = simulationOptions(100, 'card', 1);
check('Simulação R$100 1x: maior líquido R$ 97,01', sim100.ranked[0]?.net_amount === 97.01);
check('Simulação R$100 1x: ordenado por líquido desc', sim100.ranked.every((x, i, a) => i === 0 || a[i - 1].net_amount >= x.net_amount));
check('Simulação R$100 1x: NuTap 3,09% líquido R$ 96,91', sim100.ranked.some(x => x.id === 'nubank-nutap-credit-1' && x.net_amount === 96.91));
check('Simulação R$100 1x: Link Nubank 3,99% líquido R$ 96,01', sim100.ranked.some(x => x.id === 'nubank-link-credit-1' && x.net_amount === 96.01));
check('Simulação R$100 1x: Stripe consolidada 3,99% só como pendente', sim100.pending.some(x => x.id === 'stripe-checkout-credit-1-consolidada') && !sim100.ranked.some(x => x.id === 'stripe-checkout-credit-1-consolidada'));
// Tabela 1x exata conferida contra o cadastro (reverificação 14/12: a tela
// deve mostrar exatamente estes percentuais/líquidos, sem acréscimo oculto).
check('Simulação R$100 1x: tabela exata do cadastro (id, %, líquido)',
  eq(sim100.ranked.map(x => [x.id, x.percent, x.net_amount]), [
    ['pagbank-checkout-credit-1-operativa', 2.99, 97.01],
    ['pagbank-tap-credit-1', 2.99, 97.01],
    ['asaas-tap-credit-1', 2.99, 97.01],
    ['asaas-checkout-credit-1-operativa', 2.99, 97.01],
    ['stripe-checkout-credit-1-operativa', 2.99, 97.01],
    ['nubank-nutap-credit-1', 3.09, 96.91],
    ['nubank-link-credit-1', 3.99, 96.01]
  ]));
check('Simulação R$100 1x: nenhum 3,49%/4,69% ranqueado (valores fora do cadastro)',
  !sim100.ranked.some(x => x.percent === 3.49 || x.percent === 4.69));
// Nubank NuTap 10x = 11,05% (print do Carlos): R$ 1.000 => taxa R$ 110,50, líquido R$ 889,50.
const sim10 = simulationOptions(1000, 'card', 10);
const nutap10 = sim10.ranked.find(x => x.id === 'nubank-nutap-credit-10');
check('NuTap 10x 11,05%: taxa R$ 110,50 / líquido R$ 889,50', nutap10?.fee_amount === 110.50 && nutap10?.net_amount === 889.50);
check('Simulação 10x: PicPay só pendente (conflito registrado)', sim10.pending.some(x => x.gateway === 'PicPay') && !sim10.ranked.some(x => x.gateway === 'PicPay'));
check('Simulação 10x: nenhum online ranqueado (sem taxa online 10x verificada)', sim10.ranked.every(x => x.manual));
// Pix: Nubank 0% no topo, Asaas ausente de ranked e pending.
const simPix = simulationOptions(250, 'pix', 1);
check('Simulação Pix: Nubank 0% líquido integral no topo', simPix.ranked[0]?.gateway === 'Nubank' && simPix.ranked[0]?.net_amount === 250);
check('Simulação Pix: Asaas ausente', ![...simPix.ranked, ...simPix.pending].some(x => x.gateway === 'Asaas'));
check('Simulação Pix: PagBank checkout operativo 0,99% líquido R$ 247,52', simPix.ranked.some(x => x.id === 'pagbank-checkout-pix-operativa' && x.net_amount === 247.52));
// Faixas e acréscimo: pendentes, sem líquido inventado.
const sim4 = simulationOptions(500, 'card', 4);
check('Tap On 4x (faixa 4,98–7,80) pendente sem líquido', sim4.pending.some(x => x.id === 'pagbank-tap-credit-2-6' && x.net_amount === null) && !sim4.ranked.some(x => x.id === 'pagbank-tap-credit-2-6'));
check('Maquininha Visa 4x (2,09% + 1,69%/mês) pendente sem líquido inventado', sim4.pending.some(x => x.id === 'pagbank-maquininha-credit-visa-2-6' && x.net_amount === null));
check('Asaas Tap 4x (faixa 3,49%) pendente, fora do ranking e sem líquido', sim4.pending.some(x => x.id === 'asaas-tap-credit-2-6' && x.net_amount === null && x.status === 'pendente') && !sim4.ranked.some(x => x.id === 'asaas-tap-credit-2-6'));
// Conferência 13/12: faixa não coroa — 10x completo, NuTap vence com R$ 3.344,16.
const conf10 = simulationOptions(3759.60, 'card', 10);
check('Conferência 10x completo: NuTap coroa com líquido R$ 3.344,16', conf10.ranked[0]?.id === 'nubank-nutap-credit-10' && conf10.ranked[0]?.net_amount === 3344.16);
check('Conferência 10x completo: Asaas Tap faixa pendente (não R$ 3.609,59 no ranking)', conf10.pending.some(x => x.id === 'asaas-tap-credit-7-12') && !conf10.ranked.some(x => x.gateway === 'Asaas'));
check('Conferência NuTap completo 1x/6x/12x líquidos', [1,6,12].every(n => simulationOptions(3759.60,'card',n).ranked.find(x=>x.id==='nubank-nutap-credit-'+n)?.net_amount === {1:3643.43,6:3451.69,12:3294.16}[n]));
check('Conferência Link completo 10x líquido R$ 3.196,04', simulationOptions(3759.60,'card',10).ranked.find(x=>x.id==='nubank-link-credit-10')?.net_amount === 3196.04);
check('Conferência NuTap intermediário 10x R$ 3.014,96 / inicial 10x R$ 1.369,39',
  simulationOptions(3389.50,'card',10).ranked.find(x=>x.id==='nubank-nutap-credit-10')?.net_amount === 3014.96 &&
  simulationOptions(1539.50,'card',10).ranked.find(x=>x.id==='nubank-nutap-credit-10')?.net_amount === 1369.39);
// Alternativas manuais do ranking do checkout.
const manualPix = manualAlternatives(100, 'pix', 1);
check('Alternativas manuais Pix: Nubank 0% primeiro, todas manuais', manualPix[0]?.gateway === 'Nubank' && manualPix.every(x => x.manual && !x.chargeable));

// ---------- Front-end: mesma fonte, mesmo comportamento ----------
const frontSrc = await readFile(resolve(root, 'master/runtime-gateway-rates.js'), 'utf8');
const sandbox = { window: { views: {} }, console };
vm.createContext(sandbox);
vm.runInContext(frontSrc, sandbox);
const front = sandbox.window.EDDU_GATEWAY_RATES;
check('Front: registro carregado (EDDU_GATEWAY_RATES)', !!front && sandbox.window.EDDU_GATEWAY_RATES_READY === true);
check('Front × backend: dados idênticos', eq(front.registry, GATEWAY_RATES_REGISTRY));
for (const [amount, method, inst] of [[100, 'card', 1], [1000, 'card', 10], [250, 'pix', 1], [500, 'debit', 1], [828, 'card', 12]]) {
  check(`Front × backend: simulationOptions(${amount},${method},${inst}) idêntico`,
    eq(front.simulationOptions(amount, method, inst), simulationOptions(amount, method, inst)));
}
check('Front: views.gatewayRanking registrada (sem valores fictícios)', typeof sandbox.window.views.gatewayRanking === 'function'
  && !sandbox.window.views.gatewayRanking().includes('115,80'));
// Rótulos da tela = cadastro, sem acréscimo escondido (reverificação 14/12).
const frontLabel = id => front.percentLabel(front.registry.find(e => e.id === id));
check('Front: rótulos 1x Asaas Tap/NuTap/Link = 2,99%/3,09%/3,99%',
  frontLabel('asaas-tap-credit-1') === '2,99%'
  && frontLabel('nubank-nutap-credit-1') === '3,09%'
  && frontLabel('nubank-link-credit-1') === '3,99%');

console.log(`\nSmoke taxas: ${pass} ok, ${fail} falhas`);
if (fail) process.exit(1);
