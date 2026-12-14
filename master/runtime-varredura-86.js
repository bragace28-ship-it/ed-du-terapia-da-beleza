/* ED & DU — Varredura restante (dez/2026): botões 3D dourados + limpeza de
   dados fictícios. Camada aditiva sobre a main atual, sem tocar em
   master/index.html (travado pelo MASTER_APPROVED_LOCK):
   - Botões (ex-PR #45): .btn/.primary dourado 3D, "Tela inicial" sem cobrir
     a barra inferior, × da folha, setas do calendário, Contas a Pagar e
     relevo 3D nos CTAs/atalhos/aba ativa da home do cliente (cores da
     rodada 3 preservadas). .btn.green SEGUE VERDE (WhatsApp) e "Cancelar"
     segue vermelho — decisão do Carlos pendente, registrada.
   - Dados reais (ex-PR #49): Pagamentos com histórico de comandas do Neon,
     comprovante real, termo com estado real/vazio honesto, fidelidade com
     pontos reais sem botão de teste, Notificações do profissional,
     Desempenho com faturamento do Neon e nova cobrança com clientes reais.
   Carregado após runtime-neon-persistence.js e antes de
   runtime-real-checkout.js, para o wrapper de checkout capturar esta base
   real de Pagamentos. Tudo lê do Neon (window.data / __EDDU_CLIENT_DATA)
   ou mostra estado vazio honesto. Nenhum dado é inventado. */
(function () {
  'use strict';
  var views = window.views || (window.views = {});
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0); };
  var dateTime = function (iso) { var d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleString('pt-BR') : '—'; };
  var dateOnly = function (iso) { var d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('pt-BR') : '—'; };
  var clientData = function () { return window.__EDDU_CLIENT_DATA || null; };
  var clientCommands = function () { var d = clientData(); return d && Array.isArray(d.commands) ? d.commands : []; };
  var clientName = function () { var d = clientData(); return (d && d.client && d.client.name) || window.__EDDU_CLIENT_PREVIEW_NAME || ''; };
  var statusLabel = { open: 'Aberta', awaiting_payment: 'Aguardando pagamento', payment_pending: 'Aguardando pagamento', paid: 'Paga', closed: 'Finalizada', cancelled: 'Cancelada', refunded: 'Estornada' };
  var statusOf = function (c) { return statusLabel[String(c.status || 'open').toLowerCase()] || c.status || 'Aberta'; };

  /* ---------- Botões 3D dourados (ex-PR #45, adaptado à main atual) ----------
     A home do cliente já é dourada (rodada 3): aqui entra só o relevo 3D
     (sombra com base + brilho + afundar ao toque), sem trocar as cores nem
     as alturas aprovadas. O que ainda era branco/roxo (.btn, .primary, ×,
     calendário, Contas a Pagar) vira dourado 3D de verdade. */
  function ensureButtonStyles() {
    if (document.getElementById('eddu-varredura-botoes-css')) return;
    var style = document.createElement('style');
    style.id = 'eddu-varredura-botoes-css';
    style.textContent =
      /* "Tela inicial": com folha aberta vai para o topo, acima da folha;
         sem folha flutua acima da barra inferior — nunca cobre a barra. */
      '#eddu-home-fab{bottom:max(18px,calc(100dvh - min(100vw,681px)*1.7763 + 12px))}' +
      'body.sheet-open #eddu-home-fab{top:14px;bottom:auto}' +
      /* Botões de ação das folhas e telas: dourado 3D no lugar do branco/roxo. */
      '.btn{border:1px solid #f7e08a;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 30%,#d4af37 58%,#b8912a 82%,#8f6f16 100%);color:#2a1245;box-shadow:0 8px 18px rgba(0,0,0,.28),0 4px 0 #7a5f12,inset 0 2px 0 rgba(255,255,255,.8),inset 0 -3px 6px rgba(120,85,0,.45);transition:transform .08s ease,box-shadow .08s ease}' +
      '.btn:active{transform:translateY(2px);box-shadow:0 3px 8px rgba(0,0,0,.3),0 1px 0 #7a5f12,inset 0 2px 0 rgba(255,255,255,.6)}' +
      '.btn.primary{border:1px solid #f7e08a;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 30%,#d4af37 58%,#b8912a 82%,#8f6f16 100%);color:#2a1245}' +
      /* WhatsApp/compartilhar segue VERDE (decisão do Carlos pendente), só
         ganha o mesmo relevo 3D. */
      '.btn.green{border:1px solid #1da851;background:linear-gradient(165deg,#4be07f 0%,#25d366 45%,#1da851 100%);color:#fff;box-shadow:0 8px 18px rgba(0,0,0,.28),0 4px 0 #128c4a,inset 0 2px 0 rgba(255,255,255,.55),inset 0 -3px 6px rgba(0,90,40,.4)}' +
      '.btn.green:active{transform:translateY(2px);box-shadow:0 3px 8px rgba(0,0,0,.3),0 1px 0 #128c4a,inset 0 2px 0 rgba(255,255,255,.4)}' +
      /* Fechar (×) da folha e setas do calendário: dourado 3D. */
      '.close{border:1px solid #f7e08a;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 35%,#d4af37 65%,#b8912a 100%);color:#2a1245;box-shadow:0 6px 14px rgba(0,0,0,.3),0 3px 0 #7a5f12,inset 0 2px 0 rgba(255,255,255,.8)}' +
      '.close:active{transform:translateY(2px);box-shadow:0 2px 6px rgba(0,0,0,.3),0 1px 0 #7a5f12}' +
      '.cal-head button{border:1px solid #f7e08a;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 35%,#d4af37 65%,#b8912a 100%);color:#2a1245;box-shadow:0 5px 12px rgba(0,0,0,.28),0 3px 0 #7a5f12,inset 0 2px 0 rgba(255,255,255,.8)}' +
      '.cal-head button:active{transform:translateY(2px);box-shadow:0 2px 6px rgba(0,0,0,.3),0 1px 0 #7a5f12}' +
      /* Home do cliente (rodada 3 já dourada): só relevo 3D e toque. */
      '#client.eddu-gold-home .book-v11{box-shadow:0 10px 20px rgba(120,90,20,.4),0 4px 0 #7a5f12,inset 0 2px 0 rgba(255,255,255,.8),inset 0 -3px 6px rgba(120,85,0,.45) !important;transition:transform .08s ease,box-shadow .08s ease}' +
      '#client.eddu-gold-home .book-v11:active{transform:translateY(2px);box-shadow:0 4px 10px rgba(120,90,20,.4),0 1px 0 #7a5f12,inset 0 2px 0 rgba(255,255,255,.6) !important}' +
      '#client.eddu-gold-home .referral-v11{box-shadow:0 8px 18px rgba(90,40,120,.22),0 4px 0 #b8912a,inset 0 2px 0 rgba(255,255,255,.9) !important;transition:transform .08s ease,box-shadow .08s ease}' +
      '#client.eddu-gold-home .referral-v11:active{transform:translateY(2px);box-shadow:0 3px 8px rgba(90,40,120,.22),0 1px 0 #b8912a !important}' +
      '@keyframes edduVarreduraFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}' +
      '#client.eddu-gold-home .shortcut-v11{box-shadow:0 10px 20px rgba(120,90,20,.3),0 4px 0 #b8912a,inset 0 2px 0 rgba(255,255,255,.85) !important;animation:edduVarreduraFloat 5.5s ease-in-out infinite}' +
      '#client.eddu-gold-home .shortcut-v11:nth-child(2){animation-delay:.5s}' +
      '#client.eddu-gold-home .shortcut-v11:nth-child(3){animation-delay:1s}' +
      '#client.eddu-gold-home .shortcut-v11:nth-child(4){animation-delay:1.5s}' +
      '#client.eddu-gold-home .shortcut-v11:active{transform:translateY(2px);box-shadow:0 4px 10px rgba(120,90,20,.3),0 1px 0 #b8912a !important;animation:none}' +
      '@media (prefers-reduced-motion:reduce){#client.eddu-gold-home .shortcut-v11{animation:none !important;transform:none}}' +
      /* Aba ativa da barra inferior: aro e relevo dourados. */
      '#client.eddu-gold-home .client-bottom-nav-v20 button.active{border:1px solid #d4af37 !important;box-shadow:0 4px 10px rgba(120,90,20,.28),inset 0 2px 0 rgba(255,255,255,.8) !important}' +
      /* Contas a Pagar: Adicionar, segmentos, ações e hotspot dourados;
         "Cancelar"/perigo segue vermelho. Especificidade maior que a do
         runtime do dashboard, que injeta o estilo depois deste. */
      '.eddu-pay-dashboard .eddu-pay-add{border:1px solid #f7e08a;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 30%,#d4af37 58%,#b8912a 82%,#8f6f16 100%);color:#2a1245;box-shadow:0 8px 18px rgba(0,0,0,.28),0 4px 0 #7a5f12,inset 0 2px 0 rgba(255,255,255,.8),inset 0 -3px 6px rgba(120,85,0,.45)}' +
      '.eddu-pay-dashboard .eddu-pay-add:active{transform:translateY(2px);box-shadow:0 3px 8px rgba(0,0,0,.3),0 1px 0 #7a5f12}' +
      '.eddu-pay-dashboard .eddu-pay-segments button.active,.eddu-finance-period .eddu-finance-segments button.active{background:linear-gradient(165deg,#fbeea9,#f3d97a 40%,#d4af37);color:#2a1245;border-color:#d4af37;box-shadow:0 3px 8px rgba(120,90,20,.3),0 2px 0 #7a5f12}' +
      '.eddu-pay-dashboard .eddu-pay-actions button,.eddu-pay-dashboard .eddu-pay-compact .eddu-pay-actions button{border:1px solid #e8d27a;background:linear-gradient(180deg,#fffdf4,#fbf0c0)}' +
      '.eddu-pay-dashboard .eddu-pay-actions button.cancel{color:#a32f2f}' +
      '.eddu-pay-dashboard .eddu-pay-card-actions button{border:1px solid #f7e08a;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 35%,#d4af37 65%,#b8912a 100%);color:#2a1245;font-weight:800;box-shadow:0 4px 10px rgba(0,0,0,.22),0 2px 0 #7a5f12,inset 0 2px 0 rgba(255,255,255,.8)}' +
      '.eddu-pay-dashboard .eddu-pay-card-actions button.danger{background:#fff0ed;color:#a32f2f;border-color:#f2b9b9;box-shadow:0 3px 8px rgba(163,47,47,.18),0 2px 0 #d98a80}' +
      'button.eddu-pay-hotspot{color:#2a1245 !important;background:linear-gradient(165deg,#fbeea9,#f3d97a 40%,#d4af37) !important;border:1px solid #f7e08a !important;box-shadow:0 6px 14px rgba(0,0,0,.3),0 3px 0 #7a5f12 !important}';
    document.head.appendChild(style);
  }
  if (document.head) ensureButtonStyles();
  else document.addEventListener('DOMContentLoaded', ensureButtonStyles);

  /* 016 — Pagamentos do cliente: histórico real de comandas do Neon
     (dashboard do cliente), incluindo as pagas. As seções de cobranças
     pendentes ("Pagar agora") e de avisos são anexadas por cima pelos
     runtimes de checkout e de portal. */
  views.payments = function () {
    var head = '<h2>Pagamentos</h2><p class="sub">Suas cobranças e o histórico das suas comandas, direto do sistema do salão.</p>';
    if (!clientData()) {
      if (window.__EDDU_CLIENT_PREVIEW_ID) return head + '<div class="card"><b>Histórico de comandas</b><p class="sub">Na pré-visualização do salão aparecem as cobranças pendentes abaixo. O histórico completo aparece na conta vinculada da cliente.</p></div>';
      if (typeof window.EDDU_CLIENT_REFRESH === 'function') setTimeout(function () { window.EDDU_CLIENT_REFRESH(); }, 0);
      return head + '<p class="sub">Carregando suas comandas…</p>';
    }
    var cmds = clientCommands().slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
    if (!cmds.length) return head + '<div class="card"><b>Nenhuma comanda registrada.</b><p class="sub">Quando o salão fechar uma comanda para você, ela aparece aqui com o valor e o status.</p></div>';
    return head + '<h3>Histórico de comandas</h3>' + cmds.map(function (c) {
      var items = Array.isArray(c.items) ? c.items : [];
      var label = items.map(function (i) { return esc(i.description) + ' × ' + esc(i.quantity || 1); }).join(' · ') || 'Comanda';
      return '<div class="card"><div class="row"><span>' + label + '</span><b>' + money(c.total) + '</b></div>' +
        (Number(c.discount || 0) > 0 ? '<div class="row"><span>Desconto</span><b>− ' + money(c.discount) + '</b></div>' : '') +
        '<div class="row"><span>Status</span><b>' + esc(statusOf(c)) + '</b></div>' +
        '<div class="row"><span>Registrada em</span><b>' + dateOnly(c.created_at) + '</b></div>' +
        '<button class="btn full" type="button" onclick="window.__EDDU_CLIENT_RECEIPT_ID=\'' + esc(c.id) + '\';openSheet(\'receipt\')">Ver comprovante</button></div>';
    }).join('');
  };

  /* 017 — Comprovante: comanda real selecionada (ou a mais recente), sem identificador fictício. */
  views.receipt = function () {
    if (!clientData()) return '<h2>Comprovante de pagamento</h2><p class="sub">Carregando seus dados…</p>';
    var cmds = clientCommands().slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
    var c = null;
    if (window.__EDDU_CLIENT_RECEIPT_ID) c = cmds.filter(function (x) { return String(x.id) === String(window.__EDDU_CLIENT_RECEIPT_ID); })[0] || null;
    if (!c) c = cmds[0] || null;
    if (!c) return '<h2>Comprovante de pagamento</h2><div class="card"><b>Nenhuma comanda para exibir comprovante.</b><p class="sub">Assim que houver uma comanda registrada no seu nome, o comprovante aparece aqui.</p></div><button class="btn full" onclick="openSheet(\'payments\')">← Voltar aos pagamentos</button>';
    var items = Array.isArray(c.items) ? c.items : [];
    return '<h2>Comprovante de pagamento</h2><div class="card">' +
      '<div class="row"><span>ED &amp; DU | Terapia da Beleza</span><b>Comprovante</b></div>' +
      (clientName() ? '<div class="row"><span>Cliente</span><b>' + esc(clientName()) + '</b></div>' : '') +
      '<div class="row"><span>Comanda</span><b>' + esc(String(c.id).slice(0, 8)) + '</b></div>' +
      items.map(function (i) { return '<div class="row"><span>' + esc(i.description) + ' × ' + esc(i.quantity || 1) + '</span><b>' + money(i.total) + '</b></div>'; }).join('') +
      (Number(c.discount || 0) > 0 ? '<div class="row"><span>Desconto</span><b>− ' + money(c.discount) + '</b></div>' : '') +
      '<div class="row"><span>Valor</span><b>' + money(c.total) + '</b></div>' +
      '<div class="row"><span>Status</span><b>' + esc(statusOf(c)) + '</b></div>' +
      '<div class="row"><span>Registrada em</span><b>' + dateTime(c.created_at) + '</b></div></div>' +
      '<button class="btn full" onclick="openSheet(\'payments\')">← Voltar aos pagamentos</button>';
  };

  /* 023 — Termo de consentimento do cliente: estado real quando o sync da
     equipe traz o termo da cliente (pré-visualização); na conta vinculada,
     sem endpoint de termos do cliente, estado vazio honesto — nunca um termo fictício. */
  views.termClient = function () {
    var name = clientName();
    var data = window.data || {};
    var terms = Array.isArray(data.terms) ? data.terms : [];
    var cid = window.__EDDU_CLIENT_PREVIEW_ID || (clientData() && clientData().client && clientData().client.id) || null;
    var mine = terms.filter(function (t) {
      if (cid && t.client_id) return String(t.client_id) === String(cid);
      return !!name && String(t.client || t.client_name || '') === name;
    }).sort(function (a, b) { return String(b.created_at || b.sent_at || '').localeCompare(String(a.created_at || a.sent_at || '')); });
    if (!mine.length) {
      return '<h2>Termo de consentimento</h2><div class="card"><b>Nenhum termo registrado' + (name ? ' para ' + esc(name) : '') + '.</b>' +
        '<p class="sub">Quando o salão enviar um termo de responsabilidade, ele aparece aqui com o status e a data de assinatura.</p></div>' +
        '<button class="btn full" onclick="openSheet(\'documents\')">← Documentos</button>';
    }
    return '<h2>Termo de consentimento</h2>' + mine.map(function (t) {
      var signed = /assinado|signed/i.test(String(t.status || '')) || !!t.signed_at;
      return '<div class="card">' +
        (signed ? '<span class="badge-ok">✓ ASSINADO</span>' : '<span class="badge-ok">Pendente de assinatura</span>') +
        '<h3>Termo de consentimento para atendimento</h3>' +
        (name ? '<div class="row"><span>Cliente</span><b>' + esc(name) + '</b></div>' : '') +
        '<div class="row"><span>Status</span><b>' + esc(t.status || (signed ? 'Assinado' : 'Pendente')) + '</b></div>' +
        (t.signed_at ? '<div class="row"><span>Assinado em</span><b>' + dateTime(t.signed_at) + '</b></div>' : '') +
        ((t.sent_at || t.created_at) ? '<div class="row"><span>Enviado em</span><b>' + dateTime(t.sent_at || t.created_at) + '</b></div>' : '') +
        '</div>';
    }).join('') + '<button class="btn full" onclick="openSheet(\'documents\')">← Documentos</button>';
  };

  /* 071 — Fidelidade: pontos reais do Neon (loyaltyPoints da conta
     vinculada ou loyalty_accounts na pré-visualização), sem o botão de
     teste que simulava 1.850 pontos. Sem dado carregado, mostra "—",
     nunca um saldo inventado. Resgate acima de 1.000 pontos é solicitado
     no salão (WhatsApp real), sem gerar cupom fictício. */
  views.loyalty = function () {
    var pts = null;
    var cd = clientData();
    if (cd && typeof cd.loyaltyPoints === 'number') pts = cd.loyaltyPoints;
    else if (window.__EDDU_CLIENT_PREVIEW_ID && window.__EDDU_NEON_CONNECTED === true) {
      var accounts = Array.isArray((window.data || {}).loyaltyAccounts) ? window.data.loyaltyAccounts : [];
      var acc = accounts.filter(function (a) { return String(a.client_id) === String(window.__EDDU_CLIENT_PREVIEW_ID); })[0];
      pts = acc ? Number(acc.points_balance || 0) : 0;
    }
    if (pts === null) {
      if (typeof window.EDDU_CLIENT_REFRESH === 'function' && window.__EDDU_USER_ROLE === 'client') setTimeout(function () { window.EDDU_CLIENT_REFRESH(); }, 0);
      return '<h2>Fidelidade</h2><p class="sub">Carregando seus pontos…</p><div class="card"><div class="row"><span>Seus pontos</span><b>—</b></div>' +
        '<div class="row"><span>Meta de resgate</span><b>1.000 pontos = R$ 100,00 de desconto</b></div></div>' +
        '<button class="btn full" onclick="closeSheet()">Voltar</button>';
    }
    var falta = Math.max(0, 1000 - pts);
    var h = '<h2>Fidelidade</h2><p class="sub">Você tem <b>' + pts.toLocaleString('pt-BR') + ' pontos</b>.' +
      (falta > 0 ? ' Ainda faltam <b>' + falta.toLocaleString('pt-BR') + ' pontos</b> para liberar a troca.' : ' Você já pode solicitar a troca dos seus pontos.') + '</p>' +
      '<div class="card"><div class="row"><span>Disponível agora</span><b>' + money(pts / 10) + '</b></div>' +
      '<div class="row"><span>Meta de resgate</span><b>1.000 pontos = R$ 100,00 de desconto</b></div></div>' +
      '<div class="catalog-note">Indique um novo cliente. Você ganha <b>+100 pontos somente quando a pessoa indicada usar o Gift Card e fechar um serviço no salão</b>.</div>' +
      '<button class="btn primary full" onclick="openSheet(\'clientReferral\')">Indicar cliente e ganhar pontos</button>';
    if (pts >= 1000) h += '<button class="btn full" onclick="if(typeof salonWA===\'function\')salonWA();else if(typeof window.toast===\'function\')window.toast(\'Fale com o salão para resgatar seus pontos.\')">Solicitar resgate no salão</button>';
    h += '<button class="btn full" onclick="closeSheet()">Voltar</button>';
    return h;
  };

  /* 075 — Notificações do profissional: a rota existia no menu mas não tinha
     view (render escrevia "undefined"). Lista o que o sync trouxe do Neon. */
  views.notifications = function () {
    var data = window.data || {};
    var list = Array.isArray(data.notifications) ? data.notifications.slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); }) : [];
    if (!list.length) return '<h2>Notificações</h2><p class="sub">Avisos do salão para a equipe.</p><div class="card"><b>Nenhuma notificação registrada.</b><p class="sub">As notificações de pagamento, divergência e vencimento aparecem aqui quando forem geradas.</p></div>';
    return '<h2>Notificações</h2><p class="sub">Avisos do salão para a equipe.</p>' +
      list.map(function (n) {
        return '<div class="option"><span><b>' + esc(n.title || 'Aviso') + '</b><small>' + esc(n.type || '') + ' · ' + dateTime(n.created_at) + '<br>' + esc(n.message || '') + '</small></span>' + (n.read_at ? '<span>✓</span>' : '') + '</div>';
      }).join('');
  };

  /* 054 — Desempenho: faturamento pago do mês vindo do Neon
     (financial_transactions entrada/pago; na falta, comandas pagas), em vez
     de d.sales local. Hoje/semana dos agendamentos reais; avaliação "—"
     enquanto não houver integração (nenhuma nota fictícia). */
  views.performance = function () {
    var data = window.data || {};
    var appts = Array.isArray(data.appointments) ? data.appointments : [];
    var now = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var todayKey = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    var dayOf = function (a) {
      if (a.date) return String(a.date).slice(0, 10);
      if (a.starts_at) { var d = new Date(a.starts_at); return Number.isFinite(d.getTime()) ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) : ''; }
      return '';
    };
    var weekStart = new Date(now); weekStart.setDate(now.getDate() - now.getDay()); weekStart.setHours(0, 0, 0, 0);
    var today = appts.filter(function (x) { return dayOf(x) === todayKey; }).length;
    var weekClients = {};
    appts.forEach(function (x) {
      var d = x.starts_at ? new Date(x.starts_at) : (x.date ? new Date(x.date + 'T12:00:00') : null);
      if (d && Number.isFinite(d.getTime()) && d >= weekStart && d <= now) weekClients[String(x.client_id || x.client || '')] = true;
    });
    var monthKey = todayKey.slice(0, 7);
    var inMonth = function (s) { return String(s || '').slice(0, 7) === monthKey; };
    var tx = Array.isArray(data.financialTransactions) ? data.financialTransactions : [];
    var gross = tx.filter(function (x) {
      return x.direction === 'in' && ['paid', 'paga', 'recebido'].indexOf(String(x.status || '').toLowerCase()) >= 0 &&
        inMonth(String(x.paid_at || x.due_date || x.created_at || ''));
    }).reduce(function (n, x) { return n + Number(x.amount || 0); }, 0);
    if (!gross) {
      gross = (Array.isArray(data.commands) ? data.commands : []).filter(function (c) {
        return String(c.status || '').toLowerCase() === 'paid' && inMonth(String(c.created_at || ''));
      }).reduce(function (n, c) { return n + Number(c.total || 0); }, 0);
    }
    var places = null; try { places = localStorage.getItem('eddu_google_places_rating'); } catch (e) { places = null; }
    return '<div class="masterFinance"><h2>Desempenho Comercial</h2><p class="sub">Indicadores conectados aos dados reais do Neon.</p>' +
      '<div class="metric-grid"><div class="metric"><b>' + today + '</b><small>Atendimentos hoje</small></div>' +
      '<div class="metric"><b>' + Object.keys(weekClients).length + '</b><small>Clientes da semana</small></div>' +
      '<div class="metric"><b>' + money(gross) + '</b><small>Faturamento pago no mês</small></div>' +
      '<div class="metric"><b>' + esc(places || '—') + '</b><small>Avaliação Google Places</small></div></div>' +
      '<div class="card"><b>Google Places</b><p class="sub">' + (places ? 'Avaliação sincronizada.' : 'Integração Google Places ainda não conectada. Nenhuma nota fictícia é exibida.') + '</p></div>' +
      '<button class="btn primary full" onclick="openSheet(\'saleSimulation\')">Simulação Smart Gateway / Orçamento</button>' +
      '<button class="btn full" onclick="openSheet(\'more\')">← Voltar</button></div>';
  };

  /* 024 — Nova cobrança: o select de cliente lista os clientes reais do
     Neon (antes: nomes fixos no código). Sem cliente
     cadastrado, opção desabilitada honesta em vez de nome inventado.
     Vencimento e data da venda começam em hoje. */
  var priorNewReceivable = views.newReceivable33;
  if (typeof priorNewReceivable === 'function') {
    views.newReceivable33 = function () {
      var html = String(priorNewReceivable() || '');
      var clients = Array.isArray((window.data || {}).clients) ? (window.data || {}).clients : [];
      var opts = clients.length
        ? clients.map(function (c) { return '<option>' + esc(c.name || '') + '</option>'; }).join('')
        : '<option value="" disabled selected>Nenhum cliente cadastrado no Neon</option>';
      html = html.replace(/<select id="frclient">[\s\S]*?<\/select>/, '<select id="frclient">' + opts + '</select>');
      setTimeout(function () {
        var today = new Date().toISOString().slice(0, 10);
        var due = document.getElementById('frdue');
        if (due && !due.value) due.value = today;
        var sale = document.getElementById('frsaleDate');
        if (sale && !sale.value) sale.value = today;
      }, 0);
      return html;
    };
  }

  window.EDDU_VARREDURA_86_READY = true;
})();
