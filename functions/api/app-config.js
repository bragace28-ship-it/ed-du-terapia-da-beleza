import { neon } from '@neondatabase/serverless';
const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const DEFAULT_DATA_API_URL='https://ep-sweet-meadow-b43jne0i.apirest.c-6.us-east-2.aws.neon.tech/neondb/rest/v1';
const json=(data,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'no-store, no-cache, must-revalidate, max-age=0',
  'Pragma':'no-cache',
  'X-Content-Type-Options':'nosniff'
}});
function endpoint(value,fallback,suffix){
  try{
    const url=new URL(String(value||fallback).trim());
    if(url.protocol!=='https:' || !url.hostname.endsWith('.neon.tech') || !url.pathname.endsWith(suffix)) return fallback;
    return url.toString().replace(/\\/+$/,'');
  }catch{return fallback;}
}
const QA_PREVIEW_SUFFIX='.ed-du-terapia-da-beleza-master-v46-qa.pages.dev';
const QA_AUTH_URL='https://ep-royal-tooth-b42x1lhg.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_DATA_API_URL='https://ep-royal-tooth-b42x1lhg.apirest.c-6.us-east-2.aws.neon.tech/neondb/rest/v1';
const QA_BRANCH_ID='br-square-term-b4stibgs';
export async function onRequest({request,env}){
  if(request.method!=='GET') return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
  const host=new URL(request.url).hostname.toLowerCase();
  const isQaPreview=host==='ed-du-terapia-da-beleza-master-v46-qa.pages.dev'||host.endsWith(QA_PREVIEW_SUFFIX);
  let qaAuthBypass=false;
  if(isQaPreview&&env?.EDDU_QA_UNAUTH_ENABLED==='true'&&env?.NEON_DATABASE_URL){
    try{
      const sql=neon(env.NEON_DATABASE_URL);
      const branch=await sql`SELECT current_setting('neon.branch_id',true) AS branch_id`;
      qaAuthBypass=String(branch?.[0]?.branch_id||'')===QA_BRANCH_ID;
    }catch(error){console.error('EDDU_QA_APP_CONFIG_BRANCH_CHECK_FAILED',String(error?.message||error));}
  }
  return json({
    ok:true,
    environment:isQaPreview?'qa-preview':'production',
    qaAuthBypass,
    authUrl:isQaPreview?QA_AUTH_URL:endpoint(env?.NEON_AUTH_URL,DEFAULT_AUTH_URL,'/neondb/auth'),
    dataApiUrl:isQaPreview?QA_DATA_API_URL:endpoint(env?.NEON_DATA_API_URL,DEFAULT_DATA_API_URL,'/neondb/rest/v1')
  });
}
