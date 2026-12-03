import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';

const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map();
function bearer(request){const m=String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i);return m?.[1]||null;}
function jwks(base){const url=String(base||DEFAULT_AUTH_URL).replace(/\/+$/,'');if(!jwksCache.has(url))jwksCache.set(url,createRemoteJWKSet(new URL(url+'/.well-known/jwks.json')));return {resolver:jwksCache.get(url),issuer:new URL(url).origin};}
async function authenticate(request,env){const token=bearer(request);if(!token)return null;try{const {resolver,issuer}=jwks(authUrlForRequest(request,env));const {payload}=await jwtVerify(token,resolver,{issuer});if(!payload?.sub)return null;return{id:String(payload.sub),email:String(payload.email||'').trim().toLowerCase()};}catch(e){console.warn('EDDU_APPOINTMENT_AUTH_REJECTED',String(e?.code||e?.message||'JWT_INVALID'));return null;}}
async function applicationUser(sql,auth){const rows=await sql`SELECT id,auth_user_id,name,email,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email} ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;if(rows.length!==1)return null;const u=rows[0];if(!['active','ativo'].includes(String(u.status||'').toLowerCase()))return null;if(u.auth_user_id&&String(u.auth_user_id)!==auth.id)return null;if(!u.auth_user_id){const linked=await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now() WHERE id=${u.id} AND auth_user_id IS NULL RETURNING id,auth_user_id,role,permissions,status`;if(linked.length!==1)return null;return linked[0];}return u;}
function allowed(user){if(['admin','owner','super_admin','administrator'].includes(String(user.role||'').toLowerCase()))return true;const p=user.permissions;if(Array.isArray(p))return p.includes('*')||p.includes('agenda')||p.includes('agenda.create')||p.includes('agenda.update');return !!(p&&typeof p==='object'&&(p['*']===true||p.agenda===true||p['agenda.create']===true||p['agenda.update']===true));}
const uuid=v=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v||''));
export async function onRequest({request,env}){
 if(request.method!=='POST')return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const origin=request.headers.get('Origin');try{if(!origin||new URL(origin).origin!==new URL(request.url).origin)return json({ok:false,error:'INVALID_ORIGIN'},403);}catch{return json({ok:false,error:'INVALID_ORIGIN'},403);}
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const sql=neon(env.NEON_DATABASE_URL),user=await applicationUser(sql,auth);if(!user)return json({ok:false,error:'APPLICATION_USER_NOT_ACTIVE'},403);if(!allowed(user))return json({ok:false,error:'FORBIDDEN'},403);
  const body=await request.json(),services=body.services;
  if(!uuid(body.client_id)||!uuid(body.professional_id))return json({ok:false,error:'CLIENT_AND_PROFESSIONAL_REQUIRED'},400);
  if(!Array.isArray(services)||services.length<1||services.length>30)return json({ok:false,error:'SERVICES_REQUIRED'},400);
  if(!['requested','confirmed'].includes(String(body.status||'confirmed')))return json({ok:false,error:'INVALID_STATUS'},400);
  const start=new Date(body.starts_at),end=new Date(body.ends_at);if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return json({ok:false,error:'INVALID_PERIOD'},400);
  const cleaned=services.map(s=>{if(!uuid(s.service_id)||!Number.isFinite(Number(s.price))||Number(s.price)<0||!Number.isInteger(Number(s.duration_minutes))||Number(s.duration_minutes)<1)throw new Error('INVALID_SERVICE');return {service_id:s.service_id,price:Number(s.price),duration_minutes:Number(s.duration_minutes)};});
  const rows=await sql`
   WITH conflicts AS (
     SELECT 1 FROM public.appointments a WHERE a.professional_id=${body.professional_id} AND a.starts_at < ${end.toISOString()}::timestamptz AND a.ends_at > ${start.toISOString()}::timestamptz AND a.status NOT IN ('cancelled','no_show','completed')
     UNION ALL SELECT 1 FROM public.agenda_blocks b WHERE (b.professional_id=${body.professional_id} OR b.professional_id IS NULL) AND b.starts_at < ${end.toISOString()}::timestamptz AND b.ends_at > ${start.toISOString()}::timestamptz
   ), new_appointment AS (
     INSERT INTO public.appointments(client_id,professional_id,starts_at,ends_at,status,notes,created_by)
     SELECT ${body.client_id},${body.professional_id},${start.toISOString()}::timestamptz,${end.toISOString()}::timestamptz,${body.status},${body.notes||null},${auth.id}
     WHERE NOT EXISTS(SELECT 1 FROM conflicts) RETURNING *
   ), new_services AS (
     INSERT INTO public.appointment_services(appointment_id,service_id,price,duration_minutes)
     SELECT a.id,x.service_id,x.price,x.duration_minutes FROM new_appointment a
     CROSS JOIN jsonb_to_recordset(${JSON.stringify(cleaned)}::jsonb) AS x(service_id uuid,price numeric,duration_minutes integer)
     RETURNING *
   )
   SELECT row_to_json(a) AS appointment,COALESCE((SELECT json_agg(s) FROM new_services s),'[]'::json) AS services FROM new_appointment a
  `;
  if(rows.length!==1||!rows[0].appointment)return json({ok:false,error:'TIME_CONFLICT',message:'Esse horário está bloqueado ou já existe atendimento para esse profissional.'},409);
  if(!Array.isArray(rows[0].services)||rows[0].services.length!==cleaned.length)return json({ok:false,error:'SERVICE_LINKS_FAILED'},500);
  return json({ok:true,appointment:rows[0].appointment,services:rows[0].services},201);
 }catch(error){console.error('EDDU_APPOINTMENT_TRANSACTION_FAILED',String(error?.message||error));return json({ok:false,error:String(error?.message||error)},400);}
}
