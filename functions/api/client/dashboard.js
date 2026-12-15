import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from '../_lib/neon-jwt.js';
import { clientSafeAnamnesis, clientSafeGalleryRow } from '../_lib/anamnesis-media.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','Vary':'Cookie, Authorization'}});
async function isLinkedClient(sql,user){
 const rows=await sql`SELECT id FROM public.app_users
  WHERE auth_user_id=${user.id} AND lower(role) IN ('client','cliente')
    AND lower(status) IN ('ativo','active') LIMIT 2`;
 return rows.length===1;
}
export async function onRequestGet({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const user=await getNeonAuthUser(request,env);if(!user)return json({ok:false,error:'UNAUTHORIZED'},401);if(!user.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403);
 const sql=neon(env.NEON_DATABASE_URL);
 if(!await isLinkedClient(sql,user))return json({ok:false,error:'CLIENT_ROLE_REQUIRED'},403);
 const clients=await sql`SELECT id,name,email,phone FROM public.clients WHERE user_id=${user.id} LIMIT 2`;
 if(clients.length!==1)return json({ok:false,error:clients.length?'CLIENT_LINK_AMBIGUOUS':'CLIENT_NOT_LINKED'},403);
 const client=clients[0];
 const appointments=await sql`
  SELECT a.id,a.starts_at,a.ends_at,a.status,a.notes,
   COALESCE((SELECT json_agg(json_build_object('id',s.id,'name',s.name) ORDER BY s.name)
    FROM public.appointment_services aps JOIN public.services s ON s.id=aps.service_id WHERE aps.appointment_id=a.id),'[]'::json) AS services,
   p.name AS professional
  FROM public.appointments a LEFT JOIN public.professionals p ON p.id=a.professional_id
  WHERE a.client_id=${client.id}
  ORDER BY a.starts_at DESC LIMIT 100
 `;
 const commands=await sql`
  SELECT c.id,c.status,c.total,c.subtotal,c.discount,c.created_at,
   COALESCE((SELECT json_agg(json_build_object('description',i.description,'quantity',i.quantity,'total',i.total) ORDER BY i.created_at)
    FROM public.command_items i WHERE i.command_id=c.id),'[]'::json) AS items
  FROM public.commands c WHERE c.client_id=${client.id}
  ORDER BY c.created_at DESC LIMIT 50
 `;
 const notifications=await sql`SELECT id,type,title,message,metadata,read_at,created_at
   FROM public.notifications WHERE user_id=${user.id} ORDER BY created_at DESC LIMIT 50`;
 const loyalty=await sql`SELECT points_balance FROM public.loyalty_accounts WHERE client_id=${client.id} LIMIT 1`;
 // Anamnese do cliente (etapa 3): SÓ a parte feita para ele — nota do
 // profissional para o cliente (objective), data, vínculo com o atendimento
 // e referências de mídia já no Drive. Relato do dia/análise (analysis),
 // fórmula e anotações privadas nem são selecionados aqui; clientSafe*
 // filtra de novo na saída (defesa em profundidade).
 const anamnesisRows=await sql`SELECT id,client_id,objective,files,created_at
   FROM public.anamneses WHERE client_id=${client.id}
   ORDER BY created_at DESC LIMIT 100`;
 const galleryRows=await sql`SELECT id,client_id,title,caption,before_ref,after_ref,collage_ref,created_at
   FROM public.before_after_gallery WHERE client_id=${client.id}
   ORDER BY created_at DESC LIMIT 100`;
 return json({ok:true,client,appointments,commands,notifications,
  anamneses:anamnesisRows.map(clientSafeAnamnesis).filter(Boolean),
  beforeAfterGallery:galleryRows.map(clientSafeGalleryRow).filter(Boolean),
  loyaltyPoints:loyalty.length?Number(loyalty[0].points_balance||0):0});
}
export async function onRequestPatch({request,env}){
 if(!env.NEON_DATABASE_URL)return json({ok:false,error:'DATABASE_NOT_CONFIGURED'},503);
 const user=await getNeonAuthUser(request,env);if(!user)return json({ok:false,error:'UNAUTHORIZED'},401);if(!user.emailVerified)return json({ok:false,error:'EMAIL_NOT_VERIFIED'},403);
 const origin=request.headers.get('Origin');try{if(!origin||new URL(origin).origin!==new URL(request.url).origin)return json({ok:false,error:'INVALID_ORIGIN'},403);}catch{return json({ok:false,error:'INVALID_ORIGIN'},403);}
 let body;try{body=await request.json()}catch{return json({ok:false,error:'INVALID_BODY'},400);}
 if(!body.id)return json({ok:false,error:'NOTIFICATION_ID_REQUIRED'},400);
 const sql=neon(env.NEON_DATABASE_URL);
 if(!await isLinkedClient(sql,user))return json({ok:false,error:'CLIENT_ROLE_REQUIRED'},403);
 const rows=await sql`UPDATE public.notifications SET read_at=now() WHERE id=${body.id} AND user_id=${user.id} RETURNING id,read_at`;
 if(!rows.length)return json({ok:false,error:'NOTIFICATION_NOT_FOUND'},404);
 return json({ok:true,notification:rows[0]});
}
