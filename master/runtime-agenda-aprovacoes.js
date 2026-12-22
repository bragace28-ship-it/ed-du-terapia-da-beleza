/* ED & DU — Agenda inteligente: fila de aprovações (dez/2026).
   A IA do WhatsApp reserva horários respeitando duração do procedimento e
   descanso entre clientes; nada vira agendamento confirmado sem o Carlos
   aprovar aqui. Erro real sempre na tela; integração não configurada
   aparece como pendente, nunca como ligada. */
(function () {
  'use strict';
  window.EDDU_AGENDA_APROVACOES_READY = true;
  var state = { pending: [], expired: [], integrations: null, error: '', loading: false, loaded: false,
    professionals: [], services: [], calendarImport: null, instruction: '', notice: '', importing: false };

  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var toast = function (m) { if (window.toast) window.toast(m); };

  async function sessionToken() {
    var session = window.EDDU_NEON_REFRESH_SESSION ? await window.EDDU_NEON_REFRESH_SESSION() : null;
    var token = typeof window.EDDU_NEON_GET_ACCESS_TOKEN === 'function'
      ? await window.EDDU_NEON_GET_ACCESS_TOKEN()
      : (session && (session.session && session.session.token || session.token || session.access_token));
    if (!token) throw new Error('Entre no app para ver as aprovações.');
    return token;
  }
  async function api(method, body) {
    var token = await sessionToken();
    var res = await fetch('/api/agenda-approvals', {
      method: method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: body ? JSON.stringify(body) : undefined
    });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok || out.ok === false) throw new Error(out.message || out.error || ('Falha (' + res.status + ')'));
    return out;
  }

  function fmtDate(dateStr) {
    var p = String(dateStr || '').split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : dateStr;
  }
  function minutesLeft(iso) {
    var ms = Date.parse(iso || '') - Date.now();
    if (!Number.isFinite(ms)) return '';
    if (ms <= 0) return 'expirada';
    var min = Math.round(ms / 60000);
    return min >= 60 ? 'segura por mais ' + Math.floor(min / 60) + 'h' + String(min % 60).padStart(2, '0') : 'segura por mais ' + min + ' min';
  }

  function integrationLine(label, on, hint, onHint) {
    // Enquadramento no celular: rótulo e status dividem a largura do cartão,
    // quebrando linha dentro da área — nada estoura para a direita.
    var statusStyle = 'flex:1 1 55%;min-width:0;text-align:right;overflow-wrap:anywhere;word-break:break-word';
    return '<div class="row" style="align-items:flex-start;gap:10px;flex-wrap:wrap;box-sizing:border-box;max-width:100%">' +
      '<span style="flex:1 1 35%;min-width:0;overflow-wrap:anywhere">' + esc(label) + '</span>' +
      (on ? '<b style="color:#1c7c3c;' + statusStyle + '">pronto no painel' +
            (onHint ? '<br><small style="font-weight:400;color:inherit">' + esc(onHint) + '</small>' : '') + '</b>'
          : '<b style="color:#b42318;' + statusStyle + '">pendente<br><small style="font-weight:400;color:inherit">' + esc(hint) + '</small></b>') +
      '</div>';
  }

  function field(label, id, value, placeholder, type) {
    return '<label class="sub" style="display:block;margin:8px 0 2px">' + esc(label) + '</label>' +
      '<input id="' + esc(id) + '" type="' + (type || 'text') + '" value="' + esc(value || '') + '"' +
      ' placeholder="' + esc(placeholder || '') + '" autocomplete="off"' +
      ' style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #d4af37;border-radius:10px;font:inherit;background:#fff">';
  }
  function selectField(label, id, rows, placeholder) {
    return '<label class="sub" style="display:block;margin:8px 0 2px">' + esc(label) + '</label>' +
      '<select id="' + esc(id) + '" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #d4af37;border-radius:10px;font:inherit;background:#fff">' +
      '<option value="">' + esc(placeholder) + '</option>' +
      rows.map(function (r) { return '<option value="' + esc(r.id) + '">' + esc(r.name) + '</option>'; }).join('') +
      '</select>';
  }

  function card(item, expired) {
    var phone = String(item.client_phone || '').replace(/\D/g, '');
    var wa = phone ? '<a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + (phone.indexOf('55') === 0 ? phone : '55' + phone) + '">WhatsApp da cliente</a>' : '';
    var fromCalendar = item.origin === 'calendario';
    var cal = item.calendar || {};
    var missing = (cal.missing || []).filter(function (m) { return m === 'nome'; }).map(function (m) {
      return { nome: 'nome da cliente' }[m] || m;
    });
    var optionalMissing = (cal.missing || []).filter(function (m) { return m === 'cpf' || m === 'email'; });
    var calendarBlock = '';
    if (fromCalendar && !expired) {
      calendarBlock =
        '<p class="sub" style="margin:6px 0">📅 Veio do seu Google Agenda (a IA do WhatsApp agendou lá). ' +
        'Confira os dados lidos do evento. Pode aprovar só com o nome — aprovar cadastra/vincula a cliente, confirma no app e abre a comanda, sem duplicar o evento no Google.</p>' +
        (missing.length
          ? '<p role="alert" style="color:#b42318;font-weight:600;margin:6px 0">Falta ' + esc(missing.join(', ')) + ' para aprovar.</p>'
          : '') +
        (optionalMissing.length
          ? '<p role="status" style="color:#8a6d00;font-weight:600;margin:6px 0">CPF/e-mail são opcionais agora — só quando a cliente baixar o app e se cadastrar. Pode aprovar sem eles.</p>'
          : '') +
        field('Nome da cliente', 'eddu-cal-nome-' + item.id, cal.name || (item.client_name !== 'Cliente' ? item.client_name : ''), 'Nome completo') +
        field('CPF (opcional agora)', 'eddu-cal-cpf-' + item.id, cal.cpf || '', '000.000.000-00', 'tel') +
        field('E-mail (opcional agora)', 'eddu-cal-email-' + item.id, cal.email || '', 'cliente@email.com', 'email') +
        (item.has_professional ? '' : selectField('Profissional (não veio no evento)', 'eddu-cal-prof-' + item.id, state.professionals, 'Escolher depois')) +
        (item.has_service ? '' : selectField('Serviço (não veio no evento)', 'eddu-cal-serv-' + item.id, state.services, 'Escolher depois'));
    } else if (fromCalendar) {
      calendarBlock = '<p class="sub" style="margin:6px 0">📅 Veio do seu Google Agenda.</p>';
    }
    return '<div class="card" style="border:1px solid #d4af37;border-radius:14px;padding:14px;margin:10px 0;background:linear-gradient(180deg,#fffaf0,#fff)">' +
      '<div class="row"><b>' + esc(item.client_name) + '</b><b>' + esc(fmtDate(item.date)) + ' · ' + esc(item.time) + '</b></div>' +
      '<p class="sub" style="margin:6px 0">' + esc(item.service_names || 'Atendimento') +
        ' · ' + item.duration_minutes + ' min' + (item.duration_estimated ? ' (aproximado)' : '') +
        ' + ' + item.rest_minutes + ' min de descanso' +
        (item.professional_name ? ' · com ' + esc(item.professional_name) : '') + '</p>' +
      '<p class="sub" style="margin:6px 0">' + (expired
        ? 'Reserva expirada — o horário foi liberado.'
        : fromCalendar
          ? 'Aguardando sua aprovação. A cliente ainda não foi confirmada pelo salão.'
          : 'Aguardando sua aprovação · ' + esc(minutesLeft(item.expires_at)) + '. A cliente ainda não foi confirmada.') + '</p>' +
      calendarBlock +
      (expired ? '' :
        '<div class="grid2" style="margin-top:10px">' +
        '<button type="button" class="btn primary" data-eddu-aprovar="' + esc(item.id) + '">✓ Aprovar</button>' +
        '<button type="button" class="btn" data-eddu-recusar="' + esc(item.id) + '">Recusar</button>' +
        '</div>' + (wa ? '<div style="margin-top:8px">' + wa + '</div>' : '')) +
      '</div>';
  }

  function renderQueue() {
    // Respiro superior próprio: o título nunca fica cortado/sobreposto no topo
    // da folha, e tudo fica dentro da largura da tela (box-sizing + quebra).
    var h = '<div style="box-sizing:border-box;max-width:100%;padding-top:14px;overflow-wrap:anywhere">' +
      '<h2 style="margin:6px 0 10px;line-height:1.15">Aprovações da agenda</h2>' +
      '<p class="sub">Horários pedidos pela IA do WhatsApp (inclusive os que ela agendou no seu Google Agenda e o app importou), já com duração do procedimento e descanso entre clientes. Só vira agendamento confirmado depois da sua aprovação.</p>';
    if (state.error) h += '<div role="alert" style="color:#b42318;font-weight:600;margin:10px 0">' + esc(state.error) + '</div>';
    if (state.notice) h += '<div role="status" style="color:#1c7c3c;font-weight:600;margin:10px 0">' + esc(state.notice) + '</div>';
    // Sem duplicar: se o aviso já é a mensagem do calendário, mostra uma vez só.
    if (state.calendarImport && state.calendarImport.message && state.calendarImport.message !== state.notice) {
      h += '<p class="sub" style="' + (state.calendarImport.ok ? '' : 'color:#b42318;font-weight:600') + '">' +
        esc(state.calendarImport.message) + '</p>';
    }
    h += '<button type="button" class="btn full" data-eddu-importar-calendario="1"' +
      (state.importing ? ' disabled' : '') + '>' +
      (state.importing ? 'Importando do calendário…' : '📅 Importar do calendário agora') + '</button>';
    if (state.loading && !state.loaded) h += '<p class="sub">Carregando…</p>';
    if (state.loaded && !state.pending.length && !state.expired.length) {
      h += '<div class="card"><p class="sub">Nenhuma reserva aguardando aprovação agora.</p></div>';
    }
    h += state.pending.map(function (i) { return card(i, false); }).join('');
    if (state.expired.length) {
      h += '<h3 style="margin-top:18px">Expiradas recentes</h3>' + state.expired.map(function (i) { return card(i, true); }).join('');
    }
    if (state.integrations) {
      h += '<div class="card" style="margin-top:18px;box-sizing:border-box;max-width:100%;overflow:hidden"><h3 style="margin-top:0">Ligações da agenda inteligente</h3>' +
        integrationLine('IA do WhatsApp', state.integrations.whatsapp_ia, 'falta o token WHATSAPP_IA_TOKEN no painel', state.integrations.whatsapp_ia_detail) +
        integrationLine('Calendário do Google (importação)', state.integrations.calendar_import,
          'calendário não ligado: falta o segredo GOOGLE_CALENDAR_ICS_URL no painel da Cloudflare',
          state.integrations.calendar_import_detail) +
        integrationLine('Google Agenda (espelho)', state.integrations.google_calendar, 'falta o OAuth GOOGLE_CALENDAR_* no painel', state.integrations.google_calendar_detail) +
        integrationLine('Google Drive (fotos)', state.integrations.google_drive, 'falta o OAuth GOOGLE_DRIVE_* no painel') +
        '<p class="sub">A IA do WhatsApp agenda no seu Google Agenda; o app importa pelo endereço secreto iCal e lança aqui como pendente. A agenda oficial continua sendo a do app (Neon): só confirma depois da sua aprovação. Recusar aqui não apaga o evento do Google.</p>' +
        (state.instruction
          ? '<details style="margin-top:10px"><summary style="font-weight:700;cursor:pointer">Instrução pronta para a IA do WhatsApp (copiar e colar)</summary>' +
            '<p class="sub">Cole este texto nas Instruções da IA do WhatsApp Business. É ele que faz a IA pedir nome completo, CPF e e-mail e escrever os três na descrição do evento, para o app ler certinho.</p>' +
            '<textarea id="edduInstrucaoIa" readonly rows="12" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #d4af37;border-radius:10px;font:inherit;background:#fff">' +
            esc(state.instruction) + '</textarea>' +
            '<button type="button" class="btn full" data-eddu-copiar-instrucao="1">Copiar instrução</button></details>'
          : '') +
        '</div>';
    }
    h += '<button type="button" class="btn full" data-eddu-aprovacoes-atualizar="1">↻ Atualizar</button>' +
      '<button type="button" class="btn full" onclick="openSheet(\'agenda\')">← Voltar à agenda</button></div>';
    return h;
  }

  async function load() {
    state.loading = true;
    try {
      var out = await api('GET');
      state.pending = out.pending || [];
      state.expired = out.expired || [];
      state.integrations = out.integrations || null;
      state.professionals = out.professionals || [];
      state.services = out.services || [];
      state.calendarImport = out.calendar_import || null;
      state.instruction = out.whatsapp_ia_instruction || '';
      state.error = '';
      state.loaded = true;
    } catch (error) {
      state.error = error.message;
    } finally {
      state.loading = false;
      updateBadge();
      if (window.__EDDU_APROVACOES_OPEN) refreshSheet();
    }
  }

  function refreshSheet() {
    var view = document.getElementById('view');
    if (view && window.__EDDU_APROVACOES_OPEN) view.innerHTML = renderQueue();
  }

  window.edduOpenAgendaAprovacoes = function () {
    window.views = window.views || {};
    window.views.agendaAprovacoes = function () { return renderQueue(); };
    window.__EDDU_APROVACOES_OPEN = true;
    if (window.openSheet) window.openSheet('agendaAprovacoes');
    load();
  };

  function fieldValue(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  }

  async function decide(id, decision, button) {
    if (button) button.disabled = true;
    try {
      var body = { appointment_id: id, decision: decision };
      if (decision === 'approve') {
        // Campos do cartão do calendário: completar/corrigir nome, CPF,
        // e-mail, profissional e serviço antes de confirmar.
        body.client_name = fieldValue('eddu-cal-nome-' + id) || undefined;
        body.client_cpf = fieldValue('eddu-cal-cpf-' + id) || undefined;
        body.client_email = fieldValue('eddu-cal-email-' + id) || undefined;
        body.professional_id = fieldValue('eddu-cal-prof-' + id) || undefined;
        body.service_id = fieldValue('eddu-cal-serv-' + id) || undefined;
      }
      var out = await api('POST', body);
      toast(out.message || 'Pronto.');
      state.notice = out.message || '';
      state.error = '';
      await load();
      try { await window.EDDU_NEON_SYNC?.(); } catch (e) { console.error('[EDDU] sync pós-aprovação falhou', e); }
    } catch (error) {
      state.error = error.message;
      refreshSheet();
      toast(error.message);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function importCalendar(button) {
    if (state.importing) return;
    state.importing = true;
    state.error = '';
    refreshSheet();
    try {
      var out = await api('POST', { action: 'import_calendar' });
      state.notice = out.message || 'Calendário importado.';
      toast(state.notice);
      await load();
    } catch (error) {
      // Erro real na tela (ex.: calendário não ligado), nunca genérico.
      state.error = error.message;
      state.notice = '';
      toast(error.message);
    } finally {
      state.importing = false;
      refreshSheet();
    }
  }

  async function copyInstruction() {
    var area = document.getElementById('edduInstrucaoIa');
    var text = state.instruction || (area ? area.value : '');
    try {
      await navigator.clipboard.writeText(text);
      toast('Instrução copiada. Cole nas Instruções da IA do WhatsApp.');
      state.notice = 'Instrução copiada. Cole nas Instruções da IA do WhatsApp Business.';
    } catch (e) {
      if (area) { area.focus(); area.select(); }
      state.notice = 'Texto selecionado: toque e segure para copiar, ou use Copiar do teclado.';
    }
    refreshSheet();
  }

  document.addEventListener('click', function (event) {
    var approve = event.target.closest && event.target.closest('[data-eddu-aprovar]');
    var reject = event.target.closest && event.target.closest('[data-eddu-recusar]');
    var refresh = event.target.closest && event.target.closest('[data-eddu-aprovacoes-atualizar]');
    var open = event.target.closest && event.target.closest('[data-eddu-abrir-aprovacoes]');
    var importBtn = event.target.closest && event.target.closest('[data-eddu-importar-calendario]');
    var copyBtn = event.target.closest && event.target.closest('[data-eddu-copiar-instrucao]');
    if (approve) { event.preventDefault(); decide(approve.dataset.edduAprovar, 'approve', approve); }
    else if (reject) { event.preventDefault(); decide(reject.dataset.edduRecusar, 'reject', reject); }
    else if (importBtn) { event.preventDefault(); importCalendar(importBtn); }
    else if (copyBtn) { event.preventDefault(); copyInstruction(); }
    else if (refresh) { event.preventDefault(); load(); }
    else if (open) { event.preventDefault(); window.edduOpenAgendaAprovacoes(); }
  }, true);

  /* Botão dourado na tela da agenda, com selo de quantas aguardam. */
  function updateBadge() {
    var badge = document.getElementById('edduAprovacoesBadge');
    if (!badge) return;
    var n = state.pending.length;
    badge.textContent = n ? String(n) : '';
    badge.style.display = n ? 'inline-flex' : 'none';
  }
  function injectButton() {
    var view = document.getElementById('view');
    if (!view || document.getElementById('edduAprovacoesBtn')) return;
    if (!/agenda/i.test(view.innerText.slice(0, 300))) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'edduAprovacoesBtn';
    btn.setAttribute('data-eddu-abrir-aprovacoes', '1');
    btn.style.cssText = 'display:flex;align-items:center;gap:8px;width:100%;margin:10px 0;padding:13px 16px;border-radius:14px;border:1px solid #b8912f;background:linear-gradient(180deg,#f6d97b,#d4af37);color:#3a2a00;font-weight:700;font:inherit;box-shadow:0 3px 0 #9a7b24,0 8px 18px rgba(212,175,55,.35)';
    btn.innerHTML = '<span style="flex:1;text-align:left">⏳ Aprovações da IA do WhatsApp</span>' +
      '<span id="edduAprovacoesBadge" style="display:none;align-items:center;justify-content:center;min-width:24px;height:24px;padding:0 7px;border-radius:999px;background:#b42318;color:#fff;font-size:13px"></span>';
    view.insertBefore(btn, view.firstChild);
    updateBadge();
    if (!state.loaded && !state.loading) load();
  }
  var oldRender = window.render;
  if (typeof oldRender === 'function') {
    window.render = function (route) {
      var out = oldRender.apply(this, arguments);
      if (String(route || '').toLowerCase() !== 'agendaaprovacoes') window.__EDDU_APROVACOES_OPEN = false;
      if (String(route || '').toLowerCase() === 'agenda') setTimeout(injectButton, 80);
      return out;
    };
  }
  window.addEventListener('eddu-neon-sync-complete', function () { setTimeout(injectButton, 50); });
})();
