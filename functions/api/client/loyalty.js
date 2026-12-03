import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from '../_lib/auth.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map();
function bearer(request){return String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1]||null;}
async function authenticate(request,env){
 const token=bearer(request);if(!token)return null;
 try{
  const base=authUrlForRequest(request,env);
  let resolver=jwksCache.get(base);if(!resolver){resolver=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));jwksCache.set(base,resolver);}
  const {payload}=await jwtVerify(token,resolver,{issuer:new URL(base).origin});
  if(!payload?.sub)return null;
  return {id:String(payload.sub),email:String(payload.email||'').trim().toLowerCase(),emailVerified:payload.emailVerified===true||payload.email_verified===true};
 }catch(error){console.warn('EDDU_CLIENT_LOYALTY_AUTH_REJECTED',String(error?.code||error?.name||'JWT_INVALID'));return null;}
}
function validOrigin(request){const origin=request.headers.get('Origin');try{return !!origin&&new URL(origin).origin===new URL(request.url).origin;}catch{return false;}}
async function linkedClient(sql,auth){
 const staff=await sql`SELECT id,role,status FROM public.app_users WHERE auth_user_id=${auth.id} LIMIT 2`;
 if(staff.length!==1||!['client','cliente'].includes(String(staff[0].role||'').toLowerCase())||!['ativo','active'].includes(String(staff[0].status||'').toLowerCase()))return null;
 const clients=await sql`SELECT id,name,email,loyalty_points FROM public.clients WHERE user_id=${auth.id} AND active=true LIMIT 2`;
 if(clients.length!==1)return null;
 const client=clients[0];
 await sql`INSERT INTO public.loyalty_accounts(client_id,points_balance)
   VALUES(${client.id},GREATEST(COALESCE(${client.loyalty_points},0),0))
   ON CONFLICT(client_id) DO NOTHING`;
 const accounts=await sql`SELECT id,client_id,points_balance,created_at,updated_at FROM public.loyalty_accounts WHERE client_id=${client.id} LIMIT 2`;
 if(accounts.length!==1)return null;
 return {client,account:accounts[0]};
}
async function getLoyalty(sql,client,account){
 const [transactions,coupons]=await Promise.all([
  sql`SELECT id,points,reason,referral_id,created_at FROM public.loyalty_transactions
    WHERE loyalty_account_id=${account.id} ORDER BY created_at DESC LIMIT 50`,
  sql`SELECT id,code,type,value,active,starts_at,expires_at,usage_limit,usage_count,created_at
    FROM public.coupons WHERE metadata->>'client_id'=${client.id} AND metadata->>'source'='loyalty_redemption'
    ORDER BY created_at DESC LIMIT 20`
 ]);
 return {client:{id:client.id,name:client.name},account,transactions,coupons};
}
export async function onRequestGet({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 if(!auth.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403);
 try{
  const sql=neon(env.NEON_DATABASE_URL),linked=await linkedClient(sql,auth);
  if(!linked)return json({ok:false,error:'CLIENT_ROLE_REQUIRED_OR_NOT_LINKED'},403);
  return json({ok:true,...await getLoyalty(sql,linked.client,linked.account)});
 }catch(error){console.error('EDDU_CLIENT_LOYALTY_READ_FAILED',String(error?.message||error));return json({ok:false,error:'LOYALTY_READ_FAILED'},503);}
}
export async function onRequestPost({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 if(!validOrigin(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 if(!auth.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403);
 let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
 if(String(body?.action||'')!=='redeem')return json({ok:false,error:'UNKNOWN_ACTION'},400);
 const code=String(body.code||'').trim().toUpperCase();
 if(!/^[A-Z0-9-]{6,100}$/.test(code))return json({ok:false,error:'INVALID_COUPON_CODE'},400);
 try{
  const sql=neon(env.NEON_DATABASE_URL),linked=await linkedClient(sql,auth);
  if(!linked)return json({ok:false,error:'CLIENT_ROLE_REQUIRED_OR_NOT_LINKED'},403);
  const c=linked.client;
  const rows=await sql`
   WITH target AS MATERIALIZED (
    SELECT la.id,la.client_id,la.points_balance,cl.name
    FROM public.loyalty_accounts la
    JOIN public.clients cl ON cl.id=la.client_id
    WHERE la.client_id=${c.id}
    FOR UPDATE OF la
   ), coupon AS (
    INSERT INTO public.coupons(code,type,value,service_id,active,starts_at,expires_at,usage_limit,usage_count,metadata)
    SELECT ${code},'fixed',round(t.points_balance::numeric/10,2),NULL,true,now(),now()+interval '60 days',1,0,
      jsonb_build_object('source','loyalty_redemption','client_id',t.client_id::text,'client_name',t.name,'points_redeemed',t.points_balance)
    FROM target t
    WHERE t.points_balance>=1000
    RETURNING id,code,type,value,expires_at,metadata
   ), debited AS (
    UPDATE public.loyalty_accounts la
    SET points_balance=0,updated_at=now()
    FROM target t,coupon cu
    WHERE la.id=t.id
    RETURNING la.id,la.client_id,t.points_balance AS points_redeemed
   ), client_balance AS (
    UPDATE public.clients cl
    SET loyalty_points=0,updated_at=now()
    FROM debited d WHERE cl.id=d.client_id
    RETURNING cl.id
   ), ledger AS (
    INSERT INTO public.loyalty_transactions(loyalty_account_id,points,reason,referral_id)
    SELECT d.id,-d.points_redeemed,'Resgate de pontos por cupom '||cu.code,NULL
    FROM debited d CROSS JOIN coupon cu
    RETURNING id
   )
   SELECT cu.*,
     d.points_redeemed,
     (SELECT points_balance FROM public.loyalty_accounts WHERE client_id=${c.id}) AS points_balance,
     (SELECT count(*)::int FROM ledger) AS ledger_rows
   FROM coupon cu CROSS JOIN debited d
  `;
  if(rows.length!==1)return json({ok:false,error:'INSUFFICIENT_POINTS',message:'É necessário ter pelo menos 1.000 pontos para fazer o resgate.'},409);
  return json({ok:true,coupon:rows[0],discount:Number(rows[0].value||0),pointsRedeemed:Number(rows[0].points_redeemed||0),pointsBalance:Number(rows[0].points_balance||0)});
 }catch(error){
  const message=String(error?.message||error);
  const conflict=/duplicate key|unique constraint|coupons_code_key/i.test(message);
  console.error('EDDU_CLIENT_LOYALTY_REDEEM_FAILED',message);
  return json({ok:false,error:conflict?'COUPON_CODE_ALREADY_EXISTS':'LOYALTY_REDEEM_FAILED',message:conflict?'O código selecionado já foi utilizado. Gere outro código e tente novamente.':'Não foi possível concluir o resgate.'},conflict?409:400);
 }
}
