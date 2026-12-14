/* ED & DU — Fluxo de visitante: tabela visitor_access (ponte curta entre a geração da
   senha inicial e o envio do e-mail único) + auditoria. A senha fica cifrada (AES-GCM,
   ver visitor-crypto.js) e é apagada quando a senha é trocada ou expira (máx. 7 dias).
   NUNCA gravar senha, código OTP ou CPF em logs ou em audit_logs. */

export async function ensureVisitorAccessTable(sql) {
  await sql`CREATE TABLE IF NOT EXISTS public.visitor_access (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL,
    name text NOT NULL,
    phone text NOT NULL,
    password_ciphertext text NOT NULL,
    password_iv text NOT NULL,
    expires_at timestamptz NOT NULL,
    email_sent_at timestamptz,
    email_sent_via text,
    send_count integer NOT NULL DEFAULT 0,
    must_change_password boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS visitor_access_email_unique_idx ON public.visitor_access (lower(email))`;
  await sql`CREATE INDEX IF NOT EXISTS visitor_access_expires_idx ON public.visitor_access (expires_at)`;
  await sql`DELETE FROM public.visitor_access WHERE expires_at < now() - interval '1 day'`;
}

export async function getVisitorAccess(sql, email) {
  const rows = await sql`SELECT * FROM public.visitor_access WHERE lower(email) = ${email} LIMIT 1`;
  return rows[0] || null;
}

export async function auditVisitorEvent(sql, action, email, extra) {
  const data = JSON.stringify({ email, ...(extra || {}) });
  await sql`INSERT INTO public.audit_logs(action, entity_type, entity_id, new_data)
    VALUES(${action}, 'visitor_access', NULL, ${data}::jsonb)`;
}

export async function countVisitorAttempts(sql, action, intervalText, field, value) {
  const rows = await sql`SELECT count(*)::int AS n FROM public.audit_logs
    WHERE action = ${action} AND created_at > now() - ${intervalText}::interval
    AND new_data->>${field} = ${value}`;
  return rows[0]?.n || 0;
}
