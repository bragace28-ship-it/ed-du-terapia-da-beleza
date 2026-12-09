import { settlePayment } from '../_lib/payment-settlement.js';

const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const encoder=new TextEncoder();
function hex(bytes){return [...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');}
function constantTimeEqual(a,b){if(!a||!b||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}

async function verify(raw,header,secret){
 const parts=String(header||'').split(',');
 const timestamp=parts.find(x=>x.startsWith('t='))?.slice(2);
 const signatures=parts.filter(x=>x.startsWith('v1=')).map(x=>x.slice(3));
 if(!timestamp||!signatures.length||Math.abs(Date.now()/1000-Number(timestamp))>300)return false;
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(timestamp+'.'+raw))));
 return signatures.some(value=>constantTimeEqual(value,signature));
}

export async function onRequestPost({request,env}){
 const secret=String(env.STRIPE_WEBHOOK_SECRET||'').trim();
 if(!secret)return json({ok:false,error:'STRIPE_WEBHOOK_SECRET não configurado'},503);
 const raw=await request.text();
 if(!(await verify(raw,request.headers.get('stripe-signature'),secret)))return json({ok:false,error:'Assinatura Stripe inválida'},400);
 let event;
 try{event=JSON.parse(raw)}catch{return json({ok:false,error:'JSON inválido'},400)}
 const session=event?.data?.object;
 const eventType=String(event?.type||'');
 const supported=['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired'];
 if(!supported.includes(eventType))return json({received:true,ignored:true});
 if(!session?.id)return json({ok:false,error:'Checkout Session sem identificador'},400);

 if(eventType==='checkout.session.completed'&&session.payment_status!=='paid'){
  return json({received:true,pending:true,eventType});
 }
 const paid=['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(eventType)&&session.payment_status==='paid';
 const paidAmount=paid&&Number.isFinite(Number(session.amount_total))?Number(session.amount_total)/100:null;
 if(paid&&!(paidAmount>0))return json({ok:false,error:'Pagamento Stripe sem amount_total válido; baixa bloqueada.'},422);
 const status=paid?'PAID':eventType==='checkout.session.expired'?'EXPIRED':'FAILED';
 const result=await settlePayment({
  env,
  provider:'Stripe',
  eventId:String(event.id||session.id+'-'+eventType),
  eventType,
  payload:event,
  externalIds:[session.id],
  reference:String(session.client_reference_id||session.metadata?.command_id||''),
  paid,
  paidAmount,
  status
 });
 return json({received:true,settled:paid,status,...result});
}
