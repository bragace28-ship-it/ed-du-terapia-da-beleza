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
   node.innerHTML='<h3>Avisos do salão</h3>'+(items.length?items.map(n=>'<article class="card" style="margin:8px 0"><div class="row"><b>'+esc(n.title)+'</b><small>'+new Date(n.created_at).toLocaleString('pt-BR')+'</small></div><p>'+esc(n.message)+'</p>'+(n.read_at?'<small class="sub">Lida</small>':'<button class="btn" type="button" data-eddu-client-notice-read="'+esc(n.id)+'">Marcar como lida</button>')+'</article>').join(''):'<p class="sub">Você não possui avisos.</p>');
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

 /* Real loyalty balance and redemption are read/written in Neon. The legacy local
    1,850-point simulation and generated client-side coupon pool are not authoritative. */
 const loyaltyUI=window.__EDDU_CLIENT_LOYALTY_UI=window.__EDDU_CLIENT_LOYALTY_UI||{busy:false,coupon:null,coupons:[],error:'',loading:false};
 function clientLoyaltyPoints(){
  const client=window.__EDDU_CLIENT_DATA?.client||window.data?.clients?.[0]||{};
  return Math.max(0,Math.floor(Number(client.loyalty_points)||0));
 }
 function loyaltyMoney(value){return money(value)}
 function loyaltyProfileReady(){return window.__EDDU_USER_ROLE==='client'&&!!window.__EDDU_CLIENT_DATA?.client?.id}
 window.EDDU_CLIENT_LOAD_LOYALTY=async function(){
  if(!loyaltyProfileReady()||loyaltyUI.loading)return false;
  loyaltyUI.loading=true;
  try{
   const response=await fetch('/api/client/loyalty',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...await headers()}});
   const payload=await response.json().catch(()=>({}));
   if(!response.ok||!payload.ok)throw new Error(payload.error||'Não foi possível carregar seus cupons.');
   loyaltyUI.coupons=Array.isArray(payload.coupons)?payload.coupons:[];
   const client=window.__EDDU_CLIENT_DATA.client;
   client.loyalty_points=Number(payload.client?.loyalty_points??client.loyalty_points??0);
   return true;
  }catch(error){
   loyaltyUI.error=String(error.message||error);
   console.error('[EDDU] loyalty coupon list failed',error);
   return false;
  }finally{loyaltyUI.loading=false;}
 };
 const clientCouponsMarkup=()=>{
  const active=loyaltyUI.coupons.filter(c=>c.active===true&&(!c.expires_at||new Date(c.expires_at).getTime()>Date.now()));
  if(!active.length)return '';
  return '<div class="card"><b>Meus cupons disponíveis</b>'+active.map(c=>'<div class="option"><span><b>'+esc(c.code)+'</b><small>Desconto '+loyaltyMoney(c.value)+' · válido até '+(c.expires_at?new Date(c.expires_at).toLocaleDateString('pt-BR'):'sem prazo informado')+'</small></span><button type="button" class="btn" onclick="copyCoupon(\\''+esc(c.code)+'\\')">Copiar</button></div>').join('')+'</div>';
 };
 if(window.state){
  delete window.state.points;
  delete window.state.lastCoupon;
  delete window.state.coupons;
 }
 try{delete window.EDDU_COUPON_POOL}catch(_){}
 window.views=window.views||{};
 window.views.loyalty=function(){
  if(window.__EDDU_USER_ROLE!=='client')return '<h2>Fidelidade</h2><p class="sub">Esta área está disponível no acesso do cliente.</p>';
  if(!loyaltyProfileReady())return '<h2>Fidelidade</h2><p class="sub">Carregando seus pontos reais do cadastro…</p>';
  const points=clientLoyaltyPoints();
  if(points>=1000){
   return '<h2>Trocar pontos por desconto</h2><p class="sub">Você tem <b>'+points.toLocaleString('pt-BR')+' pontos</b>. A troca utiliza todos os pontos disponíveis.</p>'+
    '<div class="card"><div class="row"><span>Pontos disponíveis</span><b>'+points.toLocaleString('pt-BR')+'</b></div>'+
    '<div class="row"><span>Valor do desconto</span><b class="money-good">'+loyaltyMoney(points/10)+'</b></div>'+
    '<div class="row"><span>Pontos após a troca</span><b>0</b></div></div>'+
    '<p class="sub"><b>Confirma a troca?</b> Os pontos só serão consumidos quando o Neon confirmar a criação do cupom único.</p>'+
    '<button id="edduRedeemLoyalty" class="btn primary full" type="button" '+(loyaltyUI.busy?'disabled':'')+' onclick="confirmLoyaltyRedeem()">✓ Confirmar troca de pontos</button>'+
    '<button class="btn full" type="button" onclick="closeSheet()">Cancelar</button>'+
    (loyaltyUI.error?'<p role="alert" style="color:#b42318">'+esc(loyaltyUI.error)+'</p>':'');
  }
  const missing=Math.max(0,1000-points);
  return '<h2>Fidelidade</h2><p class="sub">Seu saldo é consultado diretamente no cadastro do salão.</p>'+
   '<div class="card"><div class="row"><span>Pontos disponíveis</span><b>'+points.toLocaleString('pt-BR')+'</b></div>'+
   '<div class="row"><span>Valor disponível para desconto</span><b>'+loyaltyMoney(points/10)+'</b></div>'+
   '<div class="row"><span>Meta de resgate</span><b>1.000 pontos = R$ 100,00</b></div></div>'+
   '<p class="sub">'+(points===0?'Você ainda não possui pontos disponíveis.':'Faltam '+missing.toLocaleString('pt-BR')+' pontos para liberar a troca.')+' Pontos são atualizados conforme as regras de fidelidade do salão.</p>'+
   '<button class="btn full" type="button" onclick="openSheet(\\'clientReferral\\')">Indicar cliente</button>'+
   clientCouponsMarkup()+
   (loyaltyUI.error?'<p role="alert" style="color:#b42318">'+esc(loyaltyUI.error)+'</p>':'');
 };
 window.views.loyaltyCoupon=function(){
  const coupon=loyaltyUI.coupon||loyaltyUI.coupons[0]||null;
  if(!coupon?.code)return '<h2>Resgate não confirmado</h2><p class="sub">Nenhum cupom foi confirmado no Neon e nenhum ponto foi consumido. Volte à fidelidade e tente novamente.</p><button class="btn primary full" onclick="openSheet(\\'loyalty\\')">Voltar à fidelidade</button>';
  return '<h2>Seu cupom foi gerado</h2><p class="sub">O cupom e o resgate de pontos foram gravados no banco oficial.</p>'+
   '<div class="coupon-box"><div class="coupon-code" id="couponCode">'+esc(coupon.code)+'</div>'+
   '<p><b>Desconto: '+loyaltyMoney(coupon.discount)+'</b></p>'+
   (coupon.expiresAt?'<p class="sub">Válido até '+new Date(coupon.expiresAt).toLocaleDateString('pt-BR')+'</p>':'')+
   '<button class="btn primary full" type="button" onclick="copyCoupon()">Copiar cupom</button></div>'+
   '<div class="card"><b>Como usar</b><p class="sub">Informe este código ao profissional antes de concluir o pagamento da comanda. O desconto será aplicado somente após a validação do cupom.</p></div>'+
   '<button class="btn full" type="button" onclick="closeSheet()">Fechar</button>';
 };
 window.confirmLoyaltyRedeem=async function(){
  if(loyaltyUI.busy)return;
  if(!loyaltyProfileReady()){window.toast?.('Entre com sua conta de cliente vinculada para consultar seus pontos.');return;}
  const points=clientLoyaltyPoints();
  if(points<1000){loyaltyUI.error='São necessários pelo menos 1.000 pontos para realizar a troca.';window.render?.('loyalty');return;}
  loyaltyUI.busy=true;loyaltyUI.error='';
  const button=document.getElementById('edduRedeemLoyalty');
  if(button){button.disabled=true;button.textContent='Confirmando no Neon…';}
  try{
   const response=await fetch('/api/client/loyalty',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',...await headers()},body:'{}'});
   const payload=await response.json().catch(()=>({}));
   if(!response.ok||!payload.ok)throw new Error(payload.error||'Não foi possível confirmar o resgate no Neon.');
   if(!payload.coupon?.code||!Number.isFinite(Number(payload.coupon.discount)))throw new Error('O Neon não confirmou o código e o valor do cupom.');
   loyaltyUI.coupon=payload.coupon;
   const client=window.__EDDU_CLIENT_DATA.client;
   client.loyalty_points=Number(payload.pointsBalance||0);
   if(Array.isArray(window.data?.clients))window.data.clients=window.data.clients.map(row=>row.id===client.id?{...row,loyalty_points:client.loyalty_points}:row);
   window.toast?.('Cupom '+payload.coupon.code+' gravado no Neon.');
   try{await window.EDDU_CLIENT_REFRESH?.()}catch(refreshError){console.error('[EDDU] post-redemption refresh failed',refreshError);}
   try{await window.EDDU_CLIENT_LOAD_LOYALTY?.()}catch(refreshError){console.error('[EDDU] coupon refresh failed',refreshError);}
   window.openSheet('loyaltyCoupon');
  }catch(error){
   console.error('[EDDU] loyalty redemption failed',error);
   loyaltyUI.error='Não foi possível concluir o resgate. Seus pontos não foram consumidos.';
   window.toast?.(loyaltyUI.error);
   if(typeof window.render==='function')window.render('loyalty');
  }finally{
   loyaltyUI.busy=false;
   const current=document.getElementById('edduRedeemLoyalty');
   if(current)current.disabled=false;
  }
 };
 window.copyCoupon=async function(requestedCode){
  const code=String(requestedCode||loyaltyUI.coupon?.code||'');
  if(!code){window.toast?.('Não existe cupom confirmado para copiar.');return;}
  try{await navigator.clipboard.writeText(code);window.toast?.('Cupom copiado.');}
  catch(error){window.toast?.('Código do cupom: '+code);}
 };
 window.addEventListener('eddu-client-data-loaded',async()=>{
  await window.EDDU_CLIENT_LOAD_LOYALTY?.();
  const shade=document.getElementById('shade'),view=document.getElementById('view');
  if(shade?.classList.contains('show')&&/Fidelidade|Trocar pontos/.test(view?.textContent||''))window.openSheet('loyalty');
 });

 window.EDDU_CLIENT_PORTAL_RUNTIME_READY=true;
})();