import { createRemoteJWKSet, jwtVerify } from 'jose';

const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_AUTH_URL='https://ep-royal-tooth-b42x1lhg.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_PREVIEW_HOST='qa-homologacao-v46-20261202.ed-du-terapia-da-beleza.pages.dev';
const QA_PREVIEW_SUFFIX='.ed-du-terapia-da-beleza.pages.dev';
const jwksCache=new Map();

function issuerForRequest(request,env){
  let hostname='';
  try{hostname=new URL(request.url).hostname.toLowerCase();}catch{}
  const qa=hostname===QA_PREVIEW_HOST||hostname.endsWith(QA_PREVIEW_SUFFIX);
  const candidate=qa?QA_AUTH_URL:String(env?.NEON_AUTH_URL||DEFAULT_AUTH_URL);
  try{
    const url=new URL(candidate.trim());
    if(url.protocol!=='https:'||!url.hostname.endsWith('.neon.tech')||!url.pathname.endsWith('/neondb/auth'))return qa?QA_AUTH_URL:DEFAULT_AUTH_URL;
    return url.toString().replace(/\/+$/,'');
  }catch{return qa?QA_AUTH_URL:DEFAULT_AUTH_URL;}
}
function resolverFor(issuer){
  let resolver=jwksCache.get(issuer);
  if(!resolver){
    resolver=createRemoteJWKSet(new URL(issuer+'/.well-known/jwks.json'));
    jwksCache.set(issuer,resolver);
  }
  return resolver;
}
export async function getNeonAuthUser(request,env){
  const authorization=request.headers.get('Authorization')||'';
  const bearer=authorization.match(/^Bearer\s+(.+)$/i);
  if(!bearer)return null;
  try{
    const issuer=issuerForRequest(request,env);
    const {payload}=await jwtVerify(bearer[1],resolverFor(issuer),{issuer});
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
