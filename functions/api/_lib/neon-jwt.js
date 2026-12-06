import { createRemoteJWKSet, jwtVerify } from 'jose';

const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_AUTH_URL='https://ep-royal-tooth-b42x1lhg.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_PREVIEW_HOST='qa-homologacao-v46-20261202.ed-du-terapia-da-beleza.pages.dev';
const jwksCache=new Map();

function authConfigForRequest(request,env){
  let hostname='';
  try{hostname=new URL(request.url).hostname.toLowerCase();}catch{}
  const qa=hostname===QA_PREVIEW_HOST;
  const candidate=qa?QA_AUTH_URL:String(env?.NEON_AUTH_URL||DEFAULT_AUTH_URL);
  const fallback=()=>qa?{issuer:new URL(QA_AUTH_URL).origin,authUrl:QA_AUTH_URL}:{issuer:new URL(DEFAULT_AUTH_URL).origin,authUrl:DEFAULT_AUTH_URL};
  try{
    const url=new URL(candidate.trim());
    if(url.protocol!=='https:'||!url.hostname.endsWith('.neon.tech')||!url.pathname.endsWith('/neondb/auth'))return fallback();
    // O JWT traz como iss só o host do Neon Auth, sem o caminho /neondb/auth; o JWKS continua no caminho completo.
    return {issuer:url.origin,authUrl:url.toString().replace(/\/+$/,'')};
  }catch{return fallback();}
}
function resolverFor(authUrl){
  let resolver=jwksCache.get(authUrl);
  if(!resolver){
    resolver=createRemoteJWKSet(new URL(authUrl+'/.well-known/jwks.json'));
    jwksCache.set(authUrl,resolver);
  }
  return resolver;
}
export async function getNeonAuthUser(request,env){
  const authorization=request.headers.get('Authorization')||'';
  const bearer=authorization.match(/^Bearer\s+(.+)$/i);
  if(!bearer)return null;
  try{
    const {issuer,authUrl}=authConfigForRequest(request,env);
    const {payload}=await jwtVerify(bearer[1],resolverFor(authUrl),{issuer});
    if(!payload?.sub)return null;
    return {
      id:String(payload.sub),
      email:String(payload.email||'').trim().toLowerCase(),
      emailVerified:payload.emailVerified===true||payload.email_verified===true
    };
  }catch(error){
    console.warn('EDDU_AUTH_TOKEN_REJECTED',String(error?.code||error?.name||'JWT_INVALID'));
    return null;
  }
}
