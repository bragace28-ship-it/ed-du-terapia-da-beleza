/* ED & DU — Fluxo de visitante: POST /api/client/visitor-start (público).
   Recebe {name, email, phone}, valida, verifica duplicados, gera a senha inicial
   (aleatória criptográfica, 12 caracteres) e a devolve UMA ÚNICA VEZ pela resposta
   HTTPS. A senha fica cifrada em visitor_access (nunca em texto claro) para o
   webhook send.otp do Neon Auth compor o e-mail único. Rate limit: 5 tentativas/hora
   por IP e 3 inícios/dia por e-mail (contados em audit_logs). */
import { neon } from '@neondatabase/serverless';
import {
  normalizeEmail,
  normalizePhone,
  validEmailFormat,
  generateInitialPassword,
  encryptPassword,
  sha256Hex,
} from '../_lib/visitor-crypto.js';
import { ensureVisitorAccessTable, auditVisitorEvent, countVisitorAttempts } from '../_lib/visitor-store.js';

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private' } });

const INITIAL_PASSWORD_VALID_DAYS = 7;
const MAX_PER_HOUR_PER_IP = 5;
const MAX_PER_DAY_PER_EMAIL = 3;

export async function onRequestPost({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' }, 503);
  const origin = request.headers.get('Origin');
  try {
    if (!origin || new URL(origin).origin !== new URL(request.url).origin) {
      return json({ ok: false, error: 'INVALID_ORIGIN' }, 403);
    }
  } catch {
    return json({ ok: false, error: 'INVALID_ORIGIN' }, 403);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'INVALID_BODY' }, 400);
  }
  const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 160);
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  const consent = body.consent === true;
  const nameParts = name.split(' ').filter((p) => p.length >= 2);
  if (nameParts.length < 2) return json({ ok: false, error: 'NAME_REQUIRED' }, 400);
  if (!validEmailFormat(email)) return json({ ok: false, error: 'INVALID_EMAIL' }, 400);
  const phoneDigits = String(body.phone || '').replace(/\D/g, '');
  if (phoneDigits.length < 10 || phoneDigits.length > 11) return json({ ok: false, error: 'INVALID_PHONE' }, 400);
  if (!consent) return json({ ok: false, error: 'CONSENT_REQUIRED' }, 400);

  const sql = neon(env.NEON_DATABASE_URL);
  try {
    await ensureVisitorAccessTable(sql);
    const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '';
    const ipHash = ip ? await sha256Hex(ip) : 'unknown';
    const [perIp, perEmail] = await Promise.all([
      countVisitorAttempts(sql, 'visitor_start', '1 hours', 'ip_hash', ipHash),
      countVisitorAttempts(sql, 'visitor_start', '24 hours', 'email', email),
    ]);
    if (perIp >= MAX_PER_HOUR_PER_IP || perEmail >= MAX_PER_DAY_PER_EMAIL) {
      return json({ ok: false, error: 'TOO_MANY_ATTEMPTS' }, 429);
    }
    await auditVisitorEvent(sql, 'visitor_start', email, { ip_hash: ipHash });

    /* Duplicados, nesta ordem (nunca revelar detalhes além da mensagem genérica). */
    const staff = await sql`SELECT id, role FROM public.app_users
      WHERE lower(email) = ${email} LIMIT 2`;
    if (staff.length > 1 || (staff.length === 1 && !['client', 'cliente'].includes(String(staff[0].role || '').toLowerCase()))) {
      return json({ ok: false, error: 'EMAIL_NOT_AVAILABLE' }, 400);
    }
    const linked = await sql`SELECT id, user_id FROM public.clients WHERE lower(email) = ${email} LIMIT 3`;
    if (linked.length > 1) return json({ ok: false, error: 'EMAIL_NOT_AVAILABLE' }, 400);
    const hasAccess =
      (linked.length === 1 && linked[0].user_id) ||
      (staff.length === 1 && ['client', 'cliente'].includes(String(staff[0].role || '').toLowerCase()));
    if (hasAccess) {
      return json({
        ok: false,
        error: 'EMAIL_ALREADY_HAS_ACCESS',
        message: 'Você já tem acesso — entre com seu e-mail e senha ou toque em Esqueci minha senha.',
      }, 409);
    }
    const linkExisting = linked.length === 1 && !linked[0].user_id;

    const initialPassword = generateInitialPassword();
    const { ciphertextB64, ivB64 } = await encryptPassword(env.NEON_DATABASE_URL, initialPassword);
    const expiresAt = new Date(Date.now() + INITIAL_PASSWORD_VALID_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await sql`INSERT INTO public.visitor_access(email, name, phone, password_ciphertext, password_iv, expires_at, must_change_password, updated_at)
      VALUES(${email}, ${name}, ${phone}, ${ciphertextB64}, ${ivB64}, ${expiresAt}, true, now())
      ON CONFLICT(lower(email)) DO UPDATE SET
        name = EXCLUDED.name, phone = EXCLUDED.phone,
        password_ciphertext = EXCLUDED.password_ciphertext, password_iv = EXCLUDED.password_iv,
        expires_at = EXCLUDED.expires_at, email_sent_at = NULL, email_sent_via = NULL,
        send_count = 0, must_change_password = true, updated_at = now()`;
    return json({ ok: true, initialPassword, expiresAt, linkExisting });
  } catch (error) {
    console.error('EDDU_VISITOR_START_FAILED', String(error?.message || error));
    return json({ ok: false, error: 'VISITOR_START_FAILED' }, 503);
  }
}
