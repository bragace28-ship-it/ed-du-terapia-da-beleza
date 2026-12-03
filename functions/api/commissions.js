import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';

const ADMIN_EMAILS=new Set(['bragace28@gmail.com','fedgard67@gmail.com']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean=v=>String(v??'').trim();
const money=v=>Math.round(Number(v||0)*100)/100;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map();
async function authenticate(request,env){
 const match=String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i);if(!match)return null;
 try{
  const base=authUrlForRequest(request,env);let jwks=jwksCache.get(base);
  if(!jwks){jwks=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));jwksCache.set(base,jwks);}
  const {payload}=await jwtVerify(match[1],jwks,{issuer:new URL(base).origin});
  if(!payload?.sub)return null;
  return {id:String(payload.sub),email:clean(payload.email).toLowerCase()};
 }catch(error){console.warn('EDDU_COMMISSION_AUTH_REJECTED',String(error?.code||error?.name||'JWT_INVALID'));return null;}
}
async function authorize(sql,auth){
 const rows=await sql`SELECT id,auth_user_id,email,role,status
  FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email} LIMIT 2`;
 if(rows.length!==1)return false;
 const u=rows[0];
 return String(u.auth_user_id)===auth.id &&
  ADMIN_EMAILS.has(clean(u.email).toLowerCase()) &&
  String(u.role||'').toLowerCase()==='admin' &&
  ['active','ativo'].includes(String(u.status||'').toLowerCase());
}
function validOrigin(request){const origin=request.headers.get('Origin');try{return !!origin&&new URL(origin).origin===new URL(request.url).origin;}catch{return false;}}
async function list(sql){
 return await sql`
  SELECT cm.id,cm.professional_id,cm.command_id,cm.base_amount,cm.commission_rate,
   cm.commission_amount,cm.paid_amount,cm.status,cm.created_at,cm.updated_at,
   p.name AS professional_name,c.total AS command_total,c.created_at AS command_created_at,
   cl.name AS client_name,
   COALESCE((SELECT json_agg(json_build_object('id',f.id,'amount',f.amount,'paid_at',f.paid_at,
      'description',f.description,'metadata',f.metadata) ORDER BY f.paid_at DESC)
    FROM public.financial_transactions f
    WHERE f.type='commission' AND f.direction='out' AND f.metadata->>'commission_id'=cm.id::text),'[]'::json) AS payments
  FROM public.commissions cm
  LEFT JOIN public.professionals p ON p.id=cm.professional_id
  LEFT JOIN public.commands c ON c.id=cm.command_id
  LEFT JOIN public.clients cl ON cl.id=c.client_id
  ORDER BY cm.created_at DESC,professional_name ASC
  LIMIT 1000
 `;
}
async function pay(sql,auth,body){
 const id=clean(body.commission_id||body.id),amount=money(body.amount),method=clean(body.method||'PIX').slice(0,40),notes=clean(body.notes).slice(0,300);
 if(!UUID.test(id))throw new Error('Selecione uma comissão válida.');
 if(!(amount>0)||!Number.isFinite(amount))throw new Error('Informe um valor maior que zero.');
 const rows=await sql`
  WITH target AS (
   SELECT cm.*,p.name AS professional_name
   FROM public.commissions cm
   LEFT JOIN public.professionals p ON p.id=cm.professional_id
   WHERE cm.id=${id} FOR UPDATE OF cm
  ), changed AS (
   UPDATE public.commissions cm SET
    paid_amount=cm.paid_amount+${amount},
    status=CASE WHEN cm.paid_amount+${amount}>=cm.commission_amount THEN 'Paga' ELSE 'Parcial' END,
    updated_at=now()
   FROM target t
   WHERE cm.id=t.id AND ${amount}>0 AND ${amount}<=t.commission_amount-t.paid_amount
   RETURNING cm.*,t.professional_name
  ), ledger AS (
   INSERT INTO public.financial_transactions(
    type,direction,command_id,description,amount,paid_at,status,category,metadata,created_by
   )
   SELECT 'commission','out',c.command_id,
    'Pagamento de comissão — '||COALESCE(c.professional_name,'Profissional'),
    ${amount},now(),'paid','commission',
    jsonb_build_object('commission_id',c.id::text,'professional_id',c.professional_id::text,
      'method',${method},'notes',${notes}),${auth.id}::uuid
   FROM changed c RETURNING id,amount,paid_at
  )
  SELECT c.*,(SELECT row_to_json(l) FROM ledger l LIMIT 1) AS payment
  FROM changed c
 `;
 if(!rows.length)throw new Error('Pagamento maior que o saldo de comissão ou registro não encontrado.');
 return rows[0];
}
export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const method=request.method.toUpperCase();if(!['GET','POST'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(method==='POST'&&!validOrigin(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const sql=neon(env.NEON_DATABASE_URL);
  if(!await authorize(sql,auth))return json({ok:false,error:'FORBIDDEN'},403);
  if(method==='GET')return json({ok:true,commissions:await list(sql)});
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  if(String(body?.action||'')!=='pay')return json({ok:false,error:'UNKNOWN_ACTION'},400);
  const result=await pay(sql,auth,body);
  return json({ok:true,commission:result});
 }catch(error){
  const message=String(error?.message||error);console.error('EDDU_COMMISSION_API_ERROR',message);
  return json({ok:false,error:message},400);
 }
}
