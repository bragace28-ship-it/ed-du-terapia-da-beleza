import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';

/* ED & DU — caixa de cobranças do cliente para a PRÉ-VISUALIZAÇÃO do salão
   (defeito 22:05 b). O profissional usa "Ver app do cliente" com a sessão da
   equipe; a caixa real (/api/client/commands) exige conta de cliente vinculada
   com e-mail verificado e por isso devolve EMAIL_NOT_VERIFIED nessa sessão.
   Este endpoint NÃO relaxa a caixa real: ele só responde à equipe ativa
   (app_users com papel de equipe), para um clientId explícito, em leitura.
   A caixa real continua exigindo cliente vinculado e e-mail verificado. */
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STAFF_ROLES=['admin','owner','super_admin','administrator','professional','manager','receptionist','finance'];
export async function onRequestGet({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'NEON_DATABASE_URL não configurada'},503);
 const auth=await getNeonAuthUser(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
 const clientId=new URL(request.url).searchParams.get('clientId')||'';
 if(!UUID.test(clientId))return json({ok:false,error:'CLIENT_ID_REQUIRED'},400);
 const sql=neon(env.NEON_DATABASE_URL);
 // Leitura apenas: nenhum vínculo é criado ou alterado aqui.
 const staff=await sql`SELECT id,auth_user_id,role,status FROM public.app_users WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email} ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
 if(staff.length!==1)return json({ok:false,error:'STAFF_ROLE_REQUIRED'},403);
 const member=staff[0];
 if(!STAFF_ROLES.includes(String(member.role||'').toLowerCase()))return json({ok:false,error:'STAFF_ROLE_REQUIRED'},403);
 if(member.auth_user_id&&String(member.auth_user_id)!==auth.id)return json({ok:false,error:'STAFF_ROLE_REQUIRED'},403);
 if(!member.auth_user_id&&!auth.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403); // casou só pelo e-mail
 if(!['active','ativo'].includes(String(member.status||'').toLowerCase()))return json({ok:false,error:'STAFF_ROLE_REQUIRED'},403);
 if(member.auth_user_id&&String(member.auth_user_id)!==auth.id)return json({ok:false,error:'STAFF_ROLE_REQUIRED'},403);
 const clients=await sql`SELECT id,name,email,phone FROM public.clients WHERE id=${clientId} LIMIT 1`;
 if(!clients.length)return json({ok:false,error:'CLIENT_NOT_FOUND'},404);
 const result=await sql`
  SELECT c.id AS command_id,c.status AS command_status,c.total,c.subtotal,c.discount,c.discount_reason,c.created_at,
   COALESCE((SELECT json_agg(json_build_object('description',ci.description,'quantity',ci.quantity,'unit_price',ci.unit_price,'total',ci.total) ORDER BY ci.created_at)
    FROM public.command_items ci WHERE ci.command_id=c.id),'[]'::json) AS items,
   p.id AS payment_id,p.gateway,p.method,p.status AS payment_status,p.installments,
   p.metadata->>'checkoutUrl' AS checkout_url,p.installments,p.metadata->>'installmentsMode' AS installments_mode,p.metadata->>'installmentsLabel' AS installments_label,p.metadata->>'qrCode' AS qr_code,p.metadata->>'qrCodeBase64' AS qr_code_base64
  FROM public.commands c
  LEFT JOIN LATERAL (SELECT pay.* FROM public.payments pay WHERE pay.command_id=c.id AND upper(pay.status) IN ('CHECKOUT_PENDING','PENDING','AWAITING_PAYMENT') ORDER BY pay.created_at DESC LIMIT 1) p ON true
  WHERE c.client_id=${clientId} AND c.status IN ('payment_pending','awaiting_payment')
  ORDER BY c.created_at DESC
  LIMIT 50
 `;
 return json({ok:true,preview:true,client:clients[0],commands:result.map(row=>({...row,checkout_url:typeof row.checkout_url==='string'&&/^https:\/\//i.test(row.checkout_url)?row.checkout_url:null}))});
}
