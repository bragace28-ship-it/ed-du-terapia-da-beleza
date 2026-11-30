/* ED & DU — agenda create/close/client visibility bridge.
   Additive runtime: preserves the approved Master V46 visual artifact. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  // Targeted structural repair: find Agenda action buttons by their rendered text and reset the narrow vertical ancestors.
  function repairRenderedAgendaActions() {
    const isAgendaAction = el => /^(iniciar atendimento|cancelar atendimento|reagendar|editar agendamento)$/i.test((el.innerText||el.textContent||'').replace(/\\s+/g,' ').trim());
    document.querySelectorAll('button,[role="button"]').forEach(btn=>{
      if(!isAgendaAction(btn)) return;
      btn.style.setProperty('writing-mode','horizontal-tb','important');
      btn.style.setProperty('text-orientation','mixed','important');
      btn.style.setProperty('word-break','normal','important');
      btn.style.setProperty('overflow-wrap','normal','important');
      btn.style.setProperty('white-space','normal','important');
      btn.style.setProperty('width','auto','important');
      btn.style.setProperty('min-width','120px','important');
      btn.style.setProperty('max-width','100%','important');
      btn.style.setProperty('height','auto','important');
      btn.style.setProperty('min-height','44px','important');
      btn.style.setProperty('flex','1 1 150px','important');
      btn.style.setProperty('transform','none','important');
      btn.style.setProperty('rotate','none','important');
      let p=btn.parentElement;
      for(let depth=0;p&&depth<4;depth++,p=p.parentElement){
        p.style.setProperty('writing-mode','horizontal-tb','important');
        p.style.setProperty('min-width','0','important');
        p.style.setProperty('max-width','100%','important');
        p.style.setProperty('flex-wrap','wrap','important');
        p.style.setProperty('align-items','center','important');
        p.style.setProperty('gap','8px','important');
        if(depth>=1){p.style.setProperty('display','flex','important');p.style.setProperty('flex-direction','row','important');}
      }
    });
  }
  repairRenderedAgendaActions();
  if(!window.__EDDU_AGENDA_LAYOUT_OBSERVER){
    window.__EDDU_AGENDA_LAYOUT_OBSERVER=new MutationObserver(()=>repairRenderedAgendaActions());
    window.__EDDU_AGENDA_LAYOUT_OBSERVER.observe(document.body,{childList:true,subtree:true});
  }

  // Mobile Agenda card layout repair (visual-only; save flow untouched).
  function installAgendaCardLayoutFix() {
    if (document.getElementById('eddu-agenda-card-layout-fix')) return;
    const style = document.createElement('style');
    style.id = 'eddu-agenda-card-layout-fix';
    style.textContent = `
      @media (max-width: 700px) {
        #agenda .card, [id*="agenda"] .card, .agenda-card, .appointment-card, [data-appointment-id] {
          box-sizing: border-box; min-width: 0; max-width: 100%;
        }
        .agenda-card button, .appointment-card button, [data-appointment-id] button,
        #agenda .card button, [id*="agenda"] .card button {
          writing-mode: horizontal-tb !important; text-orientation: mixed !important;
          transform: none !important; rotate: none !important; letter-spacing: normal !important;
          word-break: normal !important; overflow-wrap: anywhere !important;
          white-space: normal !important; min-width: 0 !important; width: auto !important;
          max-width: 100% !important; height: auto !important; min-height: 44px !important;
          padding: 10px 14px !important; line-height: 1.25 !important; flex: 0 1 auto !important;
        }
        .agenda-card, .appointment-card, [data-appointment-id] {
          display: flex; flex-direction: column; gap: 12px;
        }
        .agenda-card .action-row, .appointment-card .action-row,
        [data-appointment-id] .action-row, #agenda .card .action-row,
        [id*="agenda"] .card .action-row {
          display: flex !important; flex-direction: row !important; flex-wrap: wrap !important;
          align-items: stretch !important; gap: 8px !important; width: 100% !important;
        }
        .agenda-card .action-row > button, .appointment-card .action-row > button,
        [data-appointment-id] .action-row > button, #agenda .card .action-row > button,
        [id*="agenda"] .card .action-row > button {
          flex: 1 1 140px !important;
        }
      }
    `;
    document.head.appendChild(style);
  }
  installAgendaCardLayoutFix();

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast = message => { try { if (typeof window.toast === 'function') window.toast(message); else alert(message); } catch (_) {} };
  const api = () => window.EDDU_NEON_API;
  async function requireSession() {
    if (window.__EDDU_NEON_READY !== true) throw new Error(window.__EDDU_NEON_LAST_ERROR || 'O serviço Neon ainda está inicializando.');
    if (!api()) throw new Error('A conexão de dados do Neon não foi inicializada.');
    // Homologation is intentionally public while using fictitious test data.
    // Production keeps the session refresh and auth-required gate.
    if (window.EDDU_PUBLIC_DEV_MODE === true) {
      window.__EDDU_NEON_SESSION = false;
      window.__EDDU_NEON_SESSION_DATA = null;
      return null;
    }
    if (typeof window.EDDU_NEON_REFRESH_SESSION !== 'function') throw new Error('O serviço de sessão do Neon não foi inicializado.');
    const session = await window.EDDU_NEON_REFRESH_SESSION();
    window.__EDDU_NEON_SESSION = !!session;
    window.__EDDU_NEON_SESSION_DATA = session || null;
    if (!session) { window.__EDDU_NEON_AUTH_REQUIRED?.(); throw new Error('AUTH_REQUIRED'); }
    return session;
  }
  const rows = key => Array.isArray(window.data?.[key]) ? window.data[key] : [];
  const money = value => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)||0);
  const localDate = value => {
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return '';
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
  };
  const localTime = value => {
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return '';
    return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  };
  function hydrateAppointment(row) {
    const client = rows('clients').find(x => x.id === row.client_id);
    const professional = rows('professionals').find(x => x.id === row.professional_id);
    const serviceLinks = rows('appointmentServices').filter(x => x.appointment_id === row.id);
    const linkedServices = serviceLinks.map(link => rows('services').find(x => x.id === link.service_id)).filter(Boolean);
    const serviceNames = linkedServices.map(x => x.name);
    const service = linkedServices[0] || rows('services').find(x => x.id === row.service_id);
    return {
      ...row,
      date: row.date || localDate(row.starts_at),
      start: row.start || localTime(row.starts_at),
      end: row.end || localTime(row.ends_at),
      client: row.client || client?.name || '',
      professional: row.professional || professional?.name || '',
      service: serviceNames.join(' + ') || row.service || service?.name || '',
      service_name: serviceNames.join(' + ') || row.service_name || service?.name || '',
      service_names: serviceNames.length ? serviceNames : (service?.name ? [service.name] : []),
      service_ids: serviceLinks.map(x => x.service_id),
      service_id: row.service_id || serviceLinks[0]?.service_id || service?.id || null,
      status: row.status || 'Confirmado'
    };
  }
  function hydrateBlock(row) {
    return { ...row, date: row.date || localDate(row.starts_at), start: row.start || localTime(row.starts_at), end: row.end || localTime(row.ends_at) || '23:59' };
  }
  function refreshLocalAppointments() {
    window.data.appointments = rows('appointments').map(hydrateAppointment);
    window.data.blocks = rows('blocks').map(hydrateBlock);
    try { if (typeof window.syncAgendaCalendarM === 'function') window.syncAgendaCalendarM(); } catch (_) {}
  }
  function resolveByName(list, name) {
    const needle = String(name || '').trim().toLocaleLowerCase('pt-BR');
    return list.find(x => String(x.name || '').trim().toLocaleLowerCase('pt-BR') === needle) || null;
  }
  function selectOptions(list, selected, placeholder) {
    return '<option value="">'+escapeHtml(placeholder)+'</option>'+list.map(item =>
      '<option value="'+escapeHtml(item.id)+'" '+(item.id===selected?'selected':'')+'>'+escapeHtml(item.name)+'</option>'
    ).join('');
  }
  function openAdd(day) {
    const date = day || localDate(new Date());
    const clients = rows('clients').filter(x => x.active !== false && String(x.status || 'Ativo').toLowerCase() !== 'inativo');
    const professionals = rows('professionals').filter(x => x.active !== false && String(x.status || 'Ativo').toLowerCase() !== 'inativo');
    const services = rows('services').filter(x => x.active !== false && String(x.status || 'Ativo').toLowerCase() !== 'inativo');
    const clientField = '<select id="aptClientId" required>'+selectOptions(clients, window.__EDDU_PENDING_CLIENT_ID || '', 'Selecione o cliente')+'<option value="__NEW__">＋ Cadastrar novo cliente</option></select>'+
      (clients.length ? '' : '<p class="sub">Ainda não há clientes cadastrados. Use “Cadastrar novo cliente” para incluir o primeiro.</p>');
    const professionalSelected = window.__EDDU_PENDING_PROFESSIONAL_ID || '';
    const pendingServiceIds = Array.isArray(window.__EDDU_PENDING_SERVICE_IDS) ? window.__EDDU_PENDING_SERVICE_IDS : (window.__EDDU_PENDING_SERVICE_ID ? [window.__EDDU_PENDING_SERVICE_ID] : []);
    window.__EDDU_APPOINTMENT_SERVICE_IDS = pendingServiceIds.slice();
    const servicePicker = '<div style="display:flex;gap:8px;align-items:stretch"><select id="aptServicePicker" style="flex:1;min-width:0">'+selectOptions(services,'','Escolha um serviço')+'</select><button type="button" id="aptAddPickedService" class="btn">Adicionar</button></div><div id="aptSelectedServices" style="display:flex;flex-direction:column;gap:8px;margin-top:10px"></div><button type="button" class="btn full" style="margin-top:10px" onclick="window.openAgendaServiceCreateM()">＋ Cadastrar novo serviço</button><div id="aptServicesSummary" class="card" style="margin-top:10px"><b>Selecione um serviço</b></div>';
    const professionalField = professionals.length
      ? '<select id="aptProfessionalId" required>'+selectOptions(professionals, professionalSelected, 'Selecione o profissional')+'</select><button type="button" class="btn full" onclick="window.openAgendaProfessionalCreateM()">＋ Cadastrar novo profissional</button>'
      : '<p class="sub">Nenhum profissional cadastrado no Neon. Cadastre agora para liberar a Agenda.</p><button type="button" class="btn full" onclick="window.openAgendaProfessionalCreateM()">＋ Cadastrar novo profissional</button><select id="aptProfessionalId" required disabled><option value="">Profissional indisponível</option></select>';
    const serviceField = services.length ? servicePicker : '<p class="sub">Nenhum serviço cadastrado. Cadastre agora.</p><button type="button" class="btn full" onclick="window.openAgendaServiceCreateM()">＋ Cadastrar novo serviço</button><div id="aptSelectedServices"></div><div id="aptServicesSummary" class="card"></div>';
    window.__EDDU_PENDING_PROFESSIONAL_ID = null;
    window.__EDDU_PENDING_SERVICE_ID = null;
    window.__EDDU_PENDING_SERVICE_IDS = null;
    const pendingClientId = window.__EDDU_PENDING_CLIENT_ID || '';
    window.__EDDU_PENDING_CLIENT_ID = null;
    window.views.agendaAdd = () =>
      '<h2>Adicionar agendamento</h2><p class="sub">Novo atendimento diretamente na Agenda.</p>'+
      '<div class="card"><label>Cliente</label>'+clientField+
      '<label>Profissional</label>'+professionalField+
      '<label>Serviços do atendimento</label><p class="sub">Selecione quantos procedimentos forem necessários. Os valores aparecem somente nesta tela profissional.</p>'+serviceField+
      '<div id="edduAppointmentError" role="alert" style="display:none;color:#b42318;font-weight:600;margin:10px 0"></div>'+      '<div class="row"><div><label>Data</label><input id="aptDate" type="date" value="'+escapeHtml(date)+'" required></div><div><label>Início</label><input id="aptStart" type="time" value="10:00" required></div></div>'+
      '<div class="row"><div><label>Término</label><input id="aptEnd" type="time" value="11:00" required></div><div><label>Status</label><select id="aptStatus"><option value="Confirmado">Confirmado</option><option value="Pendente">Pendente</option></select></div></div>'+
      '<div class="action-row"><button id="edduSaveAppointment" type="button" class="btn primary full" onclick="window.saveAgendaAddM && window.saveAgendaAddM()">Salvar agendamento</button><button id="edduCancelAppointment" type="button" class="btn full">Cancelar</button></div></div>';
    window.openSheet('agendaAdd');
    setTimeout(renderPickedServices,40);
  }
  window.openAgendaProfessionalCreateM = function (requestedDate, requestedReturnRoute) {
    const returnRoute = requestedReturnRoute === 'command' ? 'command' : 'agenda';
    window.__EDDU_PROFESSIONAL_RETURN_ROUTE = returnRoute;
    window.__EDDU_PENDING_PROFESSIONAL_ID = $('aptProfessionalId')?.value || window.__EDDU_PENDING_PROFESSIONAL_ID || '';
    const date = requestedDate || $('aptDate')?.value || window.selectedDayM || localDate(new Date());
    window.views.agendaProfessionalCreate = () =>
      '<h2>Novo profissional</h2><p class="sub">Cadastre quem realizará os atendimentos. O registro será salvo no Neon.</p>'+
      '<label>Nome completo *</label><input id="aptNewProfessionalName" maxlength="160" placeholder="Nome do profissional" required>'+
      '<label>WhatsApp</label><input id="aptNewProfessionalPhone" maxlength="30" placeholder="(11) 99999-9999">'+
      '<label>E-mail</label><input id="aptNewProfessionalEmail" type="email" maxlength="254" placeholder="profissional@email.com">'+
      '<label>Especialidade</label><input id="aptNewProfessionalSpecialty" maxlength="160" placeholder="Ex.: Terapeuta capilar">'+
      '<label>Comissão (%)</label><input id="aptNewProfessionalCommission" type="number" min="0" max="100" step="0.01" value="30">'+
      '<div id="aptProfessionalError" role="alert" style="display:none;color:#b42318;margin:10px 0"></div>'+
      '<div class="action-row"><button type="button" class="btn primary full" onclick="window.saveAgendaProfessionalM(\''+escapeHtml(date)+'\')">Salvar profissional</button>'+
      '<button type="button" class="btn full" onclick="window.openAgendaAddM(\''+escapeHtml(date)+'\')">Voltar</button></div>';
    window.openSheet('agendaProfessionalCreate');
  };
  window.saveAgendaProfessionalM = async function (date) {
    const name = String($('aptNewProfessionalName')?.value || '').trim().replace(/\s+/g,' ');
    const phone = String($('aptNewProfessionalPhone')?.value || '').trim();
    const email = String($('aptNewProfessionalEmail')?.value || '').trim().toLowerCase();
    const specialty = String($('aptNewProfessionalSpecialty')?.value || '').trim();
    const commission = Number($('aptNewProfessionalCommission')?.value || 0);
    const error = $('aptProfessionalError');
    const fail = message => { if(error){error.textContent=message;error.style.display='block';} toast(message); };
    try {
      if(name.length<2) throw new Error('Informe o nome do profissional.');
      if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Informe um e-mail válido ou deixe o campo vazio.');
      if(!Number.isFinite(commission)||commission<0||commission>100) throw new Error('A comissão deve estar entre 0 e 100%.');
      await requireSession();
      const saved=await api().insert('professionals',{name,phone:phone||null,email:email||null,specialty:specialty||null,commission_rate:commission,active:true});
      if(!saved?.id) throw new Error('O Neon não confirmou o cadastro do profissional.');
      window.data.professionals=[saved,...rows('professionals').filter(x=>x.id!==saved.id)];
      window.__EDDU_PENDING_PROFESSIONAL_ID=saved.id;
      toast('Profissional cadastrado no Neon.');
      const returnRoute=window.__EDDU_PROFESSIONAL_RETURN_ROUTE || 'agenda';
      window.__EDDU_PROFESSIONAL_RETURN_ROUTE=null;
      if(returnRoute==='command'){
        try { if(typeof window.EDDU_NEON_SYNC==='function') await window.EDDU_NEON_SYNC(); } catch(syncError) { console.error('[EDDU] professional post-save sync failed',syncError); }
        if(typeof window.render==='function') window.render('command'); else window.openSheet('command');
      } else openAdd(date);
    } catch(e) { console.error('[EDDU] professional create failed',e); fail('Não foi possível cadastrar o profissional: '+String(e?.message||e)); }
  };
  window.openAgendaServiceCreateM = function () {
    const date = $('aptDate')?.value || window.selectedDayM || localDate(new Date());
    window.__EDDU_PENDING_CLIENT_ID=$('aptClientId')?.value||window.__EDDU_PENDING_CLIENT_ID||'';
    window.__EDDU_PENDING_PROFESSIONAL_ID=$('aptProfessionalId')?.value||window.__EDDU_PENDING_PROFESSIONAL_ID||'';
    window.__EDDU_PENDING_SERVICE_IDS=(window.__EDDU_APPOINTMENT_SERVICE_IDS||[]).slice();
    window.views.agendaServiceCreate = () =>
      '<h2>Novo serviço</h2><p class="sub">Cadastre o procedimento e sua duração. O registro será salvo no Neon.</p>'+
      '<label>Nome do serviço *</label><input id="aptNewServiceName" maxlength="160" placeholder="Ex.: Terapia capilar" required>'+
      '<label>Descrição</label><textarea id="aptNewServiceDescription" rows="2" maxlength="1000" placeholder="Descrição do procedimento"></textarea>'+
      '<label>Preço (R$) *</label><input id="aptNewServicePrice" type="number" min="0" step="0.01" value="0" required>'+
      '<label>Duração (minutos) *</label><input id="aptNewServiceDuration" type="number" min="1" step="1" value="60" required>'+
      '<label>Preço cabelo longo (R$)</label><input id="aptNewServiceLongPrice" type="number" min="0" step="0.01" placeholder="Opcional">'+
      '<label>Custo do serviço (R$)</label><input id="aptNewServiceCost" type="number" min="0" step="0.01" value="0">'+
      '<div id="aptServiceError" role="alert" style="display:none;color:#b42318;margin:10px 0"></div>'+
      '<div class="action-row"><button type="button" class="btn primary full" onclick="window.saveAgendaServiceM(\''+escapeHtml(date)+'\')">Salvar serviço</button>'+
      '<button type="button" class="btn full" onclick="window.openAgendaAddM(\''+escapeHtml(date)+'\')">Voltar</button></div>';
    window.openSheet('agendaServiceCreate');
  };
  window.saveAgendaServiceM = async function (date) {
    const name=String($('aptNewServiceName')?.value||'').trim().replace(/\s+/g,' ');
    const description=String($('aptNewServiceDescription')?.value||'').trim();
    const price=Number($('aptNewServicePrice')?.value);
    const duration=Number($('aptNewServiceDuration')?.value);
    const longRaw=$('aptNewServiceLongPrice')?.value;
    const longPrice=longRaw===''||longRaw==null?price:Number(longRaw);
    const cost=Number($('aptNewServiceCost')?.value||0);
    const error=$('aptServiceError');
    const fail=message=>{if(error){error.textContent=message;error.style.display='block';}toast(message);};
    try {
      if(name.length<2) throw new Error('Informe o nome do serviço.');
      if(!Number.isFinite(price)||price<0||!Number.isFinite(longPrice)||longPrice<0||!Number.isFinite(cost)||cost<0) throw new Error('Confira os valores do serviço. Não use valores negativos.');
      if(!Number.isInteger(duration)||duration<1) throw new Error('A duração deve ser de pelo menos 1 minuto.');
      await requireSession();
      const saved=await api().insert('services',{name,description:description||null,price,price_base:price,price_long:longPrice,service_cost:cost,duration_minutes:duration,active:true});
      if(!saved?.id) throw new Error('O Neon não confirmou o cadastro do serviço.');
      window.data.services=[saved,...rows('services').filter(x=>x.id!==saved.id)];
      window.__EDDU_APPOINTMENT_SERVICE_IDS=[...(window.__EDDU_APPOINTMENT_SERVICE_IDS||[]),saved.id];
      window.__EDDU_PENDING_SERVICE_IDS=window.__EDDU_APPOINTMENT_SERVICE_IDS.slice();
      toast('Serviço cadastrado e adicionado ao agendamento.');
      openAdd(date);
    } catch(e) { console.error('[EDDU] service create failed',e); fail('Não foi possível cadastrar o serviço: '+String(e?.message||e)); }
  };

  let saving = false;
  async function saveAdd() {
    if (saving) return;
    const date = $('aptDate')?.value, start = $('aptStart')?.value, endFieldValue = $('aptEnd')?.value;
    const end = endFieldValue;
    const clientId = $('aptClientId')?.value || null;
    const professionalId = $('aptProfessionalId')?.value || null;
    const selectedServices = (Array.isArray(window.__EDDU_APPOINTMENT_SERVICE_IDS)?window.__EDDU_APPOINTMENT_SERVICE_IDS:[]).map(id=>rows('services').find(x=>x.id===id)).filter(Boolean);
    const client = clientId ? rows('clients').find(x => x.id === clientId) : null;
    const professional = professionalId ? rows('professionals').find(x => x.id === professionalId) : null;
    const service = selectedServices[0] || null;
    const clientName = client?.name || '';
    const professionalName = professional?.name || '';
    const serviceName = selectedServices.map(x => x.name).join(' + ');
    const formError = $('edduAppointmentError');
    const showFormError = message => { if(formError){formError.textContent=message;formError.style.display='block';} toast(message); };
    if (!date || !start || !end || !clientId || !professionalId || !clientName || !professionalName || !selectedServices.length) { const missing=[];if(!clientId||!clientName)missing.push('cliente');if(!professionalId||!professionalName)missing.push('profissional');if(!selectedServices.length)missing.push('serviço');if(!date)missing.push('data');if(!start||!end)missing.push('horário');return showFormError('Faltam: '+missing.join(', ')+'.'); }
    // Client email is optional for an in-salon booking. When present, the client portal can match it to the signed-in account; it must never block the salon from saving an appointment.
    if (end <= start) return showFormError('O término deve ser posterior ao início.');
    if(formError){formError.textContent='';formError.style.display='none';}
    try { await requireSession(); } catch (sessionError) { return showFormError('Falha de sessão/conexão: '+String(sessionError?.message || sessionError)); }
    const startDate = new Date(date+'T'+start+':00');
    const endDate = new Date(date+'T'+end+':00');
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || endDate <= startDate) return toast('Data ou horário inválido.');
    if (rows('blocks').map(hydrateBlock).some(b => (!b.professional_id || b.professional_id === professionalId) && b.date === date && start < b.end && end > b.start)) return toast('Este horário está bloqueado na Agenda.');
    if (rows('appointments').map(hydrateAppointment).some(a => a.date === date && a.professional_id === professionalId && !['cancelled','canceled','cancelado'].includes(String(a.status).toLowerCase()) && start < a.end && end > a.start)) return toast('Já existe atendimento nesse intervalo.');
    saving = true;
    const button = $('edduSaveAppointment');
    if (button) { button.disabled = true; button.textContent = 'Salvando…'; }
    try {
      const payload = {
        client_id: clientId,
        professional_id: professionalId,
        starts_at: startDate.toISOString(),
        ends_at: endDate.toISOString(),
        status: $('aptStatus')?.value === 'Pendente' ? 'requested' : 'confirmed',
        notes: null
      };
      const saved = await api().insert('appointments', payload);
      if (!saved?.id) throw new Error('O Neon não retornou o identificador do agendamento.');
      const serviceLinks = [];
      let serviceLinkWarning = '';
      for (const selected of selectedServices) {
        try {
          const link = await api().insert('appointment_services', { appointment_id:saved.id, service_id:selected.id, price:Number(selected.price_base ?? selected.price ?? 0), duration_minutes:Number(selected.duration_minutes || 60) });
          if (!link?.id) throw new Error('Resposta sem identificador.');
          serviceLinks.push(link);
        } catch (linkError) {
          console.error('[EDDU] service link save failed; appointment retained', linkError);
          serviceLinkWarning = ' (serviço pendente de sincronização: '+selected.name+')';
        }
      }
      window.data.appointmentServices = [...serviceLinks, ...rows('appointmentServices').filter(x => x.appointment_id !== saved.id)];
      const hydrated = hydrateAppointment({ ...saved, service:serviceName, service_name:serviceName, service_names:selectedServices.map(x=>x.name), service_ids:selectedServices.map(x=>x.id), client:clientName, professional:professionalName });
      window.data.appointments = [hydrated, ...rows('appointments').filter(x => x.id !== saved.id)];
      try { if (typeof window.syncAgendaCalendarM === 'function') window.syncAgendaCalendarM(); } catch (_) {}
      // Do not reload immediately: preserve the just-saved appointment's local service display if link sync is delayed.
      try { if (typeof window.syncAgendaCalendarM === 'function') window.syncAgendaCalendarM(); } catch (_) {}
      window.selectedDayM = date;
      toast('Agendamento salvo no Neon.'+serviceLinkWarning);
      window.closeSheet();
      if (typeof window.render === 'function') window.render('agenda');
      else window.openSheet('agenda');
    } catch (error) {
      console.error('[EDDU] appointment create failed', error);
      showFormError('Não foi possível salvar: '+String(error?.message || error));
    } finally {
      saving = false;
      const current = $('edduSaveAppointment');
      if (current) { current.disabled = false; current.textContent = 'Salvar agendamento'; }
    }
  }
  function closeModal() {
    try { window.closeSheet(); } catch (_) {}
    document.body.classList.remove('sheet-open');
    const shade = $('shade');
    if (shade) { shade.classList.remove('show'); shade.style.display='none'; }
  }
  function renderPickedServices(){
    const ids=window.__EDDU_APPOINTMENT_SERVICE_IDS||[],selected=ids.map(id=>rows('services').find(x=>x.id===id)).filter(Boolean),container=$('aptSelectedServices'),summary=$('aptServicesSummary');
    if(container)container.innerHTML=selected.map(s=>'<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;border:1px solid var(--border,#ddd);border-radius:10px"><span style="min-width:0;overflow-wrap:anywhere"><b>'+escapeHtml(s.name)+'</b><small style="display:block">'+money(s.price_base??s.price??0)+' · '+Number(s.duration_minutes||60)+' min</small></span><button type="button" class="btn" data-eddu-remove-service="'+escapeHtml(s.id)+'">Remover</button></div>').join('');
    const total=selected.reduce((sum,s)=>sum+Number(s.price_base??s.price??0),0),duration=selected.reduce((sum,s)=>sum+Number(s.duration_minutes||60),0);
    if(summary)summary.innerHTML=selected.length?'<div style="display:flex;justify-content:space-between;padding:8px 0"><span>Serviços</span><b>'+selected.length+'</b></div><div style="display:flex;justify-content:space-between;padding:8px 0"><span>Duração total</span><b>'+duration+' min</b></div><div style="display:flex;justify-content:space-between;padding:8px 0"><b>Total</b><b>'+money(total)+'</b></div>':'<b>Selecione um serviço</b>';
    const start=$('aptStart')?.value,end=$('aptEnd');if(selected.length&&start&&end){const [hh,mm]=start.split(':').map(Number),t=hh*60+mm+duration;end.value=String(Math.floor(t/60)%24).padStart(2,'0')+':'+String(t%60).padStart(2,'0');}
  }
  document.addEventListener('click',event=>{
    const add=event.target?.closest?.('#aptAddPickedService');if(add){event.preventDefault();event.stopPropagation();const picker=$('aptServicePicker'),id=picker?.value;if(!id)return toast('Escolha um serviço na lista antes de adicionar.');const ids=window.__EDDU_APPOINTMENT_SERVICE_IDS||[];if(ids.includes(id))return toast('Este serviço já está no atendimento.');window.__EDDU_APPOINTMENT_SERVICE_IDS=[...ids,id];if(picker)picker.value='';renderPickedServices();return;}
    const remove=event.target?.closest?.('[data-eddu-remove-service]');if(remove){window.__EDDU_APPOINTMENT_SERVICE_IDS=(window.__EDDU_APPOINTMENT_SERVICE_IDS||[]).filter(id=>id!==remove.dataset.edduRemoveService);renderPickedServices();}
  },true);
  document.addEventListener('change', event => {
    if (!event.target?.matches?.('#aptStart')) return;
    const selected=Array.from(document.querySelectorAll('.apt-service-checkbox:checked'));
    const duration=selected.reduce((sum,input)=>sum+Number(input.dataset.duration||0),0);
    const start=event.target.value;
    const end=$('aptEnd');
    if(selected.length&&duration&&start&&end){const [hh,mm]=start.split(':').map(Number),total=hh*60+mm+duration;end.value=String(Math.floor(total/60)%24).padStart(2,'0')+':'+String(total%60).padStart(2,'0');}
  },true);
  document.addEventListener('change', event => {
    if (!event.target?.matches?.('.apt-service-checkbox')) return;
    const selected = Array.from(document.querySelectorAll('.apt-service-checkbox:checked'));
    const total = selected.reduce((sum,input)=>sum+Number(input.dataset.price||0),0);
    const duration = selected.reduce((sum,input)=>sum+Number(input.dataset.duration||0),0);
    const summary = $('aptServicesSummary');
    if (summary) summary.innerHTML = selected.length ? '<div style="display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--border,#ddd)"><span>Serviços selecionados</span><b>'+selected.length+'</b></div><div style="display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--border,#ddd)"><span>Duração total estimada</span><b>'+duration+' min</b></div><div style="display:flex;justify-content:space-between;gap:12px;padding:10px 0"><b>Total previsto</b><b>'+money(total)+'</b></div>' : '<b>Selecione um ou mais serviços</b>';
    const startField = $('aptStart'), endField = $('aptEnd');
    if (selected.length && startField && endField && startField.value) {
      const [hh,mm]=startField.value.split(':').map(Number), totalMinutes=hh*60+mm+duration;
      endField.value=String(Math.floor(totalMinutes/60)%24).padStart(2,'0')+':'+String(totalMinutes%60).padStart(2,'0');
    }
  }, true);
  document.addEventListener('click', event => {
    const close = event.target?.closest?.('#shade .close,#shade [data-eddu-close],#shade .sheet-close,#shade [aria-label="Fechar"],#shade button[title="Fechar"]');
    if (close) {
      event.preventDefault(); event.stopImmediatePropagation(); closeModal(); return;
    }
    const save = event.target?.closest?.('#edduSaveAppointment');
    if (save) {
      event.preventDefault(); event.stopImmediatePropagation(); saveAdd(); return;
    }
    const cancel = event.target?.closest?.('#edduCancelAppointment');
    if (cancel) {
      event.preventDefault(); event.stopImmediatePropagation(); closeModal(); return;
    }
  }, true);
  window.openAgendaAddM = openAdd;
  window.saveAgendaAddM = saveAdd;

  function currentClientEmail() {
    const session = window.__EDDU_NEON_SESSION_DATA || {};
    const user = session.user || session.data?.user || {};
    return String(user.email || '').trim().toLowerCase();
  }
  function clientAppointmentsView() {
    refreshLocalAppointments();
    const email = currentClientEmail();
    const client = email ? rows('clients').find(x => String(x.email || '').trim().toLowerCase() === email) : null;
    if (!client) return '<h2>Meus agendamentos</h2><p class="sub">Não foi possível vincular este acesso a um cadastro de cliente. Solicite ao salão a associação do e-mail da sua conta ao cadastro.</p>';
    const items = rows('appointments').map(hydrateAppointment).filter(x => x.client_id === client.id).sort((a,b) => String(a.starts_at).localeCompare(String(b.starts_at)));
    if (!items.length) return '<h2>Meus agendamentos</h2><p class="sub">Você ainda não possui agendamentos.</p>';
    return '<h2>Meus agendamentos</h2>'+items.map(item =>
      '<div class="card"><b>'+escapeHtml((item.service_names || [item.service || 'Atendimento']).join(' + '))+'</b>'+
      '<p class="sub">'+escapeHtml(new Date(item.starts_at).toLocaleString('pt-BR'))+' · '+escapeHtml(item.professional || 'Profissional')+'</p>'+
      '<div class="row"><span>Status</span><b>'+escapeHtml(({confirmed:'Confirmado',requested:'Pendente',rescheduled:'Reagendado',in_progress:'Em andamento',completed:'Concluído',cancelled:'Cancelado',no_show:'Não compareceu'})[item.status] || item.status)+'</b></div></div>'
    ).join('');
  }
  window.addEventListener('eddu-neon-data-loaded', event => {
    if (event.detail?.entity === 'appointments' || event.detail?.entity === 'appointment_services' || event.detail?.entity === 'clients' || event.detail?.entity === 'professionals' || event.detail?.entity === 'services' || event.detail?.entity === 'agenda_blocks') refreshLocalAppointments();
  });
  window.addEventListener('eddu-neon-sync-complete', refreshLocalAppointments);
  const priorAppointmentsView = window.views?.appointments;
  if (window.views) window.views.appointments = clientAppointmentsView;
  window.addEventListener('eddu-neon-session-changed', () => {
    if (window.views && priorAppointmentsView && window.views.appointments === clientAppointmentsView) window.views.appointments = clientAppointmentsView;
  });
  document.addEventListener('click', event => {
    const el = event.target?.closest?.('[onclick*="openAgendaAddM"]');
    if (!el) return;
    event.preventDefault(); event.stopImmediatePropagation();
    window.openAgendaAddM(window.selectedDayM);
  }, true);

  // Mobile agenda form layout hardening: prevent service cards and action buttons from collapsing or clipping.
  if (!document.getElementById('eddu-agenda-mobile-layout-fix')) {
    const style=document.createElement('style');style.id='eddu-agenda-mobile-layout-fix';
    style.textContent='#aptServicesList{display:flex!important;flex-direction:column!important;gap:10px!important;width:100%!important;min-width:0!important}#aptServicesList .apt-service-item{display:grid!important;grid-template-columns:28px minmax(0,1fr)!important;align-items:start!important;width:100%!important;min-width:0!important;box-sizing:border-box!important}#aptServicesList .apt-service-item span,#aptServicesList .apt-service-item b,#aptServicesList .apt-service-item small{min-width:0!important;white-space:normal!important;overflow-wrap:anywhere!important}#view .action-row,#view #edduSaveAppointment,#view #edduCancelAppointment{width:100%!important;min-width:0!important;box-sizing:border-box!important}#view .action-row{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}#view .action-row button{white-space:normal!important;overflow-wrap:anywhere!important;min-height:64px!important}#view .eddu-agenda-lifecycle{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important;max-width:100%!important}#view .eddu-agenda-lifecycle button{min-width:0!important;width:100%!important;white-space:normal!important;overflow-wrap:anywhere!important;box-sizing:border-box!important;min-height:64px!important}';document.head.appendChild(style);
  }

  // V46 agenda form layout patch: presentation-only; preserves dropdowns and save handler.
  if (!document.getElementById('eddu-agenda-form-polish-v46')) {
    const polish = document.createElement('style');
    polish.id = 'eddu-agenda-form-polish-v46';
    polish.textContent = `
      #shade #aptClientId, #shade #aptProfessionalId, #shade #aptServicePicker,
      #shade #aptDate, #shade #aptStart, #shade #aptEnd, #shade #aptStatus {
        display:block!important; box-sizing:border-box!important; width:100%!important;
        max-width:100%!important; min-width:0!important; min-height:44px!important;
        padding:10px 12px!important; border-radius:10px!important;
      }
      #shade label {display:block!important; margin:12px 0 6px!important; font-weight:600!important;}
      #shade #aptDate, #shade #aptStart, #shade #aptEnd {width:100%!important;}
      #shade #aptSelectedServices, #shade #aptServicesSummary {width:100%!important;min-width:0!important;box-sizing:border-box!important;}
      #shade .row:has(#aptDate), #shade .row:has(#aptEnd) {
        display:grid!important; grid-template-columns:repeat(2,minmax(0,1fr))!important;
        gap:12px!important; align-items:start!important;
      }
      #shade .row:has(#aptDate)>div, #shade .row:has(#aptEnd)>div {min-width:0!important;}
      #shade .action-row:has(#edduSaveAppointment) {
        display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;
        gap:10px!important;width:100%!important;
      }
      #shade #edduSaveAppointment,#shade #edduCancelAppointment {
        box-sizing:border-box!important;width:100%!important;min-width:0!important;
        min-height:48px!important;white-space:normal!important;overflow-wrap:anywhere!important;
      }
      @media(max-width:480px){
        #shade .row:has(#aptDate),#shade .row:has(#aptEnd){grid-template-columns:minmax(0,1fr)!important;gap:8px!important;}
        #shade .action-row:has(#edduSaveAppointment){grid-template-columns:minmin(0,1fr)!important;}
      }
    `;
    document.head.appendChild(polish);
  }

  renderPickedServices();
  refreshLocalAppointments();
  window.EDDU_AGENDA_RUNTIME_READY = true;
})();
