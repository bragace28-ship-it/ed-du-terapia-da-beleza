/* ED & DU — Verificação da assinatura dos webhooks do Neon Auth (Managed Better Auth).
   Esquema oficial (Neon Docs, "Customize emails"): JWS destacado Ed25519.
   Headers: neon-better-auth-signature (headerB64..signatureB64),
   neon-better-auth-signature-kid, neon-better-auth-timestamp.
   Entrada assinada: base64url(timestamp + "." + base64url(corpo)). A chave pública vem
   do JWKS em {AUTH_URL}/.well-known/jwks.json. Nenhum segredo compartilhado. */
import { importJWK, flattenedVerify } from 'jose';

const DEFAULT_AUTH_URL = 'https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const MAX_AGE_MS = 5 * 60 * 1000;
const jwksCache = new Map();

function b64url(input) {
  const bytes = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function authUrlFor(env) {
  const candidate = String(env?.NEON_AUTH_URL || DEFAULT_AUTH_URL).trim();
  try {
    const url = new URL(candidate);
    if (url.protocol === 'https:' && url.hostname.endsWith('.neon.tech') && url.pathname.endsWith('/neondb/auth')) {
      return url.toString().replace(/\/+$/, '');
    }
  } catch {}
  return DEFAULT_AUTH_URL;
}

async function getJwks(authUrl) {
  const cached = jwksCache.get(authUrl);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.jwks;
  const res = await fetch(authUrl + '/.well-known/jwks.json', { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('NEON_JWKS_FETCH_FAILED: ' + res.status);
  const jwks = await res.json();
  if (!Array.isArray(jwks?.keys)) throw new Error('NEON_JWKS_INVALID');
  jwksCache.set(authUrl, { at: Date.now(), jwks });
  return jwks;
}

/* Verifica a assinatura e devolve o payload JSON. Lança Error em qualquer falha. */
export async function verifyNeonWebhook(request, env) {
  const rawBody = await request.text();
  const signature = request.headers.get('neon-better-auth-signature') || '';
  const kid = request.headers.get('neon-better-auth-signature-kid') || '';
  const timestamp = request.headers.get('neon-better-auth-timestamp') || '';
  if (!signature || !kid || !timestamp) throw new Error('NEON_WEBHOOK_MISSING_HEADERS');
  const ageMs = Date.now() - Number(timestamp);
  if (!Number.isFinite(ageMs) || ageMs > MAX_AGE_MS || ageMs < -60 * 1000) {
    throw new Error('NEON_WEBHOOK_TIMESTAMP_TOO_OLD');
  }
  const [headerB64, emptyPayload, signatureB64] = signature.split('.');
  if (!headerB64 || emptyPayload !== '' || !signatureB64) throw new Error('NEON_WEBHOOK_BAD_SIGNATURE_FORMAT');
  const authUrl = authUrlFor(env);
  const jwks = await getJwks(authUrl);
  const jwk = jwks.keys.find((k) => k.kid === kid);
  if (!jwk) throw new Error('NEON_WEBHOOK_UNKNOWN_KEY');
  const publicKey = await importJWK(jwk, 'EdDSA');
  const payloadB64 = b64url(rawBody);
  const signaturePayloadB64 = b64url(`${timestamp}.${payloadB64}`);
  await flattenedVerify({ protected: headerB64, payload: signaturePayloadB64, signature: signatureB64 }, publicKey);
  return JSON.parse(rawBody);
}
