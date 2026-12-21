import { settlePayment } from '../_lib/payment-settlement.js';
import { recheckGatewayPayment, settlementDecision } from '../_lib/gateway-recheck.js';

const json=(x,s=200)=>Response.json(x,{status:s,headers:{'Cache-Control':'no-store'}});
const enc=new TextEncoder();

function hex(bytes){return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');}
function b64(bytes){let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s);}
function unb64(value){const bin=atob(value);return Uint8Array.from(bin,c=>c.charCodeAt(0));}
function eq(a,b){if(!a||!b||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;}

async function legacySignature(token,raw){
  const digest=await crypto.subtle.digest('SHA-256',enc.encode(token+'-'+raw));
  return hex(new Uint8Array(digest));
}

function pemFromBase64(base64){
  const normalized=String(base64||'').replace(/\s/g,'');
  if(!normalized)return '';
  return '-----BEGIN PUBLIC KEY-----\n'+normalized.match(/.{1,64}/g).join('\n')+'\n-----END PUBLIC KEY-----';
}

async function verifyEcdsa(raw,signatureHeader,publicKeyBase64){
  if(!signatureHeader||!publicKeyBase64)return false;
  const signatures=String(signatureHeader).split(',').map(x=>x.trim()).filter(Boolean);
  const cleanKey=String(publicKeyBase64).replace(/-----(BEGIN|END) PUBLIC KEY-----/g,'').replace(/\s/g,'');
  const key=await crypto.subtle.importKey('spki',unb64(cleanKey),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const data=enc.encode(raw);
  for(const signature of signatures){
    try{
      const ok=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,unb64(signature),data);
      if(ok)return true;
    }catch{}
  }
  return false;
}

async function resolvePublicKey(env){
  if(env.PAGBANK_WEBHOOK_PUBLIC_KEY)return String(env.PAGBANK_WEBHOOK_PUBLIC_KEY);
  if(!env.PAGBANK_TOKEN)return '';
  const base=String(env.PAGBANK_API_BASE||'https://sandbox.api.pagseguro.com').replace(/\/$/,'');
  try{
    const r=await fetch(base+'/public-keys?type=webhook',{headers:{Authorization:'Bearer '+env.PAGBANK_TOKEN,Accept:'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0'}});
    const data=await r.json().catch(()=>({}));
    const list=Array.isArray(data?.public_keys)?data.public_keys:Array.isArray(data)?data:[];
    return String(data?.public_key||list[0]?.public_key||'');
  }catch{return '';}
}

async function verifyWebhook(raw,request,env){
  const modern=request.headers.get('x-payload-signature')||'';
  if(modern){
    const publicKey=await resolvePublicKey(env);
    if(!publicKey)return false;
    return verifyEcdsa(raw,modern,publicKey);
  }
  const legacy=request.headers.get('x-authenticity-token')||'';
  if(legacy&&env.PAGBANK_TOKEN){
    return eq(await legacySignature(env.PAGBANK_TOKEN,raw),legacy.toLowerCase());
  }
  return false;
}

export async function onRequestPost({request,env}){
  if(!env.NEON_DATABASE_URL)return json({ok:false,error:'NEON_DATABASE_URL não configurada'},503);
  const raw=await request.text();
  if(!(await verifyWebhook(raw,request,env)))return json({ok:false,error:'Assinatura PagBank inválida ou ausente'},401);
  let p;try{p=JSON.parse(raw)}catch{return json({ok:false,error:'JSON inválido'},400)};

  const checkoutId=String(p?.id||'');
  const charge=p?.charges?.[0]||{};
  const externalId=String(charge?.id||checkoutId);
  const reference=String(p?.reference_id||charge?.reference_id||'');
  const status=String(charge?.status||p?.status||'').toUpperCase();
  const paid=status==='PAID';
  // P0 (§5): valor pago pelo gateway, em centavos no payload do PagBank.
  const paidAmountCents=Number(charge?.amount?.value);
  const paidAmount=Number.isFinite(paidAmountCents)?paidAmountCents/100:undefined;

  const recheck=paid?await recheckGatewayPayment(env,'PagBank',{checkoutId,chargeId:charge?.id}):null;
  const decision=settlementDecision(paid,recheck);
  const result=await settlePayment({env,provider:'PagBank',eventId:String(p?.id||reference||externalId)+'-'+status,eventType:status,payload:p,externalIds:[externalId,checkoutId].filter(Boolean),reference,paid:decision.paid,paidAmount:decision.paidAmount,status:decision.status||status||'PENDING'});
  return json({ok:true,paid:decision.paid,verification:decision.verification,...result});
}
