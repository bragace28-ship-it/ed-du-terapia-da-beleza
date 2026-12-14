/* Smoke das correções do teste real de 14/12/2026.
   Fixtures sintéticas locais: nenhum dado de produção, nenhuma chamada ao
   Neon/modelo e nenhuma senha real. O PDF protegido é gerado aqui e, se o
   pdfinfo estiver disponível, aberto com senha certa/errada/ausente. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; console.log('PASS', label); };
const waitFor = async (fn, label) => {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await new Promise(r => setTimeout(r, 5));
  }
  throw new Error('timeout esperando: ' + label);
};

const root = process.cwd();
const invoiceSource = await readFile(resolve(root, 'master/runtime-invoice-ocr.js'), 'utf8');
const assistantSource = await readFile(resolve(root, 'master/runtime-assistant.js'), 'utf8');
const correcoesSource = await readFile(resolve(root, 'master/runtime-correcoes.js'), 'utf8');

/* ---------- 1) Fatura: campo de senha + erros humanos ---------- */
const invoiceWindow = {
  views: {
    cardInvoices: () => '<h2>Faturas de Cartão</h2><div class="card"><input id="edduOcrFile" type="file" accept=".pdf,image/*"><button class="btn primary full" onclick="edduInvoiceOcrStart()">🔍 Ler fatura</button><p class="sub" id="edduOcrStatus"></p></div>'
  }
};
new Function('window', 'document', invoiceSource)(invoiceWindow, { getElementById: () => null });
const invoiceHtml = invoiceWindow.views.cardInvoices();
ok(invoiceHtml.includes('id="edduOcrPdfPassword"') && invoiceHtml.includes('type="password"'), 'fatura: campo de senha do PDF aparece na tela');
ok(invoiceHtml.includes('autocomplete="off"') && invoiceHtml.includes('não é salva nem enviada'), 'fatura: campo avisa que a senha fica no aparelho');
ok(invoiceHtml.includes('id="edduOcrStart"'), 'fatura: botão de leitura identificado para travar clique duplo');

const classify = invoiceWindow.edduInvoiceOcrErrorMessage;
ok(typeof classify === 'function', 'fatura: classificador de erro exposto para teste');
const needPassword = classify({ name: 'PasswordException', code: 1, message: 'No password given' }, false);
ok(needPassword.includes('protegido por senha') && needPassword.includes('Senha do PDF'), 'fatura: PDF protegido sem senha pede a senha em português');
const wrongPassword = classify({ name: 'PasswordException', code: 2, message: 'Incorrect Password' }, true);
ok(wrongPassword.includes('não foi aceita'), 'fatura: senha errada tem mensagem própria');
const damaged = classify({ name: 'InvalidPDFException', message: 'Invalid PDF structure' }, false);
ok(damaged.includes('danificado') && damaged.includes('foto/print'), 'fatura: PDF ilegível orienta foto/print');
const offline = classify(new Error('Failed to fetch'), false);
ok(offline.includes('baixar o leitor') && offline.includes('internet'), 'fatura: falha de conexão tem mensagem própria');
const noText = classify(new Error('SEM_TEXTO_LEGIVEL'), false);
ok(noText.includes('texto legível') && noText.includes('print'), 'fatura: arquivo sem texto orienta imagem nítida/print');
for (const msg of [needPassword, wrongPassword, damaged, offline, noText]) {
  ok(!/No password|Incorrect Password|Invalid PDF|Failed to fetch/.test(msg), 'fatura: nenhum inglês técnico na tela');
}
ok(invoiceSource.includes('options.password=pdfPassword'), 'fatura: senha é passada ao pdf.js local');
ok(invoiceSource.includes("passwordEl.value=''") && invoiceSource.includes("pdfPassword=''"), 'fatura: senha é limpa do campo e da variável');
ok(!/localStorage|sessionStorage/.test(invoiceSource), 'fatura: runtime não persiste nada em storage');
const apiPostSegment = invoiceSource.slice(invoiceSource.indexOf('var res=await apiPost'), invoiceSource.indexOf('var imp=res.import'));
ok(!apiPostSegment.includes('pdfPassword') && !apiPostSegment.includes('edduOcrPdfPassword'), 'fatura: senha não entra na chamada à API');

/* PDF protegido sintético (Standard Security Handler R3/RC4-128). */
const PDF_PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
const md5 = buf => createHash('md5').update(buf).digest();
const rc4 = (key, data) => {
  const s = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  let a = 0; j = 0;
  return Buffer.from(data.map(b => {
    a = (a + 1) & 255; j = (j + s[a]) & 255; [s[a], s[j]] = [s[j], s[a]];
    return b ^ s[(s[a] + s[j]) & 255];
  }));
};
const padPassword = p => Buffer.concat([Buffer.from(p), PDF_PAD]).subarray(0, 32);
function makeProtectedPdf(userPassword) {
  const ownerPassword = 'dono-sintetico';
  const fileId = Buffer.from(Array.from({ length: 16 }, (_, i) => i));
  const permissions = -3904;
  let ownerDigest = md5(padPassword(ownerPassword));
  for (let i = 0; i < 50; i++) ownerDigest = md5(ownerDigest);
  const ownerKey = ownerDigest.subarray(0, 16);
  let O = rc4(ownerKey, padPassword(userPassword));
  for (let i = 1; i < 20; i++) O = rc4(Buffer.from(ownerKey.map(b => b ^ i)), O);
  const perm = Buffer.alloc(4); perm.writeInt32LE(permissions);
  let keyDigest = md5(Buffer.concat([padPassword(userPassword), O, perm, fileId]));
  for (let i = 0; i < 50; i++) keyDigest = md5(keyDigest.subarray(0, 16));
  const key = keyDigest.subarray(0, 16);
  let U = rc4(key, md5(Buffer.concat([PDF_PAD, fileId])));
  for (let i = 1; i < 20; i++) U = rc4(Buffer.from(key.map(b => b ^ i)), U);
  U = Buffer.concat([U, PDF_PAD.subarray(0, 16)]);
  const content = Buffer.from('BT /F1 18 Tf 72 720 Td (Fatura sintetica de teste) Tj ET');
  const objSeed = Buffer.concat([key, Buffer.from([5, 0, 0, 0, 0])]);
  const encrypted = rc4(md5(objSeed).subarray(0, 16), content);
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    Buffer.concat([Buffer.from(`<< /Length ${encrypted.length} >>\nstream\n`), encrypted, Buffer.from('\nendstream')]),
    Buffer.from(`<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${permissions} /O <${O.toString('hex')}> /U <${U.toString('hex')}> >>`)
  ];
  const chunks = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const offsets = [];
  let size = chunks[0].length;
  objects.forEach((obj, idx) => {
    offsets.push(size);
    const chunk = Buffer.concat([Buffer.from(`${idx + 1} 0 obj\n`), obj, Buffer.from('\nendobj\n')]);
    chunks.push(chunk); size += chunk.length;
  });
  const xref = size;
  let tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) tail += `${String(off).padStart(10, '0')} 00000 n \n`;
  tail += `trailer\n<< /Size 7 /Root 1 0 R /Encrypt 6 0 R /ID [<${fileId.toString('hex')}><${fileId.toString('hex')}>] >>\nstartxref\n${xref}\n%%EOF\n`;
  chunks.push(Buffer.from(tail));
  return Buffer.concat(chunks);
}
const protectedPdf = makeProtectedPdf('senha-sintetica');
ok(protectedPdf.includes('/Encrypt 6 0 R') && protectedPdf.includes('/Filter /Standard'), 'pdf sintético: dicionário de criptografia presente');
ok(!protectedPdf.includes('Fatura sintetica de teste'), 'pdf sintético: conteúdo não está em texto aberto');
const pdfDir = await mkdtemp(resolve(tmpdir(), 'eddu-correcoes-pdf-'));
const pdfPath = resolve(pdfDir, 'fatura-sintetica-protegida.pdf');
await writeFile(pdfPath, protectedPdf);
const pdfinfo = args => spawnSync('pdfinfo', args, { encoding: 'utf8' });
const noPassword = pdfinfo([pdfPath]);
if (noPassword.error && noPassword.error.code === 'ENOENT') {
  console.log('SKIP pdfinfo indisponível: PDF protegido gerado, abertura externa não conferida');
} else {
  ok(noPassword.status !== 0, 'pdf sintético: sem senha não abre');
  const correct = pdfinfo(['-upw', 'senha-sintetica', pdfPath]);
  ok(correct.status === 0 && /Encrypted:\s+yes/.test(correct.stdout), 'pdf sintético: senha certa abre');
  const wrong = pdfinfo(['-upw', 'senha-errada', pdfPath]);
  ok(wrong.status !== 0, 'pdf sintético: senha errada não abre');
}

/* ---------- 2) Assistente: visível, pensando, vazio/erro com retry ---------- */
ok(assistantSource.includes('.eddu-assistant-msg.ai{align-self:flex-start;max-width:94%;background:#fff8e1;color:#2a1245'), 'assistente: resposta escura sobre creme (não branco no branco)');
ok(assistantSource.includes('.eddu-assistant-chip{') && assistantSource.includes('color:#5b21b6'), 'assistente: chips legíveis na folha clara');
ok(assistantSource.includes('.eddu-assistant-note{margin-top:10px;font-size:12px;color:#6d5a7a}'), 'assistente: notas legíveis na folha clara');

const elements = {
  view: { innerHTML: '' },
  'eddu-assistant-msgs': { scrollTop: 0, scrollHeight: 100 },
  'eddu-assistant-input': { value: 'Como está finanças' }
};
const assistantWindow = {
  __EDDU_NEON_SESSION: true,
  __EDDU_USER_ROLE: 'admin',
  __EDDU_NEON_SESSION_DATA: {},
  EDDU_NEON_GET_ACCESS_TOKEN: async () => 'token-sintetico',
  addEventListener() {},
  views: {},
  toast() {}
};
const assistantDocument = {
  readyState: 'complete',
  activeElement: null,
  getElementById: id => elements[id] || null,
  createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
  head: { appendChild() {} },
  body: { appendChild() {} }
};
const fetchCalls = [];
let resolveFirst;
let fetchImpl = (url, opts) => {
  fetchCalls.push(JSON.parse(opts.body));
  return new Promise(resolvePromise => { resolveFirst = resolvePromise; });
};
new Function('window', 'document', 'fetch', assistantSource)(
  assistantWindow,
  assistantDocument,
  (...args) => fetchImpl(...args)
);
assistantWindow.edduAssistantSend();
await waitFor(() => elements.view.innerHTML.includes('Pensando… consultando os dados do salão.'), 'estado pensando');
ok(true, 'assistente: estado “Pensando…” visível enquanto espera');
await waitFor(() => fetchCalls.length === 1 && typeof resolveFirst === 'function', 'chamada ao assistente');
resolveFirst({ ok: true, status: 200, json: async () => ({ ok: true, department: 'financeiro', answer: '   ' }) });
await waitFor(() => elements.view.innerHTML.includes('respondeu vazio'), 'resposta vazia');
ok(elements.view.innerHTML.includes('Não vou inventar uma resposta'), 'assistente: resposta vazia vira aviso honesto');
ok(elements.view.innerHTML.includes('Tentar de novo') && elements.view.innerHTML.includes('edduAssistantRetry'), 'assistente: resposta vazia oferece tentar de novo');
ok(elements.view.innerHTML.includes('Departamento da última resposta: Financeiro'), 'assistente: roteamento para Financeiro continua visível');

fetchImpl = async (url, opts) => {
  fetchCalls.push(JSON.parse(opts.body));
  return { ok: true, status: 200, json: async () => ({ ok: true, department: 'financeiro', answer: 'Resposta sintética legível.' }) };
};
assistantWindow.edduAssistantRetry();
await waitFor(() => elements.view.innerHTML.includes('Resposta sintética legível.'), 'retry com resposta');
ok(fetchCalls.length === 2 && fetchCalls[1].question === 'Como está finanças' && fetchCalls[1].department === 'auto', 'assistente: retry reenvia a mesma pergunta/departamento');
ok((elements.view.innerHTML.match(/Como está finanças/g) || []).length === 1, 'assistente: retry não duplica a pergunta na tela');

elements['eddu-assistant-input'].value = 'Outra pergunta sintética';
fetchImpl = async (url, opts) => {
  fetchCalls.push(JSON.parse(opts.body));
  return {
    ok: false,
    status: 502,
    json: async () => ({ ok: false, error: 'AI_FAILED', detail: 'falha em https://exemplo.invalid/x?token=segredo-sintetico' })
  };
};
assistantWindow.edduAssistantSend();
await waitFor(() => elements.view.innerHTML.includes('AI_FAILED'), 'erro real');
ok(elements.view.innerHTML.includes('Tentar de novo'), 'assistente: erro oferece tentar de novo');
ok(!elements.view.innerHTML.includes('segredo-sintetico') && elements.view.innerHTML.includes('[endereço removido]'), 'assistente: detalhe do erro é sanitizado');

/* ---------- 3) Aviso de parcela em linguagem humana ---------- */
const toasts = [];
let cronMode = 'none';
const correcoesWindow = {
  toast: message => toasts.push(message),
  views: {
    cronPush16: () => '<h2>CRON + Push + Deep Linking</h2><p>Modo de teste local do Bloco 16. A rotina usa as parcelas existentes e não cria nova cobrança.</p><p>D-3 · D-1 · D0</p><button>▶ Executar CRON agora</button>'
  }
};
correcoesWindow.runCron16 = () => correcoesWindow.toast(
  cronMode === 'none'
    ? 'CRON executado: nenhuma parcela elegível hoje.'
    : 'CRON: D-1 · Cliente Sintética | D0 · Outra Cliente Sintética'
);
new Function('window', correcoesSource)(correcoesWindow);
correcoesWindow.toast('CRON executado: nenhuma parcela elegível hoje.');
ok(toasts.length === 0, 'aviso: verificação automática sem parcela fica em silêncio');
correcoesWindow.runCron16();
ok(toasts.at(-1) === 'Nenhuma parcela para avisar hoje.', 'aviso: verificação manual sem parcela responde em linguagem simples');
cronMode = 'due';
correcoesWindow.runCron16();
ok(toasts.at(-1).includes('Aviso de parcela criado:') && toasts.at(-1).includes('vence amanhã') && toasts.at(-1).includes('vence hoje'), 'aviso: parcela acionável é anunciada em linguagem humana');
ok(!/CRON|D-1|D0/.test(toasts.at(-1)), 'aviso: sem linguagem de máquina no toast acionável');
correcoesWindow.toast('Mensagem comum do app');
ok(toasts.at(-1) === 'Mensagem comum do app', 'aviso: outros toasts passam sem alteração');
const cronHtml = correcoesWindow.views.cronPush16();
ok(cronHtml.includes('Avisos de parcelas') && cronHtml.includes('Verificar parcelas agora') && !/CRON|Deep Linking|D-3|D-1|D0/.test(cronHtml), 'aviso: tela antiga também fala linguagem humana');

console.log(`\nsmoke-correcoes: PASS (${n}/${n})`);
