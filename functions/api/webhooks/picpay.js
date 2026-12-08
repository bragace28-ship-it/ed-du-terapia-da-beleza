import { settlePayment } from '../_lib/payment-settlement.js';

/* PicPay — notificação de mudança de status (API gateway /v1/charge).
   Doc oficial (developers-business.picpay.com, Manage notifications):
   - NÃO existe "chave de webhook". O callback é autenticado pelo header
     `x-seller-token` — token único gerado pelo PicPay para o vendedor
     (Painel Lojista > Integrações > Gerar credenciais). O valor vai na
     variável PICPAY_WEBHOOK_TOKEN (nome histórico; o conteúdo é o
     x-seller-token, não uma chave nova). Sem ele, o handler responde 503.
   - A URL de notificação é configurada no painel do lojista (a API gateway
     não aceita callbackUrl na criação) e deve apontar para este endpoint.
   - Por segurança o payload NÃO traz o status novo: o app reconsulta o
     status oficial por merchantChargeId (GET /v1/charge/:merchantChargeId)
     e só então liquida. O status do payload nunca decide o pagamento.
   - Cartão PicPay continua fora do escopo (exige temporaryCardToken do SDK
     de checkout transparente). Só Pix passa por este webhook.
   - PENDENTE (fora desta frente): a liquidação não confere valor pago ×
     valor cobrado (P0, relatório §5) — o valor oficial da cobrança fica
     guardado no payload para o conserto do P0. */

const json=(x,s=200)=>Response.json(x,{status:s});
const eq=(a,b)=>{if(!a||!b||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0};
const clean=v=>String(v??'').trim();

async function picpayAccessToken(env){
 const id=env.PICPAY_CLIENT_ID,secret=env.PICPAY_CLIENT_SECRET;
 if(!id||!secret)return null;
 const base=String(env.PICPAY_API_BASE||'https://ecommerce-api.svcp.picpay.com').replace(/\/$/,'');
 const r=await fetch(base+'/oauth2/token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0'},body:JSON.stringify({grant_type:'client_credentials',client_id:id,client_secret:secret})});
 const data=await r.json().catch(()=>({}));
 if(!r.ok||!data?.access_token)return null;
 return {token:data.access_token,base};
}

async function fetchChargeStatus(env,merchantChargeId){
 const auth=await picpayAccessToken(env);
 if(!auth)return {ok:false,error:'PicPay não configurado no servidor (client_id/client_secret).'};
 const r=await fetch(auth.base+'/v1/charge/'+encodeURIComponent(merchantChargeId),{method:'GET',headers:{Accept:'application/json','User-Agent':'EDDU-Terapia-da-Beleza/1.0',Authorization:'Bearer '+auth.token}});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)return {ok:false,error:'PicPay recusou a consulta de status ('+r.status+').'};
 return {ok:true,charge:data};
}

export async function onRequestPost({request,env}){
 const expected=env.PICPAY_WEBHOOK_TOKEN||env.PICPAY_NOTIFICATION_TOKEN;
 if(!expected)return json({ok:false,error:'PICPAY_WEBHOOK_TOKEN não configurado — defina com o x-seller-token do PicPay (Painel Lojista > Integrações > Gerar credenciais).'},503);
 const got=(request.headers.get('x-seller-token')||'').trim()||String(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'').trim();
 if(!eq(got,expected))return json({ok:false,error:'Assinatura PicPay inválida'},401);
 const e=await request.json().catch(()=>null);
 if(!e)return json({ok:false,error:'JSON inválido'},400);
 const d=e?.data||e;
 const tx=Array.isArray(d?.transactions)?(d.transactions[0]||{}):d?.transaction||{};
 const merchant=clean(d?.merchantChargeId||d?.referenceId||d?.charge?.merchantChargeId||d?.charge?.referenceId||e?.merchantChargeId||e?.referenceId||'');
 if(!merchant)return json({ok:false,error:'Notificação sem merchantChargeId/referenceId.'},400);
 const notifiedStatus=String(d?.status||tx?.status||tx?.transactionStatus||'').toUpperCase();
 // Status oficial: reconsulta por merchantChargeId; o payload nunca decide.
 const verified=await fetchChargeStatus(env,merchant).catch(error=>({ok:false,error:String(error?.message||error)}));
 const charge=verified.ok?verified.charge:null;
 const authoritativeStatus=String(charge?.chargeStatus||(Array.isArray(charge?.transactions)?charge.transactions[0]?.transactionStatus:'')||'').toUpperCase();
 const paid=verified.ok&&authoritativeStatus==='PAID';
 const status=verified.ok?(authoritativeStatus||'PENDING'):(notifiedStatus||'PENDING');
 const result=await settlePayment({env,provider:'PicPay',eventId:e?.id||merchant+'-'+status,eventType:status,payload:{notification:e,statusVerified:verified.ok,statusVerificationError:verified.ok?null:(verified.error||'Falha na reconsulta'),charge},externalIds:[merchant,d?.id,tx?.transactionId,charge?.id].filter(Boolean),reference:merchant,paid,status:paid?'PAID':status});
 return json({ok:true,paid,statusVerified:verified.ok,statusVerificationError:verified.ok?null:(verified.error||'Falha na reconsulta'),notifiedStatus:notifiedStatus||null,authoritativeStatus:verified.ok?authoritativeStatus:null,...result});
}
