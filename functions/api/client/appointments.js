import { neon } from '@neondatabase/serverless';
import { authUrlForRequest } from '../_lib/auth.js';

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DAY=/^\d{4}-\d{2}-\d{2}$/;

async function authenticate(request,env){
 const authorization=request.headers.get('Authorization')||'',cookie=request.headers.get('Cookie')||'';
 if(!authorization&&!cookie)return null;
 const headers=new Headers({Accept:'application/json'});
 if(authorization)headers.set('Authorization',authorization);
 if(cookie)headers.set('Cookie',cookie);
 try{
  const response=await fetch(authUrlForRequest(request,env)+'/get-session',{headers,signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)return null;
  const payload=await response.json();
  if(!payload?.user?.id||!payload?.session)return null;
  return {id:String(payload.user.id),email:String(payload.user.email||'').trim().toLowerCase(),emailVerified:payload.user.emailVerified===true};
 }catch(error){console.warn('EDDU_CLIENT_APPOINTMENT_AUTH_FAILED',String(error?.message||error));return null;}
}
async function clientContext(sql,user){
 const roles=await sql`SELECT id FROM public.app_users WHERE auth_user_id=${user.id} AND lower(role) IN ('client','cliente') AND lower(status) IN ('ativo','active') LIMIT 2`;
 if(roles.length!==1)return null;
 const clients=await sql`SELECT id,name,email,phone FROM public.clients WHERE user_id=${user.id} LIMIT 2`;
 return clients.length===1?clients[0]:null;
}
function validOrigin(request){
 const origin=request.headers.get('Origin');
 try{return !!origin&&new URL(origin).origin===new URL(request.url).origin;}catch{return false;}
}
export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const method=request.method.toUpperCase();
 if(!['GET','POST'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(method==='POST'&&!validOrigin(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const user=await authenticate(request,env);
 if(!user)return json({ok:false,error:'UNAUTHORIZED'},401);
 if(!user.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403);
 try{
  const sql=neon(env.NEON_DATABASE_URL),client=await clientContext(sql,user);
  if(!client)return json({ok:false,error:'CLIENT_NOT_LINKED'},403);
  if(method==='GET'){
   const services=await sql`SELECT id,name,description,price_base,price_long,duration_minutes FROM public.services WHERE active=true ORDER BY name`;
   const professionals=await sql`SELECT id,name,specialty FROM public.professionals WHERE active=true ORDER BY name`;
   const url=new URL(request.url),date=url.searchParams.get('date')||'',professionalId=url.searchParams.get('professional_id')||'';
   let busy=[];
   if(date&&professionalId){
    if(!DAY.test(date)||!UUID.test(professionalId))return json({ok:false,error:'INVALID_AVAILABILITY_QUERY'},400);
    const start=new Date(date+'T00:00:00-03:00'),end=new Date(new Date(start).getTime()+86400000);
    busy=await sql`SELECT starts_at,ends_at,status FROM public.appointments
      WHERE professional_id=${professionalId} AND starts_at<${end.toISOString()}::timestamptz AND ends_at>${start.toISOString()}::timestamptz
      AND status NOT IN ('cancelled','no_show','completed')
      UNION ALL
      SELECT starts_at,ends_at,'blocked' AS status FROM public.agenda_blocks
      WHERE professional_id=${professionalId} AND starts_at<${end.toISOString()}::timestamptz AND ends_at>${start.toISOString()}::timestamptz`;
   }
   return json({ok:true,client,services,professionals,busy});
  }
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return json({ok:false,error:'INVALID_BODY'},400);
  const professionalId=String(body.professional_id||'');
  const start=new Date(body.starts_at);
  const ids=Array.isArray(body.service_ids)?body.service_ids.map(String):[];
  const hairLength=String(body.hair_length||'').toLowerCase();
  if(!UUID.test(professionalId))return json({ok:false,error:'PROFESSIONAL_REQUIRED'},400);
  if(!ids.length||ids.length>10||new Set(ids).size!==ids.length||ids.some(id=>!UUID.test(id)))return json({ok:false,error:'SERVICES_REQUIRED'},400);
  if(!Number.isFinite(start.getTime())||start.getTime()<=Date.now()||start.getTime()>Date.now()+180*86400000)return json({ok:false,error:'INVALID_START_TIME'},400);
  const professional=await sql`SELECT id,name FROM public.professionals WHERE id=${professionalId} AND active=true LIMIT 1`;
  if(!professional.length)return json({ok:false,error:'PROFESSIONAL_NOT_AVAILABLE'},400);
  const catalog=await sql`SELECT id,name,price_base,price_long,duration_minutes FROM public.services WHERE active=true AND id=ANY(${ids}::uuid[])`;
  if(catalog.length!==ids.length)return json({ok:false,error:'SERVICE_NOT_AVAILABLE'},400);
  const selected=catalog.map(service=>{
   const duration=Number(service.duration_minutes);
   const base=Number(service.price_base);
   const long=Number(service.price_long);
   const price=hairLength==='long'&&long>0?long:base;
   if(!Number.isInteger(duration)||duration<1||!Number.isFinite(price)||price<0)throw new Error('INVALID_SERVICE_CATALOG');
   return {service_id:service.id,price,duration_minutes:duration};
  });
  const totalDuration=selected.reduce((sum,item)=>sum+item.duration_minutes,0);
  const end=new Date(start.getTime()+totalDuration*60000);
  if(totalDuration>12*60)return json({ok:false,error:'DURATION_LIMIT_EXCEEDED'},400);
  const rows=await sql`
   WITH conflicts AS (
    SELECT 1 FROM public.appointments a WHERE a.professional_id=${professionalId}
      AND a.starts_at<${end.toISOString()}::timestamptz AND a.ends_at>${start.toISOString()}::timestamptz
      AND a.status NOT IN ('cancelled','no_show','completed')
    UNION ALL
    SELECT 1 FROM public.agenda_blocks b WHERE b.professional_id=${professionalId}
      AND b.starts_at<${end.toISOString()}::timestamptz AND b.ends_at>${start.toISOString()}::timestamptz
   ), created AS (
    INSERT INTO public.appointments(client_id,professional_id,starts_at,ends_at,status,notes,created_by)
    SELECT ${client.id},${professionalId},${start.toISOString()}::timestamptz,${end.toISOString()}::timestamptz,'requested',${String(body.notes||'').slice(0,1000)||null},${user.id}
    WHERE NOT EXISTS(SELECT 1 FROM conflicts) RETURNING *
   ), links AS (
    INSERT INTO public.appointment_services(appointment_id,service_id,price,duration_minutes)
    SELECT c.id,x.service_id,x.price,x.duration_minutes FROM created c
    CROSS JOIN jsonb_to_recordset(${JSON.stringify(selected)}::jsonb) AS x(service_id uuid,price numeric,duration_minutes integer)
    RETURNING *
   )
   SELECT row_to_json(c) AS appointment,COALESCE((SELECT json_agg(l) FROM links l),'[]'::json) AS services FROM created c
  `;
  if(rows.length!==1||!rows[0].appointment)return json({ok:false,error:'TIME_CONFLICT',message:'Este horário não está mais disponível. Escolha outro horário.'},409);
  if(!Array.isArray(rows[0].services)||rows[0].services.length!==selected.length)return json({ok:false,error:'SERVICE_LINKS_FAILED'},500);
  return json({ok:true,appointment:rows[0].appointment,services:rows[0].services,professional:professional[0],client},201);
 }catch(error){
  const message=String(error?.message||error);
  console.error('EDDU_CLIENT_APPOINTMENT_ERROR',message);
  return json({ok:false,error:message==='INVALID_SERVICE_CATALOG'?'INVALID_SERVICE_CATALOG':'CLIENT_APPOINTMENT_FAILED',message},400);
 }
}
