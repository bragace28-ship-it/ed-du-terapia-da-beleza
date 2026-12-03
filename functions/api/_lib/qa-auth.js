const QA_PREVIEW_SUFFIX='.ed-du-terapia-da-beleza-master-v46-qa.pages.dev';
const QA_PREVIEW_HOST='ed-du-terapia-da-beleza-master-v46-qa.pages.dev';
const QA_BRANCH_ID='br-square-term-b4stibgs';
const QA_ADMIN_EMAILS=['bragace28@gmail.com','fedgard67@gmail.com'];

export async function qaAdminForRequest(request,env,sql){
  if(env?.EDDU_QA_UNAUTH_ENABLED!=='true'||!env?.NEON_DATABASE_URL||typeof sql!=='function')return null;
  let host='';
  try{host=new URL(request.url).hostname.toLowerCase();}catch{return null;}
  if(host!==QA_PREVIEW_HOST&&!host.endsWith(QA_PREVIEW_SUFFIX))return null;
  try{
    const branchRows=await sql`SELECT current_setting('neon.branch_id',true) AS branch_id`;
    if(String(branchRows?.[0]?.branch_id||'')!==QA_BRANCH_ID)return null;
    const rows=await sql`
      SELECT auth_user_id AS id,lower(email) AS email
      FROM public.app_users
      WHERE lower(email) IN ('bragace28@gmail.com','fedgard67@gmail.com')
        AND lower(role)='admin'
        AND lower(status) IN ('active','ativo')
        AND auth_user_id IS NOT NULL
      ORDER BY lower(email)
      LIMIT 1
    `;
    if(rows.length!==1||!rows[0].id||!rows[0].email)return null;
    return {id:String(rows[0].id),email:String(rows[0].email).trim().toLowerCase(),qaBypass:true};
  }catch(error){
    console.error('EDDU_QA_AUTH_BYPASS_REJECTED',String(error?.message||error));
    return null;
  }
}
