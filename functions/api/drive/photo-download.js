import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';

// ED & DU — Download de foto/vídeo da anamnese e da galeria antes/depois.
// Adequações dez/2026: as fotos vivem no Drive do salão e NUNCA ficam
// públicas. O navegador não pode mandar Authorization num <img>, então o
// fluxo é em dois passos:
//   POST {fileId} com Bearer  → devolve uma URL assinada (10 min)
//   GET  ?fileId&sig&exp      → valida a assinatura e devolve o arquivo
// A assinatura é HMAC-SHA256 sobre "fileId:exp" com chave derivada de
// NEON_DATABASE_URL (mesmo padrão do visitor-crypto). O arquivo só é
// servido se estiver referenciado no Neon (anamneses.files ou
// before_after_gallery.*_ref). Quem pode assinar: administrador ativo, ou
// o próprio cliente vinculado (clients.user_id / e-mail) — e só os arquivos
// dos registros dele. Range é repassado para o Drive (vídeo busca/seek).
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Cookie, Authorization' } });
const FILE_ID_RE = /^[A-Za-z0-9_-]{10,}$/;
const SIGN_TTL_SECONDS = 600;
const REF_PREFIXES = ['drive:', 'drive-before:', 'drive-after:', 'drive-video:'];

async function hmacKey(env) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(env.NEON_DATABASE_URL || '')));
  return crypto.subtle.importKey('raw', digest, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
function b64url(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function signUrl(fileId, exp, env) {
  const key = await hmacKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(fileId + ':' + exp));
  return b64url(sig);
}
async function verifySig(fileId, exp, sig, env) {
  try {
    const key = await hmacKey(env);
    const raw = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    return await crypto.subtle.verify('HMAC', key, raw, new TextEncoder().encode(fileId + ':' + exp));
  } catch { return false; }
}

async function applicationAdmin(sql, authUser) {
  const rows = await sql`SELECT id, auth_user_id, name, email, role, status FROM public.app_users WHERE auth_user_id = ${authUser.id} OR lower(email) = ${authUser.email} ORDER BY CASE WHEN auth_user_id = ${authUser.id} THEN 0 ELSE 1 END LIMIT 2`;
  if (rows.length !== 1) return null;
  if (!rows[0].auth_user_id && !authUser.emailVerified) return null; // casou só pelo e-mail
  const user = rows[0];
  if (!['active', 'ativo'].includes(String(user.status || '').toLowerCase())) return null;
  if (user.auth_user_id && String(user.auth_user_id) !== authUser.id) return null;
  if (!['admin', 'owner', 'super_admin', 'administrator'].includes(String(user.role || '').toLowerCase())) return null;
  return user;
}

// client_ids dos registros do Neon que referenciam este arquivo.
async function referencingClientIds(sql, fileId) {
  const ids = new Set();
  const refs = REF_PREFIXES.map(p => p + fileId);
  for (const ref of refs) {
    const a = await sql`SELECT client_id FROM public.anamneses WHERE files @> ${JSON.stringify([ref])}::jsonb`;
    for (const r of a) if (r.client_id) ids.add(String(r.client_id));
    const g = await sql`SELECT client_id FROM public.before_after_gallery WHERE before_ref = ${ref} OR after_ref = ${ref} OR collage_ref = ${ref}`;
    for (const r of g) if (r.client_id) ids.add(String(r.client_id));
  }
  // Frente 7 (dez/2026): foto de referência do agendamento — o marcador
  // [foto-ref:drive:<id>] vive em appointments.notes.
  const ap = await sql`SELECT client_id FROM public.appointments WHERE notes LIKE ${'%[foto-ref:drive:' + fileId + ']%'}`;
  for (const r of ap) if (r.client_id) ids.add(String(r.client_id));
  return [...ids];
}

async function driveAccessToken(env) {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_DRIVE_CLIENT_ID,
      client_secret: env.GOOGLE_DRIVE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_DRIVE_REFRESH_TOKEN,
      grant_type: 'refresh_token'
    })
  });
  const tokenOut = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenOut.access_token) return null;
  return tokenOut.access_token;
}

export async function onRequestPost({ request, env }) {
  if (!env.GOOGLE_DRIVE_CLIENT_ID || !env.GOOGLE_DRIVE_CLIENT_SECRET || !env.GOOGLE_DRIVE_REFRESH_TOKEN) {
    return json({ ok: false, error: 'DRIVE_NOT_CONFIGURED' }, 503);
  }
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'NEON_DATABASE_URL_MISSING' }, 500);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_BODY' }, 400); }
  const fileId = String(body?.fileId || '');
  if (!FILE_ID_RE.test(fileId)) return json({ ok: false, error: 'INVALID_FILE_ID' }, 400);
  try {
    const sql = neon(env.NEON_DATABASE_URL);
    const authUser = await getNeonAuthUser(request, env);
    if (!authUser) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
    const clientIds = await referencingClientIds(sql, fileId);
    if (!clientIds.length) return json({ ok: false, error: 'FILE_NOT_FOUND' }, 404);
    const admin = await applicationAdmin(sql, authUser);
    if (!admin) {
      const appUser = await sql`SELECT id FROM public.app_users WHERE auth_user_id = ${authUser.id} OR lower(email) = ${authUser.email} LIMIT 1`;
      const appUserId = appUser.length ? String(appUser[0].id) : null;
      const mine = [];
      if (appUserId) mine.push(...await sql`SELECT id FROM public.clients WHERE user_id = ${appUserId}`);
      mine.push(...await sql`SELECT id FROM public.clients WHERE lower(email) = ${authUser.email}`);
      const myIds = new Set(mine.map(r => String(r.id)));
      if (!clientIds.some(id => myIds.has(id))) return json({ ok: false, error: 'FORBIDDEN' }, 403);
    }
    const exp = Math.floor(Date.now() / 1000) + SIGN_TTL_SECONDS;
    const sig = await signUrl(fileId, exp, env);
    return json({ ok: true, url: '/api/drive/photo-download?fileId=' + encodeURIComponent(fileId) + '&exp=' + exp + '&sig=' + sig, expiresIn: SIGN_TTL_SECONDS });
  } catch (e) {
    return json({ ok: false, error: 'DOWNLOAD_ERROR', detail: String((e && e.message) || e || '').slice(0, 200) }, 500);
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const fileId = String(url.searchParams.get('fileId') || '');
  const exp = Number(url.searchParams.get('exp') || 0);
  const sig = String(url.searchParams.get('sig') || '');
  if (!FILE_ID_RE.test(fileId) || !Number.isFinite(exp) || !sig) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
  if (Math.floor(Date.now() / 1000) > exp) return json({ ok: false, error: 'LINK_EXPIRED' }, 401);
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'NEON_DATABASE_URL_MISSING' }, 500);
  if (!await verifySig(fileId, exp, sig, env)) return json({ ok: false, error: 'INVALID_SIGNATURE' }, 401);
  if (!env.GOOGLE_DRIVE_CLIENT_ID || !env.GOOGLE_DRIVE_CLIENT_SECRET || !env.GOOGLE_DRIVE_REFRESH_TOKEN) {
    return json({ ok: false, error: 'DRIVE_NOT_CONFIGURED' }, 503);
  }
  try {
    const sql = neon(env.NEON_DATABASE_URL);
    const clientIds = await referencingClientIds(sql, fileId);
    if (!clientIds.length) return json({ ok: false, error: 'FILE_NOT_FOUND' }, 404);
    const accessToken = await driveAccessToken(env);
    if (!accessToken) return json({ ok: false, error: 'DRIVE_AUTH_FAILED' }, 502);
    const headers = { Authorization: 'Bearer ' + accessToken };
    const range = request.headers.get('Range');
    if (range) headers.Range = range;
    const driveRes = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media', { headers });
    if (!driveRes.ok) return json({ ok: false, error: 'DRIVE_FETCH_FAILED', status: driveRes.status }, 502);
    const outHeaders = new Headers();
    const contentType = driveRes.headers.get('Content-Type');
    if (contentType) outHeaders.set('Content-Type', contentType);
    const contentLength = driveRes.headers.get('Content-Length');
    if (contentLength) outHeaders.set('Content-Length', contentLength);
    const contentRange = driveRes.headers.get('Content-Range');
    if (contentRange) outHeaders.set('Content-Range', contentRange);
    outHeaders.set('Cache-Control', 'private, max-age=600');
    outHeaders.set('X-Content-Type-Options', 'nosniff');
    return new Response(driveRes.body, { status: driveRes.status, headers: outHeaders });
  } catch (e) {
    return json({ ok: false, error: 'DOWNLOAD_ERROR', detail: String((e && e.message) || e || '').slice(0, 200) }, 500);
  }
}
