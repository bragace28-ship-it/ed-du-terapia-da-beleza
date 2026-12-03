import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';

const ADMIN_EMAILS=new Set(['bragace28@gmail.com','fedgard67@gmail.com']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES=new Set(['professional','manager','receptionist','finance','client']);
const STATUSES=new Set(['Ativo','Inativo','Bloqueado']);
const PERMISSIONS=new Set(['agenda','clients','commands','professionals','products','services','finance','finance.read','finance.create','finance.update','marketing','loyalty','quotes','clinical','notifications','admin']);
const clean=v=>String(v??'').trim();
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const cache=new Map();
async function authenticate(request,env){
 const token=String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return null;
 try{const base=authUrlForRequest(request,env);let jwks=cache.get(base);if(!jwks){jwks=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));cache.set(base,jwks);}
  const {payload}=await jwtVerify(token,jwks,{issuer:new URL(base).origin});return payload?.sub?{id:String(payload.sub),email:clean(payload.email).toLowerCase()}:null;
 }catch(e){console.warn('EDDU_USERS_AUTH_REJECTED',String(e?.code||e?.name||'JWT_INVALID'));return null;}
}
async function authorized(sql,auth){
 const rows=await sql`SELECT auth_user_id,email,role,status FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email} LIMIT 2`;
 if(rows.length!==1)return false;const u=rows[0];
 return String(u.auth_user_id)===auth.id&&ADMIN_EMAILS.has(clean(u.email).toLowerCase())&&String(u.role).toLowerCase()==='admin'&&['active','ativo'].includes(String(u.status).toLowerCase());
}
function originOk(request){try{return !!request.headers.get('Origin')&&new URL(request.headers.get('Origin')).origin===new URL(request.url).origin;}catch{return false;}}
function cleanPermissions(value){
 if(!Array.isArray(value)||value.length>40)throw new Error('Lista de permissões inválida.');
 const list=[...new Set(value.map(x=>clean(x)))];
 if(list.some(x=>!PERMISSIONS.has(x)))throw new Error('A lista contém uma permissão não reconhecida.');
 return list;
}
export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const method=request.method.toUpperCase();if(!['GET','POST','PATCH'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(method!=='GET'&&!originOk(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const sql=neon(env.NEON_DATABASE_URL);if(!await authorized(sql,auth))return json({ok:false,error:'FORBIDDEN'},403);
  if(method==='GET'){
   const users=await sql`SELECT id,name,email,role,status,permissions,auth_user_id IS NOT NULL AS linked,created_at,updated_at
    FROM public.app_users ORDER BY CASE WHEN role='admin' THEN 0 ELSE 1 END,name LIMIT 500`;
   return json({ok:true,users});
  }
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  if(method==='POST'){
   const name=clean(body?.name).slice(0,160),email=clean(body?.email).toLowerCase(),role=clean(body?.role).toLowerCase(),permissions=cleanPermissions(body?.permissions||[]);
   if(name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!ROLES.has(role)||role==='client')return json({ok:false,error:'INVALID_STAFF_ACCOUNT',message:'Informe nome, e-mail válido e função de colaborador.'},400);
   const rows=await sql`INSERT INTO public.app_users(name,email,role,status,permissions)
     VALUES(${name},${email},${role},'Ativo',${JSON.stringify(permissions)}::jsonb)
     ON CONFLICT(email) DO NOTHING
     RETURNING id,name,email,role,status,permissions,auth_user_id IS NOT NULL AS linked,created_at`;
   if(rows.length!==1)return json({ok:false,error:'EMAIL_ALREADY_REGISTERED',message:'Já existe um usuário cadastrado com este e-mail.'},409);
   return json({ok:true,user:rows[0],authRequired:true},201);
  }
  const id=clean(body?.id),role=clean(body?.role).toLowerCase(),status=clean(body?.status),permissions=cleanPermissions(body?.permissions||[]);
  if(!UUID.test(id)||!ROLES.has(role)||role==='client'||!STATUSES.has(status))return json({ok:false,error:'INVALID_USER_UPDATE'},400);
  const rows=await sql`UPDATE public.app_users SET role=${role},status=${status},permissions=${JSON.stringify(permissions)}::jsonb,updated_at=now()
    WHERE id=${id} AND role<>'admin'
    RETURNING id,name,email,role,status,permissions,auth_user_id IS NOT NULL AS linked,updated_at`;
  if(rows.length!==1)return json({ok:false,error:'USER_NOT_FOUND_OR_ADMIN_PROTECTED'},409);
  return json({ok:true,user:rows[0]});
 }catch(error){const message=String(error?.message||error);console.error('EDDU_USERS_API_ERROR',message);return json({ok:false,error:message},400);}
}
