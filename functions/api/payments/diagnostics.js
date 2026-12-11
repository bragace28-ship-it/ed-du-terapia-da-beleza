import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
async function authorized(request,env){
 const auth=await getNeonAuthUser(request,env);
 if(!auth)return null;
 const sql=neon(env.NEON_DATABASE_URL);
 const rows=await sql`SELECT role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} LIMIT 1`;
 const user=rows[0];
 if(!user||!['active','ativo'].includes(String(user.status||'').toLowerCase()))return null;
 const role=String(user.role||'').toLowerCase(),p=user.permissions;
 if(['admin','owner','super_admin','administrator'].includes(role))return auth;
 const allowed=Array.isArray(p)?p.includes('*')||p.includes('finance')||p.includes('commands'):!!(p&&typeof p==='object'&&(p['*']===true||p.finance===true||p.commands===true));
 return allowed?auth:null;
}
async function checkOAuth(url,id,secret){
 if(!id||!secret)return {configured:false,authenticated:false,httpStatus:null};
 try{
  const response=await fetch(url,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0'},body:JSON.stringify({grant_type:'client_credentials',client_id:id,client_secret:secret}),signal:AbortSignal.timeout(12000)});
  const data=await response.json().catch(()=>({}));
  return {configured:true,authenticated:response.ok&&!!data?.access_token,httpStatus:response.status,expiresIn:Number.isFinite(Number(data?.expires_in))?Number(data.expires_in):null};
 }catch(error){
  return {configured:true,authenticated:false,httpStatus:null,error:error?.name==='TimeoutError'?'TIMEOUT':'NETWORK_ERROR'};
 }
}
export async function onRequestGet({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const auth=await authorized(request,env);
 if(!auth)return json({ok:false,error:'UNAUTHORIZED_OR_FORBIDDEN'},403);
 const linkBase=String(env.PICPAY_LINK_API_BASE||'https://ecommerce-api.svc.picpay.com').trim().replace(/\/$/,'');
 const walletApiBase=String(env.PICPAY_WALLET_API_BASE||'https://api.picpay.com/ecommerce/v2').trim().replace(/\/$/,'');
 const [link,wallet]=await Promise.all([
  checkOAuth(linkBase+'/oauth2/token',String(env.PICPAY_LINK_CLIENT_ID||''),String(env.PICPAY_LINK_CLIENT_SECRET||'')),
  checkOAuth(walletApiBase.replace(/\/ecommerce\/v2$/,'')+'/oauth2/token',String(env.PICPAY_WALLET_CLIENT_ID||''),String(env.PICPAY_WALLET_CLIENT_SECRET||''))
 ]);
 const result={
  ok:true,chargeCreationPerformed:false,checkedAt:new Date().toISOString(),
  picpayLink:{...link,notificationTokenConfigured:!!String(env.PICPAY_LINK_WEBHOOK_TOKEN||'').trim(),webhookUrl:'/api/webhooks/picpay-link'},
  picpayWallet:{...wallet,sellerTokenConfigured:!!String(env.PICPAY_WALLET_WEBHOOK_TOKEN||'').trim(),callbackUrl:'/api/webhooks/picpay-wallet'}
 };
 return json(result);
}
