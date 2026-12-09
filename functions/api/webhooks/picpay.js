import { settlePayment } from '../_lib/payment-settlement.js';

const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const clean=value=>String(value??'').trim();
function constantTimeEqual(a,b){
 if(!a||!b||a.length!==b.length)return false;
 let difference=0;
 for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);
 return difference===0;
}

export async function onRequestPost({request,env}){
 const expected=clean(env.PICPAY_WEBHOOK_TOKEN||env.PICPAY_NOTIFICATION_TOKEN);
 if(!expected)return json({ok:false,error:'PICPAY_WEBHOOK_TOKEN não configurado no Cloudflare.'},503);
 const authorization=clean(request.headers.get('authorization')).replace(/^Bearer\s+/i,'');
 const received=clean(request.headers.get('x-seller-token'))||authorization;
 if(!constantTimeEqual(received,expected))return json({ok:false,error:'Token de notificação PicPay inválido.'},401);

 const event=await request.json().catch(()=>null);
 if(!event||typeof event!=='object'||Array.isArray(event))return json({ok:false,error:'JSON inválido.'},400);
 const eventType=clean(request.headers.get('event_type')||request.headers.get('event-type')||event.event_type||event.eventType);
 if(eventType.toLowerCase()==='challenge3dsupdatemessage'||String(event.type||'').toUpperCase()==='THREE_DS_CHALLENGE'){
  return json({ok:true,ignored:true,reason:'3DS challenge notification is not a settled payment.'});
 }

 const data=event.data&&typeof event.data==='object'?event.data:event;
 const transaction=Array.isArray(data.transactions)?(data.transactions[0]||{}):(data.transaction||{});
 const merchantChargeId=clean(data.merchantChargeId||data.merchant_charge_id||event.merchantChargeId);
 if(!merchantChargeId)return json({ok:false,error:'Notificação PicPay sem merchantChargeId.'},400);

 const status=clean(transaction.status||transaction.transactionStatus||data.status).toUpperCase();
 const paid=['PAID','PAYED','CAPTURED'].includes(status);
 const amountCents=transaction.amount??data.amount;
 const parsedCents=amountCents===null||amountCents===undefined||String(amountCents).trim()===''?NaN:Number(amountCents);
 if(paid&&(!Number.isFinite(parsedCents)||parsedCents<=0)){
  return json({ok:false,error:'Notificação de pagamento aprovado sem valor válido; baixa financeira bloqueada.'},422);
 }
 const paidAmount=Number.isFinite(parsedCents)&&parsedCents>0?Math.round(parsedCents)/100:null;
 const transactionId=clean(transaction.transactionId||transaction.id);
 const eventIdentity=[merchantChargeId,eventType||'TransactionUpdateMessage',status||'UNKNOWN',transactionId,clean(transaction.updatedAt||event.eventDate)].filter(Boolean).join(':').slice(0,240);
 const result=await settlePayment({
  env,
  provider:'PicPay',
  eventId:eventIdentity||crypto.randomUUID(),
  eventType:eventType||status||'TransactionUpdateMessage',
  payload:event,
  externalIds:[merchantChargeId,data.id,event.id,transactionId].map(clean).filter(Boolean),
  reference:merchantChargeId,
  paid,
  paidAmount,
  status:paid?'PAID':status||'PENDING'
 });
 return json({ok:true,paid,...result});
}
