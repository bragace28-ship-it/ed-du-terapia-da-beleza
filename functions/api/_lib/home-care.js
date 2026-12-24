/* ED & DU — guia home care + termo de responsabilidade (15/12/2026).
   Sem tabela nova e sem DDL: guia e termo vivem em public.terms
   (client_id, status, sent_at, signed_at, payload jsonb), que já existe
   no Neon e já é lida pela área de documentos. O payload carrega
   kind='home_care_guide' ou kind='responsibility_term' com o conteúdo
   completo (snapshot), para o documento da cliente não mudar quando o
   catálogo padrão mudar depois. Este módulo é só validação e filtro de
   saída para a cliente — o conteúdo (catálogo do Carlos) fica no
   runtime master/runtime-home-care.js. */

export const DOCUMENT_KINDS = ['home_care_guide', 'responsibility_term', 'aura_questionnaire', 'aura_v5_analysis'];

const str = (v, max) => String(v == null ? '' : v).slice(0, max || 2000).trim();
const httpsUrl = (v) => {
  const s = str(v, 600);
  return /^https:\/\//i.test(s) ? s : null;
};

/* Valida o payload antes de gravar em terms (API genérica de dados).
   Retorna null quando válido ou o código de erro em português técnico
   curto, no padrão das outras validações da API. */
export function validateDocumentPayload(row, { partial = false } = {}) {
  if (!row || typeof row !== 'object') return 'INVALID_DOCUMENT';
  const payload = row.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null; // termos antigos sem kind seguem como estão
  if (!DOCUMENT_KINDS.includes(payload.kind)) return null;
  // PATCH parcial de documento existente não repete client_id; a dona é
  // conferida contra o registro gravado no handler.
  if (!partial && !row.client_id) return 'DOCUMENT_CLIENT_REQUIRED';
  if (payload.kind === 'home_care_guide') {
    if (!Array.isArray(payload.items) || !payload.items.length) return 'GUIDE_ITEMS_REQUIRED';
    if (payload.items.length > 60) return 'GUIDE_ITEMS_TOO_MANY';
    for (const item of payload.items) {
      if (!item || !str(item.name, 160)) return 'GUIDE_ITEM_NAME_REQUIRED';
      if (item.link != null && item.link !== '' && !httpsUrl(item.link)) return 'GUIDE_ITEM_LINK_INVALID';
      if (item.image != null && item.image !== '' && !httpsUrl(item.image)) return 'GUIDE_ITEM_IMAGE_INVALID';
    }
    if (payload.sections != null && !Array.isArray(payload.sections)) return 'GUIDE_SECTIONS_INVALID';
  }
  if (payload.kind === 'aura_v5_analysis') {
    if (!payload.result || typeof payload.result !== 'object') return 'AURA_V5_RESULT_REQUIRED';
  }
  if (payload.kind === 'aura_questionnaire') {
    if (!payload.answers || typeof payload.answers !== 'object' || Array.isArray(payload.answers)) return 'AURA_ANSWERS_REQUIRED';
  }
  if (payload.kind === 'responsibility_term') {
    if (!str(payload.procedure, 300)) return 'TERM_PROCEDURE_REQUIRED';
    if (payload.template !== 'responsibility_chemical_legacy') {
      if (!str(payload.text, 20000) || str(payload.text, 20000).length < 400) return 'TERM_TEXT_REQUIRED';
      if (!/advogad/i.test(String(payload.text))) return 'TERM_LAWYER_NOTICE_REQUIRED';
    }
  }
  return null;
}

/* O que a cliente pode ver do próprio documento: o conteúdo feito para
   ela, sem campos internos da equipe. */
export function clientSafeDocument(row) {
  if (!row || typeof row !== 'object') return null;
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const kind = DOCUMENT_KINDS.includes(payload.kind) ? payload.kind : 'responsibility_term';
  const safe = {
    id: row.id,
    client_id: row.client_id,
    status: row.status || null,
    sent_at: row.sent_at || null,
    signed_at: row.signed_at || null,
    created_at: row.created_at || null,
    payload: { kind }
  };
  if (kind === 'home_care_guide') {
    safe.payload.title = str(payload.title, 200) || 'Guia home care';
    safe.payload.client_name = str(payload.client_name, 160);
    safe.payload.items = (Array.isArray(payload.items) ? payload.items : []).slice(0, 60).map((item) => ({
      id: str(item && item.id, 80),
      category: str(item && item.category, 80),
      name: str(item && item.name, 160),
      detail: str(item && item.detail, 600),
      how: str(item && item.how, 900),
      warning: str(item && item.warning, 600),
      image: httpsUrl(item && item.image),
      link: httpsUrl(item && item.link)
    })).filter((item) => item.name);
    safe.payload.sections = (Array.isArray(payload.sections) ? payload.sections : []).slice(0, 20).map((s) => ({
      id: str(s && s.id, 60), title: str(s && s.title, 160), body: str(s && s.body, 4000)
    })).filter((s) => s.title && s.body);
    safe.payload.notes = str(payload.notes, 2000);
    // Plano de sessões indicado (ex.: 4) — só número válido chega à cliente;
    // o texto completo também vai na seção 'plano-sessoes' do payload.
    const sessions = Math.floor(Number(payload.sessions) || 0);
    safe.payload.sessions = sessions >= 1 && sessions <= 52 ? sessions : null;
    safe.payload.homeCareChecklist = sanitizeHomeCareChecklist(payload.homeCareChecklist);
  } else if (kind === 'aura_v5_analysis') {
    safe.payload.result = payload.result && typeof payload.result === 'object' ? payload.result : null;
  } else if (kind === 'aura_questionnaire') {
    safe.payload.answers = sanitizeAuraAnswers(payload.answers);
    safe.payload.professional = payload.professional && typeof payload.professional === 'object' ? payload.professional : {};
    safe.payload.answered_at = payload.answered_at || null;
  } else {
    safe.payload.title = str(payload.title, 200) || 'Termo de responsabilidade';
    safe.payload.client_name = str(payload.client_name, 160);
    safe.payload.procedure = str(payload.procedure, 300);
    safe.payload.risks_identified = (Array.isArray(payload.risks_identified) ? payload.risks_identified : [])
      .slice(0, 20).map((r) => str(r, 400)).filter(Boolean);
    safe.payload.professional_recommendation = str(payload.professional_recommendation, 1200);
    // Termo processo químico v3: campos do consentimento também estruturados
    // (o texto integral já os carrega; aqui vão p/ a cliente reler sem parse).
    safe.payload.template = str(payload.template, 80);
    safe.payload.chemical_history = str(payload.chemical_history, 2000);
    safe.payload.allergies_health = str(payload.allergies_health, 2000);
    safe.payload.strand_test = str(payload.strand_test, 400);
    safe.payload.sensitivity_test = str(payload.sensitivity_test, 400);
    safe.payload.professional_name = str(payload.professional_name, 160);
    safe.payload.text = str(payload.text, 20000);
    if (payload.signature && typeof payload.signature === 'object') {
      safe.payload.signature = {
        typed_name: str(payload.signature.typed_name, 160),
        signed_at: payload.signature.signed_at || null,
        channel: str(payload.signature.channel, 40) || 'app_cliente'
      };
    }
  }
  return safe;
}

/* Assinatura do termo pela cliente na área dela: nome digitado igual ao
   cadastro (sem acento/caixa) + aceite marcado. Sem isso, não assina. */
export function validateTermSignature(body, clientName) {
  if (!body || body.agree !== true) return 'TERM_AGREE_REQUIRED';
  const typed = str(body.typed_name, 160);
  if (typed.length < 5) return 'TERM_TYPED_NAME_REQUIRED';
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (clientName && norm(typed) !== norm(clientName)) return 'TERM_TYPED_NAME_MISMATCH';
  return null;
}

/* Checklist semanal do guia (payload.homeCareChecklist = { 'AAAA-MM-DD': [ids] }):
   só semanas e ids em formato seguro saem para a cliente e só isso é aceito
   na gravação pela própria cliente. */
export function sanitizeHomeCareChecklist(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [week, done] of Object.entries(value).slice(-26)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || !Array.isArray(done)) continue;
    out[week] = [...new Set(done.map(id => str(id, 80)).filter(Boolean))].slice(0, 60);
  }
  return out;
}

/* Respostas do questionário Aura da própria cliente: só escalar curto,
   sem objeto aninhado nem campo inventado gigante. */
export function sanitizeAuraAnswers(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, v] of Object.entries(value).slice(0, 60)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(key)) continue;
    if (typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else if (typeof v === 'string') out[key] = v.slice(0, 300);
  }
  return out;
}
