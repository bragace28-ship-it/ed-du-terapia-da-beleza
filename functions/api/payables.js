import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from './_lib/neon-jwt.js';
import { validateInvoiceImport, buildInvoiceItems, invoiceFingerprint } from './_lib/invoice-import.js';
import { computePayablesAnalysis } from './_lib/payables-analysis.js';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control':'no-store, private', 'Vary':'Cookie, Authorization', 'X-Content-Type-Options':'nosniff' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean = value => String(value ?? '').trim();
const money = value => Math.round(Number(value || 0) * 100) / 100;

async function applicationUser(sql, auth) {
  const rows = await sql`SELECT id,auth_user_id,name,email,role,status,permissions
    FROM public.app_users
    WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email}
    ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
  if (rows.length !== 1) return null;
  let user = rows[0];
  if (!['active','ativo'].includes(String(user.status || '').toLowerCase())) return null;
  if (user.auth_user_id && String(user.auth_user_id) !== auth.id) return null;
  if (!user.auth_user_id) { if(!auth.emailVerified||!auth.email)return null; /* vínculo por e-mail exige e-mail verificado */
    const linked = await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now()
      WHERE id=${user.id} AND auth_user_id IS NULL
      RETURNING id,auth_user_id,name,email,role,status,permissions`;
    if (linked.length !== 1) return null;
    user = linked[0];
  }
  return user;
}
function canManageFinance(user) {
  if (['admin','owner','super_admin','administrator'].includes(String(user?.role || '').toLowerCase())) return true;
  const p = user?.permissions;
  if (Array.isArray(p)) return p.includes('*') || p.includes('finance') || p.includes('finance.*') || p.includes('payables');
  return !!(p && typeof p === 'object' && (p['*'] === true || p.finance === true || p['finance.*'] === true || p.payables === true || p.finance?.create === true || p.finance?.read === true || p.finance?.update === true));
}
function validOrigin(request) {
  const origin = request.headers.get('Origin');
  try { return !!origin && new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}
async function context(request, env) {
  if (!env.NEON_DATABASE_URL) throw Object.assign(new Error('DATABASE_NOT_CONFIGURED'), { status:503 });
  const auth = await getNeonAuthUser(request, env);
  if (!auth) throw Object.assign(new Error('UNAUTHORIZED'), { status:401 });
  const sql = neon(env.NEON_DATABASE_URL);
  const user = await applicationUser(sql, auth);
  if (!user || !canManageFinance(user)) throw Object.assign(new Error('FORBIDDEN'), { status:403 });
  return { sql, auth, user };
}
function validateAccount(body) {
  const description = clean(body.description);
  const supplier = clean(body.supplier || body.origin);
  const amount = money(body.amount);
  const dueAt = clean(body.due_at || body.due || body.dueDate).slice(0,10);
  const category = clean(body.category || body.cat || 'Outros');
  const classification = clean(body.classification || 'Salão');
  if (!description) throw new Error('Informe o nome ou a descrição da conta.');
  if (!(amount > 0) || !Number.isFinite(amount)) throw new Error('Informe um valor maior que zero.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueAt) || !Number.isFinite(new Date(dueAt + 'T12:00:00').getTime())) throw new Error('Informe uma data de vencimento válida.');
  if (!['Salão','Casa','Híbrida'].includes(classification)) throw new Error('Classificação inválida.');
  return { description, supplier:supplier || null, amount, due_at:dueAt, category, classification, card_invoice:!!body.card_invoice, metadata:body.metadata && typeof body.metadata === 'object' ? body.metadata : {} };
}
// Anexo de conta a pagar: o arquivo NÃO vai para o Postgres em base64
// (regra do app: Neon guarda referência, nunca o binário). Sem
// armazenamento ligado, a resposta é a pendência honesta — a conta não é
// criada/atualizada fingindo que o anexo foi guardado.
export function validateAttachment(attachment) {
  if (!attachment) return null;
  const data = String(attachment.data || attachment.dataUrl || '');
  if (data || String(attachment.storage_ref || attachment.ref || '').startsWith('data:')) {
    throw Object.assign(new Error('ATTACHMENT_STORAGE_NOT_CONFIGURED'), { status: 409,
      message: 'Anexo não guardado: o armazenamento de arquivos ainda não está ligado e o app não grava arquivo em base64 no banco. Guarde o documento e anexe quando o armazenamento estiver ativo — nada foi lançado com anexo fingido.' });
  }
  const ref = clean(attachment.storage_ref || attachment.ref || attachment.url);
  if (!/^(drive:[A-Za-z0-9_-]{8,}|https:\/\/[^\s]{4,})$/.test(ref)) {
    throw Object.assign(new Error('ATTACHMENT_REF_INVALID'), { status: 400,
      message: 'Anexo inválido: envie a referência do arquivo guardado (drive:... ou https://...), nunca o arquivo em base64.' });
  }
  return {
    filename: clean(attachment.filename || attachment.name || 'documento').slice(0, 200),
    mimeType: clean(attachment.mime_type || attachment.type || 'application/octet-stream').slice(0, 100),
    ref
  };
}
async function attachDocument(sql, payableId, attachment, userId) {
  const v = validateAttachment(attachment);
  if (!v) return null;
  const rows = await sql`INSERT INTO public.ocr_documents(payable_id,filename,mime_type,storage_ref,extracted_data,status)
    VALUES(${payableId},${v.filename},${v.mimeType},${v.ref},'{}'::jsonb,'anexo_recebido')
    RETURNING id,filename,mime_type,status,created_at`;
  if (!rows.length) throw new Error('Não foi possível guardar a referência do anexo.');
  await sql`UPDATE public.payables SET attachment_ref=${rows[0].id} WHERE id=${payableId}`;
  return rows[0];
}
async function listPayables(sql, url) {
  const documentId = url.searchParams.get('document');
  if (documentId) {
    if (!UUID.test(documentId)) return { error:'INVALID_DOCUMENT_ID' };
    const docs = await sql`SELECT id,filename,mime_type,storage_ref FROM public.ocr_documents WHERE id=${documentId} AND payable_id IS NOT NULL LIMIT 1`;
    if (!docs.length) return { error:'DOCUMENT_NOT_FOUND' };
    return { attachment:{ ...docs[0], storage_ref:String(docs[0].storage_ref||'').startsWith('data:') ? null : docs[0].storage_ref, legacy_base64_hidden:String(docs[0].storage_ref||'').startsWith('data:') } };
  }
  const rows = await sql`
    SELECT p.*,
      COALESCE((SELECT SUM(pp.amount) FROM public.payable_payments pp WHERE pp.payable_id=p.id),p.paid_amount,0) AS total_paid,
      COALESCE((SELECT json_agg(json_build_object('id',pp.id,'amount',pp.amount,'paid_at',pp.paid_at,'method',pp.method,'notes',pp.notes,'attachment_ref',pp.attachment_ref) ORDER BY pp.paid_at DESC)
        FROM public.payable_payments pp WHERE pp.payable_id=p.id),'[]'::json) AS payments,
      COALESCE((SELECT json_agg(json_build_object('id',d.id,'filename',d.filename,'mime_type',d.mime_type,'status',d.status,'created_at',d.created_at) ORDER BY d.created_at DESC)
        FROM public.ocr_documents d WHERE d.payable_id=p.id),'[]'::json) AS documents
    FROM public.payables p
    ORDER BY CASE WHEN p.status='Cancelada' THEN 1 ELSE 0 END,
      p.due_at ASC NULLS LAST, p.created_at DESC
    LIMIT 501
  `;
  const truncated = rows.length > 500;
  return { truncated, limit:500, payables:rows.slice(0,500).map(row => {
    const paid = Number(row.total_paid ?? row.paid_amount ?? 0);
    return { ...row, paid_amount:paid, remaining_amount:Math.max(0,Number(row.amount||0)-paid) };
  }) };
}
async function createPayable(sql, auth, body) {
  validateAttachment(body.attachment);
  const v = validateAccount(body);
  const rows = await sql`
    WITH created AS (
      INSERT INTO public.payables(description,supplier,amount,due_at,status,category,card_invoice,metadata,classification,paid_amount)
      VALUES(${v.description},${v.supplier},${v.amount},${v.due_at},'Aberta',${v.category},${v.card_invoice},
        ${JSON.stringify({ ...v.metadata, created_by:auth.id })}::jsonb,${v.classification},0)
      RETURNING *
    ), balance_ledger AS (
      INSERT INTO public.financial_transactions(type,direction,description,amount,due_date,status,category,metadata,created_by)
      SELECT 'payable','out',c.description,c.amount,c.due_at,'pending',c.category,
        jsonb_build_object('payable_id',c.id::text,'kind','balance'),${auth.id} FROM created c
      WHERE c.amount>0 RETURNING id
    )
    SELECT c.*, (SELECT count(*) FROM balance_ledger)::int AS ledger_rows FROM created c
  `;
  if (!rows.length) throw new Error('PAYABLE_CREATE_FAILED');
  let attachment = null;
  if (body.attachment) attachment = await attachDocument(sql, rows[0].id, body.attachment, auth.id);
  return { ...rows[0], paid_amount:0, remaining_amount:Number(rows[0].amount), payments:[], documents:attachment?[attachment]:[] };
}
async function updatePayable(sql, auth, body) {
  if (!UUID.test(String(body.id || ''))) throw new Error('ID_REQUIRED');
  validateAttachment(body.attachment);
  const v = validateAccount(body);
  const rows = await sql`
    WITH changed AS (
      UPDATE public.payables SET
        description=${v.description},supplier=${v.supplier},amount=${v.amount},due_at=${v.due_at},
        category=${v.category},classification=${v.classification},card_invoice=${v.card_invoice},
        metadata=COALESCE(metadata,'{}'::jsonb)||${JSON.stringify(v.metadata)}::jsonb,updated_at=now()
      WHERE id=${body.id} AND status<>'Cancelada' AND paid_amount<=${v.amount}
      RETURNING *
    ), ledger_update AS (
      UPDATE public.financial_transactions f SET
        description=c.description,amount=GREATEST(c.amount-c.paid_amount,0),due_date=c.due_at,
        status=CASE WHEN c.paid_amount>=c.amount THEN 'paid' ELSE 'pending' END,
        category=c.category,metadata=COALESCE(f.metadata,'{}'::jsonb)||jsonb_build_object('payable_id',c.id::text,'kind','balance'),
        paid_at=CASE WHEN c.paid_amount>=c.amount THEN now() ELSE NULL END,updated_at=now()
      FROM changed c WHERE f.metadata->>'payable_id'=c.id::text AND f.metadata->>'kind'='balance'
      RETURNING f.id
    ), ledger_insert AS (
      INSERT INTO public.financial_transactions(type,direction,description,amount,due_date,status,category,metadata,created_by)
      SELECT 'payable','out',c.description,c.amount-c.paid_amount,c.due_at,'pending',c.category,
        jsonb_build_object('payable_id',c.id::text,'kind','balance'),
        ${auth.id}
      FROM changed c
      WHERE c.amount>c.paid_amount AND NOT EXISTS (
        SELECT 1 FROM public.financial_transactions f WHERE f.metadata->>'payable_id'=c.id::text AND f.metadata->>'kind'='balance'
      )
      RETURNING id
    )
    SELECT c.*, (SELECT count(*) FROM ledger_update)::int AS ledger_updated,
      (SELECT count(*) FROM ledger_insert)::int AS ledger_inserted FROM changed c
  `;
  if (!rows.length) throw new Error('PAYABLE_NOT_FOUND_OR_AMOUNT_BELOW_PAID');
  if (body.attachment) await attachDocument(sql, rows[0].id, body.attachment, rows[0].created_by || null);
  return rows[0];
}
async function recordPayment(sql, auth, body) {
  const id=String(body.id||body.payable_id||'');
  const amount=money(body.payment_amount ?? body.amount);
  const method=clean(body.method || 'Outro');
  const notes=(clean(body.notes).slice(0,900) + (clean(body.idempotency_key || body.idempotencyKey) ? ' [idem:' + clean(body.idempotency_key || body.idempotencyKey).slice(0,120) + ']' : '')).trim();
  if (!UUID.test(id)) throw new Error('INVALID_PAYABLE_ID');
  if (!(amount>0) || !Number.isFinite(amount)) throw new Error('INVALID_PAYMENT_AMOUNT');
  const idemKey = clean(body.idempotency_key || body.idempotencyKey).slice(0, 120);
  if (idemKey) {
    const prior = await sql`SELECT pp.id, pp.amount FROM public.payable_payments pp
      WHERE pp.payable_id=${id} AND pp.notes LIKE ${'%[idem:' + idemKey + ']%'} LIMIT 1`;
    if (prior.length) {
      const [current] = await sql`SELECT * FROM public.payables WHERE id=${id} LIMIT 1`;
      return { ...current, replayed: true, payment_id: prior[0].id };
    }
  }
  const rows=await sql`
    WITH target AS (
      SELECT * FROM public.payables WHERE id=${id} AND status<>'Cancelada' FOR UPDATE
    ), payment AS (
      INSERT INTO public.payable_payments(payable_id,amount,paid_at,method,notes,created_by)
      SELECT t.id,${amount},COALESCE(NULLIF(${clean(body.paid_at)},'')::timestamptz,now()),${method},${notes},${auth.id}
      FROM target t WHERE (${amount} <= t.amount-t.paid_amount) AND (t.amount-t.paid_amount)>0
      AND (${idemKey || null}::text IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.payable_payments pp WHERE pp.payable_id=t.id AND pp.notes LIKE ${'%[idem:' + (idemKey||'') + ']%'}))
      RETURNING *
    ), changed AS (
      UPDATE public.payables p SET
        paid_amount=p.paid_amount+pm.amount,
        status=CASE WHEN p.paid_amount+pm.amount>=p.amount THEN 'Paga' ELSE 'Parcial' END,
        paid_at=CASE WHEN p.paid_amount+pm.amount>=p.amount THEN pm.paid_at ELSE NULL END,
        updated_at=now()
      FROM payment pm WHERE p.id=pm.payable_id RETURNING p.*
    ), payment_ledger AS (
      INSERT INTO public.financial_transactions(type,direction,description,amount,due_date,paid_at,status,category,metadata,created_by)
      SELECT 'payable','out',c.description,pm.amount,c.due_at,pm.paid_at,'paid',c.category,
        jsonb_build_object('payable_id',c.id::text,'payable_payment_id',pm.id::text,'kind','payment'),${auth.id}
      FROM changed c JOIN payment pm ON pm.payable_id=c.id RETURNING id
    ), balance_update AS (
      UPDATE public.financial_transactions f SET
        amount=GREATEST(c.amount-c.paid_amount,0),
        status=CASE WHEN c.paid_amount>=c.amount THEN 'paid' ELSE 'pending' END,
        paid_at=CASE WHEN c.paid_amount>=c.amount THEN now() ELSE NULL END,
        updated_at=now()
      FROM changed c WHERE f.metadata->>'payable_id'=c.id::text AND f.metadata->>'kind'='balance'
      RETURNING f.id
    ), balance_insert AS (
      INSERT INTO public.financial_transactions(type,direction,description,amount,due_date,status,category,metadata,created_by)
      SELECT 'payable','out',c.description,c.amount-c.paid_amount,c.due_at,'pending',c.category,
        jsonb_build_object('payable_id',c.id::text,'kind','balance'),${auth.id}
      FROM changed c WHERE c.amount>c.paid_amount AND NOT EXISTS (
        SELECT 1 FROM public.financial_transactions f WHERE f.metadata->>'payable_id'=c.id::text AND f.metadata->>'kind'='balance'
      ) RETURNING id
    )
    SELECT c.*, (SELECT count(*) FROM payment_ledger)::int AS payment_ledger_rows
    FROM changed c
  `;
  if (!rows.length) throw new Error('PAYMENT_EXCEEDS_BALANCE_OR_ACCOUNT_CLOSED');
  return rows[0];
}
async function cancelPayable(sql, body) {
  const id=String(body.id||'');
  if (!UUID.test(id)) throw new Error('INVALID_PAYABLE_ID');
  const rows=await sql`
    WITH changed AS (
      UPDATE public.payables SET status='Cancelada',cancelled_at=now(),cancelled_reason=${clean(body.reason).slice(0,500)||null},updated_at=now()
      WHERE id=${id} AND status<>'Paga' AND status<>'Cancelada' AND paid_amount<amount
      RETURNING *
    ), ledger AS (
      UPDATE public.financial_transactions f SET status='cancelled',amount=0,updated_at=now()
      FROM changed c WHERE f.metadata->>'payable_id'=c.id::text AND f.metadata->>'kind'='balance'
      RETURNING f.id
    )
    SELECT c.* FROM changed c
  `;
  if (!rows.length) throw new Error('PAYABLE_CANNOT_BE_CANCELLED');
  return rows[0];
}
async function deleteCancelled(sql, body) {
  const id=String(body.id||'');
  if (!UUID.test(id)) throw new Error('INVALID_PAYABLE_ID');
  const rows=await sql`
    WITH target AS (SELECT id FROM public.payables WHERE id=${id} AND status='Cancelada'),
    documents AS (DELETE FROM public.ocr_documents d USING target t WHERE d.payable_id=t.id RETURNING d.id),
    ledger AS (DELETE FROM public.financial_transactions f USING target t WHERE f.metadata->>'payable_id'=t.id::text RETURNING f.id),
    removed AS (DELETE FROM public.payables p USING target t WHERE p.id=t.id RETURNING p.id)
    SELECT r.id,(SELECT count(*) FROM documents)::int AS documents_removed,(SELECT count(*) FROM ledger)::int AS ledger_removed FROM removed r
  `;
  if (!rows.length) throw new Error('ONLY_CANCELLED_PAYABLES_CAN_BE_DELETED');
  return rows[0];
}
async function payablesAnalysis(sql, url) {
  const refParam = clean(url.searchParams.get('ref')).slice(0, 10);
  const reference = /^\d{4}-\d{2}-\d{2}$/.test(refParam) ? refParam : new Date().toISOString().slice(0, 10);
  const rows = await sql`
    SELECT description,supplier,amount,paid_amount,due_at,status,category,card_invoice,metadata
    FROM public.payables
    WHERE status<>'Cancelada' AND due_at IS NOT NULL
      AND due_at >= (${reference}::date - INTERVAL '2 months')
      AND due_at <= (${reference}::date + INTERVAL '13 months')
    ORDER BY due_at ASC LIMIT 2000`;
  return computePayablesAnalysis(rows, reference);
}
async function importInvoice(sql, auth, body) {
  const { invoice, purchases, force, forceDivergence } = validateInvoiceImport(body);
  const invoiceKey = invoiceFingerprint(invoice);
  const { items, summary } = buildInvoiceItems(invoice, purchases, invoiceKey);
  if (!items.length) throw new Error('Nenhum lançamento positivo para importar (só estornos).');
  // Servidor também trava divergência: lançar com soma ≠ total exige a
  // confirmação explícita (forceDivergence), igual à tela. Antes, uma
  // chamada direta importava divergente sem registrar a decisão.
  if (Math.abs(summary.divergence) > 0.01 && !forceDivergence) {
    throw new Error('DIVERGENCIA_FATURA: a soma dos lançamentos (' + summary.checked_total.toFixed(2).replace('.', ',') +
      ') não fecha com o total da fatura (' + summary.invoice_total.toFixed(2).replace('.', ',') +
      '). Corrija os lançamentos ou confirme o lançamento com divergência registrada.');
  }
  const invoiceMetadata = {
    invoice_key: invoiceKey, card_last4: invoice.card_last4, filename: invoice.filename,
    purchases: purchases.length, summary, ocr: true, created_by: auth.id
  };
  const extracted = {
    invoice_key: invoiceKey, card_name: invoice.card_name, card_last4: invoice.card_last4,
    total: invoice.total, due_at: invoice.due_at, summary,
    raw_text_excerpt: clean(body.raw_text).slice(0, 4000) || null
  };
  const rows = await sql`
    WITH lock AS (SELECT pg_advisory_xact_lock(hashtext(${'eddu-fatura-' + invoiceKey}))),
    existing AS (
      SELECT id,card_name,amount,due_at,created_at FROM public.card_invoices CROSS JOIN lock WHERE metadata->>'invoice_key'=${invoiceKey} AND status<>'Cancelada' AND ${force}=false
      ORDER BY created_at DESC LIMIT 1
    ), inv AS (
      INSERT INTO public.card_invoices(card_name,amount,due_at,category,status,metadata)
      SELECT ${invoice.card_name},${invoice.total},${invoice.due_at},${invoice.category},'Analisada',${JSON.stringify(invoiceMetadata)}::jsonb
      WHERE NOT EXISTS (SELECT 1 FROM existing)
      RETURNING id
    ), incoming AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(items)}::jsonb)
        AS x(description text,supplier text,amount numeric,due_at date,category text,classification text,metadata jsonb)
    ), superseded AS (
      -- Parcela que era projeção da fatura anterior e agora veio real
      -- (ou projeção repetida): a projeção aberta e não paga é
      -- cancelada como substituída, nunca fica duplicada ao lado.
      UPDATE public.payables p SET status='Cancelada',cancelled_at=now(),
        cancelled_reason='Projeção substituída pela fatura importada (' || ${invoiceKey} || ')',
        metadata=COALESCE(p.metadata,'{}'::jsonb)||jsonb_build_object('superseded_by_invoice_key',${invoiceKey}),
        updated_at=now()
      WHERE EXISTS (SELECT 1 FROM inv)
        AND p.status<>'Cancelada' AND COALESCE(p.paid_amount,0)=0
        AND (p.metadata->>'projected')='true'
        AND EXISTS (
          SELECT 1 FROM incoming x
          WHERE (x.metadata->>'purchase_key') IS NOT NULL
            AND (x.metadata->>'installment_no')=(p.metadata->>'installment_no')
            AND (
              (p.metadata->>'purchase_key')=(x.metadata->>'purchase_key')
              OR ((p.metadata->>'purchase_key') IS NULL
                  AND lower(COALESCE(p.supplier,''))=lower(COALESCE(x.supplier,''))
                  AND p.amount=(x.metadata->>'gross_amount')::numeric
                  AND (p.metadata->>'installments')=(x.metadata->>'installments')
                  AND lower(COALESCE(p.metadata->>'card_name',''))=lower(COALESCE(x.metadata->>'card_name','')))
            )
        )
      RETURNING p.id
    ), superseded_ledger AS (
      UPDATE public.financial_transactions f SET status='cancelled',amount=0,updated_at=now()
      WHERE f.metadata->>'payable_id' IN (SELECT id::text FROM superseded)
        AND f.metadata->>'kind'='balance'
      RETURNING f.id
    ), created AS (
      INSERT INTO public.payables(description,supplier,amount,due_at,status,category,card_invoice,metadata,classification,paid_amount)
      SELECT x.description,x.supplier,x.amount,x.due_at,'Aberta',x.category,true,
        x.metadata || jsonb_build_object('invoice_id',(SELECT id::text FROM inv),'created_by',${auth.id}),
        x.classification,0
      FROM incoming x
      WHERE EXISTS (SELECT 1 FROM inv)
        -- Mesma compra/parcela já lançada de verdade (ou projeção já
        -- paga): não duplica; conta como ignorada no retorno.
        AND NOT EXISTS (
          SELECT 1 FROM public.payables p
          WHERE p.status<>'Cancelada'
            AND p.id NOT IN (SELECT id FROM superseded)
            AND (x.metadata->>'purchase_key') IS NOT NULL
            AND (x.metadata->>'installment_no')=(p.metadata->>'installment_no')
            AND (
              (p.metadata->>'purchase_key')=(x.metadata->>'purchase_key')
              OR ((p.metadata->>'purchase_key') IS NULL
                  AND lower(COALESCE(p.supplier,''))=lower(COALESCE(x.supplier,''))
                  AND p.amount=(x.metadata->>'gross_amount')::numeric
                  AND (p.metadata->>'installments')=(x.metadata->>'installments')
                  AND lower(COALESCE(p.metadata->>'card_name',''))=lower(COALESCE(x.metadata->>'card_name','')))
            )
        )
      RETURNING id,amount,metadata
    ), ledger AS (
      INSERT INTO public.financial_transactions(type,direction,description,amount,due_date,status,category,metadata,created_by)
      SELECT 'payable','out',p.description,p.amount,p.due_at,'pending',p.category,
        jsonb_build_object('payable_id',p.id::text,'kind','balance','invoice_key',${invoiceKey}),${auth.id}
      FROM public.payables p WHERE p.id IN (SELECT id FROM created) AND p.amount>0
      RETURNING id
    ), doc AS (
      INSERT INTO public.ocr_documents(payable_id,filename,mime_type,storage_ref,extracted_data,status)
      SELECT NULL,${invoice.filename},${invoice.mime_type},NULL,${JSON.stringify(extracted)}::jsonb,'confirmed'
      WHERE EXISTS (SELECT 1 FROM inv)
      RETURNING id
    )
    SELECT
      (SELECT row_to_json(e) FROM existing e) AS existing_invoice,
      (SELECT id FROM inv) AS invoice_id,
      (SELECT count(*) FROM created)::int AS created_count,
      (SELECT count(*) FROM superseded)::int AS superseded_count,
      (SELECT count(*) FROM incoming)::int AS incoming_count,
      (SELECT count(*) FROM created WHERE (metadata->>'projected')='true')::int AS projected_count,
      (SELECT count(*) FROM ledger)::int AS ledger_rows,
      (SELECT id FROM doc) AS document_id`;
  const result = rows[0] || {};
  if (result.existing_invoice) {
    return { duplicate: true, invoice_key: invoiceKey, existing_invoice: result.existing_invoice, summary };
  }
  if (!result.invoice_id) throw new Error('INVOICE_IMPORT_FAILED');
  return {
    duplicate: false, invoice_key: invoiceKey, invoice_id: result.invoice_id,
    created_count: result.created_count, projected_count: result.projected_count,
    superseded_count: result.superseded_count || 0,
    skipped_duplicate_count: Math.max(0, (result.incoming_count || 0) - (result.created_count || 0)),
    document_id: result.document_id, summary
  };
}
export async function onRequest({ request, env }) {
  const method=request.method.toUpperCase();
  if (!['GET','POST','PATCH','DELETE'].includes(method)) return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
  if (method!=='GET' && !validOrigin(request)) return json({ok:false,error:'INVALID_ORIGIN'},403);
  try {
    const {sql,auth}=await context(request,env);
    if(method==='GET'){
      const url=new URL(request.url);
      if(url.searchParams.get('analysis')==='1') return json({ok:true,analysis:await payablesAnalysis(sql,url)});
      const result=await listPayables(sql,url);
      if(result.error)return json({ok:false,error:result.error},404);
      return json({ok:true,...result});
    }
    let body={};
    if(method!=='GET'){try{body=await request.json()}catch{return json({ok:false,error:'INVALID_BODY'},400);}}
    if(method==='POST'){
      if(body.action==='invoice-import') return json({ok:true,import:await importInvoice(sql,auth,body)},201);
      if(body.action==='payment') return json({ok:true,payable:await recordPayment(sql,auth,body)});
      if(body.action==='cancel') return json({ok:true,payable:await cancelPayable(sql,body)});
      if(body.action==='attachment'){
        const id=String(body.id||'');
        if(!UUID.test(id))throw new Error('INVALID_PAYABLE_ID');
        const attachment=await attachDocument(sql,id,body.attachment,auth.id);
        return json({ok:true,attachment});
      }
      return json({ok:true,payable:await createPayable(sql,auth,body)},201);
    }
    if(method==='PATCH') return json({ok:true,payable:await updatePayable(sql,auth,body)});
    if(method==='DELETE') return json({ok:true,deleted:await deleteCancelled(sql,body)});
  } catch(error) {
    const message=String(error?.message||error);
    const status=error?.status||(['UNAUTHORIZED','FORBIDDEN'].includes(message)?(message==='UNAUTHORIZED'?401:403):400);
    console.error('EDDU_PAYABLES_API_ERROR',message);
    return json({ok:false,error:message,message:error?.message && error.message!==message ? error.message : message},status);
  }
}
