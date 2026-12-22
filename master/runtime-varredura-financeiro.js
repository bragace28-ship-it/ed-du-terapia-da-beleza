/* ED & DU — Varredura financeiro/comandas/catálogo (15/12/2026).
   Camada aditiva sobre o master travado (nunca edita master/index.html):
   - Relatórios/DRE/Financeiro legados liam um objeto global nunca populado:
     zeros, mês fixo 2026-09, meta R$ 7.000 e CPV 18% inventados.
     Agora leem os dados reais do Neon (window.data), mês atual
     selecionável, meta só a partir do mês anterior real e CPV real
     (comissões pagas + custo dos itens), sem percentual inventado.
   - Open Finance seed (saldos demonstrativos) sai do caminho: a tela
     diz que não há conexão e aponta para a conciliação bancária real.
   - Comissões: tela/baixa sobre a tabela commissions do Neon (antes
     seed local R$ 1.200/R$ 180 e baixa só no aparelho).
   - Fiado/contas a receber: sobre receivables/receivable_installments
     reais, sem Mariana/Juliana/Camila seed.
   - Catálogo: sobre services UUID do Neon, sem tabela fixa SRV-001
     duplicando o cadastro.
   - PIN financeiro: fonte única de rotas (navigation-hardening),
     incluindo as que escapavam; PIN padrão nunca exibido na tela.
   - Recorte de 500 registros: aviso explícito quando a sincronização
     truncou alguma entidade financeira. */
(function () {
  'use strict';
  var views = window.views || (window.views = {});
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0); };
  var round2 = function (v) { return Math.round(Number(v || 0) * 100) / 100; };
  var toast = function (m) { try { if (typeof window.toast === 'function') window.toast(m); else alert(m); } catch (_) {} };
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  var isUuid = function (id) { return UUID.test(String(id || '')); };
  var rows = function (key) { var d = window.data || {}; return Array.isArray(d[key]) ? d[key] : []; };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var monthKeyOf = function (value) {
    if (!value) return '';
    var s = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s.slice(0, 10)) && s.length <= 10) return s.slice(0, 7);
    var d = new Date(s);
    if (!Number.isFinite(d.getTime())) return s.slice(0, 7);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  };
  var currentMonthKey = function () { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  var monthLabel = function (key) {
    var label = new Date(String(key) + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  var shiftMonth = function (key, delta) {
    var parts = String(key).split('-').map(Number);
    var d = new Date(parts[0], parts[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  };
  var selectedMonth = function () {
    if (!/^\d{4}-\d{2}$/.test(String(window.__EDDU_FIN_MONTH || ''))) window.__EDDU_FIN_MONTH = currentMonthKey();
    return window.__EDDU_FIN_MONTH;
  };
  var PAID_STATUSES = ['paid', 'received', 'confirmed', 'payed', 'settled', 'pago', 'paga'];
  var isPaidStatus = function (s) { return PAID_STATUSES.indexOf(String(s || '').toLowerCase()) >= 0; };

  /* ---------- Cálculo do mês a partir dos dados reais ---------- */
  function computeMonth(data, month) {
    data = data || {};
    var list = function (key) { return Array.isArray(data[key]) ? data[key] : []; };
    var inMonth = function (value) { return monthKeyOf(value) === month; };
    var isHistorical = function (p) { return (p.metadata && p.metadata.kind === 'historical_consolidated') || p.gateway === 'historico' || String(p.idempotency_key || '').indexOf('historical-command:') === 0; };
    var historicoTotal = round2(list('payments').filter(function (p) { return isPaidStatus(p.status) && isHistorical(p); })
      .reduce(function (sum, p) { return sum + Number(p.amount || 0); }, 0));
    var paymentsPaid = list('payments').filter(function (p) {
      return isPaidStatus(p.status) && !isHistorical(p) && inMonth(p.paid_at || p.updated_at || p.created_at);
    });
    var received = round2(paymentsPaid.reduce(function (sum, p) {
      var settled = p.metadata && p.metadata.manualConfirmation && p.metadata.manualConfirmation.settledAmount;
      return sum + Number(settled != null ? settled : p.amount || 0);
    }, 0));
    var commandsPaid = list('commands').filter(function (c) {
      return String(c.status || '').toLowerCase() === 'paid' &&
        String(c.discount_reason || '').indexOf('historico') < 0 &&
        inMonth(c.closed_at || c.paid_at || c.updated_at || c.created_at);
    });
    var grossSales = 0, discounts = 0, netSales = 0;
    commandsPaid.forEach(function (c) {
      var discount = Number(c.discount != null ? c.discount : c.discount_amount || 0);
      var net = Number(c.total != null ? c.total : c.net_amount || 0);
      var gross = Number(c.subtotal != null ? c.subtotal : (c.gross_amount != null ? c.gross_amount : net + discount));
      grossSales += gross; discounts += discount; netSales += net;
    });
    var paidCommandIds = {};
    commandsPaid.forEach(function (c) { paidCommandIds[String(c.id)] = true; });
    var itemCost = round2(list('commandItems').filter(function (i) {
      return paidCommandIds[String(i.command_id)];
    }).reduce(function (sum, i) {
      return sum + Number(i.unit_cost || i.cost || 0) * Number(i.quantity || i.qty || 1);
    }, 0));
    var payablesMonth = list('payables').filter(function (p) {
      return String(p.status || '') !== 'Cancelada' && inMonth(p.due_at || p.due);
    });
    var payablesOpen = round2(payablesMonth.reduce(function (sum, p) {
      return sum + Math.max(0, Number(p.amount || 0) - Number(p.paid_amount || 0));
    }, 0));
    var payablesTotal = round2(payablesMonth.reduce(function (sum, p) { return sum + Number(p.amount || 0); }, 0));
    var receivablesMonth = list('receivables').filter(function (r) {
      return isUuid(r.id) && String(r.status || '') !== 'Cancelada' && inMonth(r.due_at || r.due);
    });
    var receivablesTotal = round2(receivablesMonth.reduce(function (sum, r) {
      return sum + Number(r.total_amount != null ? r.total_amount : r.total || 0);
    }, 0));
    var receivablesPaid = round2(receivablesMonth.reduce(function (sum, r) {
      return sum + Number(r.paid_amount != null ? r.paid_amount : r.paid || 0);
    }, 0));
    var commissionsMonth = list('commissions').filter(function (c) {
      return isUuid(c.id) && inMonth(c.created_at);
    });
    var commissionsGenerated = round2(commissionsMonth.reduce(function (sum, c) {
      return sum + Number(c.commission_amount || 0);
    }, 0));
    var commissionsPaid = round2(commissionsMonth.reduce(function (sum, c) {
      return sum + Number(c.paid_amount || 0);
    }, 0));
    var tx = list('financialTransactions');
    var isCashTx = function (t) {
      return t.type !== 'bank_statement' &&
        !(t.metadata && t.metadata.kind === 'balance') &&
        ['paid', 'paga', 'pago'].indexOf(String(t.status || '').toLowerCase()) >= 0;
    };
    var outPaid = round2(tx.filter(function (t) {
      return t.direction === 'out' && isCashTx(t) && inMonth(t.paid_at || t.due_date || t.created_at);
    }).reduce(function (sum, t) { return sum + Number(t.amount || 0); }, 0));
    var cpv = round2(commissionsPaid + itemCost);
    return {
      month: month,
      received: received, historicoTotal: historicoTotal,
      paymentsCount: paymentsPaid.length,
      attendances: commandsPaid.length,
      grossSales: round2(grossSales), discounts: round2(discounts), netSales: round2(netSales),
      itemCost: itemCost,
      payablesMonth: payablesMonth, payablesOpen: payablesOpen, payablesTotal: payablesTotal,
      receivablesMonth: receivablesMonth, receivablesTotal: receivablesTotal,
      receivablesPaid: receivablesPaid,
      receivablesOpen: round2(Math.max(0, receivablesTotal - receivablesPaid)),
      commissionsMonth: commissionsMonth,
      commissionsGenerated: commissionsGenerated, commissionsPaid: commissionsPaid,
      commissionsOpen: round2(Math.max(0, commissionsGenerated - commissionsPaid)),
      outPaid: outPaid,
      cpv: cpv,
      grossResult: round2(netSales - cpv),
      cashResult: round2(received - outPaid)
    };
  }
  function previousNetSales(data, month) {
    return computeMonth(data, shiftMonth(month, -1)).netSales;
  }

  /* ---------- Avisos honestos: sincronização e recorte ---------- */
  var FINANCIAL_ENTITIES = ['commands', 'command_items', 'payments', 'payables', 'receivables',
    'commissions', 'financial_transactions', 'services'];
  function truncationWarning() {
    var truncated = Array.isArray(window.__EDDU_NEON_TRUNCATED) ? window.__EDDU_NEON_TRUNCATED : [];
    var affected = truncated.filter(function (e) { return FINANCIAL_ENTITIES.indexOf(e) >= 0; });
    if (!affected.length) {
      var status = window.__EDDU_NEON_ENTITY_STATUS || {};
      affected = FINANCIAL_ENTITIES.filter(function (e) {
        return status[e] && status[e].count >= 500;
      });
      if (!affected.length) return '';
    }
    return '<div class="card" style="border:1px solid #e8cf9a;background:#fff8e6;color:#7a5200">' +
      '⚠ Recorte de sincronização: ' + esc(affected.join(', ')) +
      ' chegou no limite de 500 registros mais recentes. Totais de meses antigos podem estar incompletos nesta tela.</div>';
  }
  function syncWarning() {
    if (window.__EDDU_NEON_CONNECTED === true) return '';
    return '<div class="card" style="border:1px solid #e8cf9a;background:#fff8e6;color:#7a5200">' +
      'Dados do Neon ainda não sincronizados nesta sessão — os valores abaixo podem estar vazios ou desatualizados. ' +
      '<button class="btn" type="button" onclick="edduFinSync()">Sincronizar agora</button></div>';
  }
  window.edduFinSync = async function () {
    try { await window.EDDU_NEON_SYNC?.(); } catch (_) {}
    var route = window.__EDDU_FIN_ROUTE || 'finance';
    if (typeof window.render === 'function') window.render(route);
  };
  function monthBar() {
    var month = selectedMonth();
    return '<div class="v8-monthbar"><button class="btn" type="button" onclick="edduFinShiftMonth(-1)">‹</button>' +
      '<div class="v8-month-center"><small>Período financeiro</small><b>' + esc(monthLabel(month)) + '</b></div>' +
      '<button class="btn" type="button" onclick="edduFinShiftMonth(1)">›</button>' +
      '<button class="btn" type="button" onclick="edduFinShiftMonth(0)">Hoje</button></div>';
  }
  window.edduFinShiftMonth = function (delta) {
    window.__EDDU_FIN_MONTH = delta === 0 ? currentMonthKey() : shiftMonth(selectedMonth(), delta);
    var route = window.__EDDU_FIN_ROUTE || 'finance';
    if (typeof window.render === 'function') window.render(route);
  };
  var metric = function (label, value, kind) {
    return '<div class="metric ' + (kind || '') + '"><b>' + value + '</b><small>' + esc(label) + '</small></div>';
  };
  var row = function (label, value) {
    return '<div class="row"><span>' + esc(label) + '</span><b>' + value + '</b></div>';
  };
  function metaCard(x) {
    var prev = previousNetSales(window.data || {}, x.month);
    if (!(prev > 0)) {
      return '<div class="card"><h3>Meta mensal</h3><p class="note">Sem meta definida: não há vendas líquidas reais no mês anterior para calcular a meta (mês anterior + 10%). Nenhuma meta é inventada.</p></div>';
    }
    var target = round2(prev * 1.10);
    var progress = Math.min(100, Math.round(x.netSales / target * 100));
    return '<div class="card"><h3>Meta mensal</h3>' +
      row('Vendas líquidas do período', money(x.netSales)) +
      row('Meta (mês anterior + 10%)', money(target)) +
      '<div class="v8-progress"><i style="width:' + progress + '%"></i></div>' +
      '<p class="note">' + progress + '% da meta.</p></div>';
  }

  /* ---------- Financeiro / Relatórios / DRE reais ---------- */
  views.finance = function () {
    var month = selectedMonth();
    var x = computeMonth(window.data || {}, month);
    return '<div class="masterFinance v8-finance"><div class="hero"><h3>Visão financeira · ' + esc(monthLabel(month)) + '</h3>' +
      '<p>Contas a pagar, receber, caixa e resultado a partir dos dados reais do Neon.</p></div>' +
      monthBar() + syncWarning() + truncationWarning() +
      '<div class="metric-grid">' +
      metric('A pagar em aberto (vencimento no mês)', money(x.payablesOpen), 'warn') +
      metric('A receber em aberto (vencimento no mês)', money(x.receivablesOpen), 'good') +
      metric('Entradas recebidas', money(x.received)) +
      metric('Resultado de caixa realizado', money(x.cashResult), 'good') +
      '</div>' +
      '<div class="card"><h3>Resultado do período</h3>' +
      row('Vendas brutas (comandas pagas)', money(x.grossSales)) +
      row('Descontos', '− ' + money(x.discounts)) +
      row('Vendas líquidas', money(x.netSales)) +
      row('Entradas recebidas (pagamentos)', money(x.received)) +
      row('Saídas pagas', money(x.outPaid)) +
      row('Resultado de caixa', money(x.cashResult)) +
      row('CPV real (comissões pagas + custo dos itens)', money(x.cpv)) +
      row('Resultado bruto (vendas líquidas − CPV)', money(x.grossResult)) +
      '</div>' + metaCard(x) +
      '<div class="actions">' +
      '<button class="btn primary" onclick="openSheet(\'bankReconciliation\')">🏦 Conciliação bancária e histórico</button>' +
      '<button class="btn primary" onclick="openSheet(\'dre33\')">📈 DRE</button>' +
      '<button class="btn" onclick="openSheet(\'financialReports33\')">📊 Relatórios</button>' +
      '<button class="btn" onclick="openSheet(\'payables\')">💸 Contas a pagar</button>' +
      '<button class="btn" onclick="openSheet(\'receivables\')">💰 Contas a receber / fiado</button>' +
      '<button class="btn" onclick="openSheet(\'commissionsFinance\')">👥 Comissões</button>' +
      '<button class="btn" onclick="openSheet(\'cardInvoices\')">💳 Faturas de cartão</button>' +
      '</div></div>';
  };

  views.financialReports33 = function () {
    var month = selectedMonth();
    var x = computeMonth(window.data || {}, month);
    var payableRows = x.payablesMonth.map(function (p) {
      return '<div class="item"><div><b>' + esc(p.description || p.desc || 'Conta') + '</b>' +
        '<div class="muted">' + esc(p.category || p.cat || '') + ' · vence ' + esc(String(p.due_at || p.due || '').slice(0, 10)) + '</div></div>' +
        '<div style="text-align:right"><b>' + money(p.amount) + '</b><br>' + esc(p.status || '') + '</div></div>';
    }).join('');
    var receivableRows = x.receivablesMonth.map(function (r) {
      return '<div class="item"><div><b>' + esc(clientName(r.client_id) || r.description || 'Recebível') + '</b>' +
        '<div class="muted">venc. ' + esc(String(r.due_at || '').slice(0, 10)) + ' · ' + esc(r.method || '') + '</div></div>' +
        '<div style="text-align:right"><b>' + money(r.total_amount != null ? r.total_amount : r.total) + '</b><br>' + esc(r.status || '') + '</div></div>';
    }).join('');
    return '<div class="masterFinance v8-reports"><h2>Relatórios financeiros</h2>' + monthBar() +
      syncWarning() + truncationWarning() +
      '<div class="hero"><h3>Visão geral · ' + esc(monthLabel(month)) + '</h3><p>Dados reais do Neon, respeitando o mês selecionado.</p></div>' +
      '<div class="metric-grid">' +
      metric('Entradas recebidas', money(x.received), 'good') +
      metric('Saídas pagas', money(x.outPaid), 'warn') +
      metric('Resultado de caixa', money(x.cashResult)) +
      metric('CPV real', money(x.cpv)) +
      '</div>' +
      '<div class="card"><h3>Vendas</h3>' +
      row('Comandas pagas no mês', String(x.attendances)) +
      row('Vendas brutas', money(x.grossSales)) +
      row('Descontos', '− ' + money(x.discounts)) +
      row('Vendas líquidas', money(x.netSales)) + '</div>' +
      '<h3>Contas a pagar do mês</h3><div class="list">' + (payableRows || '<div class="card">Nenhuma conta com vencimento no período.</div>') + '</div>' +
      '<h3>Contas a receber do mês</h3><div class="list">' + (receivableRows || '<div class="card">Nenhuma conta a receber com vencimento no período.</div>') + '</div>' +
      '<div class="actions"><button class="btn primary" onclick="openSheet(\'dre33\')">📈 Ver DRE</button>' +
      '<button class="btn" onclick="openSheet(\'finance\')">← Voltar ao Financeiro</button></div></div>';
  };

  views.dre33 = function () {
    var month = selectedMonth();
    var x = computeMonth(window.data || {}, month);
    return '<div class="masterFinance"><h2>DRE gerencial</h2>' + monthBar() +
      syncWarning() + truncationWarning() +
      '<div class="hero"><h3>Demonstrativo do resultado · ' + esc(monthLabel(month)) + '</h3>' +
      '<p>Receita das comandas pagas, CPV real e despesas pagas do período. Sem percentual estimado.</p></div>' +
      '<div class="metric-grid">' +
      metric('Receita bruta / vendas', money(x.grossSales), 'good') +
      metric('CPV real', money(x.cpv), 'warn') +
      metric('Resultado bruto', money(x.grossResult)) +
      metric('Resultado de caixa', money(x.cashResult), 'good') +
      '</div>' +
      '<div class="card"><h3>Estrutura da DRE</h3>' +
      row('Receita bruta', money(x.grossSales)) +
      row('(−) Descontos', money(x.discounts)) +
      row('Receita líquida', money(x.netSales)) +
      row('(−) Comissões pagas (geradas no mês)', money(x.commissionsPaid)) +
      row('(−) Custo dos itens das comandas pagas', money(x.itemCost)) +
      row('Resultado bruto', money(x.grossResult)) +
      row('Entradas recebidas', money(x.received)) +
      row('(−) Saídas pagas', money(x.outPaid)) +
      row('Resultado de caixa realizado', money(x.cashResult)) +
      '<p class="note">CPV = comissões efetivamente pagas + custo cadastrado dos itens. Item sem custo cadastrado entra como R$ 0,00 — cadastre o custo no catálogo para o CPV ficar completo.</p></div>' +
      metaCard(x) +
      '<div class="actions"><button class="btn primary" onclick="openSheet(\'financialReports33\')">📊 Relatórios</button>' +
      '<button class="btn" onclick="openSheet(\'finance\')">← Voltar ao Financeiro</button></div></div>';
  };

  /* Pílula "Relatórios" da home: antes valor/atendimentos fixos e
     receita "teste". Agora números reais do mês. */
  views.reports = function () {
    var month = selectedMonth();
    var x = computeMonth(window.data || {}, month);
    return '<h2>Relatórios e performance</h2>' + monthBar() + syncWarning() + truncationWarning() +
      '<div class="kpis">' +
      '<div class="kpi"><b>' + money(x.grossSales) + '</b><small>Faturamento bruto</small></div>' +
      '<div class="kpi"><b>' + money(x.discounts) + '</b><small>Descontos</small></div>' +
      '<div class="kpi"><b>' + money(x.netSales) + '</b><small>Receita líquida</small></div>' +
      '<div class="kpi"><b>' + x.attendances + '</b><small>Atendimentos pagos</small></div></div>' +
      '<div class="card">' + row('Entradas recebidas', money(x.received)) +
      row('Saídas pagas', money(x.outPaid)) + row('Resultado de caixa', money(x.cashResult)) + '</div>' +
      '<button class="btn primary full" onclick="openSheet(\'financialReports33\')">Relatório financeiro completo</button>' +
      '<button class="btn full" onclick="openSheet(\'performance\')">Desempenho comercial</button>';
  };

  views.financialReconciliation = function () {
    var month = selectedMonth();
    var x = computeMonth(window.data || {}, month);
    return '<h2>Conciliação financeira</h2>' + monthBar() + syncWarning() + truncationWarning() +
      '<p class="sub">Vendas das comandas pagas × valor efetivamente recebido nos pagamentos do mês.</p>' +
      '<div class="kpis">' +
      '<div class="kpi"><b>' + money(x.grossSales) + '</b><small>Vendas brutas</small></div>' +
      '<div class="kpi"><b>' + money(x.discounts) + '</b><small>Descontos</small></div>' +
      '<div class="kpi"><b>' + money(x.netSales) + '</b><small>Receita líquida</small></div>' +
      '<div class="kpi"><b>' + money(x.received) + '</b><small>Recebido</small></div></div>' +
      '<div class="card">' + row('Diferença (recebido − receita líquida)', money(round2(x.received - x.netSales))) +
      '<p class="note">Diferença diferente de zero pode ser pagamento de comanda de outro mês, divergência aceita registrada ou taxa — confira na conciliação bancária.</p></div>' +
      '<button class="btn primary full" onclick="openSheet(\'bankReconciliation\')">🏦 Conciliação bancária</button>';
  };

  /* Open Finance: sem conexão real, sem saldo demonstrativo. */
  views.openFinance = function () {
    return '<div class="masterFinance"><h2>Open Finance</h2>' +
      '<div class="card"><b>Open Finance não está conectado.</b>' +
      '<p class="sub">Nenhum saldo demonstrativo é exibido. Os saldos reais do salão vêm dos extratos guardados na conciliação bancária (Nubank, PagBank e PicPay), conta a conta.</p></div>' +
      '<button class="btn primary full" onclick="openSheet(\'bankReconciliation\')">🏦 Ver saldos reais na conciliação bancária</button>' +
      '<button class="btn full" onclick="openSheet(\'finance\')">← Voltar ao Financeiro</button></div>';
  };
  window.syncOpenFinance33 = function () {
    toast('Open Finance não está conectado. Use a conciliação bancária com o extrato real.');
    if (typeof window.openSheet === 'function') window.openSheet('bankReconciliation');
  };
  /* Tira os botões legados de Open Finance do caminho (menus do master). */
  if (typeof document !== 'undefined' && document.head) {
    var hideStyle = document.createElement('style');
    hideStyle.id = 'eddu-hide-openfinance-seed';
    hideStyle.textContent = '[onclick*="openSheet(\'openFinance\')"]{display:none!important}';
    document.head.appendChild(hideStyle);
  }

  /* ---------- Comissões reais (Neon) ---------- */
  function professionalName(id) {
    var found = rows('professionals').find(function (p) { return String(p.id) === String(id); });
    return found ? (found.name || 'Profissional') : 'Profissional';
  }
  function clientName(id) {
    var found = rows('clients').find(function (c) { return String(c.id) === String(id); });
    return found ? (found.name || '') : '';
  }
  function commissionsByProfessional(month) {
    var x = computeMonth(window.data || {}, month);
    var byPro = {};
    x.commissionsMonth.forEach(function (c) {
      var key = String(c.professional_id || 'sem-profissional');
      byPro[key] = byPro[key] || { id: c.professional_id, generated: 0, paid: 0, rows: [] };
      byPro[key].generated = round2(byPro[key].generated + Number(c.commission_amount || 0));
      byPro[key].paid = round2(byPro[key].paid + Number(c.paid_amount || 0));
      byPro[key].rows.push(c);
    });
    return { summary: x, pros: Object.values(byPro).map(function (p) {
      p.open = round2(Math.max(0, p.generated - p.paid));
      p.name = professionalName(p.id);
      return p;
    }) };
  }
  var commissionsView = function () {
    var month = selectedMonth();
    var result = commissionsByProfessional(month);
    var x = result.summary;
    var history = [];
    for (var i = 0; i < 6; i++) {
      var key = shiftMonth(month, -i);
      var h = computeMonth(window.data || {}, key);
      history.push('<div class="row"><span>' + esc(monthLabel(key)) + '</span><b>' +
        money(h.commissionsGenerated) + ' · pago ' + money(h.commissionsPaid) +
        ' · saldo ' + money(h.commissionsOpen) + '</b></div>');
    }
    return '<div class="masterFinance v14-commissions"><h2>Comissões</h2>' +
      '<p class="sub">Apuração mês a mês a partir das comandas pagas, registrada no Neon. A baixa grava no banco e entra no CPV da DRE.</p>' +
      monthBar() + syncWarning() + truncationWarning() +
      '<div class="metric-grid">' +
      metric('Comissão gerada', money(x.commissionsGenerated)) +
      metric('Comissão paga', money(x.commissionsPaid), 'good') +
      metric('Saldo a pagar', money(x.commissionsOpen), 'warn') +
      metric('Comandas pagas no mês', String(x.attendances)) +
      '</div>' +
      '<div class="card"><h3>Apuração por profissional</h3>' +
      (result.pros.length ? result.pros.map(function (p) {
        return '<div class="v14-comm-row"><div><b>' + esc(p.name) + '</b>' +
          '<div class="muted">Gerada ' + money(p.generated) + ' · Paga ' + money(p.paid) + ' · Saldo ' + money(p.open) + '</div></div>' +
          (p.open > 0
            ? '<button class="btn primary" onclick="edduCommissionOpenPay(\'' + esc(p.id) + '\')">Registrar baixa</button>'
            : '<b>✓ Quitada</b>') + '</div>';
      }).join('') : '<p class="note">Nenhuma comissão gerada neste mês. Comissão nasce quando a comanda é paga, pelo percentual de cada item (ou do profissional).</p>') +
      '</div>' +
      '<div class="card"><h3>Histórico mês a mês</h3>' + history.join('') + '</div>' +
      '<div class="card"><h3>Regra CPV</h3><p class="note">Comissão paga não reduz o faturamento bruto da comanda. Na DRE, o valor efetivamente pago entra como custo (CPV).</p></div>' +
      '<div class="actions"><button class="btn" onclick="openSheet(\'finance\')">← Financeiro</button>' +
      '<button class="btn" onclick="openSheet(\'dre33\')">📈 Ver DRE</button></div></div>';
  };
  views.commissionsFinance = commissionsView;
  views.commissionsFinanceV14 = commissionsView;
  window.edduCommissionOpenPay = function (professionalId) {
    window.__EDDU_COMM_PAY_PRO = professionalId;
    if (typeof window.openSheet === 'function') window.openSheet('commissionPaymentV14');
  };
  window.v14OpenPay = window.edduCommissionOpenPay;
  views.commissionPaymentV14 = function () {
    var month = selectedMonth();
    var result = commissionsByProfessional(month);
    var pro = result.pros.find(function (p) { return String(p.id) === String(window.__EDDU_COMM_PAY_PRO); }) || result.pros[0];
    if (!pro) {
      return '<div class="masterFinance"><h2>Baixar comissão</h2><div class="card">Nenhuma comissão em aberto neste mês.</div>' +
        '<button class="btn full" onclick="openSheet(\'commissionsFinance\')">← Voltar às comissões</button></div>';
    }
    window.__EDDU_COMM_PAY_PRO = pro.id;
    return '<div class="masterFinance"><h2>Baixar comissão</h2><p class="sub">' + esc(pro.name) + ' · ' + esc(monthLabel(month)) + '</p>' +
      '<div class="card">' + row('Comissão gerada', money(pro.generated)) +
      row('Já paga', money(pro.paid)) + row('Saldo', money(pro.open)) + '</div>' +
      '<label>Valor da baixa</label><input id="edduCommPayAmount" type="number" min="0.01" step="0.01" value="' + pro.open.toFixed(2) + '">' +
      '<label>Forma de pagamento</label><select id="edduCommPayMethod"><option>PIX</option><option>Transferência</option><option>Dinheiro</option><option>Outro</option></select>' +
      '<label>Observação</label><input id="edduCommPayNote" placeholder="Ex.: baixa parcial / complemento">' +
      '<div id="edduCommPayError"></div>' +
      '<button class="btn primary full" onclick="edduCommissionRegisterPayment()">✓ Registrar baixa no Neon</button>' +
      '<button class="btn full" onclick="openSheet(\'commissionsFinance\')">← Voltar às comissões</button></div>';
  };
  window.edduCommissionRegisterPayment = async function () {
    var month = selectedMonth();
    var result = commissionsByProfessional(month);
    var pro = result.pros.find(function (p) { return String(p.id) === String(window.__EDDU_COMM_PAY_PRO); });
    var errBox = document.getElementById('edduCommPayError');
    var fail = function (msg) {
      if (errBox) errBox.innerHTML = '<div class="card" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">' + esc(msg) + '</div>';
      toast(msg);
    };
    if (!pro) return fail('Profissional não encontrado nas comissões do mês.');
    var amount = round2(Number(document.getElementById('edduCommPayAmount')?.value || 0));
    if (!(amount > 0) || amount > pro.open + 0.005) return fail('Informe um valor válido até o saldo disponível (' + money(pro.open) + ').');
    if (!window.EDDU_NEON_API) return fail('Neon indisponível nesta sessão. Entre novamente e tente de novo.');
    var method = document.getElementById('edduCommPayMethod')?.value || 'Outro';
    var note = document.getElementById('edduCommPayNote')?.value || '';
    try {
      var remaining = amount;
      var openRows = pro.rows
        .filter(function (c) { return Number(c.commission_amount || 0) - Number(c.paid_amount || 0) > 0.005; })
        .sort(function (a, b) { return String(a.created_at).localeCompare(String(b.created_at)); });
      for (var i = 0; i < openRows.length && remaining > 0.005; i++) {
        var c = openRows[i];
        var due = round2(Number(c.commission_amount || 0) - Number(c.paid_amount || 0));
        var applied = round2(Math.min(due, remaining));
        var newPaid = round2(Number(c.paid_amount || 0) + applied);
        await window.EDDU_NEON_API.update('commissions', c.id, {
          paid_amount: newPaid,
          status: newPaid >= Number(c.commission_amount || 0) - 0.005 ? 'Paga' : 'Parcial'
        });
        remaining = round2(remaining - applied);
      }
      try {
        await window.EDDU_NEON_API.insert('financial_transactions', {
          type: 'commission', direction: 'out',
          description: 'Baixa de comissão — ' + pro.name + ' · ' + monthLabel(month),
          amount: amount, status: 'paid', category: 'commission',
          paid_at: new Date().toISOString(),
          metadata: { kind: 'commission_payment', professional_id: pro.id, month: month, method: method, note: note || null }
        });
      } catch (txError) {
        toast('Baixa gravada nas comissões, mas o lançamento no Financeiro falhou: ' + String(txError?.message || txError));
      }
      toast('✓ Baixa de comissão registrada no Neon');
      try { await window.EDDU_NEON_SYNC?.(); } catch (_) {}
      if (typeof window.openSheet === 'function') window.openSheet('commissionsFinance');
    } catch (error) {
      fail('Não foi possível registrar a baixa: ' + String(error?.message || error));
    }
  };
  window.v14RegisterPayment = window.edduCommissionRegisterPayment;

  /* ---------- Contas a receber / fiado reais ---------- */
  function receivableClient(r) {
    return clientName(r.client_id) || (r.metadata && r.metadata.client) || 'Cliente';
  }
  views.receivables = function () {
    var list = rows('receivables').filter(function (r) { return isUuid(r.id); })
      .slice().sort(function (a, b) { return String(a.due_at || '').localeCompare(String(b.due_at || '')); });
    var total = round2(list.reduce(function (s, r) { return s + Number(r.total_amount != null ? r.total_amount : r.total || 0); }, 0));
    var paid = round2(list.reduce(function (s, r) { return s + Number(r.paid_amount != null ? r.paid_amount : r.paid || 0); }, 0));
    return '<div class="masterFinance"><h2>Contas a receber / fiado</h2>' +
      syncWarning() + truncationWarning() +
      '<div class="metric-grid">' +
      metric('Recebido', money(paid), 'good') +
      metric('Em aberto', money(Math.max(0, total - paid)), 'warn') +
      metric('Total lançado', money(total)) +
      metric('Cobranças', String(list.length)) +
      '</div>' +
      '<div class="list">' + (list.length ? list.map(function (r) {
        var open = Math.max(0, Number(r.total_amount != null ? r.total_amount : r.total || 0) -
          Number(r.paid_amount != null ? r.paid_amount : r.paid || 0));
        return '<div class="item"><div><b>' + esc(receivableClient(r)) + ' — ' + esc(r.description || 'Cobrança') + '</b>' +
          '<div class="muted">' + esc(r.method || '') + ' · venc. ' + esc(String(r.due_at || '').slice(0, 10)) + '</div></div>' +
          '<div style="text-align:right"><b>' + money(open) + '</b><br>' + esc(r.status || '') +
          '<br><button class="btn" style="margin-top:6px" onclick="openReceivable33(\'' + esc(r.id) + '\')">Abrir</button></div></div>';
      }).join('') : '<div class="card"><b>Nenhuma cobrança registrada.</b><p class="note">Fiado e parcelamento de cliente aparecem aqui quando lançados — nenhum valor fictício é exibido.</p></div>') + '</div>' +
      '<button class="btn primary full" onclick="openSheet(\'newReceivable33\')">＋ Nova cobrança / parcelamento</button>' +
      '<button class="btn full" onclick="openSheet(\'installments33\')">📅 Parcelas de clientes</button>' +
      '<button class="btn full" onclick="openSheet(\'finance\')">← Voltar ao financeiro</button></div>';
  };
  views.newReceivable33 = function () {
    var clients = rows('clients').filter(function (c) { return isUuid(c.id); });
    var commands = rows('commands').filter(function (c) {
      return isUuid(c.id) && ['paid', 'cancelled', 'refunded'].indexOf(String(c.status || '').toLowerCase()) < 0;
    });
    var today = new Date().toISOString().slice(0, 10);
    return '<div class="masterFinance"><h2>Nova cobrança</h2>' +
      '<p class="sub">Crédito interno (fiado), Pix parcelado ou boleto, vinculado à cliente real do cadastro e gravado no Neon.</p>' +
      '<div class="formgrid">' +
      '<div class="wide"><label>Cliente</label><select id="frclient">' +
      (clients.length
        ? clients.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name || '') + '</option>'; }).join('')
        : '<option value="" disabled selected>Nenhum cliente cadastrado no Neon</option>') +
      '</select></div>' +
      '<div><label>Comanda (opcional)</label><select id="frcmd"><option value="">Sem comanda</option>' +
      commands.map(function (c) {
        return '<option value="' + esc(c.id) + '">' + esc(clientName(c.client_id) || 'Comanda') + ' · ' + money(c.total) + '</option>';
      }).join('') + '</select></div>' +
      '<div><label>Valor total</label><input id="frtotal" type="number" step="0.01" min="0.01"></div>' +
      '<div><label>Forma</label><select id="frmethod"><option>Crédito interno</option><option>Pix</option><option>Boleto</option></select></div>' +
      '<div><label>Nº parcelas</label><select id="frinst"><option>1</option><option>2</option><option>3</option><option>4</option><option>6</option><option>12</option></select></div>' +
      '<div><label>1º vencimento</label><input id="frdue" type="date" value="' + today + '"></div>' +
      '<div class="wide"><label>Serviço / referência</label><input id="frservice" placeholder="Serviço referente à cobrança"></div>' +
      '</div><div id="frError"></div>' +
      '<button class="btn primary full" onclick="saveReceivable33()">✓ Criar cobrança no Neon</button>' +
      '<button class="btn full" onclick="openSheet(\'receivables\')">Cancelar</button></div>';
  };
  window.saveReceivable33 = async function () {
    var errBox = document.getElementById('frError');
    var fail = function (msg) {
      if (errBox) errBox.innerHTML = '<div class="card" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">' + esc(msg) + '</div>';
      toast(msg);
    };
    var clientId = document.getElementById('frclient')?.value || '';
    var total = round2(Number(document.getElementById('frtotal')?.value || 0));
    var n = Number(document.getElementById('frinst')?.value || 1);
    var due = document.getElementById('frdue')?.value || '';
    if (!isUuid(clientId)) return fail('Selecione uma cliente do cadastro.');
    if (!(total > 0)) return fail('Informe o valor total.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return fail('Informe o vencimento.');
    if (!window.EDDU_NEON_API) return fail('Neon indisponível nesta sessão. Entre novamente e tente de novo.');
    try {
      var commandId = document.getElementById('frcmd')?.value || null;
      var created = await window.EDDU_NEON_API.insert('receivables', {
        client_id: clientId,
        command_id: isUuid(commandId) ? commandId : null,
        description: document.getElementById('frservice')?.value || 'Cobrança',
        total_amount: total, paid_amount: 0, due_at: due,
        status: n > 1 ? 'Parcelado' : 'Em aberto',
        method: document.getElementById('frmethod')?.value || 'Crédito interno',
        metadata: { installments: n, source: 'fiado' }
      });
      if (n > 1 && created && created.id) {
        var each = round2(total / n);
        for (var i = 1; i <= n; i++) {
          var d = new Date(due + 'T12:00:00');
          d.setMonth(d.getMonth() + (i - 1));
          await window.EDDU_NEON_API.insert('receivable_installments', {
            receivable_id: created.id, installment_no: i,
            amount: i === n ? round2(total - each * (n - 1)) : each,
            due_at: d.toISOString().slice(0, 10), status: 'Em aberto'
          });
        }
      }
      toast('✓ Cobrança criada no Neon');
      try { await window.EDDU_NEON_SYNC?.(); } catch (_) {}
      if (typeof window.openSheet === 'function') window.openSheet('receivables');
    } catch (error) {
      fail('Não foi possível criar a cobrança: ' + String(error?.message || error));
    }
  };
  window.openReceivable33 = function (id) {
    window.__EDDU_RECEIVABLE_ID = id;
    if (typeof window.openSheet === 'function') window.openSheet('receivableDetailReal');
  };
  views.receivableDetailReal = function () {
    var r = rows('receivables').find(function (x) { return String(x.id) === String(window.__EDDU_RECEIVABLE_ID); });
    if (!r) return '<div class="masterFinance"><h2>Conta a receber</h2><div class="card">Cobrança não encontrada. Recarregue a lista.</div>' +
      '<button class="btn full" onclick="openSheet(\'receivables\')">← Voltar</button></div>';
    var total = Number(r.total_amount != null ? r.total_amount : r.total || 0);
    var paid = Number(r.paid_amount != null ? r.paid_amount : r.paid || 0);
    var open = Math.max(0, total - paid);
    return '<div class="masterFinance"><h2>Conta a receber</h2><div class="card">' +
      row('Cliente', esc(receivableClient(r))) +
      row('Referência', esc(r.description || '—')) +
      row('Total', money(total)) + row('Recebido', money(paid)) +
      row('Saldo', money(open)) + row('Forma', esc(r.method || '—')) +
      row('Vencimento', esc(String(r.due_at || '').slice(0, 10))) +
      row('Status', esc(r.status || '—')) + '</div>' +
      (open > 0
        ? '<label>Valor recebido agora</label><input id="edduReceivableAmount" type="number" step="0.01" min="0.01" value="' + open.toFixed(2) + '">' +
          '<div id="edduReceivableError"></div>' +
          '<button class="btn primary full" onclick="receive33(\'' + esc(r.id) + '\')">✓ Registrar recebimento no Neon</button>'
        : '<div class="card">✓ Cobrança quitada.</div>') +
      '<button class="btn full" onclick="openSheet(\'receivables\')">← Voltar</button></div>';
  };
  window.receive33 = async function (id) {
    var r = rows('receivables').find(function (x) { return String(x.id) === String(id); });
    var errBox = document.getElementById('edduReceivableError');
    var fail = function (msg) {
      if (errBox) errBox.innerHTML = '<div class="card" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">' + esc(msg) + '</div>';
      toast(msg);
    };
    if (!r || !isUuid(r.id)) return fail('Cobrança não encontrada no Neon.');
    var total = Number(r.total_amount != null ? r.total_amount : r.total || 0);
    var paid = Number(r.paid_amount != null ? r.paid_amount : r.paid || 0);
    var open = round2(total - paid);
    var amount = round2(Number(document.getElementById('edduReceivableAmount')?.value || open));
    if (!(amount > 0) || amount > open + 0.005) return fail('Informe um valor válido até o saldo (' + money(open) + ').');
    if (!window.EDDU_NEON_API) return fail('Neon indisponível nesta sessão. Entre novamente e tente de novo.');
    try {
      var newPaid = round2(paid + amount);
      await window.EDDU_NEON_API.update('receivables', r.id, {
        paid_amount: newPaid,
        status: newPaid >= total - 0.005 ? 'Recebido' : 'Parcial'
      });
      try {
        await window.EDDU_NEON_API.insert('financial_transactions', {
          type: 'receivable', direction: 'in', client_id: r.client_id || null,
          command_id: r.command_id || null,
          description: 'Recebimento de cobrança — ' + receivableClient(r),
          amount: amount, status: 'paid', category: 'receivable',
          paid_at: new Date().toISOString(),
          metadata: { kind: 'receivable_payment', receivable_id: r.id }
        });
      } catch (txError) {
        toast('Recebimento gravado, mas o lançamento no Financeiro falhou: ' + String(txError?.message || txError));
      }
      toast('✓ Recebimento registrado no Neon');
      try { await window.EDDU_NEON_SYNC?.(); } catch (_) {}
      if (typeof window.openSheet === 'function') window.openSheet('receivables');
    } catch (error) {
      fail('Não foi possível registrar o recebimento: ' + String(error?.message || error));
    }
  };
  views.installments33 = function () {
    var installments = rows('receivableInstallments').filter(function (i) { return isUuid(i.id); })
      .slice().sort(function (a, b) { return String(a.due_at || '').localeCompare(String(b.due_at || '')); });
    var byReceivable = {};
    rows('receivables').forEach(function (r) { byReceivable[String(r.id)] = r; });
    return '<div class="masterFinance"><h2>Parcelas de clientes</h2>' +
      '<p class="sub">Parcelas reais gravadas no Neon, vinculadas à cobrança e à cliente.</p>' +
      syncWarning() + truncationWarning() +
      '<div class="list">' + (installments.length ? installments.map(function (i) {
        var r = byReceivable[String(i.receivable_id)] || {};
        return '<div class="item"><div><b>' + esc(receivableClient(r)) + '</b>' +
          '<div class="muted">' + esc(r.description || 'Cobrança') + ' · parcela ' + esc(i.installment_no) +
          ' · venc. ' + esc(String(i.due_at || '').slice(0, 10)) + '</div></div>' +
          '<div style="text-align:right"><b>' + money(i.amount) + '</b><br>' + esc(i.status || '') + '</div></div>';
      }).join('') : '<div class="card">Nenhuma parcela registrada. Parcelamentos criados em Contas a receber aparecem aqui.</div>') + '</div>' +
      '<button class="btn full" onclick="openSheet(\'receivables\')">← Contas a receber</button></div>';
  };
  window.notifyInstallment33 = function () {
    toast('Aviso de parcela: envie pelo WhatsApp da cliente a partir da ficha dela — nenhum aviso é fingido aqui.');
  };

  /* ---------- Catálogo real (services UUID) ---------- */
  function realServices() {
    return rows('services').filter(function (s) { return isUuid(s.id); });
  }
  function syncLegacyCatalog() {
    var services = realServices().filter(function (s) { return s.active !== false; });
    window.EDDU_SERVICES = services.map(function (s) {
      return {
        id: s.id, name: s.name,
        base: Number(s.price_base != null ? s.price_base : s.price || 0),
        long: Number(s.price_long != null ? s.price_long : (s.price_base != null ? s.price_base : s.price || 0)),
        cost: Number(s.service_cost || 0), active: s.active !== false,
        duration: Number(s.duration_minutes || 60)
      };
    });
    return window.EDDU_SERVICES;
  }
  window.addEventListener('eddu-neon-sync-complete', function () { syncLegacyCatalog(); });
  views.serviceCatalog = function () {
    syncLegacyCatalog();
    var list = realServices().filter(function (s) { return s.active !== false; });
    var archived = realServices().filter(function (s) { return s.active === false; });
    return '<div class="masterFinance v16-catalog"><h2>Catálogo de serviços</h2>' +
      '<p class="sub">Serviços reais do Neon — a mesma fonte da Agenda e das Comandas. <b>Curto/Médio</b> usa o preço base; <b>Longo</b> usa o preço longo. Custo é interno.</p>' +
      syncWarning() + truncationWarning() +
      '<div class="metric-grid">' + metric('Serviços ativos', String(list.length)) +
      metric('Arquivados', String(archived.length), 'good') + '</div>' +
      '<div class="list">' + (list.length ? list.map(function (s) {
        var base = Number(s.price_base != null ? s.price_base : s.price || 0);
        var longPrice = Number(s.price_long != null ? s.price_long : base);
        return '<div class="item" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;min-width:0"><div style="flex:1 1 180px;min-width:0"><b>' + esc(s.name) + '</b>' +
          '<div class="muted">Base/Curto-Médio: ' + money(base) + ' · Longo: ' + money(longPrice) +
          ' · ' + Number(s.duration_minutes || 60) + ' min</div></div>' +
          '<div style="text-align:right;flex:0 0 auto"><b style="white-space:nowrap">' + money(base) + '</b><br>' +
          '<button class="btn" style="margin-top:6px;min-height:42px;min-width:96px" onclick="v16EditService(\'' + esc(s.id) + '\')">Editar</button></div></div>';
      }).join('') : '<div class="card"><b>Nenhum serviço cadastrado no Neon.</b><p class="note">Crie o primeiro serviço abaixo — nenhuma tabela fixa é exibida.</p></div>') + '</div>' +
      '<div class="actions"><button class="btn primary" onclick="v16NewService()">＋ Criar novo serviço</button>' +
      '<button class="btn" onclick="openSheet(\'settings\')">← Configurações</button></div></div>';
  };
  function serviceForm(service) {
    var s = service || {};
    return '<div class="masterFinance"><h2>' + (service ? 'Editar serviço' : 'Novo serviço') + '</h2>' +
      '<p class="sub">Gravado direto no Neon. O custo permanece interno e alimenta o CPV.</p>' +
      '<div class="formgrid"><div class="wide"><label>Nome</label><input id="v16Name" value="' + esc(s.name || '') + '" placeholder="Ex.: Terapia Premium"></div>' +
      '<div><label>Preço base · Curto/Médio</label><input id="v16Base" type="number" min="0" step="0.01" value="' + (s.price_base != null ? s.price_base : (s.price != null ? s.price : '')) + '"></div>' +
      '<div><label>Preço Longo</label><input id="v16Long" type="number" min="0" step="0.01" value="' + (s.price_long != null ? s.price_long : '') + '"></div>' +
      '<div><label>Custo interno</label><input id="v16Cost" type="number" min="0" step="0.01" value="' + (s.service_cost != null ? s.service_cost : '') + '"></div>' +
      '<div><label>Duração (min)</label><input id="v16Duration" type="number" min="5" step="5" value="' + Number(s.duration_minutes || 60) + '"></div></div>' +
      '<div id="v16Error"></div>' +
      '<button class="btn primary full" onclick="' + (service ? 'v16SaveEditService(\'' + esc(s.id) + '\')' : 'v16SaveNewService()') + '">✓ Salvar serviço no Neon</button>' +
      (service ? '<button class="btn full" onclick="v16ArchiveService(\'' + esc(s.id) + '\')">Arquivar serviço</button>' : '') +
      '<button class="btn full" onclick="openSheet(\'serviceCatalog\')">Cancelar</button></div>';
  }
  window.v16NewService = function () {
    views.serviceCatalogForm = function () { return serviceForm(null); };
    if (typeof window.openSheet === 'function') window.openSheet('serviceCatalogForm');
  };
  window.v16EditService = function (id) {
    var service = realServices().find(function (s) { return String(s.id) === String(id); });
    if (!service) return toast('Serviço não encontrado no Neon. Recarregue o catálogo.');
    views.serviceCatalogForm = function () { return serviceForm(service); };
    if (typeof window.openSheet === 'function') window.openSheet('serviceCatalogForm');
  };
  function servicePayload() {
    var name = String(document.getElementById('v16Name')?.value || '').trim();
    var base = Number(document.getElementById('v16Base')?.value);
    var longPrice = Number(document.getElementById('v16Long')?.value);
    var cost = Number(document.getElementById('v16Cost')?.value || 0);
    var duration = Number(document.getElementById('v16Duration')?.value || 60);
    if (!name) throw new Error('Informe o nome do serviço.');
    if (!(base >= 0) || !(longPrice >= 0) || !(cost >= 0)) throw new Error('Informe valores válidos.');
    return {
      name: name, price: base, price_base: base,
      price_long: longPrice > 0 ? longPrice : base,
      service_cost: cost, duration_minutes: duration > 0 ? duration : 60, active: true
    };
  }
  function serviceFail(msg) {
    var errBox = document.getElementById('v16Error');
    if (errBox) errBox.innerHTML = '<div class="card" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">' + esc(msg) + '</div>';
    toast(msg);
  }
  window.v16SaveNewService = async function () {
    try {
      if (!window.EDDU_NEON_API) throw new Error('Neon indisponível nesta sessão. Entre novamente e tente de novo.');
      await window.EDDU_NEON_API.insert('services', servicePayload());
      toast('✓ Serviço criado no Neon');
      try { await window.EDDU_NEON_SYNC?.(); } catch (_) {}
      syncLegacyCatalog();
      if (typeof window.openSheet === 'function') window.openSheet('serviceCatalog');
    } catch (error) {
      var msg = String(error?.message || error);
      serviceFail(msg.includes('SERVICE_ALREADY_EXISTS')
        ? 'Já existe serviço ativo com esse nome no catálogo do Neon. Edite o existente em vez de duplicar.'
        : msg);
    }
  };
  window.v16SaveEditService = async function (id) {
    try {
      if (!isUuid(id)) throw new Error('Serviço sem registro real no Neon.');
      if (!window.EDDU_NEON_API) throw new Error('Neon indisponível nesta sessão. Entre novamente e tente de novo.');
      await window.EDDU_NEON_API.update('services', id, servicePayload());
      toast('✓ Serviço atualizado no Neon');
      try { await window.EDDU_NEON_SYNC?.(); } catch (_) {}
      syncLegacyCatalog();
      if (typeof window.openSheet === 'function') window.openSheet('serviceCatalog');
    } catch (error) { serviceFail(String(error?.message || error)); }
  };
  window.v16ArchiveService = async function (id) {
    try {
      if (!isUuid(id) || !window.EDDU_NEON_API) throw new Error('Serviço sem registro real no Neon.');
      await window.EDDU_NEON_API.update('services', id, { active: false });
      toast('✓ Serviço arquivado. Não aparecerá em novos lançamentos.');
      try { await window.EDDU_NEON_SYNC?.(); } catch (_) {}
      syncLegacyCatalog();
      if (typeof window.openSheet === 'function') window.openSheet('serviceCatalog');
    } catch (error) { serviceFail(String(error?.message || error)); }
  };
  window.v16SyncServiceCatalog = async function () {
    try { await window.EDDU_NEON_SYNC?.(); } catch (_) {}
    syncLegacyCatalog();
    if (typeof window.render === 'function') window.render('serviceCatalog');
  };

  /* ---------- PIN financeiro: fonte única, sem exibir o padrão ---------- */
  var FINANCE_ROUTES = new Set(window.__EDDU_FINANCE_ROUTES || [
    'finance', 'financialReports33', 'dre33', 'reconciliation33', 'financialReconciliation',
    'reports', 'performance', 'payables', 'payableNew', 'payablePayment', 'payableDetails',
    'receivables', 'newReceivable33', 'installments33', 'newPayable33', 'ocrConfirm33',
    'recurringPayable33', 'cardInvoice33', 'cardInvoices', 'commissionsFinance',
    'commissionsFinanceV14', 'commissionPaymentV14', 'openFinance', 'gatewaySettings',
    'bankReconciliation'
  ]);
  var PIN_KEY = 'eddu_finance_pin_v1';
  var PIN_TS = 'eddu_finance_pin_timestamp';
  function pinToday() {
    try {
      var ts = Number(localStorage.getItem(PIN_TS) || 0);
      return !!ts && new Date(ts).toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);
    } catch (_) { return false; }
  }
  views.financePinGate = function () {
    var stillDefault = false;
    try { stillDefault = localStorage.getItem(PIN_KEY) === '1234'; } catch (_) {}
    return '<div class="masterFinance"><h2>PIN Financeiro</h2>' +
      '<p class="sub">Acesso protegido apenas para as telas financeiras (Financeiro, relatórios, contas, comissões, conciliação e desempenho). Agenda e Comandas não pedem PIN.</p>' +
      '<div class="v9-pin-box">' +
      (stillDefault
        ? '<div class="card"><b>PIN ainda é o inicial.</b><p class="v9-note">Troque o PIN em Configurações → PIN Financeiro para proteger de verdade.</p></div>'
        : '') +
      '<input id="edduFinPinInput" inputmode="numeric" maxlength="6" type="password" placeholder="Digite o PIN" autocomplete="off">' +
      '<div id="edduFinPinError"></div>' +
      '<button class="btn primary full" onclick="edduFinSubmitPin()">Entrar</button>' +
      '<button class="btn full" onclick="closeSheet()">Cancelar</button></div></div>';
  };
  window.edduFinSubmitPin = function () {
    var value = String(document.getElementById('edduFinPinInput')?.value || '').trim();
    var errBox = document.getElementById('edduFinPinError');
    var fail = function (msg) {
      if (errBox) errBox.innerHTML = '<div class="card" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">' + esc(msg) + '</div>';
      toast(msg);
    };
    if (!/^\d{4,6}$/.test(value)) return fail('Informe um PIN de 4 a 6 dígitos.');
    var saved = null;
    try { saved = localStorage.getItem(PIN_KEY); } catch (_) {}
    if (!saved) return fail('PIN financeiro ainda não configurado neste aparelho. Defina em Configurações → PIN Financeiro.');
    if (value !== saved) return fail('PIN incorreto.');
    try { localStorage.setItem(PIN_TS, String(Date.now())); } catch (_) {}
    var target = window.__EDDU_FIN_PENDING_ROUTE || 'finance';
    window.__EDDU_FIN_PENDING_ROUTE = null;
    toast('PIN aceito para o dia');
    setTimeout(function () {
      if (typeof window.openSheet === 'function') window.openSheet(target);
    }, 80);
  };
  function showPinGate(route) {
    window.__EDDU_FIN_PENDING_ROUTE = route;
    window._v9PendingFinanceRoute = route;
    var view = document.getElementById('view');
    var shade = document.getElementById('shade');
    if (view && shade) {
      view.innerHTML = views.financePinGate();
      document.body.classList.add('sheet-open');
      shade.classList.add('show');
      shade.style.display = 'flex';
      shade.style.visibility = 'visible';
      shade.style.opacity = '1';
      return true;
    }
    return false;
  }
  var previousOpenSheet = window.openSheet;
  if (typeof previousOpenSheet === 'function' && !previousOpenSheet.__edduVarreduraFin) {
    var wrappedOpen = function (route) {
      if (FINANCE_ROUTES.has(route)) {
        window.__EDDU_FIN_ROUTE = route;
        if (!pinToday() && showPinGate(route)) return;
      }
      return previousOpenSheet.apply(this, arguments);
    };
    wrappedOpen.__edduVarreduraFin = true;
    window.openSheet = wrappedOpen;
  }
  var previousRender = window.render;
  if (typeof previousRender === 'function' && !previousRender.__edduVarreduraFin) {
    var wrappedRender = function (route) {
      if (FINANCE_ROUTES.has(route)) {
        window.__EDDU_FIN_ROUTE = route;
        if (!pinToday()) {
          window.__EDDU_FIN_PENDING_ROUTE = route;
          var view = document.getElementById('view');
          if (view) { view.innerHTML = views.financePinGate(); return; }
        }
      }
      return previousRender.apply(this, arguments);
    };
    wrappedRender.__edduVarreduraFin = true;
    window.render = wrappedRender;
  }

  window.__EDDU_VARREDURA_FIN = {
    computeMonth: computeMonth,
    commissionsByProfessional: commissionsByProfessional,
    FINANCE_ROUTES: Object.freeze([...FINANCE_ROUTES]),
    syncLegacyCatalog: syncLegacyCatalog
  };
  window.EDDU_VARREDURA_FINANCEIRO_READY = true;
})();
