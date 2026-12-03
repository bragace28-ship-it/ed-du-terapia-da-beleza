import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';
import { qaAdminForRequest } from './_lib/qa-auth.js';

const DEFAULT_AUTH_URL = 'https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control':'no-store, private', 'Vary':'Cookie, Authorization', 'X-Content-Type-Options':'nosniff' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean = value => String(value ?? '').trim();
const money = value => Math.round(Number(value || 0) * 100) / 100;

function bearer(request) {
  const match = String(request.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] || null;
}
const jwksCache = new Map();
function authJwks(base) {
  let resolver = jwksCache.get(base);
  if (!resolver) {
    resolver = createRemoteJWKSet(new URL(base + '/.well-known/jwks.json'));
    jwksCache.set(base, resolver);
  }
  return { resolver, issuer:new URL(base).origin };
}
async function authenticate(request, env, sql) {
  const qa=await qaAdminForRequest(request,env,sql);if(qa)return qa;
  const token = bearer(request);
  if (!token) return null;
  try {
    const base = authUrlForRequest(request,env);
    const { resolver, issuer } = authJwks(base);
    const { payload } = await jwtVerify(token, resolver, { issuer });
    if (!payload?.sub) return null;
    return {
      id:String(payload.sub),
      email:clean(payload.email).toLowerCase(),
      emailVerified:payload.emailVerified === true || payload.email_verified === true
    };
  } catch (error) {
    console.warn('EDDU_PAYABLES_AUTH_REJECTED', String(error?.code || error?.name || 'JWT_INVALID'));
    return null;
  }
}
async function applicationUser(sql, auth) {
  const rows = await sql`SELECT id,auth_user_id,name,email,role,status,permissions
    FROM public.app_users
    WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email}
    ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
  if (rows.length !== 1) return null;
  let user = rows[0];
  if (!['active','ativo'].includes(String(user.status || '').toLowerCase())) return null;
  if (user.auth_user_id && String(user.auth_user_id) !== auth.id) return null;
  if (!user.auth_user_id) {
    const linked = await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now()
      WHERE id=${user.id} AND auth_user_id IS NULL
      RETURNING id,auth_user_id,name,email,role,status,permissions`;
    if (linked.length !== 1) return null;
    user = linked[0];
  }
  return user;
}
const FINANCE_ADMIN_EMAILS = new Set([
  'bragace28@gmail.com',
  'fedgard67@gmail.com'
]);
function canManageFinance(user, auth) {
  const email = clean(user?.email).toLowerCase();
  const authEmail = clean(auth?.email).toLowerCase();
  return Boolean(
    auth?.id &&
    String(user?.auth_user_id || '') === String(auth.id) &&
    email &&
    email === authEmail &&
    FINANCE_ADMIN_EMAILS.has(email) &&
    String(user?.role || '').toLowerCase() === 'admin' &&
    ['active','ativo'].includes(String(user?.status || '').toLowerCase())
  );
}
function validOrigin(request) {
  const origin = request.headers.get('Origin');
  try { return !!origin && new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}
async function context(request, env) {
  if (!env.NEON_DATABASE_URL) throw Object.assign(new Error('DATABASE_NOT_CONFIGURED'), { status:503 });
  const sql = neon(env.NEON_DATABASE_URL);
  const auth = await authenticate(request, env, sql);
  if (!auth) throw Object.assign(new Error('UNAUTHORIZED'), { status:401 });
  const user = await applicationUser(sql, auth);
  if (!user || !canManageFinance(user, auth)) throw Object.assign(new Error('FORBIDDEN'), { status:403 });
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
async function attachDocument(sql, payableId, attachment, userId) {
  if (!attachment) return null;
  const filename = clean(attachment.filename || attachment.name || 'documento');
  const mimeType = clean(attachment.mime_type || attachment.type || 'application/octet-stream');
  const data = String(attachment.data || attachment.dataUrl || '');
  if (!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(data)) throw new Error('Anexo inválido. Use imagem PNG/JPEG/WEBP ou PDF.');
  if (data.length > 1900000) throw new Error('Arquivo muito grande. O limite atual é 1,4 MB.');
  const rows = await sql`INSERT INTO public.ocr_documents(payable_id,filename,mime_type,storage_ref,extracted_data,status)
    VALUES(${payableId},${filename},${mimeType},${data},'{}'::jsonb,'anexo_recebido')
    RETURNING id,filename,mime_type,status,created_at`;
  if (!rows.length) throw new Error('Não foi possível guardar o anexo.');
  await sql`UPDATE public.payables SET attachment_ref=${rows[0].id} WHERE id=${payableId}`;
  return rows[0];
}
async function listPayables(sql, url) {
  const documentId = url.searchParams.get('document');
  if (documentId) {
    if (!UUID.test(documentId)) return { error:'INVALID_DOCUMENT_ID' };
    const docs = await sql`SELECT id,filename,mime_type,storage_ref FROM public.ocr_documents WHERE id=${documentId} AND payable_id IS NOT NULL LIMIT 1`;
    if (!docs.length) return { error:'DOCUMENT_NOT_FOUND' };
    return { attachment:docs[0] };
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
    LIMIT 500
  `;
  return { payables:rows.map(row => {
    const paid = Number(row.total_paid ?? row.paid_amount ?? 0);
    return { ...row, paid_amount:paid, remaining_amount:Math.max(0,Number(row.amount||0)-paid) };
  }) };
}
async function createCardInvoice(sql,auth,body){
  const cardName=clean(body.card_name||body.card||'');
  const amount=money(body.amount);
  const dueAt=clean(body.due_at||body.due||'').slice(0,10);
  const category=clean(body.category||'Cartão');
  const classification=clean(body.classification||'Salão');
  if(!cardName)throw new Error('Informe o cartão utilizado.');
  if(!(amount>0)||!Number.isFinite(amount))throw new Error('Informe um valor de fatura maior que zero.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dueAt)||!Number.isFinite(new Date(dueAt+'T12:00:00').getTime()))throw new Error('Informe um vencimento válido.');
  if(!['Salão','Casa','Híbrida'].includes(classification))throw new Error('Classificação inválida.');
  const meta=body.metadata&&typeof body.metadata==='object'?body.metadata:{};
  const rows=await sql`
    WITH invoice AS (
      INSERT INTO public.card_invoices(card_name,amount,due_at,category,status,metadata)
      VALUES(${cardName},${amount},${dueAt},${category},'Aberta',
        ${JSON.stringify({...meta,created_by:auth.id})}::jsonb)
      RETURNING *
    ), payable AS (
      INSERT INTO public.payables(description,supplier,amount,due_at,status,category,card_invoice,metadata,classification,paid_amount)
      SELECT 'Fatura '||i.card_name,i.card_name,i.amount,i.due_at,'Aberta',i.category,true,
        jsonb_build_object('card_invoice_id',i.id::text,'created_by',${auth.id}),${classification},0
      FROM invoice i RETURNING *
    ), ledger AS (
      INSERT INTO public.financial_transactions(type,direction,description,amount,due_date,status,category,metadata,created_by)
      SELECT 'payable','out',p.description,p.amount,p.due_at,'pending',p.category,
        jsonb_build_object('payable_id',p.id::text,'card_invoice_id',i.id::text,'kind','balance'),${auth.id}
      FROM payable p CROSS JOIN invoice i
      WHERE p.amount>0 RETURNING id
    )
    SELECT i.*,row_to_json(p) AS payable,
      (SELECT count(*)::int FROM ledger) AS ledger_rows
    FROM invoice i CROSS JOIN payable p
  `;
  if(!rows.length)throw new Error('Não foi possível gravar a fatura e a conta vinculada no Neon.');
  return rows[0];
}

async function createPayable(sql, auth, body) {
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
  const notes=clean(body.notes).slice(0,1000);
  if (!UUID.test(id)) throw new Error('INVALID_PAYABLE_ID');
  if (!(amount>0) || !Number.isFinite(amount)) throw new Error('INVALID_PAYMENT_AMOUNT');
  const rows=await sql`
    WITH target AS (
      SELECT * FROM public.payables WHERE id=${id} AND status<>'Cancelada' FOR UPDATE
    ), payment AS (
      INSERT INTO public.payable_payments(payable_id,amount,paid_at,method,notes,created_by)
      SELECT t.id,${amount},COALESCE(NULLIF(${clean(body.paid_at)},'')::timestamptz,now()),${method},${notes},${auth.id}
      FROM target t WHERE (${amount} <= t.amount-t.paid_amount) AND (t.amount-t.paid_amount)>0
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
export async function onRequest({ request, env }) {
  const method=request.method.toUpperCase();
  if (!['GET','POST','PATCH','DELETE'].includes(method)) return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
  if (method!=='GET' && !validOrigin(request)) return json({ok:false,error:'INVALID_ORIGIN'},403);
  try {
    const {sql,auth}=await context(request,env);
    if(method==='GET'){
      const result=await listPayables(sql,new URL(request.url));
      if(result.error)return json({ok:false,error:result.error},404);
      return json({ok:true,...result});
    }
    let body={};
    if(method!=='GET'){try{body=await request.json()}catch{return json({ok:false,error:'INVALID_BODY'},400);}}
    if(method==='POST'){
      if(body.action==='card_invoice') return json({ok:true,invoice:await createCardInvoice(sql,auth,body)},201);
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
    return json({ok:false,error:message},status);
  }
}
