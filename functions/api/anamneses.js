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
 try{
  const base=authUrlForRequest(request,env);let jwks=jwksCache.get(base);if(!jwks){jwks=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));jwksCache.set(base,jwks);}
  const {payload}=await jwtVerify(token,jwks,{issuer:new URL(base).origin});
  return payload?.sub?{id:String(payload.sub),email:clean(payload.email).toLowerCase()}:null;
 }catch(error){console.warn('EDDU_ANAMNESIS_AUTH_REJECTED',String(error?.code||error?.name||'JWT_INVALID'));return null;}
}
async function authorized(sql,auth){
 const rows=await sql`SELECT id,auth_user_id,email,role,status FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email} LIMIT 2`;
 if(rows.length!==1)return false;const u=rows[0];
 return String(u.auth_user_id)===auth.id&&ADMIN_EMAILS.has(clean(u.email).toLowerCase())&&String(u.role).toLowerCase()==='admin'&&['active','ativo'].includes(String(u.status).toLowerCase());
}
function originOk(request){const origin=request.headers.get('Origin');try{return !!origin&&new URL(origin).origin===new URL(request.url).origin;}catch{return false;}}
function safeFiles(value){
 if(value==null)return [];
 if(!Array.isArray(value)||value.length>20)throw new Error('Lista de anexos inválida (máximo 20).');
 return value.map(f=>{
  const name=clean(f?.name).slice(0,180),type=clean(f?.type).slice(0,100),size=Number(f?.size||0);
  if(!name||!Number.isFinite(size)||size<0||size>25*1024*1024)throw new Error('Metadado de anexo inválido.');
  return {name,type,size,storage_status:'not_uploaded'};
 });
}
export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const method=request.method.toUpperCase();if(!['GET','POST','PATCH'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(method!=='GET'&&!originOk(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const sql=neon(env.NEON_DATABASE_URL);if(!await authorized(sql,auth))return json({ok:false,error:'FORBIDDEN'},403);
  if(method==='GET'){
   const rows=await sql`
    SELECT a.id,a.client_id,a.objective,a.analysis,a.private_formula,a.private_notes,a.files,a.created_at,a.updated_at,
      c.name AS client_name,c.email AS client_email,c.phone AS client_phone
    FROM public.anamneses a LEFT JOIN public.clients c ON c.id=a.client_id
    ORDER BY a.created_at DESC LIMIT 500
   `;
   return json({ok:true,anamneses:rows});
  }
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return json({ok:false,error:'INVALID_BODY'},400);
  const clientId=clean(body.client_id),objective=clean(body.objective).slice(0,2000),analysis=clean(body.analysis).slice(0,12000);
  const formula=clean(body.private_formula).slice(0,12000),notes=clean(body.private_notes).slice(0,12000),files=JSON.stringify(safeFiles(body.files));
  if(!UUID.test(clientId))return json({ok:false,error:'CLIENT_ID_REQUIRED'},400);
  const clients=await sql`SELECT id FROM public.clients WHERE id=${clientId} AND active=true LIMIT 1`;
  if(clients.length!==1)return json({ok:false,error:'CLIENT_NOT_FOUND_OR_INACTIVE'},404);
  if(method==='POST'){
   if(!objective&&!analysis&&!formula&&!notes) return json({ok:false,error:'ANAMNESIS_CONTENT_REQUIRED'},400);
   const rows=await sql`INSERT INTO public.anamneses(client_id,objective,analysis,private_formula,private_notes,files)
    VALUES(${clientId},NULLIF(${objective},''),NULLIF(${analysis},''),NULLIF(${formula},''),NULLIF(${notes},''),${files}::jsonb)
    RETURNING id,client_id,objective,analysis,private_formula,private_notes,files,created_at,updated_at`;
   return json({ok:true,anamnesis:rows[0]},201);
  }
  const id=clean(body.id);if(!UUID.test(id))return json({ok:false,error:'ANAMNESIS_ID_REQUIRED'},400);
  const rows=await sql`UPDATE public.anamneses SET objective=NULLIF(${objective},''),analysis=NULLIF(${analysis},''),
    private_formula=NULLIF(${formula},''),private_notes=NULLIF(${notes},''),files=${files}::jsonb,updated_at=now()
   WHERE id=${id} AND client_id=${clientId}
   RETURNING id,client_id,objective,analysis,private_formula,private_notes,files,created_at,updated_at`;
  if(rows.length!==1)return json({ok:false,error:'ANAMNESIS_NOT_FOUND'},404);
  return json({ok:true,anamnesis:rows[0]});
 }catch(error){const message=String(error?.message||error);console.error('EDDU_ANAMNESIS_API_ERROR',message);return json({ok:false,error:message},400);}
}
