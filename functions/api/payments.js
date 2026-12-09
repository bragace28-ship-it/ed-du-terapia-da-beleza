import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from './_lib/neon-jwt.js';
import { gatewayReference, gatewayReferenceLong } from './_lib/gateway-reference.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean=v=>String(v??'').trim();
const digits=v=>clean(v).replace(/\D/g,'');
const money=v=>Math.round(Number(v||0)*100)/100;
const validEmail=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(v));
async function validateSession(request,env){
 return getNeonAuthUser(request,env);
}
async function applicationUser(sql,auth){
 const rows=await sql`SELECT id,auth_user_id,name,email,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email} ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
 if(rows.length!==1)return null;let u=rows[0];
 if(!['active','ativo'].includes(String(u.status||'').toLowerCase())||(u.auth_user_id&&String(u.auth_user_id)!==auth.id))return null;
 if(!u.auth_user_id){const linked=await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now() WHERE id=${u.id} AND auth_user_id IS NULL RETURNING id,auth_user_id,name,email,role,status,permissions`;if(linked.length!==1)return null;u=linked[0];}
 return u;
}
function canCharge(u){
 if(['admin','owner','super_admin','administrator'].includes(String(u.role||'').toLowerCase()))return true;
 const p=u.permissions;if(Array.isArray(p))return p.includes('*')||p.includes('commands')||p.includes('finance')||p.includes('commands.create')||p.includes('finance.create');
 return !!(p&&typeof p==='object'&&(p['*']===true||p.commands===true||p.finance===true||p['commands.create']===true||p['finance.create']===true));
}
/* Rates recovered from the approved V46 hardening commit (2026-09-30).
   Only explicitly verified installment points are used; missing points remain unknown.
   No fixed fee was recorded in that approved table. */
const VERIFIED_GATEWAY_RATES={
 PagBank:{pix:0.99,credit:{1:2.99,12:8.49,24:14.49}},
 Asaas:{pix:0.89,credit:{1:2.99,12:6.29,24:9.89}},
 Stripe:{credit:{1:2.99,12:6.99}},
 PicPay:{}
};
function enabled(env,g){
 if(g==='PagBank')return !!String(env.PAGBANK_TOKEN||'').trim();
 if(g==='Stripe'){
  const endpoint=String(env.STRIPE_WEBHOOK_ENDPOINT_ID||'').trim();
  return !!String(env.STRIPE_SECRET_KEY||'').trim()&&!!String(env.STRIPE_WEBHOOK_SECRET||'').trim()&&!!endpoint&&String(env.STRIPE_WEBHOOK_SECRET_ENDPOINT_ID||'').trim()===endpoint;
 }
 if(g==='Asaas')return !!String(env.ASAAS_API_KEY||'').trim()&&!!String(env.ASAAS_WEBHOOK_TOKEN||'').trim()&&!!String(env.ASAAS_WEBHOOK_ID||'').trim();
 if(g==='PicPay')return !!String(env.PICPAY_CLIENT_ID||'').trim()&&!!String(env.PICPAY_CLIENT_SECRET||'').trim()&&!!String(env.PICPAY_WEBHOOK_TOKEN||env.PICPAY_NOTIFICATION_TOKEN||'').trim();
 return false;
}
function estimate(amount,gateway,method,installments,env){
 const prefix={PagBank:'PAGBANK',Asaas:'ASAAS',Stripe:'STRIPE'}[gateway];
 if(!prefix)return {fee_known:false,fee_percent:null,fee_amount:null,net_amount:null,fee_source:'not_verified'};
 const kind=method==='pix'?'PIX':method==='debit_card'?'DEBIT':installments===1?'CREDIT':'CREDIT_INSTALLMENT';
 const configured=env[prefix+'_FEE_'+kind+'_PERCENT'];
 const fixedConfigured=env[prefix+'_FEE_'+kind+'_FIXED'];
 const table=VERIFIED_GATEWAY_RATES[gateway]||{};
 const verified=method==='pix'?table.pix:method==='debit_card'?null:table.credit?.[installments];
 const pct=configured!==undefined&&String(configured).trim()!==''?Number(configured):verified;
 const fixed=fixedConfigured!==undefined&&String(fixedConfigured).trim()!==''?Number(fixedConfigured):0;
 if(pct==null||!Number.isFinite(pct)||pct<0||!Number.isFinite(fixed)||fixed<0)return {fee_known:false,fee_percent:null,fee_amount:null,net_amount:null,fee_source:'not_verified_for_method_or_installment'};
 const fee=money(amount*pct/100+fixed);
 return {fee_known:true,fee_percent:pct,fee_amount:fee,net_amount:money(amount-fee),fixed_fee_amount:fixed,fee_source:configured!==undefined&&String(configured).trim()!==''?'cloudflare_environment':'historically_verified_rate'};
}
async function createPagBank({env,origin,commandId,amount,method,installments,customer,reference}){
  const token=String(env.PAGBANK_TOKEN||'').trim().replace(/^Bearer\s+/i,'').trim(),base=String(env.PAGBANK_API_BASE||'https://api.pagseguro.com').trim().replace(/\/$/,'');
  if(!token||!base)throw new Error('PagBank não configurado no servidor.');
  const notificationUrl=origin+'/api/webhooks/pagbank';
  const payload={reference_id:reference,expiration_date:new Date(Date.now()+60*60*1000).toISOString(),customer_modifiable:true,items:[{reference_id:commandId||reference,name:'ED & DU | Terapia da Beleza',quantity:1,unit_amount:Math.round(amount*100)}],payment_methods:[{type:method==='pix'?'PIX':method==='debit_card'?'DEBIT_CARD':'CREDIT_CARD'}],payment_methods_configs:method==='card'?[{type:'CREDIT_CARD',config_options:[{option:'INSTALLMENTS_LIMIT',value:String(Math.max(1,Math.min(12,installments||1)))}]}]:[],soft_descriptor:'EDDU BELEZA',redirect_url:origin+'/?payment=return&command='+encodeURIComponent(commandId),return_url:origin+'/?payment=return&command='+encodeURIComponent(commandId),notification_urls:[notificationUrl],payment_notification_urls:[notificationUrl]};
  const r=await fetch(base+'/checkouts',{method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0','x-idempotency-key':reference},body:JSON.stringify(payload)});
  const data=await r.json().catch(()=>({}));if(!r.ok){const detail=Array.isArray(data?.error_messages)&&data.error_messages.length?data.error_messages.map(e=>e?.description).filter(Boolean).join(' '):null;const code=Array.isArray(data?.error_messages)?data.error_messages.map(e=>e?.error||e?.code).filter(Boolean).join(', '):'';throw new Error('PagBank HTTP '+r.status+(code?' ['+code+']':'')+': '+(detail||data?.error_message||data?.message||'Checkout recusado.'));}
  const url=data?.links?.find(x=>x.rel==='PAY')?.href||'';if(!url)throw new Error('PagBank não retornou o link de pagamento.');
  return {checkoutUrl:url,externalId:String(data.id||''),providerData:data};
}
async function createStripe({env,origin,commandId,amount,installments,description,reference,customer}){
  const key=String(env.STRIPE_SECRET_KEY||'').trim();if(!key)throw new Error('Stripe não configurado no servidor.');
  const stripeEndpointId=String(env.STRIPE_WEBHOOK_ENDPOINT_ID||'').trim();
  if(!String(env.STRIPE_WEBHOOK_SECRET||'').trim()||!stripeEndpointId||String(env.STRIPE_WEBHOOK_SECRET_ENDPOINT_ID||'').trim()!==stripeEndpointId)throw new Error('Stripe Checkout bloqueado: atualize STRIPE_WEBHOOK_SECRET e confirme STRIPE_WEBHOOK_SECRET_ENDPOINT_ID com o mesmo ID do endpoint no Cloudflare.');
  const p=new URLSearchParams();p.set('mode','payment');p.set('success_url',origin+'/?payment=success&command='+encodeURIComponent(commandId));p.set('cancel_url',origin+'/?payment=cancelled&command='+encodeURIComponent(commandId));p.set('client_reference_id',commandId||reference);p.set('line_items[0][price_data][currency]','brl');p.set('line_items[0][price_data][product_data][name]','ED & DU | Terapia da Beleza');p.set('line_items[0][price_data][product_data][description]',description);p.set('line_items[0][price_data][unit_amount]',String(Math.round(amount*100)));p.set('line_items[0][quantity]','1');p.set('metadata[command_id]',commandId||'');
  if(validEmail(customer?.email))p.set('customer_email',clean(customer.email));
  // Checkout Sessions now relies on Dashboard-managed dynamic payment methods.
  // Do not send the removed payment_method_types parameter or pin an old API version.
  const r=await fetch('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/x-www-form-urlencoded','User-Agent':'EDDU-Terapia-da-Beleza/1.0','Idempotency-Key':reference},body:p.toString()});
  const data=await r.json().catch(()=>({}));if(!r.ok){const e=data?.error||{};const requestId=r.headers.get('request-id')||r.headers.get('Request-Id')||'';throw new Error('Stripe HTTP '+r.status+(e.code?' ['+e.code+']':'')+(requestId?' · request-id '+requestId:'')+': '+(e.message||'Checkout recusado.'));}
  if(!data?.url)throw new Error('Stripe criou a sessão, mas não retornou a URL do checkout.');
  return {checkoutUrl:data.url,externalId:String(data.id||''),providerData:{id:data.id,livemode:data.livemode,status:data.status}};
}
async function createAsaas({env,origin,commandId,amount,method,installments,customer,reference}){
  const key=String(env.ASAAS_API_KEY||'').trim();if(!key)throw new Error('Asaas não configurado no servidor.');
  if(!String(env.ASAAS_WEBHOOK_TOKEN||'').trim()||!String(env.ASAAS_WEBHOOK_ID||'').trim())throw new Error('Asaas Checkout bloqueado: configure o token e o ID do webhook ativo no Cloudflare.');
  const base=String(env.ASAAS_BASE_URL||'https://api.asaas.com/v3').trim().replace(/\/$/,'');
  const payload={billingTypes:[method==='pix'?'PIX':method==='wallet'?'WALLET':'CREDIT_CARD'],chargeTypes:[method==='card'&&installments>1?'INSTALLMENT':'DETACHED'],minutesToExpire:60,externalReference:reference,callback:{successUrl:origin+'/?payment=success&command='+encodeURIComponent(commandId),cancelUrl:origin+'/?payment=cancelled&command='+encodeURIComponent(commandId),expiredUrl:origin+'/?payment=expired&command='+encodeURIComponent(commandId)},items:[{externalReference:commandId||reference,name:'ED & DU | Terapia da Beleza',description:'Comanda '+commandId,quantity:1,value:amount}]};
  if(method==='card'&&installments>1)payload.installment={maxInstallmentCount:installments};
  // Asaas requires email when customerData is supplied. Without a valid email,
  // omit customerData entirely and let the hosted Checkout collect payer details.
  if(validEmail(customer.email))payload.customerData={...(customer.name?{name:customer.name}:{}),email:clean(customer.email),...(customer.phone?{phone:customer.phone}:{}),...(customer.document?{cpfCnpj:digits(customer.document)}:{})};
  const r=await fetch(base+'/checkouts',{method:'POST',headers:{accept:'application/json','content-type':'application/json',access_token:key,'Idempotency-Key':reference,'user-agent':'EDDU-Terapia-da-Beleza/1.0'},body:JSON.stringify(payload)});
  const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error('Asaas HTTP '+r.status+': '+(data?.errors?.[0]?.description||data?.message||'Checkout recusado.'));
  const url=String(data?.link||'').trim();if(!data?.id)throw new Error('Asaas não retornou o identificador do Checkout.');if(!/^https:\/\//i.test(url))throw new Error('Asaas criou o Checkout, mas não retornou um link HTTPS válido.');
  return {checkoutUrl:url,externalId:String(data.id),providerData:data};
}
async function createPicPay({env,origin,commandId,amount,method,installments,customer,reference}){
 const id=String(env.PICPAY_CLIENT_ID||'').trim(),secret=String(env.PICPAY_CLIENT_SECRET||'').trim();
 if(!id||!secret)throw new Error('PicPay não configurado no Cloudflare.');
 if(!String(env.PICPAY_WEBHOOK_TOKEN||env.PICPAY_NOTIFICATION_TOKEN||'').trim())throw new Error('Checkout PicPay ainda não liberado: configure o token de notificação do PicPay em PICPAY_WEBHOOK_TOKEN no Cloudflare antes de criar cobranças reais.');
 if(!['pix','card'].includes(method))throw new Error('PicPay Checkout aceita PIX e cartão neste fluxo.');
 const base=String(env.PICPAY_API_BASE||'https://ecommerce-api.svcp.picpay.com').trim().replace(/\/+$/,'').replace(/\/v1$/i,'');
 const tokenResponse=await fetch(base+'/oauth2/token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0'},body:JSON.stringify({grant_type:'client_credentials',client_id:id,client_secret:secret}),signal:AbortSignal.timeout(15000)});
 const tokenData=await tokenResponse.json().catch(()=>({}));
 if(!tokenResponse.ok||!tokenData?.access_token)throw new Error('PicPay OAuth HTTP '+tokenResponse.status+': '+(tokenData?.message||tokenData?.error_description||'credenciais Checkout recusadas.'));
 const email=clean(customer.email),name=clean(customer.name).normalize('NFC').replace(/[^\p{L}\d &]/gu,' ').replace(/\s+/g,' ').trim().slice(0,255);
 const document=clean(customer.document).replace(/[^0-9a-z]/gi,'').toUpperCase();
 const documentType=document.length===11?'CPF':document.length===14?'CNPJ':'';
 const rawPhone=digits(customer.phone),nationalPhone=rawPhone.startsWith('55')&&rawPhone.length>=12?rawPhone.slice(2):rawPhone;
 if(!name||!validEmail(email)||!documentType||!/^\d{10,11}$/.test(nationalPhone))throw new Error('PicPay Checkout exige nome, e-mail válido, CPF/CNPJ e celular com DDD cadastrados no cliente.');
 const merchantChargeId=crypto.randomUUID();
 const payload={
  merchantChargeId,
  amount:Math.round(amount*100),
  description:'ED & DU | Comanda '+String(commandId).slice(0,36),
  maxInstallmentNumber:method==='card'?Math.max(1,Math.min(12,installments||1)):1,
  billingUrlAddress:origin,
  customer:{
   name,
   email,
   documentType,
   document,
   phone:{countryCode:'55',areaCode:nationalPhone.slice(0,2),number:nationalPhone.slice(2),type:'MOBILE'}
  }
 };
 const response=await fetch(base+'/v1/checkout',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0',Authorization:'Bearer '+tokenData.access_token},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok){
  const detail=Array.isArray(data?.errors)?data.errors.map(x=>x?.message||x?.field).filter(Boolean).join('; '):'';
  throw new Error('PicPay Checkout HTTP '+response.status+': '+(data?.message||detail||data?.businessCode||'não foi possível criar o checkout.'));
 }
 const checkoutUrl=String(data?.checkoutUrl||'').trim();
 if(!/^https:\/\//i.test(checkoutUrl))throw new Error('PicPay autenticou, mas não retornou uma checkoutUrl HTTPS válida. Confira a habilitação do Checkout na conta.');
 return {checkoutUrl,externalId:merchantChargeId,providerData:{id:String(data?.id||''),checkoutUrl,merchantChargeId,reference}};
}


async function providerDiagnostics(env,origin){
 const results={};
 const fetchJson=async(url,init={})=>{
  const response=await fetch(url,{...init,signal:AbortSignal.timeout(12000)});
  const data=await response.json().catch(()=>({}));
  return {response,data,requestId:response.headers.get('request-id')||response.headers.get('x-request-id')||null};
 };
 if(String(env.STRIPE_SECRET_KEY||'').trim()){
  try{
   const key=String(env.STRIPE_SECRET_KEY||'').trim();
   const headers={Authorization:'Bearer '+key,'User-Agent':'EDDU-Terapia-da-Beleza/1.0'};
   const [{response:accountResponse,data:accountData,requestId},{response:checkoutResponse,data:checkoutData,requestId:checkoutRequestId},{response:webhookResponse,data:webhookData}]=await Promise.all([
    fetchJson('https://api.stripe.com/v1/account',{headers}),
    fetchJson('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{...headers,'Content-Type':'application/x-www-form-urlencoded'},body:''}),
    fetchJson('https://api.stripe.com/v1/webhook_endpoints?limit=100',{headers})
   ]);
   const checkoutAccess=checkoutResponse.status===400&&checkoutData?.error?.type==='invalid_request_error';
   const endpoints=Array.isArray(webhookData?.data)?webhookData.data:[];
   const expectedUrl=String(origin||'').replace(/\/+$/,'')+'/api/webhooks/stripe';
   const endpoint=endpoints.find(x=>String(x?.url||'').replace(/\/+$/,'')===expectedUrl)||null;
   const enabledEvents=Array.isArray(endpoint?.enabled_events)?endpoint.enabled_events:[];
   const requiredEvents=['checkout.session.completed','checkout.session.async_payment_succeeded'];
   const missingEvents=requiredEvents.filter(x=>!enabledEvents.includes('*')&&!enabledEvents.includes(x));
   const webhookSecretConfigured=!!String(env.STRIPE_WEBHOOK_SECRET||'').trim();
   const webhookEndpointIdConfigured=!!String(env.STRIPE_WEBHOOK_ENDPOINT_ID||'').trim();
   const webhookSecretEndpointConfirmed=!!webhookEndpointIdConfigured&&String(env.STRIPE_WEBHOOK_SECRET_ENDPOINT_ID||'').trim()===String(env.STRIPE_WEBHOOK_ENDPOINT_ID||'').trim();
   const webhookEndpointFound=!!endpoint&&(!webhookEndpointIdConfigured||String(endpoint.id)===String(env.STRIPE_WEBHOOK_ENDPOINT_ID));
   const webhookEndpointActive=webhookEndpointFound&&endpoint.status==='enabled'&&missingEvents.length===0;
   const apiAuthenticated=accountResponse.ok||checkoutAccess;
   results.Stripe={configured:true,authenticated:apiAuthenticated,accountInfoAvailable:accountResponse.ok,httpStatus:accountResponse.status,accountId:accountResponse.ok?accountData.id:null,livemode:accountResponse.ok?!!accountData.livemode:null,chargesEnabled:accountResponse.ok?!!accountData.charges_enabled:null,payoutsEnabled:accountResponse.ok?!!accountData.payouts_enabled:null,requestId,webhookSecretConfigured,webhookEndpointIdConfigured,webhookRegistryAccessible:webhookResponse.ok,webhookEndpointFound,webhookEndpointId:endpoint?.id||null,webhookEndpointActive,webhookEventsMissing:missingEvents,webhookEndpointUrl:expectedUrl,readyForRealCheckout:apiAuthenticated&&webhookSecretConfigured&&webhookEndpointIdConfigured&&webhookSecretEndpointConfirmed&&webhookEndpointActive,webhookSecretEndpointConfirmed,checkoutProbe:{httpStatus:checkoutResponse.status,apiAccessConfirmed:checkoutAccess,requestId:checkoutRequestId,errorType:checkoutData?.error?.type||null,errorCode:checkoutData?.error?.code||null,message:checkoutData?.error?.message||null},webhookProbe:{httpStatus:webhookResponse.status,endpointCount:endpoints.length,endpointFound:webhookEndpointFound,endpointActive:webhookEndpointActive,permissionRequired:webhookResponse.status===403?'webhook_read':null}};

  }catch(error){results.Stripe={configured:true,authenticated:false,error:String(error?.message||'Falha de rede ao consultar Stripe.').slice(0,240)};}
 }else results.Stripe={configured:false,authenticated:false,error:'STRIPE_SECRET_KEY ausente.'};
 if(String(env.ASAAS_API_KEY||'').trim()){
  const configuredBase=String(env.ASAAS_BASE_URL||'https://api.asaas.com/v3').trim().replace(/\/$/,'');
  const bases=[...new Set([configuredBase,'https://api.asaas.com/v3','https://api-sandbox.asaas.com/v3'])];
  const key=String(env.ASAAS_API_KEY||'').trim();
  const checks=await Promise.all(bases.map(async base=>{
   try{
    const headers={accept:'application/json',access_token:key,'user-agent':'EDDU-Terapia-da-Beleza/1.0'};
    const [{response,data},{response:checkoutResponse,data:checkoutData},{response:webhookResponse,data:webhookData}]=await Promise.all([
     fetchJson(base+'/myAccount/status/',{headers}),
     fetchJson(base+'/checkouts',{method:'POST',headers:{...headers,'content-type':'application/json'},body:'{}'}),
     fetchJson(base+'/webhooks?offset=0&limit=100',{headers})
    ]);
    const registered=Array.isArray(webhookData?.data)?webhookData.data:[];
    const expectedUrl=String(origin||'').replace(/\/+$/,'')+'/api/webhooks/asaas';
    const webhook=registered.find(x=>String(x?.url||'').replace(/\/+$/,'')===expectedUrl)||null;
    const events=Array.isArray(webhook?.events)?webhook.events:[];
    const requiredEvents=['CHECKOUT_PAID','CHECKOUT_CANCELED','CHECKOUT_EXPIRED'];
    const missingEvents=requiredEvents.filter(x=>!events.includes(x));
    const webhookTokenConfigured=!!String(env.ASAAS_WEBHOOK_TOKEN||'').trim();
    const webhookIdConfigured=!!String(env.ASAAS_WEBHOOK_ID||'').trim();
    const webhookId=webhook?.id||null;
    const webhookActive=!!webhook&&webhook.enabled===true&&webhook.interrupted!==true&&Number(webhook.apiVersion||3)===3&&missingEvents.length===0;
    const webhookIdMatches=!!webhookIdConfigured&&!!webhookId&&String(webhookId)===String(env.ASAAS_WEBHOOK_ID);
    return {base:base.includes('sandbox')?'sandbox':base.includes('api.asaas.com')?'production':'custom',authenticated:response.ok,httpStatus:response.status,accountStatus:response.ok?(data?.status?.general||data?.general||null):null,commercialInfo:response.ok?(data?.status?.commercialInfo||data?.commercialInfo||null):null,webhookTokenConfigured,webhookId,webhookIdConfigured,webhookIdMatches,webhookRegistryAccessible:webhookResponse.ok,webhookFound:!!webhook,webhookActive,webhookEventsMissing:missingEvents,webhookUrl:expectedUrl,readyForRealCheckout:response.ok&&webhookTokenConfigured&&webhookIdMatches&&webhookActive,webhookTokenMatch:'not_exposed_by_list_api; verify with delivered webhook',checkoutProbe:{httpStatus:checkoutResponse.status,apiAccessConfirmed:checkoutResponse.status===400,errors:checkoutData?.errors?.slice?.(0,2)||[],message:checkoutData?.message||null},webhookProbe:{httpStatus:webhookResponse.status,webhookCount:registered.length,found:!!webhook,active:webhookActive,permissionRequired:webhookResponse.status===403?'webhook_read':null},error:response.ok?null:(data?.errors?.[0]?.description||data?.message||'Asaas não aceitou a credencial neste ambiente.')};
   }catch(error){return {base:base.includes('sandbox')?'sandbox':base.includes('api.asaas.com')?'production':'custom',authenticated:false,error:String(error?.message||'Falha de rede ao consultar Asaas.').slice(0,240)};}
  }));
  results.Asaas={configured:true,environmentChecks:checks,authenticatedInAnyEnvironment:checks.some(x=>x.authenticated)};
 }else results.Asaas={configured:false,authenticated:false,error:'ASAAS_API_KEY ausente.'};
 const picpayId=String(env.PICPAY_CLIENT_ID||'').trim(),picpaySecret=String(env.PICPAY_CLIENT_SECRET||'').trim();
 if(picpayId&&picpaySecret){
  const base=String(env.PICPAY_API_BASE||'https://ecommerce-api.svcp.picpay.com').trim().replace(/\/+$/,'').replace(/\/v1$/i,'');
  try{
   const auth=await fetchJson(base+'/oauth2/token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0'},body:JSON.stringify({grant_type:'client_credentials',client_id:picpayId,client_secret:picpaySecret})});
   let checkoutProbe={httpStatus:null,apiAccessConfirmed:false};
   if(auth.response.ok&&auth.data?.access_token){
    const probe=await fetchJson(base+'/v1/checkout',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+auth.data.access_token,'User-Agent':'EDDU-Terapia-da-Beleza/1.0'},body:'{}'});
    checkoutProbe={httpStatus:probe.response.status,apiAccessConfirmed:probe.response.status===400||probe.response.status===422,validationMessage:probe.data?.message||probe.data?.errors?.[0]?.message||null};
   }
   results.PicPay={configured:true,authenticated:auth.response.ok&&!!auth.data?.access_token,webhookTokenConfigured:!!String(env.PICPAY_WEBHOOK_TOKEN||env.PICPAY_NOTIFICATION_TOKEN||'').trim(),readyForRealCheckout:auth.response.ok&&!!auth.data?.access_token&&!!String(env.PICPAY_WEBHOOK_TOKEN||env.PICPAY_NOTIFICATION_TOKEN||'').trim(),environment:base.includes('ppay.me')?'sandbox':'production',httpStatus:auth.response.status,tokenExpiresInSeconds:auth.data?.expires_in||300,checkoutProbe,error:auth.response.ok?null:(auth.data?.message||auth.data?.error_description||'PicPay recusou as credenciais Checkout.')};
  }catch(error){results.PicPay={configured:true,authenticated:false,error:String(error?.message||'Falha de rede ao consultar PicPay.').slice(0,240)};}
 }else results.PicPay={configured:false,authenticated:false,error:'PICPAY_CLIENT_ID ou PICPAY_CLIENT_SECRET ausente no Cloudflare.'};
 const pagToken=String(env.PAGBANK_TOKEN||'').trim().replace(/^Bearer\s+/i,'').trim();
 if(pagToken){
  const configuredBase=String(env.PAGBANK_API_BASE||'https://api.pagseguro.com').trim().replace(/\/$/,'');
  const bases=[...new Set([configuredBase,'https://api.pagseguro.com','https://sandbox.api.pagseguro.com'])];
  const probes=await Promise.all(bases.map(async base=>{
   try{
    const headers={Authorization:'Bearer '+pagToken,Accept:'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0'};
    const [{response:checkoutResponse,data:checkoutData},{response:keyResponse,data:keyData}]=await Promise.all([
     fetchJson(base+'/checkouts',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}'}),
     fetchJson(base+'/public-keys/webhook',{headers})
    ]);
    const firstError=checkoutData?.error_messages?.[0]||{};
    const errorCode=firstError.error||firstError.code||null;
    const authHeaderRejected=errorCode==='invalid_authorization_header'||checkoutResponse.status===401;
    const allowlistBlocked=errorCode==='allowlist_access_required';
    const credentialAccepted=!authHeaderRejected&&!allowlistBlocked&&(checkoutResponse.status===400||keyResponse.ok);
    const publicKeys=Array.isArray(keyData?.public_keys)?keyData.public_keys:[];
    const hasPublicKey=!!(keyData?.public_key||publicKeys.some(x=>x?.public_key));
    return {base:base.includes('sandbox')?'sandbox':base.includes('api.pagseguro.com')?'production':'custom',authenticated:credentialAccepted,credentialRejected:authHeaderRejected,errorCode,httpStatus:checkoutResponse.status,keyExists:hasPublicKey,keyHttpStatus:keyResponse.status,checkoutProbe:{httpStatus:checkoutResponse.status,apiAccessConfirmed:credentialAccepted&&!allowlistBlocked,allowlistBlocked,errorCode,message:firstError.description||checkoutData?.message||null},error:authHeaderRejected?(firstError.description||'Authorization header inválido.'):allowlistBlocked?'A conta precisa de homologação/liberação para usar o Checkout em produção.':credentialAccepted?null:(firstError.description||keyData?.error_messages?.[0]?.description||checkoutData?.message||'PagBank não confirmou a credencial neste ambiente.')};
   }catch(error){return {base:base.includes('sandbox')?'sandbox':base.includes('api.pagseguro.com')?'production':'custom',authenticated:false,credentialRejected:false,error:String(error?.message||'Falha de rede ao consultar PagBank.').slice(0,240)};}
  }));
  results.PagBank={configured:true,tokenPrefixNormalized:true,environmentChecks:probes,authenticatedInAnyEnvironment:probes.some(x=>x.authenticated)};
 }else results.PagBank={configured:false,authenticated:false,error:'PAGBANK_TOKEN ausente.'};
 return {generatedAt:new Date().toISOString(),chargesCreated:0,providers:results};
}
export async function onRequestGet({request,env}){
 const u=new URL(request.url);if(!['rank','diagnose'].includes(u.searchParams.get('mode')))return json({ok:false,error:'mode=rank or mode=diagnose required'},400);
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'NEON_DATABASE_URL não configurada'},503);
 const auth=await validateSession(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 const sql=neon(env.NEON_DATABASE_URL),user=await applicationUser(sql,auth);if(!user||!canCharge(user))return json({ok:false,error:'FORBIDDEN'},403);
 if(u.searchParams.get('mode')==='diagnose')return json({ok:true,...await providerDiagnostics(env,new URL(request.url).origin)});
 const amount=money(u.searchParams.get('amount')),method=clean(u.searchParams.get('method')||'pix').toLowerCase(),installments=Math.max(1,Math.min(12,Number(u.searchParams.get('installments'))||1));
 if(!(amount>0)||!['pix','debit_card','card'].includes(method))return json({ok:false,error:'amount/method inválido'},400);
 const candidates=method==='debit_card'?[]:method==='pix'?['PagBank','PicPay']:installments>1?['PagBank','Asaas','PicPay']:['PagBank','Asaas','Stripe','PicPay'];
 const ranking=candidates.map(g=>({gateway:g,available:enabled(env,g),...estimate(amount,g,method,installments,env)})).filter(x=>x.available).sort((a,b)=>a.fee_known!==b.fee_known?(a.fee_known?-1:1):(b.net_amount??0)-(a.net_amount??0)).map((x,i)=>({...x,position:i+1}));
 return json({ok:true,method,installments,currency:'BRL',ranking,generated_at:new Date().toISOString()});
}
export async function onRequestPost({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'NEON_DATABASE_URL não configurada'},503);
 const auth=await validateSession(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 let body;try{body=await request.json()}catch{return json({ok:false,error:'INVALID_JSON'},400)}
 if(!body||typeof body!=='object'||Array.isArray(body))return json({ok:false,error:'INVALID_BODY'},400);
 const sql=neon(env.NEON_DATABASE_URL),user=await applicationUser(sql,auth);if(!user||!canCharge(user))return json({ok:false,error:'FORBIDDEN'},403);
 const amount=money(body.amount),gatewayName=clean(body.gateway).toLowerCase(),provider=({pagbank:'PagBank',asaas:'Asaas',stripe:'Stripe',picpay:'PicPay'})[gatewayName];
 const method=clean(body.method||'pix').toLowerCase(),installments=Math.max(1,Math.min(12,Number(body.installments)||1));
 const commandId=clean(body.commandId||body.command_id),idem=clean(request.headers.get('Idempotency-Key')||'EDDU-'+commandId+'-'+gatewayName+'-'+method+'-'+installments);
 if(!(amount>0)||!provider||!['pix','debit_card','card','wallet'].includes(method)||!commandId||idem.length>200)return json({ok:false,error:'Dados de cobrança inválidos'},400);
 if(method==='debit_card')return json({ok:false,error:'Débito online não possui tarifa homologada nem rota de checkout validada.'},400);
 if(!enabled(env,provider))return json({ok:false,error:provider+' não está liberado: verifique a chave e o webhook no Cloudflare e a configuração remota do provedor.'},409);
 if(method==='card'&&![1,12].includes(installments))return json({ok:false,error:'O Smart Gateway só libera parcelamentos com taxa homologada: 1x ou 12x.'},400);
 if(method==='wallet')return json({ok:false,error:'Carteira digital ainda não está habilitada neste fluxo.'},400);
 if(method==='pix'&&!['PagBank','PicPay'].includes(provider))return json({ok:false,error:'PIX online está habilitado neste fluxo somente para PagBank e PicPay; Asaas PIX permanece desativado.'},400);
 const [existing]=await sql`SELECT * FROM public.payments WHERE idempotency_key=${idem} LIMIT 1`;
 if(existing)return json({ok:true,replayed:true,payment:existing,checkoutUrl:existing.metadata?.checkoutUrl||null,qrCode:existing.metadata?.qrCode||null});
 if(!UUID.test(commandId))return json({ok:false,error:'COMMAND_ID_INVALID'},400);
 const [command]=await sql`SELECT c.id,c.client_id,c.professional_id,c.total,c.status,cl.name AS client_name,cl.email AS client_email,cl.phone AS client_phone,cl.cpf AS client_document FROM public.commands c LEFT JOIN public.clients cl ON cl.id=c.client_id WHERE c.id=${commandId} LIMIT 1`;
 if(!command)return json({ok:false,error:'COMMAND_NOT_FOUND'},404);
 if(['paid','closed','cancelled','refunded'].includes(String(command.status).toLowerCase()))return json({ok:false,error:'COMMAND_NOT_PAYABLE'},409);
 if(Math.abs(Number(command.total)-amount)>0.009)return json({ok:false,error:'AMOUNT_MISMATCH'},409);
 const origin=new URL(request.url).origin,reference=gatewayReference(commandId,gatewayName,method,installments),referenceLong=gatewayReferenceLong(commandId,gatewayName,method,installments);
 const customer={name:clean(command.client_name||body.customerName||body.customer?.name||'Cliente ED & DU'),email:validEmail(command.client_email)?clean(command.client_email):clean(body.customerEmail||body.customer?.email),phone:clean(command.client_phone||body.customerPhone||body.customer?.phone),document:clean(command.client_document||body.customerDocument||body.customer?.document),temporary_card_token:clean(body.temporary_card_token)};
 let result;
 try{
  if(provider==='PagBank')result=await createPagBank({env,origin,commandId,amount,method,installments,customer,reference});
  else if(provider==='Stripe'){if(method!=='card'||installments!==1)return json({ok:false,error:'Stripe aceita cartão de crédito em 1x neste fluxo.'},400);result=await createStripe({env,origin,commandId,amount,installments,description:clean(body.description||'Comanda ED & DU'),reference,customer});}
  else if(provider==='Asaas'){if(method==='wallet'||method==='debit_card')return json({ok:false,error:'Forma de pagamento não suportada pelo Asaas neste fluxo.'},400);result=await createAsaas({env,origin,commandId,amount,method,installments,customer,reference});}
  else result=await createPicPay({env,origin,commandId,amount,method,installments,customer,reference});
 }catch(error){console.error('EDDU_GATEWAY_CREATE_ERROR',{provider,error:String(error?.message||error)});return json({ok:false,error:String(error?.message||'Falha ao criar cobrança no gateway')},502);}
 const est=estimate(amount,provider,method,installments,env);
 const metadata={checkoutUrl:result.checkoutUrl||null,qrCode:result.qrCode||null,qrCodeBase64:result.qrCodeBase64||null,reference,referenceLong,providerData:result.providerData||null,feeEstimate:est};
 let rows;
 try{
  rows=await sql.query(`WITH ins AS (
  INSERT INTO public.payments(command_id,client_id,amount,method,gateway,installments,status,external_id,idempotency_key,metadata)
  VALUES ($1,$2,$3,$4,$5,$6,'CHECKOUT_PENDING',$7,$8,$9::jsonb)
  ON CONFLICT(idempotency_key) DO NOTHING RETURNING *
 ), cmd AS (
  UPDATE public.commands c SET status='payment_pending',payment_gateway=$5,payment_installments=$6,
   payment_estimated_fee=COALESCE($10,0),payment_estimated_net=COALESCE($11,0),payment_link=$12,updated_at=now()
  FROM ins WHERE c.id=ins.command_id RETURNING c.id
 ), fin AS (
  INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,metadata,created_by)
  SELECT 'receivable','in',i.command_id,i.client_id,'Cobrança '||i.gateway||' — comanda '||i.command_id,
   i.amount,'pending','service_payment',jsonb_build_object('payment_id',i.id,'idempotency_key',$8,'gateway',i.gateway),$13
  FROM ins i WHERE NOT EXISTS(SELECT 1 FROM public.financial_transactions f WHERE f.metadata->>'payment_id'=i.id::text)
  RETURNING id
 ), notify AS (
  INSERT INTO public.notifications(user_id,type,title,message,metadata)
  SELECT cl.user_id,'payment_request','Nova comanda para pagamento',
   'Uma comanda foi enviada para pagamento no aplicativo ED & DU.',
   jsonb_build_object('command_id',i.command_id::text,'payment_id',i.id::text,'gateway',i.gateway,'checkout_url',i.metadata->>'checkoutUrl')
  FROM ins i JOIN public.clients cl ON cl.id=i.client_id
  WHERE cl.user_id IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.user_id=cl.user_id AND n.metadata->>'payment_id'=i.id::text)
  RETURNING id
 ) SELECT * FROM ins`,[commandId,command.client_id,amount,method==='pix'?'PIX':method==='debit_card'?'DEBIT_CARD':'CREDIT_CARD',provider,installments,result.externalId||null,idem,JSON.stringify(metadata),est.fee_amount,est.net_amount,result.checkoutUrl||null,auth.id]);
 }catch(error){
  console.error('EDDU_PAYMENT_PERSISTENCE_ERROR',{provider,commandId,externalId:result.externalId||null,error:String(error?.message||error)});
  return json({ok:false,code:'CHECKOUT_PERSISTENCE_FAILED',provider,checkoutCreated:true,error:'O gateway criou a sessão, mas o ED & DU não conseguiu registrar o pagamento no Neon. Não conclua o pagamento e não repita a tentativa até verificarmos a conciliação.'},502);
 }
 if(!rows.length){const [replay]=await sql`SELECT * FROM public.payments WHERE idempotency_key=${idem} LIMIT 1`;if(replay)return json({ok:true,replayed:true,payment:replay,checkoutUrl:replay.metadata?.checkoutUrl||null,qrCode:replay.metadata?.qrCode||null});return json({ok:false,error:'IDEMPOTENCY_CONFLICT'},409);}
 return json({ok:true,payment:rows[0],checkoutUrl:result.checkoutUrl||null,qrCode:result.qrCode||null,qrCodeBase64:result.qrCodeBase64||null,provider},201);
}
