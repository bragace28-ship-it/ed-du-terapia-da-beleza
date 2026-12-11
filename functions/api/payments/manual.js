import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';
const json=(x,s=200)=>Response.json(x,{status:s,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
const money=v=>Math.round(Number(v||0)*100)/100;
async function authorized(request,env){
 const auth=await getNeonAuthUser(request,env);if(!auth)return {error:json({ok:false,error:'UNAUTHORIZED'},401)};
 const sql=neon(env.NEON_DATABASE_URL);
 const rows=await sql`SELECT id,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} LIMIT 1`;
 const u=rows[0];if(!u||!['active','ativo'].includes(String(u.status||'').toLowerCase()))return {error:json({ok:false,error:'FORBIDDEN'},403)};
 const p=u.permissions,role=String(u.role||'').toLowerCase();
 const allowed=['admin','owner','super_admin','administrator'].includes(role)||(Array.isArray(p)?p.includes('*')||p.includes('commands')||p.includes('finance'):!!(p&&typeof p==='object'&&(p['*']||p.commands||p.finance)));
 if(!allowed)return {error:json({ok:false,error:'FORBIDDEN'},403)};
 return {auth,sql};
}
export async function onRequestPost({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const ctx=await authorized(request,env);if(ctx.error)return ctx.error;
 let body;try{body=await request.json()}catch{return json({ok:false,error:'INVALID_JSON'},400)}
 const {auth,sql}=ctx,action=String(body.action||'');
 const commandId=String(body.commandId||'');
 if(!/^[0-9a-f-]{36}$/i.test(commandId))return json({ok:false,error:'COMMAND_ID_INVALID'},400);
 if(action==='create_link'){
  const link=String(body.link||'').trim(),idem=String(request.headers.get('Idempotency-Key')||'').trim();
  if(!/^https:\/\//i.test(link))return json({ok:false,error:'LINK_HTTPS_REQUIRED'},400);
  if(!idem||idem.length>200)return json({ok:false,error:'IDEMPOTENCY_KEY_REQUIRED'},400);
  const [cmd]=await sql`SELECT id,client_id,total,status FROM public.commands WHERE id=${commandId} LIMIT 1`;
  if(!cmd)return json({ok:false,error:'COMMAND_NOT_FOUND'},404);
  if(['paid','closed','cancelled','refunded'].includes(String(cmd.status).toLowerCase()))return json({ok:false,error:'COMMAND_NOT_PAYABLE'},409);
  const [existing]=await sql`SELECT * FROM public.payments WHERE idempotency_key=${idem} LIMIT 1`;
  if(existing){
   if(!['AWAITING_MANUAL_CONFIRMATION','PENDING'].includes(String(existing.status).toUpperCase()))return json({ok:true,replayed:true,payment:existing,checkoutUrl:existing.metadata?.manualLink||null});
   const metadata={...(existing.metadata||{}),manualLink:link,manualProvider:'Nubank',manualStatus:'AWAITING_CONFIRMATION',linkUpdatedAt:new Date().toISOString(),updatedBy:auth.id};
   const [updated]=await sql`UPDATE public.payments SET metadata=${JSON.stringify(metadata)}::jsonb,updated_at=now() WHERE id=${existing.id} AND upper(status) IN ('AWAITING_MANUAL_CONFIRMATION','PENDING') RETURNING *`;
   await sql`UPDATE public.commands SET payment_link=${link},updated_at=now() WHERE id=${commandId} AND status='payment_pending'`;
   await sql`UPDATE public.notifications SET metadata=COALESCE(metadata,'{}'::jsonb)||jsonb_build_object('checkout_url',${link},'link_updated_at',now()) WHERE metadata->>'payment_id'=${String(existing.id)}`;
   return json({ok:true,replayed:true,payment:updated||existing,checkoutUrl:link,status:'AWAITING_MANUAL_CONFIRMATION'});
  }
  const metadata={manualLink:link,manualProvider:'Nubank',manualStatus:'AWAITING_CONFIRMATION',createdBy:auth.id,createdAt:new Date().toISOString()};
  const rows=await sql.query(`
   WITH ins AS (
    INSERT INTO public.payments(command_id,client_id,amount,method,gateway,installments,status,idempotency_key,metadata)
    VALUES($1,$2,$3,'MANUAL_LINK','Nubank',1,'AWAITING_MANUAL_CONFIRMATION',$4,$5::jsonb) RETURNING *
   ), cmd AS (
    UPDATE public.commands c SET status='payment_pending',payment_gateway='Nubank',payment_link=$6,updated_at=now()
    FROM ins i WHERE c.id=i.command_id RETURNING c.id
   ), fin AS (
    INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,metadata,created_by)
    SELECT 'receivable','in',i.command_id,i.client_id,'Link Nubank — comanda '||i.command_id,i.amount,'pending','service_payment',jsonb_build_object('payment_id',i.id,'gateway','Nubank','manual',true),$7
    FROM ins i RETURNING id
   ), note AS (
    INSERT INTO public.notifications(user_id,type,title,message,metadata)
    SELECT cl.user_id,'payment_request','Pagamento disponível','Sua comanda está disponível para pagamento pelo link Nubank.',
      jsonb_build_object('command_id',i.command_id::text,'payment_id',i.id::text,'gateway','Nubank','checkout_url',$6)
    FROM ins i JOIN public.clients cl ON cl.id=i.client_id WHERE cl.user_id IS NOT NULL RETURNING id
   ) SELECT * FROM ins
  `,[commandId,cmd.client_id,Number(cmd.total),idem,JSON.stringify(metadata),link,auth.id]);
  return json({ok:true,payment:rows[0],checkoutUrl:link,status:'AWAITING_MANUAL_CONFIRMATION'},201);
 }
 if(action==='confirm_receipt'){
  const gross=money(body.grossAmount),net=money(body.netAmount),receivedAt=body.receivedAt?new Date(body.receivedAt):new Date();
  const paymentId=String(body.paymentId||'');
  if(!paymentId||!(gross>0)||!(net>0)||net>gross||!Number.isFinite(receivedAt.getTime()))return json({ok:false,error:'RECEIPT_DATA_INVALID'},400);
  const [pay]=await sql`SELECT p.*,c.total AS command_total FROM public.payments p JOIN public.commands c ON c.id=p.command_id WHERE p.id=${paymentId} AND p.command_id=${commandId} AND p.gateway='Nubank' LIMIT 1`;
  if(!pay)return json({ok:false,error:'PAYMENT_NOT_FOUND'},404);
  if(!['AWAITING_MANUAL_CONFIRMATION','PENDING'].includes(String(pay.status).toUpperCase()))return json({ok:false,error:'PAYMENT_NOT_AWAITING_CONFIRMATION'},409);
  if(Math.abs(Number(pay.amount)-gross)>0.01||Math.abs(Number(pay.command_total)-gross)>0.01)return json({ok:false,error:'GROSS_AMOUNT_MISMATCH'},409);
  const fee=money(gross-net),meta={manualStatus:'CONFIRMED_MANUALLY',grossAmount:gross,netAmount:net,feeAmount:fee,receivedAt:receivedAt.toISOString(),confirmedBy:auth.id,confirmedAt:new Date().toISOString(),modality:String(body.modality||'Nubank link').slice(0,60),note:String(body.note||'').slice(0,500)};
  const result=await sql.query(`
   WITH pay AS (
    UPDATE public.payments SET status='PAID_MANUAL',paid_at=$3,metadata=COALESCE(metadata,'{}'::jsonb)||$4::jsonb,updated_at=now()
    WHERE id=$1 AND command_id=$2 AND upper(status) IN ('AWAITING_MANUAL_CONFIRMATION','PENDING') RETURNING *
   ), fin AS (
    UPDATE public.financial_transactions f SET amount=$5,status='paid',paid_at=$3,metadata=COALESCE(f.metadata,'{}'::jsonb)||$4::jsonb,updated_at=now()
    FROM pay p WHERE f.metadata->>'payment_id'=p.id::text RETURNING f.id
   ), fee AS (
    INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,paid_at,metadata,created_by)
    SELECT 'fee','out',p.command_id,p.client_id,'Taxa de recebimento Nubank — comanda '||p.command_id,$6,'paid','gateway_fee',$3,$4::jsonb||jsonb_build_object('payment_id',p.id,'gateway','Nubank'),$8
    FROM pay p WHERE $6>0 AND NOT EXISTS(SELECT 1 FROM public.financial_transactions old WHERE old.metadata->>'payment_id'=p.id::text AND old.category='gateway_fee')
    RETURNING id
   ), cmd AS (
    UPDATE public.commands c SET status='paid',closed_at=COALESCE(c.closed_at,$3),updated_at=now()
    FROM pay p WHERE c.id=p.command_id AND p.amount=c.total RETURNING c.id,c.professional_id,c.total
   ), comm AS (
    INSERT INTO public.commissions(professional_id,command_id,base_amount,commission_rate,commission_amount,status)
    SELECT x.professional_id,x.command_id,x.base_amount,x.rate,round((x.base_amount*x.rate/100)::numeric,2),'Pendente'
    FROM (
     SELECT COALESCE(ci.professional_id,c.professional_id) AS professional_id,ci.command_id,
      sum(COALESCE(ci.total,ci.quantity*ci.unit_price)) AS base_amount,
      COALESCE(NULLIF(max(ci.commission_percent),0),max(pr.commission_rate),0) AS rate
     FROM public.command_items ci JOIN cmd c ON c.id=ci.command_id
     LEFT JOIN public.professionals pr ON pr.id=COALESCE(ci.professional_id,c.professional_id)
     WHERE COALESCE(ci.professional_id,c.professional_id) IS NOT NULL
     GROUP BY COALESCE(ci.professional_id,c.professional_id),ci.command_id
    ) x
    WHERE x.rate>0 AND NOT EXISTS(SELECT 1 FROM public.commissions old WHERE old.command_id=x.command_id AND old.professional_id=x.professional_id)
    RETURNING id
   ) SELECT (SELECT count(*)::int FROM pay) AS payments_updated,(SELECT count(*)::int FROM fin) AS financial_rows_updated,(SELECT count(*)::int FROM fee) AS fee_rows_created,(SELECT count(*)::int FROM cmd) AS commands_paid,(SELECT count(*)::int FROM comm) AS commissions_created
  `,[paymentId,commandId,receivedAt.toISOString(),JSON.stringify(meta),gross,fee,auth.id]);
  if(!result[0]?.payments_updated)return json({ok:false,error:'RECEIPT_CONFIRMATION_CONFLICT'},409);
  return json({ok:true,...result[0],grossAmount:gross,netAmount:net,feeAmount:fee,confirmedAt:meta.confirmedAt});
 }
 return json({ok:false,error:'ACTION_INVALID'},400);
}
