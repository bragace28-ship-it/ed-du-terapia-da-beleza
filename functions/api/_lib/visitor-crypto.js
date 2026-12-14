/* ED & DU — Fluxo de visitante: criptografia da senha inicial, validações e normalização.
   A senha inicial NUNCA fica em texto claro no banco: é cifrada com AES-GCM e a chave é
   derivada (SHA-256) de NEON_DATABASE_URL — a chave nunca é guardada nem transmitida;
   só as Functions derivam a mesma chave em runtime. */

const KEY_LABEL = 'eddu-visitor-email-key-v1:';
const enc = new TextEncoder();
const dec = new TextDecoder();

export function normalizeEmail(email) {
  return String(email || '').normalize('NFKC').trim().toLowerCase();
}

export function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) return '55' + digits;
  return digits;
}

export function validEmailFormat(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || ''));
}

/* CPF com dígitos verificadores (não só 11 dígitos — o cadastro da equipe só checa o tamanho). */
export function validCpf(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(d)) return false;
  const check = (upto, mult) => {
    let sum = 0;
    for (let i = 0; i < upto; i++) sum += Number(d[i]) * (mult - i);
    const r = (sum * 10) % 11;
    return (r === 10 ? 0 : r) === Number(d[upto]);
  };
  return check(9, 10) && check(10, 11);
}

export function maskCpf(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length !== 11) return '***.***.***-**';
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
export function generateInitialPassword(length = 12) {
  const bytes = new Uint8Array(length * 2);
  for (let attempt = 0; attempt < 10; attempt++) {
    crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < length; i++) out += PASSWORD_ALPHABET[bytes[i] % PASSWORD_ALPHABET.length];
    if (/[A-Za-z]/.test(out) && /[0-9]/.test(out)) return out;
  }
  return 'EDDU-' + Array.from(bytes.slice(0, 8)).map((b) => PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length]).join('');
}

function b64(buf) {
  return Buffer.from(buf).toString('base64');
}
function unb64(str) {
  return new Uint8Array(Buffer.from(String(str), 'base64'));
}

async function deriveKey(databaseUrl) {
  if (!databaseUrl) throw new Error('DATABASE_NOT_CONFIGURED');
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(KEY_LABEL + databaseUrl));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptPassword(databaseUrl, plaintext) {
  const key = await deriveKey(databaseUrl);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(String(plaintext)));
  return { ciphertextB64: b64(data), ivB64: b64(iv) };
}

export async function decryptPassword(databaseUrl, ciphertextB64, ivB64) {
  const key = await deriveKey(databaseUrl);
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(ivB64) },
    key,
    unb64(ciphertextB64)
  );
  return dec.decode(data);
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(value)));
  return Buffer.from(digest).toString('hex');
}
