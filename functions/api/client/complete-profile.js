/* ED & DU — Fluxo de visitante: /api/client/complete-profile.
   GET: estado do cadastro do próprio cliente (JWT) — se CPF/nascimento estão completos,
   se a senha inicial ainda precisa ser trocada e se expirou. Nunca devolve o CPF
   completo (só mascarado) nem a senha.
   POST: JWT + emailVerified obrigatórios.
   - {cpf, birthDate}: valida CPF (11 dígitos + dígitos verificadores) e data de
     nascimento (não futura, idade plausível), verifica unicidade do CPF e grava em
     clients.cpf / clients.birth_date. Nunca devolve o CPF completo.
   - {passwordChanged:true}: limpa o marcador de troca obrigatória da senha inicial
     (apaga o texto cifrado da senha). */
import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';
import { validCpf, maskCpf, normalizeEmail } from '../_lib/visitor-crypto.js';
import { ensureVisitorAccessTable, getVisitorAccess } from '../_lib/visitor-store.js';

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private' } });

async function profileState(sql, auth) {
  const clients = await sql`SELECT id, cpf, birth_date FROM public.clients WHERE user_id = ${auth.id} LIMIT 1`;
  const client = clients[0] || null;
  const visitor = await getVisitorAccess(sql, auth.email);
  const now = Date.now();
  const mustChangePassword = Boolean(visitor?.must_change_password && visitor.expires_at && new Date(visitor.expires_at).getTime() > now);
  const passwordExpired = Boolean(visitor?.must_change_password && visitor.expires_at && new Date(visitor.expires_at).getTime() <= now);
  return {
    client,
    profileComplete: Boolean(client?.cpf && client?.birth_date),
    mustChangePassword,
    passwordExpired,
    cpfMasked: client?.cpf ? maskCpf(client.cpf) : null,
    birthDate: client?.birth_date ? String(client.birth_date).slice(0, 10) : null,
  };
}

export async function onRequestGet({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' }, 503);
  const auth = await getNeonAuthUser(request, env);
  if (!auth) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
  const sql = neon(env.NEON_DATABASE_URL);
  try {
    await ensureVisitorAccessTable(sql);
    const state = await profileState(sql, auth);
    return json({
      ok: true,
      profileComplete: state.profileComplete,
      mustChangePassword: state.mustChangePassword,
      passwordExpired: state.passwordExpired,
      cpfMasked: state.cpfMasked,
      birthDate: state.birthDate,
    });
  } catch (error) {
    console.error('EDDU_COMPLETE_PROFILE_GET_FAILED', String(error?.message || error));
    return json({ ok: false, error: 'COMPLETE_PROFILE_FAILED' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' }, 503);
  const auth = await getNeonAuthUser(request, env);
  if (!auth) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
  if (!auth.emailVerified) return json({ ok: false, error: 'EMAIL_NOT_VERIFIED' }, 403);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'INVALID_BODY' }, 400);
  }
  const sql = neon(env.NEON_DATABASE_URL);
  try {
    await ensureVisitorAccessTable(sql);
    if (body.passwordChanged === true) {
      await sql`UPDATE public.visitor_access
        SET must_change_password = false, password_ciphertext = '', password_iv = '', updated_at = now()
        WHERE lower(email) = ${normalizeEmail(auth.email)}`;
      return json({ ok: true });
    }
    const cpf = String(body.cpf || '').replace(/\D/g, '');
    const birthDate = String(body.birthDate || '').trim().slice(0, 10);
    if (!validCpf(cpf)) return json({ ok: false, error: 'INVALID_CPF' }, 400);
    const birth = new Date(birthDate + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(birth.getTime()) || birth.getTime() > Date.now()) {
      return json({ ok: false, error: 'INVALID_BIRTH_DATE' }, 400);
    }
    const ageYears = (Date.now() - birth.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    if (ageYears > 120) return json({ ok: false, error: 'INVALID_BIRTH_DATE' }, 400);
    const state = await profileState(sql, auth);
    if (!state.client) return json({ ok: false, error: 'CLIENT_NOT_LINKED' }, 409);
    const clash = await sql`SELECT id FROM public.clients WHERE regexp_replace(coalesce(cpf,''), '\\D', '', 'g') = ${cpf} AND user_id IS DISTINCT FROM ${auth.id} LIMIT 1`;
    if (clash.length > 0) return json({ ok: false, error: 'CPF_ALREADY_IN_USE' }, 409);
    await sql`UPDATE public.clients SET cpf = ${cpf}, birth_date = ${birthDate}, updated_at = now() WHERE id = ${state.client.id}`;
    return json({ ok: true, profileComplete: true, cpfMasked: maskCpf(cpf) });
  } catch (error) {
    console.error('EDDU_COMPLETE_PROFILE_FAILED', String(error?.message || error));
    return json({ ok: false, error: 'COMPLETE_PROFILE_FAILED' }, 503);
  }
}
