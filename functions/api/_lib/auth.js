const DEFAULT_AUTH_URL='https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_AUTH_URL='https://ep-royal-tooth-b42x1lhg.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
const QA_PREVIEW_HOST='qa-homologacao-v46-20261202.ed-du-terapia-da-beleza.pages.dev';
const QA_PREVIEW_SUFFIX='.ed-du-terapia-da-beleza.pages.dev';

export function authUrlForRequest(request,env){
  let hostname='';
  try{hostname=new URL(request?.url).hostname.toLowerCase();}catch{}
  if(hostname===QA_PREVIEW_HOST||hostname.endsWith(QA_PREVIEW_SUFFIX))return QA_AUTH_URL;
  return String(env?.NEON_AUTH_URL||DEFAULT_AUTH_URL).replace(/\/+$/,'');
}
