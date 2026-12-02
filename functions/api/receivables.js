import { neon } from '@neondatabase/serverless';
import { authUrlForRequest } from './_lib/auth.js';

const DEFAULT_AUTH_URL = 'https://ep-royal-tooth-b42x1lhg.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89abAB][0-9a-f]{3}-[0-9a-f]{12}$/;
const json = (data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const clean = value => String(value ?? '').trim();
const money = value => Math.round(Number(value || 0) * 100) / 100;

function validOrigin(request){
  const origin=request.headers.get('Origin');
  try{return !!origin && new URL(origin).origin===new URL(request.url).origin;}catch{return false;}
}
async function authenticate(request,env){
  const authorization=request.headers.get('Authorization')||'',cookie=request.headers.get('Cookie')||'';
  if(!cookie&&!/^Bearer\s+\S+/i.test(authorization))return null;
  const headers=new Headers({Accept:'application/json'});
  if(cookie)headers.set('Cookie',cookie);
  if(authorization)headers.set('Authorization',authorization);
  try{
    const response=await fetch(authUrlForRequest(request,env)+'/get-session',{headers,signal:AbortSignal.timeout(8000),redirect:'error'});
    if(!response.ok)return null;
    const payload=await response.json().catch(()=>({}));
    if(!payload?.user?.id||!payload?.session)return null;
    if(payload.session.expiresAt&&new Date(payload.session.expiresAt).getTime()<=Date.now())return null;
    return {id:String(payload.user.id),email:clean(payload.user.email).toLowerCase()};
  }catch(error){
    console.warn('EDDU_RECEIVABLES_AUTH_UNAVAILABLE',String(error?.message||error));
    return null;
  }
}
async function applicationUser(sql,auth){
  const rows=await sql`SELECT id,auth_user_id,name,email,role,status,permissions
    FROM public.app_users
    WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email}
    ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
  if(rows.length!==1)return null;
  let user=rows[0];
  if(!['active','ativo'].includes(String(user.status||'').toLowerCase()))return null;
  if(String(user.email||'').trim().toLowerCase()!==auth.email)return null;
  if(user.auth_user_id&&String(user.auth_user_id)!==auth.id)return null;
  if(!user.auth_user_id){
    const linked=await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now()
      WHERE id=${user.id} AND auth_user_id IS NULL
      RETURNING id,auth_user_id,name,email,role,status,permissions`;
    if(linked.length!==1)return null;
    user=linked[0];
  }
  return user;
}
function canManage(user){
  const role=String(user?.role||'').toLowerCase();
  if(['admin','owner','super_admin','administrator'].includes(role))return true;
  if(!['manager','finance'].includes(role))return false;
  const p=user?.permissions;
  if(Array.isArray(p))return p.includes('*')||p.includes('finance')||p.includes('finance.*')||p.includes('finance.read')||p.includes('finance.create')||p.includes('finance.update');
  return !!(p && typeof p === 'object' && (
    p['*'] === true ||
    p.finance === true ||
    p['finance.*'] === true ||
    p.finance?.['*'] === true ||
    p.finance?.read === true ||
    p.finance?.create === true ||
    p.finance?.update === true
  ));
}
function validDate(value){
  const date=String(value||'').slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(new Date(date+'T12:00:00').getTime()))throw new Error('Informe uma data válida.');
  return date;
}
async function listReceivables(sql){
  return await sql`
    SELECT r.*,
      c.name AS client_name,
      c.email AS client_email,
      COALESCE((SELECT json_agg(json_build_object('id',i.id,'installment_no',i.installment_no,'amount',i.amount,'due_at',i.due_at,'paid_at',i.paid_at,'status',i.status) ORDER BY i.installment_no)
        FROM public.receivable_installments i WHERE i.receivable_id=r.id),'[]'::json) AS installments
    FROM public.receivables r
    LEFT JOIN public.clients c ON c.id=r.client_id
    ORDER BY CASE WHEN r.status IN ('Cancelada','cancelled') THEN 1 ELSE 0 END,
      r.due_at ASC NULLS LAST,r.created_at DESC
    LIMIT 500
  `;
}
async function createReceivable(sql,auth,body){
  const description=clean(body.description);
  const total=money(body.total_amount??body.amount);
  const dueAt=validDate(body.due_at);
  const clientId=clean(body.client_id)||null;
  const commandId=clean(body.command_id)||null;
  const method=clean(body.method||'Outro');
  const count=Math.max(1,Math.min(24,Number(body.installments_count||1)));
  if(!description)throw new Error('Informe a descrição da cobrança.');
  if(!(total>0)||!Number.isFinite(total))throw new Error('Informe um valor maior que zero.');
  if(clientId&&!UUID.test(clientId))throw new Error('Cliente inválido.');
  if(commandId&&!UUID.test(commandId))throw new Error('Comanda inválida.');
  const base=Math.floor((total/count)*100)/100;
  const installments=[];
  for(let n=1;n<=count;n++){
    const source=new Date(dueAt+'T12:00:00');
    const day=source.getDate();
    const target=new Date(source.getFullYear(),source.getMonth()+n-1,1,12);
    const lastDay=new Date(target.getFullYear(),target.getMonth()+1,0,12).getDate();
    target.setDate(Math.min(day,lastDay));
    const date=target.getFullYear()+'-'+String(target.getMonth()+1).padStart(2,'0')+'-'+String(target.getDate()).padStart(2,'0');
    installments.push({installment_no:n,amount:n===count?money(total-base*(count-1)):base,due_at:date});
  }
  const rows=await sql.query(`
    WITH created AS (
      INSERT INTO public.receivables(client_id,command_id,description,total_amount,paid_amount,due_at,status,method,metadata)
      VALUES($1,$2,$3,$4,0,$5,'Em aberto',$6,$7::jsonb)
      RETURNING *
    ), added AS (
      INSERT INTO public.receivable_installments(receivable_id,installment_no,amount,due_at,status)
      SELECT c.id,x.installment_no,x.amount,x.due_at,'Em aberto'
      FROM created c
      CROSS JOIN jsonb_to_recordset($8::jsonb) AS x(installment_no integer,amount numeric,due_at date)
      RETURNING id
    )
    SELECT c.*,(SELECT count(*)::int FROM added) AS installment_count FROM created c
  `,[clientId,commandId,description,total,dueAt,method,JSON.stringify({created_by:auth.id}),JSON.stringify(installments)]);
  if(!rows.length)throw new Error('Não foi possível gravar a cobrança no Neon.');
  return rows[0];
}
async function recordPayment(sql,auth,body){
  const id=clean(body.id||body.receivable_id);
  const amount=money(body.payment_amount??body.amount);
  const method=clean(body.method||'Outro');
  const notes=clean(body.notes).slice(0,500);
  const paidAtRaw=clean(body.paid_at);
  const paidAt=paidAtRaw&&Number.isFinite(new Date(paidAtRaw).getTime())?new Date(paidAtRaw).toISOString():new Date().toISOString();
  if(!UUID.test(id))throw new Error('Cobrança inválida.');
  if(!(amount>0)||!Number.isFinite(amount))throw new Error('Informe um valor de recebimento maior que zero.');
  const rows=await sql`
    WITH target AS (
      SELECT * FROM public.receivables WHERE id=${id} AND status NOT IN ('Cancelada','cancelled','Paga','Pago') FOR UPDATE
    ), updated AS (
      UPDATE public.receivables r SET
        paid_amount=r.paid_amount+${amount},
        status=CASE WHEN r.paid_amount+${amount}>=r.total_amount THEN 'Paga' ELSE 'Parcial' END,
        metadata=jsonb_set(COALESCE(r.metadata,'{}'::jsonb),'{payments}',
          COALESCE(r.metadata->'payments','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
            'amount',${amount},'paid_at',${paidAt}::timestamptz,'method',${method},'notes',${notes}
          )),true),
        updated_at=now()
      FROM target t
      WHERE r.id=t.id AND ${amount}<=t.total_amount-t.paid_amount
      RETURNING r.*
    ), ledger AS (
      INSERT INTO public.financial_transactions(type,direction,command_id,client_id,description,amount,due_date,paid_at,status,category,metadata,created_by)
      SELECT 'receivable','in',u.command_id,u.client_id,u.description,${amount},u.due_at,${paidAt}::timestamptz,'paid','receivable_payment',
        jsonb_build_object('receivable_id',u.id::text,'method',${method},'notes',${notes}),${auth.id}::uuid
      FROM updated u
      RETURNING id
    ), allocation AS (
      SELECT i.id,
        SUM(i.amount) OVER(ORDER BY i.installment_no ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cumulative,
        SUM(i.amount) OVER(ORDER BY i.installment_no ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS previous_cumulative
      FROM public.receivable_installments i JOIN updated u ON u.id=i.receivable_id
    ), changed_installments AS (
      UPDATE public.receivable_installments i SET
        status=CASE WHEN u.paid_amount>=a.cumulative THEN 'Paga'
          WHEN u.paid_amount>COALESCE(a.previous_cumulative,0) THEN 'Parcial' ELSE 'Em aberto' END,
        paid_at=CASE WHEN u.paid_amount>=a.cumulative THEN ${paidAt}::timestamptz ELSE NULL END
      FROM allocation a,updated u WHERE i.id=a.id
      RETURNING i.id
    )
    SELECT u.*,
      (SELECT count(*)::int FROM ledger) AS ledger_rows,
      (SELECT count(*)::int FROM changed_installments) AS changed_installments
    FROM updated u
  `;
  if(!rows.length)throw new Error('Recebimento maior que o saldo pendente ou cobrança não encontrada.');
  return rows[0];
}
async function cancelReceivable(sql,id){
  if(!UUID.test(id))throw new Error('Cobrança inválida.');
  const rows=await sql`
    WITH changed AS (
      UPDATE public.receivables SET status='Cancelada',updated_at=now()
      WHERE id=${id} AND paid_amount=0 AND status NOT IN ('Paga','Pago','Cancelada','cancelled')
      RETURNING id
    ), installments AS (
      UPDATE public.receivable_installments i SET status='Cancelada'
      FROM changed c WHERE i.receivable_id=c.id RETURNING i.id
    )
    SELECT c.id,(SELECT count(*)::int FROM installments) AS installments_cancelled FROM changed c
  `;
  if(!rows.length)throw new Error('Somente cobranças sem recebimentos podem ser canceladas.');
  return rows[0];
}
async function updateReceivable(sql,body){
  const id=clean(body.id);if(!UUID.test(id))throw new Error('Cobrança inválida.');
  const description=clean(body.description);const dueAt=validDate(body.due_at);const method=clean(body.method||'Outro');
  if(!description)throw new Error('Informe a descrição da cobrança.');
  const rows=await sql`
    WITH changed AS (
      UPDATE public.receivables SET description=${description},due_at=${dueAt},method=${method},updated_at=now()
      WHERE id=${id} AND status NOT IN ('Cancelada','cancelled','Paga','Pago') AND paid_amount=0
      RETURNING *
    ), shifted AS (
      UPDATE public.receivable_installments i
      SET due_at=(c.due_at+make_interval(months=>i.installment_no-1))::date
      FROM changed c WHERE i.receivable_id=c.id
      RETURNING i.id
    )
    SELECT c.*,(SELECT count(*)::int FROM shifted) AS installments_updated FROM changed c
  `;
  if(!rows.length)throw new Error('Cobrança não encontrada, já paga, cancelada ou com recebimento registrado.');
  return rows[0];
}
async function deleteReceivable(sql,id){
  if(!UUID.test(id))throw new Error('Cobrança inválida.');
  const rows=await sql`
    DELETE FROM public.receivables WHERE id=${id} AND paid_amount=0 AND status='Cancelada'
    RETURNING id
  `;
  if(!rows.length)throw new Error('Somente cobranças canceladas e sem recebimento podem ser excluídas.');
  return rows[0];
}
export async function onRequest({request,env}){
  if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
  const method=request.method.toUpperCase();
  if(!['GET','POST','PATCH','DELETE'].includes(method))return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
  if(method!=='GET'&&!validOrigin(request))return json({ok:false,error:'INVALID_ORIGIN'},403);
  const auth=await authenticate(request,env);if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);
  try{
    const sql=neon(env.NEON_DATABASE_URL),user=await applicationUser(sql,auth);
    if(!user||!canManage(user))return json({ok:false,error:'FORBIDDEN'},403);
    if(method==='GET')return json({ok:true,receivables:await listReceivables(sql)});
    let body={};try{body=await request.json()}catch{return json({ok:false,error:'INVALID_BODY'},400);}
    if(!body||typeof body!=='object'||Array.isArray(body))return json({ok:false,error:'INVALID_BODY'},400);
    if(method==='POST'){
      if(body.action==='payment')return json({ok:true,receivable:await recordPayment(sql,auth,body)});
      if(body.action==='cancel')return json({ok:true,receivable:await cancelReceivable(sql,clean(body.id))});
      return json({ok:true,receivable:await createReceivable(sql,auth,body)},201);
    }
    if(method==='PATCH')return json({ok:true,receivable:await updateReceivable(sql,body)});
    return json({ok:true,deleted:await deleteReceivable(sql,clean(body.id))});
  }catch(error){
    const message=String(error?.message||error);
    const status=['UNAUTHORIZED','FORBIDDEN'].includes(message)?(message==='UNAUTHORIZED'?401:403):400;
    console.error('EDDU_RECEIVABLES_API_ERROR',message);
    return json({ok:false,error:message},status);
  }
}