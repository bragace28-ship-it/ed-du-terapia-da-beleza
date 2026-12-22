import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';
import { cleanEntityPayload, parsePagination, deletePolicy } from '../_lib/entity-validation.js';
import { validateDocumentPayload } from '../_lib/home-care.js';
import { onAppointmentCompleted, onDocumentSaved, lowStockAlerts, runChainSafely } from '../_lib/automation-chains.js';
import { clientAppStatus, clientAppStatusLabel } from '../_lib/client-app-area.js';
// Ficha cadastrada já gera a área da cliente: sem login, pendente de ativação.
const decorateClient = row => row && typeof row === 'object'
  ? { ...row, app_status: clientAppStatus(row.user_id), app_status_label: clientAppStatusLabel(row.user_id) }
  : row;

const TABLES = {
  clients: ['name','email','phone','cpf','birth_date','notes','loyalty_points','active'],
  professionals: ['user_id','name','email','phone','specialty','commission_rate','active'],
  services: ['category_id','name','description','price','duration_minutes','active','price_base','price_long','service_cost'],
  products: ['category_id','sku','name','description','sale_price','cost_price','stock','minimum_stock','active'],
  appointments: ['client_id','professional_id','starts_at','ends_at','status','notes','created_by'],
  appointment_services: ['appointment_id','service_id','price','duration_minutes'],
  commands: ['client_id','professional_id','appointment_id','status','discount','discount_reason','subtotal','total','created_by','total_cost','commission','profit','payment_gateway','payment_card_brand','payment_installments','payment_estimated_fee','payment_estimated_net','payment_installment_amount','payment_link'],
  command_items: ['command_id','item_type','service_id','product_id','description','quantity','unit_price','professional_id','unit_cost','commission_percent'],
  financial_transactions: ['type','direction','command_id','client_id','description','amount','due_date','paid_at','status','category','metadata','created_by'],
  agenda_blocks: ['professional_id','starts_at','ends_at','reason'],
  coupons: ['code','type','value','service_id','active','starts_at','expires_at','usage_limit','usage_count','metadata'],
  payments: ['command_id','client_id','amount','method','gateway','brand','installments','status','external_id','idempotency_key','paid_at','metadata'],
  receivables: ['client_id','command_id','description','total_amount','paid_amount','due_at','status','method','metadata'],
  receivable_installments: ['receivable_id','installment_no','amount','due_at','paid_at','status'],
  payables: ['description','supplier','amount','due_at','paid_at','status','category','card_invoice','metadata','classification','paid_amount','cancelled_at','cancelled_reason','attachment_ref'],
  card_invoices: ['card_name','amount','due_at','category','status','metadata'],
  commissions: ['professional_id','command_id','base_amount','commission_rate','commission_amount','paid_amount','status'],
  quotes: ['client_id','professional_id','total_amount','status','payload'],
  referrals: ['referrer_client_id','referred_name','referred_phone','gift_card_id','status','points_awarded'],
  gift_cards: ['code','title','value','status','metadata'],
  notifications: ['user_id','title','message','type','read_at','metadata'],
  terms: ['client_id','status','sent_at','signed_at','payload'],
  anamneses: ['client_id','objective','analysis','private_formula','private_notes','files'],
  before_after_gallery: ['client_id','title','caption','before_ref','after_ref','collage_ref'],
  open_finance_connections: ['provider','status','external_account_ref','metadata'],
  loyalty_accounts: ['client_id','points_balance'],
  loyalty_transactions: ['loyalty_account_id','points','reason','referral_id'],
  credit_accounts: ['client_id','credit_limit','balance','status'],
  credit_alerts: ['client_id','type','message','status','resolved_at'],
  recurring_payments: ['client_id','provider','external_id','amount','interval','status','metadata'],
  ocr_documents: ['payable_id','filename','mime_type','storage_ref','extracted_data','status'],
  account_actions: ['user_id','action','entity','entity_id','payload']
};
const PERMISSIONS = {
  clients:'clients', professionals:'professionals', services:'services', products:'products',
  appointments:'agenda', appointment_services:'agenda', agenda_blocks:'agenda', commands:'commands', command_items:'commands',
  financial_transactions:'finance', payments:'finance', receivables:'finance',
  receivable_installments:'finance', payables:'finance', card_invoices:'finance',
  commissions:'finance', coupons:'marketing', quotes:'quotes', referrals:'loyalty',
  gift_cards:'loyalty', notifications:'notifications', terms:'clients', anamneses:'clinical',
  before_after_gallery:'clinical', open_finance_connections:'finance',
  loyalty_accounts:'loyalty', loyalty_transactions:'loyalty', credit_accounts:'finance',
  credit_alerts:'finance', recurring_payments:'finance', ocr_documents:'finance',
  account_actions:'admin'
};
const READ_ONLY = new Set(['audit_logs','webhook_events','payable_payments','app_users']);
const READ_ONLY_PERMISSIONS = { audit_logs:'admin', webhook_events:'admin', payable_payments:'finance', app_users:'admin' };
const MAX_LIMIT = 500;
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control':'no-store, private', 'X-Content-Type-Options':'nosniff', 'Vary':'Cookie, Authorization' } });

function allowed(user, table, method) {
  if (['admin','owner','super_admin','administrator'].includes(String(user.role || '').toLowerCase())) return true;
  const key = PERMISSIONS[table] || READ_ONLY_PERMISSIONS[table];
  if (!key) return false;
  const action = ({GET:'read',POST:'create',PATCH:'update',DELETE:'delete'})[method];
  const p = user.permissions;
  if (Array.isArray(p)) return p.includes('*') || p.includes(key) || p.includes(key + '.' + action) || p.includes(key + ':*');
  if (!p || typeof p !== 'object') return false;
  return p['*'] === true || p[key] === true || p[key + '.' + action] === true || p[key]?.['*'] === true || p[key]?.[action] === true;
}
async function applicationUser(sql, authUser) {
  const rows = await sql`SELECT id, auth_user_id, name, email, role, status, permissions FROM public.app_users WHERE auth_user_id = ${authUser.id} OR lower(email) = ${authUser.email} ORDER BY CASE WHEN auth_user_id = ${authUser.id} THEN 0 ELSE 1 END LIMIT 2`;
  if (rows.length !== 1) return null;
  const user = rows[0];
  if (!['active','ativo'].includes(String(user.status || '').toLowerCase())) return null;
  if (user.auth_user_id && String(user.auth_user_id) !== authUser.id) return null;
  if (!user.auth_user_id) {
    // Casou só pelo e-mail: vincular login exige e-mail verificado, senão
    // qualquer conta nova com o e-mail da equipe herdaria o acesso.
    if (!authUser.emailVerified || !authUser.email) return null;
    const linked = await sql`UPDATE public.app_users SET auth_user_id = ${authUser.id}, updated_at = now() WHERE id = ${user.id} AND auth_user_id IS NULL RETURNING id, auth_user_id, name, email, role, status, permissions`;
    if (linked.length !== 1) return null;
    return linked[0];
  }
  return user;
}
function cleanPayload(table, body, partial = false) {
  return cleanEntityPayload(table, body, TABLES[table] || [], { partial });
}
async function assertCpfUnique(sql, cpf, excludeId = null) {
  if (!cpf) return;
  const dup = await sql`SELECT id FROM public.clients
    WHERE regexp_replace(coalesce(cpf,''), '\\D', '', 'g') = ${cpf}
      AND (${excludeId}::uuid IS NULL OR id <> ${excludeId}::uuid) LIMIT 1`;
  if (dup.length) throw Object.assign(new Error('CPF_ALREADY_EXISTS'), { status: 409,
    message: 'Já existe cliente com esse CPF no cadastro. Abra a ficha existente em vez de duplicar.' });
}
// Carlos (22/12/2026): a equipe atende clientes SIMULTANEAMENTE —
// sobreposição do mesmo profissional e descanso de 15 min nunca travam
// salvar/editar; descanso é só sugestão de agendamento/encaixe.
async function assertNoDoubleBooking() { return; }

// Edição manual no app vence a reimportação do Google (22/12): PATCH que
// muda profissional/horário/cliente de agendamento vindo do calendário
// carimba manual=... no marcador; o importador preserva esses campos.
function stampManualEdit(notes, addFields) {
  const text = String(notes || '');
  if (!text.includes('[calendario-ia:')) return notes;
  const m = /\[calendario-ia:([a-z-]+)((?:\s+[^\]]*)?)\]/.exec(text);
  if (!m) return notes;
  const fields = {};
  for (const pair of (m[2] || '').trim().split(/\s+/).filter(Boolean)) {
    const eq = pair.indexOf('='); if (eq > 0) fields[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  const manual = new Set(String(fields.manual || '').split(',').map(v => decodeURIComponent(v)).filter(Boolean));
  addFields.forEach(f => manual.add(f));
  fields.manual = [...manual].join(',');
  const marker = '[calendario-ia:' + m[1] + ' ' + Object.entries(fields)
    .map(([k, v]) => k + '=' + (k === 'manual' ? v : v)).join(' ') + ']';
  return text.replace(/\[calendario-ia:[^\]]*\]/, marker);
}
async function stampAppointmentServiceManual(sql, appointmentId) {
  if (!appointmentId) return;
  const [apt] = await sql`SELECT notes FROM public.appointments WHERE id = ${appointmentId} LIMIT 1`;
  if (!apt || !String(apt.notes || '').includes('[calendario-ia:')) return;
  const notes = stampManualEdit(apt.notes, ['servico']);
  if (notes !== apt.notes) await sql`UPDATE public.appointments SET notes = ${notes} WHERE id = ${appointmentId}`;
}

function checkOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}
async function handler({ request, env, params }) {
  const table = params.entity;
  const method = request.method.toUpperCase();
  if (!TABLES[table] && !READ_ONLY.has(table)) return json({ ok:false, error:'ENTITY_NOT_ALLOWED' }, 404);
  if (!['GET','POST','PATCH','DELETE'].includes(method)) return json({ ok:false, error:'METHOD_NOT_ALLOWED' }, 405);
  if (!env.NEON_DATABASE_URL) return json({ ok:false, error:'DATABASE_NOT_CONFIGURED' }, 503);
  if (method !== 'GET' && !checkOrigin(request)) return json({ ok:false, error:'INVALID_ORIGIN' }, 403);
  if (method !== 'GET' && READ_ONLY.has(table)) return json({ ok:false, error:'READ_ONLY_ENTITY' }, 403);
  try {
    const sql = neon(env.NEON_DATABASE_URL);
    const authUser = await getNeonAuthUser(request, env);
    if (!authUser) return json({ ok:false, error:'UNAUTHORIZED' }, 401);
    const user = await applicationUser(sql, authUser);
    if (!user) return json({ ok:false, error:'APPLICATION_USER_NOT_ACTIVE' }, 403);
    if (!allowed(user, table, method)) return json({ ok:false, error:'FORBIDDEN' }, 403);

    if (method === 'GET') {
      const url = new URL(request.url);
      const id = url.searchParams.get('id');
      let limit, offset;
      try { ({ limit, offset } = parsePagination(url.searchParams)); }
      catch (e) { return json({ ok:false, error:e.message, message:'Parâmetro limit/offset inválido (limit de 1 a 500, offset >= 0).' }, 400); }
      const exists = await sql`SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=${table} LIMIT 1`;
      if (!exists.length) return json({ ok:false, error:'ENTITY_NOT_AVAILABLE', message:'Módulo ' + table + ' não existe neste banco.' }, 404);
      const hasCreatedAt = await sql`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=${table} AND column_name='created_at' LIMIT 1`;
      const order = hasCreatedAt.length ? 'created_at DESC NULLS LAST, id' : 'id';
      const rows = id
        ? await sql.query(`SELECT * FROM public.${table} WHERE id = $1 LIMIT 1`, [id])
        : await sql.query(`SELECT * FROM public.${table} ORDER BY ${order} LIMIT ${limit + 1} OFFSET ${offset}`, []);
      const truncated = !id && rows.length > limit;
      const pageRows = truncated ? rows.slice(0, limit) : rows;
      return json({ ok:true, entity:table, data:table === 'clients' ? pageRows.map(decorateClient) : pageRows,
        count:Math.min(rows.length, limit), limit, offset, truncated, has_more:truncated,
        next_offset:truncated ? offset + limit : null });
    }
    let body = {};
    if (method !== 'DELETE') {
      try { body = await request.json(); } catch { return json({ ok:false, error:'INVALID_BODY' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok:false, error:'INVALID_BODY' }, 400);
    } else {
      try { body = await request.json(); } catch { body = {}; }
    }
    if (method === 'POST') {
      /* Seed/legado local (SRV-001, r1, p1…) nunca entra no Neon por
         esta porta: id presente e não-UUID em catálogo/financeiro é
         recusado com erro visível, em vez de virar registro duplicado. */
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (body.id != null && String(body.id).trim() !== '' && !UUID_RE.test(String(body.id)) &&
          ['services','receivables','payables','commissions','card_invoices'].includes(table)) {
        return json({ ok:false, error:'NON_UUID_ID_REJECTED',
          message:'Registro local/seed (id ' + String(body.id).slice(0, 40) + ') não é gravado no Neon. Cadastre pela tela do módulo para gerar o registro real.' }, 400);
      }
      const row = cleanPayload(table, body);
      if (table === 'terms') { const docError = validateDocumentPayload(row); if (docError) throw new Error(docError); }
      if (table === 'services' && row.name) {
        const dup = await sql`SELECT id,name FROM public.services
          WHERE lower(trim(name)) = lower(trim(${String(row.name)})) AND COALESCE(active,true) = true LIMIT 1`;
        if (dup.length) return json({ ok:false, error:'SERVICE_ALREADY_EXISTS',
          message:'Já existe serviço ativo com esse nome no catálogo do Neon. Edite o existente em vez de duplicar.',
          existing_id:dup[0].id }, 409);
      }
      if (table === 'clients') await assertCpfUnique(sql, row.cpf);
      if (table === 'appointments') await assertNoDoubleBooking(sql, {
        professionalId: row.professional_id, startsAt: row.starts_at, endsAt: row.ends_at, status: row.status || 'confirmed' });
      const keys = Object.keys(row);
      if (!keys.length) return json({ ok:false, error:'EMPTY_PAYLOAD' }, 400);
      const columns = keys.join(', ');
      const marks = keys.map((_, index) => '$' + (index + 1)).join(', ');
      const rows = await sql.query(`INSERT INTO public.${table} (${columns}) VALUES (${marks}) RETURNING *`, keys.map(key => row[key]));
      // Cadeia: guia/termo/análise salvos avisam a cliente uma vez (home e
      // documentos já leem do Neon na abertura; sem conteúdo privado).
      let automation = null;
      if ((table === 'terms' || table === 'anamneses') && rows[0]?.client_id) {
        const kind = table === 'anamneses' ? 'anamnesis'
          : (rows[0].payload?.kind || row.payload?.kind || 'term');
        automation = await runChainSafely('document-saved',
          () => onDocumentSaved(sql, { clientId: rows[0].client_id, kind, documentId: rows[0].id }));
      }
      if (table === 'appointment_services') await stampAppointmentServiceManual(sql, rows[0]?.appointment_id).catch(() => {});
      return json({ ok:true, entity:table, data:table === 'clients' ? decorateClient(rows[0]) : rows[0], automation }, 201);
    }
    if (method === 'PATCH') {
      if (!body.id) return json({ ok:false, error:'ID_REQUIRED' }, 400);
      const row = cleanPayload(table, body, true);
      // Baixa de comanda/pagamento não é PATCH genérico: passa pelo fluxo
      // de pagamento (manual/gateway), que lança financeiro, comissão e
      // estoque atomicamente. PATCH aqui só mudaria o status e furaria tudo.
      if (table === 'commands' && ['paid','closed'].includes(String(row.status || '').toLowerCase())) {
        return json({ ok:false, error:'USE_PAYMENT_FLOW', message:'Comanda paga se baixa pela confirmação de pagamento, não por edição de status.' }, 409);
      }
      if (table === 'payments' && ['PAID','RECEIVED','CONFIRMED','SETTLED'].includes(String(row.status || '').toUpperCase())) {
        return json({ ok:false, error:'USE_PAYMENT_FLOW', message:'Pagamento se baixa pela confirmação/reconsulta oficial, não por edição de status.' }, 409);
      }
      const keys = Object.keys(row);
      if (!keys.length) return json({ ok:false, error:'EMPTY_PAYLOAD' }, 400);
      if (table === 'clients' && row.cpf) await assertCpfUnique(sql, row.cpf, body.id);
      let previousAppointmentStatus = null;
      if (table === 'appointments') {
        const [current] = await sql`SELECT client_id, professional_id, starts_at, ends_at, notes FROM public.appointments WHERE id = ${body.id} LIMIT 1`;
        if (current && String(current.notes || '').includes('[calendario-ia:')) {
          const changed = [];
          const differs = (a, b) => String(a ?? '') !== String(b ?? '');
          const timeDiffers = (a, b) => Date.parse(a || '') !== Date.parse(b || '');
          if ('professional_id' in row && differs(row.professional_id, current.professional_id)) changed.push('profissional');
          if ('client_id' in row && differs(row.client_id, current.client_id)) changed.push('cliente');
          if (('starts_at' in row && timeDiffers(row.starts_at, current.starts_at)) ||
              ('ends_at' in row && timeDiffers(row.ends_at, current.ends_at))) changed.push('horario');
          if (changed.length) row.notes = stampManualEdit(row.notes ?? current.notes, changed);
        }
      }
      if (table === 'appointments' && row.status) {
        const [prev] = await sql`SELECT status FROM public.appointments WHERE id = ${body.id} LIMIT 1`;
        previousAppointmentStatus = prev?.status || null;
      }
      if (table === 'appointments' && (row.starts_at || row.ends_at || row.professional_id || row.status)) {
        const [current] = await sql`SELECT professional_id, starts_at, ends_at, status FROM public.appointments WHERE id = ${body.id} LIMIT 1`;
        if (!current) return json({ ok:false, error:'NOT_FOUND' }, 404);
        const merged = {
          professionalId: row.professional_id ?? current.professional_id,
          startsAt: row.starts_at ?? current.starts_at,
          endsAt: row.ends_at ?? current.ends_at,
          status: row.status ?? current.status
        };
        if (Date.parse(merged.endsAt) <= Date.parse(merged.startsAt)) return json({ ok:false, error:'INVALID_APPOINTMENT_PERIOD' }, 400);
        await assertNoDoubleBooking(sql, { ...merged, excludeId: body.id });
      }
      if (table === 'terms' && row.payload) { const docError = validateDocumentPayload(row, { partial:true }); if (docError) throw new Error(docError); }
      if (table === 'terms' && row.payload && row.client_id == null) {
        const [current] = await sql`SELECT client_id FROM public.terms WHERE id = ${body.id} LIMIT 1`;
        if (!current) return json({ ok:false, error:'NOT_FOUND' }, 404);
      }
      const hasUpdatedAt = await sql`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=${table} AND column_name='updated_at' LIMIT 1`;
      const assignments = keys.map((key, index) => key + ' = $' + (index + 1));
      if (hasUpdatedAt.length) assignments.push('updated_at = now()');
      const rows = await sql.query(`UPDATE public.${table} SET ${assignments.join(', ')} WHERE id = $${keys.length + 1} RETURNING *`, [...keys.map(key => row[key]), body.id]);
      if (!rows.length) return json({ ok:false, error:'NOT_FOUND' }, 404);
      // Cadeias do PATCH: conclusão do atendimento garante comanda
      // rascunho + aviso à equipe (Aura/memória lê o 'completed');
      // ajuste de estoque no mínimo alerta a equipe sem repetir.
      let automation = null;
      if (table === 'appointments' && String(row.status || '').toLowerCase() === 'completed'
          && String(previousAppointmentStatus || '').toLowerCase() !== 'completed') {
        automation = await runChainSafely('appointment-completed',
          () => onAppointmentCompleted(sql, body.id));
      } else if (table === 'products' && (row.stock != null || row.minimum_stock != null)) {
        automation = await runChainSafely('low-stock-product',
          () => lowStockAlerts(sql, { productId: body.id }));
      }
      return json({ ok:true, entity:table, data:rows[0], automation });
    }
    const id = body?.id || new URL(request.url).searchParams.get('id');
    if (!id) return json({ ok:false, error:'ID_REQUIRED' }, 400);
    const policy = deletePolicy(table);
    if (policy === 'refuse') {
      return json({ ok:false, error:'DELETE_PROTECTED',
        message:'Registro de ' + table + ' não é apagado fisicamente (histórico/financeiro). Cancele ou desative pelo módulo.' }, 409);
    }
    if (policy === 'soft') {
      const hasUpdatedAt = await sql`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=${table} AND column_name='updated_at' LIMIT 1`;
      const rows = await sql.query(
        `UPDATE public.${table} SET active = false${hasUpdatedAt.length ? ', updated_at = now()' : ''} WHERE id = $1 RETURNING id`, [id]);
      return rows.length ? json({ ok:true, entity:table, id:rows[0].id, soft_deleted:true })
        : json({ ok:false, error:'NOT_FOUND' }, 404);
    }
    let deletedAppointmentId = null;
    if (table === 'appointment_services') {
      const [link] = await sql`SELECT appointment_id FROM public.appointment_services WHERE id = ${id} LIMIT 1`;
      deletedAppointmentId = link?.appointment_id || null;
    }
    const rows = await sql.query(`DELETE FROM public.${table} WHERE id = $1 RETURNING id`, [id]);
    if (rows.length && deletedAppointmentId) await stampAppointmentServiceManual(sql, deletedAppointmentId).catch(() => {});
    return rows.length ? json({ ok:true, entity:table, id:rows[0].id }) : json({ ok:false, error:'NOT_FOUND' }, 404);
  } catch (error) {
    if (error?.name === 'AbortError') return json({ ok:false, error:'AUTH_TIMEOUT' }, 504);
    const message = String(error?.message || '');
    if (error?.status && error?.message && /^[A-Z_]+$/.test(message)) {
      return json({ ok:false, error:message, message:error.message }, error.status);
    }
    if (message.endsWith('_required') || message.startsWith('NEGATIVE_VALUE:') || message.startsWith('INVALID_NUMBER:') ||
        ['EMPTY_PAYLOAD','INVALID_TRANSACTION_DIRECTION','INVALID_APPOINTMENT_PERIOD','INVALID_APPOINTMENT_STATUS','INVALID_AMOUNT','INVALID_DURATION','INVALID_MEDIA_REFERENCE','INVALID_DOCUMENT','DOCUMENT_CLIENT_REQUIRED','GUIDE_ITEMS_REQUIRED','GUIDE_ITEMS_TOO_MANY','GUIDE_ITEM_NAME_REQUIRED','GUIDE_ITEM_LINK_INVALID','GUIDE_ITEM_IMAGE_INVALID','GUIDE_SECTIONS_INVALID','TERM_PROCEDURE_REQUIRED','TERM_TEXT_REQUIRED','TERM_LAWYER_NOTICE_REQUIRED','INVALID_EMAIL','INVALID_CPF','AURA_ANSWERS_REQUIRED'].includes(message)) {
      return json({ ok:false, error:message, message:'Confira o campo indicado: ' + message }, 400);
    }
    console.error('EDDU_DATA_API_ERROR', { entity:table, method, error:message });
    return json({ ok:false, error:'DATABASE_OPERATION_FAILED',
      message:'Erro real do banco: ' + message.replace(/postgres(ql)?:\/\/\S+/gi, '[conexão oculta]').slice(0, 300) }, 500);
  }
}
export const onRequest = handler;