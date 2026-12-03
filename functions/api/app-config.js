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
    return url.toString().replace(/\/+$/,'');
  }catch{return fallback;}
}
const QA_PREVIEW_SUFFIX='.ed-du-terapia-da-beleza.pages.dev';
const QA_PREVIEW_HOST='qa-homologacao-v46-20261202.ed-du-terapia-da-beleza.pages.dev';
const QA_AUTH_URL='https://ep-royal-tooth-b42x1lhg.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_DATA_API_URL='https://ep-royal-tooth-b42x1lhg.apirest.c-6.us-east-2.aws.neon.tech/neondb/rest/v1';
const QA_BRANCH_ID='br-square-term-b4stibgs';
export async function onRequest({request,env}){
  if(request.method!=='GET') return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
  const host=new URL(request.url).hostname.toLowerCase();
  const isQaPreview=host===QA_PREVIEW_HOST||host.endsWith(QA_PREVIEW_SUFFIX);
  const flagPresent=typeof env?.EDDU_QA_UNAUTH_ENABLED==='string';
  const flagEnabled=env?.EDDU_QA_UNAUTH_ENABLED==='true';
  const neonUrlPresent=Boolean(env?.NEON_DATABASE_URL);
  let qaAuthBypass=false;
  let databaseBranchVerified=false;
  let databaseCheckFailed=false;
  let databaseCheckErrorType=null;
  let databaseCheckErrorCode=null;
  if(isQaPreview&&neonUrlPresent){
    try{
      const sql=neon(env.NEON_DATABASE_URL);
      const branch=await sql`SELECT current_setting('neon.branch_id',true) AS branch_id`;
      databaseBranchVerified=String(branch?.[0]?.branch_id||'')===QA_BRANCH_ID;
    }catch(error){
      databaseCheckFailed=true;
      databaseCheckErrorType=String(error?.name||'Error');
      const code=String(error?.cause?.code||error?.code||'');
      if(/^[A-Z0-9_]{1,40}$/.test(code))databaseCheckErrorCode=code;
      console.error('EDDU_QA_APP_CONFIG_BRANCH_CHECK_FAILED',{errorType:databaseCheckErrorType,errorCode:databaseCheckErrorCode,flagPresent,flagEnabled,neonUrlPresent,hostnameAllowed:isQaPreview,pagesBranch:env?.CF_PAGES_BRANCH||null});
    }
  }
  // QA preview may open the interface for visual inspection without a DB secret.
  // Every write-capable API must independently validate the QA branch in qa-auth.js.
  qaAuthBypass=isQaPreview&&flagEnabled;
  const qaWriteBypassReady=qaAuthBypass&&databaseBranchVerified&&neonUrlPresent;
  const failureReason=!isQaPreview?'hostname_not_allowed':!neonUrlPresent?'neon_database_url_missing':databaseCheckFailed?'database_branch_check_failed':!databaseBranchVerified?'database_branch_mismatch':!flagPresent?'qa_flag_missing':!flagEnabled?'qa_flag_not_true':null;
  console.info('EDDU_QA_APP_CONFIG_DIAGNOSTICS',{flagPresent,flagEnabled,neonUrlPresent,hostnameAllowed:isQaPreview,pagesBranch:env?.CF_PAGES_BRANCH||null,databaseBranchVerified,qaAuthBypass,failureReason});
  return json({
    ok:true,
    environment:isQaPreview?'qa-preview':'production',
    qaAuthBypass,
    qaWriteBypassReady,
    qaDiagnostics:{
      flagPresent,
      flagEnabled,
      neonUrlPresent,
      hostnameAllowed:isQaPreview,
      pagesBranch:env?.CF_PAGES_BRANCH||null,
      databaseBranchVerified,
      databaseCheckErrorType,
      databaseCheckErrorCode,
      failureReason
    },
    authUrl:isQaPreview?QA_AUTH_URL:endpoint(env?.NEON_AUTH_URL,DEFAULT_AUTH_URL,'/neondb/auth'),
    dataApiUrl:isQaPreview?QA_DATA_API_URL:endpoint(env?.NEON_DATA_API_URL,DEFAULT_DATA_API_URL,'/neondb/rest/v1')
  });
}
