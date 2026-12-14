/* ED & DU — Envio de e-mail via Gmail API (conta Google dedicada do salão).
   Segredos (painel da Cloudflare, nunca no chat/código): GMAIL_CLIENT_ID,
   GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_SENDER (ex.: "ED & DU <contato@...").
   Sem eles, gmailConfigured() é false e o envio falha com EMAIL_NOT_CONFIGURED —
   o fluxo do visitante continua funcionando no modo degradado (e-mail padrão do Neon). */

function b64url(str) {
  return Buffer.from(str, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeSubject(subject) {
  if (/^[\x20-\x7E]*$/.test(subject)) return subject;
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

export function gmailConfigured(env) {
  return Boolean(env?.GMAIL_CLIENT_ID && env?.GMAIL_CLIENT_SECRET && env?.GMAIL_REFRESH_TOKEN && env?.GMAIL_SENDER);
}

async function getAccessToken(env) {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: env.GMAIL_CLIENT_ID,
    client_secret: env.GMAIL_CLIENT_SECRET,
    refresh_token: env.GMAIL_REFRESH_TOKEN,
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload.access_token) {
    throw new Error('GMAIL_TOKEN_FAILED: ' + String(payload.error || payload.error_description || res.status));
  }
  return payload.access_token;
}

export async function sendGmail(env, { to, subject, text, html }) {
  if (!gmailConfigured(env)) throw new Error('EMAIL_NOT_CONFIGURED');
  const accessToken = await getAccessToken(env);
  const boundary = 'eddu-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const raw = [
    `From: ${env.GMAIL_SENDER}`,
    `To: ${to}`,
    `Subject: ${encodeSubject(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    html,
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n');
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: b64url(raw) }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error('GMAIL_SEND_FAILED: ' + String(payload?.error?.message || payload?.error || res.status));
  }
  return payload;
}

/* Template do e-mail único do visitante: senha inicial + código + botão de confirmação.
   O link abre o app na tela de confirmação com o código já preenchido. */
export function visitorAccessEmail({ appOrigin, name, email, initialPassword, code, expiresAt }) {
  const confirmUrl =
    `${appOrigin}/?entry=confirmar-email&email=${encodeURIComponent(email)}&code=${encodeURIComponent(code)}`;
  const firstName = String(name || '').trim().split(/\s+/)[0] || 'cliente';
  const subject = 'Seu acesso ao ED & DU — senha e código de confirmação';
  const text = [
    `Olá, ${firstName}!`,
    '',
    'Seu acesso ao app do salão ED & DU | Terapia da Beleza está pronto.',
    '',
    `Sua senha inicial: ${initialPassword}`,
    `Seu código de confirmação: ${code}`,
    '',
    'Para confirmar seu e-mail, toque no link abaixo (o código já vem preenchido, é só confirmar):',
    confirmUrl,
    '',
    'Depois de confirmar, entre com seu e-mail e essa senha inicial. Na primeira entrada, o app vai pedir para você trocar a senha.',
    `A senha inicial vale até ${expiresAt}.`,
    '',
    'Se não foi você que pediu esse acesso, ignore este e-mail.',
    '',
    'ED & DU | Terapia da Beleza — Vila Romana, São Paulo — WhatsApp (11) 99210-2905',
  ].join('\n');
  const html = [
    `<p>Olá, <strong>${escapeHtml(firstName)}</strong>!</p>`,
    '<p>Seu acesso ao app do salão <strong>ED &amp; DU | Terapia da Beleza</strong> está pronto.</p>',
    `<p>Sua senha inicial: <strong>${escapeHtml(initialPassword)}</strong><br>Seu código de confirmação: <strong>${escapeHtml(code)}</strong></p>`,
    `<p><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;padding:13px 22px;background:#6d3a86;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">Confirmar meu e-mail</a></p>`,
    '<p>Para confirmar seu e-mail, toque no botão acima (o código já vem preenchido, é só confirmar). Depois de confirmar, entre com seu e-mail e essa senha inicial. Na primeira entrada, o app vai pedir para você trocar a senha.</p>',
    `<p>A senha inicial vale até ${escapeHtml(expiresAt)}.</p>`,
    '<p>Se não foi você que pediu esse acesso, ignore este e-mail.</p>',
    '<p>ED &amp; DU | Terapia da Beleza — Vila Romana, São Paulo — WhatsApp (11) 99210-2905</p>',
  ].join('\n');
  return { subject, text, html, confirmUrl };
}

/* E-mail só com o código (reenvio e contas que não são de visitante). Mesmo link, sem senha. */
export function visitorCodeEmail({ appOrigin, name, email, code }) {
  const confirmUrl =
    `${appOrigin}/?entry=confirmar-email&email=${encodeURIComponent(email)}&code=${encodeURIComponent(code)}`;
  const firstName = String(name || '').trim().split(/\s+/)[0] || 'cliente';
  const subject = 'Seu código de confirmação — ED & DU';
  const text = [
    `Olá, ${firstName}!`,
    '',
    `Seu código de confirmação do ED & DU é: ${code}`,
    '',
    'Para confirmar seu e-mail, toque no link abaixo (o código já vem preenchido, é só confirmar):',
    confirmUrl,
    '',
    'Se não foi você que pediu, ignore este e-mail.',
    '',
    'ED & DU | Terapia da Beleza — WhatsApp (11) 99210-2905',
  ].join('\n');
  const html = [
    `<p>Olá, <strong>${escapeHtml(firstName)}</strong>!</p>`,
    `<p>Seu código de confirmação do ED &amp; DU é: <strong>${escapeHtml(code)}</strong></p>`,
    `<p><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;padding:13px 22px;background:#6d3a86;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">Confirmar meu e-mail</a></p>`,
    '<p>Se não foi você que pediu, ignore este e-mail.</p>',
    '<p>ED &amp; DU | Terapia da Beleza — WhatsApp (11) 99210-2905</p>',
  ].join('\n');
  return { subject, text, html, confirmUrl };
}

/* E-mail só com a senha (modo degradado: o webhook send.otp ainda não está assinado e o
   código chega pelo e-mail padrão do Neon). */
export function visitorPasswordEmail({ name, email, initialPassword, expiresAt }) {
  const firstName = String(name || '').trim().split(/\s+/)[0] || 'cliente';
  const subject = 'Sua senha inicial — ED & DU';
  const text = [
    `Olá, ${firstName}!`,
    '',
    `Sua senha inicial do app ED & DU é: ${initialPassword}`,
    '',
    'Entre com seu e-mail e essa senha. Na primeira entrada, o app vai pedir para você trocar a senha.',
    `A senha inicial vale até ${expiresAt}.`,
    'O código de confirmação de 6 dígitos chegou em outro e-mail (do Neon Auth) — digite-o no app para confirmar seu e-mail.',
    '',
    'Se não foi você que pediu esse acesso, ignore este e-mail.',
    '',
    'ED & DU | Terapia da Beleza — WhatsApp (11) 99210-2905',
  ].join('\n');
  const html = [
    `<p>Olá, <strong>${escapeHtml(firstName)}</strong>!</p>`,
    `<p>Sua senha inicial do app ED &amp; DU é: <strong>${escapeHtml(initialPassword)}</strong></p>`,
    '<p>Entre com seu e-mail e essa senha. Na primeira entrada, o app vai pedir para você trocar a senha.</p>',
    `<p>A senha inicial vale até ${escapeHtml(expiresAt)}.</p>`,
    '<p>O código de confirmação de 6 dígitos chegou em outro e-mail — digite-o no app para confirmar seu e-mail.</p>',
    '<p>Se não foi você que pediu esse acesso, ignore este e-mail.</p>',
    '<p>ED &amp; DU | Terapia da Beleza — WhatsApp (11) 99210-2905</p>',
  ].join('\n');
  return { subject, text, html };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
