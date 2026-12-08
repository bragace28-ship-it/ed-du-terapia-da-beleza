import { settlePayment } from '../_lib/payment-settlement.js';
const json=(x,s=200)=>Response.json(x,{status:s});
const eq=(a,b)=>{if(!a||!b||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0};
export async function onRequestPost({request,env}){
 const expected=String(env.PICPAY_LINK_WEBHOOK_TOKEN||env.PICPAY_WEBHOOK_TOKEN||'').trim();
 if(!expected)return json({ok:false,error:'PICPAY_LINK_WEBHOOK_TOKEN não configurado'},503);
 const rawAuth=String(request.headers.get('authorization')||'').trim();
 const got=rawAuth.toLowerCase().startsWith('bearer ')?rawAuth.slice(7).trim():rawAuth;
 if(!eq(got,expected))return json({ok:false,error:'Autorização do webhook PicPay Link inválida'},401);
 const event=await request.json().catch(()=>null);
 if(!event)return json({ok:false,error:'JSON inválido'},400);
 const eventType=String(request.headers.get('event_type')||request.headers.get('event-type')||'').trim();
 if(eventType!=='TransactionPaymentMessage')return json({ok:false,error:'Evento PicPay Link não reconhecido'},400);
 const tx=event?.data?.transaction||{},charge=event?.data?.charge||{};
 const status=String(tx.status||'').toUpperCase();
 const paid=status==='PAYED';
 const refunded=['REFUNDED','PARTREFUNDED'].includes(status);
 const amount=Number.isFinite(Number(tx.amount))?Number(tx.amount)/100:null;
 const result=await settlePayment({
  env,provider:'PicPay',eventId:String(tx.id||charge.paymentLinkId||event.eventDate||crypto.randomUUID()),
  eventType:String(event.type||eventType),payload:event,
  externalIds:[charge.paymentLinkId,tx.id].filter(Boolean),
  reference:String(charge.paymentLinkId||''),
  paid,paidAmount:paid?amount:null,refundAmount:refunded?amount:null,
  status:paid?'PAID':refunded?(status==='REFUNDED'?'REFUNDED':'PARTIALLY_REFUNDED'):status||'PENDING'
 });
 return json({ok:true,paid,status,...result});
}