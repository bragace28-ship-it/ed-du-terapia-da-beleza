/* ED & DU — núcleo puro da IA assistente (sem banco, sem rede).
   Montagem de contexto, roteamento de departamento, prompts e
   classificação de erro ficam aqui para poderem ser testados em
   scripts/smoke-assistant.mjs sem chamar o modelo de verdade.
   Regras: só responde (nenhuma ação); números só do contexto; dado
   ausente é admitido, nunca inventado; anamnese só da cliente citada
   pelo nome e só os campos necessários (objetivo/análise resumidos),
   nunca fórmula privada, notas privadas ou arquivos. */

// Modelo principal já configurado na main (fdada11). Se ele falhar por
// indisponibilidade, tenta o modelo gratuito já medido em 07/12
// (@cf/meta/llama-3.1-8b-instruct-fp8-fast, 3,4–12,9 Neurons/chamada).
// Limite diário NÃO tenta o segundo modelo: a cota é da conta.
export const MODELS = [
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/meta/llama-3.1-8b-instruct-fp8-fast'
];
export const MAX_TOKENS = 512;
export const DEPARTMENTS = ['financeiro', 'comercial', 'marketing', 'influencer', 'juridico'];
export const STAFF_ROLES = ['admin', 'manager', 'receptionist', 'finance', 'professional', 'owner', 'super_admin', 'administrator'];
export const RISK_WORDS = /(risco|alerg|gestan|grávid|gravid|químic|quimic|termo|responsab|reação|reacao|anamnese|ficha)/i;
export const LEGAL_NOTICE = '\n\n⚖️ Aviso: isto não é parecer jurídico e o assistente não é advogado. Decisão importante e documento que vale dinheiro sempre passam por um advogado de verdade.';

export const clean = v => String(v ?? '').trim();
export const money = v => 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',');
export const trunc = (v, n) => { const s = clean(v); return s.length > n ? s.slice(0, n) + '…' : s; };
// Horário do salão é America/Sao_Paulo: 10:00 na agenda é 10:00 na IA
// (antes lia UTC e respondia 13:00 — defeito do teste 21/12/2026).
const spTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false });
const spDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const timeOf = v => { try { return spTime.format(new Date(v)); } catch { return ''; } };
export const dateOf = v => { try { return spDate.format(new Date(v)); } catch { return ''; } };

export function saoPauloParts(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
  const [y, m, day] = fmt.format(d).split('-').map(Number);
  return { y, m, day };
}
export function dayBounds(now = new Date()) {
  const { y, m, day } = saoPauloParts(now);
  const pad = n => String(n).padStart(2, '0');
  const iso = (yy, mm, dd) => `${yy}-${pad(mm)}-${pad(dd)}T00:00:00-03:00`;
  const plus = n => { const d = new Date(Date.UTC(y, m - 1, day + n)); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
  return {
    start: iso(y, m, day),
    end: plus(1),
    tomorrowEnd: plus(2),
    weekEnd: plus(7),
    monthStart: iso(y, m, 1),
    label: `${pad(day)}/${pad(m)}/${y}`,
    todayISO: `${y}-${pad(m)}-${pad(day)}`
  };
}

// Roteamento automático transparente: a tela mostra o departamento usado
// e a pessoa pode trocar manualmente nos chips quando quiser.
const ROUTES = [
  ['juridico', /(termo|advogad|jur[ií]dic|alerg|risco|responsab|contrato|anamnese|gestan|gr[aá]vid|rea[cç][aã]o|qu[ií]mic)/i],
  ['influencer', /(reels?|stor(y|ies)|legenda|posts?|conte[uú]do|instagram|tiktok|v[ií]deo)/i],
  ['marketing', /(promo[cç][aã]o|campanha|atrair|an[uú]ncio|divulg|propaganda|captar|cliente nova)/i],
  ['financeiro', /(pagar|receber|contas?|fatura|caixa|atrasad|venc|gasto|despesa|receita|margem|lucro|dinheiro|saldo|comanda|boleto|pix)/i],
  ['comercial', /(pre[cç]o|pacote|vender|venda|upsell|combo|reter|sumiu|sumidas?|voltar|oferecer|agenda|quem vem|cliente)/i]
];
export function routeDepartment(question) {
  const q = clean(question);
  for (const [dept, re] of ROUTES) if (re.test(q)) return dept;
  return 'financeiro';
}

export function departmentPrompt(department) {
  const base = 'Você é o assistente do salão ED & DU | Terapia da Beleza (Vila Romana, São Paulo). Responda em português, linguagem simples de salão, em poucas frases curtas: nada de jargão financeiro (diga "resultado do mês", não DRE; "custo do atendimento", não CPV; "quem deve para o salão", não recebíveis). Horários do contexto já estão em horário de São Paulo, iguais aos da agenda: copie exatamente, nunca converta. Use SÓ os dados do contexto para números, nomes, datas e valores; se o dado não estiver no contexto, diga que não há registro e mande conferir no app — nunca invente. Você só responde e ajuda a pensar: não executa ações, não muda dados, não publica nada.';
  const prompts = {
    financeiro: base + ' Departamento FINANCEIRO: ajude com contas a pagar e a receber, fluxo de caixa, o que está atrasado, gastos por categoria, quanto entrou e saiu no mês e margem dos pacotes. Mostre os valores do contexto e o que vence primeiro.',
    comercial: base + ' Departamento COMERCIAL: ajude com agenda, preços, pacotes, o que oferecer para cada cliente, upsell (ex.: quem fez um serviço pode fechar o combo) e retenção de quem sumiu. Use os serviços e preços do contexto e o histórico das clientes.',
    marketing: base + ' Departamento MARKETING: ajude com promoções, campanhas e ideias para atrair cliente nova e trazer de volta quem sumiu. Escreva textos prontos para copiar quando pedirem.',
    influencer: base + ' Departamento INFLUENCER DIGITAL: ajude com ideias de conteúdo, legendas, roteiros de Reels e Stories e calendário de posts. Escreva o texto pronto quando pedirem.',
    juridico: base + ' Departamento JURÍDICO: ajude a escrever e revisar textos simples (termo de responsabilidade, regras do salão, políticas) e explique em linguagem simples. AVISO OBRIGATÓRIO: você NÃO é advogado e isto NÃO é parecer jurídico; decisão importante e documento que vale dinheiro sempre passam por um advogado de verdade. Quando o contexto trouxer risco da anamnese (alergia, condição, gestação, reação anterior), sinalize o risco ANTES de qualquer procedimento e peça para conferir a anamnese no app. Quando não houver anamnese, o risco é DESCONHECIDO — não afirme que há risco nem que não há; peça para fazer a anamnese antes. Quando o termo de responsabilidade estiver faltando ou desatualizado, avise. Nunca afirme que uma cliente não tem alergia ou que o termo está assinado se o contexto não mostrar isso.'
  };
  return prompts[department] || base;
}

function appointmentLine(a) {
  const st = String(a.status || '').toLowerCase() === 'requested' ? 'AGUARDANDO APROVAÇÃO (cliente na fila, conta como atendimento de hoje)' : a.status;
  return `- ${timeOf(a.starts_at)} · ${a.client_name || 'sem cliente'} · ${a.services || 'sem serviço'} · ${a.professional_name || 'profissional a definir'} · ${st} · anamnese: ${a.has_anamnesis ? 'sim' : 'não'} · termo: ${a.term_signed_at ? 'assinado' : (a.term_status || 'faltando')}`;
}

// data: linhas já lidas do Neon (somente leitura). risk.rows só pode
// conter clientes citadas pelo nome na pergunta — quem chama garante;
// aqui, sem linha, nenhum dado de anamnese entra no contexto.
export function formatContext(data) {
  const lines = [`Salão ED & DU | Terapia da Beleza — hoje é ${data.label} (America/Sao_Paulo).`];
  const today = data.appointments || [];
  if (today.length) {
    lines.push('AGENDAMENTOS DE HOJE (' + today.length + '):');
    for (const a of today) lines.push(appointmentLine(a));
  } else lines.push('AGENDAMENTOS DE HOJE: nenhum.');
  const tomorrow = data.tomorrow || [];
  if (tomorrow.length) {
    lines.push('AGENDAMENTOS DE AMANHÃ (' + tomorrow.length + '):');
    for (const a of tomorrow) lines.push(appointmentLine(a));
  } else lines.push('AGENDAMENTOS DE AMANHÃ: nenhum.');
  if (data.weekCount != null) lines.push(`AGENDAMENTOS NOS PRÓXIMOS 7 DIAS: ${data.weekCount}.`);

  const pt = data.payableTotal || {};
  lines.push(`CONTAS A PAGAR EM ABERTO: ${pt.n || 0} conta(s), total a pagar ${money(pt.total)} (valor menos o já pago).`);
  const ov = data.overdue || {};
  if (Number(ov.n) > 0) lines.push(`CONTAS A PAGAR VENCIDAS: ${ov.n} conta(s), total vencido ${money(ov.total)}.`);
  for (const p of data.payables || []) {
    const due = dateOf(p.due_at);
    const late = due && data.todayISO && due < data.todayISO ? ' · VENCIDA' : '';
    lines.push(`- ${p.description || 'sem descrição'} · ${p.supplier || 'sem fornecedor'} · ${money(p.amount)} · vence ${due || 'sem data'}${late} · ${p.category || 'sem categoria'}`);
  }

  const rt = data.receivableTotal || {};
  lines.push(`CONTAS A RECEBER PENDENTES: ${rt.n || 0} lançamento(s), total ${money(rt.total)}.`);
  for (const r of data.receivables || []) lines.push(`- ${r.description || 'sem descrição'} · ${money(r.amount)} · vence ${dateOf(r.due_date) || 'sem data'} · ${r.category || 'sem categoria'}`);

  const monthText = (data.month || []).map(m => `${m.direction === 'in' ? 'entradas' : 'saídas'} ${m.status}: ${money(m.total)} (${m.n})`).join('; ') || 'sem movimento';
  lines.push('MOVIMENTO DO MÊS (financeiro, desde o dia 1): ' + monthText + '.');
  if ((data.byCategory || []).length) lines.push('GASTOS DO MÊS POR CATEGORIA: ' + data.byCategory.map(c => `${c.category} ${money(c.total)}`).join('; ') + '.');

  const oc = data.openCommands || {};
  lines.push(`COMANDAS EM ABERTO: ${oc.n || 0}, total ${money(oc.total)}.`);

  if ((data.clients || []).length) lines.push('CLIENTES RECENTES: ' + data.clients.map(c => `${c.name}${c.last_visit ? ' (última visita ' + dateOf(c.last_visit) + ')' : ' (sem visita registrada)'}`).join('; ') + '.');
  if ((data.inactiveClients || []).length) {
    lines.push('CLIENTES SEM VISITA HÁ 60 DIAS OU MAIS (para trazer de volta): ' + data.inactiveClients.map(c => {
      const days = c.last_visit && data.todayISO ? Math.floor((Date.parse(data.todayISO) - Date.parse(dateOf(c.last_visit))) / 86400000) : null;
      return `${c.name}${days != null ? ' (' + days + ' dias)' : ' (nunca veio)'}`;
    }).join('; ') + '.');
  }
  if ((data.services || []).length) lines.push('SERVIÇOS E PREÇOS: ' + data.services.map(s => `${s.name} ${money(s.price)}`).join('; ') + '.');

  if (data.risk && data.risk.needed) {
    const rows = data.risk.rows || [];
    if (!rows.length) {
      lines.push('RISCO/TERMO: nenhuma cliente foi citada pelo nome na pergunta, então nenhum dado de anamnese ou termo foi consultado. Para avaliar risco, peça o nome da cliente.');
    }
    for (const r of rows) {
      lines.push(`FICHA/RISCO — ${r.name}: anamnese ${r.anamnesis_at ? 'existe (última ' + dateOf(r.anamnesis_at) + ')' : 'NÃO EXISTE'}; termo de responsabilidade: ${r.term_signed_at ? 'ASSINADO em ' + dateOf(r.term_signed_at) : (r.term_sent_at ? 'enviado em ' + dateOf(r.term_sent_at) + ', NÃO ASSINADO' : 'FALTANDO (nunca enviado)')}.`);
      if (r.objective) lines.push(`  Anamnese (objetivo): ${trunc(r.objective, 400)}`);
      if (r.analysis) lines.push(`  Anamnese (análise/risco): ${trunc(r.analysis, 500)}`);
    }
  }
  return lines.join('\n');
}

// Erro real, sem vazar segredo: mensagem truncada, sem URL com token.
export function sanitizeDetail(msg) {
  return clean(msg).replace(/https?:\/\/\S+/g, '[url]').slice(0, 240);
}
export function classifyAiError(msg) {
  const m = String(msg || '');
  if (/429|3036|quota|exceed|rate.?limit|daily limit|neurons/i.test(m)) {
    return { code: 'LIMIT_DAILY', status: 429, detail: 'O limite diário de uso da IA foi atingido. A cota renova à meia-noite UTC (21h em São Paulo). Nada é cobrado automaticamente além do plano contratado. Detalhe: ' + sanitizeDetail(m) };
  }
  return { code: 'AI_FAILED', status: 502, detail: 'O modelo de IA falhou: ' + sanitizeDetail(m) };
}

// O aviso jurídico não depende do modelo: sempre vai junto, no servidor.
export function finalAnswer(department, answer) {
  const a = clean(answer);
  return department === 'juridico' ? a.slice(0, 3600) + LEGAL_NOTICE : a.slice(0, 4000);
}
