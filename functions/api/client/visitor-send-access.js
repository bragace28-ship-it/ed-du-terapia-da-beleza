/* ED & DU — Fluxo de visitante: POST /api/client/visitor-send-access (JWT obrigatório).
   Complemento/fallback do e-mail único: se o webhook send.otp do Neon Auth já enviou o
   e-mail único (senha + código), responde alreadySent:true e NÃO reenvia. Senão (webhook
   ainda não assinado — modo degradado), envia o e-mail do app só com a senha inicial
   (o código chega pelo e-mail padrão do Neon). Reenvio limitado: máx. 3 envios/dia e
   intervalo mínimo de 1h entre envios. Nunca devolve nem registra a senha. */
import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';
import { decryptPassword } from '../_lib/visitor-crypto.js';
import { ensureVisitorAccessTable, getVisitorAccess, auditVisitorEvent } from '../_lib/visitor-store.js';
import { gmailConfigured, sendGmail, visitorPasswordEmail } from '../_lib/gmail.js';

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private' } });

const MAX_SENDS_PER_DAY = 3;
const MIN_RESEND_INTERVAL_MS = 60 * 60 * 1000;

/* GET: só diz se o e-mail de acesso já foi enviado (e se foi o e-mail único do
   webhook). Não envia nada — o navegador usa para mostrar o texto certo na tela
   de confirmação. */
export async function onRequestGet({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' }, 503);
  const auth = await getNeonAuthUser(request, env);
  if (!auth) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
  const sql = neon(env.NEON_DATABASE_URL);
  try {
    await ensureVisitorAccessTable(sql);
    const record = await getVisitorAccess(sql, auth.email);
    if (!record) return json({ ok: true, sent: false, combined: false });
    return json({
      ok: true,
      sent: Boolean(record.email_sent_at),
      combined: record.email_sent_via === 'webhook-combined',
    });
  } catch (error) {
    console.error('EDDU_VISITOR_SEND_ACCESS_GET_FAILED', String(error?.message || error));
    return json({ ok: false, error: 'VISITOR_SEND_ACCESS_FAILED' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' }, 503);
  const auth = await getNeonAuthUser(request, env);
  if (!auth) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
  if (!auth.emailVerified) return json({ ok: false, error: 'EMAIL_NOT_VERIFIED' }, 403);
  const sql = neon(env.NEON_DATABASE_URL);
  try {
    await ensureVisitorAccessTable(sql);
    const record = await getVisitorAccess(sql, auth.email);
    if (!record) return json({ ok: false, error: 'VISITOR_ACCESS_NOT_FOUND' }, 404);
    if (new Date(record.expires_at).getTime() <= Date.now()) {
      return json({ ok: false, error: 'INITIAL_PASSWORD_EXPIRED' }, 410);
    }
    if (record.email_sent_via === 'webhook-combined') {
      return json({ ok: true, alreadySent: true, combined: true });
    }
    if (record.email_sent_at) {
      const sinceLastSend = Date.now() - new Date(record.email_sent_at).getTime();
      if (sinceLastSend < MIN_RESEND_INTERVAL_MS) return json({ ok: true, alreadySent: true, combined: false });
      if (Number(record.send_count || 0) >= MAX_SENDS_PER_DAY) {
        return json({ ok: false, error: 'TOO_MANY_RESENDS' }, 429);
      }
    }
    if (!gmailConfigured(env)) return json({ ok: false, error: 'EMAIL_NOT_CONFIGURED' }, 503);
    const initialPassword = await decryptPassword(env.NEON_DATABASE_URL, record.password_ciphertext, record.password_iv);
    const expiresAt = new Date(record.expires_at).toLocaleDateString('pt-BR');
    const message = visitorPasswordEmail({
      name: record.name,
      email: auth.email,
      initialPassword,
      expiresAt,
    });
    await sendGmail(env, { to: auth.email, subject: message.subject, text: message.text, html: message.html });
    await sql`UPDATE public.visitor_access
      SET email_sent_at = now(), email_sent_via = 'visitor-send-access',
          send_count = send_count + 1, updated_at = now()
      WHERE id = ${record.id}`;
    await auditVisitorEvent(sql, 'visitor_email_sent', auth.email, { via: 'visitor-send-access' });
    return json({ ok: true, alreadySent: false, combined: false });
  } catch (error) {
    console.error('EDDU_VISITOR_SEND_ACCESS_FAILED', String(error?.message || error));
    return json({ ok: false, error: 'VISITOR_SEND_ACCESS_FAILED' }, 503);
  }
}
