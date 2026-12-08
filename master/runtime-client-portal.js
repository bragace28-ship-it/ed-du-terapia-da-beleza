/* ED & DU — isolated client portal data and in-app notifications. */
(function(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
 async function headers(){
  const result=await window.EDDU_NEON_REFRESH_SESSION?.();
  const s=result?.session||result?.data?.session||result;
  const token=s?.token||s?.accessToken||s?.access_token;
  if(!token)throw new Error('Sessão do cliente não encontrada.');
  return {Authorization:'Bearer '+token};
 }
 async function loadClientData(){
  if(window.__EDDU_USER_ROLE!=='client')return false;
  const response=await fetch('/api/client/dashboard',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...await headers()}});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||!payload.ok)throw new Error(payload.error||'Não foi possível carregar os dados do cliente.');
  const data=window.data||(window.data={});
  data.clients=[payload.client];
  const services=new Map(), appointmentServices=[];
  data.appointments=(payload.appointments||[]).map(a=>{
   const list=Array.isArray(a.services)?a.services:[];
   for(const service of list){services.set(service.id,service);appointmentServices.push({appointment_id:a.id,service_id:service.id});}
   return {...a,client_id:payload.client.id,client:payload.client.name,service_names:list.map(x=>x.name),service:list.map(x=>x.name).join(' + '),service_name:list.map(x=>x.name).join(' + '),professional:a.professional||'Profissional'};
  });
  data.services=[...services.values()];
  data.appointmentServices=appointmentServices;
  data.notifications=payload.notifications||[];
  window.__EDDU_CLIENT_DATA=payload;
  window.dispatchEvent(new CustomEvent('eddu-client-data-loaded',{detail:payload}));
  window.dispatchEvent(new CustomEvent('eddu-neon-data-loaded',{detail:{entity:'clients',rows:data.clients}}));
  window.dispatchEvent(new CustomEvent('eddu-neon-data-loaded',{detail:{entity:'services',rows:data.services}}));
  window.dispatchEvent(new CustomEvent('eddu-neon-data-loaded',{detail:{entity:'appointment_services',rows:data.appointmentServices}}));
  window.dispatchEvent(new CustomEvent('eddu-neon-data-loaded',{detail:{entity:'appointments',rows:data.appointments}}));
  return true;
 }
 window.EDDU_CLIENT_REFRESH=async function(){
  try{
   const ok=await loadClientData();
   if(ok&&typeof window.render==='function'){
    const current=document.getElementById('shade')?.classList.contains('show');
    if(current&&document.getElementById('view')?.textContent?.includes('Meus agendamentos'))window.render('appointments');
   }
   return ok;
  }catch(error){console.error('[EDDU] Client portal load failed:',error);try{window.toast?.('Área do cliente: '+String(error.message||error))}catch(_){}return false;}
 };
 window.addEventListener('eddu-neon-client-authenticated',()=>window.EDDU_CLIENT_REFRESH());
 window.addEventListener('eddu-neon-session-changed',event=>{
  if(event.detail?.authenticated&&window.__EDDU_USER_ROLE==='client')window.EDDU_CLIENT_REFRESH();
 });
 if(window.__EDDU_USER_ROLE==='client')setTimeout(()=>window.EDDU_CLIENT_REFRESH(),0);

 const priorPayments=window.views?.payments;
 async function loadNotices(){
  const node=document.getElementById('edduClientNotices');if(!node)return;
  try{
   const ok=await loadClientData();if(!ok)throw new Error('Entre com a conta de cliente vinculada.');
   const items=window.__EDDU_CLIENT_DATA?.notifications||[];
   node.innerHTML='<h3>Avisos do salão</h3>'+(items.length?items.map(n=>{const payUrl=typeof n.metadata?.checkout_url==='string'&&/^https:\/\//i.test(n.metadata.checkout_url)?n.metadata.checkout_url:'';return '<article class="card" style="margin:8px 0"><div class="row"><b>'+esc(n.title)+'</b><small>'+new Date(n.created_at).toLocaleString('pt-BR')+'</small></div><p>'+esc(n.message)+'</p>'+(payUrl?'<button type="button" class="btn primary full" data-eddu-client-pay="'+esc(payUrl)+'">Pagar agora</button>':'')+(n.read_at?'<small class="sub">Lida</small>':'<button class="btn" type="button" data-eddu-client-notice-read="'+esc(n.id)+'">Marcar como lida</button>')+'</article>'}).join(''):'<p class="sub">Você não possui avisos.</p>');
  }catch(error){node.innerHTML='<p class="sub">'+esc(error.message)+'</p>';}
 }
 if(window.views){
  window.views.payments=function(){
   const base=typeof priorPayments==='function'?priorPayments():'<h2>Pagamentos</h2>';
   setTimeout(loadNotices,0);
   return base+'<section id="edduClientNotices" style="margin-top:18px"><p class="sub">Carregando avisos…</p></section>';
  };
 }
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-client-notice-read]');if(!button)return;
  const id=button.getAttribute('data-eddu-client-notice-read');
  try{
   const response=await fetch('/api/client/dashboard',{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json',...await headers()},body:JSON.stringify({id})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok)throw new Error(result.error||'Não foi possível atualizar o aviso.');
   await window.EDDU_CLIENT_REFRESH();loadNotices();
  }catch(error){window.toast?.('Aviso: '+String(error.message||error));}
 });
 window.EDDU_CLIENT_PORTAL_RUNTIME_READY=true;
})();