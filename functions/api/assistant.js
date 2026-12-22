import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from './_lib/neon-jwt.js';
import {
  MODELS, MAX_TOKENS, DEPARTMENTS, STAFF_ROLES, RISK_WORDS,
  clean, dayBounds, routeDepartment, departmentPrompt,
  formatContext, classifyAiError, sanitizeDetail, finalAnswer
} from './_lib/assistant-core.js';

/* ED & DU — IA assistente (inteligência do negócio, dez/2026).
   Só responde e ajuda a pensar: NENHUMA ação, nenhuma mudança de dados,
   nenhuma publicação. Motor: Workers AI da Cloudflare (vínculo env.AI
   ligado no painel; sem ele, AI_NOT_CONFIGURED em vez de silêncio).
   Modelo principal da main com reserva gratuita já medida — ver
   _lib/assistant-core.js. Departamento pode vir 'auto' (roteamento por
   palavras-chave, devolvido na resposta para a tela mostrar).
   Privacidade: contexto só com campos necessários; anamnese somente da
   cliente citada pelo nome, nunca a ficha íntima inteira. */

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private', 'Vary': 'Cookie, Authorization' } });

async function staffUser(sql, auth) {
  const rows = await sql`SELECT id,auth_user_id,name,email,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email} ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
  if (rows.length !== 1) return null;
  const u = rows[0];
  if (!['active', 'ativo'].includes(String(u.status || '').toLowerCase())) return null;
  if (String(u.role || '').toLowerCase() === 'client' || String(u.role || '').toLowerCase() === 'cliente') return null;
  if (!STAFF_ROLES.includes(String(u.role || '').toLowerCase())) return null;
  if (u.auth_user_id && String(u.auth_user_id) !== auth.id) return null;
  if (!u.auth_user_id && !auth.emailVerified) return null; // casou só pelo e-mail
  return u;
}

async function appointmentsBetween(sql, start, end) {
  return sql`
    SELECT a.id, a.starts_at, a.ends_at, a.status, a.notes, c.name AS client_name, p.name AS professional_name,
      COALESCE((SELECT string_agg(s.name, ' + ' ORDER BY s.name) FROM public.appointment_services aps JOIN public.services s ON s.id = aps.service_id WHERE aps.appointment_id = a.id), '') AS services,
      EXISTS (SELECT 1 FROM public.anamneses an WHERE an.client_id = a.client_id) AS has_anamnesis,
      (SELECT t.status FROM public.terms t WHERE t.client_id = a.client_id ORDER BY t.created_at DESC LIMIT 1) AS term_status,
      (SELECT t.signed_at FROM public.terms t WHERE t.client_id = a.client_id ORDER BY t.created_at DESC LIMIT 1) AS term_signed_at
    FROM public.appointments a
    LEFT JOIN public.clients c ON c.id = a.client_id
    LEFT JOIN public.professionals p ON p.id = a.professional_id
    WHERE a.starts_at >= ${start} AND a.starts_at < ${end}
    ORDER BY a.starts_at ASC LIMIT 20`;
}

async function buildContext(sql, department, question) {
  const b = dayBounds();
  const appointments = await appointmentsBetween(sql, b.start, b.end);
  const tomorrow = await appointmentsBetween(sql, b.end, b.tomorrowEnd);
  const week = await sql`SELECT COUNT(*) AS n FROM public.appointments WHERE starts_at >= ${b.start} AND starts_at < ${b.weekEnd}`;

  const payables = await sql`
    SELECT description, supplier, amount, paid_amount, due_at, category FROM public.payables
    WHERE status NOT IN ('Paga', 'Cancelada') ORDER BY due_at ASC NULLS LAST, created_at DESC LIMIT 10`;
  const payableTotal = await sql`
    SELECT COALESCE(SUM(amount - COALESCE(paid_amount, 0)), 0) AS total, COUNT(*) AS n FROM public.payables
    WHERE status NOT IN ('Paga', 'Cancelada')`;
  const overdue = await sql`
    SELECT COALESCE(SUM(amount - COALESCE(paid_amount, 0)), 0) AS total, COUNT(*) AS n FROM public.payables
    WHERE status NOT IN ('Paga', 'Cancelada') AND due_at IS NOT NULL AND due_at < ${b.start}`;

  const receivables = await sql`
    SELECT description, amount, due_date, category FROM public.financial_transactions
    WHERE type = 'receivable' AND direction = 'in' AND status = 'pending'
    ORDER BY due_date ASC NULLS LAST, created_at DESC LIMIT 10`;
  const receivableTotal = await sql`
    SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM public.financial_transactions
    WHERE type = 'receivable' AND direction = 'in' AND status = 'pending'`;

  const month = await sql`
    SELECT direction, status, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM public.financial_transactions
    WHERE created_at >= ${b.monthStart} GROUP BY direction, status ORDER BY direction, status`;
  const byCategory = await sql`
    SELECT COALESCE(category, 'sem categoria') AS category, COALESCE(SUM(amount), 0) AS total FROM public.financial_transactions
    WHERE direction = 'out' AND created_at >= ${b.monthStart} GROUP BY category ORDER BY total DESC LIMIT 8`;

  const openCommands = await sql`
    SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total FROM public.commands
    WHERE status NOT IN ('paid', 'closed', 'cancelled', 'refunded')`;

  const clients = await sql`
    SELECT c.name, MAX(a.starts_at) AS last_visit FROM public.clients c
    LEFT JOIN public.appointments a ON a.client_id = c.id
    WHERE c.active IS DISTINCT FROM false GROUP BY c.id, c.name ORDER BY last_visit DESC NULLS LAST LIMIT 10`;
  const inactiveClients = await sql`
    SELECT c.name, MAX(a.starts_at) AS last_visit FROM public.clients c
    LEFT JOIN public.appointments a ON a.client_id = c.id
    WHERE c.active IS DISTINCT FROM false GROUP BY c.id, c.name
    HAVING MAX(a.starts_at) IS NULL OR MAX(a.starts_at) < ${b.start}::timestamptz - interval '60 days'
    ORDER BY last_visit ASC NULLS FIRST LIMIT 10`;

  const services = await sql`
    SELECT name, COALESCE(price_base, price, 0) AS price FROM public.services
    WHERE active IS DISTINCT FROM false ORDER BY name ASC LIMIT 20`;

  // Risco/termo: SOMENTE cliente citada pelo nome na pergunta. Sem nome,
  // nenhum dado de anamnese é consultado (antes iam 3 clientes quaisquer).
  const needed = department === 'juridico' || RISK_WORDS.test(question || '');
  const riskRows = [];
  if (needed) {
    const knownNames = [...new Set([...appointments, ...tomorrow].map(a => a.client_name).concat(clients.map(c => c.name), inactiveClients.map(c => c.name)).filter(Boolean))];
    const q = String(question || '').toLowerCase();
    const matched = knownNames.filter(n => q.includes(String(n).toLowerCase())).slice(0, 3);
    for (const name of matched) {
      const rows = await sql`
        SELECT c.name,
          (SELECT an.objective FROM public.anamneses an WHERE an.client_id = c.id ORDER BY an.created_at DESC LIMIT 1) AS objective,
          (SELECT an.analysis FROM public.anamneses an WHERE an.client_id = c.id ORDER BY an.created_at DESC LIMIT 1) AS analysis,
          (SELECT an.created_at FROM public.anamneses an WHERE an.client_id = c.id ORDER BY an.created_at DESC LIMIT 1) AS anamnesis_at,
          (SELECT t.status FROM public.terms t WHERE t.client_id = c.id ORDER BY t.created_at DESC LIMIT 1) AS term_status,
          (SELECT t.sent_at FROM public.terms t WHERE t.client_id = c.id ORDER BY t.created_at DESC LIMIT 1) AS term_sent_at,
          (SELECT t.signed_at FROM public.terms t WHERE t.client_id = c.id ORDER BY t.created_at DESC LIMIT 1) AS term_signed_at
        FROM public.clients c WHERE lower(c.name) = lower(${name}) LIMIT 1`;
      if (rows[0]) riskRows.push(rows[0]);
    }
  }

  const enrich = rows => rows.map(a => {
    const notes = String(a.notes || '');
    const field = k => { const m = new RegExp(k + '=([^\\s\\]]+)').exec(notes); try { return m ? decodeURIComponent(m[1]) : null; } catch { return m ? m[1] : null; } };
    return { ...a, client_name: a.client_name || field('nome'), services: a.services || field('servico') || '',
      professional_name: a.professional_name || field('profissional') };
  });
  const todayAppts = enrich(appointments), tomorrowAppts = enrich(tomorrow);
  return { context: formatContext({
    label: b.label, todayISO: b.todayISO,
    appointments: todayAppts, tomorrow: tomorrowAppts, weekCount: week[0]?.n,
    payables, payableTotal: payableTotal[0], overdue: overdue[0],
    receivables, receivableTotal: receivableTotal[0],
    month, byCategory, openCommands: openCommands[0],
    clients, inactiveClients, services,
    risk: { needed, rows: riskRows }
  }), todayAppts };
}

export async function onRequestPost({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED', detail: 'Banco de dados não configurado neste ambiente.' }, 503);
  const auth = await getNeonAuthUser(request, env);
  if (!auth) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_JSON' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok: false, error: 'INVALID_BODY' }, 400);
  const question = clean(body.question || body.message || '');
  if (question.length < 1 || question.length > 1000) return json({ ok: false, error: 'QUESTION_INVALID' }, 400);
  const requested = clean(body.department || 'auto').toLowerCase();
  if (requested !== 'auto' && !DEPARTMENTS.includes(requested)) return json({ ok: false, error: 'DEPARTMENT_INVALID' }, 400);
  const department = requested === 'auto' ? routeDepartment(question) : requested;
  const history = Array.isArray(body.history) ? body.history.filter(m => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant')).slice(-6).map(m => ({ role: m.role, content: clean(m.content).slice(0, 1000) })) : [];
  const sql = neon(env.NEON_DATABASE_URL);
  const user = await staffUser(sql, auth);
  if (!user) return json({ ok: false, error: 'FORBIDDEN' }, 403);
  if (!env.AI) return json({ ok: false, error: 'AI_NOT_CONFIGURED', detail: 'O vínculo de Workers AI ainda não foi ligado no painel da Cloudflare (Pages → ed-du-terapia-da-beleza → Settings → Functions → Bindings → Workers AI, variável AI).' }, 503);
  let context;
  try {
    const built = await buildContext(sql, department, question); context = built.context; var todayAppts = built.todayAppts;
  } catch (error) {
    console.error('EDDU_ASSISTANT_CONTEXT_ERROR', String(error?.message || error));
    return json({ ok: false, error: 'CONTEXT_FAILED', detail: 'Não consegui ler os dados do salão no Neon: ' + sanitizeDetail(error?.message || error) }, 502);
  }
  const messages = [
    { role: 'system', content: departmentPrompt(department) },
    { role: 'system', content: 'DADOS REAIS DO SALÃO (use só estes dados para números e nomes):\n' + context },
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
      const msg = String(error?.message || error);
      console.error('EDDU_ASSISTANT_AI_ERROR', model, msg.slice(0, 300));
      const classified = classifyAiError(msg);
      if (classified.code === 'LIMIT_DAILY') return json({ ok: false, error: classified.code, detail: classified.detail }, classified.status);
      // Outro erro (modelo indisponível etc.): tenta o modelo reserva.
    }
  }
  if (!answer) {
    const classified = classifyAiError(lastError?.message || lastError || 'sem resposta');
    return json({ ok: false, error: classified.code, detail: classified.detail }, classified.status);
  }
  let final = finalAnswer(department, answer);
  // Trava factual: pergunta de agenda de hoje nunca contradiz a fila/agenda.
  if (/hoje|quem vem|agenda|atendimento|cliente/i.test(question) && Array.isArray(todayAppts) && todayAppts.length) {
    const list = todayAppts.map(a => {
      const t = new Date(a.starts_at).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
      const st = String(a.status || '').toLowerCase() === 'requested' ? 'aguardando aprovação' : a.status;
      return t + ' ' + (a.client_name || 'cliente') + (a.services ? ' — ' + a.services : '') + ' (' + st + ')';
    }).join('; ');
    if (/nenhum|não há|nao ha|sem cliente|sem atendimento/i.test(final) || !todayAppts.some(a => a.client_name && final.includes(String(a.client_name).split(' ')[0]))) {
      final = 'Hoje na agenda/fila: ' + list + '. ' + final.replace(/[^.]*nenhum[^.]*\./i, '').trim();
    }
  }
  return json({ ok: true, department, routed: requested === 'auto', answer: final, model: usedModel });
}
