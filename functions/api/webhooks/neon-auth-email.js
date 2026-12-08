/* ED & DU — Webhook do Neon Auth: POST /api/webhooks/neon-auth-email.
   Assina o evento send.otp do Managed Better Auth (Neon Docs, "Customize emails"):
   quando o Neon precisa entregar um código, ele pula o e-mail padrão dele e chama
   este handler com o código no payload. O handler verifica a assinatura Ed25519
   (JWKS) e envia o e-mail pelo Gmail API da conta dedicada do salão.
   - Visitante com senha inicial pendente: UM e-mail só (senha + código + botão
     "Confirmar meu e-mail" com o código pré-preenchido).
   - Qualquer outro OTP: e-mail só com o código (mesmo link de confirmação).
   Sem Gmail configurado responde 503 (o Neon tenta de novo) — por isso o webhook só
   deve ser assinado no Neon Console DEPOIS do Gmail configurado (ver SETUP-EMAIL.md).
   Nunca registra código, senha ou CPF em logs. */
import { neon } from '@neondatabase/serverless';
import { verifyNeonWebhook } from '../_lib/neon-webhook.js';
import { decryptPassword, normalizeEmail } from '../_lib/visitor-crypto.js';
import { ensureVisitorAccessTable, getVisitorAccess, auditVisitorEvent } from '../_lib/visitor-store.js';
import { gmailConfigured, sendGmail, visitorAccessEmail, visitorCodeEmail } from '../_lib/gmail.js';

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private' } });

export async function onRequestPost({ request, env }) {
  let payload;
  try {
    payload = await verifyNeonWebhook(request, env);
  } catch (error) {
    console.error('EDDU_NEON_AUTH_WEBHOOK_REJECTED', String(error?.message || error));
    return json({ ok: false, error: 'WEBHOOK_SIGNATURE_INVALID' }, 401);
  }
  if (payload?.event_type !== 'send.otp') {
    return json({ ok: true, ignored: true });
  }
  const email = normalizeEmail(payload?.user?.email);
  const code = String(payload?.event_data?.otp_code || '').trim();
  const otpType = String(payload?.event_data?.otp_type || '');
  if (!email || !/^\d{4,10}$/.test(code)) {
    return json({ ok: false, error: 'INVALID_WEBHOOK_PAYLOAD' }, 400);
  }
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' }, 503);
  if (!gmailConfigured(env)) return json({ ok: false, error: 'EMAIL_NOT_CONFIGURED' }, 503);
  const sql = neon(env.NEON_DATABASE_URL);
  try {
    await ensureVisitorAccessTable(sql);
    const appOrigin = new URL(request.url).origin;
    const record = await getVisitorAccess(sql, email);
    const pending =
      record &&
      !record.email_sent_at &&
      record.email_sent_via !== 'webhook-combined' &&
      record.password_ciphertext &&
      new Date(record.expires_at).getTime() > Date.now();
    if (pending) {
      const initialPassword = await decryptPassword(env.NEON_DATABASE_URL, record.password_ciphertext, record.password_iv);
      const expiresAt = new Date(record.expires_at).toLocaleDateString('pt-BR');
      const message = visitorAccessEmail({
        appOrigin,
        name: record.name,
        email,
        initialPassword,
        code,
        expiresAt,
      });
      await sendGmail(env, { to: email, subject: message.subject, text: message.text, html: message.html });
      await sql`UPDATE public.visitor_access
        SET email_sent_at = now(), email_sent_via = 'webhook-combined', send_count = send_count + 1, updated_at = now()
        WHERE id = ${record.id}`;
      await auditVisitorEvent(sql, 'visitor_email_sent', email, { via: 'webhook-combined', otp_type: otpType });
      return json({ ok: true, sent: 'combined' });
    }
    const name = record?.name || payload?.user?.name || '';
    const message = visitorCodeEmail({ appOrigin, name, email, code });
    await sendGmail(env, { to: email, subject: message.subject, text: message.text, html: message.html });
    await auditVisitorEvent(sql, 'auth_otp_email_sent', email, { otp_type: otpType });
    return json({ ok: true, sent: 'code-only' });
  } catch (error) {
    console.error('EDDU_NEON_AUTH_WEBHOOK_FAILED', String(error?.message || error));
    return json({ ok: false, error: 'NEON_AUTH_WEBHOOK_FAILED' }, 503);
  }
}
