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
export async function onRequest({request,env}){
  if(request.method!=='GET') return json({ok:false,error:'METHOD_NOT_ALLOWED'},405);
  return json({
    ok:true,
    authUrl:endpoint(env?.NEON_AUTH_URL,DEFAULT_AUTH_URL,'/neondb/auth'),
    dataApiUrl:endpoint(env?.NEON_DATA_API_URL,DEFAULT_DATA_API_URL,'/neondb/rest/v1')
  });
}
