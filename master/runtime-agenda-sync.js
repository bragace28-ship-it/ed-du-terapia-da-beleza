/* ED & DU — agenda create/close/client visibility bridge.
   Additive runtime: preserves the approved Master V46 visual artifact. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast = message => { try { if (typeof window.toast === 'function') window.toast(message); else alert(message); } catch (_) {} };
  const api = () => window.EDDU_NEON_API;
  async function requireSession() {
    if (window.__EDDU_NEON_READY !== true) throw new Error(window.__EDDU_NEON_LAST_ERROR || 'O serviço Neon ainda está inicializando.');
    if (typeof window.EDDU_NEON_REFRESH_SESSION !== 'function') throw new Error('O serviço de sessão do Neon não foi inicializado.');
    const session = await window.EDDU_NEON_REFRESH_SESSION();
    window.__EDDU_NEON_SESSION = !!session;
    window.__EDDU_NEON_SESSION_DATA = session || null;
    if (!session) { window.__EDDU_NEON_AUTH_REQUIRED?.(); throw new Error('AUTH_REQUIRED'); }
    if (!api()) throw new Error('A conexão de dados do Neon não foi inicializada.');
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
  function blockOverlaps(block, professionalId, startDate, endDate) {
    const blockProfessionalId = block?.professional_id || block?.professionalId || null;
    if (blockProfessionalId && blockProfessionalId !== professionalId) return false;
    const rawStart = block?.starts_at || block?.startsAt || (block?.date && block?.start ? block.date+'T'+block.start+':00' : null);
    const rawEnd = block?.ends_at || block?.endsAt || (block?.date && block?.end ? block.date+'T'+block.end+':00' : null);
    const blockStart = rawStart ? new Date(rawStart) : null;
    const blockEnd = rawEnd ? new Date(rawEnd) : null;
    return !!blockStart && !!blockEnd && Number.isFinite(blockStart.getTime()) && Number.isFinite(blockEnd.getTime()) &&
      blockStart < endDate && blockEnd > startDate;
  }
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
  function refreshLocalAppointments() {
    window.data.appointments = rows('appointments').map(hydrateAppointment);
    try { if (typeof window.syncAgendaCalendarM === 'function') window.syncAgendaCalendarM(); } catch (_) {}
  }
  function resolveByName(list, name) {
    const needle = String(name || '').trim().toLocaleLowerCase('pt-BR');
    return list.find(x => String(x.name || '').trim().toLocaleLowerCase('pt-BR') === needle) || null;
  }
  function timeOptions(selected, step=15) {
    const options=['<option value="">Selecione</option>'];
    for(let minutes=0;minutes<24*60;minutes+=step){
      const h=String(Math.floor(minutes/60)).padStart(2,'0'),m=String(minutes%60).padStart(2,'0'),v=h+':'+m;
      options.push('<option value="'+v+'" '+(v===selected?'selected':'')+'>'+v+'</option>');
    }
    return options.join('');
  }
  function selectOptions(list, selected, placeholder) {
    return '<option value="">'+escapeHtml(placeholder)+'</option>'+list.map(item =>
      '<option value="'+escapeHtml(item.id)+'" '+(item.id===selected?'selected':'')+'>'+escapeHtml(item.name)+'</option>'
    ).join('');
  }
  async function ensureAgendaCatalogReady() {
    if (typeof window.EDDU_NEON_SYNC !== 'function') {
      throw new Error('O serviço de sincronização do Neon não foi inicializado.');
    }
    if (window.__EDDU_NEON_SYNCING) {
      const connected = await new Promise(resolve => {
        let timeout = null;
        let finished = false;
        const finish = value => {
          if (finished) return;
          finished = true;
          if (timeout) clearTimeout(timeout);
          window.removeEventListener('eddu-neon-sync-complete', onComplete);
          resolve(value);
        };
        const onComplete = event => finish(event.detail?.connected === true);
        window.addEventListener('eddu-neon-sync-complete', onComplete, { once:true });
        timeout = setTimeout(() => finish(false), 15000);
        if (!window.__EDDU_NEON_SYNCING) finish(window.__EDDU_NEON_CONNECTED === true);
      });
      if (!connected || window.__EDDU_NEON_CONNECTED !== true) {
        throw new Error(window.__EDDU_NEON_LAST_ERROR || 'O Neon não confirmou o carregamento do catálogo.');
      }
      return true;
    }
    const connected = await window.EDDU_NEON_SYNC();
    if (connected !== true || window.__EDDU_NEON_CONNECTED !== true) {
      throw new Error(window.__EDDU_NEON_LAST_ERROR || 'O Neon não confirmou o carregamento do catálogo.');
    }
    return true;
  }

  async function openAdd(day) {
    try {
      await ensureAgendaCatalogReady();
    } catch (error) {
      console.error('[EDDU] appointment catalog sync failed', error);
      toast('Não foi possível carregar clientes, profissionais e serviços do Neon. '+String(error?.message || error));
      return;
    }
    const date = day || localDate(new Date());
    const clients = rows('clients').filter(x => x.active !== false && String(x.status || 'Ativo').toLowerCase() !== 'inativo');
    const professionals = rows('professionals').filter(x => x.active !== false && String(x.status || 'Ativo').toLowerCase() !== 'inativo');
    const services = rows('services').filter(x => x.active !== false && String(x.status || 'Ativo').toLowerCase() !== 'inativo');
    const clientField = '<select id="aptClientId" required>'+selectOptions(clients, window.__EDDU_PENDING_CLIENT_ID || '', 'Selecione o cliente')+'<option value="__NEW__">＋ Cadastrar novo cliente</option></select>'+
      (clients.length ? '' : '<p class="sub">Ainda não há clientes cadastrados. Use “Cadastrar novo cliente” para incluir o primeiro.</p>');
    const professionalSelected = window.__EDDU_PENDING_PROFESSIONAL_ID || '';
    const pendingServiceIds = Array.isArray(window.__EDDU_PENDING_SERVICE_IDS) ? window.__EDDU_PENDING_SERVICE_IDS : (window.__EDDU_PENDING_SERVICE_ID ? [window.__EDDU_PENDING_SERVICE_ID] : []);
    const professionalField = professionals.length
      ? '<select id="aptProfessionalId" required>'+selectOptions(professionals, professionalSelected, 'Selecione o profissional')+'</select><button type="button" class="btn full" onclick="window.openAgendaProfessionalCreateM()">＋ Cadastrar novo profissional</button>'
      : '<p class="sub">Nenhum profissional cadastrado no Neon. Cadastre agora para liberar a Agenda.</p><button type="button" class="btn full" onclick="window.openAgendaProfessionalCreateM()">＋ Cadastrar novo profissional</button><select id="aptProfessionalId" required disabled><option value="">Profissional indisponível</option></select>';
    const serviceField = services.length
      ? '<div id="aptServicesList" style="display:grid;gap:8px">'+services.map(item=>'<label class="row" style="align-items:flex-start;gap:10px;padding:9px;border:1px solid var(--border,#ddd);border-radius:10px"><input class="apt-service-checkbox" type="checkbox" value="'+escapeHtml(item.id)+'" data-price="'+Number(item.price_base ?? item.price ?? 0)+'" data-duration="'+Number(item.duration_minutes || 60)+'" '+(pendingServiceIds.includes(item.id)?'checked':'')+'><span style="flex:1"><b>'+escapeHtml(item.name)+'</b><small style="display:block">Base: '+money(item.price_base ?? item.price ?? 0)+(Number(item.price_long ?? item.price_base ?? item.price ?? 0)!==Number(item.price_base ?? item.price ?? 0)?' · Cabelo longo: '+money(item.price_long):'')+' · '+Number(item.duration_minutes || 60)+' min</small></span></label>').join('')+'</div><div id="aptServicesSummary" class="card" style="margin-top:10px"><b>Selecione um ou mais serviços</b></div>'
      : '<p class="sub">Nenhum serviço cadastrado no Neon. Cadastre agora para liberar a Agenda.</p><button type="button" class="btn full" onclick="window.openAgendaServiceCreateM()">＋ Cadastrar serviço</button>';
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
      '<div class="row"><div><label>Data</label><input id="aptDate" type="date" value="'+escapeHtml(date)+'" required></div><div><label>Início</label><select id="aptStart" required>'+timeOptions("10:00")+'</select></div></div>'+
      '<div class="row"><div><label>Término</label><select id="aptEnd" required>'+timeOptions("11:00")+'</select></div><div><label>Status</label><select id="aptStatus"><option value="Confirmado">Confirmado</option><option value="Pendente">Pendente</option></select></div></div>'+
      '<div class="action-row"><button id="edduSaveAppointment" type="button" class="btn primary full">Salvar agendamento</button><button id="edduCancelAppointment" type="button" class="btn full">Cancelar</button></div></div>';
    window.openSheet('agendaAdd');
  }
  window.openAgendaClientCreateM = function (date) {
    const returnDate=date||$('aptDate')?.value||window.selectedDayM||localDate(new Date());
    window.views.agendaClientCreate=()=>'<h2>Novo cliente</h2><p class="sub">Cadastro gravado diretamente no Neon.</p>'+'<label>Nome completo *</label><input id="aptNewClientName" maxlength="160" required placeholder="Nome do cliente">'+'<label>WhatsApp</label><input id="aptNewClientPhone" maxlength="30" placeholder="Telefone">'+'<label>E-mail</label><input id="aptNewClientEmail" type="email" maxlength="254" placeholder="cliente@email.com">'+'<label>CPF</label><input id="aptNewClientCpf" maxlength="20" placeholder="CPF (opcional)">'+ '<div id="aptClientError" role="alert" style="display:none;color:#b42318;margin:10px 0"></div>'+'<div class="action-row"><button type="button" class="btn primary full" onclick="window.saveAgendaClientM(\''+escapeHtml(returnDate)+'\')">Salvar cliente</button><button type="button" class="btn full" onclick="window.openAgendaAddM(\''+escapeHtml(returnDate)+'\')">Voltar</button></div>';window.openSheet('agendaClientCreate');
  };
  window.saveAgendaClientM=async function(date){const name=String($('aptNewClientName')?.value||'').trim().replace(/\\s+/g,' '),phone=String($('aptNewClientPhone')?.value||'').trim(),email=String($('aptNewClientEmail')?.value||'').trim().toLowerCase(),cpf=String($('aptNewClientCpf')?.value||'').trim();const error=$('aptClientError');const fail=m=>{if(error){error.textContent=m;error.style.display='block';}toast(m);};try{if(name.length<2)throw new Error('Informe o nome do cliente.');if(email&&!/^([^\\s@]+)@([^\\s@]+)\\.([^\\s@]+)$/.test(email))throw new Error('Informe um e-mail válido.');await requireSession();const saved=await api().insert('clients',{name,phone:phone||null,email:email||null,cpf:cpf||null,active:true,loyalty_points:0});if(!saved?.id)throw new Error('O Neon não confirmou o cadastro.');window.data.clients=[saved,...rows('clients').filter(x=>x.id!==saved.id)];window.__EDDU_PENDING_CLIENT_ID=saved.id;toast('Cliente cadastrado no Neon.');await openAdd(date);}catch(e){console.error('[EDDU] client create failed',e);fail('Não foi possível cadastrar o cliente: '+String(e?.message||e));}};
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
      window.__EDDU_PENDING_SERVICE_ID=saved.id;
      toast('Serviço cadastrado no Neon.');
      openAdd(date);
    } catch(e) { console.error('[EDDU] service create failed',e); fail('Não foi possível cadastrar o serviço: '+String(e?.message||e)); }
  };

  let saving = false;
  async function saveAdd() {
    if (saving) return;
    const date = $('aptDate')?.value, start = $('aptStart')?.value, end = $('aptEnd')?.value;
    const clientId = $('aptClientId')?.value || null;
    const professionalId = $('aptProfessionalId')?.value || null;
    const selectedServices = Array.from(document.querySelectorAll('.apt-service-checkbox:checked')).map(input => { const item=rows('services').find(x => x.id === input.value); if(!item)return null; return {...item,appointment_price:Number(input.dataset.price ?? item.price_base ?? item.price ?? 0),appointment_duration:Number(input.dataset.duration ?? item.duration_minutes ?? 60)}; }).filter(Boolean);
    const client = clientId ? rows('clients').find(x => x.id === clientId) : null;
    const professional = professionalId ? rows('professionals').find(x => x.id === professionalId) : null;
    const service = selectedServices[0] || null;
    const clientName = client?.name || '';
    const professionalName = professional?.name || '';
    const serviceName = selectedServices.map(x => x.name).join(' + ');
    if (!date || !start || !end || !clientId || !professionalId || !clientName || !professionalName || !selectedServices.length) return toast('Selecione cliente, profissional e pelo menos um serviço, além de data e horários.');
    if (selectedServices.some(item => !Number.isFinite(item.appointment_price) || item.appointment_price < 0 || !Number.isInteger(item.appointment_duration) || item.appointment_duration < 1)) return toast('Confira os preços e as durações dos serviços selecionados.');
    // Client email is optional for an in-salon booking. When present, the client portal can match it to the signed-in account; it must never block the salon from saving an appointment.
    if (end <= start) return toast('O término deve ser posterior ao início.');
    try { await requireSession(); } catch (sessionError) { return toast(String(sessionError?.message || sessionError)); }
    const startDate = new Date(date+'T'+start+':00');
    const endDate = new Date(date+'T'+end+':00');
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || endDate <= startDate) return toast('Data ou horário inválido.');
    if (rows('blocks').some(block => blockOverlaps(block, professionalId, startDate, endDate))) return toast('Este horário está bloqueado na Agenda.');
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
      const session = await window.EDDU_NEON_REFRESH_SESSION();
      const authToken = session?.session?.token || session?.token || session?.accessToken || session?.session?.accessToken;
      if (!authToken) throw new Error('Sessão autenticada inválida. Entre novamente.');
      const response = await fetch('/api/appointments', {
        method:'POST', credentials:'same-origin', cache:'no-store',
        headers:{'Content-Type':'application/json','Accept':'application/json','Authorization':'Bearer '+authToken},
        body:JSON.stringify({...payload, services:selectedServices.map(selected=>({service_id:selected.id,price:Number(selected.appointment_price),duration_minutes:Number(selected.appointment_duration)}))})
      });
      const result = await response.json().catch(()=>({}));
      if (!response.ok || result.ok===false) throw new Error(result.message||result.error||('Falha na API ('+response.status+').'));
      const saved=result.appointment, serviceLinks=result.services||[];
      if (!saved?.id || !serviceLinks.length) throw new Error('O Neon não confirmou o agendamento e seus serviços.');
      window.data.appointmentServices = [...serviceLinks, ...rows('appointmentServices').filter(x => x.appointment_id !== saved.id)];
      const hydrated = hydrateAppointment({ ...saved, service:serviceName, client:clientName, professional:professionalName });
      try { if(typeof window.edduGoogleCalendarSync==='function'&&!['requested','pending','solicitado'].includes(String(hydrated.status||'').toLowerCase())) void window.edduGoogleCalendarSync(hydrated,'create'); } catch(googleError) { console.error('[EDDU] Google Calendar create enqueue failed',googleError); }
      window.data.appointments = [hydrated, ...rows('appointments').filter(x => x.id !== saved.id)];
      try { if (typeof window.syncAgendaCalendarM === 'function') window.syncAgendaCalendarM(); } catch (_) {}
      try { if (typeof window.EDDU_NEON_SYNC === 'function') await window.EDDU_NEON_SYNC(); } catch (syncError) { console.error('[EDDU] post-appointment refresh failed', syncError); }
      refreshLocalAppointments();
      window.selectedDayM = date;
      toast('Agendamento salvo no Neon e sincronizado com a agenda do cliente.');
      window.closeSheet();
      if (typeof window.render === 'function') window.render('agenda');
      else window.openSheet('agenda');
    } catch (error) {
      console.error('[EDDU] appointment create failed', error);
      toast('Não foi possível salvar: '+String(error?.message || error));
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
  document.addEventListener('change', event => {
    if(event.target?.id==='aptClientId' && event.target.value==='__NEW__'){window.openAgendaClientCreateM($('aptDate')?.value||window.selectedDayM);}
    if (!event.target?.matches?.('.apt-service-checkbox')) return;
    const selected = Array.from(document.querySelectorAll('.apt-service-checkbox:checked'));
    const total = selected.reduce((sum,input)=>sum+Number(input.dataset.price||0),0);
    const duration = selected.reduce((sum,input)=>sum+Number(input.dataset.duration||0),0);
    const summary = $('aptServicesSummary');
    if (summary) summary.innerHTML = selected.length ? '<div class="row"><span>Serviços selecionados</span><b>'+selected.length+'</b></div><div class="row"><span>Duração total estimada</span><b>'+duration+' min</b></div><div class="row"><b>Total previsto</b><b>'+money(total)+'</b></div>' : '<b>Selecione um ou mais serviços</b>';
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
    if (event.detail?.entity === 'appointments' || event.detail?.entity === 'appointment_services' || event.detail?.entity === 'clients' || event.detail?.entity === 'professionals' || event.detail?.entity === 'services') refreshLocalAppointments();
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

  // Mobile layout repair: native dropdowns and appointment persistence remain untouched.
  if (!document.getElementById('eddu-agenda-form-polish-v46')) {
    const polish=document.createElement('style');polish.id='eddu-agenda-form-polish-v46';
    polish.textContent=`
      #shade #aptClientId,#shade #aptProfessionalId,#shade #aptDate,#shade #aptStart,#shade #aptEnd,#shade #aptStatus{display:block!important;box-sizing:border-box!important;width:100%!important;max-width:100%!important;min-width:0!important;min-height:48px!important;padding:12px!important}
      #shade #aptServicesList{display:block!important;width:100%!important;min-width:0!important}
      #shade .eddu-agenda-service-picker{display:grid!important;gap:10px!important;width:100%!important;min-width:0!important}
      #shade .eddu-agenda-service-toggle{width:100%!important;min-height:48px!important;text-align:left!important}
      #shade .eddu-agenda-service-dropdown{width:100%!important;max-height:42vh!important;overflow-y:auto!important;border:1px solid var(--border,#ddd)!important;border-radius:12px!important;padding:8px!important;background:var(--card,#fff)!important;box-sizing:border-box!important}
      #shade .eddu-agenda-service-dropdown[hidden]{display:none!important}
      #shade .eddu-agenda-service-option{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(112px,140px)!important;gap:10px!important;align-items:center!important;padding:10px!important;border-bottom:1px solid var(--border,#eee)!important}
      #shade .eddu-agenda-service-choice{display:flex!important;align-items:center!important;gap:10px!important;min-width:0!important}
      #shade .eddu-agenda-service-choice input{width:22px!important;height:22px!important;flex:0 0 22px!important}
      #shade .eddu-agenda-service-choice b,#shade .eddu-agenda-service-choice small{display:block!important;overflow-wrap:anywhere!important}
      #shade .eddu-agenda-service-price{display:grid!important;gap:4px!important;min-width:0!important;font-size:12px!important}
      #shade .eddu-agenda-service-price input{width:100%!important;min-width:0!important;box-sizing:border-box!important;min-height:42px!important;padding:8px!important}
      @media(max-width:480px){#shade .eddu-agenda-service-option{grid-template-columns:minmax(0,1fr)!important}}
      #shade label{box-sizing:border-box!important;max-width:100%!important}
      #shade #aptServicesSummary{width:100%!important;min-width:0!important;box-sizing:border-box!important}
      #shade .row:has(#aptDate),#shade .row:has(#aptEnd){display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px!important;align-items:start!important}
      #shade .row:has(#aptDate)>div,#shade .row:has(#aptEnd)>div{min-width:0!important}
      #shade .action-row:has(#edduSaveAppointment){display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important;width:100%!important}
      #shade #edduSaveAppointment,#shade #edduCancelAppointment{box-sizing:border-box!important;width:100%!important;min-width:0!important;min-height:48px!important;white-space:normal!important;overflow-wrap:anywhere!important}
      @media(max-width:480px){#shade .row:has(#aptDate),#shade .row:has(#aptEnd),#shade .action-row:has(#edduSaveAppointment){grid-template-columns:minmax(0,1fr)!important}}
    `;document.head.appendChild(polish);
  }
  refreshLocalAppointments();
  // Full appointment editing stays on the approved Master sheet, but persists all fields and service links in Neon.
  let editingAppointment = false;
  window.openAgendaEditM = async function (id) {
    try { await ensureAgendaCatalogReady(); } catch (error) { toast('Não foi possível carregar os dados da Agenda: '+String(error?.message||error)); return; }
    const appointment = rows('appointments').map(hydrateAppointment).find(item => item.id === id);
    if (!appointment) return toast('Agendamento não encontrado no Neon. Atualize a Agenda e tente novamente.');
    if (['in_progress','completed','cancelled','no_show'].includes(String(appointment.status||'').toLowerCase())) return toast('Este atendimento já foi iniciado ou encerrado e não permite alteração de cliente, profissional ou serviços.');
    const clients = rows('clients'), professionals = rows('professionals'), services = rows('services');
    const links = rows('appointmentServices').filter(item => item.appointment_id === id);
    const selectedIds = new Set(links.map(item => item.service_id));
    if (!selectedIds.size && appointment.service_id) selectedIds.add(appointment.service_id);
    if (window.__EDDU_EDIT_PENDING_SERVICE_ID) selectedIds.add(window.__EDDU_EDIT_PENDING_SERVICE_ID);
    const clientOptions = selectOptions(clients, appointment.client_id || '', 'Selecione o cliente');
    const professionalOptions = selectOptions(professionals, appointment.professional_id || '', 'Selecione o profissional');
    const serviceRows = services.map(item => {
      const link = links.find(row => row.service_id === item.id);
      const checked = selectedIds.has(item.id);
      const price = Number(link?.price ?? item.price_base ?? item.price ?? 0);
      const duration = Number(link?.duration_minutes ?? item.duration_minutes ?? 60);
      return '<div class="apt-edit-service-row" data-service-row="'+escapeHtml(item.id)+'" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(95px,120px) minmax(80px,96px);gap:8px;align-items:center;padding:9px;border:1px solid var(--border,#ddd);border-radius:10px;margin:8px 0">'+
        '<label style="display:flex;gap:8px;align-items:center;min-width:0"><input class="apt-edit-service-checkbox" type="checkbox" value="'+escapeHtml(item.id)+'" '+(checked?'checked':'')+'><span><b>'+escapeHtml(item.name)+'</b><small style="display:block">'+escapeHtml(item.description||'Serviço cadastrado')+'</small></span></label>'+
        '<div><label style="font-size:12px">Valor (R$)</label><input class="apt-edit-service-price" type="number" min="0" step="0.01" value="'+price.toFixed(2)+'" style="width:100%;min-width:0;box-sizing:border-box"></div>'+
        '<div><label style="font-size:12px">Duração (min)</label><input class="apt-edit-service-duration" type="number" min="1" step="1" value="'+duration+'" style="width:100%;min-width:0;box-sizing:border-box"></div></div>';
    }).join('');
    const date = appointment.date || localDate(appointment.starts_at), start = appointment.start || localTime(appointment.starts_at), end = appointment.end || localTime(appointment.ends_at);
    const status = String(appointment.status||'confirmed').toLowerCase();
    const statusOptions = [['requested','Pendente'],['confirmed','Confirmado'],['rescheduled','Reagendado']];
    if (!statusOptions.some(item => item[0] === status)) statusOptions.push([status,status==='no_show'?'Não compareceu':status==='completed'?'Concluído':'Status atual']);
    window.views = window.views || {};
    window.views.agendaEdit = () => '<h2>Editar agendamento</h2><p class="sub">Alterações salvas diretamente no Neon. Selecione cliente, profissional e um ou mais serviços.</p>'+
      '<div class="card"><label>Cliente</label><select id="aptEditClientId" required>'+clientOptions+'</select>'+
      '<label>Profissional</label><select id="aptEditProfessionalId" required>'+professionalOptions+'</select>'+
      '<label>Serviços do atendimento</label><div id="aptEditServicesList">'+(serviceRows||'<p class="sub">Nenhum serviço cadastrado.</p>')+'</div>'+
      '<button type="button" class="btn full" onclick="window.openAgendaEditServiceCreateM(\''+escapeHtml(id)+'\')">＋ Cadastrar serviço personalizado</button>'+
      '<div id="aptEditServicesSummary" class="card" style="margin-top:10px"><b>Selecione um ou mais serviços</b></div>'+
      '<div class="row"><div><label>Data</label><input id="aptEditDate" type="date" value="'+escapeHtml(date)+'" required></div><div><label>Início</label><select id="aptEditStart" required>'+timeOptions(start)+'</select></div></div>'+
      '<div class="row"><div><label>Término</label><select id="aptEditEnd" required>'+timeOptions(end)+'</select></div><div><label>Status</label><select id="aptEditStatus">'+statusOptions.map(item=>'<option value="'+escapeHtml(item[0])+'" '+(item[0]===status?'selected':'')+'>'+escapeHtml(item[1])+'</option>').join('')+'</select></div></div>'+
      '<div id="aptEditError" role="alert" style="display:none;color:#b42318;margin:10px 0"></div>'+
      '<div class="action-row"><button id="edduSaveAppointmentEdit" type="button" class="btn primary full" onclick="window.saveAgendaEditM(\''+escapeHtml(id)+'\')">Salvar alterações</button><button type="button" class="btn full" onclick="window.openSheet(\'agenda\')">Cancelar</button></div></div>';
    window.__EDDU_EDIT_PENDING_SERVICE_ID = null;
    window.openSheet('agendaEdit');
    const refreshSummary = () => {
      const root = $('aptEditServicesList'), summary = $('aptEditServicesSummary');
      if (!root || !summary) return;
      const chosen = Array.from(root.querySelectorAll('.apt-edit-service-checkbox:checked'));
      const total = chosen.reduce((sum, checkbox) => { const row=checkbox.closest('[data-service-row]'); return sum+Number(row?.querySelector('.apt-edit-service-price')?.value||0); },0);
      const duration = chosen.reduce((sum, checkbox) => { const row=checkbox.closest('[data-service-row]'); return sum+Number(row?.querySelector('.apt-edit-service-duration')?.value||0); },0);
      summary.innerHTML = chosen.length ? '<div class="row"><span>Serviços selecionados</span><b>'+chosen.length+'</b></div><div class="row"><span>Duração total</span><b>'+duration+' min</b></div><div class="row"><b>Total previsto</b><b>'+money(total)+'</b></div>' : '<b>Selecione um ou mais serviços</b>';
    };
    setTimeout(() => { $('aptEditServicesList')?.addEventListener('change',refreshSummary); $('aptEditServicesList')?.addEventListener('input',refreshSummary); refreshSummary(); },0);
  };
  window.openAgendaEditServiceCreateM = function (id) {
    window.views = window.views || {};
    window.views.agendaEditServiceCreate = () => '<h2>Novo serviço personalizado</h2><p class="sub">O serviço será cadastrado no Neon e poderá ser vinculado a este agendamento.</p>'+
      '<label>Nome do serviço *</label><input id="aptEditNewServiceName" maxlength="160" required placeholder="Ex.: Tratamento personalizado">'+
      '<label>Descrição</label><textarea id="aptEditNewServiceDescription" rows="2" maxlength="1000"></textarea>'+
      '<label>Preço (R$) *</label><input id="aptEditNewServicePrice" type="number" min="0" step="0.01" value="0" required>'+
      '<label>Duração (minutos) *</label><input id="aptEditNewServiceDuration" type="number" min="1" step="1" value="60" required>'+
      '<div id="aptEditNewServiceError" role="alert" style="display:none;color:#b42318;margin:10px 0"></div>'+
      '<div class="action-row"><button type="button" class="btn primary full" onclick="window.saveAgendaEditServiceM(\''+escapeHtml(id)+'\')">Salvar serviço</button><button type="button" class="btn full" onclick="window.openAgendaEditM(\''+escapeHtml(id)+'\')">Voltar</button></div>';
    window.openSheet('agendaEditServiceCreate');
  };
  window.saveAgendaEditServiceM = async function (id) {
    const name=String($('aptEditNewServiceName')?.value||'').trim().replace(/\s+/g,' '),description=String($('aptEditNewServiceDescription')?.value||'').trim();
    const price=Number($('aptEditNewServicePrice')?.value),duration=Number($('aptEditNewServiceDuration')?.value),error=$('aptEditNewServiceError');
    try {
      if(name.length<2)throw new Error('Informe o nome do serviço.');
      if(!Number.isFinite(price)||price<0||!Number.isInteger(duration)||duration<1)throw new Error('Confira preço e duração do serviço.');
      await requireSession();
      const saved=await api().insert('services',{name,description:description||null,price,price_base:price,price_long:price,service_cost:0,duration_minutes:duration,active:true});
      if(!saved?.id)throw new Error('O Neon não confirmou o cadastro do serviço.');
      window.data.services=[saved,...rows('services').filter(item=>item.id!==saved.id)];
      window.__EDDU_EDIT_PENDING_SERVICE_ID=saved.id;
      toast('Serviço personalizado cadastrado no Neon.');
      await window.openAgendaEditM(id);
    } catch(e) { if(error){error.textContent=String(e?.message||e);error.style.display='block';}toast('Não foi possível cadastrar o serviço: '+String(e?.message||e)); }
  };
  window.saveAgendaEditM = async function (id) {
    if (editingAppointment) return;
    const date=$('aptEditDate')?.value,start=$('aptEditStart')?.value,end=$('aptEditEnd')?.value;
    const clientId=$('aptEditClientId')?.value,professionalId=$('aptEditProfessionalId')?.value,status=$('aptEditStatus')?.value;
    const selected=Array.from(document.querySelectorAll('.apt-edit-service-checkbox:checked')).map(checkbox=>{
      const row=checkbox.closest('[data-service-row]'),service=rows('services').find(item=>item.id===checkbox.value);
      return {service_id:checkbox.value,price:Number(row?.querySelector('.apt-edit-service-price')?.value),duration_minutes:Number(row?.querySelector('.apt-edit-service-duration')?.value),name:service?.name||''};
    });
    const error=$('aptEditError'),button=$('edduSaveAppointmentEdit');
    const fail=message=>{if(error){error.textContent=message;error.style.display='block';}toast(message);};
    try {
      if(!date||!start||!end||!clientId||!professionalId||!status||!selected.length)throw new Error('Selecione cliente, profissional, pelo menos um serviço, data e horários.');
      if(end<=start)throw new Error('O horário de término deve ser posterior ao início.');
      if(selected.some(item=>!Number.isFinite(item.price)||item.price<0||!Number.isInteger(item.duration_minutes)||item.duration_minutes<1))throw new Error('Confira os preços e durações dos serviços selecionados.');
      const startDate=new Date(date+'T'+start+':00'),endDate=new Date(date+'T'+end+':00');
      if(!Number.isFinite(startDate.getTime())||!Number.isFinite(endDate.getTime())||endDate<=startDate)throw new Error('Data ou horário inválido.');
      if(rows('blocks').some(block=>blockOverlaps(block,professionalId,startDate,endDate)))throw new Error('Este horário está bloqueado na Agenda.');
      if(rows('appointments').map(hydrateAppointment).some(item=>item.id!==id&&item.professional_id===professionalId&&!['cancelled','canceled','completed','no_show'].includes(String(item.status||'').toLowerCase())&&new Date(item.starts_at)<endDate&&new Date(item.ends_at)>startDate))throw new Error('Já existe atendimento nesse intervalo para o profissional selecionado.');
      const client=rows('clients').find(item=>item.id===clientId),professional=rows('professionals').find(item=>item.id===professionalId);
      if(!client||!professional)throw new Error('Cliente ou profissional não encontrado no cadastro do Neon.');
      const session=await requireSession(),token=session?.session?.token||session?.session?.access_token||session?.token||session?.accessToken||session?.session?.accessToken;
      if(!token)throw new Error('Sessão autenticada inválida. Entre novamente.');
      editingAppointment=true;if(button){button.disabled=true;button.textContent='Salvando…';}
      const response=await fetch('/api/appointments',{method:'PATCH',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({id,client_id:clientId,professional_id:professionalId,starts_at:startDate.toISOString(),ends_at:endDate.toISOString(),status,notes:rows('appointments').find(item=>item.id===id)?.notes||null,services:selected.map(item=>({service_id:item.service_id,price:item.price,duration_minutes:item.duration_minutes}))})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!result.ok||!result.appointment?.id||!Array.isArray(result.services)||result.services.length!==selected.length)throw new Error(result.message||result.error||'O Neon não confirmou a edição do agendamento e de seus serviços.');
      window.data.appointmentServices=[...result.services,...rows('appointmentServices').filter(item=>item.appointment_id!==id)];
      const saved=hydrateAppointment({...result.appointment,client:client.name,professional:professional.name,service:selected.map(item=>item.name).join(' + ')});
      window.data.appointments=[saved,...rows('appointments').filter(item=>item.id!==id)];
      try{if(typeof window.edduGoogleCalendarSync==='function'&&!['requested','pending','solicitado'].includes(String(saved.status||'').toLowerCase()))void window.edduGoogleCalendarSync(saved,'update');}catch(calendarError){console.error('[EDDU] Google Calendar edit enqueue failed',calendarError);}
      try{if(typeof window.EDDU_NEON_SYNC==='function')await window.EDDU_NEON_SYNC();}catch(syncError){console.error('[EDDU] appointment edit post-save sync failed',syncError);}
      refreshLocalAppointments();window.selectedDayM=date;window.__EDDU_EDIT_PENDING_SERVICE_ID=null;
      toast('Agendamento e serviços atualizados no Neon.');window.closeSheet();if(typeof window.render==='function')window.render('agenda');else window.openSheet('agenda');
    } catch(e) { console.error('[EDDU] appointment edit failed',e);fail('Não foi possível salvar as alterações: '+String(e?.message||e)); }
    finally { editingAppointment=false;if(button){button.disabled=false;button.textContent='Salvar alterações';} }
  };
  document.addEventListener('change',event=>{if(event.target?.matches?.('.apt-edit-service-checkbox')){const root=$('aptEditServicesList');root?.dispatchEvent(new Event('change',{bubbles:false}));}});
  
  // The approved Agenda block form now writes directly to Neon and checks conflicts on the server.
  let savingAgendaBlock = false;
  window.saveAgendaBlockM = async function () {
    if (savingAgendaBlock) return;
    const date=$('blkDate')?.value,start=$('blkStart')?.value,end=$('blkEnd')?.value;
    const reason=String($('blkReason')?.value||'Bloqueio de agenda').trim()||'Bloqueio de agenda';
    const button=document.querySelector('#shade button[onclick="saveAgendaBlockM()"]');
    try {
      if(!date||!start||!end||end<=start)throw new Error('Informe data e horários válidos.');
      const startsAt=new Date(date+'T'+start+':00'),endsAt=new Date(date+'T'+end+':00');
      if(!Number.isFinite(startsAt.getTime())||!Number.isFinite(endsAt.getTime())||endsAt<=startsAt)throw new Error('Data ou horário inválido.');
      const overlap=(rowStart,rowEnd)=>{const a=new Date(rowStart),b=new Date(rowEnd);return Number.isFinite(a.getTime())&&Number.isFinite(b.getTime())&&a<endsAt&&b>startsAt;};
      if(rows('appointments').some(a=>!['cancelled','canceled','no_show','completed'].includes(String(a.status||'').toLowerCase())&&overlap(a.starts_at||a.startsAt,a.ends_at||a.endsAt)))throw new Error('Existe um atendimento neste intervalo. Escolha outro horário para bloquear.');
      if(rows('blocks').some(b=>overlap(b.starts_at||b.startsAt||(b.date&&b.start?b.date+'T'+b.start+':00':null),b.ends_at||b.endsAt||(b.date&&b.end?b.date+'T'+b.end+':00':null))))throw new Error('Este intervalo já está bloqueado.');
      savingAgendaBlock=true;if(button){button.disabled=true;button.textContent='Salvando…';}
      const session=await requireSession(),token=session?.session?.token||session?.session?.access_token||session?.token||session?.accessToken||session?.session?.accessToken;
      if(!token)throw new Error('Sessão autenticada inválida. Entre novamente.');
      const response=await fetch('/api/agenda-blocks',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({professional_id:null,starts_at:startsAt.toISOString(),ends_at:endsAt.toISOString(),reason})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!result.ok||!result.block?.id)throw new Error(result.message||result.error||'O Neon não confirmou o bloqueio ('+response.status+').');
      window.data=window.data||{};window.data.blocks=[result.block,...rows('blocks').filter(item=>item.id!==result.block.id)];
      window.dispatchEvent(new CustomEvent('eddu-neon-data-changed',{detail:{operation:'insert',entity:'agenda_blocks',row:result.block}}));
      window.selectedDayM=date;window.closeSheet?.();
      toast('Horário bloqueado e salvo no Neon.');
      if(typeof window.render==='function')window.render('agenda');else window.openSheet('agenda');
    } catch(error) { console.error('[EDDU] agenda block create failed',error);toast('Não foi possível bloquear o horário: '+String(error?.message||error)); }
    finally { savingAgendaBlock=false;const current=document.querySelector('#shade button[onclick="saveAgendaBlockM()"]');if(current){current.disabled=false;current.textContent='Salvar bloqueio';} }
  };
  window.EDDU_AGENDA_RUNTIME_READY = true;
})();
