import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';

const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
const money=value=>Math.round(Number(value||0)*100)/100;
const clean=value=>String(value??'').trim();
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorize(request,env){
 const auth=await getNeonAuthUser(request,env);
 if(!auth)return {response:json({ok:false,error:'UNAUTHORIZED'},401)};
 const sql=neon(env.NEON_DATABASE_URL);
 const email=String(auth.email||'').trim().toLowerCase();
 const rows=await sql`SELECT id,auth_user_id,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} OR (email IS NOT NULL AND lower(email)=${email}) ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
 if(rows.length!==1)return {response:json({ok:false,error:'FORBIDDEN'},403)};
 let user=rows[0];
 if(!['active','ativo'].includes(String(user.status||'').toLowerCase())||(user.auth_user_id&&String(user.auth_user_id)!==String(auth.id)))return {response:json({ok:false,error:'FORBIDDEN'},403)};
 if(!user.auth_user_id){
  const linked=await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now() WHERE id=${user.id} AND auth_user_id IS NULL RETURNING id,auth_user_id,role,status,permissions`;
  if(linked.length!==1)return {response:json({ok:false,error:'FORBIDDEN'},403)};
  user=linked[0];
 }
 const role=String(user.role||'').toLowerCase(),permissions=user.permissions;
 const allowed=['admin','owner','super_admin','administrator'].includes(role)||
  (Array.isArray(permissions)?permissions.includes('*')||permissions.includes('commands')||permissions.includes('finance')||permissions.includes('commands.create')||permissions.includes('finance.create'):
   !!(permissions&&typeof permissions==='object'&&(permissions['*']===true||permissions.commands===true||permissions.finance===true||permissions['commands.create']===true||permissions['finance.create']===true)));
 if(!allowed)return {response:json({ok:false,error:'FORBIDDEN'},403)};
 return {auth,sql};
}

export async function onRequestPost({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'NEON_DATABASE_URL não configurada'},503);
 const ctx=await authorize(request,env);
 if(ctx.response)return ctx.response;
 let body;
 try{body=await request.json()}catch{return json({ok:false,error:'INVALID_JSON'},400)}
 if(!body||typeof body!=='object'||Array.isArray(body))return json({ok:false,error:'INVALID_BODY'},400);
 const {auth,sql}=ctx;
 const action=clean(body.action);
 const commandId=clean(body.commandId||body.command_id);
 if(!UUID.test(commandId))return json({ok:false,error:'COMMAND_ID_INVALID'},400);
 const [command]=await sql`SELECT id,client_id,professional_id,total,status FROM public.commands WHERE id=${commandId} LIMIT 1`;
 if(!command)return json({ok:false,error:'COMMAND_NOT_FOUND'},404);
 if(['paid','closed','cancelled','refunded'].includes(String(command.status).toLowerCase()))return json({ok:false,error:'COMMAND_NOT_PAYABLE'},409);
 const now=new Date().toISOString();

 if(action==='create_link'||action==='create_tap'){
  const mode=action==='create_link'?'MANUAL_LINK':'TAP_TO_PAY';
  const installments=Math.max(1,Math.min(12,Number(body.installments)||1));
  let link=null;
  if(action==='create_link'){
   link=clean(body.link);
   let parsed;
   try{parsed=new URL(link)}catch{return json({ok:false,error:'LINK_INVALID'},400)}
   if(parsed.protocol!=='https:'||parsed.username||parsed.password||link.length>2000)return json({ok:false,error:'LINK_HTTPS_REQUIRED'},400);
  }
  const idem='EDDU-NUBANK-'+commandId;
  const [pending]=await sql`
   SELECT id,gateway,status,method,amount,metadata
   FROM public.payments
   WHERE command_id=${commandId}
     AND upper(status) IN ('CHECKOUT_PENDING','PENDING','AWAITING_PAYMENT','AWAITING_MANUAL_CONFIRMATION')
   ORDER BY created_at DESC
   LIMIT 1
  `;
  if(pending&&String(pending.gateway||'').toLowerCase()!=='nubank'){
   return json({ok:false,error:'EXISTING_CHECKOUT_PENDING',message:'Já existe uma cobrança pendente em outro gateway. Consulte-a ou cancele-a antes de criar o link Nubank.'},409);
  }
  const metadata={
   ...(pending?.metadata&&typeof pending.metadata==='object'?pending.metadata:{}),
   manualProvider:'Nubank',
   manualMode:mode,
   manualLink:link,
   manualStatus:'AWAITING_CONFIRMATION',
   createdBy:pending?.metadata?.createdBy||auth.id,
   createdAt:pending?.metadata?.createdAt||now,
   updatedBy:auth.id,
   updatedAt:now
  };
  let payment;
  if(pending){
   const rows=await sql.query(`
    WITH upd AS (
     UPDATE public.payments
       SET method=$2,installments=$3,status='AWAITING_MANUAL_CONFIRMATION',
           metadata=$4::jsonb,updated_at=now()
     WHERE id=$1 AND gateway='Nubank'
       AND upper(status) IN ('CHECKOUT_PENDING','PENDING','AWAITING_PAYMENT','AWAITING_MANUAL_CONFIRMATION')
     RETURNING *
    ), cmd AS (
     UPDATE public.commands c
       SET status='payment_pending',payment_gateway='Nubank',payment_installments=$3,
           payment_link=$5,updated_at=now()
     FROM upd p WHERE c.id=p.command_id RETURNING c.id
    ), fin_upd AS (
     UPDATE public.financial_transactions f
       SET amount=p.amount,status='pending',paid_at=NULL,
           metadata=COALESCE(f.metadata,'{}'::jsonb)||jsonb_build_object('payment_id',p.id,'gateway','Nubank','manual',true),
           updated_at=now()
     FROM upd p WHERE f.metadata->>'payment_id'=p.id::text
     RETURNING f.id
    ), fin_ins AS (
     INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,metadata,created_by)
     SELECT 'receivable','in',p.command_id,p.client_id,'Cobrança Nubank — comanda '||p.command_id,
       p.amount,'pending','service_payment',jsonb_build_object('payment_id',p.id,'gateway','Nubank','manual',true),$6
     FROM upd p
     WHERE NOT EXISTS(SELECT 1 FROM public.financial_transactions f WHERE f.metadata->>'payment_id'=p.id::text)
     RETURNING id
    ), note AS (
     INSERT INTO public.notifications(user_id,type,title,message,metadata)
     SELECT cl.user_id,'payment_request','Pagamento disponível','Sua comanda está disponível para pagamento pelo link Nubank.',
       jsonb_build_object('command_id',p.command_id::text,'payment_id',p.id::text,'gateway','Nubank','checkout_url',$5)
     FROM upd p JOIN public.clients cl ON cl.id=p.client_id
     WHERE $5::text IS NOT NULL AND cl.user_id IS NOT NULL
       AND NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.user_id=cl.user_id AND n.metadata->>'payment_id'=p.id::text)
     RETURNING id
    )
    SELECT * FROM upd
   `,[pending.id,mode,installments,JSON.stringify(metadata),link,auth.id]);
   payment=rows[0];
  }else{
   const idemExisting=await sql`SELECT id,command_id,gateway,status,amount,metadata FROM public.payments WHERE idempotency_key=${idem} LIMIT 1`;
   if(idemExisting.length)return json({ok:false,error:'PAYMENT_IDEMPOTENCY_CONFLICT'},409);
   const rows=await sql.query(`
    WITH ins AS (
     INSERT INTO public.payments(command_id,client_id,amount,method,gateway,installments,status,idempotency_key,metadata)
     VALUES($1,$2,$3,$4,'Nubank',$5,'AWAITING_MANUAL_CONFIRMATION',$6,$7::jsonb)
     ON CONFLICT(idempotency_key) DO NOTHING
     RETURNING *
    ), cmd AS (
     UPDATE public.commands c
       SET status='payment_pending',payment_gateway='Nubank',payment_installments=$5,
           payment_link=$8,updated_at=now()
     FROM ins p WHERE c.id=p.command_id RETURNING c.id
    ), fin AS (
     INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,metadata,created_by)
     SELECT 'receivable','in',p.command_id,p.client_id,'Cobrança Nubank — comanda '||p.command_id,
       p.amount,'pending','service_payment',jsonb_build_object('payment_id',p.id,'gateway','Nubank','manual',true),$9
     FROM ins p RETURNING id
    ), note AS (
     INSERT INTO public.notifications(user_id,type,title,message,metadata)
     SELECT cl.user_id,'payment_request','Pagamento disponível','Sua comanda está disponível para pagamento pelo link Nubank.',
       jsonb_build_object('command_id',p.command_id::text,'payment_id',p.id::text,'gateway','Nubank','checkout_url',$8)
     FROM ins p JOIN public.clients cl ON cl.id=p.client_id
     WHERE $8::text IS NOT NULL AND cl.user_id IS NOT NULL
     RETURNING id
    )
    SELECT * FROM ins
   `,[commandId,command.client_id,Number(command.total),mode,installments,idem,JSON.stringify(metadata),link,auth.id]);
   payment=rows[0];
  }
  if(!payment)return json({ok:false,error:'MANUAL_PAYMENT_CONFLICT'},409);
  return json({ok:true,payment,checkoutUrl:link,status:'AWAITING_MANUAL_CONFIRMATION',manualMode:mode},pending?200:201);
 }

 if(action==='confirm_receipt'){
  const paymentId=clean(body.paymentId);
  const gross=money(body.grossAmount),net=money(body.netAmount);
  const receivedAt=body.receivedAt?new Date(body.receivedAt):new Date();
  if(!UUID.test(paymentId)||!(gross>0)||!(net>0)||net>gross||!Number.isFinite(receivedAt.getTime()))return json({ok:false,error:'RECEIPT_DATA_INVALID'},400);
  const [payment]=await sql`
   SELECT p.id,p.command_id,p.client_id,p.amount,p.status,p.method,p.installments,p.metadata,
          c.total AS command_total,c.professional_id
   FROM public.payments p JOIN public.commands c ON c.id=p.command_id
   WHERE p.id=${paymentId} AND p.command_id=${commandId} AND p.gateway='Nubank'
   LIMIT 1
  `;
  if(!payment)return json({ok:false,error:'PAYMENT_NOT_FOUND'},404);
  if(String(payment.status).toUpperCase()!=='AWAITING_MANUAL_CONFIRMATION')return json({ok:false,error:'PAYMENT_NOT_AWAITING_CONFIRMATION'},409);
  if(Math.abs(Number(payment.amount)-gross)>0.01||Math.abs(Number(payment.command_total)-gross)>0.01)return json({ok:false,error:'GROSS_AMOUNT_MISMATCH'},409);
  const fee=money(gross-net);
  const detail={
   manualStatus:'CONFIRMED_MANUALLY',
   grossAmount:gross,netAmount:net,feeAmount:fee,
   receivedAt:receivedAt.toISOString(),
   confirmedBy:auth.id,confirmedAt:now,
   modality:clean(body.modality||payment.method).slice(0,60),
   note:clean(body.note).slice(0,500)
  };
  const result=await sql.query(`
   WITH pay AS (
    UPDATE public.payments
      SET status='PAID_MANUAL',paid_at=$3,
          metadata=COALESCE(metadata,'{}'::jsonb)||$4::jsonb,updated_at=now()
    WHERE id=$1 AND command_id=$2 AND gateway='Nubank'
      AND upper(status)='AWAITING_MANUAL_CONFIRMATION'
      AND EXISTS(SELECT 1 FROM public.commands current_command WHERE current_command.id=$2 AND abs(current_command.total-$5)<=0.01)
    RETURNING *
   ), fin AS (
    UPDATE public.financial_transactions f
      SET amount=$5,status='paid',paid_at=$3,
          metadata=COALESCE(f.metadata,'{}'::jsonb)||$4::jsonb,updated_at=now()
    FROM pay p WHERE f.metadata->>'payment_id'=p.id::text
    RETURNING f.id
   ), fee AS (
    INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,paid_at,metadata,created_by)
    SELECT 'fee','out',p.command_id,p.client_id,'Taxa de recebimento Nubank — comanda '||p.command_id,
      $6,'paid','gateway_fee',$3,$4::jsonb||jsonb_build_object('payment_id',p.id,'gateway','Nubank'),$7
    FROM pay p WHERE $6>0
      AND NOT EXISTS(SELECT 1 FROM public.financial_transactions old WHERE old.metadata->>'payment_id'=p.id::text AND old.category='gateway_fee')
    RETURNING id
   ), cmd AS (
    UPDATE public.commands c
      SET status='paid',closed_at=COALESCE(c.closed_at,$3),
          payment_estimated_fee=$6,payment_estimated_net=$5,updated_at=now()
    FROM pay p WHERE c.id=p.command_id AND p.amount=c.total
    RETURNING c.id,c.professional_id,c.total
   ), comm AS (
    INSERT INTO public.commissions(professional_id,command_id,base_amount,commission_rate,commission_amount,status)
    SELECT x.professional_id,x.command_id,x.base_amount,x.rate,round((x.base_amount*x.rate/100)::numeric,2),'Pendente'
    FROM (
     SELECT COALESCE(ci.professional_id,c.professional_id) AS professional_id,ci.command_id,
       sum(COALESCE(ci.total,ci.quantity*ci.unit_price)) AS base_amount,
       COALESCE(NULLIF(max(ci.commission_percent),0),max(pr.commission_rate),0) AS rate
     FROM public.command_items ci
     JOIN cmd c ON c.id=ci.command_id
     LEFT JOIN public.professionals pr ON pr.id=COALESCE(ci.professional_id,c.professional_id)
     WHERE COALESCE(ci.professional_id,c.professional_id) IS NOT NULL
     GROUP BY COALESCE(ci.professional_id,c.professional_id),ci.command_id
    ) x
    WHERE x.rate>0
      AND NOT EXISTS(SELECT 1 FROM public.commissions old WHERE old.command_id=x.command_id AND old.professional_id=x.professional_id)
    RETURNING id
   )
   SELECT (SELECT count(*)::int FROM pay) AS payments_updated,
          (SELECT count(*)::int FROM fin) AS financial_rows_updated,
          (SELECT count(*)::int FROM fee) AS fee_rows_created,
          (SELECT count(*)::int FROM cmd) AS commands_paid,
          (SELECT count(*)::int FROM comm) AS commissions_created
  `,[paymentId,commandId,receivedAt.toISOString(),JSON.stringify(detail),gross,fee,auth.id]);
  if(!result[0]?.payments_updated||!result[0]?.commands_paid)return json({ok:false,error:'RECEIPT_CONFIRMATION_CONFLICT'},409);
  return json({ok:true,...result[0],grossAmount:gross,netAmount:net,feeAmount:fee,confirmedAt:detail.confirmedAt});
 }
 return json({ok:false,error:'ACTION_INVALID'},400);
}
