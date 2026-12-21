import { neon } from '@neondatabase/serverless';
import { onCommandPaid, runChainSafely } from './automation-chains.js';

// Conserto P0 — relatório de pagamentos 2026-12-08, §5.A (regra do Carlos:
// o valor pago tem que ser igual ao valor cobrado; divergência nunca some
// em silêncio). A criação já conferia (AMOUNT_MISMATCH), mas a liquidação
// marcava como pago só pelo status do evento e somava os valores locais.
// Agora cada webhook extrai o valor pago do payload do gateway e passa em
// `paidAmount` (em R$). Se divergir do cobrado (payments.amount), NÃO
// marca como pago: grava a divergência em payments.metadata, lança um
// financial_transactions com status 'divergence' e notifica os admins;
// a comanda fica pendente de conferência. O payload completo continua
// guardado em webhook_events, como antes.
function hasGatewayAmount(value) {
  return value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value));
}

// Acabamento (dez/2026): financial_transactions.amount tem CHECK >= 0.
// Gravar a diferença com sinal violava o CHECK quando o gateway pagava a
// menos e a divergência sumia em erro. Como no PDV manual: amount guarda
// o módulo da divergência e o sinal/direção vão no metadata.
export function edduDivergenceRecord(divergence) {
  const signed = Math.round((Number(divergence.paidAmount) - Number(divergence.expectedAmount)) * 100) / 100;
  return {
    amount: Math.abs(signed),
    metadata: {
      ...divergence,
      signedDifference: signed,
      direction: signed < 0 ? 'paid_less' : 'paid_more'
    }
  };
}

export function edduAmountDiverges(expected, paid) {
  if (!hasGatewayAmount(expected) || !hasGatewayAmount(paid)) return false;
  // Tolerância de 1 centavo (arredondamento de gateway); acima disso é divergência.
  return Math.abs(Math.round(Number(expected) * 100) - Math.round(Number(paid) * 100)) > 1;
}

export async function settlePayment({env,provider,eventId,eventType,payload,externalIds=[],reference='',paid,status='PENDING',paidAmount=null}){
 if(!env.NEON_DATABASE_URL)throw new Error('NEON_DATABASE_URL_NOT_CONFIGURED');
 const sql=neon(env.NEON_DATABASE_URL);
 const id=String(eventId||reference||externalIds[0]||crypto.randomUUID()).slice(0,240);
 const ids=[...new Set(externalIds.map(String).filter(Boolean))];
 // P0: compara o valor pago pelo gateway com o valor cobrado antes de baixar.
 let divergence=null;
 if(hasGatewayAmount(paidAmount)){
  const matched=await sql.query(`
   SELECT p.id,p.command_id,p.client_id,p.amount FROM public.payments p WHERE p.gateway=$1 AND (
    (cardinality($2::text[])>0 AND (p.external_id=ANY($2::text[]) OR p.metadata->>'reference'=$3))
    OR ($3<>'' AND p.metadata->>'reference'=$3)
   )`,[provider,ids,String(reference||'')]);
  for(const row of matched){
   if(edduAmountDiverges(row.amount,paidAmount)){
    divergence={paymentId:String(row.id),commandId:row.command_id?String(row.command_id):null,clientId:row.client_id?String(row.client_id):null,expectedAmount:Math.round(Number(row.amount)*100)/100,paidAmount:Math.round(Number(paidAmount)*100)/100,gateway:provider,currency:'BRL'};
    break;
   }
  }
 }
 const effectivePaid=divergence?false:!!paid;
 const effectiveStatus=divergence?'PENDING':String(status||'PENDING').toUpperCase();
 const result=await sql.query(`
 WITH evt AS (
  INSERT INTO public.webhook_events(provider,event_id,event_type,signature_valid,processed,payload)
  VALUES ($1,$2,$3,true,false,$4::jsonb)
  ON CONFLICT(provider,event_id) DO UPDATE SET payload=EXCLUDED.payload,event_type=EXCLUDED.event_type WHERE public.webhook_events.processed=false RETURNING event_id
 ), pay AS (
  UPDATE public.payments p SET status=CASE WHEN upper(p.status) IN ('PAID','RECEIVED','CONFIRMED','PAYED','SETTLED') OR $5='PENDING_VERIFICATION' THEN p.status ELSE $5 END,
   paid_at=CASE WHEN $6 THEN COALESCE(p.paid_at,now()) ELSE p.paid_at END,
   metadata=COALESCE(p.metadata,'{}'::jsonb)||jsonb_build_object('lastWebhook',$4::jsonb,'webhookEventId',$2,'webhookReceivedAt',now())||CASE WHEN $9::jsonb IS NOT NULL THEN jsonb_build_object('amountDivergence',$9::jsonb) ELSE '{}'::jsonb END,
   updated_at=now()
  FROM evt e
  WHERE p.gateway=$1 AND (
   (cardinality($7::text[])>0 AND (p.external_id=ANY($7::text[]) OR p.metadata->>'reference'=$8))
   OR ($8<>'' AND p.metadata->>'reference'=$8)
  ) RETURNING p.id,p.command_id,p.client_id,p.amount,p.status
 ), fin_upd AS (
  UPDATE public.financial_transactions f SET status=CASE WHEN $6 THEN 'paid' ELSE f.status END,
   paid_at=CASE WHEN $6 THEN COALESCE(f.paid_at,now()) ELSE f.paid_at END,updated_at=now()
  FROM pay p WHERE f.metadata->>'payment_id'=p.id::text RETURNING f.id
 ), fin_ins AS (
  INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,paid_at,metadata)
  SELECT 'receivable','in',p.command_id,p.client_id,'Pagamento ' || $1 || ' — ' || p.id::text,p.amount,
   CASE WHEN $6 THEN 'paid' ELSE 'pending' END,'service_payment',
   CASE WHEN $6 THEN now() ELSE NULL END,jsonb_build_object('payment_id',p.id,'gateway',$1)
  FROM pay p WHERE NOT EXISTS(SELECT 1 FROM public.financial_transactions f WHERE f.metadata->>'payment_id'=p.id::text)
  RETURNING id
 ), cmd AS (
  UPDATE public.commands c SET status='paid',closed_at=COALESCE(c.closed_at,now()),updated_at=now()
  FROM pay p WHERE $6 AND c.id=p.command_id AND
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
 )
 SELECT (SELECT count(*) FROM pay)::int AS matched,
        (SELECT count(*) FROM cmd)::int AS commands_paid,
        (SELECT count(*) FROM comm)::int AS commissions_created
 `,[provider,id,String(eventType||''),JSON.stringify(payload||{}),effectiveStatus,effectivePaid,ids,String(reference||''),divergence?JSON.stringify(divergence):null]);
 const summary=result[0]||{matched:0,commands_paid:0,commissions_created:0};
 if(Number(summary.matched)>0)await sql`UPDATE public.webhook_events SET processed=true,processed_at=now() WHERE provider=${provider} AND event_id=${id}`;
 // P0: divergência registrada — lançamento no Financeiro + aviso aos admins.
 let divergenceRecorded=null;
 if(divergence&&Number(summary.matched)>0){
  const paidBRL=divergence.paidAmount.toFixed(2).replace('.',',');
  const expectedBRL=divergence.expectedAmount.toFixed(2).replace('.',',');
  const record=edduDivergenceRecord(divergence);
  const detail=await sql.query(`
   WITH ins AS (
    INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,status,category,metadata)
    SELECT 'receivable','in',$1,$2,$3,$4,'divergence','payment_divergence',$5::jsonb
    WHERE NOT EXISTS(SELECT 1 FROM public.financial_transactions f
      WHERE f.status='divergence' AND f.metadata->>'paymentId'=$8 AND f.metadata->>'paidAmount'=$9)
    RETURNING id
   ), note AS (
    INSERT INTO public.notifications(user_id,type,title,message,metadata)
    SELECT auth_user_id,'payment_divergence',$6,$7,$5::jsonb
    FROM public.app_users
    WHERE lower(role) IN ('admin','owner','super_admin','administrator')
      AND lower(status) IN ('active','ativo')
      AND auth_user_id IS NOT NULL
    RETURNING id
   ) SELECT (SELECT count(*) FROM ins)::int AS divergence_rows,(SELECT count(*) FROM note)::int AS notified_admins
  `,[divergence.commandId,divergence.clientId,'Divergência de pagamento — '+provider+' pagou R$ '+paidBRL+', cobrado R$ '+expectedBRL+'. Comanda pendente de conferência.',record.amount,JSON.stringify(record.metadata),'Divergência de pagamento — '+provider,'O gateway '+provider+' pagou R$ '+paidBRL+' e a comanda cobra R$ '+expectedBRL+'. O pagamento NÃO foi baixado; a comanda ficou pendente de conferência.',divergence.paymentId,String(divergence.paidAmount)]);
  divergenceRecorded={...(detail[0]||{divergence_rows:0,notified_admins:0}),...divergence};
 }
 // Cadeia: comanda paga pelo gateway credita Lotus Points, conclui o
 // atendimento vinculado, alerta estoque baixo e avisa a cliente —
 // idempotente em replay de webhook, sem derrubar a liquidação.
 let automation=null;
 if(effectivePaid&&Number(summary.commands_paid)>0){
  const paidCommands=await sql.query(`
   SELECT DISTINCT c.id FROM public.commands c
   JOIN public.payments p ON p.command_id=c.id
   WHERE c.status='paid' AND p.gateway=$1 AND (
    (cardinality($2::text[])>0 AND (p.external_id=ANY($2::text[]) OR p.metadata->>'reference'=$3))
    OR ($3<>'' AND p.metadata->>'reference'=$3))`,[provider,ids,String(reference||'')])
   .catch(error=>{console.error('[EDDU] cadeia gateway: comandas pagas não lidas',error);return[];});
  automation=[];
  for(const row of paidCommands)
   automation.push(await runChainSafely('command-paid-gateway',()=>onCommandPaid(sql,row.id,env)));
 }
 return {...summary,event_recorded:Number(summary.matched)>0?1:0,amountDivergence:divergence,divergenceRecorded,automation};
}
