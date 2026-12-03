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
 if(!['POST','PATCH'].includes(request.method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const origin=request.headers.get('Origin');try{if(!origin||new URL(origin).origin!==new URL(request.url).origin)return json({ok:false,error:'INVALID_ORIGIN'},403);}catch{return json({ok:false,error:'INVALID_ORIGIN'},403);}
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const sql=neon(env.NEON_DATABASE_URL),user=await applicationUser(sql,auth);if(!user)return json({ok:false,error:'APPLICATION_USER_NOT_ACTIVE'},403);if(!allowed(user))return json({ok:false,error:'FORBIDDEN'},403);
  if(request.method==='PATCH'){
   const body=await request.json().catch(()=>({}));
   if(!uuid(body.id))return json({ok:false,error:'ID_REQUIRED'},400);
   const fullEdit=['client_id','professional_id','services'].some(key=>Object.prototype.hasOwnProperty.call(body,key));
   if(fullEdit){
    if(!uuid(body.client_id)||!uuid(body.professional_id))return json({ok:false,error:'CLIENT_AND_PROFESSIONAL_REQUIRED'},400);
    if(!Array.isArray(body.services)||body.services.length<1||body.services.length>30)return json({ok:false,error:'SERVICES_REQUIRED'},400);
    const start=new Date(body.starts_at),end=new Date(body.ends_at);
    if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return json({ok:false,error:'INVALID_PERIOD'},400);
    const status=String(body.status||'confirmed');
    if(!['requested','confirmed','rescheduled'].includes(status))return json({ok:false,error:'INVALID_STATUS'},400);
    const seen=new Set();
    const cleaned=body.services.map(item=>{
     if(!uuid(item.service_id)||!Number.isFinite(Number(item.price))||Number(item.price)<0||!Number.isInteger(Number(item.duration_minutes))||Number(item.duration_minutes)<1)throw new Error('INVALID_SERVICE');
     if(seen.has(item.service_id))throw new Error('DUPLICATE_SERVICE');seen.add(item.service_id);
     return {service_id:item.service_id,price:Number(item.price),duration_minutes:Number(item.duration_minutes)};
    });
    const current=await sql`SELECT id,professional_id,status FROM public.appointments WHERE id=${body.id} LIMIT 1`;
    if(!current.length)return json({ok:false,error:'APPOINTMENT_NOT_FOUND'},404);
    if(['in_progress','completed','cancelled','no_show'].includes(String(current[0].status||'').toLowerCase()))return json({ok:false,error:'APPOINTMENT_LOCKED',message:'Este atendimento já foi iniciado ou encerrado e não pode ter cliente, profissional ou serviços alterados.'},409);
    const updated=await sql`
     WITH global_lock AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtext('eddu_agenda_global'))
     ), target AS MATERIALIZED (
      SELECT a.id,a.professional_id FROM public.appointments a CROSS JOIN global_lock WHERE a.id=${body.id} FOR UPDATE
     ), lock_professionals AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtextextended(p.professional_id::text,0))
      FROM (
       SELECT t.professional_id FROM target t WHERE t.professional_id IS NOT NULL
       UNION SELECT ${body.professional_id}::uuid
      ) p ORDER BY p.professional_id::text
     ), conflicts AS MATERIALIZED (
      SELECT 1 FROM public.appointments other CROSS JOIN lock_professionals
      WHERE other.professional_id=${body.professional_id} AND other.id<>${body.id}
       AND other.starts_at<${end.toISOString()}::timestamptz AND other.ends_at>${start.toISOString()}::timestamptz
       AND other.status NOT IN ('cancelled','canceled','no_show','completed')
      UNION ALL
      SELECT 1 FROM public.agenda_blocks b CROSS JOIN lock_professionals
      WHERE (b.professional_id=${body.professional_id} OR b.professional_id IS NULL)
       AND b.starts_at<${end.toISOString()}::timestamptz AND b.ends_at>${start.toISOString()}::timestamptz
     ), changed AS (
      UPDATE public.appointments a
      SET client_id=${body.client_id},professional_id=${body.professional_id},
       starts_at=${start.toISOString()}::timestamptz,ends_at=${end.toISOString()}::timestamptz,
       status=${status},notes=${body.notes||null},updated_at=now()
      WHERE a.id=${body.id} AND a.status NOT IN ('in_progress','completed','cancelled','canceled','no_show') AND NOT EXISTS(SELECT 1 FROM conflicts)
      RETURNING a.*
     ), removed_services AS (
      DELETE FROM public.appointment_services s USING changed c WHERE s.appointment_id=c.id RETURNING s.id
     ), new_services AS (
      INSERT INTO public.appointment_services(appointment_id,service_id,price,duration_minutes)
      SELECT c.id,x.service_id,x.price,x.duration_minutes FROM changed c
      CROSS JOIN (SELECT count(*) FROM removed_services) removed
      CROSS JOIN jsonb_to_recordset(${JSON.stringify(cleaned)}::jsonb) AS x(service_id uuid,price numeric,duration_minutes integer)
      RETURNING *
     )
     SELECT row_to_json(c) AS appointment,COALESCE((SELECT json_agg(s) FROM new_services s),'[]'::json) AS services FROM changed c
    `;
    if(updated.length!==1||!updated[0].appointment){
     const state=await sql`SELECT id,professional_id FROM public.appointments WHERE id=${body.id} LIMIT 1`;
     return state.length?json({ok:false,error:'TIME_CONFLICT',message:'O horário escolhido está ocupado ou bloqueado para este profissional.'},409):json({ok:false,error:'APPOINTMENT_NOT_FOUND'},404);
    }
    if(!Array.isArray(updated[0].services)||updated[0].services.length!==cleaned.length)return json({ok:false,error:'SERVICE_LINKS_FAILED'},500);
    return json({ok:true,appointment:updated[0].appointment,services:updated[0].services});
   }
   const hasStart=Object.prototype.hasOwnProperty.call(body,'starts_at');
   const hasEnd=Object.prototype.hasOwnProperty.call(body,'ends_at');
   const hasStatus=Object.prototype.hasOwnProperty.call(body,'status');
   if(!hasStart&&!hasEnd&&!hasStatus)return json({ok:false,error:'EMPTY_PATCH'},400);
   if(hasStatus&&!['requested','confirmed','rescheduled','in_progress','completed','cancelled','no_show'].includes(String(body.status)))return json({ok:false,error:'INVALID_STATUS'},400);
   if(hasStart||hasEnd){
    if(!hasStart||!hasEnd)return json({ok:false,error:'INVALID_PERIOD'},400);
    if(hasStatus&&String(body.status)!=='rescheduled')return json({ok:false,error:'INVALID_RESCHEDULE_STATUS'},400);
    const start=new Date(body.starts_at),end=new Date(body.ends_at);
    if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return json({ok:false,error:'INVALID_PERIOD'},400);
    const status=hasStatus?String(body.status):null;
    const changed=await sql`
     WITH global_lock AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtext('eddu_agenda_global'))
     ), lock_professional AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtextextended(a.professional_id::text,0))
      FROM public.appointments a CROSS JOIN global_lock WHERE a.id=${body.id}
     ), conflicts AS (
      SELECT 1 FROM public.appointments current
      JOIN public.appointments other ON other.professional_id=current.professional_id
      CROSS JOIN lock_professional
      WHERE current.id=${body.id} AND other.id<>current.id
        AND other.starts_at<${end.toISOString()}::timestamptz
        AND other.ends_at>${start.toISOString()}::timestamptz
        AND other.status NOT IN ('cancelled','canceled','no_show','completed')
      UNION ALL
      SELECT 1 FROM public.agenda_blocks b
      CROSS JOIN lock_professional
      WHERE (b.professional_id=(SELECT a.professional_id FROM public.appointments a WHERE a.id=${body.id}) OR b.professional_id IS NULL)
        AND b.starts_at<${end.toISOString()}::timestamptz
        AND b.ends_at>${start.toISOString()}::timestamptz
     ), updated AS (
      UPDATE public.appointments a
      SET starts_at=${start.toISOString()}::timestamptz,
          ends_at=${end.toISOString()}::timestamptz,
          status=COALESCE(${status},a.status),
          updated_at=now()
      WHERE a.id=${body.id} AND a.status NOT IN ('in_progress','completed','cancelled','canceled','no_show') AND NOT EXISTS(SELECT 1 FROM conflicts)
      RETURNING a.*
     )
     SELECT row_to_json(updated) AS appointment FROM updated
    `;
    if(changed.length!==1){
     const exists=await sql`SELECT id,status FROM public.appointments WHERE id=${body.id} LIMIT 1`;
     if(!exists.length)return json({ok:false,error:'APPOINTMENT_NOT_FOUND'},404);
     if(['in_progress','completed','cancelled','canceled','no_show'].includes(String(exists[0].status||'').toLowerCase()))return json({ok:false,error:'APPOINTMENT_LOCKED',message:'Atendimentos iniciados ou encerrados não podem ser reagendados.'},409);
     return json({ok:false,error:'TIME_CONFLICT',message:'O horário escolhido está ocupado ou bloqueado para este profissional.'},409);
    }
    return json({ok:true,appointment:changed[0].appointment});
   }
   const nextStatus=String(body.status);
   const allowRollback=body.rollback===true&&['requested','confirmed','rescheduled'].includes(nextStatus);
   const updated=await sql`
    UPDATE public.appointments SET status=${nextStatus},updated_at=now()
    WHERE id=${body.id} AND (
     status=${nextStatus}
     OR (${nextStatus}='in_progress' AND status IN ('requested','confirmed','rescheduled'))
     OR (${nextStatus}='cancelled' AND status IN ('requested','confirmed','rescheduled'))
     OR (${nextStatus}='completed' AND status='in_progress')
     OR (${allowRollback} AND status='in_progress')
    ) RETURNING *
   `;
   if(updated.length!==1){
    const exists=await sql`SELECT id,status FROM public.appointments WHERE id=${body.id} LIMIT 1`;
    return exists.length?json({ok:false,error:'INVALID_STATUS_TRANSITION',message:'Não é permitido reabrir ou alterar o estado deste atendimento.'},409):json({ok:false,error:'APPOINTMENT_NOT_FOUND'},404);
   }
   return json({ok:true,appointment:updated[0]});
  }
  const body=await request.json(),services=body.services;
  if(!uuid(body.client_id)||!uuid(body.professional_id))return json({ok:false,error:'CLIENT_AND_PROFESSIONAL_REQUIRED'},400);
  if(!Array.isArray(services)||services.length<1||services.length>30)return json({ok:false,error:'SERVICES_REQUIRED'},400);
  if(!['requested','confirmed'].includes(String(body.status||'confirmed')))return json({ok:false,error:'INVALID_STATUS'},400);
  const start=new Date(body.starts_at),end=new Date(body.ends_at);if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return json({ok:false,error:'INVALID_PERIOD'},400);
  const cleaned=services.map(s=>{if(!uuid(s.service_id)||!Number.isFinite(Number(s.price))||Number(s.price)<0||!Number.isInteger(Number(s.duration_minutes))||Number(s.duration_minutes)<1)throw new Error('INVALID_SERVICE');return {service_id:s.service_id,price:Number(s.price),duration_minutes:Number(s.duration_minutes)};});
  const rows=await sql`
   WITH global_lock AS MATERIALIZED (
     SELECT pg_advisory_xact_lock(hashtext('eddu_agenda_global'))
   ), lock_professional AS MATERIALIZED (
     SELECT pg_advisory_xact_lock(hashtextextended(${body.professional_id}::text,0)) FROM global_lock
   ), conflicts AS (
     SELECT 1 FROM public.appointments a CROSS JOIN lock_professional WHERE a.professional_id=${body.professional_id} AND a.starts_at < ${end.toISOString()}::timestamptz AND a.ends_at > ${start.toISOString()}::timestamptz AND a.status NOT IN ('cancelled','canceled','no_show','completed')
     UNION ALL SELECT 1 FROM public.agenda_blocks b CROSS JOIN lock_professional WHERE (b.professional_id=${body.professional_id} OR b.professional_id IS NULL) AND b.starts_at < ${end.toISOString()}::timestamptz AND b.ends_at > ${start.toISOString()}::timestamptz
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
