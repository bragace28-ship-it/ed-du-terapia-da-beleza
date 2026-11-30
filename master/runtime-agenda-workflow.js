/* ED & DU — appointment lifecycle controls linked to Neon and command workflow. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id),rows=k=>Array.isArray(window.data?.[k])?window.data[k]:[];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const toast=m=>window.toast?.(m)||console.warn('[EDDU agenda]',m);
 const api=()=>window.EDDU_NEON_API;
 const localDate=v=>{const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const localTime=v=>{const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
 const refresh=async()=>{try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] agenda refresh failed',e);}if(typeof window.render==='function')window.render('agenda');};
 const getAppointment=id=>rows('appointments').find(a=>a.id===id);
 function findCardAppointment(card,used){
  const text=String(card.innerText||card.textContent||'').replace(/\s+/g,' ').trim(),time=(text.match(/\b\d{1,2}:\d{2}\b/)||[])[0];
  const day=window.__EDDU_SELECTED_DAY||window.selectedDayM||localDate(new Date());
  const candidates=rows('appointments').filter(a=>localDate(a.starts_at)===day&&!used.has(a.id));
  const client=candidates.find(a=>{const name=rows('clients').find(x=>x.id===a.client_id)?.name;return name&&text.toLocaleLowerCase('pt-BR').includes(name.toLocaleLowerCase('pt-BR'))&&(!time||localTime(a.starts_at)===time);});
  if(client)return client;
  const service=candidates.find(a=>{const link=rows('appointmentServices').find(x=>x.appointment_id===a.id),name=rows('services').find(x=>x.id===link?.service_id)?.name;return name&&text.toLocaleLowerCase('pt-BR').includes(name.toLocaleLowerCase('pt-BR'))&&(!time||localTime(a.starts_at)===time);});
  return service||null;
 }
 function enhanceCards(){
  const root=$('view');if(!root)return;
  const day=window.__EDDU_SELECTED_DAY||window.selectedDayM||localDate(new Date());
  const appointments=rows('appointments').filter(item=>(item.date===day||localDate(item.starts_at)===day))
   .sort((x,y)=>String(x.start||localTime(x.starts_at)).localeCompare(String(y.start||localTime(y.starts_at))));
  const selectedId=window.__EDDU_SELECTED_APPOINTMENT_ID;
  const apt=appointments.find(item=>item.id===selectedId)||appointments[0]||null;
  window.__EDDU_SELECTED_APPOINTMENT_ID=apt?.id||null;

  root.querySelector('.eddu-agenda-selected')?.remove();
  const dayList=root.querySelector('.day-list');
  if(!dayList)return;
  const panel=document.createElement('section');
  panel.className='eddu-agenda-selected';
  if(apt){
   const rawStatus=String(apt.status||'').toLowerCase();
   const status=rawStatus.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\s-]+/g,'_');
   const labels={confirmed:'Confirmado',requested:'Pendente',rescheduled:'Reagendado',in_progress:'Em andamento',completed:'Concluído',cancelled:'Cancelado',canceled:'Cancelado',no_show:'Não compareceu',confirmado:'Confirmado',pendente:'Pendente',reagendado:'Reagendado',em_andamento:'Em andamento',concluido:'Concluído',cancelado:'Cancelado',nao_compareceu:'Não compareceu'};
   const terminal=['cancelled','canceled','cancelado','completed','concluido','no_show','nao_compareceu'].includes(status);
   const inProgress=['in_progress','em_andamento'].includes(status);
   const date=apt.date||localDate(apt.starts_at);
   const start=apt.start||localTime(apt.starts_at);
   const end=apt.end||localTime(apt.ends_at);
   const service=apt.service||apt.service_name||(Array.isArray(apt.service_names)?apt.service_names.join(' + '):'')||'Serviço não informado';
   const statusLabel=labels[status]||apt.status||'Sem status';
   let actions='<button type="button" class="btn primary" data-eddu-agenda-edit="'+esc(apt.id)+'">Editar agendamento</button>';
   if(!terminal&&!inProgress)actions+='<button type="button" class="btn primary" data-eddu-agenda-action="start" data-appointment-id="'+esc(apt.id)+'">Iniciar atendimento</button>';
   if(!terminal)actions+='<button type="button" class="btn" data-eddu-agenda-action="reschedule" data-appointment-id="'+esc(apt.id)+'">Reagendar</button>';
   if(!terminal)actions+='<button type="button" class="btn" data-eddu-agenda-action="cancel" data-appointment-id="'+esc(apt.id)+'">Cancelar atendimento</button>';
   panel.innerHTML='<div class="eddu-agenda-selected-head"><div><h3>Agendamento selecionado</h3><p class="sub">Detalhes do atendimento escolhido</p></div><span class="eddu-agenda-status">'+esc(statusLabel)+'</span></div>'+
    '<div class="eddu-agenda-details"><div><small>Cliente</small><b>'+esc(apt.client||'Cliente não informado')+'</b></div>'+
    '<div><small>Profissional</small><b>'+esc(apt.professional||'Não atribuído')+'</b></div>'+
    '<div><small>Serviço</small><b>'+esc(service)+'</b></div>'+
    '<div><small>Data</small><b>'+esc(date?new Date(date+'T12:00:00').toLocaleDateString('pt-BR'):'Não informada')+'</b></div>'+
    '<div><small>Horário</small><b>'+esc(start||'--:--')+' às '+esc(end||'--:--')+'</b></div></div>'+
    '<div class="eddu-agenda-actions" aria-label="Ações do agendamento">'+actions+'</div>';
  }else{
   panel.classList.add('eddu-agenda-empty');
   panel.innerHTML='<h3>Agendamento selecionado</h3><p class="sub">Selecione um dia com atendimento para visualizar os detalhes e as ações.</p>';
  }
  const actionRows=Array.from(root.querySelectorAll('.action-row'));
  const footer=actionRows[actionRows.length-1];
  if(footer)footer.before(panel);else dayList.after(panel);
 }

 document.addEventListener('click',event=>{
  const card=event.target?.closest?.('#view .day-list .option');
  if(!card||event.target?.closest?.('button,a,input,select'))return;
  if(!card.querySelector('button'))return;
  const selected=findCardAppointment(card,new Set());
  if(!selected)return;
  window.__EDDU_SELECTED_APPOINTMENT_ID=selected.id;
  setTimeout(enhanceCards,0);
 },true);
 function openReschedule(apt){
  const start=new Date(apt.starts_at),end=new Date(apt.ends_at),duration=Math.max(15,Math.round((end-start)/60000));
  window.views=window.views||{};
  window.views.agendaReschedule=()=>'<h2>Reagendar atendimento</h2><p class="sub">A alteração será salva na Agenda e refletida no aplicativo do cliente.</p>'+
   '<label>Nova data</label><input id="edduRescheduleDate" type="date" value="'+esc(localDate(apt.starts_at))+'">'+
   '<div class="row"><div style="flex:1"><label>Novo início</label><input id="edduRescheduleStart" type="time" value="'+esc(localTime(apt.starts_at))+'"></div><div style="flex:1"><label>Novo término</label><input id="edduRescheduleEnd" type="time" value="'+esc(localTime(apt.ends_at))+'"></div></div>'+
   '<p class="sub">Duração atual: '+duration+' minutos</p><div id="edduRescheduleError" role="alert" style="color:#b42318"></div>'+
   '<div class="grid2"><button type="button" class="btn primary" data-eddu-agenda-save-reschedule="'+esc(apt.id)+'">Salvar novo horário</button><button type="button" class="btn" data-eddu-agenda-close>Voltar</button></div>';
  window.openSheet('agendaReschedule');
 }
 async function reschedule(id){
  const apt=getAppointment(id);if(!apt)throw new Error('Agendamento não encontrado.');
  const date=$('edduRescheduleDate')?.value,start=$('edduRescheduleStart')?.value,end=$('edduRescheduleEnd')?.value;
  if(!date||!start||!end||end<=start)throw new Error('Informe uma data e horários válidos.');
  const starts=new Date(date+'T'+start+':00'),ends=new Date(date+'T'+end+':00');
  if(!Number.isFinite(starts.getTime())||!Number.isFinite(ends.getTime())||ends<=starts)throw new Error('Período inválido.');
  const conflict=rows('appointments').some(x=>x.id!==id&&x.professional_id===apt.professional_id&&localDate(x.starts_at)===date&&!['cancelled','completed','no_show'].includes(String(x.status).toLowerCase())&&starts<new Date(x.ends_at)&&ends>new Date(x.starts_at));
  if(conflict)throw new Error('O profissional já possui outro atendimento nesse intervalo.');
  const saved=await api().update('appointments',id,{starts_at:starts.toISOString(),ends_at:ends.toISOString(),status:'rescheduled'});
  if(!saved?.id)throw new Error('O Neon não confirmou o reagendamento.');
  window.closeSheet?.();window.selectedDayM=date;toast('Atendimento reagendado e sincronizado com o Neon.');await refresh();
 }
 async function startAppointment(id){
  const apt=getAppointment(id);if(!apt)throw new Error('Agendamento não encontrado.');
  if(!apt.client_id||!apt.professional_id)throw new Error('Este agendamento está incompleto. Corrija cliente e profissional antes de iniciar.');
  if(['cancelled','completed','no_show'].includes(String(apt.status).toLowerCase()))throw new Error('Este agendamento já foi encerrado.');
  const existing=rows('commands').find(c=>c.appointment_id===id&&!['cancelled','closed','paid','refunded'].includes(String(c.status||'').toLowerCase()));
  if(existing){
   const statusSaved=await api().update('appointments',id,{status:'in_progress'});
   if(!statusSaved?.id)throw new Error('O Neon não confirmou o início do atendimento.');
   try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] start appointment sync failed',e);}
   if(typeof window.edduOpenCommandForEdit==='function')window.edduOpenCommandForEdit(existing.id);
   else{window.__EDDU_COMMAND_MODE='list';window.__EDDU_COMMAND_DRAFT=null;window.state=window.state||{};window.state.activeCommandId=existing.id;if(typeof window.render==='function')window.render('command');else window.openSheet?.('command');}
   toast('A comanda vinculada foi recuperada e aberta.');
   return;
  }
  const links=rows('appointmentServices').filter(x=>x.appointment_id===id);
  const items=links.map(link=>{const service=rows('services').find(x=>x.id===link.service_id);return service?{item_type:'service',service_id:service.id,product_id:null,description:service.name,quantity:1,unit_price:Number(link.price??service.price_base??service.price??0),total:Number(link.price??service.price_base??service.price??0),unit_cost:Number(service.service_cost||0),commission_percent:Number(rows('professionals').find(p=>p.id===apt.professional_id)?.commission_rate||0)}:null;}).filter(Boolean);
  if(!items.length)throw new Error('Este agendamento não possui serviços vinculados. Edite o agendamento e selecione pelo menos um serviço.');
  if(typeof window.edduCreateCommandFromAppointment!=='function'||typeof window.edduSaveCommandDraft!=='function')throw new Error('A tela de comandas não foi carregada. Atualize o aplicativo e tente novamente.');
  const previousStatus=apt.status;
  const statusSaved=await api().update('appointments',id,{status:'in_progress'});
  if(!statusSaved?.id)throw new Error('O Neon não confirmou o início do atendimento.');
  try{
   await window.edduCreateCommandFromAppointment(apt,items);
   if(!window.__EDDU_COMMAND_DRAFT||window.__EDDU_COMMAND_DRAFT.appointmentId!==id)throw new Error('Não foi possível preparar a comanda deste agendamento.');
   await window.edduSaveCommandDraft();
   const created=rows('commands').find(c=>c.appointment_id===id&&!['cancelled','closed','paid','refunded'].includes(String(c.status||'').toLowerCase()));
   if(!created?.id)throw new Error('O Neon não confirmou a criação da comanda vinculada.');
   try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] start appointment sync failed',e);}
   if(typeof window.edduOpenCommandForEdit==='function')window.edduOpenCommandForEdit(created.id);
   else{window.__EDDU_COMMAND_MODE='list';window.__EDDU_COMMAND_DRAFT=null;window.state=window.state||{};window.state.activeCommandId=created.id;if(typeof window.render==='function')window.render('command');else window.openSheet?.('command');}
   toast('Atendimento iniciado. Comanda e serviços gravados no Neon e abertos para edição.');
  }catch(error){
   try{await api().update('appointments',id,{status:previousStatus||'confirmed'});}catch(rollbackError){console.error('[EDDU] appointment status rollback failed',rollbackError);}
   throw error;
  }
 }
 async function cancelAppointment(id){
  const apt=getAppointment(id);if(!apt)throw new Error('Agendamento não encontrado.');
  if(!confirm('Cancelar este atendimento? O cliente também verá o status atualizado.'))return;
  const saved=await api().update('appointments',id,{status:'cancelled'});if(!saved?.id)throw new Error('O Neon não confirmou o cancelamento.');
  toast('Atendimento cancelado e sincronizado com o aplicativo do cliente.');await refresh();
 }
 document.addEventListener('click',async event=>{
  const action=event.target?.closest?.('[data-eddu-agenda-edit],[data-eddu-agenda-action],[data-eddu-agenda-save-reschedule],[data-eddu-agenda-close]');if(!action)return;
  event.preventDefault();event.stopPropagation();if(action.dataset.busy==='1')return;action.dataset.busy='1';
  try{
   if(action.hasAttribute('data-eddu-agenda-close')){window.closeSheet?.();return;}
   if(action.hasAttribute('data-eddu-agenda-edit')){window.openAgendaEditM?.(action.dataset.edduAgendaEdit);return;}
   if(action.hasAttribute('data-eddu-agenda-save-reschedule'))await reschedule(action.dataset.edduAgendaSaveReschedule);
   else{const id=action.dataset.appointmentId,apt=getAppointment(id);if(!apt)throw new Error('Agendamento não encontrado.');
    if(action.dataset.edduAgendaAction==='start')await startAppointment(id);
    if(action.dataset.edduAgendaAction==='cancel')await cancelAppointment(id);
    if(action.dataset.edduAgendaAction==='reschedule')openReschedule(apt);
   }
  }catch(error){console.error('[EDDU] appointment lifecycle failed',error);const n=$('edduRescheduleError');if(n)n.textContent=error.message;toast(error.message);}
  finally{action.dataset.busy='0';}
 },true);


 if(!document.getElementById('eddu-agenda-selected-panel-v2')){
  const css=document.createElement('style');css.id='eddu-agenda-selected-panel-v2';
  css.textContent="\n.eddu-agenda-selected{box-sizing:border-box;width:100%;min-width:0;margin:16px 0 0;padding:16px;border:1px solid #e5dbe9;border-radius:18px;background:#fff;display:grid;gap:14px;overflow:hidden}\n.eddu-agenda-selected-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;min-width:0}\n.eddu-agenda-selected-head h3{margin:0;color:#5f2093}\n.eddu-agenda-selected-head .sub{margin:4px 0 0}\n.eddu-agenda-status{flex:0 0 auto;padding:6px 10px;border-radius:999px;background:#f3e8f8;color:#6420a1;font-size:12px;font-weight:800;white-space:nowrap}\n.eddu-agenda-details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}\n.eddu-agenda-details>div{min-width:0;padding:10px 12px;border-radius:12px;background:#faf8fb}\n.eddu-agenda-details small{display:block;margin-bottom:4px;color:#766c7c;font-size:11px}\n.eddu-agenda-details b{display:block;overflow-wrap:anywhere;color:#2b2031;font-size:14px}\n.eddu-agenda-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;padding-top:12px;border-top:1px solid #eee7f1}\n.eddu-agenda-actions .btn{box-sizing:border-box;width:100%;min-width:0;min-height:46px;margin:0;white-space:normal;overflow-wrap:anywhere}\n.eddu-agenda-empty{min-height:90px;align-content:center}\n@media(max-width:520px){.eddu-agenda-selected{padding:12px}.eddu-agenda-details{grid-template-columns:minmax(0,1fr)}.eddu-agenda-actions{grid-template-columns:minmax(0,1fr)}.eddu-agenda-selected-head{align-items:flex-start;flex-direction:column}}\n";
  document.head.appendChild(css);
 }
 if(!document.getElementById('eddu-agenda-actions-mobile-v1')){
  const css=document.createElement('style');css.id='eddu-agenda-actions-mobile-v1';css.textContent='.eddu-agenda-actions{width:100%;min-width:0}.eddu-agenda-actions button{max-width:100%;min-width:0}@media(max-width:520px){.eddu-agenda-actions{grid-template-columns:minmax(0,1fr)!important}.eddu-agenda-actions button{width:100%;white-space:normal;overflow-wrap:anywhere}}';document.head.appendChild(css);
 }
 if(typeof window.masterAgendaSelectDay==='function'&&!window.__EDDU_AGENDA_DAY_WRAPPED){const originalSelectDay=window.masterAgendaSelectDay;window.masterAgendaSelectDay=function(day){window.__EDDU_SELECTED_DAY=day;window.__EDDU_SELECTED_APPOINTMENT_ID=null;return originalSelectDay.call(this,day);};window.__EDDU_AGENDA_DAY_WRAPPED=true;}
 window.__EDDU_SELECTED_DAY=window.__EDDU_SELECTED_DAY||localDate(new Date());
 const oldRender=window.render;
 if(typeof oldRender==='function')window.render=function(route,...args){const out=oldRender.call(this,route,...args);if(String(route||'').toLowerCase()==='agenda')setTimeout(enhanceCards,80);return out;};
 window.addEventListener('eddu-neon-sync-complete',()=>{if($('view')&&/agenda/i.test($('view').innerText.slice(0,300)))setTimeout(enhanceCards,50);});
 window.addEventListener('eddu-neon-data-changed',e=>{if(e.detail?.entity==='appointments')setTimeout(enhanceCards,50);});
 window.EDDU_AGENDA_LIFECYCLE_READY=true;
})();