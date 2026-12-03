import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from '../_lib/auth.js';

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map(),clean=v=>String(v??'').trim(),digits=v=>clean(v).replace(/\D/g,'');
async function authenticate(request,env){
 const token=String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return null;
 try{const base=authUrlForRequest(request,env);let jwks=jwksCache.get(base);if(!jwks){jwks=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));jwksCache.set(base,jwks);}
  const {payload}=await jwtVerify(token,jwks,{issuer:new URL(base).origin});
  if(!payload?.sub)return null;return {id:String(payload.sub),email:clean(payload.email).toLowerCase(),emailVerified:payload.emailVerified===true||payload.email_verified===true};
 }catch(e){console.warn('EDDU_CLIENT_REFERRAL_AUTH_REJECTED',String(e?.code||e?.name||'JWT_INVALID'));return null;}
}
async function linkedClient(sql,auth){
 const users=await sql`SELECT role,status FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email} LIMIT 2`;
 if(users.length!==1||!['client','cliente'].includes(String(users[0].role||'').toLowerCase())||!['active','ativo'].includes(String(users[0].status||'').toLowerCase()))return null;
 const clients=await sql`SELECT id,name,email,phone FROM public.clients WHERE user_id=${auth.id} AND active=true LIMIT 2`;
 return clients.length===1?clients[0]:null;
}
function originOk(request){try{return !!request.headers.get('Origin')&&new URL(request.headers.get('Origin')).origin===new URL(request.url).origin;}catch{return false;}}
async function makeCode(){return 'EDDU-GC-'+crypto.randomUUID().replace(/-/g,'').slice(0,10).toUpperCase();}
export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const method=request.method.toUpperCase();if(!['GET','POST'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(method==='POST'&&!originOk(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 if(!auth.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403);
 try{
  const sql=neon(env.NEON_DATABASE_URL),client=await linkedClient(sql,auth);
  if(!client)return json({ok:false,error:'CLIENT_ROLE_REQUIRED_OR_NOT_LINKED'},403);
  if(method==='GET'){
   const referrals=await sql`
    SELECT r.id,r.referred_name,r.referred_phone,r.status,r.points_awarded,r.created_at,r.updated_at,
      g.code AS gift_code,g.title AS gift_title,g.status AS gift_status,g.metadata AS gift_metadata,
      g.metadata->>'service_name' AS service_name
    FROM public.referrals r LEFT JOIN public.gift_cards g ON g.id=r.gift_card_id
    WHERE r.referrer_client_id=${client.id}
    ORDER BY r.created_at DESC LIMIT 100
   `;
   return json({ok:true,client,referrals});
  }
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  const name=clean(body?.referred_name).slice(0,160),phone=clean(body?.referred_phone).slice(0,40),benefit=clean(body?.benefit).toLowerCase();
  if(name.length<2||digits(phone).length<10||!['corte','bio'].includes(benefit))return json({ok:false,error:'REFERRAL_FIELDS_REQUIRED',message:'Informe nome, WhatsApp e escolha um Gift Card válido.'},400);
  if(digits(phone)===digits(client.phone))return json({ok:false,error:'CANNOT_REFER_SELF'},400);
  const serviceRows=benefit==='corte'
   ? await sql`SELECT id,name FROM public.services WHERE active=true AND name ILIKE '%corte%' ORDER BY CASE WHEN name ILIKE '%corte fem%' THEN 0 ELSE 1 END,name LIMIT 1`
   : await sql`SELECT id,name FROM public.services WHERE active=true AND name ILIKE '%bio%' ORDER BY CASE WHEN name ILIKE '%bio recon%' THEN 0 ELSE 1 END,name LIMIT 1`;
  if(!serviceRows.length)return json({ok:false,error:'GIFT_SERVICE_NOT_AVAILABLE',message:'O serviço deste Gift Card não está ativo no catálogo do salão.'},409);
  const service=serviceRows[0],title=benefit==='corte'?'Gift Card Corte de Cabelo':'Gift Card Bio Nutrição';
  const duplicate=await sql`SELECT id FROM public.referrals WHERE referrer_client_id=${client.id} AND regexp_replace(COALESCE(referred_phone,''),'\\D','','g')=${digits(phone)} AND status='Pendente' LIMIT 1`;
  if(duplicate.length)return json({ok:false,error:'REFERRAL_ALREADY_PENDING',message:'Já existe uma indicação pendente para esse WhatsApp.'},409);
  let lastError=null;
  for(let attempt=0;attempt<5;attempt++){
   const code=await makeCode();
   try{
    const rows=await sql`
     WITH gift AS (
      INSERT INTO public.gift_cards(code,title,value,status,metadata)
      VALUES(${code},${title},NULL,'Disponível',
       jsonb_build_object('source','referral','benefit',${benefit},
        'referrer_client_id',${client.id}::text,'referrer_name',${client.name},
        'referred_name',${name},'referred_phone',${phone},
        'service_id',${service.id}::text,'service_name',${service.name}))
      RETURNING *
     ), referral AS (
      INSERT INTO public.referrals(referrer_client_id,referred_name,referred_phone,gift_card_id,status,points_awarded)
      SELECT ${client.id},${name},${phone},g.id,'Pendente',0 FROM gift g
      RETURNING *
     )
     SELECT r.*,g.code AS gift_code,g.title AS gift_title,g.status AS gift_status,
       ${service.name}::text AS service_name FROM referral r JOIN gift g ON g.id=r.gift_card_id
    `;
    return json({ok:true,referral:rows[0]},201);
   }catch(error){
    lastError=error;if(/duplicate key|unique constraint|gift_cards_code_key/i.test(String(error?.message||error)))continue;throw error;
   }
  }
  throw lastError||new Error('Não foi possível gerar um código único.');
 }catch(error){const message=String(error?.message||error);console.error('EDDU_CLIENT_REFERRAL_CREATE_FAILED',message);return json({ok:false,error:message},400);}
}
