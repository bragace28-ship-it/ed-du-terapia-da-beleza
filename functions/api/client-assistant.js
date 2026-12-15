import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from './_lib/neon-jwt.js';
import { MODELS, MAX_TOKENS, clean, classifyAiError, sanitizeDetail } from './_lib/assistant-core.js';
import { clientAssistantPrompt, formatClientContext } from './_lib/client-assistant-core.js';

/* ED & DU — assistente DO CLIENTE (pedido do Carlos, 14/12/2026).
   Separada do assistente da equipe (/api/assistant, só staff): ajuda a
   cliente a agendar e tira dúvidas com contexto restrito — serviços e
   preços do cadastro real, profissionais, os próprios agendamentos e
   pontos da cliente logada. Nenhum dado interno do salão, nenhuma
   anamnese, nenhum dado de outra cliente. Só responde: não agenda, não
   cancela, não muda dados. Motor: Workers AI (env.AI), mesmo vínculo. */

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private', 'Vary': 'Cookie, Authorization' } });

async function linkedClient(sql, user) {
  const rows = await sql`SELECT id FROM public.app_users
    WHERE auth_user_id=${user.id} AND lower(role) IN ('client','cliente')
      AND lower(status) IN ('ativo','active') LIMIT 2`;
  if (rows.length !== 1) return null;
  const clients = await sql`SELECT id,name FROM public.clients WHERE user_id=${user.id} LIMIT 2`;
  return clients.length === 1 ? clients[0] : null;
}

async function buildClientContext(sql, client) {
  const services = await sql`
    SELECT name, COALESCE(price_base, price, 0) AS price, duration_minutes
    FROM public.services WHERE active IS DISTINCT FROM false
    ORDER BY name ASC LIMIT 30`;
  const professionals = await sql`
    SELECT name FROM public.professionals WHERE active IS DISTINCT FROM false
    ORDER BY name ASC LIMIT 10`;
  const appointments = await sql`
    SELECT a.starts_at, a.status, p.name AS professional,
      COALESCE((SELECT string_agg(s.name, ' + ' ORDER BY s.name)
        FROM public.appointment_services aps JOIN public.services s ON s.id = aps.service_id
        WHERE aps.appointment_id = a.id), '') AS services
    FROM public.appointments a
    LEFT JOIN public.professionals p ON p.id = a.professional_id
    WHERE a.client_id = ${client.id} AND a.starts_at >= now()
      AND a.status NOT IN ('cancelled', 'canceled', 'no_show')
    ORDER BY a.starts_at ASC LIMIT 10`;
  const loyalty = await sql`SELECT points_balance FROM public.loyalty_accounts WHERE client_id=${client.id} LIMIT 1`;
  return formatClientContext({
    clientName: client.name,
    points: loyalty.length ? Number(loyalty[0].points_balance || 0) : 0,
    services, professionals, appointments
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED', detail: 'Banco de dados não configurado neste ambiente.' }, 503);
  const auth = await getNeonAuthUser(request, env);
  if (!auth) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
  if (!auth.emailVerified) return json({ ok: false, error: 'EMAIL_NOT_VERIFIED', detail: 'Confirme seu e-mail para usar a assistente.' }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_JSON' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok: false, error: 'INVALID_BODY' }, 400);
  const question = clean(body.question || body.message || '');
  if (question.length < 1 || question.length > 1000) return json({ ok: false, error: 'QUESTION_INVALID' }, 400);
  const history = Array.isArray(body.history)
    ? body.history.filter(m => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant')).slice(-6).map(m => ({ role: m.role, content: clean(m.content).slice(0, 1000) }))
    : [];
  const sql = neon(env.NEON_DATABASE_URL);
  const client = await linkedClient(sql, auth);
  if (!client) return json({ ok: false, error: 'CLIENT_ROLE_REQUIRED', detail: 'A assistente é para a conta de cliente vinculada.' }, 403);
  if (!env.AI) return json({ ok: false, error: 'AI_NOT_CONFIGURED', detail: 'A assistente ainda não foi ligada neste ambiente. Fale com o salão no WhatsApp (11) 99210-2905.' }, 503);
  let context;
  try {
    context = await buildClientContext(sql, client);
  } catch (error) {
    console.error('EDDU_CLIENT_ASSISTANT_CONTEXT_ERROR', String(error?.message || error));
    return json({ ok: false, error: 'CONTEXT_FAILED', detail: 'Não consegui ler seus dados agora: ' + sanitizeDetail(error?.message || error) }, 502);
  }
  const messages = [
    { role: 'system', content: clientAssistantPrompt() },
    { role: 'system', content: 'DADOS PARA RESPONDER (use só estes para preços, durações e datas):\n' + context },
    ...history,
    { role: 'user', content: question }
  ];
  let answer = '', usedModel = '', lastError = null;
  for (const model of MODELS) {
    try {
      const out = await env.AI.run(model, { messages, max_tokens: MAX_TOKENS });
      answer = clean(typeof out?.response === 'string' ? out.response : (out?.response ? JSON.stringify(out.response) : ''));
      if (answer) { usedModel = model; break; }
      lastError = new Error('resposta vazia do modelo ' + model);
    } catch (error) {
      lastError = error;
      console.error('EDDU_CLIENT_ASSISTANT_AI_ERROR', model, String(error?.message || error).slice(0, 300));
      const classified = classifyAiError(String(error?.message || error));
      if (classified.code === 'LIMIT_DAILY') return json({ ok: false, error: classified.code, detail: classified.detail }, classified.status);
    }
  }
  if (!answer) {
    const classified = classifyAiError(lastError?.message || lastError || 'sem resposta');
    return json({ ok: false, error: classified.code, detail: classified.detail }, classified.status);
  }
  return json({ ok: true, answer, model: usedModel });
}
