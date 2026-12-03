import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_AUTH_URL='https://ep-royal-tooth-b42x1lhg.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_PREVIEW_HOST='qa-homologacao-v46-20261202.ed-du-terapia-da-beleza.pages.dev';
const QA_PREVIEW_SUFFIX='.ed-du-terapia-da-beleza.pages.dev';

const json=(data,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'no-store, private',
  'Vary':'Cookie, Authorization'
}});
const jwksCache=new Map();

function authBase(request,env){
  let hostname='';
  try{hostname=new URL(request.url).hostname.toLowerCase();}catch{}
  const isQaPreview=hostname===QA_PREVIEW_HOST||hostname.endsWith(QA_PREVIEW_SUFFIX);
  const configured=isQaPreview?QA_AUTH_URL:String(env?.NEON_AUTH_URL||DEFAULT_AUTH_URL);
  try{
    const url=new URL(configured.trim());
    if(url.protocol!=='https:'||!url.hostname.endsWith('.neon.tech')||!url.pathname.endsWith('/neondb/auth'))return isQaPreview?QA_AUTH_URL:DEFAULT_AUTH_URL;
    return url.toString().replace(/\\/+$/,'');
  }catch{
    return isQaPreview?QA_AUTH_URL:DEFAULT_AUTH_URL;
  }
}

function authJwks(base){
  let resolver=jwksCache.get(base);
  if(!resolver){
    resolver=createRemoteJWKSet(new URL(base+'/.well-known/jwks.json'));
    jwksCache.set(base,resolver);
  }
  return resolver;
}

async function session(request,env){
  const authorization=request.headers.get('Authorization')||'';
  const bearer=authorization.match(/^Bearer\\s+(.+)$/i);
  if(!bearer)return null;
  try{
    const issuer=authBase(request,env);
    const {payload}=await jwtVerify(bearer[1],authJwks(issuer),{issuer});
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

export async function onRequestGet({request,env}){
  try{
    if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
    const auth=await session(request,env);
    if(!auth)return json({ok:false,error:'UNAUTHORIZED'},401);

    const sql=neon(env.NEON_DATABASE_URL);
    const staff=await sql`SELECT id,auth_user_id,role,status,permissions FROM public.app_users
      WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email}
      ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;

    if(staff.length>1)return json({ok:false,error:'AMBIGUOUS_APPLICATION_ACCOUNT'},409);
    if(staff.length===1&&['active','ativo'].includes(String(staff[0].status||'').toLowerCase())&&!['client','cliente'].includes(String(staff[0].role||'').toLowerCase())){
      const user=staff[0];
      if(user.auth_user_id&&String(user.auth_user_id)!==auth.id)return json({ok:false,error:'ACCOUNT_LINK_CONFLICT'},409);
      if(!user.auth_user_id)await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now() WHERE id=${user.id} AND auth_user_id IS NULL`;
      return json({ok:true,role:String(user.role||'professional').toLowerCase(),permissions:user.permissions||[],emailVerified:auth.emailVerified});
    }

    if(!auth.emailVerified)return json({ok:true,role:'client_unverified',emailVerified:false,clientLinked:false});
    const clients=await sql`SELECT id,user_id FROM public.clients WHERE lower(email)=${auth.email} OR user_id::text=${auth.id} LIMIT 3`;
    if(clients.length>1)return json({ok:false,error:'CLIENT_EMAIL_MATCHES_MULTIPLE_RECORDS'},409);
    let client=clients[0]||null;
    if(client&&client.user_id&&String(client.user_id)!==auth.id)return json({ok:false,error:'CLIENT_ACCOUNT_ALREADY_LINKED'},409);
    if(client&&!client.user_id){
      const linked=await sql`UPDATE public.clients SET user_id=${auth.id},updated_at=now() WHERE id=${client.id} AND user_id IS NULL RETURNING id,user_id`;
      if(linked.length!==1)return json({ok:false,error:'CLIENT_LINK_RACE'},409);
      client=linked[0];
    }
    if(!client)return json({ok:true,role:'client_unlinked',emailVerified:true,clientLinked:false});

    const users=await sql`SELECT id,role FROM public.app_users WHERE lower(email)=${auth.email} OR auth_user_id=${auth.id} LIMIT 2`;
    if(users.length>1)return json({ok:false,error:'APPLICATION_ACCOUNT_CONFLICT'},409);
    if(users.length===0){
      await sql`INSERT INTO public.app_users(auth_user_id,name,email,role,status,permissions)
        SELECT ${auth.id},c.name,${auth.email},'client','Ativo','[]'::jsonb FROM public.clients c WHERE c.id=${client.id}
        ON CONFLICT(email) DO NOTHING`;
    }else if(['client','cliente'].includes(String(users[0].role||'').toLowerCase())){
      await sql`UPDATE public.app_users SET auth_user_id=${auth.id},status='Ativo',updated_at=now() WHERE id=${users[0].id} AND (auth_user_id IS NULL OR auth_user_id=${auth.id})`;
    }else return json({ok:false,error:'STAFF_ACCOUNT_CANNOT_BE_LINKED_AS_CLIENT'},409);

    return json({ok:true,role:'client',clientLinked:true,clientId:client.id,emailVerified:true});
  }catch(error){
    console.error('EDDU_PROFILE_SESSION_LOOKUP_FAILED',String(error?.code||error?.name||'DATABASE_ERROR'));
    return json({ok:false,error:'PROFILE_LOOKUP_FAILED'},503);
  }
}
