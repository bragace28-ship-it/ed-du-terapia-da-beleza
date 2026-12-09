import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
export async function onRequestGet({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'NEON_DATABASE_URL não configurada'},503);
 const auth=await getNeonAuthUser(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 if(!auth.email)return json({ok:false,error:'CLIENT_EMAIL_REQUIRED'},403);
 if(!auth.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403);
 const sql=neon(env.NEON_DATABASE_URL);
 const roles=await sql`SELECT id FROM public.app_users WHERE auth_user_id=${auth.id} AND lower(role) IN ('client','cliente') AND lower(status) IN ('ativo','active') LIMIT 2`;
 if(roles.length!==1)return json({ok:false,error:'CLIENT_ROLE_REQUIRED'},403);
 const result=await sql`
  SELECT c.id AS command_id,c.status AS command_status,c.total,c.subtotal,c.discount,c.discount_reason,c.created_at,
   COALESCE((SELECT json_agg(json_build_object('description',ci.description,'quantity',ci.quantity,'unit_price',ci.unit_price,'total',ci.total) ORDER BY ci.created_at)
    FROM public.command_items ci WHERE ci.command_id=c.id),'[]'::json) AS items,
   p.id AS payment_id,p.gateway,p.method,p.status AS payment_status,p.installments,
   COALESCE(p.metadata->>'checkoutUrl',p.metadata->>'manualLink') AS checkout_url,p.metadata->>'qrCode' AS qr_code,p.metadata->>'qrCodeBase64' AS qr_code_base64
  FROM public.clients cl
  JOIN public.commands c ON c.client_id=cl.id
  JOIN LATERAL (SELECT pay.* FROM public.payments pay WHERE pay.command_id=c.id AND upper(pay.status) IN ('CHECKOUT_PENDING','PENDING','AWAITING_PAYMENT','AWAITING_MANUAL_CONFIRMATION') AND NOT (lower(COALESCE(pay.gateway,''))='nubank' AND pay.method='TAP_TO_PAY') ORDER BY pay.created_at DESC LIMIT 1) p ON true
  WHERE cl.user_id::text=${auth.id} AND c.status IN ('payment_pending','awaiting_payment')
  ORDER BY c.created_at DESC
  LIMIT 50
 `;
 return json({ok:true,commands:result.map(row=>({...row,checkout_url:typeof row.checkout_url==='string'&&/^https:\/\//i.test(row.checkout_url)?row.checkout_url:null}))});
}
