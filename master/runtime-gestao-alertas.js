/* ED & DU — Gestão financeira em linguagem de salão + IA tratadora +
   central de alertas (pedido do Carlos, 21/12/2026 20:20).
   Camada aditiva sobre o master travado (nunca edita master/index.html),
   carregada por último:
   - Financeiro vira gestão simples: quanto entrou, quanto saiu, quanto
     sobra, o que vence, o que têm para te pagar, meta única (mês
     anterior real + 10%; sem mês anterior, sem meta inventada — o
     mesmo critério no cockpit e aqui), reserva sugerida sobre a sobra
     real, onde o dinheiro está vazando e próximos passos concretos —
     tudo dos dados reais do Neon, sem número inventado e sem promessa
     de ganho. Termo técnico só aparece traduzido, com explicação ao
     toque.
   - Comanda fechada aguardando pagamento gera a cobrança (conta a
     receber) sozinha no Neon; comanda paga fecha essa cobrança sozinha.
     Comanda ainda aberta aparece como "a receber em andamento" sem
     lançar cobrança duplicada.
   - IA tratadora: varredura dos dados reais gera pendências
     priorizadas que dependem do Carlos (aprovações, contas, comandas,
     cliente sem retorno, estoque, fatura, termo, Aura/análise), cada
     uma com um toque para a tela certa.
   - Alertas: sino do cockpit conta só o que depende dele; central de
     alertas com visto/resolvido persistido neste aparelho; notificação
     no celular/computador só com permissão dele (botão claro), só em
     horário de gente acordada (7h–21h), nunca repetindo o já visto.
     LIMITE HONESTO: sem servidor de push (chaves VAPID + envio), o
     alerta chega com o app aberto ou instalado em segundo plano
     recente; com o app totalmente fechado por muito tempo, ele aparece
     ao abrir. A tela diz isso com todas as letras. */
(function () {
  'use strict';
  var views = window.views || (window.views = {});
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0); };
  var num = function (v) { var n = Number(v); return Number.isFinite(n) ? n : 0; };
  var round2 = function (v) { return Math.round(num(v) * 100) / 100; };
  var arr = function (v) { return Array.isArray(v) ? v : []; };
  var data = function () { return window.data || {}; };
  var toast = function (m) { try { if (typeof window.toast === 'function') window.toast(m); } catch (_) {} };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var dayKey = function (v) {
    if (!v) return '';
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s.slice(0, 10)) && s.length <= 10) return s.slice(0, 10);
    var d = new Date(s);
    if (isNaN(d)) return s.slice(0, 10);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  var todayKey = function (now) { return dayKey(now || new Date()); };
  var addDays = function (key, days) {
    var p = String(key).split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2] + days);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  var daysBetween = function (a, b) {
    var pa = String(a).split('-').map(Number), pb = String(b).split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 864e5);
  };
  var fmtDay = function (key) {
    var p = String(key || '').split('-');
    return p.length === 3 ? p[2] + '/' + p[1] : String(key || '');
  };
  var PAID = ['paid', 'received', 'confirmed', 'settled', 'pago', 'paga', 'recebido'];
  var isPaid = function (s) { return PAID.indexOf(String(s || '').toLowerCase()) >= 0; };
  var isUuid = function (id) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id || '')); };
  var clientName = function (d, id) {
    var c = arr(d.clients).filter(function (x) { return String(x.id) === String(id); })[0];
    return c ? (c.name || 'Cliente') : 'Cliente';
  };

  /* ================= núcleo puro (testado em smoke) ================= */

  /* Meta ÚNICA do salão: mês anterior real + 10%, critério pago.
     Sem venda real no mês anterior: meta null — nenhum R$ 7.000
     inventado, no cockpit e no Financeiro o mesmo critério. */
  function metaUnica(prevSales, monthSales) {
    if (!(num(prevSales) > 0)) return { meta: null, pct: null, prevSales: round2(prevSales), monthSales: round2(monthSales) };
    var meta = Math.round(num(prevSales) * 1.10);
    return { meta: meta, pct: Math.min(100, Math.round(num(monthSales) / meta * 100)), prevSales: round2(prevSales), monthSales: round2(monthSales) };
  }

  function paidSalesInMonth(d, monthKey) {
    return round2(arr(d.commands).filter(function (c) {
      return String(c.status || '').toLowerCase() === 'paid' && String(c.discount_reason || '').indexOf('historico') < 0 &&
        dayKey(c.closed_at || c.paid_at || c.updated_at || c.created_at).slice(0, 7) === monthKey;
    }).reduce(function (s, c) { return s + num(c.total != null ? c.total : c.net_amount); }, 0));
  }

  function computeGestao(d, now) {
    d = d || {}; now = now || new Date();
    var today = todayKey(now);
    var month = today.slice(0, 7);
    var prevMonth = addDays(month + '-01', -1).slice(0, 7);
    var inMonth = function (v) { return dayKey(v).slice(0, 7) === month; };

    var isHistorical = function (p) { return (p.metadata && p.metadata.kind === 'historical_consolidated') || p.gateway === 'historico' || String(p.idempotency_key || '').indexOf('historical-command:') === 0; };
    var historicalPaid = arr(d.payments).filter(function (p) { return isPaid(p.status) && isHistorical(p); });
    var historicoTotal = round2(historicalPaid.reduce(function (s, p) { return s + num(p.amount); }, 0));
    var paymentsPaid = arr(d.payments).filter(function (p) {
      return isPaid(p.status) && !isHistorical(p) && inMonth(p.paid_at || p.updated_at || p.created_at);
    });
    var entrou = round2(paymentsPaid.reduce(function (s, p) {
      var settled = p.metadata && p.metadata.manualConfirmation && p.metadata.manualConfirmation.settledAmount;
      return s + num(settled != null ? settled : p.amount);
    }, 0));
    var taxas = round2(paymentsPaid.reduce(function (s, p) { return s + num(p.fee_amount); }, 0));
    var taxasConhecidas = paymentsPaid.some(function (p) { return p.fee_amount != null && num(p.fee_amount) > 0; });

    var txOut = arr(d.financialTransactions).filter(function (t) {
      return t.direction === 'out' && t.type !== 'bank_statement' &&
        !(t.metadata && t.metadata.kind === 'balance') &&
        isPaid(t.status) && inMonth(t.paid_at || t.due_date || t.created_at);
    });
    var saiu = round2(txOut.reduce(function (s, t) { return s + num(t.amount); }, 0));
    var sobra = round2(entrou - saiu);

    var commandsPaid = arr(d.commands).filter(function (c) {
      return String(c.status || '').toLowerCase() === 'paid' &&
        String(c.discount_reason || '').indexOf('historico') < 0 &&
        inMonth(c.closed_at || c.paid_at || c.updated_at || c.created_at);
    });
    var vendas = round2(commandsPaid.reduce(function (s, c) { return s + num(c.total != null ? c.total : c.net_amount); }, 0));
    var descontos = round2(commandsPaid.reduce(function (s, c) { return s + num(c.discount != null ? c.discount : c.discount_amount); }, 0));
    var paidIds = {};
    commandsPaid.forEach(function (c) { paidIds[String(c.id)] = true; });
    var custoProdutos = round2(arr(d.commandItems).filter(function (i) { return paidIds[String(i.command_id)]; })
      .reduce(function (s, i) { return s + num(i.unit_cost || i.cost) * num(i.quantity || i.qty || 1); }, 0));
    var comissoesPagas = round2(arr(d.commissions).filter(function (c) {
      return dayKey(c.created_at).slice(0, 7) === month;
    }).reduce(function (s, c) { return s + num(c.paid_amount); }, 0));

    var payablesOpen = arr(d.payables).filter(function (p) {
      var m = p.metadata || {};
      /* Previsão/a confirmar/projeção não é conta vencida: alerta só
         para obrigação de verdade (Contas a Pagar REAL, 23/12/2026). */
      if (m.kind === 'fixed_bill' && m.confirmation_state !== 'valor_confirmado') return false;
      if (m.confirmation_state === 'a_confirmar' || m.projected === true ||
          m.kind === 'installment_projection') return false;
      return String(p.status || '') !== 'Cancelada' && String(p.status || '') !== 'Paga' &&
        num(p.amount) - num(p.paid_amount) > 0.005;
    }).map(function (p) {
      return { id: p.id, description: p.description || p.desc || 'Conta', due: dayKey(p.due_at || p.due),
        amount: num(p.amount), metadata: p.metadata || {},
        open: round2(num(p.amount) - num(p.paid_amount)) };
    }).sort(function (a, b) { return String(a.due).localeCompare(String(b.due)); });
    var vencidas = payablesOpen.filter(function (p) { return p.due && p.due < today; });
    var vencendo7 = payablesOpen.filter(function (p) { return p.due && p.due >= today && p.due <= addDays(today, 7); });

    var receivablesOpen = arr(d.receivables).filter(function (r) {
      return isUuid(r.id) && String(r.status || '') !== 'Cancelada' &&
        num(r.total_amount != null ? r.total_amount : r.total) - num(r.paid_amount != null ? r.paid_amount : r.paid) > 0.005;
    });
    var aReceberCobrado = round2(receivablesOpen.reduce(function (s, r) {
      return s + num(r.total_amount != null ? r.total_amount : r.total) - num(r.paid_amount != null ? r.paid_amount : r.paid);
    }, 0));
    var comandasAguardando = arr(d.commands).filter(function (c) {
      return ['awaiting_payment', 'payment_pending'].indexOf(String(c.status || '').toLowerCase()) >= 0;
    });
    var comandasAbertas = arr(d.commands).filter(function (c) {
      return String(c.status || '').toLowerCase() === 'open';
    });
    var aReceberAndamento = round2(comandasAbertas.reduce(function (s, c) { return s + num(c.total != null ? c.total : c.subtotal); }, 0));

    var meta = metaUnica(paidSalesInMonth(d, prevMonth), vendas);
    /* Reserva: separar uma parte da sobra real. 20% quando sobra;
       se não sobrou, a sugestão é honesta: primeiro fechar o mês no
       positivo. Sem sobra, nenhum valor é inventado. */
    var reserva = sobra > 0
      ? { pct: 20, valor: round2(sobra * 0.20), texto: 'Separar ' + money(round2(sobra * 0.20)) + ' (20% do que sobrou até agora) numa conta separada do salão.' }
      : { pct: 0, valor: 0, texto: 'Este mês ainda não sobrou para guardar. Primeiro passo: fechar o mês no positivo; a reserva nasce da sobra.' };

    return {
      today: today, month: month, entrou: entrou, saiu: saiu, sobra: sobra, historicoTotal: historicoTotal,
      vendas: vendas, descontos: descontos, atendimentosPagos: commandsPaid.length,
      custoProdutos: custoProdutos, comissoesPagas: comissoesPagas,
      custoAtendimento: round2(custoProdutos + comissoesPagas),
      taxas: taxas, taxasConhecidas: taxasConhecidas,
      payablesOpen: payablesOpen, vencidas: vencidas, vencendo7: vencendo7,
      vencidasTotal: round2(vencidas.reduce(function (s, p) { return s + p.open; }, 0)),
      vencendo7Total: round2(vencendo7.reduce(function (s, p) { return s + p.open; }, 0)),
      aReceberCobrado: aReceberCobrado, receivablesOpenCount: receivablesOpen.length,
      comandasAguardando: comandasAguardando, comandasAbertas: comandasAbertas,
      aReceberAndamento: aReceberAndamento,
      meta: meta, reserva: reserva
    };
  }

  /* Onde está vazando: só vazamento com dado real por trás. */
  function vazamentos(d, g, now) {
    var out = [];
    if (g.taxasConhecidas && g.taxas > 0) {
      out.push({ titulo: 'Taxas de cartão/link', valor: g.taxas,
        texto: 'Foi o que os bancos ficaram das vendas pagas do mês. Pix no Nubank é 0% — oferecer Pix primeiro guarda esse valor no salão.' });
    }
    if (g.descontos > 0) {
      out.push({ titulo: 'Descontos dados', valor: g.descontos,
        texto: 'Desconto nas comandas pagas do mês. Desconto bom é o que traz a cliente de volta; desconto por hábito é dinheiro que sai sem voltar.' });
    }
    var antigas = g.comandasAbertas.concat(g.comandasAguardando).filter(function (c) {
      var created = dayKey(c.created_at || c.updated_at);
      return created && daysBetween(created, g.today) >= 2;
    });
    if (antigas.length) {
      out.push({ titulo: 'Comandas paradas há 2 dias ou mais', valor: round2(antigas.reduce(function (s, c) { return s + num(c.total != null ? c.total : c.subtotal); }, 0)),
        texto: antigas.length + ' comanda(s) aberta(s)/aguardando pagamento parada(s). Serviço feito e não cobrado é o vazamento mais caro: fechar e cobrar resolve.' });
    }
    if (g.vencidas.length) {
      out.push({ titulo: 'Contas vencidas', valor: g.vencidasTotal,
        texto: g.vencidas.length + ' conta(s) vencida(s) — conta vencida costuma virar juros e multa. Pagar ou renegociar corta esse custo.' });
    }
    if (g.custoProdutos === 0 && g.atendimentosPagos > 0) {
      out.push({ titulo: 'Custo dos produtos não cadastrado', valor: null,
        texto: 'Houve atendimento pago, mas o custo dos produtos usados está zerado: sem custo no catálogo, não dá para saber quanto cada serviço realmente deixa. Cadastrar o custo mostra o lucro de verdade.' });
    }
    return out;
  }

  /* Próximos passos para enriquecer: ação concreta, dado real, sem
     promessa de ganho. */
  function proximosPassos(d, g, now) {
    now = now || new Date();
    var steps = [];
    var ticket = g.atendimentosPagos > 0 ? round2(g.vendas / g.atendimentosPagos) : null;
    if (ticket) {
      steps.push({ titulo: 'Ticket médio de ' + money(ticket),
        texto: 'É o valor médio de cada atendimento pago do mês (' + g.atendimentosPagos + ' atendimento(s)). Subir o ticket com combo (serviço + tratamento + home care) enriquece sem precisar de cliente nova.',
        rota: 'serviceCatalog', acao: 'Ver preços e combos' });
    } else {
      steps.push({ titulo: 'Ainda sem venda paga neste mês',
        texto: 'Quando a primeira comanda for paga, aqui aparece o ticket médio e os passos passam a usar os seus números reais.',
        rota: 'agenda', acao: 'Abrir a agenda' });
    }
    var sumidas = clientesSemRetorno(d, now);
    if (sumidas.length) {
      steps.push({ titulo: sumidas.length + ' cliente(s) sem voltar há 60 dias ou mais',
        texto: 'Trazer de volta quem já conhece o salão custa menos que atrair cliente nova. Comece por: ' +
          sumidas.slice(0, 3).map(function (c) { return c.name; }).join(', ') + '.',
        rota: 'clients', acao: 'Ver clientes' });
    }
    var proximos7 = arr(d.appointments).filter(function (a) {
      var k = dayKey(a.starts_at || a.date);
      return k >= g.today && k <= addDays(g.today, 7) && !/cancel|no_show/i.test(String(a.status || ''));
    }).length;
    steps.push({ titulo: proximos7 + ' atendimento(s) marcados nos próximos 7 dias',
      texto: proximos7 < 6
        ? 'Agenda com espaço livre é dinheiro parado: oferecer os encaixes para as clientes sem retorno preenche a semana sem custo novo.'
        : 'Semana bem ocupada: proteja os horários com a aprovação e o descanso entre clientes, e ofereça combo para quem já vem.',
      rota: 'agenda', acao: 'Abrir a agenda' });
    if (g.aReceberCobrado > 0) {
      steps.push({ titulo: money(g.aReceberCobrado) + ' para receber de clientes',
        texto: 'É venda já feita esperando entrar. Cobrar com carinho pelo WhatsApp transforma esse valor em caixa.',
        rota: 'receivables', acao: 'Ver quem deve' });
    }
    if (g.reserva.valor > 0) {
      steps.push({ titulo: 'Guardar a reserva do mês: ' + money(g.reserva.valor),
        texto: g.reserva.texto + ' Reserva é o que transforma mês bom em patrimônio, e protege o salão num mês fraco.',
        rota: 'finance', acao: 'Ver a gestão do mês' });
    }
    return steps;
  }

  function clientesSemRetorno(d, now) {
    var today = todayKey(now || new Date());
    var lastVisit = {};
    arr(d.appointments).forEach(function (a) {
      if (!a.client_id || /cancel|no_show/i.test(String(a.status || ''))) return;
      var k = dayKey(a.starts_at || a.date);
      if (k && k <= today && (!lastVisit[a.client_id] || k > lastVisit[a.client_id])) lastVisit[a.client_id] = k;
    });
    return arr(d.clients).filter(function (c) { return c.active !== false && lastVisit[c.id]; })
      .map(function (c) { return { id: c.id, name: c.name || 'Cliente', last: lastVisit[c.id], days: daysBetween(lastVisit[c.id], today) }; })
      .filter(function (c) { return c.days >= 60; })
      .sort(function (a, b) { return b.days - a.days; });
  }

  /* ================= IA tratadora: pendências priorizadas =================
     Só entra o que depende de uma decisão/ação do Carlos. Prioridade
     1 = hoje, 2 = esta semana, 3 = quando der. Cada pendência tem id
     estável (para visto/resolvido não repetir) e rota de um toque. */
  function pendencias(d, now) {
    d = d || {}; now = now || new Date();
    var today = todayKey(now);
    var g = computeGestao(d, now);
    var out = [];
    var push = function (p) { out.push(p); };

    var aprovacoes = arr(d.appointments).filter(function (a) {
      var st = String(a.status || '').toLowerCase();
      if (['requested', 'pendente', 'pending', 'aguardando'].indexOf(st) < 0) return false;
      var k = dayKey(a.starts_at || a.date);
      return !k || k >= addDays(today, -1);
    });
    if (aprovacoes.length) {
      push({ id: 'aprovacoes-' + aprovacoes.map(function (a) { return a.id; }).sort().join('.').slice(0, 80),
        prioridade: 1, tipo: 'agenda', titulo: aprovacoes.length + ' pedido(s) de horário esperando sua aprovação',
        texto: 'A cliente só é confirmada depois que você aprova. Aprovar ou recusar libera a agenda.',
        rota: 'agendaAprovacoes', acao: 'Aprovar ou recusar' });
    }
    g.vencidas.forEach(function (p) {
      push({ id: 'conta-vencida-' + p.id + '-' + p.due, prioridade: 1, tipo: 'conta',
        titulo: 'Conta vencida: ' + p.description, texto: 'Venceu em ' + fmtDay(p.due) + ' e continua em aberto.',
        rota: 'payables', acao: 'Ver contas a pagar' });
    });
    g.vencendo7.forEach(function (p) {
      push({ id: 'conta-vencendo-' + p.id + '-' + p.due,
        prioridade: daysBetween(today, p.due) <= 2 ? 1 : 2, tipo: 'conta',
        titulo: 'Conta vencendo: ' + p.description,
        texto: p.due === today ? 'Vence hoje.' : 'Vence em ' + fmtDay(p.due) + '.',
        rota: 'payables', acao: 'Ver contas a pagar' });
    });

    /* Conta fixa variou do esperado (ex.: aluguel sem desconto,
       luz/água/Vivo mais caro): alerta para decisão do Carlos. */
    g.payablesOpen.filter(function (p) {
      var exp = p.metadata && num(p.metadata.expected_amount);
      return p.metadata && p.metadata.kind === 'fixed_bill' && exp > 0 && Math.abs(p.amount - exp) > Math.max(1, exp * 0.02);
    }).forEach(function (p) {
      push({ id: 'fixa-variou-' + p.id + '-' + p.amount, prioridade: 2, tipo: 'conta-fixa',
        titulo: 'Conta fixa variou: ' + p.description,
        texto: 'Esperado ' + money(num(p.metadata.expected_amount)) + ', veio ' + money(p.amount) + '. Confira se é desconto/benfeitoria, reajuste ou erro antes de pagar.',
        rota: 'payables', acao: 'Ver contas a pagar' });
    });
    g.comandasAguardando.forEach(function (c) {
      push({ id: 'comanda-aguardando-' + c.id, prioridade: 1, tipo: 'comanda',
        titulo: 'Comanda de ' + clientName(d, c.client_id) + ' aguardando pagamento',
        texto: 'Serviço fechado e ainda não pago (' + money(c.total) + '). A cobrança já foi lançada sozinha em "quem deve para o salão".',
        rota: 'receivables', acao: 'Ver cobrança' });
    });
    g.comandasAbertas.filter(function (c) {
      var created = dayKey(c.created_at || c.updated_at);
      return created && daysBetween(created, today) >= 1;
    }).forEach(function (c) {
      push({ id: 'comanda-aberta-' + c.id + '-' + dayKey(c.created_at || c.updated_at), prioridade: 2, tipo: 'comanda',
        titulo: 'Comanda de ' + clientName(d, c.client_id) + ' aberta desde ' + fmtDay(dayKey(c.created_at || c.updated_at)),
        texto: 'Se o atendimento já terminou, fechar a comanda transforma o serviço em dinheiro a receber.',
        rota: '__commands', acao: 'Abrir comandas' });
    });
    arr(d.cardInvoices).forEach(function (inv) {
      var div = num(inv.metadata && inv.metadata.divergence);
      if (Math.abs(div) > 0.01 && String(inv.status || '') !== 'Cancelada') {
        push({ id: 'fatura-divergente-' + inv.id, prioridade: 1, tipo: 'fatura',
          titulo: 'Fatura ' + (inv.card_name || 'de cartão') + ' com soma divergente',
          texto: 'A soma dos lançamentos difere do total em ' + money(div) + '. Corrigir antes de lançar evita pagar errado.',
          rota: 'cardInvoices', acao: 'Abrir faturas' });
      }
    });
    var estoqueBaixo = arr(d.products).filter(function (p) {
      if (!p || p.active === false) return false;
      var stock = num(p.stock), min = num(p.minimum_stock);
      return stock <= 0 || (min > 0 && stock <= min);
    });
    if (estoqueBaixo.length) {
      push({ id: 'estoque-' + estoqueBaixo.map(function (p) { return p.id; }).sort().join('.').slice(0, 80),
        prioridade: 2, tipo: 'estoque',
        titulo: estoqueBaixo.length + ' produto(s) precisando de reposição',
        texto: estoqueBaixo.slice(0, 4).map(function (p) { return (p.name || 'Produto') + ' (' + num(p.stock) + ' un.)'; }).join(' · '),
        rota: 'productsStock', acao: 'Ver estoque' });
    }
    var termosPendentes = arr(d.terms).filter(function (t) {
      var kind = t.payload && t.payload.kind;
      if (kind === 'home_care_guide') return false;
      return !t.signed_at && !(t.payload && t.payload.signature && t.payload.signature.signed_at) &&
        String(t.status || '').toLowerCase() !== 'cancelled';
    });
    if (termosPendentes.length) {
      push({ id: 'termos-' + termosPendentes.map(function (t) { return t.id; }).sort().join('.').slice(0, 80),
        prioridade: 2, tipo: 'termo',
        titulo: termosPendentes.length + ' termo(s) aguardando assinatura',
        texto: 'Termo assinado protege o salão antes de química. Confira de quem é e cobre com carinho.',
        rota: 'documents', acao: 'Ver documentos' });
    }
    /* Aura/análise: cliente com atendimento recente e anamnese sem
       análise registrada (ou sem anamnese) — a memória do fio fica
       incompleta e a Aura não fecha. */
    var anamnesePorCliente = {};
    arr(d.anamneses).forEach(function (a) {
      if (!a.client_id) return;
      var prev = anamnesePorCliente[a.client_id];
      if (!prev || String(a.created_at || '') > String(prev.created_at || '')) anamnesePorCliente[a.client_id] = a;
    });
    var recentes = {};
    arr(d.appointments).forEach(function (a) {
      var k = dayKey(a.starts_at || a.date);
      if (a.client_id && k && k <= today && daysBetween(k, today) <= 45 && !/cancel|no_show/i.test(String(a.status || ''))) {
        recentes[a.client_id] = true;
      }
    });
    var auraIncompleta = Object.keys(recentes).filter(function (clientId) {
      var an = anamnesePorCliente[clientId];
      return !an || !String(an.analysis || '').trim();
    });
    if (auraIncompleta.length) {
      push({ id: 'aura-' + auraIncompleta.sort().join('.').slice(0, 80), prioridade: 3, tipo: 'aura',
        titulo: auraIncompleta.length + ' cliente(s) com Aura/análise incompleta',
        texto: 'Atendimento recente sem análise registrada: ' +
          auraIncompleta.slice(0, 3).map(function (id) { return clientName(d, id); }).join(', ') +
          '. Registrar a análise completa a memória do fio.',
        rota: 'clients', acao: 'Abrir clientes' });
    }
    var sumidas = clientesSemRetorno(d, now);
    if (sumidas.length) {
      push({ id: 'sem-retorno-' + sumidas.slice(0, 5).map(function (c) { return c.id; }).join('.'),
        prioridade: 3, tipo: 'retorno',
        titulo: sumidas.length + ' cliente(s) sem voltar há 60 dias ou mais',
        texto: 'Quem está há mais tempo sem vir: ' + sumidas.slice(0, 3).map(function (c) {
          return c.name + ' (' + c.days + ' dias)';
        }).join(', ') + '. Um convite com encaixe na agenda traz de volta.',
        rota: 'clients', acao: 'Ver clientes' });
    }
    return out.sort(function (a, b) { return a.prioridade - b.prioridade || a.titulo.localeCompare(b.titulo, 'pt-BR'); });
  }

  /* ================= alertas: decisão pura =================
     Horário de gente acordada: 7h às 21h. Não repete visto/resolvido/
     já notificado. Só prioridade 1 e 2 vira notificação no aparelho;
     prioridade 3 espera na central (sem spam). */
  var QUIET_START = 21, QUIET_END = 7;
  function alertDecision(list, state, now) {
    now = now || new Date();
    state = state || {};
    var seen = state.seen || {}, resolved = state.resolved || {}, notified = state.notified || {};
    var hour = now.getHours();
    var quiet = hour >= QUIET_START || hour < QUIET_END;
    var active = arr(list).filter(function (p) { return !resolved[p.id]; });
    var toNotify = quiet ? [] : active.filter(function (p) {
      return p.prioridade <= 2 && !seen[p.id] && !notified[p.id];
    });
    return { quiet: quiet, badge: active.length, active: active, toNotify: toNotify };
  }

  var TERMS = {
    'Resultado do mês': 'É o que sobra depois de pagar produtos, comissões e contas. Antes chamavam de DRE — é a mesma conta, sem a sigla.',
    'Custo do atendimento': 'Produtos usados + comissão paga naquele atendimento. Antes chamavam de CPV.',
    'Quem deve para o salão': 'Cliente que já fez o serviço e ainda vai pagar (fiado, parcelado, comanda aguardando). Antes chamavam de contas a receber/recebíveis.',
    'Dinheiro entrando e saindo': 'O movimento do caixa no mês: o que entrou de verdade e o que saiu de verdade. Antes chamavam de fluxo de caixa.',
    'Meta do mês': 'Mês anterior real + 10%, contando só venda paga. Sem venda no mês anterior, não há meta inventada.',
    'Reserva': 'Parte da sobra guardada numa conta separada, para mês fraco e para crescer sem dívida.'
  };

  /* ================= estado dos alertas neste aparelho ================= */
  var ALERT_KEY = 'eddu_alertas_v1';
  function alertState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(ALERT_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return { seen: parsed.seen || {}, resolved: parsed.resolved || {}, notified: parsed.notified || {} };
    } catch (_) { return { seen: {}, resolved: {}, notified: {} }; }
  }
  function saveAlertState(state) {
    try { window.localStorage.setItem(ALERT_KEY, JSON.stringify(state)); } catch (_) {}
  }
  function isStaff() {
    return ['admin', 'owner', 'super_admin', 'administrator', 'professional', 'manager', 'receptionist', 'finance']
      .indexOf(String(window.__EDDU_USER_ROLE || '')) >= 0;
  }
  function currentPendencias() { return pendencias(data(), new Date()); }
  function badgeCount() { return alertDecision(currentPendencias(), alertState(), new Date()).badge; }

  var lastAutoError = '';
  function notifyPendencias() {
    if (!isStaff() || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    var state = alertState();
    var decision = alertDecision(currentPendencias(), state, new Date());
    if (!decision.toNotify.length) return;
    var batch = decision.toNotify.slice(0, 3);
    var extra = decision.toNotify.length - batch.length;
    var title = batch.length === 1 && !extra ? 'ED & DU — precisa de você' : 'ED & DU — ' + decision.toNotify.length + ' coisas precisam de você';
    var body = batch.map(function (p) { return p.titulo; }).join('\n') + (extra > 0 ? '\n…e mais ' + extra + ' na central de alertas.' : '');
    var show = function (registration) {
      var options = { body: body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'eddu-alertas', data: { route: 'alertasCentral' } };
      if (registration && registration.showNotification) return registration.showNotification(title, options);
      var n = new Notification(title, options);
      n.onclick = function () { window.focus(); if (window.openSheet) window.openSheet('alertasCentral'); };
      return Promise.resolve();
    };
    var done = function () {
      decision.toNotify.forEach(function (p) { state.notified[p.id] = Date.now(); });
      saveAlertState(state);
    };
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(show).then(done).catch(function () { show(null).then(done).catch(function () {}); });
    } else {
      show(null).then(done).catch(function () {});
    }
  }
  window.edduAtivarAlertas = function () {
    var box = document.getElementById('edduAlertasStatus');
    var say = function (msg, ok) {
      if (box) box.innerHTML = '<div class="card" role="status" style="border:1px solid ' + (ok ? '#9fd3ae;background:#eefaf1;color:#1c5c33' : '#e8cf9a;background:#fff8e6;color:#7a5200') + '">' + esc(msg) + '</div>';
      toast(msg);
    };
    if (typeof Notification === 'undefined') {
      return say('Este navegador não mostra notificações. A central de alertas dentro do app continua funcionando: o sino conta o que depende de você.', false);
    }
    if (Notification.permission === 'granted') {
      notifyPendencias();
      return say('Alertas já estão ativados neste aparelho. Você só recebe aviso do que depende de você, entre 7h e 21h, sem repetir o já visto.', true);
    }
    if (Notification.permission === 'denied') {
      return say('As notificações estão bloqueadas para este app nas configurações do aparelho/navegador. Libere lá e toque de novo — a central de alertas no sino continua valendo.', false);
    }
    Notification.requestPermission().then(function (permission) {
      if (permission === 'granted') {
        say('Pronto: alertas ativados neste aparelho. Só aviso do que depende de você, entre 7h e 21h, sem repetir.', true);
        notifyPendencias();
        if (window.render) window.render('alertasCentral');
      } else {
        say('Sem permissão, nenhum aviso chega fora do app. A central de alertas no sino continua contando o que depende de você.', false);
      }
    }).catch(function (error) {
      say('Não foi possível pedir a permissão: ' + String(error && error.message || error), false);
    });
  };
  window.edduAlertaResolver = function (id) {
    var state = alertState();
    state.resolved[id] = Date.now();
    saveAlertState(state);
    toast('Marcado como resolvido. Se voltar a acontecer, o alerta volta.');
    if (window.render) window.render('alertasCentral');
  };
  window.edduAlertaAbrir = function (rota) {
    if (rota === '__commands') {
      if (typeof window.EDDU_CONCEITO_OPEN_COMMANDS === 'function') return window.EDDU_CONCEITO_OPEN_COMMANDS();
      rota = 'agenda';
    }
    if (window.openSheet) window.openSheet(rota);
  };
  window.edduTermoExplicar = function (termo) {
    var box = document.getElementById('edduTermoBox');
    if (box) box.innerHTML = '<div class="card" role="status"><b>' + esc(termo) + '</b><p class="sub" style="margin:4px 0 0">' + esc(TERMS[termo] || '') + '</p></div>';
  };

  /* ===== comanda fechada aguardando pagamento gera a cobrança =====
     A gera B, B registra C: sem Carlos lançar nada. Comanda paga
     fecha a cobrança automática. Erro aparece na central, nunca some. */
  var autoBusy = false;
  async function autoReceivables() {
    if (autoBusy || !isStaff() || !window.EDDU_NEON_API) return;
    var d = data();
    var commands = arr(d.commands);
    var receivables = arr(d.receivables);
    var byCommand = {};
    receivables.forEach(function (r) { if (r.command_id) byCommand[String(r.command_id)] = r; });
    var toCreate = commands.filter(function (c) {
      return ['awaiting_payment', 'payment_pending'].indexOf(String(c.status || '').toLowerCase()) >= 0 &&
        isUuid(c.id) && isUuid(c.client_id) && num(c.total) > 0 && !byCommand[String(c.id)];
    });
    var toClose = receivables.filter(function (r) {
      if (!r.command_id || !(r.metadata && r.metadata.source === 'auto_command')) return false;
      var cmd = commands.filter(function (c) { return String(c.id) === String(r.command_id); })[0];
      return cmd && String(cmd.status || '').toLowerCase() === 'paid' &&
        num(r.total_amount) - num(r.paid_amount) > 0.005;
    });
    if (!toCreate.length && !toClose.length) return;
    autoBusy = true;
    try {
      for (var i = 0; i < toCreate.length; i++) {
        var c = toCreate[i];
        var created = await window.EDDU_NEON_API.insert('receivables', {
          client_id: c.client_id, command_id: c.id,
          description: 'Comanda aguardando pagamento — ' + clientName(d, c.client_id),
          total_amount: round2(c.total), paid_amount: 0,
          due_at: dayKey(c.updated_at || c.created_at) || todayKey(),
          status: 'Em aberto', method: 'A definir',
          metadata: { source: 'auto_command', installments: 1 }
        });
        if (created && created.id) arr(d.receivables).push(created);
      }
      for (var j = 0; j < toClose.length; j++) {
        var r = toClose[j];
        await window.EDDU_NEON_API.update('receivables', r.id, {
          paid_amount: round2(r.total_amount), status: 'Recebido'
        });
        r.paid_amount = round2(r.total_amount); r.status = 'Recebido';
      }
      lastAutoError = '';
    } catch (error) {
      lastAutoError = 'Não foi possível lançar/fechar a cobrança automática da comanda: ' + String(error && error.message || error);
    } finally {
      autoBusy = false;
    }
  }

  /* ================= telas ================= */
  var row = function (label, value) {
    return '<div class="row"><span>' + esc(label) + '</span><b>' + value + '</b></div>';
  };
  var termButton = function (termo) {
    return '<button type="button" class="btn" style="padding:2px 10px;border-radius:999px;font-size:12px" onclick="edduTermoExplicar(\'' + esc(termo) + '\')">' + esc(termo) + ' ⓘ</button>';
  };
  function syncNote() {
    if (window.__EDDU_NEON_CONNECTED === true) return '';
    return '<div class="card" style="border:1px solid #e8cf9a;background:#fff8e6;color:#7a5200">' +
      'Os dados do Neon ainda não sincronizaram nesta sessão — os valores podem estar vazios ou velhos. ' +
      '<button class="btn" type="button" onclick="edduFinSync&&edduFinSync()">Sincronizar agora</button></div>';
  }
  function alertasButton() {
    var permission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    if (permission === 'granted') {
      return '<div class="card"><b>Alertas neste aparelho: ativados ✓</b>' +
        '<p class="sub" style="margin:4px 0 0">Você recebe aviso só do que depende de você (aprovação, conta vencendo, comanda aguardando pagamento), entre 7h e 21h, sem repetir o já visto. ' +
        'Limite honesto: com o app totalmente fechado por muito tempo, o aviso aparece ao abrir — push com app fechado exigiria um servidor de envio que o plano gratuito atual não tem.</p></div>';
    }
    return '<div class="card"><b>Quer ser avisado no celular/computador?</b>' +
      '<p class="sub" style="margin:4px 0 8px">Só para o que depende de você, entre 7h e 21h, sem repetir. ' +
      'Com o app totalmente fechado por muito tempo, o aviso aparece ao abrir (push fechado exigiria servidor de envio fora do plano gratuito).</p>' +
      '<button type="button" class="btn primary full" onclick="edduAtivarAlertas()">🔔 Ativar alertas no celular</button></div>';
  }

  views.gestaoFinanceira = function () {
    var d = data();
    var g = computeGestao(d, new Date());
    var leaks = vazamentos(d, g, new Date());
    var steps = proximosPassos(d, g, new Date());
    var monthLabel = new Date(g.month + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    var metaHtml = g.meta.meta
      ? row('Vendido e pago no mês', money(g.vendas)) +
        row('Meta (mês anterior + 10%)', money(g.meta.meta)) +
        '<div class="v8-progress"><i style="width:' + g.meta.pct + '%"></i></div>' +
        '<p class="note">' + g.meta.pct + '% da meta — mesmo critério do cockpit: só venda paga, meta do mês anterior real.</p>'
      : '<p class="note">Sem meta definida: não houve venda paga no mês anterior para calcular (mês anterior + 10%). Nenhuma meta é inventada — o cockpit mostra o mesmo critério.</p>';
    return '<div class="masterFinance"><h2>Dinheiro do salão · ' + esc(monthLabel) + '</h2>' +
      '<p class="sub">Gestão em linguagem simples, só com os dados reais do Neon. Toque num termo para entender.</p>' +
      syncNote() +
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">' +
      Object.keys(TERMS).map(termButton).join('') + '</div><div id="edduTermoBox"></div>' +
      '<div class="metric-grid">' +
      '<div class="metric good"><b>' + money(g.entrou) + '</b><small>Entrou de verdade (pago)</small></div>' +
      '<div class="metric warn"><b>' + money(g.saiu) + '</b><small>Saiu de verdade (pago)</small></div>' +
      '<div class="metric ' + (g.sobra >= 0 ? 'good' : 'warn') + '"><b>' + money(g.sobra) + '</b><small>' + (g.sobra >= 0 ? 'Sobrou até agora' : 'Faltou até agora') + '</small></div>' +
      '<div class="metric"><b>' + money(g.aReceberCobrado) + '</b><small>Quem deve para o salão</small></div>' +
      '</div>' +
      '<div class="card"><h3>Resultado do mês, sem sigla</h3>' +
      row('Vendido em comandas pagas (' + g.atendimentosPagos + ' atendimento(s))', money(g.vendas)) +
      row('Descontos dados', '− ' + money(g.descontos)) +
      row('Custo do atendimento (produtos ' + money(g.custoProdutos) + ' + comissões pagas ' + money(g.comissoesPagas) + ')', '− ' + money(g.custoAtendimento)) +
      row('Entrou no caixa', money(g.entrou)) +
      (g.historicoTotal > 0 ? row('Histórico consolidado (fora do mês)', money(g.historicoTotal)) : '') +
      row('Saiu do caixa', '− ' + money(g.saiu)) +
      row(g.sobra >= 0 ? 'Sobrou' : 'Faltou', money(g.sobra)) +
      '<p class="note">Dinheiro entrando e saindo é o caixa real do mês; vendido é a comanda paga. Os dois juntos mostram se o salão vende e se o dinheiro realmente entra.</p></div>' +
      '<div class="card"><h3>Meta do mês</h3>' + metaHtml + '</div>' +
      '<div class="card"><h3>Reserva para enriquecer</h3><p class="sub" style="margin:0">' + esc(g.reserva.texto) + '</p></div>' +
      '<div class="card"><h3>O que vence</h3>' +
      (g.vencidas.length ? row('⚠ Vencido (' + g.vencidas.length + ' conta(s))', money(g.vencidasTotal)) : row('Vencido', 'nada ✓')) +
      (g.vencendo7.length ? row('Vence nos próximos 7 dias (' + g.vencendo7.length + ' conta(s))', money(g.vencendo7Total)) : row('Próximos 7 dias', 'nada vencendo ✓')) +
      '<button class="btn full" onclick="openSheet(\'payables\')">Ver contas a pagar</button></div>' +
      '<div class="card"><h3>Quem deve para o salão</h3>' +
      row('Cobranças em aberto (' + g.receivablesOpenCount + ')', money(g.aReceberCobrado)) +
      row('Comandas abertas em andamento (' + g.comandasAbertas.length + ')', money(g.aReceberAndamento)) +
      '<p class="note">Comanda fechada aguardando pagamento vira cobrança sozinha aqui — você não lança nada. Comanda ainda aberta aparece como andamento, sem duplicar cobrança.</p>' +
      '<button class="btn full" onclick="openSheet(\'receivables\')">Ver quem deve</button></div>' +
      '<div class="card"><h3>Onde está vazando dinheiro</h3>' +
      (leaks.length ? leaks.map(function (l) {
        return '<div style="margin:10px 0"><b>' + esc(l.titulo) + (l.valor != null ? ' · ' + money(l.valor) : '') + '</b>' +
          '<p class="sub" style="margin:2px 0 0">' + esc(l.texto) + '</p></div>';
      }).join('') : '<p class="note">Nenhum vazamento com dado real neste mês: sem taxa registrada, sem desconto, sem conta vencida e sem comanda parada. ✓</p>') +
      '</div>' +
      '<div class="card"><h3>Próximos passos para enriquecer</h3>' +
      steps.map(function (s, i) {
        return '<div style="margin:12px 0"><b>' + (i + 1) + '. ' + esc(s.titulo) + '</b>' +
          '<p class="sub" style="margin:2px 0 6px">' + esc(s.texto) + '</p>' +
          '<button type="button" class="btn" onclick="edduAlertaAbrir(\'' + esc(s.rota) + '\')">' + esc(s.acao) + ' ›</button></div>';
      }).join('') +
      '<p class="note">Passo baseado nos seus números reais — sem promessa de ganho: quem decide é você, o sistema só mostra onde está o dinheiro.</p></div>' +
      alertasButton() + '<div id="edduAlertasStatus"></div>' +
      '<div class="actions">' +
      '<button class="btn primary" onclick="openSheet(\'alertasCentral\')">🔔 O que depende de você (' + badgeCount() + ')</button>' +
      '<button class="btn" onclick="openSheet(\'dre33\')">Resultado detalhado do mês</button>' +
      '<button class="btn" onclick="openSheet(\'bankReconciliation\')">🏦 Conferir com o banco</button>' +
      '<button class="btn" onclick="openSheet(\'cardInvoices\')">💳 Faturas de cartão</button>' +
      '<button class="btn" onclick="openSheet(\'commissionsFinance\')">👥 Comissões</button>' +
      '</div></div>';
  };

  views.alertasCentral = function () {
    var state = alertState();
    var decision = alertDecision(currentPendencias(), state, new Date());
    /* Abrir a central marca como visto: não vira notificação depois.
       Continua contando no sino até resolver ou a pendência sumir. */
    var changed = false;
    decision.active.forEach(function (p) {
      if (!state.seen[p.id]) { state.seen[p.id] = Date.now(); changed = true; }
    });
    if (changed) saveAlertState(state);
    var label = { 1: '🔴 Para hoje', 2: '🟡 Para esta semana', 3: '🟢 Quando der' };
    var groups = [1, 2, 3].map(function (priority) {
      var items = decision.active.filter(function (p) { return p.prioridade === priority; });
      if (!items.length) return '';
      return '<h3 style="margin:16px 0 6px">' + label[priority] + '</h3>' + items.map(function (p) {
        return '<div class="card" style="margin:8px 0"><b>' + esc(p.titulo) + '</b>' +
          '<p class="sub" style="margin:4px 0 8px">' + esc(p.texto) + '</p>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<button type="button" class="btn primary" onclick="edduAlertaAbrir(\'' + esc(p.rota) + '\')">' + esc(p.acao) + ' ›</button>' +
          '<button type="button" class="btn" onclick="edduAlertaResolver(\'' + esc(p.id) + '\')">Já resolvi ✓</button>' +
          '</div></div>';
      }).join('');
    }).join('');
    return '<div class="masterFinance"><h2>🔔 O que depende de você</h2>' +
      '<p class="sub">A IA varre agenda, contas, comandas, clientes, estoque, faturas, termos e Aura — e só traz o que precisa da sua decisão. O resto o sistema registra sozinho.</p>' +
      syncNote() +
      (lastAutoError ? '<div class="card" role="alert" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">' + esc(lastAutoError) + '</div>' : '') +
      (decision.active.length ? groups
        : '<div class="card"><b>Nada dependendo de você agora ✓</b><p class="sub" style="margin:4px 0 0">Sem aprovação esperando, sem conta vencendo, sem comanda parada. Quando algo precisar de você, aparece aqui e no sino.</p></div>') +
      alertasButton() + '<div id="edduAlertasStatus"></div>' +
      '<button class="btn full" onclick="openSheet(\'finance\')">💰 Ver o dinheiro do salão</button></div>';
  };

  /* Financeiro abre na gestão simples (PIN continua valendo: a rota
     'finance' já está atrás do PIN). Telas antigas seguem acessíveis,
     com o jargão traduzido na saída. */
  var priorFinance = views.finance;
  views.finance = function () { return views.gestaoFinanceira(); };
  views.financeDetalhe = priorFinance;
  var translateJargon = function (html) {
    return String(html)
      .replace(/DRE gerencial/g, 'Resultado do mês (detalhe)')
      .replace(/Estrutura da DRE/g, 'Como o resultado é montado')
      .replace(/Demonstrativo do resultado/g, 'Resultado do mês')
      .replace(/Ver DRE/g, 'Ver resultado do mês')
      .replace(/📈 DRE/g, '📈 Resultado do mês')
      .replace(/CPV real/g, 'Custo do atendimento')
      .replace(/Regra CPV/g, 'Regra do custo do atendimento')
      .replace(/entra no CPV/g, 'entra no custo do atendimento')
      .replace(/alimenta o CPV/g, 'alimenta o custo do atendimento')
      .replace(/CPV = comissões/g, 'Custo do atendimento = comissões')
      .replace(/para o CPV ficar completo/g, 'para o custo ficar completo')
      .replace(/Receita bruta \/ vendas/g, 'Vendido (antes dos descontos)')
      .replace(/Receita bruta/g, 'Vendido (antes dos descontos)')
      .replace(/Receita líquida/g, 'Vendido (depois dos descontos)')
      .replace(/Resultado bruto/g, 'O que sobra do atendimento')
      .replace(/Resultado de caixa realizado/g, 'Sobrou no caixa')
      .replace(/Resultado de caixa/g, 'Sobrou no caixa')
      .replace(/Contas a receber \/ fiado/g, 'Quem deve para o salão')
      .replace(/Contas a receber/g, 'Quem deve para o salão')
      .replace(/Conta a receber/g, 'Quem deve para o salão')
      .replace(/Faturamento bruto/g, 'Vendido (antes dos descontos)');
  };
  ['dre33', 'financialReports33', 'reports', 'financialReconciliation', 'commissionsFinance', 'receivables', 'installments33'].forEach(function (route) {
    var prior = views[route];
    if (typeof prior === 'function' && !prior.__edduGestao) {
      var wrapped = function () { return translateJargon(prior.apply(this, arguments)); };
      wrapped.__edduGestao = true;
      views[route] = wrapped;
    }
  });

  /* Sino do cockpit: conta só o que depende dele e abre a central.
     Cliente continua com as notificações dela, sem mudança. */
  if (typeof views.conceitoCockpit === 'function' && !views.conceitoCockpit.__edduGestao) {
    var priorCockpit = views.conceitoCockpit;
    var wrappedCockpit = function () {
      var html = String(priorCockpit.apply(this, arguments));
      if (!isStaff()) return html;
      var count = badgeCount();
      html = html.replace("openSheet('v44Notifications')", "openSheet('alertasCentral')");
      html = html.replace(/aria-label="Notificações[^"]*"/, 'aria-label="O que depende de você' + (count ? ' — ' + count + ' pendência(s)' : '') + '"');
      html = html.replace(/<span class="cc-badge">[^<]*<\/span>/, count ? '<span class="cc-badge">' + (count > 99 ? '99+' : count) + '</span>' : '');
      if (count && html.indexOf('cc-badge') < 0) {
        html = html.replace("openSheet('alertasCentral')\">", "openSheet('alertasCentral')\"><span class=\"cc-badge\">" + (count > 99 ? '99+' : count) + '</span>');
      }
      return html;
    };
    wrappedCockpit.__edduGestao = true;
    views.conceitoCockpit = wrappedCockpit;
  }

  /* Entrada visível em "Mais" para a equipe. */
  if (typeof views.more === 'function' && !views.more.__edduGestao) {
    var priorMore = views.more;
    var wrappedMore = function () {
      var html = String(priorMore.apply(this, arguments));
      if (!isStaff() || html.indexOf('alertasCentral') >= 0) return html;
      return html + '<div class="option" onclick="openSheet(\'alertasCentral\')" style="cursor:pointer"><span><b>🔔 O que depende de você</b><small>Pendências priorizadas pela IA · alertas no celular</small></span>›</div>' +
        '<div class="option" onclick="openSheet(\'finance\')" style="cursor:pointer"><span><b>💰 Dinheiro do salão</b><small>Entrou, saiu, sobrou, meta, reserva e onde vaza</small></span>›</div>';
    };
    wrappedMore.__edduGestao = true;
    views.more = wrappedMore;
  }

  /* Varredura automática: ao sincronizar, a cada 10 min com o app
     aberto e ao voltar para a tela. Notifica só o novo, no horário. */
  var scan = function () {
    if (!isStaff()) return;
    autoReceivables().then(function () { notifyPendencias(); });
  };
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('eddu-neon-sync-complete', function () { setTimeout(scan, 400); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') scan();
    });
    var scanTimer = setInterval(scan, 10 * 60 * 1000);
    if (scanTimer && typeof scanTimer.unref === 'function') scanTimer.unref();
    setTimeout(scan, 2500);
  }

  window.__EDDU_GESTAO__ = {
    computeGestao: computeGestao, pendencias: pendencias, vazamentos: vazamentos,
    proximosPassos: proximosPassos, metaUnica: metaUnica, alertDecision: alertDecision,
    clientesSemRetorno: clientesSemRetorno, badgeCount: badgeCount, TERMS: TERMS
  };
  window.EDDU_GESTAO_ALERTAS_READY = true;
})();
