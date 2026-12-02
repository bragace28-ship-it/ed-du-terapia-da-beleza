import { neon } from '@neondatabase/serverless';

const QA_PREVIEW_HOST='ed-du-terapia-da-beleza-master-v46-qa.pages.dev';
const QA_BRANCH_ID='br-square-term-b4stibgs';
const PRODUCTION_BRANCH_ID='br-late-darkness-b4d18yt1';

function deploymentTarget(request){
  try{
    const host=new URL(request.url).hostname.toLowerCase();
    return host===QA_PREVIEW_HOST||host.endsWith('.'+QA_PREVIEW_HOST)?'qa':'production';
  }catch{return 'unknown';}
}

export async function onRequestGet({request,env}){
  const started=Date.now();
  const gateways={
    Asaas:Boolean(env?.ASAAS_API_KEY),
    PagBank:Boolean(env?.PAGBANK_TOKEN),
    Stripe:Boolean(env?.STRIPE_SECRET_KEY),
  };
  const target=deploymentTarget(request);
  if(target==='unknown'||!env?.NEON_DATABASE_URL){
    return Response.json({ok:false,service:'neon',transport:'serverless',status:503,reachable:false,latencyMs:Date.now()-started,environment:target,databaseTarget:'unverified',branchVerified:false,gatewayConfiguration:gateways},{status:503,headers:{'Cache-Control':'no-store'}});
  }
  try{
    const sql=neon(env.NEON_DATABASE_URL);
    const rows=await sql`SELECT current_setting('neon.branch_id',true) AS branch_id`;
    const actualBranch=String(rows?.[0]?.branch_id||'');
    const expectedBranch=target==='qa'?QA_BRANCH_ID:PRODUCTION_BRANCH_ID;
    const branchVerified=actualBranch===expectedBranch;
    if(!branchVerified){
      console.error('EDDU_DATABASE_BRANCH_MISMATCH',{target,branchVerified});
      return Response.json({ok:false,service:'neon',transport:'serverless',status:503,reachable:true,latencyMs:Date.now()-started,environment:target,databaseTarget:'mismatch',branchVerified:false,gatewayConfiguration:gateways},{status:503,headers:{'Cache-Control':'no-store'}});
    }
    return Response.json({ok:true,service:'neon',transport:'serverless',status:200,reachable:true,latencyMs:Date.now()-started,environment:target,databaseTarget:target,branchVerified:true,gatewayConfiguration:gateways},{status:200,headers:{'Cache-Control':'no-store'}});
  }catch(error){
    console.error('EDDU_HEALTH_DATABASE_VERIFICATION_FAILED',String(error?.message||error));
    return Response.json({ok:false,service:'neon',transport:'serverless',status:503,reachable:false,latencyMs:Date.now()-started,environment:target,databaseTarget:'unverified',branchVerified:false,gatewayConfiguration:gateways},{status:503,headers:{'Cache-Control':'no-store'}});
  }
}
