import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from '../_lib/auth.js';

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map();
async function authenticate(request,env){
 const token=String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return null;
 try{const base=authUrlForRequest(request,env);let jwks=jwksCache.get(base);if(!jwks){jwks=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));jwksCache.set(base,jwks);}
  const {payload}=await jwtVerify(token,jwks,{issuer:new URL(base).origin});
  if(!payload?.sub)return null;
  return {id:String(payload.sub),email:String(payload.email||'').trim().toLowerCase(),emailVerified:payload.emailVerified===true||payload.email_verified===true};
 }catch(e){console.warn('EDDU_CLIENT_TERMS_AUTH_REJECTED',String(e?.code||e?.name||'JWT_INVALID'));return null;}
}
async function linkedClient(sql,auth){
 const users=await sql`SELECT id,role,status FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email} LIMIT 2`;
 if(users.length!==1||!['client','cliente'].includes(String(users[0].role||'').toLowerCase())||!['active','ativo'].includes(String(users[0].status||'').toLowerCase()))return null;
 const clients=await sql`SELECT id,name FROM public.clients WHERE user_id=${auth.id} AND active=true LIMIT 2`;
 return clients.length===1?clients[0]:null;
}
function originOk(request){try{return !!request.headers.get('Origin')&&new URL(request.headers.get('Origin')).origin===new URL(request.url).origin;}catch{return false;}}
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
   const terms=await sql`SELECT id,status,sent_at,signed_at,payload,created_at
    FROM public.terms WHERE client_id=${client.id}
    ORDER BY created_at DESC LIMIT 100`;
   return json({ok:true,client,terms});
  }
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  const id=String(body?.id||'');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return json({ok:false,error:'TERM_ID_REQUIRED'},400);
  const rows=await sql`
   UPDATE public.terms SET status='Assinado',signed_at=now(),
    payload=COALESCE(payload,'{}'::jsonb)||jsonb_build_object(
      'acceptance_type','in_app_verified_account','accepted_by',${auth.id},
      'accepted_email',${auth.email},'accepted_name',${client.name},'accepted_at',now()
    )
   WHERE id=${id} AND client_id=${client.id} AND status='Pendente de assinatura'
   RETURNING id,status,sent_at,signed_at,payload
  `;
  if(rows.length!==1)return json({ok:false,error:'TERM_NOT_FOUND_OR_ALREADY_SIGNED'},409);
  return json({ok:true,term:rows[0]});
 }catch(error){const message=String(error?.message||error);console.error('EDDU_CLIENT_TERMS_API_ERROR',message);return json({ok:false,error:message},400);}
}
