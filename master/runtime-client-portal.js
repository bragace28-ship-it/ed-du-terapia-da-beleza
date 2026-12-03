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
  const sourceAppointments=Array.isArray(payload.appointments)?payload.appointments:(Array.isArray(payload.appointments?.data)?payload.appointments.data:(Array.isArray(payload.appointments?.rows)?payload.appointments.rows:[]));
  data.appointments=sourceAppointments.map(a=>{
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

 /* Real client booking — replaces the legacy hard-coded demo booking screen. */
 const booking={catalog:null,loading:false,error:'',selectedIds:[],professionalId:'',date:'',time:'10:00',hairLength:'base',busy:[],saving:false,result:null};
 const todayLocal=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const tomorrowLocal=()=>{const d=new Date();d.setDate(d.getDate()+1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const bookingMoney=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
 const bookingDuration=()=>{const services=booking.catalog?.services||[];return booking.selectedIds.reduce((n,id)=>n+Number(services.find(x=>x.id===id)?.duration_minutes||0),0);};
 const bookingTotal=()=>{const services=booking.catalog?.services||[];return booking.selectedIds.reduce((n,id)=>{const x=services.find(y=>y.id===id);if(!x)return n;return n+Number(booking.hairLength==='long'&&Number(x.price_long)>0?x.price_long:x.price_base||0);},0);};
 async function loadBookingCatalog(){
  if(booking.loading)return;
  booking.loading=true;booking.error='';
  try{
   const response=await fetch('/api/client/appointments',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...await headers()}});
   const payload=await response.json().catch(()=>({}));
   if(!response.ok||!payload.ok)throw new Error(payload.message||payload.error||'Não foi possível carregar o catálogo.');
   booking.catalog=payload;booking.professionalId=booking.professionalId||payload.professionals?.[0]?.id||'';
   booking.date=booking.date||tomorrowLocal();
   await loadBookingBusy();
  }catch(error){booking.error=String(error.message||error);}
  finally{booking.loading=false;if(document.getElementById('shade')?.classList.contains('show')&&document.getElementById('view')?.innerText?.includes('Agendar atendimento'))window.render?.('booking');}
 }
 async function loadBookingBusy(){
  if(!booking.catalog||!booking.date||!booking.professionalId){booking.busy=[];return;}
  const query=new URLSearchParams({date:booking.date,professional_id:booking.professionalId});
  const response=await fetch('/api/client/appointments?'+query.toString(),{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...await headers()}});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||!payload.ok)throw new Error(payload.message||payload.error||'Não foi possível consultar a disponibilidade.');
  booking.busy=payload.busy||[];
 }
 function bookingSlotBusy(time){
  if(!booking.date||!booking.selectedIds.length)return false;
  const start=new Date(booking.date+'T'+time+':00'),end=new Date(start.getTime()+bookingDuration()*60000);
  return booking.busy.some(x=>start<new Date(x.ends_at)&&end>new Date(x.starts_at));
 }
 function bookingView(){
  if(!booking.catalog&&!booking.loading)queueMicrotask(loadBookingCatalog);
  const catalog=booking.catalog||{},services=catalog.services||[],professionals=catalog.professionals||[];
  if(booking.loading&&!booking.catalog)return '<h2>Agendar atendimento</h2><p class="sub">Carregando serviços, profissionais e horários disponíveis…</p>';
  if(booking.error&&!booking.catalog)return '<h2>Agendar atendimento</h2><div class="card" role="alert">'+esc(booking.error)+'</div><button class="btn primary full" type="button" data-eddu-client-booking="retry">Tentar novamente</button>';
  const serviceRows=services.map(x=>'<label class="option" style="display:flex;align-items:center;gap:12px"><input type="checkbox" data-eddu-booking-service="'+esc(x.id)+'" '+(booking.selectedIds.includes(x.id)?'checked':'')+'><span style="flex:1"><b>'+esc(x.name)+'</b><small>'+Number(x.duration_minutes||60)+' min · Base '+bookingMoney(x.price_base)+' · Longo '+bookingMoney(x.price_long)+'</small></span></label>').join('');
  const proOptions=professionals.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===booking.professionalId?'selected':'')+'>'+esc(x.name)+(x.specialty?' · '+esc(x.specialty):'')+'</option>').join('');
  const slots=[];
  for(let minutes=9*60;minutes<=18*60;minutes+=30){const time=String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');slots.push(time);}
  const timeOptions=slots.map(time=>{const busy=bookingSlotBusy(time);return '<option value="'+time+'" '+(booking.time===time?'selected':'')+' '+(busy?'disabled':'')+'>'+time+(busy?' · indisponível':'')+'</option>';}).join('');
  return '<div class="masterFinance"><h2>Agendar atendimento</h2><p class="sub">Escolha os serviços, o profissional e um horário. O pedido será registrado na Agenda do salão para confirmação.</p>'+
   '<h3>1. Serviços</h3>'+(serviceRows||'<p class="sub">Não há serviços ativos disponíveis.</p>')+
   '<div class="grid2"><label>Tamanho do cabelo<select id="edduBookingHairLength"><option value="base" '+(booking.hairLength==='base'?'selected':'')+'>Curto / médio</option><option value="long" '+(booking.hairLength==='long'?'selected':'')+'>Longo</option></select></label><div class="card"><b>'+bookingMoney(bookingTotal())+'</b><small class="sub">Total previsto · '+bookingDuration()+' minutos</small></div></div>'+
   '<h3>2. Profissional</h3><label>Profissional<select id="edduBookingProfessional"><option value="">Selecione</option>'+proOptions+'</select></label>'+
   '<h3>3. Data e horário</h3><div class="formgrid"><label>Data<input id="edduBookingDate" type="date" min="'+todayLocal()+'" value="'+esc(booking.date)+'"></label><label>Horário<select id="edduBookingTime">'+timeOptions+'</select></label></div>'+
   '<label>Observações (opcional)<textarea id="edduBookingNotes" maxlength="1000" rows="2" placeholder="Informações para o salão"></textarea></label>'+
   (booking.error?'<div class="card" role="alert">'+esc(booking.error)+'</div>':'')+
   '<button type="button" class="btn primary full" data-eddu-client-booking="submit" '+(booking.saving||!booking.selectedIds.length||!booking.professionalId?'disabled':'')+'>'+(booking.saving?'Enviando pedido…':'Solicitar agendamento')+'</button>'+
   '<p class="sub">O horário só será confirmado depois que o salão aprovar o pedido.</p></div>';
 }
 window.views=window.views||{};
 window.views.booking=bookingView;
 window.views.bookingConfirmed=function(){
  const r=booking.result||{},a=r.appointment||{};
  return '<div class="masterFinance"><h2>Pedido de agendamento enviado</h2><div class="card"><span class="badge-ok">✓ SOLICITAÇÃO REGISTRADA</span><p>Seu pedido foi salvo e aguarda confirmação do salão.</p><div class="row"><span>Data</span><b>'+esc(a.starts_at?new Date(a.starts_at).toLocaleString('pt-BR'):'')+'</b></div><div class="row"><span>Profissional</span><b>'+esc(r.professional?.name||'')+'</b></div><div class="row"><span>Status</span><b>Solicitado</b></div></div><button type="button" class="btn primary full" onclick="openSheet(\'appointments\')">Ver meus agendamentos</button><button type="button" class="btn full" onclick="openSheet(\'booking\')">Fazer outro pedido</button></div>';
 };
 document.addEventListener('change',async event=>{
  const target=event.target;
  if(target?.matches?.('[data-eddu-booking-service]')){
   const id=target.dataset.edduBookingService;
   booking.selectedIds=target.checked?[...new Set([...booking.selectedIds,id])]:booking.selectedIds.filter(x=>x!==id);
   window.render?.('booking');return;
  }
  if(target?.id==='edduBookingHairLength'){booking.hairLength=target.value;window.render?.('booking');return;}
  if(target?.id==='edduBookingProfessional'){booking.professionalId=target.value;try{await loadBookingBusy();booking.error='';}catch(e){booking.error=String(e.message||e);}window.render?.('booking');return;}
  if(target?.id==='edduBookingDate'){booking.date=target.value;try{await loadBookingBusy();booking.error='';}catch(e){booking.error=String(e.message||e);}window.render?.('booking');return;}
  if(target?.id==='edduBookingTime'){booking.time=target.value;}
 });
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-client-booking]');if(!button)return;
  const action=button.dataset.edduClientBooking;event.preventDefault();if(button.dataset.busy==='1')return;button.dataset.busy='1';
  try{
   if(action==='retry'){booking.catalog=null;await loadBookingCatalog();return;}
   if(action!=='submit')return;
   if(!booking.selectedIds.length)throw new Error('Selecione ao menos um serviço.');
   if(!booking.professionalId||!booking.date||!booking.time)throw new Error('Selecione profissional, data e horário.');
   const starts=new Date(booking.date+'T'+booking.time+':00');
   if(!Number.isFinite(starts.getTime())||starts.getTime()<=Date.now())throw new Error('Escolha um horário futuro.');
   if(bookingSlotBusy(booking.time))throw new Error('Este horário acabou de ficar indisponível. Escolha outro.');
   booking.saving=true;booking.error='';window.render?.('booking');
   const response=await fetch('/api/client/appointments',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',...await headers()},body:JSON.stringify({professional_id:booking.professionalId,service_ids:booking.selectedIds,hair_length:booking.hairLength,starts_at:starts.toISOString(),notes:document.getElementById('edduBookingNotes')?.value||''})});
   const payload=await response.json().catch(()=>({}));
   if(!response.ok||!payload.ok)throw new Error(payload.message||payload.error||'Não foi possível solicitar o agendamento.');
   booking.result=payload;booking.selectedIds=[];booking.saving=false;
   await window.EDDU_CLIENT_REFRESH?.();window.render?.('bookingConfirmed');
  }catch(error){booking.error=String(error.message||error);window.toast?.(booking.error);}
  finally{booking.saving=false;button.dataset.busy='0';if(document.getElementById('shade')?.classList.contains('show')&&document.getElementById('view')?.innerText?.includes('Agendar atendimento'))window.render?.('booking');}
 });

 /* Google Calendar OAuth entrypoint is same-origin; never accept a user-supplied event endpoint. */
 window.startGoogleCalendarOAuthV13=function(){
  const popup=window.open('about:blank','_blank');
  if(!popup){window.toast?.('Permita a abertura da janela para conectar o Google Agenda.');return;}
  (async()=>{
   try{
    const session=await window.EDDU_NEON_REFRESH_SESSION?.();
    const data=session?.session||session?.data?.session||session;
    const token=data?.token||data?.accessToken||data?.access_token;
    if(!token)throw new Error('Sessão administrativa não disponível. Entre novamente.');
    const response=await fetch('/api/google-calendar',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token}});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok||!result.url)throw new Error(result.error||'Não foi possível iniciar o OAuth do Google.');
    popup.location.replace(result.url);
   }catch(error){popup.close();window.toast?.('Google Agenda: '+String(error.message||error));}
  })();
 };
 window.saveGoogleCalendarConfigV13=function(){
  const key='eddu_google_calendar_master_v13';let config={};
  try{config=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
  const reminder=Number(document.getElementById('gcReminderV13')?.value||30);
  const typed=String(document.getElementById('gcEndpointV13')?.value||'/api/google-calendar').trim();
  if(typed!=='/api/google-calendar'){window.toast?.('O endpoint de segurança é fixo e não pode ser alterado.');return;}
  config.endpoint='/api/google-calendar';config.reminderMinutes=[30,60].includes(reminder)?reminder:30;
  localStorage.setItem(key,JSON.stringify(config));window.toast?.('Configuração do Google Agenda salva.');window.openSheet?.('settings');
 };

 /* Authenticated Google Calendar event bridge. OAuth tokens never enter browser storage. */
 window.edduGoogleCalendarSync=async function(appointment,action){
  if(!appointment?.id)return;
  const key='eddu_google_calendar_master_v13',cfg=(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}')}catch{return {}}})();
  cfg.endpoint='/api/google-calendar';cfg.queue=Array.isArray(cfg.queue)?cfg.queue:[];
  const date=appointment.date||new Date(appointment.starts_at).getFullYear()+'-'+String(new Date(appointment.starts_at).getMonth()+1).padStart(2,'0')+'-'+String(new Date(appointment.starts_at).getDate()).padStart(2,'0');
  const start=appointment.start||new Date(appointment.starts_at).toTimeString().slice(0,5);
  const end=appointment.end||new Date(appointment.ends_at).toTimeString().slice(0,5);
  const payload={action,appointmentId:appointment.id,googleEventId:appointment.googleEventId||null,organizer:'BRAGACE28@GMAIL.COM',attendees:['BRAGACE28@GMAIL.COM','FEDGARD67@GMAIL.COM'],reminderMinutes:Number(cfg.reminderMinutes||30),event:{
   summary:(appointment.service||appointment.service_name||'Atendimento')+' — '+(appointment.client||'Cliente'),
   description:['ED & DU | Terapia da Beleza','Cliente: '+(appointment.client||''),'Profissional: '+(appointment.professional||''),'Serviço: '+(appointment.service||appointment.service_name||''),'Agendamento APP: '+appointment.id].join('\n'),
   start:{dateTime:date+'T'+start+':00',timeZone:'America/Sao_Paulo'},end:{dateTime:date+'T'+end+':00',timeZone:'America/Sao_Paulo'},
   attendees:['BRAGACE28@GMAIL.COM','FEDGARD67@GMAIL.COM'].map(email=>({email})),
   reminders:{useDefault:false,overrides:[{method:'popup',minutes:Number(cfg.reminderMinutes||30)}]}
  }};
  const queue=()=>{const index=cfg.queue.findIndex(x=>x.appointmentId===appointment.id);if(index>=0)cfg.queue[index]=payload;else cfg.queue.push(payload);localStorage.setItem(key,JSON.stringify(cfg));appointment.googleSync='pending';};
  if(!cfg.connected){queue();return {ok:false,pending:true};}
  try{
   const session=await window.EDDU_NEON_REFRESH_SESSION?.(),auth=session?.session||session?.data?.session||session,token=auth?.token||auth?.accessToken||auth?.access_token;
   if(!token)throw new Error('Sessão administrativa não disponível.');
   const response=await fetch('/api/google-calendar',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(payload)});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok)throw new Error(result.error||'Falha na sincronização do Google Agenda.');
   appointment.googleEventId=result.googleEventId||null;appointment.googleSync=action==='cancel'?'cancelled':'synced';appointment.googleSyncAt=new Date().toISOString();appointment.googleSyncError='';
   cfg.queue=cfg.queue.filter(x=>x.appointmentId!==appointment.id);localStorage.setItem(key,JSON.stringify(cfg));
   try{if(typeof window.persist==='function')window.persist();}catch{}
   return result;
  }catch(error){appointment.googleSync='pending';appointment.googleSyncError=String(error.message||error);queue();window.toast?.('Agendamento salvo; Google Agenda pendente: '+appointment.googleSyncError);return {ok:false,pending:true,error:appointment.googleSyncError};}
 };

 window.syncPendingGoogleAppointmentsV13=async function(){
  const configKey='eddu_google_calendar_master_v13';let cfg={};
  try{cfg=JSON.parse(localStorage.getItem(configKey)||'{}')}catch{}
  if(!cfg.connected){window.toast?.('Conecte o Google Agenda primeiro.');return false;}
  const list=Array.isArray(window.data?.appointments)?window.data.appointments:[];
  let synced=0,failed=0;
  for(const appointment of list){
   if(appointment.googleSync==='synced'||appointment.googleSync==='cancelled')continue;
   const status=String(appointment.status||'').toLowerCase();
   if(['requested','pending','solicitado'].includes(status))continue;
   const action=['cancelled','cancelado'].includes(status)?'cancel':appointment.googleEventId?'update':'create';
   const result=await window.edduGoogleCalendarSync?.(appointment,action);
   if(result?.ok)synced++;else failed++;
  }
  window.toast?.('Google Agenda: '+synced+' sincronizado(s) · '+failed+' pendente(s).');
  return failed===0;
 };
 window.EDDU_CLIENT_PORTAL_RUNTIME_READY=true;
})();