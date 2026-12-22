/* ED & DU — Registro único oficial de taxas de gateway (Smart Gateway).
 *
 * Fonte única de verdade consumida pelo backend (functions/api/payments.js)
 * e pelo front-end (master/runtime-gateway-rates.js, gerado a partir daqui
 * por scripts/gen-gateway-rates.mjs — não editar a cópia do front à mão).
 *
 * Origem dos valores:
 *  - 'tabela-consolidada-20261213': tabela que o Carlos recuperou dos prints
 *    e enviou em 13/12/2026 (maquininha, Tap, NuTap, Link, PicPay por prazo).
 *  - 'codigo-operativo-anterior': taxas que já estavam no código e seguem
 *    sendo a estimativa operativa do checkout online até validação —
 *    divergem da tabela consolidada e por isso ficam 'pendente'.
 *  - 'print-anterior': valores de prints anteriores (PicPay 10x), em conflito
 *    com a tabela consolidada — registrados, nunca fundidos sem confirmar.
 *
 * Regras (decisões do Carlos, 13/12/2026):
 *  - Não misturar modalidades: maquininha ≠ Tap ≠ Checkout ≠ Link.
 *  - PIX Nubank = 0%. PIX Asaas NÃO é opção de cobrança no aplicativo.
 *  - PicPay Checkout ≠ PicPay Tap; não existe maquininha PicPay.
 *  - Taxa incompleta ou conflitante = status 'pendente'; nunca estimar,
 *    interpolar ou substituir silenciosamente a taxa operativa.
 *  - Modalidade manual (maquininha/Tap/NuTap/Link) é confirmação na mão:
 *    manual=true e chargeable=false — o app não finge confirmação automática.
 *  - chargeable=true somente para o checkout online já homologado no fluxo
 *    atual (PagBank Pix/cartão, Asaas cartão, Stripe cartão 1x).
 *
 * Campos de cada tarifa:
 *  id, gateway, modality ('checkout'|'maquininha'|'tap'|'link'),
 *  brand (null quando não se aplica), type ('pix'|'debit'|'credit'|'boleto'),
 *  installments (número, {min,max} para faixa, ou null quando não especificado),
 *  percent (número, {min,max} quando só há faixa, ou null quando desconhecido),
 *  fixed (tarifa fixa em R$ ou null), monthlySurchargePercent (acréscimo de
 *  parcelamento ao mês ou null), settlement (prazo de recebimento),
 *  source, status ('confirmada'|'pendente'), manual, chargeable, operative
 *  (true = taxa usada hoje na estimativa do checkout online), note.
 */

export const GATEWAY_RATES_META = {
  version: '2026-12-13',
  description: 'Cadastro oficial de taxas — tabela consolidada do Carlos (13/12/2026) + taxas operativas anteriores marcadas como pendentes de validação.'
};

const T = 'tabela-consolidada-20261213';
const C = 'codigo-operativo-anterior';
const P = 'print-anterior';

export const GATEWAY_RATES_REGISTRY = [
  /* ================= PagBank — Maquininha (manual) ================= */
  {id:'pagbank-maquininha-pix',gateway:'PagBank',modality:'maquininha',brand:null,type:'pix',installments:null,percent:0.50,fixed:null,monthlySurchargePercent:null,settlement:'na hora',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Cartões pré-pagos: D+2.'},
  {id:'pagbank-maquininha-debit-visa-master',gateway:'PagBank',modality:'maquininha',brand:'Visa/Mastercard',type:'debit',installments:null,percent:1.09,fixed:null,monthlySurchargePercent:null,settlement:'na hora',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Cartões pré-pagos: D+2.'},
  {id:'pagbank-maquininha-debit-outras',gateway:'PagBank',modality:'maquininha',brand:'outras bandeiras',type:'debit',installments:null,percent:1.75,fixed:null,monthlySurchargePercent:null,settlement:'na hora',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Cartões pré-pagos: D+2.'},
  {id:'pagbank-maquininha-debit-geral',gateway:'PagBank',modality:'maquininha',brand:null,type:'debit',installments:null,percent:2.39,fixed:null,monthlySurchargePercent:null,settlement:'D+1',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Condição geral de débito. Cartões pré-pagos: D+2.'},
  {id:'pagbank-maquininha-credit-visa-1',gateway:'PagBank',modality:'maquininha',brand:'Visa',type:'credit',installments:1,percent:3.15,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-visa-2-6',gateway:'PagBank',modality:'maquininha',brand:'Visa',type:'credit',installments:{min:2,max:6},percent:2.09,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-visa-7-12',gateway:'PagBank',modality:'maquininha',brand:'Visa',type:'credit',installments:{min:7,max:12},percent:2.49,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-master-1',gateway:'PagBank',modality:'maquininha',brand:'Mastercard',type:'credit',installments:1,percent:3.16,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-master-2-6',gateway:'PagBank',modality:'maquininha',brand:'Mastercard',type:'credit',installments:{min:2,max:6},percent:2.09,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-master-7-12',gateway:'PagBank',modality:'maquininha',brand:'Mastercard',type:'credit',installments:{min:7,max:12},percent:2.49,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-elo-1',gateway:'PagBank',modality:'maquininha',brand:'Elo',type:'credit',installments:1,percent:3.19,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-elo-2-18',gateway:'PagBank',modality:'maquininha',brand:'Elo',type:'credit',installments:{min:2,max:18},percent:3.79,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-outras-1',gateway:'PagBank',modality:'maquininha',brand:'outras bandeiras',type:'credit',installments:1,percent:3.99,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-outras-2-6',gateway:'PagBank',modality:'maquininha',brand:'outras bandeiras',type:'credit',installments:{min:2,max:6},percent:3.50,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-outras-7-18',gateway:'PagBank',modality:'maquininha',brand:'outras bandeiras',type:'credit',installments:{min:7,max:18},percent:3.99,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},
  {id:'pagbank-maquininha-credit-aura-13-18',gateway:'PagBank',modality:'maquininha',brand:'Aura/Brasilcard/Verocard',type:'credit',installments:{min:13,max:18},percent:2.99,fixed:null,monthlySurchargePercent:1.69,settlement:'conforme plano',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Acréscimo de parcelamento de 1,69% ao mês registrado à parte; regra de aplicação no líquido pendente de validação.'},

  /* ================= PagBank — Checkout online ================= */
  {id:'pagbank-checkout-credit-consolidada',gateway:'PagBank',modality:'checkout',brand:null,type:'credit',installments:null,percent:4.99,fixed:0.40,monthlySurchargePercent:null,settlement:'D+14',source:T,status:'pendente',manual:false,chargeable:false,operative:false,note:'Tabela consolidada sem faixas de parcela; diverge da taxa operativa do código. Não substitui a operativa sem validação no painel/contrato.'},
  {id:'pagbank-checkout-debit-consolidada',gateway:'PagBank',modality:'checkout',brand:null,type:'debit',installments:null,percent:2.39,fixed:null,monthlySurchargePercent:null,settlement:'D+1',source:T,status:'pendente',manual:false,chargeable:false,operative:false,note:'Débito online não está habilitado no fluxo atual do aplicativo.'},
  {id:'pagbank-checkout-pix-operativa',gateway:'PagBank',modality:'checkout',brand:null,type:'pix',installments:null,percent:0.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:true,operative:true,note:'Taxa operativa atual do código. A tabela consolidada não traz Pix de Checkout PagBank; tabela pública localizada em 06/12/2026 indica 1,89%. Validar no painel.'},
  {id:'pagbank-checkout-credit-1-operativa',gateway:'PagBank',modality:'checkout',brand:null,type:'credit',installments:1,percent:2.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:true,operative:true,note:'Taxa operativa atual do código; diverge da consolidada (4,99% + R$ 0,40, D+14). Validar no painel antes de trocar.'},
  {id:'pagbank-checkout-credit-12-operativa',gateway:'PagBank',modality:'checkout',brand:null,type:'credit',installments:12,percent:8.49,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:true,operative:true,note:'Taxa operativa atual do código; a tabela consolidada não traz faixa de parcelamento do Checkout. Validar no painel.'},
  {id:'pagbank-checkout-credit-24-operativa',gateway:'PagBank',modality:'checkout',brand:null,type:'credit',installments:24,percent:14.49,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:false,operative:false,note:'Registrada no código anterior, mas o checkout online não libera 24x hoje (limite 12x).'},

  /* ================= PagBank — Tap On (manual) ================= */
  {id:'pagbank-tap-debit',gateway:'PagBank',modality:'tap',brand:null,type:'debit',installments:null,percent:0.84,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Tap On no celular do salão; confirmação manual.'},
  {id:'pagbank-tap-credit-1',gateway:'PagBank',modality:'tap',brand:null,type:'credit',installments:1,percent:2.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Tap On no celular do salão; confirmação manual.'},
  {id:'pagbank-tap-credit-2-6',gateway:'PagBank',modality:'tap',brand:null,type:'credit',installments:{min:2,max:6},percent:{min:4.98,max:7.80},fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'pendente',manual:true,chargeable:false,operative:false,note:'Só a faixa foi recuperada; taxa parcela a parcela pendente — não interpolar.'},
  {id:'pagbank-tap-credit-7-12',gateway:'PagBank',modality:'tap',brand:null,type:'credit',installments:{min:7,max:12},percent:{min:8.60,max:11.95},fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'pendente',manual:true,chargeable:false,operative:false,note:'Só a faixa foi recuperada; taxa parcela a parcela pendente — não interpolar.'},

  /* ================= Asaas — Tap (manual) ================= */
  {id:'asaas-tap-debit',gateway:'Asaas',modality:'tap',brand:null,type:'debit',installments:null,percent:1.25,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Tap no celular do salão; confirmação manual.'},
  {id:'asaas-tap-credit-1',gateway:'Asaas',modality:'tap',brand:null,type:'credit',installments:1,percent:2.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Tap no celular do salão; confirmação manual.'},
  {id:'asaas-tap-credit-2-6',gateway:'Asaas',modality:'tap',brand:null,type:'credit',installments:{min:2,max:6},percent:3.49,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'pendente',manual:true,chargeable:false,operative:false,note:'Faixa 2x–6x da tabela consolidada. Faixa assim costuma ser só a base, sem acréscimo de parcelamento (o PagBank Maquininha traz 1,69%/mês separado); fora da coroa do ranking até confirmar no painel se já inclui o parcelamento.'},
  {id:'asaas-tap-credit-7-12',gateway:'Asaas',modality:'tap',brand:null,type:'credit',installments:{min:7,max:12},percent:3.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'pendente',manual:true,chargeable:false,operative:false,note:'Faixa 7x–12x da tabela consolidada. Faixa assim costuma ser só a base, sem acréscimo de parcelamento; tratada como custo total coroaria o ranking parcelado (10x completo: R$ 3.609,59 × R$ 3.344,16 do NuTap). Fora da coroa até validar no painel.'},

  /* ================= Asaas — Checkout online ================= */
  {id:'asaas-checkout-pix-nao-utilizar',gateway:'Asaas',modality:'checkout',brand:null,type:'pix',installments:null,percent:0.89,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:false,operative:false,note:'PIX Asaas NÃO será utilizado no aplicativo (decisão do Carlos, 13/12/2026). Registrado só como histórico; nunca é opção de cobrança.'},
  {id:'asaas-checkout-credit-1-operativa',gateway:'Asaas',modality:'checkout',brand:null,type:'credit',installments:1,percent:2.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:true,operative:true,note:'Taxa operativa atual do código. Asaas online não consta na tabela consolidada (só Tap); simulação anterior usou 3,99% + R$ 0,49. Validar na conta.'},
  {id:'asaas-checkout-credit-12-operativa',gateway:'Asaas',modality:'checkout',brand:null,type:'credit',installments:12,percent:6.29,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:true,operative:true,note:'Taxa operativa atual do código. Asaas online não consta na tabela consolidada (só Tap). Validar na conta.'},
  {id:'asaas-checkout-credit-24-operativa',gateway:'Asaas',modality:'checkout',brand:null,type:'credit',installments:24,percent:9.89,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:false,operative:false,note:'Registrada no código anterior, mas o checkout online não libera 24x hoje (limite 12x).'},

  /* ================= Nubank PJ — NuTap (manual) ================= */
  {id:'nubank-nutap-pix',gateway:'Nubank',modality:'tap',brand:null,type:'pix',installments:null,percent:0,fixed:0,monthlySurchargePercent:null,settlement:'até 1 hora',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'PIX Nubank gratuito (decisão do Carlos). Confirmação manual.'},
  {id:'nubank-nutap-debit',gateway:'Nubank',modality:'tap',brand:null,type:'debit',installments:null,percent:0.89,fixed:null,monthlySurchargePercent:null,settlement:'até 1 hora',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'NuTap dentro do app do Nubank; confirmação manual.'},
  ...[[1,3.09],[2,5.79],[3,6.09],[4,7.99],[5,8.09],[6,8.19],[7,9.49],[8,9.68],[9,10.37],[10,11.05],[11,12.27],[12,12.38]].map(([n,p])=>({id:'nubank-nutap-credit-'+n,gateway:'Nubank',modality:'tap',brand:null,type:'credit',installments:n,percent:p,fixed:null,monthlySurchargePercent:null,settlement:'até 1 hora',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'NuTap dentro do app do Nubank; confirmação manual.'})),

  /* ================= Nubank PJ — Link de pagamento (manual) ================= */
  {id:'nubank-link-pix',gateway:'Nubank',modality:'link',brand:null,type:'pix',installments:null,percent:0,fixed:0,monthlySurchargePercent:null,settlement:'D+1 útil',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'PIX Nubank gratuito (decisão do Carlos). Link gerado no Nubank e colado no app; confirmação manual.'},
  {id:'nubank-link-boleto',gateway:'Nubank',modality:'link',brand:null,type:'boleto',installments:null,percent:0,fixed:0,monthlySurchargePercent:null,settlement:'D+1 útil',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Boleto pelo link Nubank; confirmação manual.'},
  ...[[1,3.99],[2,5.99],[3,6.99],[4,7.89],[5,8.79],[6,9.59],[7,10.49],[8,11.49],[9,13.99],[10,14.99],[11,15.79],[12,16.49]].map(([n,p])=>({id:'nubank-link-credit-'+n,gateway:'Nubank',modality:'link',brand:null,type:'credit',installments:n,percent:p,fixed:null,monthlySurchargePercent:null,settlement:'D+1 útil',source:T,status:'confirmada',manual:true,chargeable:false,operative:false,note:'Link gerado no Nubank e colado no app; confirmação manual.'})),

  /* ================= PicPay — Checkout / E-commerce (pendente, não cobrável) ================= */
  {id:'picpay-checkout-d1',gateway:'PicPay',modality:'checkout',brand:'Visa/Mastercard/Elo/Amex/Hipercard',type:'credit',installments:{min:1,max:12},percent:5.19,fixed:null,monthlySurchargePercent:null,settlement:'D+1',source:T,status:'pendente',manual:false,chargeable:false,operative:false,note:'Antecipação incluída; tarifa fixa não identificada. Conflita com o print anterior (10x D+1 = 15,20%). PicPay segue desabilitado até token/webhook + validação.'},
  {id:'picpay-checkout-d14',gateway:'PicPay',modality:'checkout',brand:'Visa/Mastercard/Elo/Amex/Hipercard',type:'credit',installments:null,percent:4.16,fixed:null,monthlySurchargePercent:null,settlement:'D+14',source:T,status:'pendente',manual:false,chargeable:false,operative:false,note:'Faixas de parcela não informadas; tarifa fixa não identificada. PicPay segue desabilitado até token/webhook + validação.'},
  {id:'picpay-checkout-d31',gateway:'PicPay',modality:'checkout',brand:'Visa/Mastercard/Elo/Amex/Hipercard',type:'credit',installments:null,percent:3.89,fixed:null,monthlySurchargePercent:null,settlement:'D+31',source:T,status:'pendente',manual:false,chargeable:false,operative:false,note:'Faixas de parcela não informadas; tarifa fixa não identificada. Conflita com o print anterior (10x D+31 = 4,99%). PicPay segue desabilitado até token/webhook + validação.'},
  {id:'picpay-print-10-d31',gateway:'PicPay',modality:'checkout',brand:null,type:'credit',installments:10,percent:4.99,fixed:null,monthlySurchargePercent:null,settlement:'D+31',source:P,status:'pendente',manual:false,chargeable:false,operative:false,note:'Print anterior do Carlos (10x). Conflita com a tabela consolidada (D+31 = 3,89%); não fundir sem confirmar a condição.'},
  {id:'picpay-print-10-d1',gateway:'PicPay',modality:'checkout',brand:null,type:'credit',installments:10,percent:15.20,fixed:null,monthlySurchargePercent:null,settlement:'D+1',source:P,status:'pendente',manual:false,chargeable:false,operative:false,note:'Print anterior do Carlos (10x). Conflita com a tabela consolidada (D+1 = 5,19%); não fundir sem confirmar a condição.'},
  {id:'picpay-tap-sem-tabela',gateway:'PicPay',modality:'tap',brand:null,type:'credit',installments:null,percent:null,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'pendente',manual:true,chargeable:false,operative:false,note:'PicPay Tap é cadastro distinto do Checkout e não tem tabela recuperada. Não existe maquininha PicPay neste cenário.'},

  /* ================= Stripe — Checkout online ================= */
  {id:'stripe-checkout-credit-1-consolidada',gateway:'Stripe',modality:'checkout',brand:null,type:'credit',installments:1,percent:3.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:T,status:'pendente',manual:false,chargeable:false,operative:false,note:'Tabela consolidada; tabela pública localizada em 06/12/2026 indica 3,99% + R$ 0,39. Diverge da operativa do código (2,99%); não substituir sem conferir contrato/configuração vigente.'},
  {id:'stripe-checkout-credit-1-operativa',gateway:'Stripe',modality:'checkout',brand:null,type:'credit',installments:1,percent:2.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:true,operative:true,note:'Taxa operativa atual do código; diverge da consolidada/pública (3,99%). Validar antes de trocar.'},
  {id:'stripe-checkout-credit-12-operativa',gateway:'Stripe',modality:'checkout',brand:null,type:'credit',installments:12,percent:6.99,fixed:null,monthlySurchargePercent:null,settlement:'não registrado',source:C,status:'pendente',manual:false,chargeable:false,operative:false,note:'Registrada no código anterior, mas o parcelamento Stripe não está liberado no checkout (sessão sem installments) e a configuração segue pendente de confirmação.'}
];

const money = v => Math.round(Number(v || 0) * 100) / 100;

export function installmentsMatch(entry, installments) {
  if (entry.type !== 'credit') return true;
  const n = Number(installments) || 1;
  if (entry.installments == null) return false; // faixa não especificada: só exibição pendente
  if (typeof entry.installments === 'number') return entry.installments === n;
  return n >= entry.installments.min && n <= entry.installments.max;
}

export function isBand(entry) {
  return entry.installments != null && typeof entry.installments === 'object';
}

/* Computável para ranking: percentual exato por parcela. Taxa em faixa
   (Asaas Tap, PagBank Tap On, maquininha) pode ser só a base sem acréscimo
   de parcelamento — fica pendente e fora da coroa até validar no painel. */
export function isComputable(entry) {
  return typeof entry.percent === 'number' && Number.isFinite(entry.percent)
    && entry.monthlySurchargePercent == null && !isBand(entry);
}

export function estimateFromEntry(amount, entry) {
  if (!entry || !isComputable(entry)) return null;
  const fixed = typeof entry.fixed === 'number' ? entry.fixed : 0;
  const fee = money(amount * entry.percent / 100 + fixed);
  return { fee_percent: entry.percent, fixed_fee_amount: fixed, fee_amount: fee, net_amount: money(amount - fee) };
}

/* Taxa operativa do checkout online (a que o ranking/cobrança usa hoje). */
export function operativeRate(gateway, method, installments) {
  const type = method === 'pix' ? 'pix' : (method === 'debit_card' || method === 'debit') ? 'debit' : 'credit';
  return GATEWAY_RATES_REGISTRY.find(e =>
    e.gateway === gateway && e.modality === 'checkout' && e.type === type
    && e.operative && e.chargeable && installmentsMatch(e, installments)) || null;
}

/* Gateways online que podem criar cobrança para a forma/parcelas pedidas.
   PIX Asaas fora por decisão do Carlos; Stripe só 1x; PicPay desabilitado. */
export function onlineChargeableGateways(method, installments) {
  const type = method === 'pix' ? 'pix' : (method === 'debit_card' || method === 'debit') ? 'debit' : 'credit';
  const seen = [];
  for (const e of GATEWAY_RATES_REGISTRY) {
    if (e.modality === 'checkout' && e.type === type && e.chargeable && e.operative
      && installmentsMatch(e, installments) && !seen.includes(e.gateway)) seen.push(e.gateway);
  }
  return seen;
}

function publicEntry(entry, amount) {
  const est = amount > 0 ? estimateFromEntry(amount, entry) : null;
  return {
    id: entry.id, gateway: entry.gateway, modality: entry.modality, brand: entry.brand,
    type: entry.type, installments: entry.installments, percent: entry.percent,
    fixed: entry.fixed, monthly_surcharge_percent: entry.monthlySurchargePercent,
    settlement: entry.settlement, source: entry.source, status: entry.status,
    manual: entry.manual, chargeable: entry.chargeable, operative: entry.operative,
    note: entry.note,
    fee_known: !!est,
    fee_percent: est ? est.fee_percent : null,
    fixed_fee_amount: est ? est.fixed_fee_amount : null,
    fee_amount: est ? est.fee_amount : null,
    net_amount: est ? est.net_amount : null
  };
}

/* Alternativas manuais computáveis (maquininha/Tap/NuTap/Link) para exibir
   ao lado do ranking online — sempre identificadas como manuais. */
export function manualAlternatives(amount, method, installments) {
  const type = method === 'pix' ? 'pix' : (method === 'debit_card' || method === 'debit') ? 'debit' : 'credit';
  return GATEWAY_RATES_REGISTRY
    .filter(e => e.manual && e.type === type && installmentsMatch(e, installments) && isComputable(e))
    .map(e => publicEntry(e, amount))
    .sort((a, b) => (b.net_amount ?? 0) - (a.net_amount ?? 0));
}

/* Opções da Simulação: ranked = líquido calculável sem inventar nada;
   pending = faixa/conflito/lacuna exibidos com o motivo, sem líquido falso.
   PIX Asaas nunca aparece como opção. */
export function simulationOptions(amount, method, installments) {
  const type = method === 'pix' ? 'pix' : (method === 'debit_card' || method === 'debit') ? 'debit' : 'credit';
  const ranked = [], pending = [];
  const allowed = new Set(MANUAL_BANK_OPTIONS.map(o => o.gateway + ':' + o.modality));
  for (const e of GATEWAY_RATES_REGISTRY) {
    if (e.type !== type) continue;
    // Simulação = mesmos bancos da cobrança (Carlos 21/12): PagBank
    // maquininha, Nubank link/Tap, PicPay link/Tap. Stripe/Asaas fora.
    if (!allowed.has(e.gateway + ':' + e.modality)) continue;
    const exact = installmentsMatch(e, installments);
    const unspecifiedCredit = type === 'credit' && e.installments == null;
    if (!exact && !unspecifiedCredit) continue;
    const row = publicEntry(e, amount);
    if (exact && isComputable(e) && (e.operative || e.manual)) ranked.push(row);
    else pending.push(row);
  }
  ranked.sort((a, b) => (b.net_amount ?? 0) - (a.net_amount ?? 0));
  ranked.forEach((row, i) => { row.position = i + 1; });
  return { ranked, pending };
}

/* Cobrança da comanda — SÓ estas modalidades (Carlos, 21/12/2026):
   PagBank maquininha física, Nubank link ou Tap, PicPay link ou Tap
   (+ dinheiro, fora deste ranking). Nada além: sem Asaas/Stripe, sem
   PagBank link/checkout/Tap. Uma linha por modalidade, ordenada pelo
   maior líquido. Taxa é a cadastrada DAQUELA modalidade — nunca
   misturar checkout/link/maquininha/Tap. Sem taxa calculável da
   modalidade (PicPay link/Tap sem tabela, maquininha crédito com
   bandeira + acréscimo mensal pendente), a linha fica "taxa pendente
   de validação", sem líquido inventado e fora da coroa. */
export const MANUAL_BANK_GATEWAYS = ['PagBank', 'Nubank', 'PicPay'];
export const MANUAL_BANK_OPTIONS = [
  { gateway: 'PagBank', kind: 'pagbank_maquininha', modality: 'maquininha', label: 'PagBank — maquininha física' },
  { gateway: 'Nubank', kind: 'nubank_link', modality: 'link', label: 'Nubank — link de pagamento' },
  { gateway: 'Nubank', kind: 'nubank_tap', modality: 'tap', label: 'Nubank — Tap (aproximação)' },
  { gateway: 'PicPay', kind: 'picpay_link', modality: 'link', label: 'PicPay — link de pagamento' },
  { gateway: 'PicPay', kind: 'picpay_tap', modality: 'tap', label: 'PicPay — Tap (aproximação)' }
];
export const MANUAL_BANK_KINDS = { PagBank: 'pagbank_maquininha', Nubank: 'nubank_link', PicPay: 'picpay_link' };

export function manualBankRanking(amount, method, installments) {
  const type = method === 'pix' ? 'pix' : (method === 'debit_card' || method === 'debit') ? 'debit' : 'credit';
  const n = type === 'credit' ? Math.max(1, Math.min(12, Number(installments) || 1)) : 1;
  const rows = MANUAL_BANK_OPTIONS.map(opt => {
    const entries = GATEWAY_RATES_REGISTRY.filter(e =>
      e.gateway === opt.gateway && e.modality === opt.modality && e.type === type && installmentsMatch(e, n));
    // Só taxa exata da modalidade entra no líquido; faixa/bandeira/
    // acréscimo mensal não computável fica pendente (sem interpolar).
    const entry = entries.find(e => isComputable(e)) || null;
    const base = { gateway: opt.gateway, kind: opt.kind, label: opt.label, manual: true, chargeable: false, modality: opt.modality };
    if (!entry) {
      const registered = entries[0] || null;
      return {
        ...base, rate_id: registered?.id || null, rate_status: 'pendente',
        settlement: registered?.settlement || null,
        fee_known: false, fee_percent: null, fixed_fee_amount: null,
        fee_amount: null, net_amount: null, crown_eligible: false, pix_zero: false,
        note: registered
          ? 'Taxa cadastrada desta modalidade ainda pendente de validação para líquido (bandeira/faixa/acréscimo) — nenhum líquido inventado. ' + (registered.note || '')
          : 'Sem taxa cadastrada desta modalidade para esta forma/parcelas — nenhum líquido inventado.'
      };
    }
    const est = estimateFromEntry(amount, entry);
    return {
      ...base, rate_id: entry.id, rate_status: entry.status,
      settlement: entry.settlement, fee_known: !!est,
      fee_percent: est ? est.fee_percent : null,
      fixed_fee_amount: est ? est.fixed_fee_amount : null,
      fee_amount: est ? est.fee_amount : null,
      net_amount: est ? est.net_amount : null,
      crown_eligible: !!est && entry.status === 'confirmada',
      pix_zero: type === 'pix' && entry.percent === 0,
      note: entry.note
    };
  });
  rows.sort((a, b) => {
    if (a.fee_known !== b.fee_known) return a.fee_known ? -1 : 1;
    return (b.net_amount ?? 0) - (a.net_amount ?? 0);
  });
  rows.forEach((row, i) => {
    row.position = i + 1;
    row.crown = i === 0 && row.crown_eligible === true;
  });
  const hasCrown = rows[0]?.crown === true;
  rows.forEach((row, i) => { row.color_position = Math.min(4, i + (hasCrown ? 1 : 2)); });
  return rows;
}
