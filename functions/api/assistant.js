import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from './_lib/neon-jwt.js';

/* ED & DU — IA assistente (inteligência do negócio, v1, dez/2026).
   Só responde e ajuda a pensar: NENHUMA ação, nenhuma mudança de dados,
   nenhuma publicação. O motor é o Workers AI da Cloudflare, com uso contabilizado conforme o plano e a tabela de preços vigente, modelo
   @cf/google/gemma-4-26b-a4b-it. O vínculo de IA (env.AI) é
   configurado no painel da Cloudflare (Pages → projeto → Settings →
   Functions → Bindings → Workers AI, variável AI); sem ele, o endpoint
   responde AI_NOT_CONFIGURED em vez de falhar em silêncio.
   Privacidade: o contexto leva só os campos necessários para responder.
   A anamnese NUNCA vai inteira: os campos íntimos (fórmula privada,
   notas privadas e arquivos) não são selecionados em nenhuma consulta. */

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const MAX_TOKENS = 512;
const DEPARTMENTS = ['financeiro', 'comercial', 'marketing', 'influencer', 'juridico'];
const STAFF_ROLES = ['admin', 'manager', 'receptionist', 'finance', 'professional', 'owner', 'super_admin', 'administrator'];
const RISK_WORDS = /(risco|alerg|gestan|grávid|gravid|químic|quimic|termo|responsab|reação|reacao|anamnese|ficha)/i;

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private', 'Vary': 'Cookie, Authorization' } });
const clean = v => String(v ?? '').trim();
const money = v => 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',');
const trunc = (v, n) => { const s = clean(v); return s.length > n ? s.slice(0, n) + '…' : s; };
const esc = v => String(v ?? '').replace(/["\\]/g, '');
// O driver do Neon devolve timestamptz como Date; os horários do salão são
// gravados em UTC e mostrados como gravados (ex.: 13:00), sem conversão.
const timeOf = v => { try { return new Date(v).toISOString().slice(11, 16); } catch { return ''; } };
const dateOf = v => { try { return new Date(v).toISOString().slice(0, 10); } catch { return ''; } };

function saoPauloParts(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
  const [y, m, day] = fmt.format(d).split('-').map(Number);
  return { y, m, day };
}
function dayBounds() {
  const { y, m, day } = saoPauloParts();
  const pad = n => String(n).padStart(2, '0');
  const start = `${y}-${pad(m)}-${pad(day)}T00:00:00-03:00`;
  const next = new Date(Date.UTC(y, m - 1, day + 1));
  const end = `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}T00:00:00-03:00`;
  const monthStart = `${y}-${pad(m)}-01T00:00:00-03:00`;
  return { start, end, monthStart, label: `${pad(day)}/${pad(m)}/${y}` };
}

async function staffUser(sql, auth) {
  const rows = await sql`SELECT id,auth_user_id,name,email,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email} ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
  if (rows.length !== 1) return null;
  const u = rows[0];
  if (!['active', 'ativo'].includes(String(u.status || '').toLowerCase())) return null;
  if (String(u.role || '').toLowerCase() === 'client' || String(u.role || '').toLowerCase() === 'cliente') return null;
  if (!STAFF_ROLES.includes(String(u.role || '').toLowerCase())) return null;
  return u;
}

function departmentPrompt(department) {
  const base = 'Você é o assistente do salão ED & DU | Terapia da Beleza (Vila Romana, São Paulo). Responda em português, linguagem simples e direta, em poucas frases curtas. Use SÓ os dados do contexto para números, nomes, datas e valores; se o dado não estiver no contexto, diga que não há registro e mande conferir no app — nunca invente. Você só responde e ajuda a pensar: não executa ações, não muda dados, não publica nada.';
  const prompts = {
    financeiro: base + ' Departamento FINANCEIRO: ajude com contas a pagar e a receber, fluxo de caixa, o que está atrasado, gastos por categoria, quanto entrou e saiu no mês e margem dos pacotes. Mostre os valores do contexto e o que vence primeiro.',
    comercial: base + ' Departamento COMERCIAL: ajude com preços, pacotes, o que oferecer para cada cliente, upsell (ex.: quem fez um serviço pode fechar o combo) e retenção. Use os serviços e preços do contexto e o histórico das clientes.',
    marketing: base + ' Departamento MARKETING: ajude com promoções, campanhas e ideias para atrair cliente nova e trazer de volta quem sumiu. Escreva textos prontos para copiar quando pedirem.',
    influencer: base + ' Departamento INFLUENCER DIGITAL: ajude com ideias de conteúdo, legendas, roteiros de Reels e Stories e calendário de posts. Escreva o texto pronto quando pedirem.',
    juridico: base + ' Departamento JURÍDICO: ajude a escrever e revisar textos simples (termo de responsabilidade, regras do salão, políticas) e explique em linguagem simples. AVISO OBRIGATÓRIO: você NÃO é advogado e isto NÃO é parecer jurídico; decisão importante e documento que vale dinheiro sempre passam por um advogado de verdade. Quando o contexto trouxer risco da anamnese (alergia, condição, gestação, reação anterior), sinalize o risco ANTES de qualquer procedimento e peça para conferir a anamnese no app. Quando não houver anamnese, o risco é DESCONHECIDO — não afirme que há risco nem que não há; peça para fazer a anamnese antes. Quando o termo de responsabilidade estiver faltando ou desatualizado, avise. Nunca afirme que uma cliente não tem alergia ou que o termo está assinado se o contexto não mostrar isso.'
  };
  return prompts[department] || base;
}

async function buildContext(sql, department, question) {
  const { start, end, monthStart, label } = dayBounds();
  const lines = [`Salão ED & DU | Terapia da Beleza — hoje é ${label} (America/Sao_Paulo).`];

  const appointments = await sql`
    SELECT a.id, a.starts_at, a.ends_at, a.status, c.name AS client_name, p.name AS professional_name,
      COALESCE((SELECT string_agg(s.name, ' + ' ORDER BY s.name) FROM public.appointment_services aps JOIN public.services s ON s.id = aps.service_id WHERE aps.appointment_id = a.id), '') AS services,
      EXISTS (SELECT 1 FROM public.anamneses an WHERE an.client_id = a.client_id) AS has_anamnesis,
      (SELECT t.status FROM public.terms t WHERE t.client_id = a.client_id ORDER BY t.created_at DESC LIMIT 1) AS term_status,
      (SELECT t.signed_at FROM public.terms t WHERE t.client_id = a.client_id ORDER BY t.created_at DESC LIMIT 1) AS term_signed_at
    FROM public.appointments a
    LEFT JOIN public.clients c ON c.id = a.client_id
    LEFT JOIN public.professionals p ON p.id = a.professional_id
    WHERE a.starts_at >= ${start} AND a.starts_at < ${end}
    ORDER BY a.starts_at ASC LIMIT 20`;
  if (appointments.length) {
    lines.push('AGENDAMENTOS DE HOJE (' + appointments.length + '):');
    for (const a of appointments) {
      lines.push(`- ${timeOf(a.starts_at)} · ${a.client_name || 'sem cliente'} · ${a.services || 'sem serviço'} · ${a.professional_name || 'sem profissional'} · ${a.status || ''} · anamnese: ${a.has_anamnesis ? 'sim' : 'não'} · termo: ${a.term_signed_at ? 'assinado' : (a.term_status || 'faltando')}`);
    }
  } else {
    lines.push('AGENDAMENTOS DE HOJE: nenhum.');
  }

  const payables = await sql`
    SELECT description, supplier, amount, paid_amount, due_at, category FROM public.payables
    WHERE status NOT IN ('Paga', 'Cancelada') ORDER BY due_at ASC NULLS LAST, created_at DESC LIMIT 10`;
  const payableTotal = await sql`
    SELECT COALESCE(SUM(amount - COALESCE(paid_amount, 0)), 0) AS total, COUNT(*) AS n FROM public.payables
    WHERE status NOT IN ('Paga', 'Cancelada')`;
  lines.push(`CONTAS A PAGAR EM ABERTO: ${payableTotal[0]?.n || 0} conta(s), total a pagar ${money(payableTotal[0]?.total)} (valor menos o já pago).`);
  for (const p of payables) lines.push(`- ${p.description || 'sem descrição'} · ${p.supplier || 'sem fornecedor'} · ${money(p.amount)} · vence ${dateOf(p.due_at) || 'sem data'} · ${p.category || 'sem categoria'}`);

  const receivables = await sql`
    SELECT description, amount, due_date, category FROM public.financial_transactions
    WHERE type = 'receivable' AND direction = 'in' AND status = 'pending'
    ORDER BY due_date ASC NULLS LAST, created_at DESC LIMIT 10`;
  const receivableTotal = await sql`
    SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM public.financial_transactions
    WHERE type = 'receivable' AND direction = 'in' AND status = 'pending'`;
  lines.push(`CONTAS A RECEBER PENDENTES: ${receivableTotal[0]?.n || 0} lançamento(s), total ${money(receivableTotal[0]?.total)}.`);
  for (const r of receivables) lines.push(`- ${r.description || 'sem descrição'} · ${money(r.amount)} · vence ${dateOf(r.due_date) || 'sem data'} · ${r.category || 'sem categoria'}`);

  const month = await sql`
    SELECT direction, status, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM public.financial_transactions
    WHERE created_at >= ${monthStart} GROUP BY direction, status ORDER BY direction, status`;
  const monthText = month.map(m => `${m.direction === 'in' ? 'entradas' : 'saídas'} ${m.status}: ${money(m.total)} (${m.n})`).join('; ') || 'sem movimento';
  lines.push('MOVIMENTO DO MÊS (financeiro, desde o dia 1): ' + monthText + '.');

  const byCategory = await sql`
    SELECT COALESCE(category, 'sem categoria') AS category, COALESCE(SUM(amount), 0) AS total FROM public.financial_transactions
    WHERE direction = 'out' AND created_at >= ${monthStart} GROUP BY category ORDER BY total DESC LIMIT 8`;
  if (byCategory.length) lines.push('GASTOS DO MÊS POR CATEGORIA: ' + byCategory.map(c => `${c.category} ${money(c.total)}`).join('; ') + '.');

  const openCommands = await sql`
    SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total FROM public.commands
    WHERE status NOT IN ('paid', 'closed', 'cancelled', 'refunded')`;
  lines.push(`COMANDAS EM ABERTO: ${openCommands[0]?.n || 0}, total ${money(openCommands[0]?.total)}.`);

  const clients = await sql`
    SELECT c.name, MAX(a.starts_at) AS last_visit FROM public.clients c
    LEFT JOIN public.appointments a ON a.client_id = c.id
    WHERE c.active IS DISTINCT FROM false GROUP BY c.id, c.name ORDER BY last_visit DESC NULLS LAST LIMIT 10`;
  if (clients.length) lines.push('CLIENTES RECENTES: ' + clients.map(c => `${c.name}${c.last_visit ? ' (última visita ' + dateOf(c.last_visit) + ')' : ' (sem visita registrada)'}`).join('; ') + '.');

  const services = await sql`
    SELECT name, COALESCE(price_base, price, 0) AS price FROM public.services
    WHERE active IS DISTINCT FROM false ORDER BY name ASC LIMIT 20`;
  if (services.length) lines.push('SERVIÇOS E PREÇOS: ' + services.map(s => `${s.name} ${money(s.price)}`).join('; ') + '.');

  const needsRisk = department === 'juridico' || RISK_WORDS.test(question || '');
  if (needsRisk) {
    const knownNames = [...new Set([...appointments.map(a => a.client_name), ...clients.map(c => c.name)].filter(Boolean))];
    const q = String(question || '').toLowerCase();
    const matched = knownNames.filter(n => n && q.includes(String(n).toLowerCase()));
    const targets = matched.length ? matched.slice(0, 3) : knownNames.slice(0, 3);
    for (const name of targets) {
      const rows = await sql`
        SELECT c.name,
          (SELECT an.objective FROM public.anamneses an WHERE an.client_id = c.id ORDER BY an.created_at DESC LIMIT 1) AS objective,
          (SELECT an.analysis FROM public.anamneses an WHERE an.client_id = c.id ORDER BY an.created_at DESC LIMIT 1) AS analysis,
          (SELECT an.created_at FROM public.anamneses an WHERE an.client_id = c.id ORDER BY an.created_at DESC LIMIT 1) AS anamnesis_at,
          (SELECT t.status FROM public.terms t WHERE t.client_id = c.id ORDER BY t.created_at DESC LIMIT 1) AS term_status,
          (SELECT t.sent_at FROM public.terms t WHERE t.client_id = c.id ORDER BY t.created_at DESC LIMIT 1) AS term_sent_at,
          (SELECT t.signed_at FROM public.terms t WHERE t.client_id = c.id ORDER BY t.created_at DESC LIMIT 1) AS term_signed_at
        FROM public.clients c WHERE lower(c.name) = lower(${name}) LIMIT 1`;
      const r = rows[0];
      if (!r) continue;
      lines.push(`FICHA/RISCO — ${r.name}: anamnese ${r.anamnesis_at ? 'existe (última ' + dateOf(r.anamnesis_at) + ')' : 'NÃO EXISTE'}; termo de responsabilidade: ${r.term_signed_at ? 'ASSINADO em ' + dateOf(r.term_signed_at) : (r.term_sent_at ? 'enviado em ' + dateOf(r.term_sent_at) + ', NÃO ASSINADO' : 'FALTANDO (nunca enviado)')}.`);
      if (r.objective) lines.push(`  Anamnese (objetivo): ${trunc(r.objective, 400)}`);
      if (r.analysis) lines.push(`  Anamnese (análise/risco): ${trunc(r.analysis, 500)}`);
    }
    if (!targets.length) lines.push('RISCO/TERMO: nenhuma cliente identificada na pergunta; sem dado de anamnese ou termo para avaliar.');
  }
  return lines.join('\n');
}

export async function onRequestPost({ request, env }) {
  if (!env.NEON_DATABASE_URL) return json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' }, 503);
  const auth = await getNeonAuthUser(request, env);
  if (!auth) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_JSON' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok: false, error: 'INVALID_BODY' }, 400);
  const department = clean(body.department || 'financeiro').toLowerCase();
  if (!DEPARTMENTS.includes(department)) return json({ ok: false, error: 'DEPARTMENT_INVALID' }, 400);
  const question = clean(body.question || body.message || '');
  if (question.length < 1 || question.length > 1000) return json({ ok: false, error: 'QUESTION_INVALID' }, 400);
  const history = Array.isArray(body.history) ? body.history.filter(m => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant')).slice(-6).map(m => ({ role: m.role, content: clean(m.content).slice(0, 1000) })) : [];
  const sql = neon(env.NEON_DATABASE_URL);
  const user = await staffUser(sql, auth);
  if (!user) return json({ ok: false, error: 'FORBIDDEN' }, 403);
  if (!env.AI) return json({ ok: false, error: 'AI_NOT_CONFIGURED', detail: 'O vínculo de Workers AI ainda não foi ligado no painel da Cloudflare (Pages → ed-du-terapia-da-beleza → Settings → Functions → Bindings → Workers AI, variável AI).' }, 503);
  let context;
  try {
    context = await buildContext(sql, department, question);
  } catch (error) {
    console.error('EDDU_ASSISTANT_CONTEXT_ERROR', String(error?.message || error));
    return json({ ok: false, error: 'CONTEXT_FAILED' }, 502);
  }
  const messages = [
    { role: 'system', content: departmentPrompt(department) },
    { role: 'system', content: 'DADOS REAIS DO SALÃO (use só estes dados para números e nomes):\n' + context },
    ...history,
    { role: 'user', content: question }
  ];
  let out;
  try {
    out = await env.AI.run(MODEL, { messages, max_tokens: MAX_TOKENS });
  } catch (error) {
    const msg = String(error?.message || error);
    console.error('EDDU_ASSISTANT_AI_ERROR', msg.slice(0, 300));
    if (/429|3036|limit|quota|exceed/i.test(msg)) {
      return json({ ok: false, error: 'LIMIT_DAILY', detail: 'O limite diário configurado para a IA foi atingido. Tente novamente mais tarde ou revise os limites e custos no painel Cloudflare.' }, 429);
    }
    return json({ ok: false, error: 'AI_FAILED' }, 502);
  }
  const answer = clean(typeof out?.response === 'string' ? out.response : (out?.response ? JSON.stringify(out.response) : ''));
  if (!answer) return json({ ok: false, error: 'AI_EMPTY' }, 502);
  // O aviso jurídico não depende do modelo: em Jurídico ele sempre vai
  // junto com a resposta, no servidor.
  const finalAnswer = department === 'juridico'
    ? answer.slice(0, 3600) + '\n\n⚖️ Aviso: isto não é parecer jurídico e o assistente não é advogado. Decisão importante e documento que vale dinheiro sempre passam por um advogado de verdade.'
    : answer.slice(0, 4000);
  return json({ ok: true, department, answer: finalAnswer, model: MODEL });
}
