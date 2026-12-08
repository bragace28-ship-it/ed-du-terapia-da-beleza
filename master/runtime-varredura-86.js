/* ED & DU — Varredura dos 86 itens (dez/2026).
   Camada funcional aditiva: remove dados fictícios de telas que o build não
   remove, sem tocar em master/index.html (travado pelo MASTER_APPROVED_LOCK).
   Carregado logo após runtime-neon-persistence.js e antes de
   runtime-real-checkout.js, para que o wrapper de checkout capture esta base
   real de Pagamentos em vez do cartão fixo do Master.
   Tudo aqui lê do Neon (window.data / __EDDU_CLIENT_DATA) ou mostra estado
   vazio honesto. Nenhum dado é inventado. */
(function () {
  'use strict';
  var views = window.views || (window.views = {});
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0); };
  var dateTime = function (iso) { var d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleString('pt-BR') : '—'; };
  var dateOnly = function (iso) { var d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('pt-BR') : '—'; };
  var clientData = function () { return window.__EDDU_CLIENT_DATA || null; };
  var clientCommands = function () { var d = clientData(); return d && Array.isArray(d.commands) ? d.commands : []; };
  var clientName = function () { var d = clientData(); return (d && d.client && d.client.name) || ''; };

  /* 016 — Lista de pagamentos do cliente: comandas reais do dashboard, sem o
     cartão fixo "Limpeza de Pele R$ 120, Pago 14/09/2026". As seções de
     comandas pendentes ("Pagar agora") e de avisos são anexadas pelos runtimes
     de checkout e de portal por cima desta base. */
  views.payments = function () {
    var cmds = clientCommands().slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
    if (!clientData()) {
      if (typeof window.EDDU_CLIENT_REFRESH === 'function') setTimeout(function () { window.EDDU_CLIENT_REFRESH(); }, 0);
      return '<h2>Pagamentos</h2><p class="sub">Carregando suas comandas…</p>';
    }
    if (!cmds.length) return '<h2>Pagamentos</h2><p class="sub">Você não possui comandas registradas.</p>';
    var statusLabel = { open: 'Aberta', awaiting_payment: 'Aguardando pagamento', payment_pending: 'Aguardando pagamento', paid: 'Paga', closed: 'Finalizada', cancelled: 'Cancelada', refunded: 'Estornada' };
    return '<h2>Pagamentos</h2>' + cmds.map(function (c) {
      var items = Array.isArray(c.items) ? c.items : [];
      var label = items.map(function (i) { return esc(i.description) + ' × ' + esc(i.quantity || 1); }).join(' · ') || 'Comanda';
      return '<div class="card"><div class="row"><span>' + label + '</span><b>' + money(c.total) + '</b></div>' +
        (Number(c.discount || 0) > 0 ? '<div class="row"><span>Desconto</span><b>− ' + money(c.discount) + '</b></div>' : '') +
        '<div class="row"><span>Status</span><b>' + esc(statusLabel[String(c.status || 'open').toLowerCase()] || c.status || 'Aberta') + '</b></div>' +
        '<div class="row"><span>Registrada em</span><b>' + dateOnly(c.created_at) + '</b></div>' +
        '<button class="btn full" type="button" onclick="window.__EDDU_CLIENT_RECEIPT_ID=\'' + esc(c.id) + '\';openSheet(\'receipt\')">Ver comprovante</button></div>';
    }).join('');
  };

  /* 017 — Comprovante: comanda real selecionada (ou a mais recente), sem o
     identificador fictício TESTE-EDDU-001. */
  views.receipt = function () {
    var cmds = clientCommands().slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
    var c = null;
    if (window.__EDDU_CLIENT_RECEIPT_ID) c = cmds.filter(function (x) { return String(x.id) === String(window.__EDDU_CLIENT_RECEIPT_ID); })[0] || null;
    if (!c) c = cmds[0] || null;
    if (!clientData()) return '<h2>Comprovante de pagamento</h2><p class="sub">Carregando seus dados…</p>';
    if (!c) return '<h2>Comprovante de pagamento</h2><p class="sub">Você ainda não possui comandas para exibir comprovante.</p>';
    var items = Array.isArray(c.items) ? c.items : [];
    return '<h2>Comprovante de pagamento</h2><div class="card">' +
      '<div class="row"><span>ED &amp; DU | Terapia da Beleza</span><b>Comprovante</b></div>' +
      '<div class="row"><span>Comanda</span><b>' + esc(String(c.id).slice(0, 8)) + '</b></div>' +
      items.map(function (i) { return '<div class="row"><span>' + esc(i.description) + '</span><b>' + money(i.total) + '</b></div>'; }).join('') +
      (Number(c.discount || 0) > 0 ? '<div class="row"><span>Desconto</span><b>− ' + money(c.discount) + '</b></div>' : '') +
      '<div class="row"><span>Valor</span><b>' + money(c.total) + '</b></div>' +
      '<div class="row"><span>Status</span><b>' + esc(String(c.status || '')) + '</b></div>' +
      '<div class="row"><span>Registrada em</span><b>' + dateTime(c.created_at) + '</b></div></div>' +
      '<button class="btn full" onclick="openSheet(\'payments\')">← Voltar aos pagamentos</button>';
  };

  /* 023 — Anamnese do cliente: sem endpoint de cliente que devolva anamneses,
     mostra estado vazio honesto em vez do histórico fictício da Mariana. */
  views.clientAnamnesis = function () {
    var name = clientName();
    return '<h2>Anamnese e histórico</h2><p class="sub">Registro clínico e estético elaborado pelo profissional durante os atendimentos.</p>' +
      '<div class="card"><b>Nenhuma anamnese registrada' + (name ? ' para ' + esc(name) : '') + '.</b>' +
      '<p class="sub">O profissional registra a anamnese durante o atendimento. Assim que houver um registro, ele aparece aqui.</p></div>' +
      '<button class="btn full" onclick="openSheet(\'documents\')">← Documentos</button>';
  };

  /* 023 — Termo de consentimento do cliente: estado vazio honesto (terms: 0 linhas). */
  views.termClient = function () {
    var name = clientName();
    return '<h2>Termo de consentimento</h2><div class="card"><b>Nenhum termo registrado' + (name ? ' para ' + esc(name) : '') + '.</b>' +
      '<p class="sub">Quando o salão enviar um termo de responsabilidade, ele aparece aqui com o status e a data de assinatura.</p></div>' +
      '<button class="btn full" onclick="openSheet(\'documents\')">← Documentos</button>';
  };

  /* 071 — Fidelidade: pontos reais do Neon (loyalty_accounts) ou zero; sem o
     botão de teste que simulava 1.850 pontos. O resgate não tem fluxo real no
     Neon, então acima de 1.000 pontos o cliente é orientado a solicitar o
     resgate no salão (WhatsApp real), sem gerar cupom fictício. */
  views.loyalty = function () {
    var pts = 0;
    var data = window.data || {};
    var accounts = Array.isArray(data.loyaltyAccounts) ? data.loyaltyAccounts : [];
    var cd = clientData();
    var cid = (cd && cd.client && cd.client.id) || (Array.isArray(data.clients) && data.clients[0] && data.clients[0].id) || null;
    if (cid) { var acc = accounts.filter(function (a) { return String(a.client_id) === String(cid); })[0]; if (acc) pts = Number(acc.points_balance || 0); }
    var falta = Math.max(0, 1000 - pts);
    var h = '<h2>Fidelidade</h2><p class="sub">Você tem <b>' + pts.toLocaleString('pt-BR') + ' pontos</b>.' +
      (falta > 0 ? ' Ainda faltam <b>' + falta.toLocaleString('pt-BR') + ' pontos</b> para liberar a troca.' : ' Você já pode solicitar a troca dos seus pontos.') + '</p>' +
      '<div class="card"><div class="row"><span>Disponível agora</span><b>' + money(pts / 10) + '</b></div>' +
      '<div class="row"><span>Meta de resgate</span><b>1.000 pontos = R$ 100,00</b></div></div>' +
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
    if (!list.length) return '<h2>Notificações</h2><p class="sub">Avisos do salão para a equipe.</p><div class="card"><b>Nenhuma notificação registrada.</b><p class="sub">As notificações de pagamento e de vencimento aparecem aqui quando forem geradas.</p></div>';
    return '<h2>Notificações</h2><p class="sub">Avisos do salão para a equipe.</p>' +
      list.map(function (n) {
        return '<div class="option"><span><b>' + esc(n.title || 'Aviso') + '</b><small>' + esc(n.type || '') + ' · ' + dateTime(n.created_at) + '<br>' + esc(n.message || '') + '</small></span>' + (n.read_at ? '<span>✓</span>' : '') + '</div>';
      }).join('');
  };

  /* 054 — Desempenho: o faturamento pago do mês passa a vir do Neon
     (financial_transactions entrada/pago; na falta, comandas pagas), em vez de
     d.sales do localStorage (vazio → R$ 0). Hoje/semana continuam vindo dos
     agendamentos reais; a avaliação continua "—" (item 055, sem integração). */
  var priorPerformance = views.performance;
  views.performance = function () {
    var data = window.data || {};
    var appts = Array.isArray(data.appointments) ? data.appointments : [];
    var now = new Date();
    var todayKey = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    var dayOf = function (a) { if (a.date) return String(a.date).slice(0, 10); if (a.starts_at) { var d = new Date(a.starts_at); return Number.isFinite(d.getTime()) ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : ''; } return ''; };
    var weekStart = new Date(now); weekStart.setDate(now.getDate() - now.getDay()); weekStart.setHours(0, 0, 0, 0);
    var today = appts.filter(function (x) { return dayOf(x) === todayKey; }).length;
    var weekClients = {};
    appts.forEach(function (x) { var d = x.starts_at ? new Date(x.starts_at) : null; if (d && d >= weekStart && d <= now) weekClients[String(x.client_id || x.client || '')] = true; });
    var monthKey = todayKey.slice(0, 7);
    var tx = Array.isArray(data.financialTransactions) ? data.financialTransactions : [];
    var inMonth = function (s) { return String(s || '').slice(0, 7) === monthKey; };
    var gross = tx.filter(function (x) { return x.direction === 'in' && ['paid', 'paga', 'recebido'].indexOf(String(x.status || '').toLowerCase()) >= 0 && inMonth(String(x.paid_at || x.due_date || x.created_at || '')); }).reduce(function (n, x) { return n + Number(x.amount || 0); }, 0);
    if (!gross) {
      gross = (Array.isArray(data.commands) ? data.commands : []).filter(function (c) { return String(c.status || '').toLowerCase() === 'paid' && inMonth(String(c.created_at || '')); }).reduce(function (n, c) { return n + Number(c.total || 0); }, 0);
    }
    var places = null; try { places = localStorage.getItem('eddu_google_places_rating'); } catch (e) { places = null; }
    return '<div class="masterFinance"><h2>Desempenho Comercial</h2><p class="sub">Indicadores conectados aos dados reais do Neon.</p>' +
      '<div class="metric-grid"><div class="metric"><b>' + today + '</b><small>Atendimentos hoje</small></div>' +
      '<div class="metric"><b>' + Object.keys(weekClients).length + '</b><small>Clientes da semana</small></div>' +
      '<div class="metric"><b>' + money(gross) + '</b><small>Faturamento pago</small></div>' +
      '<div class="metric"><b>' + esc(places || '—') + '</b><small>Avaliação Google Places</small></div></div>' +
      '<div class="card"><b>Google Places</b><p class="sub">' + (places ? 'Avaliação sincronizada.' : 'Integração Google Places ainda não conectada. Nenhuma nota fictícia é exibida.') + '</p></div>' +
      '<button class="btn primary full" onclick="openSheet(\'saleSimulation\')">Simulação Smart Gateway / Orçamento</button>' +
      '<button class="btn full" onclick="openSheet(\'more\')">← Voltar</button></div>';
  };
  void priorPerformance;

  /* 024 — Nova cobrança: o select de cliente passa a listar os clientes reais
     do Neon (antes: Mariana/Juliana/Camila/Fernanda/Paula fixos) e o vencimento
     padrão passa a ser hoje (antes, vazio caía no default fixo 2026-09-20). */
  var priorNewReceivable = views.newReceivable33;
  if (typeof priorNewReceivable === 'function') {
    views.newReceivable33 = function () {
      var html = String(priorNewReceivable() || '');
      var clients = Array.isArray((window.data || {}).clients) ? (window.data || {}).clients : [];
      if (clients.length) {
        var opts = clients.map(function (c) { return '<option>' + esc(c.name || '') + '</option>'; }).join('');
        html = html.replace(/<select id="frclient">[\s\S]*?<\/select>/, '<select id="frclient">' + opts + '</select>');
      }
      setTimeout(function () {
        var el = document.getElementById('frdue');
        if (el && !el.value) el.value = new Date().toISOString().slice(0, 10);
      }, 0);
      return html;
    };
  }

  window.EDDU_VARREDURA_86_READY = true;
})();
