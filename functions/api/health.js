import { neon } from '@neondatabase/serverless';

export async function onRequestGet({env}){
  const started=Date.now();
  const gateways={
    Asaas:Boolean(env?.ASAAS_API_KEY),
    PagBank:Boolean(env?.PAGBANK_TOKEN),
    Stripe:Boolean(env?.STRIPE_SECRET_KEY),
  };
  if(!env?.NEON_DATABASE_URL){
    return Response.json({ok:false,service:'neon',transport:'serverless',status:503,reachable:false,latencyMs:Date.now()-started,error:'NEON_DATABASE_URL não configurada',gatewayConfiguration:gateways},{status:503,headers:{'Cache-Control':'no-store'}});
  }
  let databaseEndpoint='unknown';
  try{
    const host=new URL(env.NEON_DATABASE_URL).hostname;
    databaseEndpoint=host.split('.')[0]||'unknown';
  }catch{}
  try{
    const sql=neon(env.NEON_DATABASE_URL);
    await sql`select 1 as ok`;
    return Response.json({ok:true,service:'neon',transport:'serverless',status:200,reachable:true,latencyMs:Date.now()-started,databaseEndpoint,gatewayConfiguration:gateways},{status:200,headers:{'Cache-Control':'no-store'}});
  }catch(error){
    return Response.json({ok:false,service:'neon',transport:'serverless',status:503,reachable:false,latencyMs:Date.now()-started,error:'Neon database unreachable',detail:String(error?.message||error),gatewayConfiguration:gateways},{status:503,headers:{'Cache-Control':'no-store'}});
  }
}