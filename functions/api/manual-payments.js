import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from './_lib/neon-jwt.js';
import { MANUAL_KINDS, isManualLinkKind, isManualBankKind, manualMoney, parseManualAmountInput, validateManualLink, manualConfirmOutcome } from './_lib/manual-payment.js';
import { manualBankRanking } from './_lib/gateway-rates.js';
import { onCommandPaid, runChainSafely } from './_lib/automation-chains.js';
import { clientAppStatus } from './_lib/client-app-area.js';

// Bancos manuais — SÓ PagBank maquininha física, Nubank link/Tap,
// PicPay link/Tap e dinheiro (balcão). Nada além na cobrança.
// Decisão do Carlos (15/12/2026): cobrança só nesses três bancos, sem
// gateway automático. O link é gerado no app do banco escolhido, colado aqui
// e enviado ao cliente como checkout (app do cliente via notifications +
// metadata.checkoutUrl, o mesmo mecanismo dos gateways; WhatsApp é aberto
// pelo aparelho do profissional). A confirmação é manual e registrada:
// quem confirmou, quando, cobrado × recebido. Divergência não baixa a
// comanda: fica registrada (metadata.amountDivergence + lançamento
// 'divergence' no Financeiro + aviso aos admins), igual ao P0 dos gateways.
// O link colado nunca é buscado pelo servidor.
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean=v=>String(v??'').trim();
const PENDING_STATUSES=['CHECKOUT_PENDING','PENDING','AWAITING_PAYMENT','MANUAL_PENDING'];
async function applicationUser(sql,auth){
 const rows=await sql`SELECT id,auth_user_id,name,email,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email} ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
 if(rows.length!==1)return null;let u=rows[0];
 if(!['active','ativo'].includes(String(u.status||'').toLowerCase())||(u.auth_user_id&&String(u.auth_user_id)!==auth.id))return null;
 if(!u.auth_user_id){ if(!auth.emailVerified||!auth.email)return null; /* vínculo por e-mail exige e-mail verificado */const linked=await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now() WHERE id=${u.id} AND auth_user_id IS NULL RETURNING id,auth_user_id,name,email,role,status,permissions`;if(linked.length!==1)return null;u=linked[0];}
 return u;
}
function canCharge(u){
 if(['admin','owner','super_admin','administrator'].includes(String(u.role||'').toLowerCase()))return true;
 const p=u.permissions;if(Array.isArray(p))return p.includes('*')||p.includes('commands')||p.includes('finance')||p.includes('commands.create')||p.includes('finance.create');
 return !!(p&&typeof p==='object'&&(p['*']===true||p.commands===true||p.finance===true||p['commands.create']===true||p['finance.create']===true));
}
async function requireStaff(request,env){
 if(!env.NEON_DATABASE_URL)return {error:json({ok:false,error:'NEON_DATABASE_URL não configurada'},503)};
 const auth=await getNeonAuthUser(request,env);if(!auth)return {error:json({ok:false,error:'UNAUTHORIZED'},401)};
 const sql=neon(env.NEON_DATABASE_URL),user=await applicationUser(sql,auth);
 if(!user||!canCharge(user))return {error:json({ok:false,error:'FORBIDDEN'},403)};
 return {sql,auth,user};
}
const actorOf=(auth,user)=>({authUserId:auth.id,appUserId:user.id,name:user.name||null,email:user.email||auth.email||null});

export async function onRequestGet({request,env}){
 const ctx=await requireStaff(request,env);if(ctx.error)return ctx.error;
 const commandId=clean(new URL(request.url).searchParams.get('commandId'));
 if(!UUID.test(commandId))return json({ok:false,error:'COMMAND_ID_INVALID',message:'Comanda não identificada. Abra a comanda e tente de novo.'},400);
 const payments=await ctx.sql`
  SELECT id,command_id,client_id,amount,method,gateway,installments,status,paid_at,metadata,created_at,updated_at
  FROM public.payments
  WHERE command_id=${commandId} AND metadata->>'manual'='true'
  ORDER BY created_at DESC LIMIT 20`;
 const [command]=await ctx.sql`SELECT id,client_id,professional_id,total,status,payment_gateway,payment_link FROM public.commands WHERE id=${commandId} LIMIT 1`;
 if(!command)return json({ok:false,error:'COMMAND_NOT_FOUND',message:'Comanda não encontrada no Neon. Recarregue o aplicativo e abra a comanda de novo.'},404);
 return json({ok:true,command,payments});
}

async function createManual({sql,auth,user,body,request}){
 const kind=clean(body.kind).toLowerCase(),spec=MANUAL_KINDS[kind];
 if(!spec)return json({ok:false,error:'Forma de cobrança inválida. Escolha PagBank maquininha, Nubank link/Tap, PicPay link/Tap ou dinheiro.'},400);
 const commandId=clean(body.commandId||body.command_id);
 if(!UUID.test(commandId))return json({ok:false,error:'COMMAND_ID_INVALID',message:'Comanda não identificada. Abra a comanda e tente de novo.'},400);
 const amount=manualMoney(parseManualAmountInput(body.amount));
 if(!(amount>0))return json({ok:false,error:'Valor da comanda inválido. Confira o total da comanda.'},400);
 const chargeMethod=kind==='cash'?'cash':(clean(body.method).toLowerCase()==='card'?'card':'pix');
 const installments=(kind==='cash'||chargeMethod==='pix')?1:Math.max(1,Math.min(12,Number(body.installments)||1));
 let checkoutUrl=null,linkWarning=null;
 if(isManualLinkKind(kind)){
  const link=validateManualLink(body.checkoutUrl||body.link,spec.bankKey);
  if(!link.ok)return json({ok:false,error:link.error},400);
  checkoutUrl=link.url;linkWarning=link.warning||null;
 }
 const channels=Array.isArray(body.channels)?[...new Set(body.channels.map(c=>clean(c).toLowerCase()).filter(c=>['whatsapp','app'].includes(c)))]:(isManualLinkKind(kind)?['whatsapp','app']:[]);
 if(isManualLinkKind(kind)&&!channels.length)return json({ok:false,error:'Escolha ao menos um canal de envio: WhatsApp ou app do cliente.'},400);
 const [command]=await sql`SELECT c.id,c.client_id,c.professional_id,c.total,c.status,cl.user_id AS client_user_id FROM public.commands c LEFT JOIN public.clients cl ON cl.id=c.client_id WHERE c.id=${commandId} LIMIT 1`;
 if(!command)return json({ok:false,error:'COMMAND_NOT_FOUND',message:'Comanda não encontrada no Neon. Recarregue o aplicativo e abra a comanda de novo.'},404);
 if(['paid','closed','cancelled','refunded'].includes(String(command.status).toLowerCase()))return json({ok:false,error:'COMMAND_NOT_PAYABLE',message:'Esta comanda já foi encerrada e não pode ser cobrada novamente.'},409);
 const partial=body.partial===true;
 if(partial?(amount>Number(command.total)+0.009):Math.abs(Number(command.total)-amount)>0.009)return json({ok:false,error:'AMOUNT_MISMATCH',message:'O valor enviado não bate com o total da comanda no Neon. Recarregue a comanda e tente de novo.'},409);
 // Taxa: dinheiro não tem taxa; banco manual usa o cadastro oficial de
 // taxas (mesma linha do ranking). Pendente/incompleta fica sem líquido
 // inventado — nunca presumir percentual.
 const rankRow=isManualBankKind(kind)?manualBankRanking(amount,chargeMethod,installments).find(r=>r.kind===kind):null;
 const feeEstimate=kind==='cash'
  ?{fee_known:true,fee_percent:0,fee_amount:0,net_amount:amount,fee_source:'cash_no_fee',rate_status:'confirmada'}
  :rankRow&&rankRow.fee_known
   ?{fee_known:true,fee_percent:rankRow.fee_percent,fixed_fee_amount:rankRow.fixed_fee_amount,fee_amount:rankRow.fee_amount,net_amount:rankRow.net_amount,fee_source:'gateway_rates_registry',rate_id:rankRow.rate_id,rate_status:rankRow.rate_status,modality:rankRow.modality,settlement:rankRow.settlement}
   :{fee_known:false,fee_percent:null,fee_amount:null,net_amount:null,fee_source:'rate_pending_validation',rate_status:'pendente'};
 // Uma cobrança manual pendente por comanda: repetir o envio corrige o link
 // em vez de duplicar; trocar de tipo exige confirmar ou cancelar antes.
 const pending=await sql`
  SELECT * FROM public.payments
  WHERE command_id=${commandId} AND metadata->>'manual'='true' AND upper(status)=ANY(${PENDING_STATUSES})
  ORDER BY created_at DESC LIMIT 1`;
 // Kind legado (pagbank_link) só reenvia/corrige cobrança já pendente;
 // cobrança nova é só maquininha PagBank / link ou Tap Nubank e PicPay.
 if(spec.legacy&&!(pending.length&&pending[0].metadata?.kind===kind))
  return json({ok:false,error:'PagBank por link saiu da cobrança. Use a maquininha física do PagBank, ou link/Tap do Nubank ou do PicPay.'},400);
 if(pending.length&&!partial){
  const existing=pending[0];
  if(!partial&&existing.metadata?.kind!==kind)return json({ok:false,error:'MANUAL_PAYMENT_PENDING_EXISTS',message:'Já existe um '+(existing.metadata?.label||'pagamento manual')+' aguardando confirmação nesta comanda. Confirme ou cancele antes de trocar a forma.',payment:existing},409);
  const installmentsMode=isManualLinkKind(kind)&&chargeMethod==='card'?'max':'fixed';const metadata={...existing.metadata,checkoutUrl,channels,installments,installmentsMode,installmentsLabel:installmentsMode==='max'?('até '+installments+'x'):(installments+'x'),bank:spec.bank,chargeMethod,feeEstimate,linkWarning,updatedBy:actorOf(auth,user),updatedAt:new Date().toISOString()};
  const [updated]=await sql`UPDATE public.payments SET installments=${installments},metadata=${JSON.stringify(metadata)}::jsonb,updated_at=now() WHERE id=${existing.id} RETURNING *`;
  await sql`UPDATE public.commands SET status='payment_pending',payment_gateway=${spec.gateway},payment_installments=${installments},payment_estimated_fee=COALESCE(${feeEstimate.fee_amount},0),payment_estimated_net=COALESCE(${feeEstimate.net_amount},0),payment_link=${checkoutUrl},updated_at=now() WHERE id=${commandId}`;
  // Reenvio/correção de link RENOTIFICA a cliente no app (antes o replay
  // atualizava o link em silêncio e a cliente ficava com o aviso velho).
  // A área da cliente já existe desde a ficha: sem login vinculado o aviso
  // fica guardado (pending_activation) e aparece quando ela ativar —
  // não é erro nem "não entregue".
  let notifiedApp=false;
  if(isManualLinkKind(kind)&&channels.includes('app')){
   const note=await sql`INSERT INTO public.notifications(user_id,type,title,message,metadata)
    VALUES(${command.client_user_id||null},'payment_request','Nova comanda para pagamento',
     ('Uma comanda foi enviada para pagamento no aplicativo ED & DU.'+(installmentsMode==='max'?' Cartão em até '+installments+'x — você escolhe as parcelas no link.':'')),
     ${JSON.stringify({command_id:String(commandId),payment_id:String(existing.id),client_id:command.client_id?String(command.client_id):null,gateway:spec.gateway,checkout_url:checkoutUrl,manual:true,kind,installments,installmentsMode,installmentsLabel:metadata.installmentsLabel,resent:true,resent_at:new Date().toISOString(),pending_activation:!command.client_user_id,app_status:clientAppStatus(command.client_user_id)})}::jsonb)
    RETURNING id`;
   notifiedApp=note.length>0;
  }
  return json({ok:true,replayed:true,payment:updated,checkoutUrl,linkWarning,notifiedApp,clientHasAppAccount:!!command.client_user_id,clientAppStatus:clientAppStatus(command.client_user_id),appDelivery:!(isManualLinkKind(kind)&&channels.includes('app'))?'not_requested':(command.client_user_id?'delivered':'pending_activation')});
 }
 const idem=clean(request.headers.get('Idempotency-Key')||'EDDU-MANUAL-'+commandId+'-'+kind+'-'+crypto.randomUUID());
 if(idem.length>200)return json({ok:false,error:'IDEMPOTENCY_KEY_INVALID'},400);
 const installmentsMode=isManualLinkKind(kind)&&chargeMethod==='card'?'max':'fixed';const metadata={manual:true,kind,label:spec.label,bank:spec.bank,chargeMethod,checkoutUrl,channels,installments,installmentsMode,installmentsLabel:installmentsMode==='max'?('até '+installments+'x'):(installments+'x'),chargedAmount:amount,feeEstimate,linkWarning,createdBy:actorOf(auth,user),createdAt:new Date().toISOString()};
 const rows=await sql.query(`WITH ins AS (
  INSERT INTO public.payments(command_id,client_id,amount,method,gateway,installments,status,external_id,idempotency_key,metadata)
  VALUES ($1,$2,$3,$4,$5,$6,'CHECKOUT_PENDING',NULL,$7,$8::jsonb)
  ON CONFLICT(idempotency_key) DO NOTHING RETURNING *
 ), cmd AS (
  UPDATE public.commands c SET status='payment_pending',payment_gateway=$5,payment_installments=$6,
   payment_estimated_fee=COALESCE($9::numeric,0),payment_estimated_net=COALESCE($10::numeric,0),payment_link=$11::text,updated_at=now()
  FROM ins WHERE c.id=ins.command_id RETURNING c.id
 ), fin AS (
  INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,metadata,created_by)
  SELECT 'receivable','in',i.command_id,i.client_id,'Cobrança manual '||i.gateway||' — comanda '||i.command_id,
   i.amount,'pending','service_payment',jsonb_build_object('payment_id',i.id,'idempotency_key',$7::text,'gateway',i.gateway,'manual',true,'kind',$12::text),$13::uuid
  FROM ins i WHERE NOT EXISTS(SELECT 1 FROM public.financial_transactions f WHERE f.metadata->>'payment_id'=i.id::text AND f.status<>'divergence')
  RETURNING id
), notify AS (
  INSERT INTO public.notifications(user_id,type,title,message,metadata)
  SELECT cl.user_id,'payment_request','Nova comanda para pagamento',
   'Uma comanda foi enviada para pagamento no aplicativo ED & DU.',
   jsonb_build_object('command_id',i.command_id::text,'payment_id',i.id::text,'client_id',i.client_id::text,'gateway',i.gateway,'checkout_url',i.metadata->>'checkoutUrl','manual',true,'kind',$12::text,'pending_activation',cl.user_id IS NULL,'app_status',CASE WHEN cl.user_id IS NULL THEN 'pending_activation' ELSE 'active' END)
  FROM ins i JOIN public.clients cl ON cl.id=i.client_id
  WHERE $14::boolean
    AND NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.metadata->>'payment_id'=i.id::text AND n.metadata->>'client_id'=i.client_id::text)
  RETURNING id
 ) SELECT ins.*, (SELECT count(*) FROM notify)::int AS notified_app FROM ins`,[commandId,command.client_id,amount,spec.method,spec.gateway,installments,idem,JSON.stringify(metadata),feeEstimate.fee_amount,feeEstimate.net_amount,checkoutUrl,kind,auth.id,isManualLinkKind(kind)&&channels.includes('app')]);
 if(!rows.length){const [replay]=await sql`SELECT * FROM public.payments WHERE idempotency_key=${idem} LIMIT 1`;if(replay)return json({ok:true,replayed:true,payment:replay,checkoutUrl:replay.metadata?.checkoutUrl||null,notifiedApp:false,clientHasAppAccount:!!command.client_user_id,clientAppStatus:clientAppStatus(command.client_user_id),appDelivery:command.client_user_id?'delivered':'pending_activation'});return json({ok:false,error:'IDEMPOTENCY_CONFLICT'},409);}
 const {notified_app:notifiedAppCount,...paymentRow}=rows[0];
 return json({ok:true,payment:paymentRow,checkoutUrl,linkWarning,notifiedApp:Number(notifiedAppCount)>0,clientHasAppAccount:!!command.client_user_id,clientAppStatus:clientAppStatus(command.client_user_id),appDelivery:!(isManualLinkKind(kind)&&channels.includes('app'))?'not_requested':(command.client_user_id?'delivered':'pending_activation')},201);
}

async function recordDivergence({sql,payment,outcome,actor,note}){
 const divergence={paymentId:String(payment.id),commandId:payment.command_id?String(payment.command_id):null,clientId:payment.client_id?String(payment.client_id):null,expectedAmount:outcome.chargedAmount,paidAmount:outcome.receivedAmount,diffAmount:outcome.diffAmount,gateway:payment.gateway,manual:true,kind:payment.metadata?.kind||null,currency:'BRL',recordedBy:actor,recordedAt:new Date().toISOString(),note:note||null};
 await sql`UPDATE public.payments SET metadata=COALESCE(metadata,'{}'::jsonb)||jsonb_build_object('amountDivergence',${JSON.stringify(divergence)}::jsonb),updated_at=now() WHERE id=${payment.id}`;
 const receivedBRL=outcome.receivedAmount.toFixed(2).replace('.',',');
 const expectedBRL=outcome.chargedAmount.toFixed(2).replace('.',',');
 // financial_transactions.amount tem CHECK >= 0: grava o módulo e o sinal
 // vai no metadata (diffAmount), sem perder a direção da divergência.
 await sql.query(`
  WITH ins AS (
   INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,metadata)
   SELECT 'receivable','in',$1,$2,$3,$4,'divergence','payment_divergence',$5::jsonb
   WHERE NOT EXISTS(SELECT 1 FROM public.financial_transactions f WHERE f.status='divergence' AND f.metadata->>'payment_id'=$6 AND f.metadata->>'paidAmount'=$7)
   RETURNING id
  ), note AS (
   INSERT INTO public.notifications(user_id,type,title,message,metadata)
   SELECT auth_user_id,'payment_divergence',$8,$9,$5::jsonb
   FROM public.app_users
   WHERE lower(role) IN ('admin','owner','super_admin','administrator')
     AND lower(status) IN ('active','ativo')
     AND auth_user_id IS NOT NULL
   RETURNING id
  ) SELECT (SELECT count(*) FROM ins)::int AS divergence_rows,(SELECT count(*) FROM note)::int AS notified_admins
 `,[divergence.commandId,divergence.clientId,'Divergência de pagamento manual — '+payment.gateway+' recebido R$ '+receivedBRL+', cobrado R$ '+expectedBRL+'. Comanda pendente de conferência.',Math.abs(outcome.diffAmount),JSON.stringify(divergence),String(payment.id),String(outcome.receivedAmount),'Divergência de pagamento — '+payment.gateway,'Na confirmação manual foi recebido R$ '+receivedBRL+' e a comanda cobra R$ '+expectedBRL+'. O pagamento NÃO foi baixado; a comanda ficou pendente de conferência.']);
 return divergence;
}

async function confirmManual({sql,auth,user,body,env}){
 const paymentId=clean(body.paymentId||body.payment_id);
 if(!UUID.test(paymentId))return json({ok:false,error:'PAYMENT_ID_INVALID',message:'Pagamento não identificado. Recarregue a comanda e tente de novo.'},400);
 const received=parseManualAmountInput(body.receivedAmount);
 if(!Number.isFinite(received)||received<0)return json({ok:false,error:'Informe o valor recebido para confirmar.'},400);
 const note=clean(body.note).slice(0,500);
 const acceptDivergence=body.acceptDivergence===true;
 const [payment]=await sql`SELECT * FROM public.payments WHERE id=${paymentId} AND metadata->>'manual'='true' LIMIT 1`;
 if(!payment)return json({ok:false,error:'MANUAL_PAYMENT_NOT_FOUND',message:'Pagamento manual não encontrado. Recarregue a comanda e tente de novo.'},404);
 if(['PAID','RECEIVED','CONFIRMED','PAYED','SETTLED'].includes(String(payment.status).toUpperCase()))
  return json({ok:true,replayed:true,settled:true,payment});
 if(!PENDING_STATUSES.includes(String(payment.status).toUpperCase()))
  return json({ok:false,error:'MANUAL_PAYMENT_NOT_PENDING',message:'Este pagamento manual não está aguardando confirmação (status '+payment.status+').'},409);
 const kind=payment.metadata?.kind||'nubank_link';
 const outcome=manualConfirmOutcome({kind,charged:Number(payment.amount),received});
 if(outcome.state==='invalid')return json({ok:false,error:outcome.error},400);
 const actor=actorOf(auth,user);
 if(!outcome.settles&&!acceptDivergence){
  const divergence=await recordDivergence({sql,payment,outcome,actor,note});
  const [fresh]=await sql`SELECT * FROM public.payments WHERE id=${payment.id} LIMIT 1`;
  return json({ok:true,settled:false,divergence,payment:fresh,message:'Valor recebido diferente do cobrado. A divergência foi registrada e a comanda NÃO foi baixada.'});
 }
 if(!outcome.settles&&acceptDivergence&&!note)
  return json({ok:false,error:'Para baixar com divergência, escreva o motivo (ex.: desconto autorizado). A divergência continua registrada.'},400);
 let divergence=null;
 if(!outcome.settles)divergence=await recordDivergence({sql,payment,outcome,actor,note});
 // Baixa lança o RECEBIDO no Financeiro, nunca o cobrado quando houve
 // divergência aceita. Dinheiro: recebido é o entregue (com troco), a
 // receita é o cobrado.
 const settledAmount=kind==='cash'?outcome.chargedAmount:outcome.receivedAmount;
 const confirmation={by:actor,at:new Date().toISOString(),chargedAmount:outcome.chargedAmount,receivedAmount:outcome.receivedAmount,settledAmount,changeAmount:outcome.changeAmount,diffAmount:outcome.diffAmount,acceptedDivergence:!outcome.settles,note:note||null};
 const rows=await sql.query(`
 WITH pay AS (
  UPDATE public.payments p SET status='PAID',paid_at=COALESCE(p.paid_at,now()),
   metadata=COALESCE(p.metadata,'{}'::jsonb)||jsonb_build_object('manualConfirmation',$2::jsonb),
   updated_at=now()
  WHERE p.id=$1 AND upper(p.status)=ANY($3::text[])
  RETURNING p.id,p.command_id,p.client_id,p.amount,p.gateway
 ), fin_upd AS (
  UPDATE public.financial_transactions f SET status='paid',amount=$4,
   metadata=COALESCE(f.metadata,'{}'::jsonb)||jsonb_build_object('settled_amount',$4::numeric,'charged_amount',p.amount),
   paid_at=COALESCE(f.paid_at,now()),updated_at=now()
  FROM pay p WHERE f.metadata->>'payment_id'=p.id::text AND f.status='pending' RETURNING f.id
 ), fin_ins AS (
  INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,paid_at,metadata)
  SELECT 'receivable','in',p.command_id,p.client_id,'Pagamento manual ' || p.gateway || ' — ' || p.id::text,$4,
   'paid','service_payment',now(),jsonb_build_object('payment_id',p.id,'gateway',p.gateway,'manual',true,'settled_amount',$4::numeric,'charged_amount',p.amount)
  FROM pay p WHERE NOT EXISTS(SELECT 1 FROM public.financial_transactions f WHERE f.metadata->>'payment_id'=p.id::text AND f.status<>'divergence')
  RETURNING id
 ), cmd AS (
  UPDATE public.commands c SET status='paid',closed_at=COALESCE(c.closed_at,now()),updated_at=now()
  FROM pay p WHERE c.id=p.command_id AND
   COALESCE((SELECT sum(x.amount) FROM public.payments x WHERE x.command_id=p.command_id AND x.id<>p.id AND upper(x.status) IN ('PAID','RECEIVED','CONFIRMED','PAYED','SETTLED')),0)+p.amount >= c.total
  RETURNING c.id,c.professional_id,c.total
 ), comm AS (
  -- Comissão por item: Σ total do item × percentual do item, desconto da
  -- comanda rateado (fator total líquido/soma bruta, 0–1). Nunca max%
  -- sobre a soma. Espelho de _lib/commission.js.
  INSERT INTO public.commissions(professional_id,command_id,base_amount,commission_rate,commission_amount,status)
  SELECT x.professional_id,x.command_id,round(x.base_amount::numeric,2),
   CASE WHEN x.base_amount>0 THEN round((x.commission_amount/x.base_amount*100)::numeric,4) ELSE 0 END,
   round(x.commission_amount::numeric,2),'Pendente'
  FROM (
   SELECT COALESCE(ci.professional_id,c.professional_id) AS professional_id,ci.command_id,
    sum(COALESCE(ci.total,ci.quantity*ci.unit_price) * x.factor) AS base_amount,
    sum(COALESCE(ci.total,ci.quantity*ci.unit_price) * x.factor
        * COALESCE(NULLIF(ci.commission_percent,0),pr.commission_rate,0) / 100) AS commission_amount
   FROM public.command_items ci
   JOIN cmd c ON c.id=ci.command_id
   JOIN LATERAL (
     SELECT CASE WHEN sum(COALESCE(i2.total,i2.quantity*i2.unit_price))>0
       THEN LEAST(1,GREATEST(0,c.total/sum(COALESCE(i2.total,i2.quantity*i2.unit_price))))
       ELSE 1 END AS factor
     FROM public.command_items i2 WHERE i2.command_id=c.id
   ) x ON true
   LEFT JOIN public.professionals pr ON pr.id=COALESCE(ci.professional_id,c.professional_id)
   WHERE COALESCE(ci.professional_id,c.professional_id) IS NOT NULL
     AND COALESCE(NULLIF(ci.commission_percent,0),pr.commission_rate,0)>0
   GROUP BY COALESCE(ci.professional_id,c.professional_id),ci.command_id
  ) x
  WHERE x.commission_amount>0 AND NOT EXISTS(SELECT 1 FROM public.commissions c WHERE c.command_id=x.command_id AND c.professional_id=x.professional_id)
  RETURNING id
), stock AS (
  -- Baixa de estoque da venda, uma vez só por comanda (marcador
  -- stock_decrement no financeiro impede baixa dupla em replay).
  UPDATE public.products pr SET stock=GREATEST(COALESCE(pr.stock,0)-x.qty,0)
  FROM (SELECT ci.command_id,ci.product_id,sum(ci.quantity) AS qty
        FROM public.command_items ci JOIN cmd c ON c.id=ci.command_id
        WHERE ci.item_type='product' AND ci.product_id IS NOT NULL
        GROUP BY ci.command_id,ci.product_id) x
  WHERE pr.id=x.product_id
    AND NOT EXISTS(SELECT 1 FROM public.financial_transactions f
      WHERE f.metadata->>'kind'='stock_decrement' AND f.metadata->>'command_id'=x.command_id::text)
  RETURNING pr.id
 ), stock_marker AS (
  INSERT INTO public.financial_transactions(type,direction,command_id,description,amount,status,category,metadata)
  SELECT 'stock','out',c.id,'Baixa de estoque — comanda ' || c.id::text,0,'paid','stock_decrement',
   jsonb_build_object('kind','stock_decrement','command_id',c.id::text)
  FROM cmd c
  WHERE EXISTS(SELECT 1 FROM public.command_items ci WHERE ci.command_id=c.id AND ci.item_type='product' AND ci.product_id IS NOT NULL)
    AND NOT EXISTS(SELECT 1 FROM public.financial_transactions f
      WHERE f.metadata->>'kind'='stock_decrement' AND f.metadata->>'command_id'=c.id::text)
  RETURNING id
 ), notify AS (
  INSERT INTO public.notifications(user_id,type,title,message,metadata)
  SELECT cl.user_id,'payment_confirmed','Pagamento confirmado',
   'O salão confirmou o recebimento do pagamento da sua comanda. Obrigado!',
   jsonb_build_object('command_id',p.command_id::text,'payment_id',p.id::text,'client_id',p.client_id::text,'gateway',p.gateway,'manual',true,'pending_activation',cl.user_id IS NULL,'app_status',CASE WHEN cl.user_id IS NULL THEN 'pending_activation' ELSE 'active' END)
  FROM pay p JOIN public.clients cl ON cl.id=p.client_id
  RETURNING id
 )
 SELECT (SELECT count(*) FROM pay)::int AS settled,
        (SELECT count(*) FROM cmd)::int AS commands_paid,
        (SELECT count(*) FROM comm)::int AS commissions_created
 `,[payment.id,JSON.stringify(confirmation),PENDING_STATUSES,settledAmount]);
 const summary=rows[0]||{settled:0,commands_paid:0,commissions_created:0};
 const [fresh]=await sql`SELECT * FROM public.payments WHERE id=${payment.id} LIMIT 1`;
 if(!Number(summary.settled))return json({ok:true,replayed:true,settled:true,payment:fresh});
 // Cadeia: comanda paga credita Lotus Points, conclui o atendimento
 // vinculado e alerta estoque baixo — idempotente, sem derrubar a baixa.
 const automation=Number(summary.commands_paid)>0&&payment.command_id
  ?await runChainSafely('command-paid-manual',()=>onCommandPaid(sql,payment.command_id,env))
  :null;
 return json({ok:true,settled:true,changeAmount:outcome.changeAmount,divergence,confirmation,payment:fresh,commandsPaid:Number(summary.commands_paid),commissionsCreated:Number(summary.commissions_created),automation});
}

async function cancelManual({sql,auth,user,body}){
 const paymentId=clean(body.paymentId||body.payment_id);
 if(!UUID.test(paymentId))return json({ok:false,error:'PAYMENT_ID_INVALID',message:'Pagamento não identificado. Recarregue a comanda e tente de novo.'},400);
 const [payment]=await sql`SELECT * FROM public.payments WHERE id=${paymentId} AND metadata->>'manual'='true' LIMIT 1`;
 if(!payment)return json({ok:false,error:'MANUAL_PAYMENT_NOT_FOUND',message:'Pagamento manual não encontrado. Recarregue a comanda e tente de novo.'},404);
 if(!PENDING_STATUSES.includes(String(payment.status).toUpperCase()))
  return json({ok:false,error:'MANUAL_PAYMENT_NOT_PENDING',message:'Só dá para cancelar pagamento manual aguardando confirmação (status '+payment.status+').'},409);
 const cancellation={by:actorOf(auth,user),at:new Date().toISOString(),note:clean(body.note).slice(0,500)||null};
 const rows=await sql.query(`
 WITH pay AS (
  UPDATE public.payments p SET status='CANCELLED',
   metadata=COALESCE(p.metadata,'{}'::jsonb)||jsonb_build_object('manualCancellation',$2::jsonb),
   updated_at=now()
  WHERE p.id=$1 AND upper(p.status)=ANY($3::text[])
  RETURNING p.id,p.command_id
 ), fin AS (
  UPDATE public.financial_transactions f SET status='cancelled',updated_at=now()
  FROM pay p WHERE f.metadata->>'payment_id'=p.id::text AND f.status='pending' RETURNING f.id
 ), cmd AS (
  UPDATE public.commands c SET status='awaiting_payment',payment_link=NULL,updated_at=now()
  FROM pay p WHERE c.id=p.command_id AND c.status='payment_pending'
   AND NOT EXISTS(SELECT 1 FROM public.payments x WHERE x.command_id=p.command_id AND x.id<>p.id AND upper(x.status)=ANY($3::text[]))
  RETURNING c.id
 )
 SELECT (SELECT count(*) FROM pay)::int AS cancelled,(SELECT count(*) FROM cmd)::int AS commands_reopened
 `,[payment.id,JSON.stringify(cancellation),PENDING_STATUSES]);
 const [fresh]=await sql`SELECT * FROM public.payments WHERE id=${payment.id} LIMIT 1`;
 return json({ok:true,cancelled:Number(rows[0]?.cancelled||0)>0,payment:fresh});
}

export async function onRequestPost({request,env}){
 const ctx=await requireStaff(request,env);if(ctx.error)return ctx.error;
 let body;try{body=await request.json()}catch{return json({ok:false,error:'INVALID_JSON'},400)}
 if(!body||typeof body!=='object'||Array.isArray(body))return json({ok:false,error:'INVALID_BODY'},400);
 const action=clean(body.action).toLowerCase();
 try{
  if(action==='create')return await createManual({...ctx,body,request});
  if(action==='confirm')return await confirmManual({...ctx,body,env});
  if(action==='cancel')return await cancelManual({...ctx,body});
 }catch(error){
  console.error('EDDU_MANUAL_PAYMENT_ERROR',{action,error:String(error?.message||error)});
  return json({ok:false,error:String(error?.message||'Falha no pagamento manual')},502);
 }
 return json({ok:false,error:'Ação inválida. Use create, confirm ou cancel.'},400);
}
