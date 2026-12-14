/* ED & DU — IA assistente (inteligência do negócio, v1, dez/2026).
   Definição do Carlos: a IA é o coração e o cérebro do app — por isso o
   botão do chat fica visível em TODAS as telas da equipe (hub, agenda,
   comandas, financeiro, clientes, fichas), não só no hub. v1 só responde
   e ajuda a pensar: nenhuma ação, nenhuma mudança de dados, nenhuma
   publicação. Na área do cliente o botão não aparece (v1 é só da equipe).
   O chat chama POST /api/assistant com o JWT da sessão do Neon. */
(function () {
  'use strict';
  var EDDU_ASSISTANT_RUNTIME_READY = true;
  var DEPARTMENTS = [
    { id: 'auto', label: 'Automático' },
    { id: 'financeiro', label: 'Financeiro' },
    { id: 'comercial', label: 'Comercial' },
    { id: 'marketing', label: 'Marketing' },
    { id: 'influencer', label: 'Influencer' },
    { id: 'juridico', label: 'Jurídico' }
  ];
  var STAFF_ROLES = ['admin','manager','receptionist','finance','professional','owner','super_admin','administrator'];
  var state = { department: 'auto', lastDepartment: '', messages: [], history: [], sending: false, draft: '', retryQuestion: '', retryDepartment: 'auto' };
  var jwtCache = { token: '', at: 0 };

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m) { try { if (typeof window.toast === 'function') window.toast(m); else alert(m); } catch (_) {} }
  function isClientRole() { return String(window.__EDDU_USER_ROLE || '').toLowerCase() === 'client'; }
  function isStaffSession() {
    return !!window.__EDDU_NEON_SESSION && STAFF_ROLES.includes(String(window.__EDDU_USER_ROLE || '').toLowerCase());
  }

  function injectStyle() {
    if (document.getElementById('eddu-assistant-css')) return;
    var s = document.createElement('style');
    s.id = 'eddu-assistant-css';
    s.textContent = [
      /* Correção 14/12/2026: a barra inferior do profissional tem 142px;
         o botão a 18px do fundo cobria Início/Agenda (print do Carlos).
         Agora flutua acima da barra, com safe-area, sem cobrir nenhum item. */
      '#eddu-assistant-fab{position:fixed;left:14px;bottom:calc(154px + env(safe-area-inset-bottom));z-index:1002;display:flex;align-items:center;gap:6px;padding:12px 16px;border:1px solid #f7e08a;border-radius:999px;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 35%,#d4af37 65%,#b8912a 100%);color:#2a1245;font:inherit;font-size:14px;font-weight:800;cursor:pointer;box-shadow:0 10px 22px rgba(0,0,0,.55),0 4px 0 #7a5f12}',
      '#eddu-assistant-fab:active{transform:translateY(2px);box-shadow:0 4px 10px rgba(0,0,0,.5),0 1px 0 #7a5f12}',
      '#eddu-assistant-fab[hidden]{display:none}',
      '#eddu-old-home .eddu-gold-scroll{padding-bottom:calc(72px + env(safe-area-inset-bottom)) !important;scroll-padding-bottom:72px}',
      '.eddu-assistant-chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}',
      /* Correção 14/12/2026: a folha do assistente é clara (marfim/branco).
         O CSS antigo punha a resposta em branco sobre fundo quase branco —
         a caixa aparecia vazia no teste real. Texto escuro sobre creme,
         na identidade dourada, para resposta, chips e notas. */
      '.eddu-assistant-chip{padding:7px 12px;border-radius:999px;border:1px solid #b8912a;background:#fff8e1;color:#5b21b6;font:inherit;font-size:13px;font-weight:700;cursor:pointer}',
      '.eddu-assistant-chip.on{background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 35%,#d4af37 65%,#b8912a 100%);color:#2a1245;border-color:#b8912a}',
      '.eddu-assistant-msgs{max-height:46vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin:6px 0 10px}',
      '.eddu-assistant-msg{padding:10px 12px;border-radius:14px;font-size:14px;line-height:1.5;white-space:pre-wrap;word-break:break-word}',
      '.eddu-assistant-msg.user{align-self:flex-end;max-width:88%;background:#f3d97a;color:#2a1245}',
      '.eddu-assistant-msg.ai{align-self:flex-start;max-width:94%;background:#fff8e1;color:#2a1245;border:1px solid #d4af37}',
      '.eddu-assistant-msg.err{align-self:flex-start;max-width:94%;background:#fff0ed;color:#8f1d1d;border:1px solid #e5b4ac}',
      '.eddu-assistant-msg.thinking{background:#fffdf5;color:#5b21b6;border-style:dashed}',
      '.eddu-assistant-retry{margin-top:8px;padding:7px 12px;border-radius:999px;border:1px solid #b8912a;background:linear-gradient(165deg,#fbeea9,#d4af37);color:#2a1245;font:inherit;font-size:13px;font-weight:800;cursor:pointer}',
      '.eddu-assistant-row{display:flex;gap:8px;align-items:flex-end}',
      '.eddu-assistant-row textarea{flex:1;min-height:42px;max-height:120px;resize:vertical;background:#fffdf5;color:#2a1245}',
      '.eddu-assistant-note{margin-top:10px;font-size:12px;color:#6d5a7a}'
    ].join('\n');
    document.head.appendChild(s);
  }

  function injectFab() {
    if (document.getElementById('eddu-assistant-fab')) return;
    var b = document.createElement('button');
    b.id = 'eddu-assistant-fab';
    b.type = 'button';
    b.setAttribute('aria-label', 'Abrir o assistente do salão');
    b.innerHTML = '✨ Assistente';
    b.addEventListener('click', function () {
      if (typeof window.openSheet === 'function') window.openSheet('assistant');
    });
    document.body.appendChild(b);
    refreshFab();
  }
  function refreshFab() {
    var b = document.getElementById('eddu-assistant-fab');
    if (!b) return;
    b.hidden = !isStaffSession() || isClientRole();
  }

  function assistantView() {
    if (isClientRole()) {
      return '<h2>Assistente ED &amp; DU</h2><p class="sub">O assistente é só para a equipe do salão.</p><button class="btn full" onclick="closeSheet()">Voltar</button>';
    }
    var chips = DEPARTMENTS.map(function (d) {
      return '<button type="button" class="eddu-assistant-chip' + (state.department === d.id ? ' on' : '') + '" onclick="window.edduAssistantDept(\'' + d.id + '\')">' + esc(d.label) + '</button>';
    }).join('');
    var msgs = state.messages.length ? state.messages.map(function (m, index) {
      var cls = m.kind === 'user' ? 'user' : (m.kind === 'err' ? 'err' : (m.kind === 'thinking' ? 'ai thinking' : 'ai'));
      var retry = m.retry && index === state.messages.length - 1 && !state.sending
        ? '<div><button type="button" class="eddu-assistant-retry" onclick="window.edduAssistantRetry()">Tentar de novo</button></div>'
        : '';
      var live = m.kind === 'thinking' ? ' role="status" aria-live="polite"' : '';
      return '<div class="eddu-assistant-msg ' + cls + '"' + live + '>' + esc(m.text) + retry + '</div>';
    }).join('') : '<p class="sub">Pergunte sobre agenda, clientes, dinheiro, marketing, conteúdo ou jurídico — com os dados reais do salão.</p>';
    var routed = state.lastDepartment ? '<p class="eddu-assistant-note">Departamento da última resposta: ' + esc((DEPARTMENTS.filter(function(d){return d.id===state.lastDepartment;})[0]||{}).label || state.lastDepartment) + (state.department === 'auto' ? ' (escolhido automaticamente pela pergunta)' : '') + '.</p>' : '';
    var legal = (state.department === 'juridico' || state.lastDepartment === 'juridico')
      ? '<p class="eddu-assistant-note">⚖️ Jurídico: o assistente rascunha e explica, mas não é advogado. Decisão importante e documento que vale dinheiro sempre passam por um advogado de verdade.</p>' : '';
    return '<h2>✨ Assistente ED &amp; DU</h2>'
      + '<p class="sub">A inteligência do salão — pergunte e ele responde com os dados de verdade.</p>'
      + '<div class="eddu-assistant-chips">' + chips + '</div>'
      + '<div class="eddu-assistant-msgs" id="eddu-assistant-msgs">' + msgs + '</div>'
      + '<div class="eddu-assistant-row"><textarea id="eddu-assistant-input" placeholder="Ex.: quem vem hoje? o que está atrasado para pagar?" oninput="window.edduAssistantDraft(this.value)" onkeydown="window.edduAssistantKey(event)">' + esc(state.draft) + '</textarea>'
      + '<button class="btn primary" type="button" onclick="window.edduAssistantSend()"' + (state.sending ? ' disabled' : '') + '>Enviar</button></div>'
      + '<p class="eddu-assistant-note">O assistente pode errar — confira antes de agir. Ele só responde: não muda dados nem publica nada.</p>'
      + routed + legal;
  }

  function rerender() {
    var view = document.getElementById('view');
    if (!view) return;
    view.innerHTML = assistantView();
    var box = document.getElementById('eddu-assistant-msgs');
    if (box) box.scrollTop = box.scrollHeight;
    var input = document.getElementById('eddu-assistant-input');
    if (input && document.activeElement !== input) { /* mantém o foco onde estava */ }
  }

  function push(kind, text, retry) {
    state.messages.push({ kind: kind, text: text, retry: !!retry });
    if (state.messages.length > 40) state.messages = state.messages.slice(-40);
  }
  function safeDetail(detail) {
    return String(detail || '').replace(/https?:\/\/\S+/g, '[endereço removido]').slice(0, 240);
  }

  async function sessionHeaders() {
    if (window.__EDDU_NEON_SESSION === false) jwtCache = { token: '', at: 0 };
    if (!window.__EDDU_NEON_SESSION_DATA || !window.__EDDU_USER_ROLE) { try { await window.EDDU_NEON_REFRESH_SESSION?.(); } catch (_) {} }
    var result = window.__EDDU_NEON_SESSION_DATA || await window.EDDU_NEON_GET_SESSION?.();
    var session = (result && result.data && result.data.session) || (result && result.session) || result;
    var token = jwtCache.token;
    if (!token || Date.now() - jwtCache.at > 10 * 60 * 1000) {
      token = await window.EDDU_NEON_GET_ACCESS_TOKEN?.() || (session && (session.token || session.accessToken || session.access_token || (session.session && session.session.access_token) || (session.data && session.data.session && session.data.session.access_token)));
      if (token) jwtCache = { token: token, at: Date.now() };
    }
    if (!token) throw new Error('Sessão autenticada do Neon indisponível. Entre novamente.');
    return { 'Authorization': 'Bearer ' + token };
  }

  async function send(retryQuestion, retryDepartment) {
    if (state.sending) return;
    var isRetry = typeof retryQuestion === 'string' && retryQuestion.length > 0;
    var input = document.getElementById('eddu-assistant-input');
    var question = (isRetry ? retryQuestion : (input ? input.value : state.draft)).trim();
    var department = isRetry && retryDepartment ? retryDepartment : state.department;
    if (!question) { toast('Escreva sua pergunta primeiro.'); return; }
    if (question.length > 1000) { toast('Pergunta muito longa (máximo 1000 caracteres).'); return; }
    state.draft = '';
    state.sending = true;
    state.retryQuestion = question;
    state.retryDepartment = department;
    if (!isRetry) push('user', question);
    push('thinking', 'Pensando… consultando os dados do salão.');
    rerender();
    var headers;
    try {
      headers = await sessionHeaders();
    } catch (e) {
      state.messages = state.messages.filter(function (m) { return m.kind !== 'thinking'; });
      push('err', 'Não consegui entrar com sua sessão. ' + safeDetail(e && e.message ? e.message : 'Entre novamente.'), true);
      state.sending = false;
      rerender();
      return;
    }
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 150000);
    var data = null, status = 0, failed = null, r = null;
    try {
      r = await fetch('/api/assistant', {
        method: 'POST',
        credentials: 'include',
        signal: ctl.signal,
        headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
        body: JSON.stringify({ department: department, question: question, history: state.history })
      });
      status = r.status;
      data = await r.json().catch(function () { return null; });
    } catch (e) {
      failed = e;
    } finally {
      clearTimeout(timer);
    }
    state.messages = state.messages.filter(function (m) { return m.kind !== 'thinking'; });
    if (failed) {
      push('err', failed.name === 'AbortError'
        ? 'A IA demorou mais de 150 segundos e a espera foi cancelada. A primeira pergunta do dia costuma demorar mais.'
        : 'Não consegui falar com o assistente agora (' + safeDetail(failed.message || failed) + '). Verifique a internet.', true);
    } else if (!r || !r.ok || !data || !data.ok) {
      var code = (data && data.error) || ('HTTP_' + status);
      var detail = data && data.detail ? ' ' + safeDetail(data.detail) : '';
      if (code === 'LIMIT_DAILY' || status === 429) {
        push('err', 'O limite diário de uso da IA foi atingido.' + detail, true);
      } else if (code === 'AI_NOT_CONFIGURED' || status === 503) {
        push('err', 'A IA ainda não foi ligada neste ambiente.' + detail, true);
      } else if (code === 'UNAUTHORIZED' || status === 401) {
        push('err', 'Sua sessão expirou. Entre novamente para usar o assistente.', true);
      } else if (code === 'FORBIDDEN' || status === 403) {
        push('err', 'O assistente é só para a equipe do salão.');
      } else {
        push('err', 'O assistente não respondeu agora (' + code + ').' + detail, true);
      }
    } else {
      state.lastDepartment = data.department || '';
      var answer = String(data.answer || '').trim();
      if (!answer) {
        /* Nunca caixa vazia silenciosa e nunca resposta inventada: avisa
           que veio vazia, oferece tentar de novo e não grava no histórico. */
        push('err', 'O assistente respondeu vazio desta vez. Não vou inventar uma resposta — toque em “Tentar de novo” ou reformule a pergunta.', true);
      } else {
        push('ai', answer);
        state.history.push({ role: 'user', content: question });
        state.history.push({ role: 'assistant', content: answer });
        if (state.history.length > 6) state.history = state.history.slice(-6);
        state.retryQuestion = '';
        state.retryDepartment = 'auto';
      }
    }
    state.sending = false;
    rerender();
    var box = document.getElementById('eddu-assistant-msgs');
    if (box) box.scrollTop = box.scrollHeight;
  }

  window.edduAssistantDept = function (id) {
    if (DEPARTMENTS.some(function (d) { return d.id === id; })) { state.department = id; rerender(); }
  };
  window.edduAssistantDraft = function (v) { state.draft = v; };
  window.edduAssistantKey = function (e) {
    if (e && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };
  window.edduAssistantSend = function () { send(); };
  window.edduAssistantRetry = function () { if (!state.sending && state.retryQuestion) send(state.retryQuestion, state.retryDepartment); };
  window.edduAssistantRefreshFab = refreshFab;

  window.views = window.views || {};
  window.views.assistant = assistantView;

  function boot() {
    injectStyle();
    injectFab();
    window.addEventListener('eddu-neon-client-authenticated', refreshFab);
    window.addEventListener('eddu-neon-authenticated', refreshFab);
    window.addEventListener('eddu-neon-session-changed', refreshFab);
    window.addEventListener('eddu-neon-ready', refreshFab);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.__EDDU_ASSISTANT_RUNTIME_READY = EDDU_ASSISTANT_RUNTIME_READY;
})();
