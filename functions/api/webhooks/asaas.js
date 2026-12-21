import { settlePayment } from '../_lib/payment-settlement.js';
import { recheckGatewayPayment, settlementDecision } from '../_lib/gateway-recheck.js';

export async function onRequestPost({request,env}) {
  if(!env.NEON_DATABASE_URL) return Response.json({ok:false,error:'NEON_DATABASE_URL not configured'},{status:503});
  const token=request.headers.get('asaas-access-token')||'';
  if(!env.ASAAS_WEBHOOK_TOKEN || token!==env.ASAAS_WEBHOOK_TOKEN) return Response.json({ok:false,error:'Unauthorized'},{status:401});
  const event=await request.json().catch(()=>null);
  if(!event?.event) return Response.json({ok:true,ignored:true});
  const p=event.payment||{},checkout=event.checkout||{};
  const providerStatus=String(p.status||checkout.status||event.event).toUpperCase();
  const paid=['RECEIVED','CONFIRMED','CHECKOUT_PAID','PAID'].includes(providerStatus)||event.event==='PAYMENT_RECEIVED'||event.event==='PAYMENT_CONFIRMED';
  const external=[p.id,checkout.id].filter(Boolean).map(String);
  // P0 (§5): valor pago pelo gateway, em R$ — checkout.value ou soma dos itens.
  const asaasItemSum=Array.isArray(checkout?.items)?checkout.items.reduce((s,i)=>s+(Number(i?.value)||0),0):0;
  const paidAmountRaw=[checkout?.value,p?.value,asaasItemSum||undefined].find(v=>Number.isFinite(Number(v))&&Number(v)>0);
  const paidAmount=paidAmountRaw===undefined?undefined:Number(paidAmountRaw);
  const recheck=paid?await recheckGatewayPayment(env,'Asaas',{paymentId:p.id,checkoutId:checkout.id}):null;
  const decision=settlementDecision(paid,recheck);
  const result=await settlePayment({env,provider:'Asaas',eventId:event.id||event.event+'-'+(p.id||checkout.id||''),eventType:event.event,payload:event,externalIds:external,reference:p.externalReference||checkout.externalReference||'',paid:decision.paid,paidAmount:decision.paidAmount,status:decision.status||providerStatus});
  return Response.json({ok:true,paid:decision.paid,verification:decision.verification,...result});
}
