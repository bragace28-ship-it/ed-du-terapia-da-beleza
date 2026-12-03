import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';

const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map();
function bearer(request){const match=String(request.headers.get('Authorization')||'').match(/^Bearer\\s+(.+)$/i);return match?.[1]||null;}
function jwks(base){const url=String(base||DEFAULT_AUTH_URL).replace(/\\/+$/,'');if(!jwksCache.has(url))jwksCache.set(url,createRemoteJWKSet(new URL(url+'/.well-known/jwks.json')));return {resolver:jwksCache.get(url),issuer:new URL(url).origin};}
async function authenticate(request,env){const token=bearer(request);if(!token)return null;try{const {resolver,issuer}=jwks(authUrlForRequest(request,env));const {payload}=await jwtVerify(token,resolver,{issuer});if(!payload?.sub)return null;return{id:String(payload.sub),email:String(payload.email||'').trim().toLowerCase()};}catch(e){console.warn('EDDU_AGENDA_BLOCK_AUTH_REJECTED',String(e?.code||e?.message||'JWT_INVALID'));return null;}}
async function applicationUser(sql,auth){const rows=await sql`SELECT id,auth_user_id,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email} ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;if(rows.length!==1)return null;const u=rows[0];if(!['active','ativo'].includes(String(u.status||'').toLowerCase()))return null;if(u.auth_user_id&&String(u.auth_user_id)!==auth.id)return null;if(!u.auth_user_id){const linked=await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now() WHERE id=${u.id} AND auth_user_id IS NULL RETURNING id,auth_user_id,role,permissions,status`;if(linked.length!==1)return null;return linked[0];}return u;}
function allowed(user){if(['admin','owner','super_admin','administrator'].includes(String(user.role||'').toLowerCase()))return true;const p=user.permissions;if(Array.isArray(p))return p.includes('*')||p.includes('agenda')||p.includes('agenda.create')||p.includes('agenda.update');return !!(p&&typeof p==='object'&&(p['*']===true||p.agenda===true||p['agenda.create']===true||p['agenda.update']===true));}
function uuid(value){return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value||''));}
export async function onRequest({request,env}){
 if(request.method!=='POST')return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const origin=request.headers.get('Origin');try{if(!origin||new URL(origin).origin!==new URL(request.url).origin)return json({ok:false,error:'INVALID_ORIGIN'},403);}catch{return json({ok:false,error:'INVALID_ORIGIN'},403);}
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const body=await request.json().catch(()=>({}));
  const start=new Date(body.starts_at),end=new Date(body.ends_at),professionalId=body.professional_id||null;
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return json({ok:false,error:'INVALID_PERIOD'},400);
  if(professionalId&&!uuid(professionalId))return json({ok:false,error:'INVALID_PROFESSIONAL'},400);
  const reason=String(body.reason||'Bloqueio de agenda').trim().slice(0,160)||'Bloqueio de agenda';
  const sql=neon(env.NEON_DATABASE_URL),user=await applicationUser(sql,auth);
  if(!user)return json({ok:false,error:'APPLICATION_USER_NOT_ACTIVE'},403);
  if(!allowed(user))return json({ok:false,error:'FORBIDDEN'},403);
  const rows=await sql`
   WITH global_lock AS MATERIALIZED (
    SELECT pg_advisory_xact_lock(hashtext('eddu_agenda_global'))
   ), conflicts AS MATERIALIZED (
    SELECT 1 FROM public.appointments a CROSS JOIN global_lock
    WHERE (${professionalId}::uuid IS NULL OR a.professional_id=${professionalId}::uuid OR a.professional_id IS NULL)
     AND a.starts_at<${end.toISOString()}::timestamptz AND a.ends_at>${start.toISOString()}::timestamptz
     AND a.status NOT IN ('cancelled','canceled','no_show','completed')
    UNION ALL
    SELECT 1 FROM public.agenda_blocks b CROSS JOIN global_lock
    WHERE (${professionalId}::uuid IS NULL OR b.professional_id IS NULL OR b.professional_id=${professionalId}::uuid)
     AND b.starts_at<${end.toISOString()}::timestamptz AND b.ends_at>${start.toISOString()}::timestamptz
   ), inserted AS (
    INSERT INTO public.agenda_blocks(professional_id,starts_at,ends_at,reason)
    SELECT ${professionalId}::uuid,${start.toISOString()}::timestamptz,${end.toISOString()}::timestamptz,${reason}
    FROM global_lock WHERE NOT EXISTS(SELECT 1 FROM conflicts)
    RETURNING *
   )
   SELECT row_to_json(inserted) AS block FROM inserted
  `;
  if(rows.length!==1||!rows[0].block)return json({ok:false,error:'TIME_CONFLICT',message:'Não é possível bloquear: já existe um atendimento ou outro bloqueio neste intervalo.'},409);
  return json({ok:true,block:rows[0].block},201);
 }catch(error){console.error('EDDU_AGENDA_BLOCK_CREATE_FAILED',String(error?.message||error));return json({ok:false,error:'AGENDA_BLOCK_CREATE_FAILED',message:String(error?.message||error)},400);}
}
