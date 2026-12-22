// Smoke do PDV manual (Nubank link + dinheiro) — lógica pura, sem banco.
// Uso: node scripts/smoke-pdv-manual.mjs
import { readFile } from 'node:fs/promises';
import {
  MANUAL_KINDS, parseManualAmountInput, validateManualLink,
  manualConfirmOutcome, normalizeWhatsappPhone, whatsappLink, manualCheckoutMessage
} from '../functions/api/_lib/manual-payment.js';

let passed = 0, failed = 0;
function check(name, condition) {
  if (condition) { passed++; console.log('ok -', name); }
  else { failed++; console.error('FALHOU -', name); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Tipos e rótulos honestos (manual, sem fingir integração)
check('kind nubank_link', MANUAL_KINDS.nubank_link.gateway === 'Nubank (manual)' && MANUAL_KINDS.nubank_link.method === 'MANUAL_LINK');
check('kind cash', MANUAL_KINDS.cash.gateway === 'Dinheiro (manual)' && MANUAL_KINDS.cash.method === 'CASH');

// Parsing de valor pt-BR
check('parse 1.234,56', parseManualAmountInput('1.234,56') === 1234.56);
check('parse R$ 385,00', parseManualAmountInput('R$ 385,00') === 385);
check('parse 385.00', parseManualAmountInput('385.00') === 385);
check('parse número', parseManualAmountInput(99.9) === 99.9);
check('parse lixo', Number.isNaN(parseManualAmountInput('abc')));
check('parse vazio', Number.isNaN(parseManualAmountInput('')));

// Validação do link colado (formato; nunca buscado pelo servidor)
check('link https válido', validateManualLink('https://nubank.com.br/pagar/abc123').ok === true);
check('link com espaços aparado', validateManualLink('  https://nubank.com.br/pagar/abc123  ').ok === true);
check('link http recusado', validateManualLink('http://nubank.com.br/pagar/abc').ok === false);
check('texto qualquer recusado', validateManualLink('paga aqui').ok === false);
check('vazio recusado', validateManualLink('').ok === false);
check('javascript: recusado', validateManualLink('javascript:alert(1)').ok === false);
check('host sem domínio recusado', validateManualLink('https://localhost/pagar').ok === false);
check('credencial embutida recusada', validateManualLink('https://user:pass@nubank.com.br/pagar').ok === false);
check('link gigante recusado', validateManualLink('https://nubank.com.br/' + 'a'.repeat(2100)).ok === false);

// Dinheiro: troco, exato, falta = divergência sem baixa
let o = manualConfirmOutcome({ kind: 'cash', charged: 385, received: 400 });
check('dinheiro com troco baixa', o.settles === true && o.state === 'change' && o.changeAmount === 15);
o = manualConfirmOutcome({ kind: 'cash', charged: 385, received: 385 });
check('dinheiro exato baixa', o.settles === true && o.state === 'exact' && o.changeAmount === 0);
o = manualConfirmOutcome({ kind: 'cash', charged: 385, received: 384.99 });
check('dinheiro 1 centavo de tolerância', o.settles === true);
o = manualConfirmOutcome({ kind: 'cash', charged: 385, received: 350 });
check('dinheiro faltando é divergência e não baixa', o.settles === false && o.state === 'divergence' && o.diffAmount === -35);
o = manualConfirmOutcome({ kind: 'cash', charged: 385, received: -1 });
check('recebido negativo inválido', o.state === 'invalid');

// Link Nubank: igual baixa; diferente (mais ou menos) é divergência
o = manualConfirmOutcome({ kind: 'nubank_link', charged: 3759.60, received: 3759.60 });
check('nubank exato baixa', o.settles === true && o.state === 'exact');
o = manualConfirmOutcome({ kind: 'nubank_link', charged: 3759.60, received: 3759.61 });
check('nubank 1 centavo de tolerância', o.settles === true);
o = manualConfirmOutcome({ kind: 'nubank_link', charged: 3759.60, received: 3700 });
check('nubank a menos é divergência', o.settles === false && o.diffAmount === -59.6);
o = manualConfirmOutcome({ kind: 'nubank_link', charged: 3759.60, received: 3800 });
check('nubank a mais também é divergência', o.settles === false && o.diffAmount === 40.4 && o.changeAmount === 0);

// WhatsApp
check('telefone 11 dígitos ganha 55', normalizeWhatsappPhone('(11) 99210-2905') === '5511992102905');
check('telefone já com 55', normalizeWhatsappPhone('+55 11 99210-2905') === '5511992102905');
check('telefone inválido vazio', normalizeWhatsappPhone('123') === '');
check('wa.me montado', whatsappLink('(11) 99210-2905', 'Olá!').startsWith('https://wa.me/5511992102905?text='));
check('mensagem com link e valor', manualCheckoutMessage({ clientName: 'Renata Alves', amountLabel: 'R$ 385,00', checkoutUrl: 'https://nubank.com.br/pagar/x' }).includes('Renata') &&
  manualCheckoutMessage({ clientName: 'Renata Alves', amountLabel: 'R$ 385,00', checkoutUrl: 'https://nubank.com.br/pagar/x' }).includes('https://nubank.com.br/pagar/x'));

// Contrato da API/tela (estados e registros)
const api = await readFile('functions/api/manual-payments.js', 'utf8');
const runtime = await readFile('master/runtime-pdv-manual.js', 'utf8');
const checkout = await readFile('master/runtime-real-checkout.js', 'utf8');
check('api cria pendente visível no app do cliente', api.includes("'CHECKOUT_PENDING'") && api.includes("'payment_request'"));
check('api registra quem confirmou e quando', api.includes('manualConfirmation') && api.includes('actorOf'));
check('api divergência não baixa e avisa admins', api.includes('recordDivergence') && api.includes('payment_divergence'));
check('api baixar com divergência exige motivo', api.includes('acceptDivergence') && api.includes('escreva o motivo'));
check('api cancela pendente e reabre comanda', api.includes('cancelManual') && api.includes("status='awaiting_payment'"));
check('api comissão na baixa manual', api.includes('INSERT INTO public.commissions'));
check('api nunca busca o link colado', !api.includes('fetch(checkoutUrl') && !api.includes('fetch(link'));
check('tela aguardando confirmação manual', runtime.includes('Aguardando confirmação manual'));
check('tela troco ao vivo', runtime.includes('pdvChange') && runtime.includes('Troco:'));
check('tela canais whatsapp/app', runtime.includes('pdvChannelWhatsapp') && runtime.includes('pdvChannelApp'));
check('ranking oferece os três bancos manuais + dinheiro', checkout.includes('data-manual-bank') && checkout.includes("['PagBank','Nubank','PicPay']") && checkout.includes('data-pdv-manual="cash"'));
check('stub antigo do PDV removido', !checkout.includes("toast('Fluxo PDV selecionado."));
check('cobrança resolve WhatsApp na ficha/duplicada', runtime.includes('clientWhatsappDigits(p)') && runtime.includes("n.startsWith(name+' ')") && checkout.includes('clientPhoneOf({client,command:c})'));
check('campos alternativos de WhatsApp', runtime.includes("'whatsapp','telefone','celular'") && checkout.includes("'whatsapp','telefone','celular'"));

console.log(`\nsmoke-pdv-manual: ${passed}/${passed + failed} passaram`);
if (failed) process.exit(1);
