import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';

const ADMIN_EMAILS=new Set(['bragace28@gmail.com','fedgard67@gmail.com']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean=value=>String(value??'').trim();
const money=value=>Math.round(Number(value||0)*100)/100;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map();

async function authenticate(request,env){
  const match=String(request.headers.get('Authorization')||'').match(/^Bearer\\s+(.+)$/i);
  if(!match)return null;
  try{
    const base=authUrlForRequest(request,env);
    let jwks=jwksCache.get(base);
    if(!jwks){jwks=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));jwksCache.set(base,jwks);}
    const {payload}=await jwtVerify(match[1],jwks,{issuer:new URL(base).origin});
    if(!payload?.sub)return null;
    return {id:String(payload.sub),email:clean(payload.email).toLowerCase()};
  }catch(error){
    console.warn('EDDU_RECONCILIATION_AUTH_REJECTED',String(error?.code||error?.name||'JWT_INVALID'));
    return null;
  }
}
async function authorizedUser(sql,auth){
  const rows=await sql`SELECT id,auth_user_id,email,role,status
    FROM public.app_users
    WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email}
    LIMIT 2`;
  if(rows.length!==1)return false;
  const u=rows[0];
  return String(u.auth_user_id)===auth.id &&
    ADMIN_EMAILS.has(String(u.email||'').trim().toLowerCase()) &&
    String(u.role||'').toLowerCase()==='admin' &&
    ['active','ativo'].includes(String(u.status||'').toLowerCase());
}
function validOrigin(request){
  const origin=request.headers.get('Origin');
  try{return !!origin&&new URL(origin).origin===new URL(request.url).origin;}catch{return false;}
}
function validDateTime(value){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))throw new Error('Informe uma data e hora válidas.');
  return date.toISOString();
}
async function listReconciliation(sql){
  const bankTransactions=await sql`
    SELECT b.id,b.provider,b.external_id,b.amount,b.occurred_at,b.description,
      b.reconciliation_status,b.raw_payload,
      p.id AS matched_payment_id,p.command_id,p.gateway,p.method,p.status AS payment_status,
      p.amount AS payment_amount,p.paid_at
    FROM public.bank_transactions b
    LEFT JOIN public.payments p ON p.id::text=b.raw_payload->>'payment_id'
    ORDER BY b.occurred_at DESC,b.created_at DESC
    LIMIT 300
  `;
  const payments=await sql`
    SELECT p.id,p.command_id,p.client_id,p.gateway,p.method,p.amount,p.status,
      p.external_id,p.paid_at,p.created_at,
      CASE
        WHEN COALESCE(p.metadata->'feeEstimate'->>'net_amount','') ~ '^[0-9]+([.][0-9]+)?$'
          THEN (p.metadata->'feeEstimate'->>'net_amount')::numeric
        ELSE p.amount
      END AS net_amount,
      c.name AS client_name
    FROM public.payments p
    LEFT JOIN public.clients c ON c.id=p.client_id
    WHERE upper(p.status) IN ('PAID','RECEIVED','CONFIRMED','PAYED','SETTLED','PAGA','PAGO')
      AND COALESCE(p.metadata->>'reconciled','false')<>'true'
    ORDER BY COALESCE(p.paid_at,p.updated_at,p.created_at) DESC
    LIMIT 300
  `;
  const summary=await sql`
    SELECT
      count(*) FILTER(WHERE reconciliation_status='matched')::int AS matched_count,
      COALESCE(sum(amount) FILTER(WHERE reconciliation_status='matched'),0)::numeric AS matched_amount,
      count(*) FILTER(WHERE reconciliation_status<>'matched')::int AS pending_count,
      COALESCE(sum(amount) FILTER(WHERE reconciliation_status<>'matched'),0)::numeric AS pending_amount
    FROM public.bank_transactions
  `;
  return {bankTransactions,payments,summary:summary[0]||{matched_count:0,matched_amount:0,pending_count:0,pending_amount:0}};
}
async function registerMovement(sql,body,auth){
  const provider=clean(body.provider||'Manual');
  const externalId=clean(body.external_id)||('manual-'+crypto.randomUUID());
  const amount=money(body.amount);
  const occurredAt=validDateTime(body.occurred_at||body.date);
  const description=clean(body.description);
  if(!(amount>0)||!Number.isFinite(amount))throw new Error('O valor do movimento precisa ser maior que zero.');
  if(!description)throw new Error('Informe a descrição do movimento bancário.');
  const payload=body.raw_payload&&typeof body.raw_payload==='object'?body.raw_payload:{};
  const rows=await sql`
    INSERT INTO public.bank_transactions(provider,external_id,amount,occurred_at,description,reconciliation_status,raw_payload)
    VALUES(${provider},${externalId},${amount},${occurredAt},${description},'unmatched',
      ${JSON.stringify({...payload,registered_by:auth.id,source:'manual_finance_reconciliation'})}::jsonb)
    ON CONFLICT(provider,external_id) WHERE provider IS NOT NULL AND external_id IS NOT NULL
    DO NOTHING
    RETURNING id,provider,external_id,amount,occurred_at,description,reconciliation_status
  `;
  if(rows.length)return {movement:rows[0],created:true};
  const [existing]=await sql`SELECT id,provider,external_id,amount,occurred_at,description,reconciliation_status
    FROM public.bank_transactions WHERE provider=${provider} AND external_id=${externalId} LIMIT 1`;
  if(existing)return {movement:existing,created:false};
  throw new Error('Não foi possível registrar o movimento bancário.');
}
async function matchMovement(sql,body,auth){
  const bankId=clean(body.bank_transaction_id),paymentId=clean(body.payment_id);
  if(!UUID.test(bankId)||!UUID.test(paymentId))throw new Error('Selecione um movimento bancário e um pagamento válidos.');
  const rows=await sql`
    WITH bank AS (
      SELECT * FROM public.bank_transactions
      WHERE id=${bankId} AND reconciliation_status<>'matched'
        AND raw_payload->>'payment_id' IS NULL
      FOR UPDATE
    ), payment AS (
      SELECT * FROM public.payments
      WHERE id=${paymentId}
        AND upper(status) IN ('PAID','RECEIVED','CONFIRMED','PAYED','SETTLED','PAGA','PAGO')
        AND COALESCE(metadata->>'reconciled','false')<>'true'
      FOR UPDATE
    ), valid AS (
      SELECT b.id AS bank_id,p.id AS payment_id
      FROM bank b CROSS JOIN payment p
      WHERE ABS(b.amount-p.amount)<=0.01
         OR ABS(b.amount-CASE
            WHEN COALESCE(p.metadata->'feeEstimate'->>'net_amount','') ~ '^[0-9]+([.][0-9]+)?$'
              THEN (p.metadata->'feeEstimate'->>'net_amount')::numeric
            ELSE p.amount END)<=0.01
    ), changed_bank AS (
      UPDATE public.bank_transactions b
      SET reconciliation_status='matched',
        raw_payload=COALESCE(b.raw_payload,'{}'::jsonb)||jsonb_build_object(
          'payment_id',v.payment_id::text,'reconciled_at',now(),'reconciled_by',${auth.id}
        )
      FROM valid v WHERE b.id=v.bank_id
      RETURNING b.id,b.amount,b.reconciliation_status
    ), changed_payment AS (
      UPDATE public.payments p
      SET metadata=COALESCE(p.metadata,'{}'::jsonb)||jsonb_build_object(
        'reconciled',true,'bank_transaction_id',${bankId},'reconciled_at',now(),'reconciled_by',${auth.id}
      ),updated_at=now()
      FROM valid v WHERE p.id=v.payment_id
      RETURNING p.id
    )
    SELECT b.*,p.id AS payment_id FROM changed_bank b CROSS JOIN changed_payment p
  `;
  if(!rows.length)throw new Error('Não foi possível conciliar: movimento ou pagamento indisponível, já conciliado ou com valor diferente.');
  return rows[0];
}
async function unmatchMovement(sql,body){
  const bankId=clean(body.bank_transaction_id);
  if(!UUID.test(bankId))throw new Error('Movimento bancário inválido.');
  const rows=await sql`
    WITH target AS (
      SELECT id,raw_payload->>'payment_id' AS payment_id
      FROM public.bank_transactions
      WHERE id=${bankId} AND reconciliation_status='matched'
      FOR UPDATE
    ), bank AS (
      UPDATE public.bank_transactions b
      SET reconciliation_status='unmatched',
        raw_payload=COALESCE(b.raw_payload,'{}'::jsonb)-'payment_id'-'reconciled_at'-'reconciled_by'
      FROM target t WHERE b.id=t.id
      RETURNING b.id
    ), payment AS (
      UPDATE public.payments p
      SET metadata=COALESCE(p.metadata,'{}'::jsonb)-'reconciled'-'bank_transaction_id'-'reconciled_at'-'reconciled_by',
        updated_at=now()
      FROM target t WHERE p.id::text=t.payment_id
      RETURNING p.id
    )
    SELECT b.id,(SELECT count(*)::int FROM payment) AS payment_unlinked FROM bank b
  `;
  if(!rows.length)throw new Error('Movimento conciliado não encontrado.');
  return rows[0];
}
export async function onRequest({request,env}){
  if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
  const method=request.method.toUpperCase();
  if(!['GET','POST'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
  if(method==='POST'&&!validOrigin(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
  const auth=await authenticate(request,env);
  if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
  try{
    const sql=neon(env.NEON_DATABASE_URL);
    if(!await authorizedUser(sql,auth))return json({ok:false,error:'FORBIDDEN'},403);
    if(method==='GET')return json({ok:true,...await listReconciliation(sql)});
    let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
    if(!body||typeof body!=='object'||Array.isArray(body))return json({ok:false,error:'INVALID_BODY'},400);
    if(body.action==='register')return json({ok:true,...await registerMovement(sql,body,auth)},201);
    if(body.action==='match')return json({ok:true,match:await matchMovement(sql,body,auth)});
    if(body.action==='unmatch')return json({ok:true,match:await unmatchMovement(sql,body)});
    return json({ok:false,error:'UNKNOWN_ACTION'},400);
  }catch(error){
    const message=String(error?.message||error);
    console.error('EDDU_RECONCILIATION_API_ERROR',message);
    return json({ok:false,error:message},400);
  }
}
