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
  // Etapa 3: anamnese (só a parte do cliente, já filtrada no servidor) e
  // galeria antes/depois do próprio cliente, para a tela de documentos.
  data.anamneses=Array.isArray(payload.anamneses)?payload.anamneses:[];
  data.beforeAfterGallery=Array.isArray(payload.beforeAfterGallery)?payload.beforeAfterGallery:[];
  // Guia home care + termo da própria cliente (documentos).
  data.terms=Array.isArray(payload.documents)?payload.documents:[];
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
/* ED & DU — identidade real do cliente (defeitos do teste 22:05, item c;
   redesign dourado dez/2026: as telas viraram DOM real — não há mais arte
   estática com nome e pontos fictícios para cobrir). Estes blocos
   mostram o nome e os pontos reais do cliente escolhido (prévia do salão
   ou conta vinculada). Sem identidade conhecida, mostram "Olá!" e "—":
   nunca um nome ou saldo inventado. Os documentos também passam a vir do
   Neon (termos e anamneses do cliente), com estado vazio quando não há
   registros. O selo VIP só aparece quando o dado do cliente tem o campo. */
(function clientIdentityOverlays(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmtInt=v=>Number(v||0).toLocaleString('pt-BR');
 /* Frente 6 (dez/2026): cartão VIP colorido com as cores da lótus — rosa, roxo, azul e dourado — claro, nunca escuro; a borda e os detalhes dourados mantêm a identidade. O canto roxo-escuro do cartão antigo (defeito da rodada 3) some. */
 function ensureStyles(){
  if(document.getElementById('eddu-client-identity-css'))return;
  const style=document.createElement('style');style.id='eddu-client-identity-css';
  style.textContent=
   /* Lote dez/2026: container-type removido — nenhum cqw é usado e ele prendia o fixed da etapa do cliente. */
   '.eddu-identity-greeting{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;font-family:Georgia,\'Times New Roman\',serif;font-weight:700;color:#7a5c14;font-size:clamp(26px,6.5vw,34px);line-height:1.2;min-height:56px}'+
   '.eddu-identity-greeting .eddu-identity-line{display:block;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
   '.eddu-identity-greeting .eddu-identity-name{color:#6e21b2}'+
   '.eddu-identity-greeting .eddu-identity-line{background:linear-gradient(180deg,#8a6d1b 0%,#d4af37 45%,#f3d97a 62%,#b8912a 100%);-webkit-background-clip:text;background-clip:text;color:transparent}'+
   '.eddu-identity-greeting .eddu-identity-line .eddu-identity-name{color:transparent}'+
	'.eddu-identity-greeting--old{font-size:clamp(25px,6vw,43px);line-height:1.2;min-height:36px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center;color:#96712e}' +
	'.eddu-identity-greeting--old .eddu-identity-name{color:#96712e}' +
   '.eddu-identity-greeting .eddu-identity-vip{display:inline-block;vertical-align:middle;margin-left:6px;padding:3px 9px;border-radius:999px;background:linear-gradient(180deg,#fdf3c4,#d4af37);color:#2a1245;font:800 11px/1.3 Arial,sans-serif;letter-spacing:1px}'+
   '.eddu-identity-greeting .eddu-identity-sub{display:block;width:100%;font-family:Arial,sans-serif;font-size:13px;line-height:1.3;font-weight:600;color:#6d5a2e;white-space:normal}'+
   '.eddu-identity-points{background:radial-gradient(120% 90% at 15% 0%,rgba(255,255,255,.65) 0%,rgba(255,255,255,0) 45%),linear-gradient(135deg,#fbcfe8 0%,#f9a8d4 20%,#c084fc 45%,#818cf8 70%,#fde68a 100%);border:2px solid #d4af37;border-radius:24px;box-shadow:0 8px 18px rgba(90,40,120,.35),inset 0 0 0 1px rgba(255,255,255,.45);padding:16px 16px 14px;box-sizing:border-box;color:#2a1245}'+
   '.eddu-identity-points .eddu-ip-viphead{display:flex;align-items:center;justify-content:space-between;gap:8px}'+
   '.eddu-identity-points .eddu-ip-brand{font-family:Georgia,\'Times New Roman\',serif;font-size:20px;font-weight:700;letter-spacing:1px;color:#2a1245}'+
   '.eddu-identity-points .eddu-ip-brand small{display:block;font-size:9px;letter-spacing:3px;color:#4a2358;margin-top:1px}'+
   '.eddu-identity-points .eddu-ip-vip{font:800 12px/1 Arial,sans-serif;letter-spacing:2px;color:#2a1245;background:linear-gradient(180deg,#fdf3c4,#d4af37);border-radius:999px;padding:6px 10px}'+
   '.eddu-identity-points .eddu-ip-lotus{display:block;width:96px;height:auto;margin:6px auto 0;filter:drop-shadow(0 0 12px rgba(236,72,153,.55))}'+
   '.eddu-identity-points .eddu-ip-head{display:flex;align-items:center;gap:8px;margin-top:8px}'+
   '.eddu-identity-points .eddu-ip-star{flex:0 0 auto;width:40px;height:40px;border-radius:50%;background:linear-gradient(145deg,#ec4899,#8b5cf6);color:#fde68a;display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 3px 8px rgba(139,92,246,.5)}'+
   '.eddu-identity-points .eddu-ip-label{font-size:11px;font-weight:800;letter-spacing:.4px;color:#4a2358}'+
   '.eddu-identity-points .eddu-ip-value{font-size:32px;font-weight:900;color:#2a1245;line-height:1.05}'+
   '.eddu-identity-points .eddu-ip-total{font-size:13px;color:#4a2358;font-weight:700}'+
   '.eddu-identity-points .eddu-ip-redeem{margin-left:auto;flex:0 0 auto;display:flex;align-items:center;gap:4px;border:1px solid #b8912a;border-radius:999px;background:linear-gradient(180deg,#fdf3c4,#d4af37);color:#2a1245;font-size:11px;font-weight:800;padding:6px 10px;white-space:nowrap;box-shadow:0 2px 6px rgba(120,90,20,.3)}'+
   '.eddu-identity-points .eddu-ip-bar{height:12px;border:2px solid #d4af37;border-radius:99px;background:rgba(255,255,255,.55);margin-top:8px;overflow:hidden}'+
   '.eddu-identity-points .eddu-ip-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,#ec4899,#a855f7,#6366f1,#d4af37)}'+
   '.eddu-identity-points .eddu-ip-rule{font-size:13px;font-weight:700;color:#2a1245;text-align:center;margin:8px 0 0}'+
   '.eddu-identity-points .eddu-ip-rule-value{display:inline-block;background:linear-gradient(180deg,#fdf3c4,#d4af37);border:1px solid #b8912a;border-radius:999px;padding:2px 9px;color:#2a1245;white-space:nowrap}'+
   '.eddu-identity-points .eddu-ip-caption{font-size:11px;color:#4a2358;margin:6px 0 0;text-align:center;line-height:1.35}'+
   '.eddu-next-appt{display:flex;align-items:center;gap:10px;background:linear-gradient(180deg,#fffdf5,#f7e8c9);border:2px solid #c9a75e;border-radius:20px;box-shadow:0 5px 12px rgba(90,65,30,.2),inset 0 2px 4px rgba(255,255,255,.9);padding:14px;box-sizing:border-box;color:#2b1245}'+
   '.eddu-next-appt.eddu-next-appt--empty{flex-direction:column;align-items:stretch;text-align:center}.eddu-next-appt.eddu-next-appt--empty .eddu-na-row{justify-content:center}'+
   '.eddu-next-appt .eddu-na-row{display:flex;align-items:center;gap:10px}'+
   '.eddu-next-appt .eddu-na-icon{flex:0 0 auto;width:40px;height:40px;border-radius:50%;background:linear-gradient(145deg,#b53be8,#6e21b2);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px}'+
   '.eddu-next-appt .eddu-na-text{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}'+
   '.eddu-next-appt .eddu-na-label{font-size:11px;font-weight:800;letter-spacing:.4px;color:#8a6d1b}'+
   '.eddu-next-appt .eddu-na-line{display:block;font-size:15px;font-weight:700;color:#2b1245;line-height:1.3;white-space:normal}'+
   '.eddu-next-appt .eddu-na-cta{border:2px solid #b8912a;border-radius:999px;background:linear-gradient(165deg,#fbeea9,#d4af37);color:#2a1245;font-size:16px;font-weight:800;padding:12px 14px;cursor:pointer;width:100%;min-height:52px;box-shadow:0 4px 10px rgba(120,90,20,.3),inset 0 2px 3px rgba(255,255,255,.7)}';
  document.head.appendChild(style);
 }
 function isVipClient(row){return !!row&&(row.vip===true||row.is_vip===true||String(row.tier||row.plano||'').toLowerCase()==='vip');}
 function currentClientIdentity(){
  const previewId=window.__EDDU_CLIENT_PREVIEW_ID||null;
  if(previewId){
   const row=Array.isArray(window.data?.clients)?window.data.clients.find(x=>x.id===previewId):null;
   return {id:previewId,name:row?.name||window.__EDDU_CLIENT_PREVIEW_NAME||null,vip:isVipClient(row),source:'preview'};
  }
  if(window.__EDDU_USER_ROLE==='client'){
   const c=window.__EDDU_CLIENT_DATA?.client||window.__EDDU_CLIENT_PROFILE||null;
   return {id:c?.id||null,name:c?.name||null,vip:isVipClient(c),source:'client'};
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
 function lotusSrc(){var l=document.getElementById('eddu-lotus-asset');return l?l.getAttribute('src')||'':'';}
 function renderGreeting(host,identity){
  ensureStyles();
  if(!host)return;
  const slot=host.id==='eddu-old-home'?document.getElementById('edduGoldProGreetingSlot'):document.getElementById('edduGoldGreetingSlot');
  const parent=slot||host;
  let el=parent.querySelector(':scope > .eddu-identity-greeting');
  if(!el){el=document.createElement('div');el.className='eddu-identity-greeting';parent.appendChild(el);}
  const isOld=host.id==='eddu-old-home';
  el.classList.toggle('eddu-identity-greeting--old',isOld);
  const name=identity?.name||null;
  const vip=identity&&identity.vip?' <span class="eddu-identity-vip">VIP</span>':'';
  const line=name?('Olá, <span class="eddu-identity-name">'+esc(name)+'</span>'+vip):'Olá!';
  // Rodada 3: na área do cliente a saudação vira 2 linhas (saudação + subtítulo
  // vivo, mesma frase da arte) para cobrir também o subtítulo impresso e
  // afastar o texto da lótus. Na tela antiga (--old) continua 1 linha.
  el.innerHTML=isOld?line:('<span class="eddu-identity-line">'+line+'</span><span class="eddu-identity-sub">Cuide de você. Seu próximo momento de bem-estar está aqui.</span>');
 }
 function renderPoints(identity){
  ensureStyles();
  const host=document.getElementById('edduGoldPointsSlot')||document.getElementById('client');
  if(!host)return;
  let el=host.querySelector(':scope > .eddu-identity-points');
  if(!el){el=document.createElement('div');el.className='eddu-identity-points';host.appendChild(el);}
  const ls=lotusSrc();
  const points=currentLoyaltyPoints(identity);
  if(points===null){
   el.innerHTML='<div class="eddu-ip-viphead"><span class="eddu-ip-brand">ED &amp; DU<small>TERAPIA DA BELEZA</small></span>'+(identity&&identity.vip?'<span class="eddu-ip-vip">VIP</span>':'')+'</div>'+(ls?'<img class="eddu-ip-lotus" src="'+ls+'" alt="">':'')+'<div class="eddu-ip-head"><span class="eddu-ip-star">★</span><span><span class="eddu-ip-label">PONTOS FIDELIDADE</span><br><span class="eddu-ip-value">—</span> <span class="eddu-ip-total">/ 1.000</span></span></div><div class="eddu-ip-bar"><div class="eddu-ip-fill" style="width:0%"></div></div><p class="eddu-ip-rule">1.000 pontos = <span class="eddu-ip-rule-value">R$ 100,00 de desconto</span></p><p class="eddu-ip-caption">Seus pontos aparecem aqui após o primeiro atendimento.<br>A cada atendimento você soma pontos.</p>';
   return;
  }
  const pct=Math.max(0,Math.min(100,points/10));
  const caption=points>=1000?'Você já pode trocar seus pontos! 🎉':'Faltam '+fmtInt(1000-points)+' pontos para resgatar seu prêmio! ✨';
  el.innerHTML='<div class="eddu-ip-viphead"><span class="eddu-ip-brand">ED &amp; DU<small>TERAPIA DA BELEZA</small></span>'+(identity&&identity.vip?'<span class="eddu-ip-vip">VIP</span>':'')+'</div>'+(ls?'<img class="eddu-ip-lotus" src="'+ls+'" alt="">':'')+'<div class="eddu-ip-head"><span class="eddu-ip-star">★</span><span><span class="eddu-ip-label">PONTOS FIDELIDADE</span><br><span class="eddu-ip-value">'+fmtInt(points)+'</span> <span class="eddu-ip-total">/ 1.000</span></span><span class="eddu-ip-redeem">🎁 Troque por R$ 100,00 ›</span></div><div class="eddu-ip-bar"><div class="eddu-ip-fill" style="width:'+pct+'%"></div></div><p class="eddu-ip-rule">1.000 pontos = <span class="eddu-ip-rule-value">R$ 100,00 de desconto</span></p><p class="eddu-ip-caption">'+esc(caption)+'</p>';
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
  const host=document.getElementById('edduGoldNextApptSlot')||document.getElementById('client');
  if(!host)return;
  let el=host.querySelector(':scope > .eddu-next-appt');
  if(!el){el=document.createElement('div');el.className='eddu-next-appt';host.appendChild(el);}
  const appt=nextAppointmentFor(identity);
  if(!appt){
   el.classList.add('eddu-next-appt--empty');
   el.innerHTML='<div class="eddu-na-row"><span class="eddu-na-icon">📅</span><span class="eddu-na-text"><span class="eddu-na-label">PRÓXIMO ATENDIMENTO</span><span class="eddu-na-line">Você não tem agendamentos futuros.</span></span></div><button class="eddu-na-cta" type="button" onclick="openSheet(\'booking\')">Agendar atendimento</button>';
   return;
  }
  el.classList.remove('eddu-next-appt--empty');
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
   rows.push('<div class="option" onclick="openSheet(\'clientAnamnesis\')" style="cursor:pointer"><span><b>Anamnese e histórico</b><small>Registro do atendimento'+(a.created_at?' · '+esc(dateOf(a.created_at)):'')+' · toque para abrir</small></span><b>›</b></div>');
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