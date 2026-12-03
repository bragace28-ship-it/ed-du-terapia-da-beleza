import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';

const ADMIN_EMAILS=new Set(['bragace28@gmail.com','fedgard67@gmail.com']);
const DAYS=['mon','tue','wed','thu','fri','sat','sun'];
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const clean=v=>String(v??'').trim(),cache=new Map();
async function authenticate(request,env){
 const token=String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return null;
 try{const base=authUrlForRequest(request,env);let jwks=cache.get(base);if(!jwks){jwks=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));cache.set(base,jwks);}
  const {payload}=await jwtVerify(token,jwks,{issuer:new URL(base).origin});return payload?.sub?{id:String(payload.sub),email:clean(payload.email).toLowerCase()}:null;
 }catch(e){console.warn('EDDU_SETTINGS_AUTH_REJECTED',String(e?.code||e?.name||'JWT_INVALID'));return null;}
}
async function authorized(sql,auth){
 const rows=await sql`SELECT auth_user_id,email,role,status FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(email)=${auth.email} LIMIT 2`;
 if(rows.length!==1)return false;const u=rows[0];
 return String(u.auth_user_id)===auth.id&&ADMIN_EMAILS.has(clean(u.email).toLowerCase())&&String(u.role).toLowerCase()==='admin'&&['active','ativo'].includes(String(u.status).toLowerCase());
}
function originOk(request){try{return !!request.headers.get('Origin')&&new URL(request.headers.get('Origin')).origin===new URL(request.url).origin;}catch{return false;}}
function validSchedule(value){
 if(!value||typeof value!=='object'||!value.days||typeof value.days!=='object')throw new Error('Informe a agenda semanal completa.');
 const days={};
 for(const day of DAYS){
  const item=value.days[day];if(!item||typeof item!=='object'||typeof item.open!=='boolean')throw new Error('Preencha todos os dias da semana.');
  const start=clean(item.start||'09:00'),end=clean(item.end||'18:00');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||start>=end)throw new Error('Horário inválido em '+day+'.');
  days[day]={open:item.open,start,end};
 }
 return {timezone:'America/Sao_Paulo',days};
}
function defaultSchedule(){
 return {timezone:'America/Sao_Paulo',days:{
  mon:{open:true,start:'09:00',end:'18:00'},tue:{open:true,start:'09:00',end:'18:00'},
  wed:{open:true,start:'09:00',end:'18:00'},thu:{open:true,start:'09:00',end:'18:00'},
  fri:{open:true,start:'09:00',end:'18:00'},sat:{open:true,start:'09:00',end:'18:00'},
  sun:{open:false,start:'09:00',end:'18:00'}
 }};
}
export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const method=request.method.toUpperCase();if(!['GET','POST'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 if(method==='POST'&&!originOk(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
 const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const sql=neon(env.NEON_DATABASE_URL);if(!await authorized(sql,auth))return json({ok:false,error:'FORBIDDEN'},403);
  if(method==='GET'){
   const rows=await sql`SELECT key,value,updated_by,updated_at FROM public.app_settings WHERE key='salon_schedule' LIMIT 1`;
   return json({ok:true,schedule:rows[0]?.value||defaultSchedule(),configured:rows.length===1,updated_at:rows[0]?.updated_at||null});
  }
  let body;try{body=await request.json();}catch{return json({ok:false,error:'INVALID_BODY'},400);}
  if(String(body?.key||'')!=='salon_schedule')return json({ok:false,error:'SETTING_KEY_NOT_ALLOWED'},400);
  const schedule=validSchedule(body.value);
  const rows=await sql`INSERT INTO public.app_settings(key,value,updated_by,updated_at)
    VALUES('salon_schedule',${JSON.stringify(schedule)}::jsonb,${auth.id}::uuid,now())
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by,updated_at=now()
    RETURNING key,value,updated_at`;
  return json({ok:true,setting:rows[0]});
 }catch(error){const message=String(error?.message||error);console.error('EDDU_SETTINGS_API_ERROR',message);return json({ok:false,error:message},400);}
}
