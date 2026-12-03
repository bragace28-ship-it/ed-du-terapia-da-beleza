import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';

const ADMIN_EMAILS=new Set(['bragace28@gmail.com','fedgard67@gmail.com']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean=v=>String(v??'').trim();
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map();
async function authenticate(request,env){
 const token=String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return null;
 try{const base=authUrlForRequest(request,env);let jwks=jwksCache.get(base);if(!jwks){jwks=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));jwksCache.set(base,jwks);}
  const {payload}=await jwtVerify(token,jwks,{issuer:new URL(base).origin});return payload?.sub?{id:String(payload.sub),email:clean(payload.email).toLowerCase()}:null;
 }catch(e){console.warn('EDDU_REFERRAL_ADMIN_AUTH_REJECTED',String(e?.code||e?.name||'JWT_INVALID'));return null;}
}
async function authorized(sql,auth){
 const rows=await sql`SELECT auth_user_id,email,role,status FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email} LIMIT 2`;
 if(rows.length!==1)return false;const u=rows[0];
 return String(u.auth_user_id)===auth.id&&ADMIN_EMAILS.has(clean(u.email).toLowerCase())&&String(u.role).toLowerCase()==='admin'&&['active','ativo'].includes(String(u.status).toLowerCase());
}
function originOk(request){try{return !!request.headers.get('Origin')&&new URL(request.headers.get('Origin')).origin===new URL(request.url).origin;}catch{return false;}}
async function list(sql){
 const referrals=await sql`
  SELECT r.id,r.referrer_client_id,r.referred_name,r.referred_phone,r.status,r.points_awarded,r.created_at,r.updated_at,
    ref.name AS referrer_name,g.id AS gift_card_id,g.code AS gift_code,g.title AS gift_title,
    g.status AS gift_status,g.metadata AS gift_metadata
  FROM public.referrals r
  LEFT JOIN public.clients ref ON ref.id=r.referrer_client_id
  LEFT JOIN public.gift_cards g ON g.id=r.gift_card_id
  ORDER BY r.created_at DESC LIMIT 500
 `;
 const paidCommands=await sql`
  SELECT c.id,c.client_id,cl.name AS client_name,cl.phone AS client_phone,c.status,c.total,c.closed_at,c.created_at,
   COALESCE((SELECT json_agg(json_build_object('description',i.description,'service_id',i.service_id,'total',i.total) ORDER BY i.created_at)
    FROM public.command_items i WHERE i.command_id=c.id),'[]'::json) AS items
  FROM public.commands c JOIN public.clients cl ON cl.id=c.client_id
  WHERE c.status='paid'
    AND EXISTS(SELECT 1 FROM public.payments p WHERE p.command_id=c.id AND upper(p.status) IN ('PAID','RECEIVED','CONFIRMED','PAYED','SETTLED'))
  ORDER BY COALESCE(c.closed_at,c.created_at) DESC LIMIT 500
 `;
 return {referrals,paidCommands};
}
async function validate(sql,auth,body){
 const referralId=clean(body.referral_id),commandId=clean(body.command_id);
 if(!UUID.test(referralId)||!UUID.test(commandId))throw new Error('Selecione uma indicação e uma comanda válida.');
 const rows=await sql`
  WITH target AS MATERIALIZED (
   SELECT r.id AS referral_id,r.referrer_client_id,r.points_awarded,
    g.id AS gift_card_id,g.metadata AS gift_metadata,c.id AS command_id,c.client_id AS referred_client_id,
    cli.name AS actual_client_name,cli.phone AS actual_client_phone
   FROM public.referrals r
   JOIN public.gift_cards g ON g.id=r.gift_card_id
   JOIN public.commands c ON c.id=${commandId}
   JOIN public.clients cli ON cli.id=c.client_id
   WHERE r.id=${referralId} AND r.status='Pendente' AND r.points_awarded=0
    AND g.status='Disponível'
    AND c.status='paid'
    AND EXISTS(SELECT 1 FROM public.payments p WHERE p.command_id=c.id AND upper(p.status) IN ('PAID','RECEIVED','CONFIRMED','PAYED','SETTLED'))
    AND (
      (regexp_replace(COALESCE(r.referred_phone,''),'\\D','','g')<>'' AND regexp_replace(COALESCE(cli.phone,''),'\\D','','g')=regexp_replace(COALESCE(r.referred_phone,''),'\\D','','g'))
      OR lower(btrim(cli.name))=lower(btrim(r.referred_name))
    )
    AND EXISTS(
      SELECT 1 FROM public.command_items i
      WHERE i.command_id=c.id AND i.item_type='service'
       AND (
        i.service_id::text=COALESCE(g.metadata->>'service_id','')
        OR lower(btrim(i.description))=lower(btrim(COALESCE(g.metadata->>'service_name','')))
       )
    )
   FOR UPDATE OF r,g
  ), gift_used AS (
   UPDATE public.gift_cards g
   SET status='Utilizado',
    metadata=COALESCE(g.metadata,'{}'::jsonb)||jsonb_build_object(
     'used_by_command',t.command_id::text,'used_at',now(),'validated_by',${auth.id}
    ),updated_at=now()
   FROM target t WHERE g.id=t.gift_card_id AND g.status='Disponível'
   RETURNING g.id
  ), referral_done AS (
   UPDATE public.referrals r
   SET status='Validado',points_awarded=100,updated_at=now()
   FROM target t,gift_used g
   WHERE r.id=t.referral_id AND r.points_awarded=0
   RETURNING r.id,r.referrer_client_id
  ), account AS (
   INSERT INTO public.loyalty_accounts(client_id,points_balance)
   SELECT r.referrer_client_id,100 FROM referral_done r WHERE r.referrer_client_id IS NOT NULL
   ON CONFLICT(client_id) DO UPDATE SET points_balance=public.loyalty_accounts.points_balance+100,updated_at=now()
   RETURNING id,client_id,points_balance
  ), legacy_balance AS (
   UPDATE public.clients c SET loyalty_points=c.loyalty_points+100,updated_at=now()
   FROM account a WHERE c.id=a.client_id RETURNING c.id
  ), ledger AS (
   INSERT INTO public.loyalty_transactions(loyalty_account_id,points,reason,referral_id)
   SELECT a.id,100,'Indicação: Gift Card usado e serviço confirmado',r.id
   FROM account a JOIN referral_done r ON r.referrer_client_id=a.client_id
   RETURNING id,loyalty_account_id,points
  )
  SELECT r.id AS referral_id,r.referrer_client_id,a.points_balance,
   g.id AS gift_card_id,g.status AS gift_status,c.id AS command_id,
   (SELECT count(*)::int FROM ledger) AS ledger_rows,
   (SELECT count(*)::int FROM legacy_balance) AS client_balance_rows
  FROM referral_done r
  JOIN account a ON a.client_id=r.referrer_client_id
  JOIN public.gift_cards g ON g.id=(SELECT gift_card_id FROM target LIMIT 1)
  JOIN public.commands c ON c.id=(SELECT command_id FROM target LIMIT 1)
 `;
 if(rows.length!==1)throw new Error('VALIDATION_REQUIRES_PENDING_GIFT_CARD_AND_PAID_MATCHING_SERVICE: A indicação precisa estar pendente, o Gift Card disponível, e a comanda paga deve pertencer ao indicado e conter o serviço do benefício.');
 return rows[0];
}
export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const method=request.method.toUpperCase();if(!['GET','POST'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(method==='POST'&&!originOk(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const sql=neon(env.NEON_DATABASE_URL);if(!await authorized(sql,auth))return json({ok:false,error:'FORBIDDEN'},403);
  if(method==='GET')return json({ok:true,...await list(sql)});
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  if(String(body?.action||'')!=='validate')return json({ok:false,error:'UNKNOWN_ACTION'},400);
  return json({ok:true,validation:await validate(sql,auth,body)});
 }catch(error){const message=String(error?.message||error);console.error('EDDU_REFERRAL_VALIDATE_FAILED',message);return json({ok:false,error:message},409);}
}
