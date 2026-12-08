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
/* ED & DU — identidade real do cliente (defeitos do teste 22:05, item c).
   A home do cliente é uma arte estática com "Olá, Mariana." e "340 pontos"
   gravados na imagem. Estes overlays cobrem os dados fictícios com o nome e
   os pontos reais do cliente escolhido (prévia do salão ou conta vinculada).
   Sem identidade conhecida, mostram "Olá!" e "—": nunca um nome ou saldo
   inventado. Os documentos também passam a vir do Neon (termos e anamneses
   do cliente), com estado vazio quando não há registros. */
(function clientIdentityOverlays(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmtInt=v=>Number(v||0).toLocaleString('pt-BR');
 function ensureStyles(){
  if(document.getElementById('eddu-client-identity-css'))return;
  const style=document.createElement('style');style.id='eddu-client-identity-css';
  style.textContent=
   '#client{container-type:inline-size}#eddu-old-home{container-type:inline-size}'+
   '.eddu-identity-greeting{position:absolute;left:5%;top:13.5%;width:90%;height:10.0%;z-index:120;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;background:linear-gradient(180deg,#fff,#fdfaff);border-radius:12px;padding:0 2%;box-sizing:border-box;font-weight:800;color:#2b1245;font-size:6.4cqw;line-height:1.1;overflow:hidden}'+
   '.eddu-identity-greeting .eddu-identity-line{display:block;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
   '.eddu-identity-greeting .eddu-identity-name{color:#7b2fbe;overflow:hidden;text-overflow:ellipsis}'+
   '.eddu-identity-greeting .eddu-identity-sub{display:block;width:100%;font-size:2.9cqw;line-height:1.25;font-weight:600;color:#6d6573;white-space:normal}'+
   '.eddu-identity-greeting.eddu-identity-greeting--old{top:15.0%;height:4.8%;width:64%}'+
   '.eddu-identity-points{position:absolute;left:5%;top:24.8%;width:90%;height:15.8%;z-index:120;background:#fff;border-radius:18px;box-shadow:0 6px 18px rgba(89,33,117,.10);border:1px solid rgba(111,50,151,.10);padding:2% 3.5%;box-sizing:border-box;color:#2b1245}'+
   '.eddu-identity-points .eddu-ip-head{display:flex;align-items:center;gap:2%}'+
   '.eddu-identity-points .eddu-ip-star{flex:0 0 auto;width:9cqw;height:9cqw;max-width:44px;max-height:44px;border-radius:50%;background:linear-gradient(145deg,#b53be8,#6e21b2);color:#fff;display:flex;align-items:center;justify-content:center;font-size:5cqw}'+
   '.eddu-identity-points .eddu-ip-label{font-size:2.7cqw;font-weight:800;letter-spacing:.4px;color:#5b3a68}'+
   '.eddu-identity-points .eddu-ip-value{font-size:7cqw;font-weight:900;color:#5b1b86;line-height:1.05}'+
   '.eddu-identity-points .eddu-ip-total{font-size:3.4cqw;color:#6d6573;font-weight:700}'+
   '.eddu-identity-points .eddu-ip-redeem{margin-left:auto;flex:0 0 auto;display:flex;align-items:center;gap:4px;border:1px solid #e3d3ee;border-radius:999px;background:#fbf6fe;color:#5b1b86;font-size:2.9cqw;font-weight:800;padding:1.6cqw 2.4cqw;white-space:nowrap}'+
   '.eddu-identity-points .eddu-ip-bar{height:8px;border-radius:99px;background:#efe9f2;margin-top:1.4%;overflow:hidden}'+
   '.eddu-identity-points .eddu-ip-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#a92ddd,#22c55e)}'+
   '.eddu-identity-points .eddu-ip-caption{font-size:2.9cqw;color:#5b3a68;margin-top:1.2%;text-align:center}'+
   '.eddu-next-appt{position:absolute;left:4%;top:80.0%;width:92%;height:6.0%;z-index:40;display:flex;align-items:center;gap:3%;background:#fff;border-radius:16px;box-shadow:0 6px 18px rgba(89,33,117,.10);border:1px solid rgba(111,50,151,.10);padding:0 3.5%;box-sizing:border-box;color:#2b1245;overflow:hidden}'+
   '.eddu-next-appt .eddu-na-icon{flex:0 0 auto;width:9cqw;height:9cqw;max-width:44px;max-height:44px;border-radius:50%;background:linear-gradient(145deg,#b53be8,#6e21b2);color:#fff;display:flex;align-items:center;justify-content:center;font-size:5cqw}'+
   '.eddu-next-appt .eddu-na-text{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}'+
   '.eddu-next-appt .eddu-na-label{font-size:2.4cqw;font-weight:800;letter-spacing:.4px;color:#5b3a68}'+
   '.eddu-next-appt .eddu-na-line{display:block;font-size:3.4cqw;font-weight:700;color:#2b1245;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
   '.eddu-next-appt .eddu-na-cta{flex:0 0 auto;border:0;border-radius:999px;background:linear-gradient(165deg,#fbeea9,#d4af37);color:#2a1245;font-size:2.9cqw;font-weight:800;padding:1.6cqw 2.4cqw;cursor:pointer;white-space:nowrap}';
  document.head.appendChild(style);
 }
 function currentClientIdentity(){
  const previewId=window.__EDDU_CLIENT_PREVIEW_ID||null;
  if(previewId){
   const row=Array.isArray(window.data?.clients)?window.data.clients.find(x=>x.id===previewId):null;
   return {id:previewId,name:row?.name||window.__EDDU_CLIENT_PREVIEW_NAME||null,source:'preview'};
  }
  if(window.__EDDU_USER_ROLE==='client'){
   const c=window.__EDDU_CLIENT_DATA?.client||window.__EDDU_CLIENT_PROFILE||null;
   return {id:c?.id||null,name:c?.name||null,source:'client'};
  }
  return null;
 }
 function currentLoyaltyPoints(identity){
  if(!identity)return null;
  if(identity.source==='preview'){
   if(window.__EDDU_NEON_CONNECTED!==true)return null;
   const rows=Array.isArray(window.data?.loyaltyAccounts)?window.data.loyaltyAccounts:[];
   const row=rows.find(x=>x.client_id===identity.id);
   return row?Number(row.points_balance||0):0;
  }
  const p=window.__EDDU_CLIENT_DATA?.loyaltyPoints;
  return typeof p==='number'?p:null;
 }
 function staffName(){
  const s=window.__EDDU_NEON_SESSION_DATA||{};
  const name=s?.user?.name||s?.session?.user?.name||s?.data?.session?.user?.name||'';
  return String(name||'').trim()||null;
 }
 function renderGreeting(host,identity){
  ensureStyles();
  if(!host)return;
  let el=host.querySelector(':scope > .eddu-identity-greeting');
  if(!el){el=document.createElement('div');el.className='eddu-identity-greeting';host.appendChild(el);}
  const isOld=host.id==='eddu-old-home';
  el.classList.toggle('eddu-identity-greeting--old',isOld);
  const name=identity?.name||null;
  const line=name?('Olá, <span class="eddu-identity-name">'+esc(name)+'.</span>'):'Olá!';
  // Rodada 3: na área do cliente a saudação vira 2 linhas (saudação + subtítulo
  // vivo, mesma frase da arte) para cobrir também o subtítulo impresso e
  // afastar o texto da lótus. Na tela antiga (--old) continua 1 linha.
  el.innerHTML=isOld?line:('<span class="eddu-identity-line">'+line+'</span><span class="eddu-identity-sub">Cuide de você. Seu próximo momento de bem-estar está aqui.</span>');
 }
 function renderPoints(identity){
  ensureStyles();
  const host=document.getElementById('client');
  if(!host)return;
  let el=host.querySelector(':scope > .eddu-identity-points');
  if(!el){el=document.createElement('div');el.className='eddu-identity-points';host.appendChild(el);}
  const points=currentLoyaltyPoints(identity);
  if(points===null){
   el.innerHTML='<div class="eddu-ip-head"><span class="eddu-ip-star">★</span><span><span class="eddu-ip-label">PONTOS FIDELIDADE</span><br><span class="eddu-ip-value">—</span> <span class="eddu-ip-total">/ 1.000</span></span></div><div class="eddu-ip-bar"><div class="eddu-ip-fill" style="width:0%"></div></div><p class="eddu-ip-caption">Seus pontos aparecem aqui após o primeiro atendimento.<br>A cada atendimento você soma pontos. 1.000 pontos = R$ 100,00 de desconto.</p>';
   return;
  }
  const pct=Math.max(0,Math.min(100,points/10));
  const caption=points>=1000?'Você já pode trocar seus pontos! 🎉':'Faltam '+fmtInt(1000-points)+' pontos para resgatar seu prêmio! ✨';
  el.innerHTML='<div class="eddu-ip-head"><span class="eddu-ip-star">★</span><span><span class="eddu-ip-label">PONTOS FIDELIDADE</span><br><span class="eddu-ip-value">'+fmtInt(points)+'</span> <span class="eddu-ip-total">/ 1.000</span></span><span class="eddu-ip-redeem">🎁 Troque por R$ 100,00 ›</span></div><div class="eddu-ip-bar"><div class="eddu-ip-fill" style="width:'+pct+'%"></div></div><p class="eddu-ip-caption">'+esc(caption)+'</p>';
 }
 /* Rodada 3: cartão vivo "Próximo atendimento" na faixa branca entre a grade
    de atalhos e a barra inferior. Só dados reais do Neon (sync da prévia ou
    conta vinculada); sem identidade conhecida ou sem agendamento futuro,
    estado vazio honesto com botão de agendar. Nunca inventa agendamento. */
 function nextAppointmentFor(identity){
  if(!identity||!identity.id)return null;
  const lists=[];
  if(Array.isArray(window.data?.appointments))lists.push(window.data.appointments);
  const cd=window.__EDDU_CLIENT_DATA?.appointments;
  if(Array.isArray(cd))lists.push(cd);
  const now=Date.now();
  const skip=/cancel|conclu|no_show/i;
  let best=null,bestT=Infinity;
  const seen=new Set();
  for(const list of lists)for(const a of list){
   if(!a||!a.id||seen.has(a.id))continue;
   seen.add(a.id);
   if(a.client_id&&a.client_id!==identity.id)continue;
   if(a.status&&skip.test(String(a.status)))continue;
   const t=a.starts_at?Date.parse(a.starts_at):NaN;
   if(!isFinite(t)||t<=now||t>=bestT)continue;
   best=a;bestT=t;
  }
  return best;
 }
 function apptServiceName(a){
  if(a.service)return a.service;
  if(Array.isArray(a.service_names)&&a.service_names.length)return a.service_names.join(' + ');
  const links=Array.isArray(window.data?.appointmentServices)?window.data.appointmentServices.filter(x=>x.appointment_id===a.id):[];
  const names=links.map(l=>{const s=Array.isArray(window.data?.services)?window.data.services.find(x=>x.id===l.service_id):null;return s?s.name:null;}).filter(Boolean);
  return names.length?names.join(' + '):'Atendimento';
 }
 function apptProfessional(a){
  if(a.professional)return a.professional;
  const p=Array.isArray(window.data?.professionals)?window.data.professionals.find(x=>x.id===a.professional_id):null;
  return p&&p.name?p.name:'Profissional';
 }
 function renderNextAppt(identity){
  ensureStyles();
  const host=document.getElementById('client');
  if(!host)return;
  let el=host.querySelector(':scope > .eddu-next-appt');
  if(!el){el=document.createElement('div');el.className='eddu-next-appt';host.appendChild(el);}
  const appt=nextAppointmentFor(identity);
  if(!appt){
   el.innerHTML='<span class="eddu-na-icon">📅</span><span class="eddu-na-text"><span class="eddu-na-label">PRÓXIMO ATENDIMENTO</span><span class="eddu-na-line">Você não tem agendamentos futuros.</span></span><button class="eddu-na-cta" type="button" onclick="openSheet(\'booking\')">Agendar atendimento</button>';
   return;
  }
  const d=new Date(appt.starts_at);
  const when=d.toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'short'})+' · '+d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
  el.innerHTML='<span class="eddu-na-icon">📅</span><span class="eddu-na-text"><span class="eddu-na-label">PRÓXIMO ATENDIMENTO</span><span class="eddu-na-line">'+esc(when)+' — '+esc(apptServiceName(appt))+' · '+esc(apptProfessional(appt))+'</span></span>';
 }
 function update(){
  const identity=currentClientIdentity();
  renderGreeting(document.getElementById('client'),identity);
  renderPoints(identity);
  renderNextAppt(identity);
  const points=currentLoyaltyPoints(identity);
  if(typeof points==='number'&&window.state)window.state.points=points;
  const oldHome=document.getElementById('eddu-old-home');
  if(oldHome&&!oldHome.hidden){
   const name=staffName();
   renderGreeting(oldHome,name?{name}:null);
  }
 }
 window.EDDU_CLIENT_IDENTITY_REFRESH=update;
 window.addEventListener('eddu-client-data-loaded',()=>setTimeout(update,50));
 window.addEventListener('eddu-neon-client-authenticated',()=>setTimeout(update,50));
 window.addEventListener('eddu-neon-session-changed',()=>setTimeout(update,50));
 window.addEventListener('eddu-neon-sync-complete',()=>setTimeout(update,50));
 window.addEventListener('eddu-neon-data-loaded',event=>{
  if(['clients','loyalty_accounts','appointments','appointment_services','services'].includes(event.detail?.entity))setTimeout(update,50);
 });
 setTimeout(update,400);
})();

/* Documentos do cliente a partir do Neon (defeito 22:05, item c): termos e
   anamneses do cliente escolhido; estado vazio quando não há registros.
   A lista fictícia ("Termo assinado · Mariana") não é mais exibida na área
   do cliente nem na pré-visualização do salão. */
(function clientDocumentsFromNeon(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const priorDocuments=window.views?.documents;
 if(!window.views)return;
 window.views.documents=function(){
  const previewId=window.__EDDU_CLIENT_PREVIEW_ID||null;
  const isClient=window.__EDDU_USER_ROLE==='client';
  if(!previewId&&!isClient)return typeof priorDocuments==='function'?priorDocuments():'<h2>Meus documentos</h2>';
  const clientId=previewId||window.__EDDU_CLIENT_DATA?.client?.id||window.__EDDU_CLIENT_PROFILE?.id||null;
  const terms=Array.isArray(window.data?.terms)?window.data.terms.filter(t=>!clientId||t.client_id===clientId):[];
  const anamneses=Array.isArray(window.data?.anamneses)?window.data.anamneses.filter(a=>!clientId||a.client_id===clientId):[];
  const dateOf=v=>{try{return new Date(v).toLocaleDateString('pt-BR')}catch(_){return ''}};
  const rows=[];
  for(const a of anamneses.slice().sort((x,y)=>String(y.created_at||'').localeCompare(String(x.created_at||'')))){
   rows.push('<div class="option"><span><b>Anamnese e histórico</b><small>Registro do atendimento'+(a.created_at?' · '+esc(dateOf(a.created_at)):'')+'</small></span></div>');
  }
  for(const t of terms.slice().sort((x,y)=>String(y.created_at||'').localeCompare(String(x.created_at||'')))){
   rows.push('<div class="option"><span><b>Termo de responsabilidade</b><small>'+esc(t.status||'Registrado')+(t.created_at?' · '+esc(dateOf(t.created_at)):'')+'</small></span></div>');
  }
  return '<h2>Meus documentos</h2><p class="sub">Documentos, termos e histórico do cliente.</p>'+
   (rows.length?rows.join(''):'<p class="sub">Você ainda não possui documentos registrados.</p>');
 };
})();

 window.EDDU_CLIENT_PORTAL_RUNTIME_READY=true;
})();