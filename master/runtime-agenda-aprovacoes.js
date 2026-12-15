/* ED & DU — Agenda inteligente: fila de aprovações (dez/2026).
   A IA do WhatsApp reserva horários respeitando duração do procedimento e
   descanso entre clientes; nada vira agendamento confirmado sem o Carlos
   aprovar aqui. Erro real sempre na tela; integração não configurada
   aparece como pendente, nunca como ligada. */
(function () {
  'use strict';
  window.EDDU_AGENDA_APROVACOES_READY = true;
  var state = { pending: [], expired: [], integrations: null, error: '', loading: false, loaded: false };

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
    return '<div class="row" style="align-items:flex-start;gap:8px"><span>' + esc(label) + '</span>' +
      (on ? '<b style="color:#1c7c3c;text-align:right">pronto no painel' +
            (onHint ? '<br><small style="font-weight:400;color:inherit">' + esc(onHint) + '</small>' : '') + '</b>'
          : '<b style="color:#b42318;text-align:right">pendente<br><small style="font-weight:400;color:inherit">' + esc(hint) + '</small></b>') +
      '</div>';
  }

  function card(item, expired) {
    var phone = String(item.client_phone || '').replace(/\D/g, '');
    var wa = phone ? '<a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + (phone.indexOf('55') === 0 ? phone : '55' + phone) + '">WhatsApp da cliente</a>' : '';
    return '<div class="card" style="border:1px solid #d4af37;border-radius:14px;padding:14px;margin:10px 0;background:linear-gradient(180deg,#fffaf0,#fff)">' +
      '<div class="row"><b>' + esc(item.client_name) + '</b><b>' + esc(fmtDate(item.date)) + ' · ' + esc(item.time) + '</b></div>' +
      '<p class="sub" style="margin:6px 0">' + esc(item.service_names || 'Atendimento') +
        ' · ' + item.duration_minutes + ' min' + (item.duration_estimated ? ' (aproximado)' : '') +
        ' + ' + item.rest_minutes + ' min de descanso' +
        (item.professional_name ? ' · com ' + esc(item.professional_name) : '') + '</p>' +
      '<p class="sub" style="margin:6px 0">' + (expired
        ? 'Reserva expirada — o horário foi liberado.'
        : 'Aguardando sua aprovação · ' + esc(minutesLeft(item.expires_at)) + '. A cliente ainda não foi confirmada.') + '</p>' +
      (expired ? '' :
        '<div class="grid2" style="margin-top:10px">' +
        '<button type="button" class="btn primary" data-eddu-aprovar="' + esc(item.id) + '">✓ Aprovar</button>' +
        '<button type="button" class="btn" data-eddu-recusar="' + esc(item.id) + '">Recusar</button>' +
        '</div>' + (wa ? '<div style="margin-top:8px">' + wa + '</div>' : '')) +
      '</div>';
  }

  function renderQueue() {
    var h = '<h2>Aprovações da agenda</h2>' +
      '<p class="sub">Horários pedidos pela IA do WhatsApp, já com duração do procedimento e descanso entre clientes. Só vira agendamento confirmado depois da sua aprovação.</p>';
    if (state.error) h += '<div role="alert" style="color:#b42318;font-weight:600;margin:10px 0">' + esc(state.error) + '</div>';
    if (state.loading && !state.loaded) h += '<p class="sub">Carregando…</p>';
    if (state.loaded && !state.pending.length && !state.expired.length) {
      h += '<div class="card"><p class="sub">Nenhuma reserva aguardando aprovação agora.</p></div>';
    }
    h += state.pending.map(function (i) { return card(i, false); }).join('');
    if (state.expired.length) {
      h += '<h3 style="margin-top:18px">Expiradas recentes</h3>' + state.expired.map(function (i) { return card(i, true); }).join('');
    }
    if (state.integrations) {
      h += '<div class="card" style="margin-top:18px"><h3 style="margin-top:0">Ligações da agenda inteligente</h3>' +
        integrationLine('IA do WhatsApp', state.integrations.whatsapp_ia, 'falta o token WHATSAPP_IA_TOKEN no painel', state.integrations.whatsapp_ia_detail) +
        integrationLine('Google Agenda (espelho)', state.integrations.google_calendar, 'falta o OAuth GOOGLE_CALENDAR_* no painel', state.integrations.google_calendar_detail) +
        integrationLine('Google Drive (fotos)', state.integrations.google_drive, 'falta o OAuth GOOGLE_DRIVE_* no painel') +
        '<p class="sub">A agenda oficial é a do app (Neon). O Google Agenda é espelho; as fotos ficam no Drive da conta do salão.</p></div>';
    }
    h += '<button type="button" class="btn full" data-eddu-aprovacoes-atualizar="1">↻ Atualizar</button>' +
      '<button type="button" class="btn full" onclick="openSheet(\'agenda\')">← Voltar à agenda</button>';
    return h;
  }

  async function load() {
    state.loading = true;
    try {
      var out = await api('GET');
      state.pending = out.pending || [];
      state.expired = out.expired || [];
      state.integrations = out.integrations || null;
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

  async function decide(id, decision, button) {
    if (button) button.disabled = true;
    try {
      var out = await api('POST', { appointment_id: id, decision: decision });
      toast(out.message || 'Pronto.');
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

  document.addEventListener('click', function (event) {
    var approve = event.target.closest && event.target.closest('[data-eddu-aprovar]');
    var reject = event.target.closest && event.target.closest('[data-eddu-recusar]');
    var refresh = event.target.closest && event.target.closest('[data-eddu-aprovacoes-atualizar]');
    var open = event.target.closest && event.target.closest('[data-eddu-abrir-aprovacoes]');
    if (approve) { event.preventDefault(); decide(approve.dataset.edduAprovar, 'approve', approve); }
    else if (reject) { event.preventDefault(); decide(reject.dataset.edduRecusar, 'reject', reject); }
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
