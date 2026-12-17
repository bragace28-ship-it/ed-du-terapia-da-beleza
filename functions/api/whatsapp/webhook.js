// ED & DU — Webhook do WhatsApp Cloud API (rota B): DESENHO + verificação.
//
// Rota A (preferida se o painel da Meta aceitar): a IA da própria Meta
// chama /api/whatsapp/availability como conector/ferramenta externa.
// Rota B: WhatsApp Cloud API própria — a Meta manda as mensagens da
// cliente para cá e o app responde usando o mesmo motor de agenda.
//
// O que já está pronto SEM credencial: a verificação do webhook
// (GET hub.mode/hub.verify_token/hub.challenge) quando
// WHATSAPP_CLOUD_VERIFY_TOKEN estiver no painel, e erro honesto em tudo
// o resto. O que falta para a rota B funcionar de verdade (só com as
// credenciais do Carlos no painel da Meta): validar a assinatura
// X-Hub-Signature-256 com WHATSAPP_CLOUD_APP_SECRET, interpretar a
// mensagem, conversar (IA) e responder pela Graph API com
// WHATSAPP_CLOUD_ACCESS_TOKEN + WHATSAPP_CLOUD_PHONE_NUMBER_ID.
// Enquanto isso, POST responde 503 honesto — nunca 200 fingindo que a
// mensagem foi tratada. Desenho completo: docs/agenda-whatsapp-contrato.md.

import { constantTimeEqual } from '../_lib/whatsapp-contract.js';

const json = (data, status = 200) => Response.json(data, {
  status,
  headers: { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff' }
});

export function cloudApiConfigured(env = {}) {
  return Boolean(
    env.WHATSAPP_CLOUD_VERIFY_TOKEN
    && env.WHATSAPP_CLOUD_APP_SECRET
    && env.WHATSAPP_CLOUD_ACCESS_TOKEN
    && env.WHATSAPP_CLOUD_PHONE_NUMBER_ID
  );
}

export async function onRequest({ request, env }) {
  if (request.method === 'GET') {
    // Verificação do webhook pela Meta: devolve o challenge só se o
    // verify token bater com o que o Carlos cadastrou no painel.
    if (!env.WHATSAPP_CLOUD_VERIFY_TOKEN) {
      return json({
        ok: false, error: 'WHATSAPP_CLOUD_NOT_CONFIGURED',
        message: 'WhatsApp Cloud API ainda não configurada no painel (falta WHATSAPP_CLOUD_VERIFY_TOKEN).'
      }, 503);
    }
    const url = new URL(request.url);
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token') || '';
    const challenge = url.searchParams.get('hub.challenge') || '';
    if (mode === 'subscribe' && constantTimeEqual(token, env.WHATSAPP_CLOUD_VERIFY_TOKEN)) {
      return new Response(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }
      });
    }
    return json({ ok: false, error: 'VERIFY_TOKEN_MISMATCH', message: 'Token de verificação não confere.' }, 403);
  }
  if (request.method === 'POST') {
    if (!cloudApiConfigured(env)) {
      return json({
        ok: false, error: 'WHATSAPP_CLOUD_NOT_CONFIGURED',
        message: 'WhatsApp Cloud API ainda não configurada: faltam credenciais no painel (WHATSAPP_CLOUD_*). Mensagem não tratada.'
      }, 503);
    }
    // Credenciais presentes, mas o processamento da conversa (assinatura,
    // interpretação e resposta) ainda não foi ligado: erro honesto em vez
    // de 200 silencioso que faria a cliente ficar sem resposta achando
    // que foi atendida.
    return json({
      ok: false, error: 'WHATSAPP_CLOUD_PROCESSING_NOT_ENABLED',
      message: 'Credenciais da Cloud API presentes, mas o atendimento automático ainda não foi ligado nesta frente.'
    }, 503);
  }
  return json({ ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Método não permitido. Use GET ou POST.' }, 405);
}
