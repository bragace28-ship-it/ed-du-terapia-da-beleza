/* ED & DU — Smoke do fluxo de visitante (só leitura + unidade, sem rede externa real).
   Uso: node scripts/smoke-visitor.mjs (depois de node scripts/build.mjs, para os
   checks do dist). Não cria conta, não envia e-mail, não toca no Neon. */
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { generateKeyPairSync, sign } from 'node:crypto';

let failures = 0;
function check(name, ok, detail = '') {
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}

/* 1. Sintaxe dos arquivos novos/alterados. */
const files = [
  'master/neon-auth-client.js',
  'functions/api/client/visitor-start.js',
  'functions/api/client/visitor-send-access.js',
  'functions/api/client/complete-profile.js',
  'functions/api/webhooks/neon-auth-email.js',
  'functions/api/_lib/visitor-crypto.js',
  'functions/api/_lib/visitor-store.js',
  'functions/api/_lib/gmail.js',
  'functions/api/_lib/neon-webhook.js',
];
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  check('syntax ' + f, r.status === 0, r.status === 0 ? '' : (r.stderr || '').split('\n')[0]);
}
const indexSrc = await readFile('master/index.html', 'utf8');
check('index.html pula portal com entry=agendar', indexSrc.includes("if(_entry==='agendar'||_entry==='confirmar-email')return;"));

/* 2. Unidades das libs. */
const cryptoLib = await import('../functions/api/_lib/visitor-crypto.js');
check('CPF válido aceito', cryptoLib.validCpf('11144477735') === true);
check('CPF com dígitos iguais rejeitado', cryptoLib.validCpf('11111111111') === false);
check('CPF com dígito errado rejeitado', cryptoLib.validCpf('12345678900') === false);
check('CPF curto rejeitado', cryptoLib.validCpf('123') === false);
check('CPF mascarado', cryptoLib.maskCpf('11144477735') === '***.444.777-**');
check('e-mail normalizado', cryptoLib.normalizeEmail('  Joao@Exemplo.COM ') === 'joao@exemplo.com');
check('telefone normalizado', cryptoLib.normalizePhone('(11) 99210-2905') === '5511992102905');
const pwd = cryptoLib.generateInitialPassword();
check('senha inicial: 12 caracteres', pwd.length === 12, pwd);
check('senha inicial: letra + número', /[A-Za-z]/.test(pwd) && /[0-9]/.test(pwd));
check('senha inicial: sem caracteres ambíguos', !/[01lIO]/.test(pwd));
const enc1 = await cryptoLib.encryptPassword('postgres://test:test@localhost/db', pwd);
const dec1 = await cryptoLib.decryptPassword('postgres://test:test@localhost/db', enc1.ciphertextB64, enc1.ivB64);
check('senha cifrada volta igual', dec1 === pwd);
const enc2 = await cryptoLib.encryptPassword('postgres://test:test@localhost/db', pwd);
check('cifragem não determinística (IV aleatório)', enc2.ciphertextB64 !== enc1.ciphertextB64);
let decryptWrongKeyFails = false;
try {
  await cryptoLib.decryptPassword('postgres://other:other@localhost/db', enc1.ciphertextB64, enc1.ivB64);
} catch {
  decryptWrongKeyFails = true;
}
check('decifrar com outra chave falha', decryptWrongKeyFails);

const gmailLib = await import('../functions/api/_lib/gmail.js');
const access = gmailLib.visitorAccessEmail({
  appOrigin: 'https://ed-du-terapia-da-beleza.pages.dev',
  name: 'Maria Silva',
  email: 'maria@example.com',
  initialPassword: 'Abc123Xyz',
  code: '123456',
  expiresAt: '15/12/2026',
});
check('e-mail único traz senha', access.text.includes('Abc123Xyz'));
check('e-mail único traz código', access.text.includes('123456'));
check('e-mail único traz link com código', access.text.includes('entry=confirmar-email') && access.text.includes('code=123456'));
check('e-mail único traz botão Confirmar', access.html.includes('Confirmar meu e-mail'));
check('e-mail único não traz CPF', !access.text.includes('11144477735') && !access.html.includes('11144477735'));
const codeOnly = gmailLib.visitorCodeEmail({
  appOrigin: 'https://ed-du-terapia-da-beleza.pages.dev',
  name: 'Maria Silva',
  email: 'maria@example.com',
  code: '654321',
});
check('e-mail só-código não traz senha', !codeOnly.text.includes('Abc123Xyz') && codeOnly.text.includes('654321'));

/* 3. Verificação da assinatura do webhook (Ed25519 destacado, esquema do Neon). */
const webhookLib = await import('../functions/api/_lib/neon-webhook.js');
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const jwk = publicKey.export({ format: 'jwk' });
jwk.kid = 'test-kid';
const payload = {
  event_id: 'evt-test',
  event_type: 'send.otp',
  timestamp: new Date().toISOString(),
  user: { email: 'maria@example.com', name: 'Maria Silva' },
  event_data: { otp_code: '123456', otp_type: 'email-verification', expires_at: new Date(Date.now() + 300000).toISOString() },
};
const rawBody = JSON.stringify(payload);
const timestamp = String(Date.now());
const headerB64 = Buffer.from(JSON.stringify({ alg: 'EdDSA', kid: 'test-kid', typ: 'JWT' }), 'utf8').toString('base64url');
const payloadB64 = Buffer.from(rawBody, 'utf8').toString('base64url');
const signaturePayloadB64 = Buffer.from(`${timestamp}.${payloadB64}`, 'utf8').toString('base64url');
const signatureB64 = sign(null, Buffer.from(`${headerB64}.${signaturePayloadB64}`), privateKey).toString('base64url');
const signature = `${headerB64}..${signatureB64}`;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  if (String(url).endsWith('/.well-known/jwks.json')) {
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  }
  return realFetch(url);
};
const mockRequest = (body, sig, ts) => ({
  text: async () => body,
  headers: {
    get: (name) => {
      const n = String(name).toLowerCase();
      if (n === 'neon-better-auth-signature') return sig;
      if (n === 'neon-better-auth-signature-kid') return 'test-kid';
      if (n === 'neon-better-auth-timestamp') return ts;
      return null;
    },
  },
});
let verified = null;
try {
  verified = await webhookLib.verifyNeonWebhook(mockRequest(rawBody, signature, timestamp), {});
} catch (error) {
  check('webhook válido verificado', false, String(error?.message || error));
}
check('webhook válido verificado', verified?.event_data?.otp_code === '123456');
let tamperedRejected = false;
try {
  await webhookLib.verifyNeonWebhook(mockRequest(rawBody.replace('123456', '123457'), signature, timestamp), {});
} catch {
  tamperedRejected = true;
}
check('webhook adulterado rejeitado', tamperedRejected);
let staleRejected = false;
try {
  await webhookLib.verifyNeonWebhook(mockRequest(rawBody, signature, String(Date.now() - 10 * 60 * 1000)), {});
} catch {
  staleRejected = true;
}
check('webhook com timestamp velho rejeitado', staleRejected);
globalThis.fetch = realFetch;

/* 4. Checks do artefato construído (quando dist existe). */
let distHtml = '';
try {
  distHtml = await readFile('dist/index.html', 'utf8');
} catch {
  console.log('  SKIP dist checks (rode depois de node scripts/build.mjs)');
}
if (distHtml) {
  check('dist tem modo visitante', distHtml.includes('Entrar como visitante'));
  check('dist tem entry=confirmar-email', distHtml.includes('confirmar-email'));
  check('dist tem entry=agendar', distHtml.includes('agendar'));
  check('dist tem concluir cadastro', distHtml.includes('Concluir cadastro'));
  check('dist tem trocar senha inicial', distHtml.includes('Trocar a senha inicial'));
  check('dist tem visitor-start', distHtml.includes('/api/client/visitor-start'));
  check('dist tem complete-profile', distHtml.includes('/api/client/complete-profile'));
  check('dist não vaza segredo do Gmail', !distHtml.includes('GMAIL_REFRESH_TOKEN') && !distHtml.includes('GMAIL_CLIENT_SECRET'));
  check('dist mantém login', distHtml.includes('client.auth.signIn.email'));
}

if (failures > 0) {
  console.error(`SMOKE VISITOR: FAIL (${failures} falha(s))`);
  process.exit(1);
}
console.log('SMOKE VISITOR: PASS');
