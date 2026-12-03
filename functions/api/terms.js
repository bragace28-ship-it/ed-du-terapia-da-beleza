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
 }catch(e){console.warn('EDDU_TERMS_AUTH_REJECTED',String(e?.code||e?.name||'JWT_INVALID'));return null;}
}
async function authorized(sql,auth){
 const rows=await sql`SELECT auth_user_id,email,role,status FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email} LIMIT 2`;
 if(rows.length!==1)return false;const u=rows[0];
 return String(u.auth_user_id)===auth.id&&ADMIN_EMAILS.has(clean(u.email).toLowerCase())&&String(u.role).toLowerCase()==='admin'&&['active','ativo'].includes(String(u.status).toLowerCase());
}
const originOk=request=>{try{return !!request.headers.get('Origin')&&new URL(request.headers.get('Origin')).origin===new URL(request.url).origin;}catch{return false;}};
export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const method=request.method.toUpperCase();if(!['GET','POST'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(method==='POST'&&!originOk(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const sql=neon(env.NEON_DATABASE_URL);if(!await authorized(sql,auth))return json({ok:false,error:'FORBIDDEN'},403);
  if(method==='GET'){
   const terms=await sql`SELECT t.id,t.client_id,t.status,t.sent_at,t.signed_at,t.payload,t.created_at,
      c.name AS client_name,c.email AS client_email,c.phone AS client_phone
     FROM public.terms t LEFT JOIN public.clients c ON c.id=t.client_id
     ORDER BY t.created_at DESC LIMIT 500`;
   return json({ok:true,terms});
  }
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  const clientId=clean(body?.client_id),title=clean(body?.title).slice(0,180),content=clean(body?.content).slice(0,16000),version=clean(body?.version||'1').slice(0,30);
  if(!UUID.test(clientId)||!title||content.length<80)return json({ok:false,error:'CLIENT_TITLE_AND_CONTENT_REQUIRED',message:'Selecione o cliente e informe título e conteúdo do termo (mínimo de 80 caracteres).'},400);
  const clients=await sql`SELECT id,user_id,name,email FROM public.clients WHERE id=${clientId} AND active=true LIMIT 1`;
  if(clients.length!==1)return json({ok:false,error:'CLIENT_NOT_FOUND_OR_INACTIVE'},404);
  const c=clients[0];
  const rows=await sql`
   WITH created AS (
    INSERT INTO public.terms(client_id,status,sent_at,payload)
    VALUES(${clientId},'Pendente de assinatura',now(),jsonb_build_object(
      'title',${title},'content',${content},'version',${version},
      'created_by',${auth.id},'sent_to',${c.email},'acceptance_type','in_app_verified_account'
    )) RETURNING *
   ), notice AS (
    INSERT INTO public.notifications(user_id,type,title,message,metadata)
    SELECT ${c.user_id},'term','Termo disponível',${'A ED & DU disponibilizou um termo para sua revisão e aceite na Área do Cliente.'},
      jsonb_build_object('term_id',created.id::text)
    FROM created WHERE ${c.user_id}::uuid IS NOT NULL
    RETURNING id
   )
   SELECT created.*,(SELECT count(*)::int FROM notice) AS notification_created FROM created
  `;
  if(rows.length!==1)return json({ok:false,error:'TERM_CREATE_FAILED'},500);
  return json({ok:true,term:rows[0],notificationCreated:Number(rows[0].notification_created||0)>0},201);
 }catch(error){const message=String(error?.message||error);console.error('EDDU_TERMS_API_ERROR',message);return json({ok:false,error:message},400);}
}
