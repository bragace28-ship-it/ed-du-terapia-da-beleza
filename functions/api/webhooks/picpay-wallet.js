import { neon } from '@neondatabase/serverless';
import { settlePayment } from '../_lib/payment-settlement.js';
const json=(x,s=200)=>Response.json(x,{status:s,headers:{'Cache-Control':'no-store'}});
const equal=(a,b)=>{if(!a||!b||a.length!==b.length)return false;let v=0;for(let i=0;i<a.length;i++)v|=a.charCodeAt(i)^b.charCodeAt(i);return v===0};
async function accessToken(env,base){
 const id=String(env.PICPAY_WALLET_CLIENT_ID||'').trim(),secret=String(env.PICPAY_WALLET_CLIENT_SECRET||'').trim();
 if(!id||!secret)throw new Error('PicPay Carteira E-commerce sem credenciais.');
 const r=await fetch(base+'/oauth2/token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({grant_type:'client_credentials',client_id:id,client_secret:secret})});
 const data=await r.json().catch(()=>({}));
 if(!r.ok||!data.access_token)throw new Error('Não foi possível autenticar a consulta de status PicPay.');
 return data.access_token;
}
export async function onRequestPost({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const expected=String(env.PICPAY_WALLET_WEBHOOK_TOKEN||env.PICPAY_WALLET_X_SELLER_TOKEN||'').trim();
 if(!expected)return json({ok:false,error:'PICPAY_WALLET_WEBHOOK_TOKEN_NOT_CONFIGURED'},503);
 const supplied=String(request.headers.get('x-seller-token')||'').trim();
 if(!equal(supplied,expected))return json({ok:false,error:'INVALID_PICPAY_WALLET_SELLER_TOKEN'},401);
 const callback=await request.json().catch(()=>null);
 const referenceId=String(callback?.referenceId||'').trim();
 if(!referenceId)return json({ok:false,error:'REFERENCE_ID_REQUIRED'},400);
 try{
  const base=String(env.PICPAY_WALLET_API_BASE||'https://api.picpay.com/ecommerce/v2').trim().replace(/\/$/,'');
  const token=await accessToken(env,base.replace(/\/ecommerce\/v2$/,''));
  const r=await fetch(base+'/payments/'+encodeURIComponent(referenceId)+'/status',{headers:{Accept:'application/json',Authorization:'Bearer '+token}});
  const statusData=await r.json().catch(()=>({}));
  if(!r.ok)return json({ok:false,error:'PICPAY_STATUS_LOOKUP_FAILED',providerStatus:r.status},502);
  const status=String(statusData?.status||'').toLowerCase();
  const paidAmount=Number(statusData?.summary?.paid);
  const totalRefunded=Number(statusData?.summary?.refunded||0);
  const sql=neon(env.NEON_DATABASE_URL);
  const rows=await sql`SELECT id,amount,COALESCE((metadata->>'refundedAmount')::numeric,0) AS recorded_refund FROM public.payments WHERE gateway='PicPay' AND external_id=${referenceId} LIMIT 1`;
  if(!rows.length)return json({ok:true,matched:0,referenceId});
  const previousRefund=Number(rows[0].recorded_refund||0);
  let refundDelta=Math.max(0,Math.round((totalRefunded-previousRefund)*100)/100);
  const isFullRefund=status==='refunded'||totalRefunded>=Number(rows[0].amount)-0.01;
  if(isFullRefund&&refundDelta<=0)refundDelta=Math.max(0,Math.round((Number(rows[0].amount)-previousRefund)*100)/100);
  const hasRefund=totalRefunded>0||refundDelta>0||isFullRefund;
  const isChargeback=status==='chargeback';
  const isPaid=status==='paid'&&!hasRefund;
  const normalizedStatus=isFullRefund?'REFUNDED':hasRefund?'PARTIALLY_REFUNDED':isChargeback?'CHARGEBACK':status.toUpperCase()||'PENDING';
  const result=await settlePayment({
   env,provider:'PicPay',eventId:[referenceId,statusData?.status,totalRefunded,paidAmount].join(':').slice(0,240),
   eventType:'WALLET_STATUS_CONFIRMED',payload:{callback,status:statusData},
   externalIds:[referenceId],reference:referenceId,
   paid:isPaid,paidAmount:isPaid&&Number.isFinite(paidAmount)?paidAmount:null,
   refundAmount:refundDelta>0?refundDelta:null,status:normalizedStatus
  });
  return json({ok:true,referenceId,status:normalizedStatus,...result});
 }catch(error){
  console.error('PICPAY_WALLET_WEBHOOK_ERROR',String(error?.message||error));
  return json({ok:false,error:'PICPAY_WALLET_STATUS_CONFIRMATION_FAILED'},502);
 }
}
