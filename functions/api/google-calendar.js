import { neon } from '@neondatabase/serverless';
import { authUrlForRequest } from './_lib/auth.js';

const ADMIN_EMAILS=new Set(['bragace28@gmail.com','fedgard67@gmail.com']);
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const enc=new TextEncoder(),dec=new TextDecoder();
const b64u=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64u=value=>Uint8Array.from(atob(String(value).replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(String(value).length/4)*4,'=')),c=>c.charCodeAt(0));
const parseObject=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:(()=>{try{return JSON.parse(value||'{}')}catch{return {}}})();
function cookie(request,name){return String(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';}
async function session(request,env){
 const authorization=request.headers.get('Authorization')||'',cookies=request.headers.get('Cookie')||'';
 if(!authorization&&!cookies)return null;
 const headers=new Headers({Accept:'application/json'});if(authorization)headers.set('Authorization',authorization);if(cookies)headers.set('Cookie',cookies);
 try{const r=await fetch(authUrlForRequest(request,env)+'/get-session',{headers,signal:AbortSignal.timeout(8000),redirect:'error'});if(!r.ok)return null;const p=await r.json();if(!p?.user?.id||!p?.session)return null;return{id:String(p.user.id),email:String(p.user.email||'').trim().toLowerCase(),emailVerified:p.user.emailVerified===true};}catch(e){console.warn('EDDU_GOOGLE_AUTH_SESSION_FAILED',String(e?.message||e));return null;}
}
async function adminContext(request,env){
 if(!env.NEON_DATABASE_URL)throw Object.assign(new Error('DATABASE_NOT_CONFIGURED'),{status:503});
 const user=await session(request,env);if(!user)throw Object.assign(new Error('UNAUTHORIZED'),{status:401});
 if(!user.emailVerified||!ADMIN_EMAILS.has(user.email))throw Object.assign(new Error('FORBIDDEN'),{status:403});
 const sql=neon(env.NEON_DATABASE_URL);
 const rows=await sql`SELECT id,auth_user_id,email,role,status FROM public.app_users WHERE auth_user_id=${user.id} AND lower(email)=${user.email} LIMIT 2`;
 if(rows.length!==1||String(rows[0].role).toLowerCase()!=='admin'||!['active','ativo'].includes(String(rows[0].status).toLowerCase()))throw Object.assign(new Error('FORBIDDEN'),{status:403});
 return {sql,user};
}
function config(env,origin){
 const clientId=String(env.GOOGLE_CLIENT_ID||''),clientSecret=String(env.GOOGLE_CLIENT_SECRET||'');
 const redirectUri=String(env.GOOGLE_REDIRECT_URI||origin+'/api/google-calendar/callback');
 if(!clientId||!clientSecret||!env.GOOGLE_TOKEN_ENCRYPTION_KEY||!env.GOOGLE_OAUTH_STATE_SECRET)throw Object.assign(new Error('GOOGLE_CALENDAR_SECRETS_MISSING: configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_TOKEN_ENCRYPTION_KEY e GOOGLE_OAUTH_STATE_SECRET no Cloudflare Pages.'),{status:503});
 return {clientId,clientSecret,redirectUri};
}
async function stateKey(secret){return crypto.subtle.importKey('raw',enc.encode(String(secret)),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
async function signedState(payload,secret){const body=b64u(enc.encode(JSON.stringify(payload))),key=await stateKey(secret),sig=await crypto.subtle.sign('HMAC',key,enc.encode(body));return body+'.'+b64u(sig);}
async function verifyState(token,secret){
 const [body,signature,...rest]=String(token||'').split('.');if(!body||!signature||rest.length)return null;
 try{const key=await stateKey(secret),ok=await crypto.subtle.verify('HMAC',key,unb64u(signature),enc.encode(body));if(!ok)return null;const p=JSON.parse(dec.decode(unb64u(body)));if(!p.exp||p.exp<Date.now())return null;return p;}catch{return null;}
}
async function aesKey(secret){
 let raw;try{raw=unb64u(secret);}catch{raw=enc.encode(String(secret));}
 if(raw.length!==32)throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY deve ser uma chave Base64 de 32 bytes.');
 return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
}
async function encryptTokens(value,secret){
 const key=await aesKey(secret),iv=crypto.getRandomValues(new Uint8Array(12)),data=enc.encode(JSON.stringify(value));
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,data);
 return {version:1,iv:b64u(iv),ciphertext:b64u(cipher)};
}
async function decryptTokens(value,secret){
 if(!value?.iv||!value?.ciphertext)throw new Error('GOOGLE_TOKEN_STORE_INVALID');
 const key=await aesKey(secret),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64u(value.iv)},key,unb64u(value.ciphertext));
 return JSON.parse(dec.decode(plain));
}
async function readSetting(sql,key){const rows=await sql`SELECT value FROM public.app_settings WHERE key=${key} LIMIT 1`;return rows.length?parseObject(rows[0].value):null;}
async function writeSetting(sql,key,value,userId){await sql`INSERT INTO public.app_settings(key,value,updated_by) VALUES(${key},${JSON.stringify(value)}::jsonb,${userId}) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by,updated_at=now()`;}
function stateCookie(value){return 'eddu_google_oauth_state='+value+'; Path=/api/google-calendar; HttpOnly; Secure; SameSite=Lax; Max-Age=600';}
function htmlResponse(message,ok=true){
 const safe=String(message).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const script=ok?"try{const k='eddu_google_calendar_master_v13',c=JSON.parse(localStorage.getItem(k)||'{}');c.connected=true;c.endpoint='/api/google-calendar';c.lastConnectedAt=new Date().toISOString();localStorage.setItem(k,JSON.stringify(c));window.opener?.postMessage({type:'EDDU_GOOGLE_CALENDAR_CONNECTED'},location.origin);}catch(e){}setTimeout(()=>{if(window.opener)window.close();else location.replace('/')},1200);":"setTimeout(()=>location.replace('/'),3500);";
 return new Response('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google Agenda · ED & DU</title><body style="font:16px system-ui;padding:32px;max-width:560px;margin:10vh auto;color:#222"><h2>'+safe+'</h2><p>'+(ok?'A conexão foi validada e salva com segurança. Esta janela será fechada.':'Verifique as configurações e tente novamente.')+'</p><script>'+script+'</script></body></html>',{status:ok?200:400,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Set-Cookie':ok?'eddu_google_oauth_state=; Path=/api/google-calendar; HttpOnly; Secure; SameSite=Lax; Max-Age=0':stateCookie('')}});
}
async function beginOAuth(request,env,ctx){
 const origin=new URL(request.url).origin,cfg=config(env,origin);
 const state=await signedState({sub:ctx.user.id,email:ctx.user.email,exp:Date.now()+10*60*1000,nonce:crypto.randomUUID()},env.GOOGLE_OAUTH_STATE_SECRET);
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 url.searchParams.set('client_id',cfg.clientId);url.searchParams.set('redirect_uri',cfg.redirectUri);url.searchParams.set('response_type','code');
 url.searchParams.set('scope','https://www.googleapis.com/auth/calendar.events');url.searchParams.set('access_type','offline');url.searchParams.set('prompt','consent');url.searchParams.set('include_granted_scopes','true');url.searchParams.set('state',state);
 if(String(request.headers.get('Accept')||'').includes('application/json'))return Response.json({ok:true,url:url.toString()},{status:200,headers:{'Set-Cookie':stateCookie(state),'Cache-Control':'no-store'}});
 return new Response(null,{status:302,headers:{Location:url.toString(),'Set-Cookie':stateCookie(state),'Cache-Control':'no-store'}});
}
async function callback(request,env,ctx){
 const url=new URL(request.url),state=url.searchParams.get('state'),saved=cookie(request,'eddu_google_oauth_state');
 if(url.searchParams.get('error'))return htmlResponse('A autorização do Google foi cancelada: '+url.searchParams.get('error'),false);
 if(!state||!saved||state!==saved)return htmlResponse('Estado OAuth inválido ou expirado. Inicie a conexão novamente.',false);
 const verified=await verifyState(state,env.GOOGLE_OAUTH_STATE_SECRET);
 if(!verified||verified.sub!==ctx.user.id||verified.email!==ctx.user.email)return htmlResponse('A sessão administrativa não corresponde à autorização iniciada.',false);
 const cfg=config(env,url.origin),code=url.searchParams.get('code');if(!code)return htmlResponse('Código de autorização ausente.',false);
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:cfg.clientId,client_secret:cfg.clientSecret,redirect_uri:cfg.redirectUri,grant_type:'authorization_code'})});
 const tokens=await response.json().catch(()=>({}));
 if(!response.ok||!tokens.access_token)return htmlResponse('O Google não confirmou a autorização: '+String(tokens.error_description||tokens.error||response.status),false);
 const prior=await readSetting(ctx.sql,'google_calendar_tokens_v1');
 let refreshToken=tokens.refresh_token;
 if(!refreshToken&&prior?.encrypted)try{refreshToken=(await decryptTokens(prior.encrypted,env.GOOGLE_TOKEN_ENCRYPTION_KEY)).refresh_token;}catch{}
 if(!refreshToken)return htmlResponse('O Google não forneceu um token de atualização. Revogue o acesso anterior e conecte novamente com consentimento.',false);
 const stored=await encryptTokens({refresh_token:refreshToken,access_token:tokens.access_token,expires_at:Date.now()+Number(tokens.expires_in||3600)*1000,scope:tokens.scope||'https://www.googleapis.com/auth/calendar.events'},env.GOOGLE_TOKEN_ENCRYPTION_KEY);
 await writeSetting(ctx.sql,'google_calendar_tokens_v1',{encrypted:stored,connected_email:ctx.user.email,connected_at:new Date().toISOString()},ctx.user.id);
 return htmlResponse('Google Agenda conectado com sucesso.',true);
}
async function accessToken(sql,user,env){
 const saved=await readSetting(sql,'google_calendar_tokens_v1');if(!saved?.encrypted)throw new Error('GOOGLE_CALENDAR_NOT_CONNECTED');
 let tokens=await decryptTokens(saved.encrypted,env.GOOGLE_TOKEN_ENCRYPTION_KEY);
 if(tokens.expires_at>Date.now()+60000)return tokens.access_token;
 const cfg=config(env,'https://placeholder.invalid');
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.clientSecret,refresh_token:tokens.refresh_token,grant_type:'refresh_token'})});
 const refreshed=await response.json().catch(()=>({}));if(!response.ok||!refreshed.access_token)throw new Error('GOOGLE_TOKEN_REFRESH_FAILED');
 tokens={...tokens,access_token:refreshed.access_token,expires_at:Date.now()+Number(refreshed.expires_in||3600)*1000};
 const encrypted=await encryptTokens(tokens,env.GOOGLE_TOKEN_ENCRYPTION_KEY);
 await writeSetting(sql,'google_calendar_tokens_v1',{encrypted,connected_email:saved.connected_email,connected_at:saved.connected_at,refreshed_at:new Date().toISOString()},user.id);
 return tokens.access_token;
}
export async function handleGoogleCalendarCallback(request,env){
 try{
  if(!env.NEON_DATABASE_URL)return htmlResponse('Banco Neon não configurado.',false);
  const url=new URL(request.url),state=url.searchParams.get('state'),saved=cookie(request,'eddu_google_oauth_state');
  if(!state||!saved||state!==saved)return htmlResponse('Estado OAuth inválido ou expirado. Inicie a conexão novamente.',false);
  const verified=await verifyState(state,env.GOOGLE_OAUTH_STATE_SECRET);
  if(!verified||!ADMIN_EMAILS.has(verified.email))return htmlResponse('A autorização não pertence a um administrador autorizado.',false);
  const sql=neon(env.NEON_DATABASE_URL);
  const rows=await sql`SELECT id,auth_user_id,email,role,status FROM public.app_users WHERE auth_user_id=${verified.sub} AND lower(email)=${verified.email} LIMIT 2`;
  if(rows.length!==1||String(rows[0].role).toLowerCase()!=='admin'||!['active','ativo'].includes(String(rows[0].status).toLowerCase()))return htmlResponse('A conta administrativa não está mais ativa.',false);
  return await callback(request,env,{sql,user:{id:verified.sub,email:verified.email}});
 }catch(error){const message=String(error?.message||error);console.error('EDDU_GOOGLE_OAUTH_CALLBACK_ERROR',message);return htmlResponse('Não foi possível concluir a conexão: '+message,false);}
}
export async function onRequest({request,env}){
 const url=new URL(request.url),method=request.method.toUpperCase();
 try{
  const ctx=await adminContext(request,env);
  if(method==='GET')return await beginOAuth(request,env,ctx);
  if(method!=='POST')return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
  const origin=request.headers.get('Origin');if(!origin||new URL(origin).origin!==url.origin)return json({ok:false,error:'INVALID_ORIGIN'},403);
  let body;try{body=await request.json()}catch{return json({ok:false,error:'INVALID_BODY'},400)}
  const appointmentId=String(body.appointmentId||'');if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(appointmentId))return json({ok:false,error:'INVALID_APPOINTMENT_ID'},400);
  const map=parseObject(await readSetting(ctx.sql,'google_calendar_event_map_v1'));
  const existing=String(body.googleEventId||map[appointmentId]||'');
  const token=await accessToken(ctx.sql,ctx.user,env);
  if(body.action==='cancel'){
   if(existing){const r=await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events/'+encodeURIComponent(existing)+'?sendUpdates=all',{method:'DELETE',headers:{Authorization:'Bearer '+token}});if(!r.ok&&r.status!==404&&r.status!==410)throw new Error('GOOGLE_EVENT_DELETE_FAILED_'+r.status);delete map[appointmentId];await writeSetting(ctx.sql,'google_calendar_event_map_v1',map,ctx.user.id);}
   return json({ok:true,googleEventId:null});
  }
  if(!['create','update'].includes(String(body.action||'')))return json({ok:false,error:'INVALID_ACTION'},400);
  const event=body.event;if(!event?.summary||!event?.start?.dateTime||!event?.end?.dateTime||!Number.isFinite(Date.parse(event.start.dateTime))||!Number.isFinite(Date.parse(event.end.dateTime))||Date.parse(event.end.dateTime)<=Date.parse(event.start.dateTime))return json({ok:false,error:'INVALID_EVENT'},400);
  const method=existing?'PATCH':'POST',endpoint=existing?'https://www.googleapis.com/calendar/v3/calendars/primary/events/'+encodeURIComponent(existing):'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const response=await fetch(endpoint+'?sendUpdates=all',{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(event)});
  const result=await response.json().catch(()=>({}));if(!response.ok||!result.id)throw new Error('GOOGLE_EVENT_SAVE_FAILED_'+response.status);
  map[appointmentId]=String(result.id);await writeSetting(ctx.sql,'google_calendar_event_map_v1',map,ctx.user.id);
  return json({ok:true,googleEventId:String(result.id)});
 }catch(error){
  const message=String(error?.message||error),status=error?.status||(/UNAUTHORIZED/.test(message)?401:/FORBIDDEN/.test(message)?403:400);
  console.error('EDDU_GOOGLE_CALENDAR_API_ERROR',message);
  return json({ok:false,error:message},status);
 }
}
