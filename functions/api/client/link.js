import { neon } from '@neondatabase/serverless';
import { authUrlForRequest } from '../_lib/auth.js';
const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
async function session(request,env){
 const auth=request.headers.get('Authorization')||'',cookie=request.headers.get('Cookie')||'';
 if(!auth&&!cookie)return null;
 const h=new Headers({Accept:'application/json'});if(auth)h.set('Authorization',auth);if(cookie)h.set('Cookie',cookie);
 const r=await fetch(authUrlForRequest(request,env)+'/get-session',{headers:h,signal:AbortSignal.timeout(8000),redirect:'error'});
 if(!r.ok)return null;const p=await r.json();if(!p?.user?.id||!p?.session)return null;
 return {id:String(p.user.id),email:String(p.user.email||'').trim().toLowerCase(),emailVerified:p.user.emailVerified===true};
}
export async function onRequestPost({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const origin=request.headers.get('Origin');try{if(!origin||new URL(origin).origin!==new URL(request.url).origin)return json({ok:false,error:'INVALID_ORIGIN'},403);}catch{return json({ok:false,error:'INVALID_ORIGIN'},403);}
 const auth=await session(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 if(!auth.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403);
 let body;try{body=await request.json()}catch{return json({ok:false,error:'INVALID_BODY'},400);}
 const name=String(body.name||'').trim().slice(0,160),phone=String(body.phone||'').trim().slice(0,40);
 if(!auth.email||!name)return json({ok:false,error:'NAME_AND_VERIFIED_EMAIL_REQUIRED'},400);
 const sql=neon(env.NEON_DATABASE_URL);
 try{
   const staff=await sql`SELECT id,role FROM public.app_users WHERE lower(email)=${auth.email} OR auth_user_id=${auth.id} LIMIT 2`;
   if(staff.length>1||staff.length===1&&!['client','cliente'].includes(String(staff[0].role||'').toLowerCase()))return json({ok:false,error:'STAFF_ACCOUNT_CANNOT_BE_LINKED_AS_CLIENT'},409);
   const matches=await sql`SELECT id,user_id FROM public.clients WHERE lower(email)=${auth.email} LIMIT 3`;
   if(matches.length>1)return json({ok:false,error:'EMAIL_MATCHES_MULTIPLE_CLIENTS'},409);
   let client;
   if(matches.length===1){
     if(matches[0].user_id&&String(matches[0].user_id)!==auth.id)return json({ok:false,error:'CLIENT_ALREADY_LINKED_TO_ANOTHER_LOGIN'},409);
     const linked=await sql`UPDATE public.clients SET user_id=${auth.id},name=COALESCE(NULLIF(name,''),${name}),phone=COALESCE(NULLIF(phone,''),NULLIF(${phone},'')),updated_at=now()
       WHERE id=${matches[0].id} AND (user_id IS NULL OR user_id=${auth.id}) RETURNING id,name,email,phone,user_id`;
     if(linked.length!==1)return json({ok:false,error:'CLIENT_LINK_CONFLICT'},409);
     client=linked[0];
   }else{
     const created=await sql`INSERT INTO public.clients(name,email,phone,user_id,active)
       VALUES(${name},${auth.email},NULLIF(${phone},''),${auth.id},true) RETURNING id,name,email,phone,user_id`;
     client=created[0];
   }
   await sql`INSERT INTO public.app_users(auth_user_id,name,email,role,status,permissions)
     VALUES(${auth.id},${client.name},${auth.email},'client','Ativo','[]'::jsonb)
     ON CONFLICT(email) DO UPDATE SET auth_user_id=EXCLUDED.auth_user_id,role='client',status='Ativo',updated_at=now()
     WHERE public.app_users.role IN ('client','cliente') OR public.app_users.role IS NULL`;
   return json({ok:true,role:'client',client:{id:client.id,name:client.name,email:client.email,phone:client.phone}});
 }catch(error){console.error('EDDU_CLIENT_LINK_FAILED',String(error?.message||error));return json({ok:false,error:String(error?.message||error)},400);}
}
