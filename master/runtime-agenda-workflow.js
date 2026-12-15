/* ED & DU — appointment lifecycle controls linked to Neon and command workflow. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id),rows=k=>Array.isArray(window.data?.[k])?window.data[k]:[];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const toast=m=>window.toast?.(m)||console.warn('[EDDU agenda]',m);
 const api=()=>window.EDDU_NEON_API;
 const localDate=v=>{const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const localTime=v=>{const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
 const refresh=async()=>{window.__edduAttendanceError='';try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] agenda refresh failed',e);}if(typeof window.render==='function')window.render('agenda');};
 const getAppointment=id=>rows('appointments').find(a=>a.id===id);
 /* Correção dez/2026 — a lista local pode estar desatualizada logo após criar o
    agendamento (o teste real do Carlos achou o dia vazio e o "Iniciar
    atendimento" não achava o agendamento que existe no Neon). Antes de lançar o
    erro, buscamos o agendamento no Neon pela API de dados. */
 async function fetchAppointmentFromNeon(id){
  try{
   const apiObj=api();
   if(!apiObj||typeof apiObj.get!=='function')return null;
   const list=await apiObj.get('appointments',{limit:500});
   return (Array.isArray(list)?list:[]).find(a=>String(a.id)===String(id))||getAppointment(id)||null;
  }catch(e){console.error('[EDDU] fetchAppointmentFromNeon failed',e);return null;}
 }
 async function resolveAppointment(id){
  const local=getAppointment(id);
  if(local)return local;
  return fetchAppointmentFromNeon(id);
 }
 /* Correção dez/2026 — os erros do ciclo de vida do agendamento apareciam só num
    toast que some. Agora ficam também num elemento visível dentro da tela do
    agendamento (e o texto fica em window.__edduAttendanceError para testes). */
 function showLifecycleError(msg){
  window.__edduAttendanceError=msg;
  const box=document.querySelector('#edduAttendanceError');
  if(box){box.textContent=msg;box.style.display='block';}
  const agendaBox=document.querySelector('#edduAgendaError');
  if(agendaBox){agendaBox.textContent=msg;agendaBox.style.display='block';}
  toast(msg);
 }
 function findCardAppointment(card,used){
  const text=String(card.innerText||card.textContent||'').replace(/\s+/g,' ').trim(),time=(text.match(/\b\d{1,2}:\d{2}\b/)||[])[0];
  const day=window.__EDDU_SELECTED_DAY||window.selectedDayM||localDate(new Date());
  const candidates=rows('appointments').filter(a=>localDate(a.starts_at)===day&&!used.has(a.id));
  const client=candidates.find(a=>{const name=rows('clients').find(x=>x.id===a.client_id)?.name;return name&&text.toLocaleLowerCase('pt-BR').includes(name.toLocaleLowerCase('pt-BR'))&&(!time||localTime(a.starts_at)===time);});
  if(client)return client;
  const service=candidates.find(a=>{const link=rows('appointmentServices').find(x=>x.appointment_id===a.id),name=rows('services').find(x=>x.id===link?.service_id)?.name;return name&&text.toLocaleLowerCase('pt-BR').includes(name.toLocaleLowerCase('pt-BR'))&&(!time||localTime(a.starts_at)===time);});
  return service||null;
 }
 function installCardStyles(){
  if(document.getElementById('eddu-agenda-mobile-card-fix'))return;
  const style=document.createElement('style');style.id='eddu-agenda-mobile-card-fix';
  style.textContent=`
   #view .eddu-agenda-lifecycle{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:10px!important;width:100%!important;max-width:100%!important;min-width:0!important;margin-top:12px!important;box-sizing:border-box!important}
   #view .eddu-agenda-lifecycle button{display:block!important;width:100%!important;min-width:0!important;max-width:100%!important;min-height:48px!important;padding:12px!important;white-space:normal!important;overflow-wrap:anywhere!important;word-break:normal!important;line-height:1.25!important;writing-mode:horizontal-tb!important;transform:none!important}
   #view .eddu-agenda-lifecycle .eddu-agenda-incomplete{display:block!important;width:100%!important;min-width:0!important;margin:4px 0 0!important}
   #view .eddu-agenda-lifecycle{clear:both!important}
   @media(max-width:600px){#view .eddu-agenda-lifecycle{grid-template-columns:minmax(0,1fr)!important}}
  `;
  document.head.appendChild(style);
 }
 function enhanceCards(){
  const root=$('view');if(!root)return;
  installCardStyles();
  const used=new Set();
  root.querySelectorAll('button,a,[role="button"]').forEach(button=>{
   if(!/editar agendamento/i.test(button.textContent||''))return;
   const card=button.closest('.option,.card,article,[class*="appointment"],[class*="booking"]')||button.parentElement;if(!card||card.querySelector('.eddu-agenda-lifecycle'))return;
   const apt=findCardAppointment(card,used);if(!apt)return;used.add(apt.id);
   const status=String(apt.status||'confirmed').toLowerCase(),terminal=['cancelled','completed','no_show'].includes(status);
   const box=document.createElement('div');box.className='eddu-agenda-lifecycle';
   const btn=(action,label,primary=false)=>{const b=document.createElement('button');b.type='button';b.className='btn'+(primary?' primary':'');b.textContent=label;b.dataset.edduAgendaAction=action;b.dataset.appointmentId=apt.id;return b;};
   if(!terminal&&status!=='in_progress')box.appendChild(btn('start','▶ Iniciar atendimento',true));
   if(status==='in_progress')box.appendChild(btn('file','📋 Ficha do atendimento',true));
   if(!terminal)box.appendChild(btn('cancel','Cancelar atendimento'));
   if(!terminal)box.appendChild(btn('reschedule','Reagendar atendimento'));
   if(!apt.client_id||!apt.professional_id){const note=document.createElement('p');note.className='sub eddu-agenda-incomplete';note.setAttribute('role','status');note.textContent='Cadastro incompleto: confira cliente e profissional antes de iniciar.';box.appendChild(note);}
   if(!terminal&&status!=='in_progress'&&!rows('appointmentServices').some(x=>x.appointment_id===apt.id)){const note=document.createElement('p');note.className='sub eddu-agenda-incomplete';note.setAttribute('role','status');note.textContent='Sem serviços vinculados: edite o agendamento e selecione ao menos um serviço antes de iniciar.';box.appendChild(note);}
   card.style.display='block';card.style.width='100%';card.style.maxWidth='100%';card.style.minWidth='0';card.style.boxSizing='border-box';card.style.overflow='visible';
   card.appendChild(box);
  });
 }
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
  let apt=await resolveAppointment(id);
  if(!apt){
   /* Correção dez/2026 — a lista local pode estar velha; força uma re-sincronização
      com o Neon antes de desistir, e o erro fica visível na tela (não só no toast). */
   try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] startAppointment re-sync failed',e);}
   apt=await resolveAppointment(id);
   if(!apt){const msg='Agendamento não encontrado. Verifique se ele foi criado no Neon e toque para atualizar a agenda.';showLifecycleError(msg);throw new Error(msg);}
  }
  if(!apt.client_id||!apt.professional_id)throw new Error('Este agendamento está incompleto. Corrija cliente e profissional antes de iniciar.');
  if(['cancelled','completed','no_show'].includes(String(apt.status).toLowerCase()))throw new Error('Este agendamento já foi encerrado.');
  const existing=rows('commands').find(c=>c.appointment_id===id&&!['cancelled','closed','paid','refunded'].includes(String(c.status||'').toLowerCase()));
  if(existing){
   const statusSaved=await api().update('appointments',id,{status:'in_progress'});
   if(!statusSaved?.id)throw new Error('O Neon não confirmou o início do atendimento.');
   try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] start appointment sync failed',e);}
   toast('Atendimento iniciado. Comanda vinculada recuperada.');
   openAttendanceFile(id);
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
   try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] start appointment sync failed',e);}
   const created=rows('commands').find(c=>c.appointment_id===id&&!['cancelled','closed','paid','refunded'].includes(String(c.status||'').toLowerCase()));
   if(!created?.id)throw new Error('A comanda não foi localizada após a sincronização confirmada com o Neon.');
   toast('Atendimento iniciado. Comanda criada no Neon — ficha do atendimento aberta.');
   openAttendanceFile(id);
  }catch(error){
   try{await api().update('appointments',id,{status:previousStatus||'confirmed'});}catch(rollbackError){console.error('[EDDU] appointment status rollback failed',rollbackError);}
   throw error;
  }
 }
 async function cancelAppointment(id){
  const apt=getAppointment(id);if(!apt)throw new Error('Agendamento não encontrado.');
  if(!confirm('Cancelar este atendimento? O cliente também verá o status atualizado.'))return;
  const saved=await api().update('appointments',id,{status:'cancelled'});if(!saved?.id)throw new Error('O Neon não confirmou o cancelamento.');
  toast('Atendimento cancelado e sincronizado com o Neon.');await refresh();
 }
 /* Ficha do atendimento do dia (dez/2026): o que aconteceu, anamnese, foto antes/depois,
    comanda vinculada e termo de responsabilidade para procedimento químico.
    O registro "o que aconteceu" vai para appointments.notes (coluna que já existe no Neon);
    a anamnese continua vinculada ao cliente (anamneses não tem appointment_id);
    o termo é registrado em terms (status 'sent') e enviado pelo WhatsApp do salão. */
 function openAttendanceFile(id){
  const apt=getAppointment(id);if(!apt){toast('Agendamento não encontrado.');return;}
  const client=rows('clients').find(x=>x.id===apt.client_id);
  const professional=rows('professionals').find(x=>x.id===apt.professional_id);
  const links=rows('appointmentServices').filter(x=>x.appointment_id===id);
  const services=links.map(link=>rows('services').find(x=>x.id===link.service_id)).filter(Boolean);
  const serviceNames=services.map(s=>s.name);
  const command=rows('commands').find(c=>c.appointment_id===id&&!['cancelled','closed','paid','refunded'].includes(String(c.status||'').toLowerCase()));
  const isChemical=/colora|selagem|progressiva|alisamento|mechas|descolor|qu[ií]mica/i.test(serviceNames.join(' '));
  const clientName=client?.name||apt.client||'';
  const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
  window.__EDDU_ATTENDANCE_CLIENT=clientName;
  window.views=window.views||{};
  window.views.attendanceFile=()=>{
   let h='<h2>Ficha do atendimento</h2><p class="sub">'+esc(localDate(apt.starts_at))+' · '+esc(localTime(apt.starts_at))+'–'+esc(localTime(apt.ends_at))+' · '+esc(String(apt.status||''))+'</p>'
   +'<div id="edduAttendanceError" role="alert" style="display:'+(window.__edduAttendanceError?'block':'none')+';color:#b42318;font-weight:600;margin:8px 0">'+esc(window.__edduAttendanceError||'')+'</div>'
   +'<div class="card"><div class="row"><span>Cliente</span><b>'+esc(clientName||'—')+'</b></div><div class="row"><span>Profissional</span><b>'+esc(professional?.name||apt.professional||'—')+'</b></div><div class="row"><span>Serviço</span><b>'+esc(serviceNames.join(' + ')||apt.service||'—')+'</b></div></div>'
   +'<label>O que aconteceu no atendimento</label><textarea id="edduAttendanceNotes" style="width:100%;min-height:110px;margin-top:5px;border:1px solid #dcd0e3;border-radius:11px;padding:12px;font:inherit" placeholder="Ex.: coloração aplicada, como o cabelo chegou, reação, resultado, próximos passos">'+esc(apt.notes||'')+'</textarea>'
   +'<div class="action-row"><button type="button" class="btn primary" data-eddu-agenda-save-notes="'+esc(apt.id)+'">✓ Salvar registro do atendimento</button></div>'
   +'<div class="grid2"><button type="button" class="btn" onclick="newAnamnesis(window.__EDDU_ATTENDANCE_CLIENT)">＋ Nova anamnese</button><button type="button" class="btn" onclick="newBeforeAfter(window.__EDDU_ATTENDANCE_CLIENT)">📷 Foto antes / depois</button></div>';
   if(command){
    h+='<div class="card"><div class="row"><span>Comanda</span><b>'+money(command.total||0)+'</b></div><div class="row"><span>Status</span><b>'+esc(String(command.status||''))+'</b></div></div><button type="button" class="btn primary full" data-eddu-agenda-open-command="'+esc(command.id)+'">Abrir comanda</button>';
   }else{
    h+='<p class="sub">Nenhuma comanda vinculada a este atendimento.</p><button type="button" class="btn primary full" data-eddu-agenda-action="start" data-appointment-id="'+esc(apt.id)+'">▶ Iniciar atendimento</button>';
   }
   if(isChemical){
    h+='<button type="button" class="btn full" data-eddu-agenda-send-term="'+esc(apt.id)+'">📄 Enviar termo de responsabilidade (procedimento químico)</button>';
   }
   h+='<button type="button" class="btn full" onclick="openSheet(\'agenda\')">← Voltar à agenda</button>';
   return h;
  };
  window.openSheet('attendanceFile');
 }
 async function saveAttendanceNotes(id){
  const apt=getAppointment(id);if(!apt)throw new Error('Agendamento não encontrado.');
  const text=String($('edduAttendanceNotes')?.value||'').trim();
  const saved=await api().update('appointments',id,{notes:text});
  if(!saved?.id)throw new Error('O Neon não confirmou o registro do atendimento.');
  apt.notes=text;
  try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] attendance notes sync failed',e);}
  toast('Registro do atendimento salvo no Neon.');
 }
 function openCommandFromAttendance(commandId){
  if(typeof window.edduOpenCommandForEdit==='function'){window.edduOpenCommandForEdit(commandId);return;}
  window.__EDDU_COMMAND_MODE='list';window.__EDDU_COMMAND_DRAFT=null;window.state=window.state||{};window.state.activeCommandId=commandId;
  if(typeof window.render==='function')window.render('command');else window.openSheet?.('command');
 }
 async function sendAttendanceTerm(id){
  const apt=getAppointment(id);if(!apt)throw new Error('Agendamento não encontrado.');
  const client=rows('clients').find(x=>x.id===apt.client_id);
  const phone=String(client?.phone||'').replace(/\D/g,'');
  if(!client||!phone)throw new Error('Cadastre o WhatsApp do cliente para enviar o termo de responsabilidade.');
  const services=rows('appointmentServices').filter(x=>x.appointment_id===id).map(link=>rows('services').find(x=>x.id===link.service_id)).filter(Boolean).map(s=>s.name);
  const date=new Date(apt.starts_at).toLocaleDateString('pt-BR');
  /* Termo completo (frente home care/termo): mesmo texto organizado da
     tela de Documentos, guardado no documento da cliente para assinar
     no app. Sem o runtime do termo, cai no texto curto antigo. */
  const termPayload=window.EDDU_HOME_CARE&&typeof window.EDDU_HOME_CARE.buildTermPayload==='function'
   ? {...window.EDDU_HOME_CARE.buildTermPayload({clientName:client.name,procedure:services.join(' + '),risks:['Procedimento químico agendado para '+date+': '+services.join(' + ')+'. Informe alergias, gestação ou uso de medicamentos antes do procedimento.'],recommendation:''}),appointment_id:id,channel:'whatsapp',template:'responsibility_chemical'}
   : {kind:'responsibility_term',appointment_id:id,procedure:services.join(' + '),channel:'whatsapp',template:'responsibility_chemical_legacy'};
  const msg=window.EDDU_HOME_CARE&&typeof window.EDDU_HOME_CARE.termWhatsAppText==='function'&&termPayload.text
   ? window.EDDU_HOME_CARE.termWhatsAppText(termPayload)
   : 'ED & DU | Terapia da Beleza — Termo de responsabilidade\n\nOlá, '+client.name+'! Antes do procedimento ('+services.join(' + ')+') realizado em '+date+', pedimos que leia e confirme o termo de responsabilidade para procedimentos químicos: o procedimento pode alterar a estrutura dos fios; siga as orientações do profissional antes e depois; informe alergias, gestação ou uso de medicamentos. Ao confirmar, você declara estar ciente e de acordo.\n\nResponda "DE ACORDO" para confirmar.';
  let recorded=false;
  try{
   const saved=await api().insert('terms',{client_id:client.id,status:'sent',sent_at:new Date().toISOString(),payload:termPayload});
   recorded=!!saved?.id;
  }catch(e){console.error('[EDDU] attendance term record failed',e);}
  const wa='55'+phone.replace(/^55/,'');
  window.open('https://wa.me/'+wa+'?text='+encodeURIComponent(msg),'_blank');
  toast(recorded?'Termo enviado ao cliente e registrado no Neon.':'Termo aberto no WhatsApp — o registro no Neon falhou; tente novamente.');
 }
 document.addEventListener('click',async event=>{
  const action=event.target?.closest?.('[data-eddu-agenda-action],[data-eddu-agenda-save-reschedule],[data-eddu-agenda-close],[data-eddu-agenda-save-notes],[data-eddu-agenda-open-command],[data-eddu-agenda-send-term]');if(!action)return;
  event.preventDefault();event.stopPropagation();if(action.dataset.busy==='1')return;action.dataset.busy='1';
  try{
   if(action.hasAttribute('data-eddu-agenda-save-notes')){await saveAttendanceNotes(action.dataset.edduAgendaSaveNotes);return;}
   if(action.hasAttribute('data-eddu-agenda-open-command')){openCommandFromAttendance(action.dataset.edduAgendaOpenCommand);return;}
   if(action.hasAttribute('data-eddu-agenda-send-term')){await sendAttendanceTerm(action.dataset.edduAgendaSendTerm);return;}
   if(action.hasAttribute('data-eddu-agenda-close')){window.closeSheet?.();return;}
   if(action.hasAttribute('data-eddu-agenda-save-reschedule'))await reschedule(action.dataset.edduAgendaSaveReschedule);
   else{const id=action.dataset.appointmentId,apt=await resolveAppointment(id);if(!apt){const msg='Agendamento não encontrado. Verifique se ele foi criado no Neon e toque para atualizar a agenda.';showLifecycleError(msg);throw new Error(msg);}
    if(action.dataset.edduAgendaAction==='start')await startAppointment(id);
    if(action.dataset.edduAgendaAction==='file')openAttendanceFile(id);
    if(action.dataset.edduAgendaAction==='cancel')await cancelAppointment(id);
    if(action.dataset.edduAgendaAction==='reschedule')openReschedule(apt);
   }
  }catch(error){console.error('[EDDU] appointment lifecycle failed',error);const n=$('edduRescheduleError');if(n)n.textContent=error.message;showLifecycleError(error.message);}
  finally{action.dataset.busy='0';}
 },true);
 if(typeof window.masterAgendaSelectDay==='function'&&!window.__EDDU_AGENDA_DAY_WRAPPED){const originalSelectDay=window.masterAgendaSelectDay;window.masterAgendaSelectDay=function(day){window.__EDDU_SELECTED_DAY=day;return originalSelectDay.call(this,day);};window.__EDDU_AGENDA_DAY_WRAPPED=true;}
 window.__EDDU_SELECTED_DAY=window.__EDDU_SELECTED_DAY||localDate(new Date());
 const oldRender=window.render;
 if(typeof oldRender==='function')window.render=function(route,...args){const out=oldRender.call(this,route,...args);if(String(route||'').toLowerCase()==='agenda')setTimeout(enhanceCards,80);return out;};
 window.addEventListener('eddu-neon-sync-complete',()=>{if($('view')&&/agenda/i.test($('view').innerText.slice(0,300)))setTimeout(enhanceCards,50);});
 window.addEventListener('eddu-neon-data-changed',e=>{if(e.detail?.entity==='appointments')setTimeout(enhanceCards,50);});
 window.EDDU_AGENDA_LIFECYCLE_READY=true;
})();