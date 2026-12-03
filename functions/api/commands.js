import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { authUrlForRequest } from './_lib/auth.js';
import { qaAdminForRequest } from './_lib/qa-auth.js';

const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const jwksCache=new Map();
function bearer(request){const m=String(request.headers.get('Authorization')||'').match(/^Bearer\s+(.+)$/i);return m?.[1]||null;}
function authJwks(base){const url=String(base||DEFAULT_AUTH_URL).replace(/\/+$/,'');if(!jwksCache.has(url))jwksCache.set(url,createRemoteJWKSet(new URL(url+'/.well-known/jwks.json')));return {resolver:jwksCache.get(url),issuer:new URL(url).origin};}
async function authenticate(request,env,sql){
 const qa=await qaAdminForRequest(request,env,sql);if(qa)return qa;
 const token=bearer(request);if(!token)return null;
 try{const {resolver,issuer}=authJwks(authUrlForRequest(request,env));const {payload}=await jwtVerify(token,resolver,{issuer});if(!payload?.sub)return null;return {id:String(payload.sub),email:String(payload.email||'').trim().toLowerCase()};}catch(e){console.warn('EDDU_COMMAND_AUTH_REJECTED',String(e?.code||e?.message||'JWT_INVALID'));return null;}
}
async function appUser(sql,auth){
 const rows=await sql`SELECT id,auth_user_id,name,email,role,status,permissions FROM public.app_users WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email} ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
 if(rows.length!==1)return null;const u=rows[0];
 if(!['active','ativo'].includes(String(u.status||'').toLowerCase()))return null;
 if(u.auth_user_id&&String(u.auth_user_id)!==auth.id)return null;
 if(!u.auth_user_id){const linked=await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now() WHERE id=${u.id} AND auth_user_id IS NULL RETURNING id,role,permissions,status`;if(linked.length!==1)return null;return linked[0];}
 return u;
}
function permitted(user,method){
 if(['admin','owner','super_admin','administrator'].includes(String(user.role||'').toLowerCase()))return true;
 const p=user.permissions,keys=method==='DELETE'?['commands.delete']:['commands','commands.create','commands.update'];
 if(Array.isArray(p))return p.includes('*')||keys.some(k=>p.includes(k));
 return !!(p&&typeof p==='object'&&(p['*']===true||keys.some(k=>p[k]===true)));
}
function validUuid(v){return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v||''));}
function validate(body){
 if(!validUuid(body.client_id)||!validUuid(body.professional_id))throw new Error('Selecione um cliente e um profissional válidos.');
 if(body.appointment_id&&!validUuid(body.appointment_id))throw new Error('Agendamento inválido.');
 if(!Array.isArray(body.items)||!body.items.length)throw new Error('Adicione ao menos um serviço ou produto.');
 if(body.items.length>100)throw new Error('Limite de 100 itens por comanda.');
 const items=body.items.map((x)=>{
  if(!['service','product'].includes(x.item_type))throw new Error('Tipo de item inválido.');
  if(!String(x.description||'').trim())throw new Error('Descrição do item obrigatória.');
  const quantity=Number(x.quantity),unit_price=Number(x.unit_price),total=Number(x.total);
  if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(unit_price)||unit_price<0||!Number.isFinite(total)||total<0||Math.abs(total-quantity*unit_price)>0.01)throw new Error('Confira quantidades, preços e totais dos itens.');
  if(x.item_type==='service'&&(!validUuid(x.service_id)||x.product_id))throw new Error('Selecione um serviço cadastrado válido.');
  if(x.item_type==='product'&&(!validUuid(x.product_id)||x.service_id))throw new Error('Selecione um produto cadastrado válido.');
  const unit_cost=Number(x.unit_cost??0),commission_percent=Number(x.commission_percent??0);
  if(!Number.isFinite(unit_cost)||unit_cost<0||!Number.isFinite(commission_percent)||commission_percent<0||commission_percent>100)throw new Error('Confira custo e comissão dos itens da comanda.');
  return {item_type:x.item_type,service_id:x.service_id||null,product_id:x.product_id||null,description:String(x.description).trim(),quantity,unit_price,total,professional_id:body.professional_id,unit_cost,commission_percent};
 });
 const subtotal=items.reduce((n,x)=>n+x.total,0),discount=Number(body.discount??0);
 if(!Number.isFinite(subtotal)||subtotal<=0||!Number.isFinite(discount)||discount<0||discount>subtotal)throw new Error('Confira subtotal e desconto da comanda.');
 const total=subtotal-discount;
 if(!Number.isFinite(total)||!Number.isFinite(Number(body.subtotal))||!Number.isFinite(Number(body.total))||Math.abs(Number(body.subtotal)-subtotal)>0.01||Math.abs(Number(body.total)-total)>0.01)throw new Error('Os totais da comanda não conferem. Atualize os itens e tente novamente.');
 return {items,subtotal,discount,total,discount_reason:body.discount_reason?String(body.discount_reason).slice(0,160):null};
}

async function validateCoupon(sql,code,clientId,items,expectedDiscount,alreadyApplied=false){
 if(!code)return null;
 const rows=await sql`SELECT id,code,type,value,service_id,active,starts_at,expires_at,usage_limit,usage_count,metadata
   FROM public.coupons WHERE upper(code)=${code} LIMIT 1`;
 if(rows.length!==1)throw new Error('CUPOM_NAO_ENCONTRADO');
 const coupon=rows[0],meta=coupon.metadata&&typeof coupon.metadata==='object'?coupon.metadata:{};
 if(!alreadyApplied){
  if(coupon.active!==true)throw new Error('CUPOM_INATIVO');
  if(coupon.starts_at&&new Date(coupon.starts_at).getTime()>Date.now())throw new Error('CUPOM_AINDA_NAO_VIGENTE');
  if(coupon.expires_at&&new Date(coupon.expires_at).getTime()<Date.now())throw new Error('CUPOM_EXPIRADO');
  if(coupon.usage_limit!=null&&Number(coupon.usage_count||0)>=Number(coupon.usage_limit))throw new Error('CUPOM_LIMITE_DE_USO_ATINGIDO');
 }
 if(meta.client_id&&String(meta.client_id)!==String(clientId))throw new Error('CUPOM_VINCULADO_A_OUTRO_CLIENTE');
 if(meta.client_name){
  const [client]=await sql`SELECT name FROM public.clients WHERE id=${clientId} LIMIT 1`;
  if(!client||String(client.name||'').trim().toLocaleLowerCase('pt-BR')!==String(meta.client_name).trim().toLocaleLowerCase('pt-BR'))throw new Error('CUPOM_VINCULADO_A_OUTRO_CLIENTE');
 }
 let discount=0;
 const type=String(coupon.type||'').toLowerCase(),value=Number(coupon.value||0);
 if(type==='percent')discount=Math.min(items.reduce((n,x)=>n+x.total,0),items.reduce((n,x)=>n+x.total,0)*value/100);
 else if(type==='fixed')discount=Math.min(items.reduce((n,x)=>n+x.total,0),value);
 else if(type==='service'){
  if(!coupon.service_id)throw new Error('CUPOM_DE_SERVICO_SEM_SERVICO_VINCULADO');
  discount=items.filter(x=>x.item_type==='service'&&String(x.service_id)===String(coupon.service_id)).reduce((n,x)=>n+x.total,0);
  if(discount<=0)throw new Error('CUPOM_NAO_APLICAVEL_AOS_ITENS_DA_COMANDA');
 }else throw new Error('TIPO_DE_CUPOM_NAO_RECONHECIDO');
 discount=Math.round(discount*100)/100;
 if(Math.abs(discount-Number(expectedDiscount||0))>0.01)throw new Error('DESCONTO_DO_CUPOM_NAO_CONFERE');
 return coupon;
}

export async function onRequest({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 if(!['POST','PATCH','DELETE'].includes(request.method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
 const origin=request.headers.get('Origin');try{if(!origin||new URL(origin).origin!==new URL(request.url).origin)return json({ok:false,error:'INVALID_ORIGIN'},403);}catch{return json({ok:false,error:'INVALID_ORIGIN'},403);}
 const sql=neon(env.NEON_DATABASE_URL);
 const auth=await authenticate(request,env,sql);
 if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 try{
  const user=await appUser(sql,auth);
  if(!user)return json({ok:false,error:'APPLICATION_USER_NOT_ACTIVE'},403);if(!permitted(user,request.method))return json({ok:false,error:'FORBIDDEN'},403);
  const body=await request.json();
  if(request.method==='DELETE'){
   if(!validUuid(body.id))return json({ok:false,error:'ID_REQUIRED'},400);
   const removed=await sql`
    WITH target AS MATERIALIZED (
     SELECT c.id FROM public.commands c
     WHERE c.id=${body.id} AND c.status='open'
       AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.command_id=c.id)
     FOR UPDATE
    ), removed_items AS (
     DELETE FROM public.command_items i USING target t WHERE i.command_id=t.id RETURNING i.id
    ), removed_command AS (
     DELETE FROM public.commands c USING target t
     WHERE c.id=t.id AND (SELECT count(*) FROM removed_items)>=0
     RETURNING c.id
    )
    SELECT c.id,(SELECT count(*) FROM removed_items)::int AS deleted_items FROM removed_command c
   `;
   if(removed.length!==1)return json({ok:false,error:'COMMAND_NOT_FOUND_NOT_OPEN_OR_HAS_PAYMENT',message:'A comanda não está aberta ou já possui um pagamento associado; não foi excluída.'},409);
   return json({ok:true,id:removed[0].id,deletedItems:Number(removed[0].deleted_items||0)});
  }
  if(request.method==='PATCH'&&['close','cancel'].includes(String(body.action||''))){
   if(!validUuid(body.id))return json({ok:false,error:'ID_REQUIRED'},400);
   if(body.action==='close'){
    const changed=await sql`
     UPDATE public.commands c
     SET status='awaiting_payment',closed_at=COALESCE(c.closed_at,now()),updated_at=now()
     WHERE c.id=${body.id} AND c.status IN ('open','in_service')
      AND c.total>0
      AND EXISTS (SELECT 1 FROM public.command_items i WHERE i.command_id=c.id)
      AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.command_id=c.id AND lower(btrim(p.status)) NOT IN ('cancelled','canceled','failed','refunded','expired','rejected'))
     RETURNING c.*
    `;
    if(changed.length!==1)return json({ok:false,error:'COMMAND_EMPTY_OR_HAS_ACTIVE_PAYMENT_OR_NOT_OPEN',message:'Para fechar, a comanda precisa estar aberta, ter itens e total maior que zero e não possuir cobrança ativa.'},409);
    return json({ok:true,command:changed[0]});
   }
   const changed=await sql`
    UPDATE public.commands c
    SET status='cancelled',closed_at=COALESCE(c.closed_at,now()),updated_at=now()
    WHERE c.id=${body.id} AND c.status IN ('open','in_service','awaiting_payment')
      AND NOT EXISTS (
       SELECT 1 FROM public.payments p
       WHERE p.command_id=c.id
         AND lower(btrim(p.status)) NOT IN ('cancelled','canceled','failed','refunded','expired','rejected')
      )
    RETURNING c.*
   `;
   if(changed.length!==1)return json({ok:false,error:'COMMAND_HAS_ACTIVE_PAYMENT_OR_NOT_CANCELLABLE',message:'A comanda não pode ser cancelada enquanto houver cobrança ativa ou quando já estiver encerrada.'},409);
   return json({ok:true,command:changed[0]});
  }
  const v=validate(body);
  const couponCode=String(body.coupon_code||'').trim().toUpperCase()||null;
  let oldCouponCode=null;
  if(request.method==='PATCH'){
   if(!validUuid(body.id))return json({ok:false,error:'ID_REQUIRED'},400);
   const current=await sql`SELECT id,discount_reason FROM public.commands WHERE id=${body.id} LIMIT 1`;
   if(!current.length)return json({ok:false,error:'COMMAND_NOT_FOUND_OR_NOT_OPEN'},409);
   const previous=String(current[0].discount_reason||'').trim().toUpperCase();
   if(previous)oldCouponCode=previous;
  }
  const sameCoupon=!!couponCode&&couponCode===oldCouponCode;
  if(couponCode)await validateCoupon(sql,couponCode,body.client_id,v.items,v.discount,sameCoupon);
  if(request.method==='POST'){
   const rows=await sql`
    WITH coupon_used AS (
     UPDATE public.coupons SET usage_count=usage_count+1,updated_at=now()
     WHERE code=${couponCode||''} AND ${!!couponCode}
       AND active=true
       AND (starts_at IS NULL OR starts_at<=now())
       AND (expires_at IS NULL OR expires_at>=now())
       AND (usage_limit IS NULL OR usage_count<usage_limit)
     RETURNING id
    ), new_command AS (
     INSERT INTO public.commands(client_id,professional_id,appointment_id,status,subtotal,discount,discount_reason,total,created_by)
     SELECT ${body.client_id},${body.professional_id},${body.appointment_id||null},'open',${v.subtotal},${v.discount},${couponCode||v.discount_reason},${v.total},${auth.id}
     WHERE ${!couponCode} OR EXISTS(SELECT 1 FROM coupon_used)
     RETURNING *
    ), new_items AS (
     INSERT INTO public.command_items(command_id,item_type,service_id,product_id,description,quantity,unit_price,professional_id,unit_cost,commission_percent)
     SELECT c.id,x.item_type,x.service_id,x.product_id,x.description,x.quantity,x.unit_price,x.professional_id,x.unit_cost,x.commission_percent
     FROM new_command c CROSS JOIN jsonb_to_recordset(${JSON.stringify(v.items)}::jsonb) AS x(item_type text,service_id uuid,product_id uuid,description text,quantity numeric,unit_price numeric,professional_id uuid,unit_cost numeric,commission_percent numeric)
     RETURNING *
    )
    SELECT row_to_json(c) AS command,COALESCE((SELECT json_agg(i ORDER BY i.created_at) FROM new_items i),'[]'::json) AS items,(SELECT count(*)::int FROM coupon_used) AS coupon_usage_count FROM new_command c
   `;
   if(!rows.length||!rows[0].command)return json({ok:false,error:couponCode?'COUPON_NOT_AVAILABLE':'COMMAND_CREATE_FAILED',message:couponCode?'O cupom não está mais disponível ou atingiu o limite de uso.':'Não foi possível criar a comanda.'},couponCode?409:500);
   if(couponCode&&Number(rows[0].coupon_usage_count)!==1)return json({ok:false,error:'COUPON_USAGE_NOT_CONFIRMED'},409);
   return json({ok:true,command:rows[0].command,items:rows[0].items},201);
  }
  if(!validUuid(body.id))return json({ok:false,error:'ID_REQUIRED'},400);
  const rows=await sql`
   WITH target AS MATERIALIZED (
    SELECT c.id FROM public.commands c
    WHERE c.id=${body.id} AND c.status IN ('open','in_service')
      AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.command_id=c.id AND lower(btrim(p.status)) NOT IN ('cancelled','canceled','failed','refunded','expired','rejected'))
    FOR UPDATE
   ), coupon_used AS (
    UPDATE public.coupons SET usage_count=usage_count+1,updated_at=now()
    WHERE code=${couponCode||''} AND ${!!couponCode&&!sameCoupon}
      AND active=true
      AND (starts_at IS NULL OR starts_at<=now())
      AND (expires_at IS NULL OR expires_at>=now())
      AND (usage_limit IS NULL OR usage_count<usage_limit)
      AND EXISTS(SELECT 1 FROM target)
    RETURNING id
   ), changed_command AS (
    UPDATE public.commands SET client_id=${body.client_id},professional_id=${body.professional_id},appointment_id=${body.appointment_id||null},subtotal=${v.subtotal},discount=${v.discount},discount_reason=${couponCode||v.discount_reason},total=${v.total},updated_at=now()
    WHERE id IN(SELECT id FROM target)
      AND (${!couponCode||sameCoupon} OR EXISTS(SELECT 1 FROM coupon_used))
    RETURNING *
   ), coupon_released AS (
    UPDATE public.coupons SET usage_count=GREATEST(usage_count-1,0),updated_at=now()
    WHERE code=${oldCouponCode||''} AND ${!!oldCouponCode&&oldCouponCode!==couponCode}
      AND EXISTS(SELECT 1 FROM changed_command)
    RETURNING id
   ), deleted_items AS (
    DELETE FROM public.command_items WHERE command_id IN (SELECT id FROM changed_command) RETURNING id
   ), new_items AS (
    INSERT INTO public.command_items(command_id,item_type,service_id,product_id,description,quantity,unit_price,professional_id,unit_cost,commission_percent)
    SELECT c.id,x.item_type,x.service_id,x.product_id,x.description,x.quantity,x.unit_price,x.professional_id,x.unit_cost,x.commission_percent
    FROM changed_command c CROSS JOIN (SELECT count(*) FROM deleted_items) gone CROSS JOIN jsonb_to_recordset(${JSON.stringify(v.items)}::jsonb) AS x(item_type text,service_id uuid,product_id uuid,description text,quantity numeric,unit_price numeric,professional_id uuid,unit_cost numeric,commission_percent numeric)
    RETURNING *
   )
   SELECT row_to_json(c) AS command,COALESCE((SELECT json_agg(i ORDER BY i.created_at) FROM new_items i),'[]'::json) AS items,
     (SELECT count(*)::int FROM coupon_used) AS coupon_usage_count,
     (SELECT count(*)::int FROM coupon_released) AS coupon_release_count
   FROM changed_command c
  `;
  if(!rows.length||!rows[0].command)return json({ok:false,error:couponCode&&!sameCoupon?'COUPON_NOT_AVAILABLE':'COMMAND_NOT_FOUND_OR_NOT_OPEN',message:couponCode&&!sameCoupon?'O cupom não está mais disponível ou atingiu o limite de uso.':'A comanda não está aberta ou já possui pagamento.'},409);
  if(couponCode&&!sameCoupon&&Number(rows[0].coupon_usage_count)!==1)return json({ok:false,error:'COUPON_USAGE_NOT_CONFIRMED'},409);
  return json({ok:true,command:rows[0].command,items:rows[0].items});
 }catch(error){const message=String(error?.message||error);console.error('EDDU_COMMAND_TRANSACTION_FAILED',message);return json({ok:false,error:message.startsWith('Selecione')||message.startsWith('Adicione')||message.startsWith('Limite')||message.startsWith('Tipo')||message.startsWith('Descrição')||message.startsWith('Confira')||message.startsWith('Serviço')||message.startsWith('Os totais')?'VALIDATION_FAILED':'COMMAND_TRANSACTION_FAILED',message},400);}
}
