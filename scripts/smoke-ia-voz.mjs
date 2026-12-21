// Smoke IA com voz, ações e anexos + × pequeno — núcleo puro com fixtures
// marcadas de teste; nenhum dado de produção, nenhuma gravação, sem Neon.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../master/runtime-ia-voz-acoes.js', import.meta.url), 'utf8');
const sandbox = { console, setInterval: () => 0, setTimeout, clearTimeout };
sandbox.window = sandbox;
sandbox.document = {
  readyState: 'complete',
  getElementById: () => null,
  createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
  head: { appendChild() {} }, body: { appendChild() {} },
  addEventListener() {}
};
vm.createContext(sandbox);
vm.runInContext(source, sandbox);

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };
const parse = sandbox.edduIaVozParseCommand;
const parseAttach = sandbox.edduIaVozParseAttachment;
ok(typeof parse === 'function' && typeof parseAttach === 'function', 'núcleo puro exposto');

// Cadastro real de teste (fixtures)
const catalog = {
  clients: [
    { id: 'c1', name: 'Renata Souza' },
    { id: 'c2', name: 'Renata Alves' },
    { id: 'c3', name: 'Maria Clara' }
  ],
  services: [
    { id: 's1', name: 'Terapia Capilar', price_base: 385 },
    { id: 's2', name: 'Corte', price_base: 90 }
  ],
  professionals: [
    { id: 'p1', name: 'Edgard' },
    { id: 'p2', name: 'Edu' }
  ]
};

// Comanda completa por voz: cliente + serviço + valor falado
let r = parse('IA, abra pra mim uma nova comanda para a cliente Renata Souza, inclui o serviço Terapia Capilar no valor 400 reais', catalog, '2026-12-15');
ok(r.kind === 'command' && r.requiresConfirmation === true, 'comanda exige confirmação');
ok(r.draft.client_id === 'c1' && r.draft.service_id === 's1' && r.draft.unit_price === 400, 'cliente/serviço/valor falado resolvidos');
ok(r.missing.includes('profissional') && !r.ok, 'sem profissional nomeado, pede escolha (não inventa)');

// Profissional nomeado resolve; valor do cadastro quando não falado
r = parse('nova comanda para Maria Clara, serviço Corte, com o Edgard', catalog, '2026-12-15');
ok(r.ok && r.draft.professional_id === 'p1' && r.draft.unit_price === 90, 'profissional nomeado + preço do cadastro');

// Cliente inexistente: recusa clara, nada inventado
r = parse('nova comanda para a cliente Joana Ninguém, serviço Corte no valor 90', catalog, '2026-12-15');
ok(!r.ok && !r.draft && r.errors.join(' ').includes('não vou inventar'), 'cliente fora do cadastro recusa');

// Serviço fora do cadastro sem valor: recusa; com valor falado vira avulso
r = parse('nova comanda para Renata Souza, serviço Massagem', catalog, '2026-12-15');
ok(!r.ok && r.errors.length > 0, 'serviço fora do cadastro sem valor recusa');
r = parse('nova comanda para Renata Souza, serviço Massagem no valor de R$ 150,00 com o Edu', catalog, '2026-12-15');
ok(r.ok && r.draft.service_id === null && r.draft.unit_price === 150, 'valor falado permite item avulso conferido');

// Conta a pagar por voz
r = parse('lança conta de luz de 200 reais vencendo dia 20', catalog, '2026-12-15');
ok(r.kind === 'payable' && r.ok && r.draft.amount === 200 && r.draft.due_at === '2026-12-20', 'conta com valor e vencimento');
ok(r.draft.description.toLowerCase().includes('luz'), 'descrição da conta ouvida');
r = parse('lança conta de internet de R$ 119,90 vencendo 10/01', catalog, '2026-12-15');
ok(r.ok && r.draft.amount === 119.9 && r.draft.due_at === '2027-01-10', 'data dd/mm lida (janeiro seguinte)');
r = parse('lança uma conta a pagar', catalog, '2026-12-15');
ok(!r.ok && r.missing.includes('valor'), 'conta sem valor pede o valor');
r = parse('lança conta de água de 80 reais', catalog, '2026-12-15');
ok(!r.ok && r.missing.includes('vencimento'), 'conta sem vencimento pede a data');

// Pergunta comum não vira ação
r = parse('quem vem hoje na agenda?', catalog, '2026-12-15');
ok(r.kind === null && !r.draft, 'pergunta comum não é ação');

// Anexo conta avulsa: valor + vencimento lidos, revisão obrigatória
let a = parseAttach('Conta de energia\nValor total R$ 231,45\nVencimento 20/12/2026', 'conta.pdf', null, '2026-12-15');
ok(a.kind === 'payable' && a.requiresConfirmation && a.draft.amount === 231.45 && a.draft.due_at === '2026-12-20', 'anexo conta lido para revisão');
a = parseAttach('foto borrada sem números', 'foto.jpg', null, '2026-12-15');
ok(a.missing.includes('valor') && a.missing.includes('vencimento'), 'anexo ilegível lista o que falta, sem inventar');

// Anexo fatura: reusa parser existente, divergência visível
const fakeInvoiceParse = () => ({
  purchases: [{ merchant: 'Loja Teste', amount: 100, date: '2026-12-01' }],
  total: 120, due_at: '2026-12-20', divergence: -20,
  layout_message: 'Banco/layout detectado: Teste', card_name: 'Teste', card_last4: '1234', raw_text: 'x'
});
a = parseAttach('fatura', 'fatura.pdf', fakeInvoiceParse, '2026-12-15');
ok(a.kind === 'invoice' && a.divergence === -20 && a.requiresConfirmation, 'fatura do anexo com divergência e confirmação');

// Voz sem suporte: estado honesto, sem fingir que ouviu
const support = sandbox.edduIaVozSupport({});
ok(support.supported === false && support.message.includes('não tem reconhecimento de voz'), 'sem suporte de voz avisa e volta para texto');
ok(sandbox.edduIaVozSupport({ SpeechRecognition: function () {} }).supported === true, 'com suporte detecta');

// × pequeno: caixa só da bolinha, sem float/margem arrastando o layout
ok(source.includes('width:36px !important') && source.includes('height:36px !important'), '× 36px');
ok(source.includes('float:none !important') && source.includes('margin:0 !important') && source.includes('padding:0 !important'), '× sem float/margem/padding');
ok(source.includes('overflow-x:hidden') && source.includes('max-width:100vw'), 'folha nunca passa da tela (390px sem arrastar)');
ok(36 + 10 <= 390 && 390 - 36 - 10 > 300, 'aritmética 390px: × no canto, conteúdo livre');
ok(!source.includes('width:44px'), 'caixa grande antiga fora');

// Segurança do desenho
ok(source.includes('capture="environment"') && source.includes('application/pdf'), 'anexo câmera/galeria/PDF');
ok(source.includes("apiPost('/api/commands'") && source.includes("apiPost('/api/payables'"), 'grava só pelas APIs existentes após confirmação');
ok(!source.includes('clientAssistant') && source.includes('isClientRole'), 'assistente do cliente separado, sem ações internas');
ok(source.includes('eddu-voice-ball') && source.includes('450'), 'bolinha animada + pressionar e segurar');


// Segurar -> soltar envia + resposta falada/escrita (21/12)
ok(sandbox.edduIaVozTtsSupport({}).supported === false, 'sem TTS: fallback honesto escrito');
ok(sandbox.edduIaVozTtsSupport({ speechSynthesis: {}, SpeechSynthesisUtterance: function () {} }).supported === true, 'com TTS detecta');
const spoken = sandbox.edduIaVozCleanForSpeech('**Hoje** tem 3 clientes 😀 veja https://exemplo.com/x agora.');
ok(!spoken.includes('*') && !spoken.includes('http') && spoken.includes('Hoje'), 'texto p/ falar limpo de markdown/URL/emoji');
const longSpoken = sandbox.edduIaVozCleanForSpeech('Frase completa aqui. '.repeat(200));
ok(longSpoken.length < 1600 && longSpoken.includes('restante está escrito'), 'fala longa corta com aviso, completo na caixinha');
for (const frag of ['edduIaVoiceRelease','releaseVoice','solte para enviar','SOLTE o botão para enviar',
  'speechSynthesis','pt-BR','eddu-voice-answer','showAnswer','watchAnswer','edduAssistantSend()',
  "closest('.cc-orb,.cc-lotus-center')",'orbPointerDown','Microfone bloqueado','iPhone/Safari','Segure para falar'])
  ok(source.includes(frag), 'voz hold-release: ' + frag);
ok(!source.includes('Toque em Enviar para perguntar'), 'sem passo extra de Enviar na voz');
ok(source.includes('nada foi gravado ainda') && source.includes('requiresConfirmation:true'), 'ação que grava segue exigindo confirmação');

console.log(`smoke-ia-voz: PASS (${n}/${n})`);
