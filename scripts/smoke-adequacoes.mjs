// Smoke test das adequações dez/2026 (frentes 1–6).
// Uso: node scripts/smoke-adequacoes.mjs  (depois de scripts/build.mjs)
// Verifica: parser de OCR com faturas de exemplo, tolerância do P0,
// marcadores das 6 frentes no artefato construído e privacidade da
// anamnese na visão do cliente. Não toca em Neon, Drive ou gateway.
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';

const root = process.cwd();
const built = await readFile(resolve(root, 'dist/index.html'), 'utf8');
const portal = await readFile(resolve(root, 'master/runtime-client-portal.js'), 'utf8');
const checkout = await readFile(resolve(root, 'master/runtime-real-checkout.js'), 'utf8');
const ocrSrc = await readFile(resolve(root, 'master/runtime-invoice-ocr.js'), 'utf8');
const settlementSrc = await readFile(resolve(root, 'functions/api/_lib/payment-settlement.js'), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok) => {
  if (ok) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('  FALHOU  ' + label); }
};

// ---------- Frente 1: parser de OCR com faturas de exemplo ----------
const sandbox = {
  window: {}, console,
  document: { getElementById: () => null, head: { appendChild() {} }, createElement: () => ({}) },
  fetch: async () => { throw new Error('sem rede no smoke'); },
  alert: () => {}
};
vm.createContext(sandbox);
vm.runInContext(ocrSrc, sandbox);
const parse = sandbox.window.edduInvoiceOcrParse;
check('OCR: parser exposto (edduInvoiceOcrParse)', typeof parse === 'function');
check('OCR: runtime pronto', sandbox.window.EDDU_INVOICE_OCR_RUNTIME_READY === true);

const nubank = `FATURA NUBANK
Vencimento 10/12/2026
Total da fatura R$ 1.234,56
12/11 AMAZON COM BR R$ 89,90
15/11 MERCADO LIVRE 3/12 R$ 299,90
20/11 UBER *VIAGEM R$ 24,50
Pagamento mínimo R$ 185,00`;
const n = parse(nubank, 'fatura-nubank.pdf');
check('OCR Nubank: 3 compras encontradas', n.purchases.length === 3);
check('OCR Nubank: AMAZON R$ 89,90 em 12/11', n.purchases[0] && n.purchases[0].merchant === 'AMAZON COM BR' && n.purchases[0].amount === 89.9 && n.purchases[0].date === '2026-11-12');
check('OCR Nubank: parcela 3/12 reconhecida', n.purchases[1] && n.purchases[1].installments === 12 && n.purchases[1].installment_no === 3 && n.purchases[1].amount === 299.9);
check('OCR Nubank: total e vencimento da fatura', n.total === 1234.56 && n.due_at === '2026-12-10');
check('OCR Nubank: cartão identificado', n.card_name === 'Nubank');
check('OCR Nubank: pagamento mínimo não vira compra', !n.purchases.some(p => /mínimo/i.test(p.merchant)));

const picpay = `PICPAY FATURA
Vencimento: 15/12
02/12 NETFLIX 55,90
05/12 FARMACIA SAO PAULO Parcela 2 de 6 120,00`;
const p = parse(picpay, 'fatura.jpg');
check('OCR PicPay: 2 compras encontradas', p.purchases.length === 2);
check('OCR PicPay: valor sem R$ lido', p.purchases[0] && p.purchases[0].merchant === 'NETFLIX' && p.purchases[0].amount === 55.9);
check('OCR PicPay: "Parcela 2 de 6" reconhecida', p.purchases[1] && p.purchases[1].installments === 6 && p.purchases[1].installment_no === 2);
check('OCR PicPay: total = soma quando não há linha de total', p.total === 175.9);
check('OCR PicPay: cartão identificado', p.card_name === 'PicPay');
check('OCR: compra sem estabelecimento vira "A conferir", nunca inventada',
  parse('03/12 R$ 42,00', 'x.pdf').purchases[0].merchant === 'A conferir');

// ---------- Frente 4: P0 — tolerância de 1 centavo ----------
const m = settlementSrc.match(/export function edduAmountDiverges\([\s\S]*?\n\}/);
check('P0: função edduAmountDiverges presente', !!m);
let diverges = null;
if (m) {
  const ctx = {};
  vm.createContext(ctx);
  const helper = settlementSrc.match(/function hasGatewayAmount\([\s\S]*?\n\}/);
  vm.runInContext((helper ? helper[0] + '\n' : '') + m[0].replace(/^export /, ''), ctx);
  diverges = ctx.edduAmountDiverges;
}
if (diverges) {
  check('P0: valor igual não diverge', diverges(100, 100) === false);
  check('P0: 1 centavo de diferença não diverge', diverges(100, 99.99) === false);
  check('P0: 2 centavos divergem', diverges(100, 99.98) === true);
  check('P0: valor menor pago diverge', diverges(229, 200) === true);
  check('P0: sem valor pago não diverge (webhook sem montante)', diverges(100, undefined) === false);
}

// ---------- Marcadores das 6 frentes no artefato construído ----------
check('OCR: runtime no artefato', built.includes('EDDU_INVOICE_OCR_RUNTIME_READY'));
check('OCR: toast morto removido', !built.includes('Fatura recebida para análise no modo de teste'));
check('OCR: botão "Ler fatura" na tela', built.includes('Ler fatura'));
check('Anamnese: seletor de atendimento', built.includes('anamAppointment'));
check('Anamnese: campo "como está o cabelo hoje"', built.includes('anamHairCondition'));
check('Anamnese: foto antes/depois + vídeo', built.includes('anamBeforePhoto') && built.includes('anamAfterPhoto') && built.includes('anamVideo'));
check('Anamnese: galeria não grava mais em localStorage', !built.includes("localStorage.setItem('eddu_before_after_gallery'"));
check('Anamnese: fotos do Drive via URL assinada', built.includes('data-eddu-photo') && built.includes('edduFillPhotoImgs'));
const caStart = built.indexOf('views.clientAnamnesis');
const caEnd = built.indexOf('views.photoViewer', caStart);
const caView = caStart >= 0 ? built.slice(caStart, caEnd) : '';
check('Anamnese: visão do cliente não renderiza campos privados', caView.length > 0 && !caView.includes('private_formula') && !caView.includes('private_notes'));
check('Ranking: classes de cor 1–4', checkout.includes('eddu-rank-1') && checkout.includes('eddu-rank-4'));
check('Ranking: legenda "Maior líquido"', checkout.includes('Maior líquido'));
check('Ver-como-cliente: seletor presente', built.includes('clientPreviewPicker') && built.includes('previewClientApp'));
check('Ver-como-cliente: botão de volta escondido por padrão', built.includes('.eddu-gold-back{display:none'));
check('Ver-como-cliente: botão de volta só no modo prévia', built.includes('body.eddu-view-as-client #client.eddu-gold-home .eddu-gold-back{display:block}'));
check('Ver-como-cliente: estado vazio honesto (0 clientes)', built.includes('Nenhum cliente cadastrado ainda'));
check('VIP: paleta colorida da lótus', portal.includes('#f9a8d4') && portal.includes('#818cf8') && portal.includes('#ec4899'));
check('VIP: pílula dourada do desconto', portal.includes('eddu-ip-rule-value'));
check('VIP: sem o canto roxo-escuro antigo', !portal.includes('rgba(74,30,110,.9)'));

// ---------- Correção dez/2026: Asaas ≤48, PagBank trim, agenda re-sync, erro visível ----------
const {gatewayReference: fixRef} = await import(pathToFileURL(resolve(root, 'functions/api/_lib/gateway-reference.js')).href);
const fixRefs = [['c29e9757-8082-4dc5-836c-15445914ba9a', 'Asaas', 'pix', 1], ['c29e9757-8082-4dc5-836c-15445914ba9a', 'Asaas', 'card', 12], ['c29e9757-8082-4dc5-836c-15445914ba9a', 'PagBank', 'card', 1], ['c29e9757-8082-4dc5-836c-15445914ba9a', 'Stripe', 'card', 1]].map(([c, g, m, i]) => fixRef(c, g, m, i));
check('Asaas: referência ≤48 caracteres (4 casos)', fixRefs.every(r => r.length <= 48));
check('Asaas: referências distintas por (comanda, gateway, forma, parcelas)', new Set(fixRefs).size === fixRefs.length);
const paymentsSrc = await readFile(resolve(root, 'functions/api/payments.js'), 'utf8');
check('Pagamentos: usa gatewayReference (sem slice 0,64)', paymentsSrc.includes('gatewayReference(commandId,gatewayName,method,installments)') && !paymentsSrc.includes(').slice(0,64)'));
check('Pagamentos: token PagBank aparado', paymentsSrc.includes("String(env.PAGBANK_TOKEN||'').trim()"));
check('Pagamentos: chaves Asaas/Stripe aparadas', paymentsSrc.includes("String(env.ASAAS_API_KEY||'').trim()") && paymentsSrc.includes("String(env.STRIPE_SECRET_KEY||'').trim()"));
const workflowSrc = await readFile(resolve(root, 'master/runtime-agenda-workflow.js'), 'utf8');
check('Agenda: resolveAppointment busca no Neon antes de errar', workflowSrc.includes('resolveAppointment') && workflowSrc.includes('fetchAppointmentFromNeon'));
check('Agenda: startAppointment força re-sync com o Neon', workflowSrc.includes('startAppointment re-sync failed'));
check('Agenda: erro visível na tela (não só toast)', workflowSrc.includes('showLifecycleError') && workflowSrc.includes('edduAttendanceError'));
check('Agenda: elemento de erro na tela da agenda', built.includes('edduAgendaError'));
const agendaSyncSrc = await readFile(resolve(root, 'master/runtime-agenda-sync.js'), 'utf8');
check('Agenda: criação verifica o agendamento no Neon após o sync', agendaSyncSrc.includes('post-appointment verify failed'));
check('Simulação: mesmas classes de cor do checkout', built.includes('eddu-rank-${pos}') && built.includes('Maior líquido'));
check('Simulação: legenda de cores no texto', built.includes('menor líquido'));

console.log(`\nSMOKE ADEQUAÇÕES: ${pass} ok, ${fail} falhou`);
if (fail > 0) process.exit(1);
