import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';

// ED & DU — Upload de foto da anamnese para o Google Drive do salão.
// Lote dez/2026 (item 2): o navegador compacta a foto (JPEG, máx. 1280 px)
// e envia como data URL; aqui ela vai para o Drive com OAuth refresh-token.
// Sem as variáveis do Drive configuradas, responde 503 DRIVE_NOT_CONFIGURED
// e a anamnese é salva SEM a foto (nunca bloqueia o atendimento).
// Autenticação: mesmo padrão de functions/api/data/[entity].js — Neon Auth
// + app_user ativo com papel de administrador.
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Cookie, Authorization' } });
const MAX_BYTES = 8 * 1024 * 1024;

function checkOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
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

const driveConfigured = env => Boolean(env.GOOGLE_DRIVE_CLIENT_ID && env.GOOGLE_DRIVE_CLIENT_SECRET && env.GOOGLE_DRIVE_REFRESH_TOKEN);
const DRIVE_NOT_CONFIGURED_MESSAGE = 'O Drive do salão ainda não está ligado neste app. A anamnese é salva e a foto fica pendente na ficha para enviar depois — ela não some.';

// Estado honesto para a tela avisar ANTES de a foto ser escolhida.
// Sem credencial: configured:false (nenhum segredo é exposto).
// Com credencial: só administrador ativo confirma o estado.
export async function onRequestGet({ request, env }) {
  if (!driveConfigured(env)) {
    return json({ ok: true, configured: false, folderConfigured: Boolean(env.GOOGLE_DRIVE_FOLDER_ID), message: DRIVE_NOT_CONFIGURED_MESSAGE });
  }
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'NEON_DATABASE_URL_MISSING' }, 500);
  try {
    const sql = neon(env.NEON_DATABASE_URL);
    const authUser = await getNeonAuthUser(request, env);
    if (!authUser) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
    const admin = await applicationAdmin(sql, authUser);
    if (!admin) return json({ ok: false, error: 'FORBIDDEN' }, 403);
    return json({ ok: true, configured: true, folderConfigured: Boolean(env.GOOGLE_DRIVE_FOLDER_ID) });
  } catch (e) {
    return json({ ok: false, error: 'DRIVE_STATUS_ERROR', detail: String((e && e.message) || e || '').slice(0, 200) }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!driveConfigured(env)) {
    return json({ ok: false, error: 'DRIVE_NOT_CONFIGURED', message: DRIVE_NOT_CONFIGURED_MESSAGE }, 503);
  }
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'NEON_DATABASE_URL_MISSING' }, 500);
  if (!checkOrigin(request)) return json({ ok: false, error: 'INVALID_ORIGIN' }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_BODY' }, 400); }
  const isResumable = body?.action === 'resumable';
  const dataUrl = typeof body?.dataUrl === 'string' ? body.dataUrl : '';
  const match = /^data:([A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*\/[A-Za-z0-9!#$&^_.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!isResumable && !match) return json({ ok: false, error: 'INVALID_DATA_URL' }, 400);
  const mimeType = match ? match[1] : String(body?.mimeType || '');
  if (!isResumable && !mimeType.startsWith('image/')) return json({ ok: false, error: 'ONLY_IMAGES_SUPPORTED' }, 400);
  let bytes = null;
  if (!isResumable) {
    try {
      const bin = atob(match[2]);
      if (bin.length > MAX_BYTES) return json({ ok: false, error: 'FILE_TOO_LARGE' }, 413);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch { return json({ ok: false, error: 'INVALID_BASE64' }, 400); }
  }
  try {
    const sql = neon(env.NEON_DATABASE_URL);
    const authUser = await getNeonAuthUser(request, env);
    if (!authUser) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
    const admin = await applicationAdmin(sql, authUser);
    if (!admin) return json({ ok: false, error: 'FORBIDDEN' }, 403);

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
    if (!tokenRes.ok || !tokenOut.access_token) return json({ ok: false, error: 'DRIVE_AUTH_FAILED' }, 502);

    /* Adequações dez/2026 — vídeo da anamnese (ação 'resumable'): o vídeo é
       grande demais para atravessar o Functions em base64. Aqui só é aberta
       a sessão de envio do Drive e devolvida a URL; o navegador envia o
       arquivo direto para o Google. Limite: 32 MB. */
    if (isResumable) {
      const videoMime = String(body?.mimeType || '');
      const videoSize = Number(body?.size || 0);
      if (!videoMime.startsWith('video/')) return json({ ok: false, error: 'ONLY_VIDEOS_SUPPORTED' }, 400);
      if (!(videoSize > 0) || videoSize > 32 * 1024 * 1024) return json({ ok: false, error: 'VIDEO_TOO_LARGE' }, 413);
      const videoName = String(body?.filename || 'video-anamnese.mp4').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'video-anamnese.mp4';
      const videoMeta = { name: videoName, mimeType: videoMime };
      if (env.GOOGLE_DRIVE_FOLDER_ID) videoMeta.parents = [env.GOOGLE_DRIVE_FOLDER_ID];
      const sessRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + tokenOut.access_token,
          'Content-Type': 'application/json',
          'X-Upload-Content-Type': videoMime,
          'X-Upload-Content-Length': String(videoSize)
        },
        body: JSON.stringify(videoMeta)
      });
      const uploadUrl = sessRes.headers.get('Location');
      if (!sessRes.ok || !uploadUrl) return json({ ok: false, error: 'DRIVE_SESSION_FAILED' }, 502);
      return json({ ok: true, uploadUrl });
    }

    const filename = String(body?.filename || 'foto-anamnese.jpg').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'foto-anamnese.jpg';
    const metadata = { name: filename, mimeType };
    if (env.GOOGLE_DRIVE_FOLDER_ID) metadata.parents = [env.GOOGLE_DRIVE_FOLDER_ID];
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', new Blob([bytes], { type: mimeType }), filename);
    const upRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tokenOut.access_token },
      body: form
    });
    const upOut = await upRes.json().catch(() => ({}));
    if (!upRes.ok || !upOut.id) return json({ ok: false, error: 'DRIVE_UPLOAD_FAILED' }, 502);
    return json({ ok: true, fileId: upOut.id, webViewLink: upOut.webViewLink || null, name: upOut.name || filename });
  } catch (e) {
    return json({ ok: false, error: 'DRIVE_UPLOAD_ERROR', detail: String((e && e.message) || e || '').slice(0, 200) }, 500);
  }
}
