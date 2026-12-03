import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';

const MIN_REDEMPTION_POINTS=1000;
const json=(data,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'no-store, private',
  'Vary':'Cookie, Authorization',
  'X-Content-Type-Options':'nosniff'
}});
function validOrigin(request){
  const origin=request.headers.get('Origin');
  try{return !!origin&&new URL(origin).origin===new URL(request.url).origin;}
  catch{return false;}
}
async function getClient(sql,user){
  const profiles=await sql\`SELECT id FROM public.app_users
    WHERE auth_user_id=\${user.id}
      AND lower(role) IN ('client','cliente')
      AND lower(status) IN ('ativo','active')
    LIMIT 2\`;
  if(profiles.length!==1)return {error:'CLIENT_ROLE_REQUIRED'};
  const clients=await sql\`SELECT id,name,email,phone,loyalty_points
    FROM public.clients
    WHERE user_id=\${user.id} AND active=true
    LIMIT 2\`;
  if(clients.length!==1)return {error:clients.length?'CLIENT_LINK_AMBIGUOUS':'CLIENT_NOT_LINKED'};
  return {client:clients[0]};
}
async function authenticate(request,env){
  if(!env.NEON_DATABASE_URL)return {error:'DATABASE_NOT_CONFIGURED',status:503};
  const user=await getNeonAuthUser(request,env);
  if(!user)return {error:'UNAUTHORIZED',status:401};
  if(!user.emailVerified)return {error:'EMAIL_NOT_VERIFIED',status:403};
  const sql=neon(env.NEON_DATABASE_URL);
  const result=await getClient(sql,user);
  if(result.error)return {error:result.error,status:403};
  return {user,sql,client:result.client};
}
export async function onRequestGet({request,env}){
  try{
    const auth=await authenticate(request,env);
    if(auth.error)return json({ok:false,error:auth.error},auth.status);
    const coupons=await auth.sql\`SELECT id,code,type,value,expires_at,active,usage_count,created_at
      FROM public.coupons
      WHERE metadata->>'source'='loyalty'
        AND metadata->>'client_id'=\${String(auth.client.id)}
      ORDER BY created_at DESC
      LIMIT 50\`;
    return json({
      ok:true,
      client:{id:auth.client.id,name:auth.client.name,loyalty_points:Number(auth.client.loyalty_points||0)},
      coupons
    });
  }catch(error){
    console.error('EDDU_CLIENT_LOYALTY_GET_FAILED',String(error?.code||error?.name||'DATABASE_ERROR'));
    return json({ok:false,error:'LOYALTY_LOOKUP_FAILED'},503);
  }
}
export async function onRequestPost({request,env}){
  if(!validOrigin(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
  try{
    const auth=await authenticate(request,env);
    if(auth.error)return json({ok:false,error:auth.error},auth.status);
    const rows=await auth.sql\`
      WITH target AS MATERIALIZED (
        SELECT id,loyalty_points
        FROM public.clients
        WHERE id=\${auth.client.id} AND user_id=\${auth.user.id} AND active=true
        FOR UPDATE
      ),
      redeemed AS (
        UPDATE public.clients AS c
        SET loyalty_points=0,updated_at=now()
        FROM target AS t
        WHERE c.id=t.id AND t.loyalty_points>=\${MIN_REDEMPTION_POINTS}
        RETURNING c.id AS client_id,c.loyalty_points AS points_balance
      ),
      redeemed_points AS (
        SELECT r.client_id,t.loyalty_points AS points_redeemed,r.points_balance
        FROM redeemed AS r
        JOIN target AS t ON t.id=r.client_id
      ),
      account AS (
        INSERT INTO public.loyalty_accounts(client_id,points_balance)
        SELECT r.client_id,r.points_balance FROM redeemed_points AS r
        ON CONFLICT(client_id) DO UPDATE
          SET points_balance=EXCLUDED.points_balance,updated_at=now()
        RETURNING id,client_id
      ),
      new_coupon AS (
        INSERT INTO public.coupons(
          code,type,value,active,starts_at,expires_at,usage_limit,usage_count,metadata
        )
        SELECT
          'EDDU-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
          'fixed',
          round(r.points_redeemed::numeric/10,2),
          true,
          now(),
          now()+interval '30 days',
          1,
          0,
          jsonb_build_object(
            'source','loyalty',
            'client_id',r.client_id::text,
            'points_redeemed',r.points_redeemed,
            'discount_amount',round(r.points_redeemed::numeric/10,2)
          )
        FROM redeemed_points AS r
        RETURNING id,code,type,value,expires_at,metadata
      ),
      ledger AS (
        INSERT INTO public.loyalty_transactions(loyalty_account_id,points,reason)
        SELECT a.id,-r.points_redeemed,'Resgate de desconto: cupom '||c.code
        FROM redeemed_points AS r
        JOIN account AS a ON a.client_id=r.client_id
        JOIN new_coupon AS c ON c.metadata->>'client_id'=r.client_id::text
        RETURNING id,loyalty_account_id,points
      )
      SELECT
        c.id AS coupon_id,c.code,c.type,c.value,c.expires_at,
        r.client_id,r.points_redeemed,r.points_balance,
        a.id AS loyalty_account_id,l.id AS transaction_id
      FROM redeemed_points AS r
      JOIN account AS a ON a.client_id=r.client_id
      JOIN new_coupon AS c ON c.metadata->>'client_id'=r.client_id::text
      JOIN ledger AS l ON l.loyalty_account_id=a.id
    \`;
    if(rows.length!==1){
      const current=await auth.sql\`SELECT loyalty_points FROM public.clients
        WHERE id=\${auth.client.id} AND user_id=\${auth.user.id} AND active=true LIMIT 1\`;
      const pointsBalance=Number(current[0]?.loyalty_points||0);
      if(!current.length)return json({ok:false,error:'CLIENT_NOT_LINKED'},403);
      return json({ok:false,error:'INSUFFICIENT_POINTS',minimum:MIN_REDEMPTION_POINTS,pointsBalance},409);
    }
    const row=rows[0];
    return json({
      ok:true,
      pointsRedeemed:Number(row.points_redeemed),
      pointsBalance:Number(row.points_balance),
      coupon:{id:row.coupon_id,code:row.code,type:row.type,discount:Number(row.value),expiresAt:row.expires_at},
      transactionId:row.transaction_id
    },201);
  }catch(error){
    console.error('EDDU_CLIENT_LOYALTY_REDEEM_FAILED',String(error?.code||error?.name||'DATABASE_ERROR'));
    return json({ok:false,error:'LOYALTY_REDEMPTION_FAILED'},500);
  }
}
