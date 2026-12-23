/* ED & DU — Financeiro simples (22/12/2026).
   Camada aditiva sobre o master travado, carregada depois da gestão/
   alertas: a tela do dinheiro passa a responder, num mês escolhido,
   quanto entrou (bruto, taxa do banco e líquido), de onde veio
   (banco e forma), quanto saiu da conta, quanto sobrou, para onde
   foi o gasto do mês (categoria e salão × pessoal × casa+salão ×
   a classificar), o que vence (vencido, hoje, 7 e 30 dias) e as
   faturas agrupadas (total, já pago, falta, pagamentos parciais do
   extrato, itens por categoria, maiores e recorrentes).
   Nem tudo é despesa fixa: cada gasto recorrente mostra a evidência
   (em quantos meses apareceu e com quais valores) e fica separado
   em fixo provável / recorrente / variável, sempre "a confirmar"
   quando a evidência não fecha. Pagamento de fatura que casa com
   uma fatura lançada é liquidação, não despesa nova; sem casamento
   ele aparece como gasto e como pendência, nunca some nem duplica
   em silêncio. Taxa vem do registro do pagamento (estimativa
   guardada e confirmação manual); sem taxa conhecida, a tela diz
   "a confirmar" em vez de inventar percentual. */
(function () {
  'use strict';
  var views = window.views || (window.views = {});
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0); };
  var num = function (v) { var n = Number(v); return Number.isFinite(n) ? n : 0; };
  var round2 = function (v) { return Math.round(num(v) * 100) / 100; };
  var arr = function (v) { return Array.isArray(v) ? v : []; };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var meta = function (row) { return row && row.metadata && typeof row.metadata === 'object' ? row.metadata : {}; };
  var dayKey = function (v) {
    if (!v) return '';
    if (v instanceof Date) return isNaN(v) ? '' : v.getFullYear() + '-' + pad(v.getMonth() + 1) + '-' + pad(v.getDate());
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    var d = new Date(s);
    return isNaN(d) ? '' : d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  var monthOf = function (v) { return dayKey(v).slice(0, 7); };
  var addDays = function (key, days) {
    var p = String(key).split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2] + days);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  var daysBetween = function (a, b) {
    if (!a || !b) return 9999;
    var pa = String(a).split('-').map(Number), pb = String(b).split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 864e5);
  };
  var fmtDay = function (key) {
    var p = String(key || '').split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(key || 'sem data');
  };
  var fmtDayShort = function (key) {
    var p = String(key || '').split('-');
    return p.length === 3 ? p[2] + '/' + p[1] : String(key || '');
  };
  var monthLabel = function (key) {
    if (!/^\d{4}-\d{2}$/.test(String(key || ''))) return String(key || '');
    var label = new Date(key + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  var monthShort = function (key) {
    if (!/^\d{4}-\d{2}$/.test(String(key || ''))) return String(key || '');
    return new Date(key + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
  };
  var shiftMonth = function (key, delta) {
    var p = String(key).split('-').map(Number);
    var d = new Date(p[0], p[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  };
  var norm = function (v) {
    return String(v == null ? '' : v).toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  };

  /* ===== categoria e lado (salão/pessoal/casa+salão) =====
     Espelho das regras do servidor (expense-categories) para os
     registros antigos, que ainda não guardam categoria/escopo.
     Registro novo já vem categorizado e tem prioridade. */
  var CATEGORY_RULES = [
    { category: 'Terapia — William Panfigli', scope: 'pessoal', test: function (d) { return /william panf/.test(d); } },
    { category: 'Seguro saúde pet — Petlove', scope: 'pessoal', test: function (d) { return /petlove/.test(d) && /(seguro|saude|plano)/.test(d); } },
    { category: 'Ração e medicamentos pet', scope: 'pessoal', test: function (d) { return /petlove|petz|cobasi|pet shop|petshop|casa de racao|racao|agropecuaria|veterinar/.test(d); } },
    { category: 'Academia', scope: 'pessoal', test: function (d) { return /academia|totalpass|smart fit|smartfit|bluefit|gympass|wellhub|bodytech|bio ritmo/.test(d); } },
    { category: 'Aluguel — Suely', scope: 'salao', test: function (d) { return d.indexOf('suely') >= 0; } },
    { category: 'Internet Vivo (casa + salão)', scope: 'compartilhada', test: function (d) { return /(^| )vivo( |$)|telefonica/.test(d); } },
    { category: 'Luz — Enel (casa + salão)', scope: 'compartilhada', test: function (d) { return d.indexOf('enel') >= 0; } },
    { category: 'Água — Sabesp (casa + salão)', scope: 'compartilhada', test: function (d) { return d.indexOf('sabesp') >= 0; } },
    { category: 'Condomínio', scope: 'compartilhada', test: function (d) { return d.indexOf('condominio') >= 0; } },
    { category: 'Faculdade', scope: 'pessoal', test: function (d) { return /faculdade|universidade|anhanguera|unip|estacio|uninove|mackenzie/.test(d); } },
    { category: 'Imposto — DAS/Simples', scope: 'salao', test: function (d) { return /das simples|simples nacional|darf|imposto/.test(d); } },
    { category: 'Produtos do salão', scope: 'salao', test: function (d) { return /cosmet|beleza|salao|wella|l oreal|kerastase|truss|brae|distribuidora.*(beleza|cosmet)/.test(d); } },
    { category: 'Equipe/comissão', scope: 'salao', test: function (d) { return /edgard ferreira/.test(d); } },
    { category: 'Mercado', scope: 'pessoal', test: function (d) { return /mercado|supermercado|atacadao|assai|carrefour|pao de acucar|dia brasil|rede integrada de lojas/.test(d); } },
    { category: 'Restaurante/delivery', scope: 'pessoal', test: function (d) { return /ifood|restaurante|lanchonete|pizzaria|delivery/.test(d) && !/recebid/.test(d); } },
    { category: 'Farmácia/saúde', scope: 'pessoal', test: function (d) { return /farmacia|drogaria|drogasil|pague menos|hospital|clinica|odonto|dentista|psicolog/.test(d); } },
    { category: 'Transporte', scope: 'pessoal', test: function (d) { return /uber|99app|99 tecnologia|posto|combustivel|estacionamento|pedagio|metro|bilhete unico/.test(d); } },
    { category: 'Assinaturas', scope: 'pessoal', test: function (d) { return /netflix|spotify|amazon prime|disney|hbo|youtube|apple|google play|assinatura/.test(d); } },
    { category: 'Fatura de cartão', scope: 'compartilhada', test: function (d) { return /pagamento de fatura|fatura cartao|(picpay|nubank|pagbank) instituicao/.test(d); } },
    { category: 'Taxas e juros', scope: 'salao', test: function (d) { return /tarifa|anuidade|iof|juros cobrados/.test(d); } }
  ];
  function categorizeExpense(description) {
    var d = norm(description);
    for (var i = 0; i < CATEGORY_RULES.length; i++) {
      if (CATEGORY_RULES[i].test(d)) return { category: CATEGORY_RULES[i].category, scope: CATEGORY_RULES[i].scope };
    }
    return { category: 'Outras despesas', scope: 'a_classificar' };
  }
  var SCOPE_LABELS = {
    salao: 'Salão', pessoal: 'Pessoal',
    compartilhada: 'Casa + salão (rateio a confirmar)',
    a_classificar: 'A classificar'
  };
  var GENERIC_CATEGORIES = ['cartao', 'outros', 'outras despesas', 'despesa', 'conta fixa', 'fixo', 'variavel', ''];
  function scopeOf(row, description) {
    var m = meta(row);
    var scope = m.expense_scope || m.scope || row.expense_scope || row.scope;
    if (SCOPE_LABELS[scope]) return scope;
    if (m.classification_source === 'a_confirmar') return 'a_classificar';
    /* Item de fatura antiga: a classificação gravada era a da fatura
       inteira, não a do item. Sem categoria/lado guardados, vale a
       regra pelo estabelecimento quando ela conhece o item. */
    var isOldInvoiceItem = row.card_invoice === true || m.invoice_id || m.invoice_key ||
      m.kind === 'invoice_purchase' || m.kind === 'installment_projection';
    if (isOldInvoiceItem && GENERIC_CATEGORIES.indexOf(norm(row.category || '')) >= 0) {
      var guessedOld = categorizeExpense(description || row.description || row.supplier || '');
      if (guessedOld.scope !== 'a_classificar') return guessedOld.scope;
      return 'a_classificar';
    }
    var classification = row.classification || m.classification;
    if (classification === 'Salão') return 'salao';
    if (classification === 'Casa') return 'pessoal';
    if (classification === 'Híbrida') return 'compartilhada';
    return categorizeExpense(description || row.description || row.supplier || '').scope;
  }
  function categoryOf(row, description) {
    var m = meta(row);
    if (m.expense_category) return m.expense_category;
    if (row.expense_category) return row.expense_category;
    var category = String(row.category || m.category || '').trim();
    if (category && GENERIC_CATEGORIES.indexOf(norm(category)) < 0) return category;
    var guessed = categorizeExpense(description || row.description || row.supplier || '');
    return guessed.category !== 'Outras despesas' ? guessed.category : (category || 'Outras despesas');
  }

  /* Nome canônico de quem recebe: junta "Pix enviado Suely…" com a
     conta cadastrada "Aluguel — Suely", "VIVO FIBRA" com "Internet
     Vivo" etc. Sem regra conhecida, usa as primeiras palavras úteis. */
  var KNOWN_PAYEES = [
    { key: 'aluguel-suely', name: 'Aluguel — Suely', test: function (d) { return d.indexOf('suely') >= 0; } },
    { key: 'internet-vivo', name: 'Internet Vivo (casa + salão)', test: function (d) { return /(^| )vivo( |$)|telefonica/.test(d); } },
    { key: 'luz-enel', name: 'Luz — Enel (casa + salão)', test: function (d) { return d.indexOf('enel') >= 0; } },
    { key: 'agua-sabesp', name: 'Água — Sabesp (casa + salão)', test: function (d) { return d.indexOf('sabesp') >= 0; } },
    { key: 'condominio', name: 'Condomínio', test: function (d) { return d.indexOf('condominio') >= 0; } },
    { key: 'faculdade', name: 'Faculdade', test: function (d) { return /faculdade|universidade|anhanguera|unip|estacio|uninove|mackenzie/.test(d); } },
    { key: 'terapia-william', name: 'Terapia — William Panfigli', test: function (d) { return /william panf/.test(d); } },
    { key: 'academia', name: 'Academia', test: function (d) { return /academia|totalpass|smart fit|smartfit|bluefit|gympass|wellhub/.test(d); } },
    { key: 'petlove-seguro', name: 'Seguro saúde pet — Petlove', test: function (d) { return /petlove/.test(d) && /(seguro|saude|plano)/.test(d); } },
    { key: 'pet-racao', name: 'Ração e medicamentos pet', test: function (d) { return /petlove|petz|cobasi|pet shop|petshop|casa de racao/.test(d); } },
    { key: 'das-simples', name: 'Imposto — DAS/Simples', test: function (d) { return /das simples|simples nacional/.test(d); } },
    { key: 'netflix', name: 'Netflix', test: function (d) { return d.indexOf('netflix') >= 0; } },
    { key: 'spotify', name: 'Spotify', test: function (d) { return d.indexOf('spotify') >= 0; } }
  ];
  function canonicalPayee(description) {
    var d = norm(description);
    for (var i = 0; i < KNOWN_PAYEES.length; i++) {
      if (KNOWN_PAYEES[i].test(d)) return { key: KNOWN_PAYEES[i].key, name: KNOWN_PAYEES[i].name, known: true };
    }
    var base = d
      .replace(/^(transferencia enviada pelo pix|transferencia enviada|pix enviado|pagamento de boleto efetuado|pagamento de boleto|pagamento efetuado|pagamento|boleto|compra no cartao|compra|debito automatico|debito) /, '')
      .replace(/\bparcela \d+ \d+\b/g, '')
      .split(' ').filter(function (w) { return w.length > 2 && !/^\d+$/.test(w); }).slice(0, 4).join(' ');
    if (base.length < 3) base = d.slice(0, 40) || 'sem nome';
    var name = String(description || base).replace(/\s+/g, ' ').trim().slice(0, 60) || base;
    return { key: 'rec-' + base.replace(/ /g, '-'), name: name, known: false };
  }

  /* ===== pagamentos de cliente: bruto, taxa, líquido, origem ===== */
  var PAID_STATUSES = ['paid', 'received', 'confirmed', 'payed', 'settled', 'pago', 'paga', 'recebido'];
  var isPaid = function (s) { return PAID_STATUSES.indexOf(String(s || '').toLowerCase()) >= 0; };
  var isHistoricalPayment = function (p) {
    var m = meta(p);
    return m.kind === 'historical_consolidated' || p.gateway === 'historico' ||
      String(p.idempotency_key || '').indexOf('historical-command:') === 0;
  };
  function paymentBank(p) {
    var m = meta(p);
    if (m.bank) return m.bank;
    var kind = String(m.kind || '');
    if (kind.indexOf('nubank') === 0) return 'Nubank';
    if (kind.indexOf('pagbank') === 0) return 'PagBank';
    if (kind.indexOf('picpay') === 0) return 'PicPay';
    if (kind === 'cash') return 'Dinheiro';
    var gateway = String(p.gateway || '').replace(/\s*\(.*\)\s*/g, '').trim();
    if (/nubank/i.test(gateway)) return 'Nubank';
    if (/pagbank|pagseguro/i.test(gateway)) return 'PagBank';
    if (/picpay/i.test(gateway)) return 'PicPay';
    if (/dinheiro|cash/i.test(gateway) || /cash|dinheiro/i.test(String(p.method || ''))) return 'Dinheiro';
    return gateway || 'Banco não informado';
  }
  function paymentMethod(p) {
    var m = meta(p);
    var kind = String(m.kind || '');
    if (kind === 'cash') return 'Dinheiro';
    if (/_tap$/.test(kind)) return 'Cartão por aproximação';
    if (kind === 'pagbank_maquininha') return 'Maquininha';
    if (m.chargeMethod === 'pix') return 'Pix';
    if (m.chargeMethod === 'card') return /_link$/.test(kind) ? 'Cartão pelo link' : 'Cartão';
    if (m.chargeMethod === 'cash') return 'Dinheiro';
    var method = String(p.method || '').toUpperCase();
    if (method.indexOf('PIX') >= 0) return 'Pix';
    if (method.indexOf('CASH') >= 0 || method.indexOf('DINHEIRO') >= 0) return 'Dinheiro';
    if (method.indexOf('MANUAL_LINK') >= 0) return 'Link de pagamento';
    if (method.indexOf('MANUAL_TAP') >= 0) return 'Cartão por aproximação';
    if (method.indexOf('MAQUININHA') >= 0) return 'Maquininha';
    if (/CARD|CREDIT|DEBIT/.test(method)) return 'Cartão';
    return p.method ? String(p.method) : 'Forma não informada';
  }
  /* Bruto = valor confirmado como recebido/cobrado; taxa = estimativa
     guardada no registro (ou coluna antiga, quando existir); sem
     taxa conhecida, fee fica null — nunca percentual inventado.
     Dinheiro e Pix no Nubank são 0% pela regra combinada. */
  function paymentMoney(p) {
    var m = meta(p);
    var confirmation = m.manualConfirmation || {};
    var gross = confirmation.settledAmount != null ? num(confirmation.settledAmount)
      : confirmation.chargedAmount != null ? num(confirmation.chargedAmount)
      : num(p.amount);
    var estimate = m.feeEstimate || {};
    var fee = null, feeEstimated = false;
    if (estimate.fee_known === true && estimate.fee_amount != null) {
      fee = round2(estimate.fee_amount); feeEstimated = true;
    } else if (p.fee_amount != null && Number.isFinite(Number(p.fee_amount))) {
      fee = round2(p.fee_amount);
    } else if (paymentBank(p) === 'Dinheiro') {
      fee = 0;
    } else if (paymentBank(p) === 'Nubank' && paymentMethod(p) === 'Pix') {
      fee = 0;
    }
    return {
      id: p.id, date: dayKey(p.paid_at || p.updated_at || p.created_at),
      gross: round2(gross), fee: fee, feeEstimated: feeEstimated,
      net: fee == null ? null : round2(gross - fee),
      bank: paymentBank(p), method: paymentMethod(p),
      installments: num(p.installments || m.installments) || 1
    };
  }

  /* ===== extrato guardado ===== */
  var isStatementTx = function (t) {
    var m = meta(t);
    return t.type === 'bank_statement' || m.kind === 'bank_statement' || String(t.status || '') === 'statement';
  };
  function statementEntries(d) {
    return arr(d.financialTransactions).filter(function (t) {
      return isStatementTx(t) && meta(t).kind !== 'balance';
    }).map(function (t) {
      var m = meta(t);
      var signed = m.signed_amount != null ? num(m.signed_amount)
        : (t.direction === 'out' ? -num(t.amount) : num(t.amount));
      var classification = m.classification || t.category || 'outro';
      var guessed = categorizeExpense(t.description);
      return {
        id: t.id, date: dayKey(t.paid_at || t.due_date || t.created_at),
        description: t.description || '', amount: round2(signed),
        account: m.account || m.bank || 'Conta não informada',
        classification: classification,
        category: m.expense_category || t.expense_category || guessed.category,
        scope: m.expense_scope || t.expense_scope || guessed.scope,
        invoicePaymentFlag: m.invoice_payment === true,
        invoiceMatchedNote: m.invoice_matched || null,
        invoiceId: m.invoice_id || null, invoiceKey: m.invoice_key || null,
        raw: t
      };
    }).filter(function (e) { return e.date && e.amount !== 0; })
      .sort(function (a, b) { return a.date.localeCompare(b.date); });
  }
  var isInvoicePaymentEntry = function (e) {
    if (e.amount >= 0) return false;
    if (e.invoicePaymentFlag || e.invoiceMatchedNote || e.invoiceId || e.invoiceKey) return true;
    var d = norm(e.description);
    return /(pagamento (de |da |do )?fatura|pagto fatura|fatura cartao|pagamento cartao|debito fatura)/.test(d)
      || /(picpay|nubank|pagbank) instituicao/.test(d)
      || /^(pagamento|pagto) .*(cartao de credito|fatura)/.test(d);
  };
  var CARD_NAMES = ['Nubank', 'PicPay', 'PagBank', 'Inter', 'Itaú', 'Bradesco', 'Santander', 'Digio', 'C6', 'Mercado Pago'];
  function cardMentioned(description, groups) {
    var d = norm(description);
    var names = [];
    arr(groups).forEach(function (g) { if (g.cardName) names.push(g.cardName); });
    CARD_NAMES.forEach(function (n) { names.push(n); });
    for (var i = 0; i < names.length; i++) {
      var first = norm(names[i]).split(' ')[0];
      if (first && first.length >= 3 && d.indexOf(first) >= 0) return names[i];
    }
    return null;
  }

  /* ===== faturas agrupadas =====
     Item de fatura é conta a pagar com o cartão no registro. A
     fatura do mês junta os itens que vencem juntos; parcela
     projetada para mês futuro fica no grupo do vencimento dela,
     marcada como projeção (a fatura daquele mês ainda não chegou).
     O total oficial é o da fatura lançada, quando ela existe. */
  var isInvoicePayable = function (p) {
    var m = meta(p);
    return p.card_invoice === true || !!m.invoice_id || !!m.invoice_key ||
      m.kind === 'invoice_purchase' || m.kind === 'installment_projection';
  };
  function invoiceItem(p) {
    var m = meta(p);
    var description = p.description || p.supplier || 'Compra no cartão';
    return {
      id: p.id, description: description,
      supplier: p.supplier || description,
      amount: round2(p.amount), paid: round2(p.paid_amount),
      due: dayKey(p.due_at || p.due),
      category: categoryOf(p, description),
      scope: scopeOf(p, description),
      projected: m.projected === true || m.kind === 'installment_projection',
      installments: m.installments ? num(m.installments) : null,
      installmentNo: m.installment_no ? num(m.installment_no) : null,
      purchaseKey: m.purchase_key || null,
      purchaseDate: dayKey(m.purchase_date),
      creditApplied: round2(m.credit_applied),
      raw: p
    };
  }
  function groupInvoices(d) {
    var payables = arr(d.payables).filter(function (p) {
      return String(p.status || '') !== 'Cancelada' && isInvoicePayable(p);
    });
    /* Mesma compra/parcela lançada de verdade e ainda projetada:
       vale a de verdade, a projeção não duplica o grupo. */
    var realKeys = {};
    payables.forEach(function (p) {
      var m = meta(p);
      if (m.purchase_key && m.projected !== true) realKeys[m.purchase_key + '|' + m.installment_no] = true;
    });
    var groups = {}, order = [];
    payables.forEach(function (p) {
      var m = meta(p);
      if (m.purchase_key && m.projected === true && realKeys[m.purchase_key + '|' + m.installment_no]) return;
      var item = invoiceItem(p);
      var cardName = m.card_name || p.supplier || 'Cartão';
      var projected = item.projected;
      var key = projected
        ? 'proj|' + norm(cardName) + '|' + item.due
        : (m.invoice_id ? 'id|' + m.invoice_id : m.invoice_key ? 'key|' + m.invoice_key : 'card|' + norm(cardName) + '|' + item.due);
      if (!groups[key]) {
        groups[key] = {
          key: key, cardName: cardName, cardLast4: m.card_last4 || null,
          due: item.due, invoiceId: m.invoice_id || null,
          invoiceKey: m.invoice_key || null, projected: projected,
          items: [], itemsTotal: 0, itemsPaid: 0,
          invoiceTotal: null, invoiceRecord: null,
          statementPayments: [], statementPaid: 0
        };
        order.push(groups[key]);
      }
      var g = groups[key];
      if (!g.due || (item.due && item.due < g.due && !projected)) g.due = item.due;
      g.items.push(item);
      g.itemsTotal = round2(g.itemsTotal + item.amount);
      g.itemsPaid = round2(g.itemsPaid + Math.min(item.paid, item.amount));
    });
    /* Fatura lançada sem item detalhado também entra como grupo. */
    arr(d.cardInvoices).filter(function (inv) {
      return String(inv.status || '') !== 'Cancelada';
    }).forEach(function (inv) {
      var m = meta(inv);
      var due = dayKey(inv.due_at);
      var match = order.filter(function (g) {
        if (g.projected) return false;
        if (m.invoice_key && g.invoiceKey === m.invoice_key) return true;
        if (g.invoiceId && String(g.invoiceId) === String(inv.id)) return true;
        return norm(g.cardName) === norm(inv.card_name) && g.due === due;
      })[0];
      if (match) {
        match.invoiceTotal = round2(inv.amount);
        match.invoiceRecord = inv;
        match.confirmationState = m.confirmation_state || null;
        match.recordedPaid = round2(m.paid_total);
        if (!match.invoiceId) match.invoiceId = inv.id;
        if (!match.invoiceKey) match.invoiceKey = m.invoice_key || null;
        if (!match.cardLast4) match.cardLast4 = m.card_last4 || null;
      } else {
        var g2 = {
          key: 'inv|' + inv.id, cardName: inv.card_name || 'Cartão',
          cardLast4: m.card_last4 || null, due: due,
          invoiceId: inv.id, invoiceKey: m.invoice_key || null,
          projected: false, items: [], itemsTotal: 0, itemsPaid: 0,
          invoiceTotal: round2(inv.amount), invoiceRecord: inv,
          confirmationState: m.confirmation_state || null,
          recordedPaid: round2(m.paid_total),
          statementPayments: [], statementPaid: 0
        };
        order.push(g2);
      }
    });
    order.forEach(function (g) {
      g.total = g.invoiceTotal != null ? g.invoiceTotal : g.itemsTotal;
      g.totalSource = g.invoiceTotal != null ? 'fatura lançada' : 'soma dos itens';
      g.items.sort(function (a, b) { return b.amount - a.amount; });
      var byCategory = {};
      g.items.forEach(function (item) {
        byCategory[item.category] = byCategory[item.category] || { name: item.category, total: 0, count: 0 };
        byCategory[item.category].total = round2(byCategory[item.category].total + item.amount);
        byCategory[item.category].count++;
      });
      g.byCategory = Object.keys(byCategory).map(function (k) { return byCategory[k]; })
        .sort(function (a, b) { return b.total - a.total; });
      var byScope = {};
      g.items.forEach(function (item) {
        byScope[item.scope] = round2((byScope[item.scope] || 0) + item.amount);
      });
      g.byScope = byScope;
      g.largest = g.items.slice(0, 5);
    });
    return order.sort(function (a, b) { return String(a.due).localeCompare(String(b.due)); });
  }

  /* Cruzamento fatura × extrato: pagamento de fatura no extrato só
     vira "já pago" desta fatura com evidência — registro ligado,
     cartão nomeado, valor que cabe no total e data perto do
     vencimento. Sem evidência suficiente, fica na lista de
     pagamentos sem casamento, para confirmar. Nada é ligado no
     chute: cada casamento guarda o motivo. */
  function matchInvoicePayments(groups, entries) {
    var payments = entries.filter(isInvoicePaymentEntry);
    var unmatched = [];
    payments.forEach(function (e) {
      var value = round2(-e.amount);
      var mentioned = cardMentioned(e.description, groups);
      var candidates = groups.filter(function (g) {
        if (g.projected || !g.due || !(g.total > 0)) return false;
        var explicit = (e.invoiceId && String(e.invoiceId) === String(g.invoiceId)) ||
          (e.invoiceKey && g.invoiceKey && e.invoiceKey === g.invoiceKey);
        if (explicit) return true;
        if (e.invoiceMatchedNote) {
          var note = norm(e.invoiceMatchedNote);
          if (note.indexOf(norm(g.cardName).split(' ')[0]) < 0 || note.indexOf(g.due) < 0) return false;
        }
        var diff = daysBetween(g.due, e.date); /* pagamento - vencimento */
        if (diff < -60 || diff > 20) return false;
        if (value > round2(g.total - g.statementPaid) + 0.01) return false;
        if (mentioned && norm(mentioned).split(' ')[0] !== norm(g.cardName).split(' ')[0]) return false;
        if (!mentioned && Math.abs(value - g.total) > 0.01 && !e.invoiceMatchedNote) return false;
        return true;
      }).map(function (g) {
        var explicit = (e.invoiceId && String(e.invoiceId) === String(g.invoiceId)) ||
          (e.invoiceKey && g.invoiceKey && e.invoiceKey === g.invoiceKey) || !!e.invoiceMatchedNote;
        var exact = Math.abs(value - round2(g.total - g.statementPaid)) <= 0.01;
        var score = (explicit ? 0 : mentioned ? (exact ? 10 : 20) : 30) +
          Math.abs(daysBetween(g.due, e.date)) / 100;
        return { group: g, explicit: explicit, exact: exact, score: score };
      }).sort(function (a, b) { return a.score - b.score; });
      if (!candidates.length) {
        unmatched.push({
          id: e.id, date: e.date, description: e.description,
          amount: value, account: e.account,
          reason: mentioned
            ? 'pagamento de fatura do ' + mentioned + ' sem fatura lançada que caiba em valor e data'
            : 'pagamento de fatura sem cartão nomeado e sem total igual ao de uma fatura lançada'
        });
        return;
      }
      var chosen = candidates[0];
      var g = chosen.group;
      var evidence = chosen.explicit
        ? 'ligado a esta fatura no registro do extrato'
        : 'cartão nomeado no extrato, valor ' + (chosen.exact ? 'igual ao que faltava' : 'parcial, dentro do total') +
          ' e data ' + fmtDayShort(e.date) + ' perto do vencimento ' + fmtDayShort(g.due);
      var record = {
        id: e.id, date: e.date, description: e.description, amount: value,
        account: e.account, evidence: evidence,
        confidence: chosen.explicit ? 'registrado' : 'provável — a confirmar',
        groupKey: g.key
      };
      g.statementPayments.push(record);
      g.statementPaid = round2(g.statementPaid + value);
      if (chosen.explicit)
        g.statementPaidConfirmed = round2((g.statementPaidConfirmed || 0) + value);
      e.matchedInvoiceGroupKey = g.key;
      e.matchedInvoiceEvidence = evidence;
    });
    groups.forEach(function (g) {
      /* Já pago nas contas da fatura e já pago no extrato podem ser
         o mesmo pagamento registrado dos dois lados: vale o maior,
         nunca a soma dos dois. */
      /* Provável NÃO abate da falta (23/12/2026): só pagamento ligado/
         confirmado ou registrado na fatura abate. O provável aparece
         à parte, com a falta que restaria se confirmar. */
      g.paidShown = round2(Math.max(g.itemsPaid, g.statementPaidConfirmed || 0, g.recordedPaid || 0));
      g.probablePaid = round2(Math.max(0, g.statementPaid - (g.statementPaidConfirmed || 0)));
      g.missing = round2(Math.max(0, g.total - g.paidShown));
      g.missingIfProbableConfirmed = round2(Math.max(0, g.missing - g.probablePaid));
      g.overpaid = round2(Math.max(0, g.statementPaid - g.total));
      g.partial = g.paidShown > 0.005 && g.missing > 0.005;
      g.paidSource = (g.statementPaidConfirmed || 0) > 0 || (g.recordedPaid || 0) > 0
        ? 'pagamento confirmado' : g.itemsPaid > 0 ? 'contas da fatura' : 'nada pago confirmado ainda';
    });
    return unmatched;
  }

  /* ===== fixo × recorrente × variável, com evidência ===== */
  var KNOWN_FIXED_KEYS = ['aluguel-suely', 'internet-vivo', 'luz-enel', 'agua-sabesp',
    'condominio', 'faculdade', 'terapia-william', 'academia', 'petlove-seguro', 'das-simples'];
  function analyzeRecurring(occurrences) {
    var groups = {};
    occurrences.forEach(function (o) {
      var payee = canonicalPayee(o.name || o.description);
      /* Parcela é série de UMA compra: identidade da compra (ou
         cartão+valor) separa parcelas iguais de cartões diferentes. */
      var key = o.installments && o.installments > 1
        ? (o.purchaseKey ? 'parc|' + o.purchaseKey
          : payee.key + '|parc' + o.installments + '|' + round2(o.amount).toFixed(2) + '|' + norm(o.cardName || ''))
        : payee.key;
      if (!groups[key]) {
        groups[key] = {
          key: key, payeeKey: payee.key, name: payee.name, known: payee.known,
          category: o.category, scope: o.scope, occurrences: [],
          installments: o.installments || null, fixedBill: false,
          sources: {}
        };
      }
      var g = groups[key];
      g.occurrences.push(o);
      g.sources[o.source] = true;
      if (o.fixedBill) g.fixedBill = true;
      if (o.category && g.category === 'Outras despesas') g.category = o.category;
    });
    var list = Object.keys(groups).map(function (key) {
      var g = groups[key];
      var byMonth = {};
      g.occurrences.forEach(function (o) {
        if (!byMonth[o.month]) byMonth[o.month] = { month: o.month, total: 0, count: 0, projected: false, sources: {} };
        /* Evidência de mês projetado não infla o valor do mês real. */
        byMonth[o.month].total = round2(byMonth[o.month].total + o.amount);
        byMonth[o.month].count++;
        if (o.projected) byMonth[o.month].projected = true;
        byMonth[o.month].sources[o.source] = true;
      });
      var months = Object.keys(byMonth).sort().map(function (m) { return byMonth[m]; });
      var realMonths = months.filter(function (m) { return !m.projected; });
      /* Parcela projetada é compromisso assumido: entra na evidência
         marcada como projetada. Nos demais, só mês real conta. */
      var evidenceMonths = (g.installments && g.installments > 1)
        ? months : (realMonths.length ? realMonths : months);
      var values = evidenceMonths.map(function (m) { return m.total; });
      var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
      var sorted = values.slice().sort(function (a, b) { return a - b; });
      var median = sorted[Math.floor(sorted.length / 2)] || 0;
      var variation = round2(max - min);
      var stable = variation <= Math.max(2, median * 0.05);
      var isInstallment = !!(g.installments && g.installments > 1);
      var maxInstallmentNo = Math.max.apply(null, g.occurrences.map(function (o) { return o.installmentNo || 0; }).concat([0]));
      var tipo, badge;
      if (g.fixedBill) {
        tipo = 'fixo'; badge = 'conta fixa cadastrada';
      } else if (isInstallment) {
        tipo = 'recorrente';
        badge = 'compra parcelada' + (maxInstallmentNo ? ' · parcela ' + maxInstallmentNo + '/' + g.installments : '');
      } else if (evidenceMonths.length >= 3 && (stable || KNOWN_FIXED_KEYS.indexOf(g.payeeKey) >= 0)) {
        tipo = 'fixo'; badge = 'fixo provável — a confirmar';
      } else if (evidenceMonths.length >= 3) {
        tipo = 'recorrente'; badge = 'recorrente, valor varia';
      } else if (evidenceMonths.length === 2 && stable) {
        tipo = 'recorrente'; badge = 'provavelmente fixo — a confirmar';
      } else if (evidenceMonths.length === 2) {
        tipo = 'recorrente'; badge = 'apareceu em 2 meses — a confirmar';
      } else if (KNOWN_FIXED_KEYS.indexOf(g.payeeKey) >= 0) {
        tipo = 'recorrente'; badge = 'costuma ser fixo, só 1 mês de evidência — a confirmar';
      } else {
        tipo = 'variavel'; badge = 'variável';
      }
      g.months = months;
      g.monthsCount = evidenceMonths.length;
      g.values = values;
      g.min = round2(min); g.max = round2(max); g.median = round2(median);
      g.variation = variation;
      g.tipo = tipo; g.badge = badge;
      g.evidence = evidenceMonths.length + (evidenceMonths.length === 1 ? ' mês' : ' meses') + ': ' +
        evidenceMonths.slice(-6).map(function (m) {
          return monthShort(m.month) + ' ' + money(m.total) + (m.projected ? ' (projetado)' : '');
        }).join(' · ') +
        (evidenceMonths.length > 1 ? ' · variação ' + money(variation) : '');
      return g;
    });
    return list.sort(function (a, b) { return b.monthsCount - a.monthsCount || b.median - a.median; });
  }

  /* ===== cálculo do mês ===== */
  var GENERIC_TOKENS = ['pix', 'pagamento', 'transferencia', 'enviada', 'enviado', 'boleto', 'conta', 'cartao', 'fatura', 'baixa', 'comissao', 'recebida', 'recebido'];
  function tokenOverlap(a, b) {
    var tokens = function (s) {
      return norm(s).split(' ').filter(function (w) { return w.length > 3 && GENERIC_TOKENS.indexOf(w) < 0; });
    };
    var left = tokens(a), right = tokens(b);
    return left.some(function (w) { return right.indexOf(w) >= 0; });
  }
  function computeFinance(d, month, now) {
    d = d || {};
    now = now || new Date();
    var today = dayKey(now);
    month = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : today.slice(0, 7);
    var inMonth = function (date) { return String(date || '').slice(0, 7) === month; };

    var paymentsAll = arr(d.payments).filter(function (p) { return isPaid(p.status); });
    var historicoConsolidado = round2(paymentsAll.filter(isHistoricalPayment)
      .reduce(function (s, p) { return s + num(p.amount); }, 0));
    var payments = paymentsAll.filter(function (p) { return !isHistoricalPayment(p); })
      .map(paymentMoney).filter(function (p) { return p.date && p.gross > 0; });
    var entries = statementEntries(d);
    var faturas = groupInvoices(d);
    var pagamentosFaturaSemCasamento = matchInvoicePayments(faturas, entries);

    var payableById = {};
    arr(d.payables).forEach(function (p) { payableById[String(p.id)] = p; });
    var txAll = arr(d.financialTransactions).filter(function (t) {
      return !isStatementTx(t) && meta(t).kind !== 'balance' && isPaid(t.status);
    }).map(function (t) {
      var m = meta(t);
      var payable = m.payable_id ? payableById[String(m.payable_id)] : null;
      return {
        id: t.id, date: dayKey(t.paid_at || t.due_date || t.created_at),
        direction: t.direction, amount: round2(Math.abs(num(t.amount))),
        description: t.description || '', type: t.type || '', kind: m.kind || '',
        payableId: m.payable_id || null, payable: payable,
        paymentId: m.payment_id || null,
        category: payable ? categoryOf(payable, payable.description) : categoryOf(t, t.description),
        scope: payable ? scopeOf(payable, payable.description) : scopeOf(t, t.description),
        raw: t
      };
    }).filter(function (t) { return t.date && t.amount > 0; });
    var txOut = txAll.filter(function (t) { return t.direction === 'out'; });
    var txIn = txAll.filter(function (t) { return t.direction === 'in'; });

    /* Extrato × comanda: venda que caiu no banco e já está numa
       comanda paga não entra duas vezes. Casa por valor (bruto ou
       líquido conhecido), banco compatível e data perto. Dinheiro
       nunca casa com extrato. */
    var usedPayments = {};
    entries.filter(function (e) { return e.amount > 0 && e.classification === 'venda'; })
      .forEach(function (e) {
        var best = null;
        payments.forEach(function (p) {
          if (usedPayments[p.id] || p.bank === 'Dinheiro') return;
          if (norm(p.bank) !== norm(e.account) && norm(e.account).indexOf(norm(p.bank)) < 0) return;
          var amountOk = Math.abs(e.amount - p.gross) <= 0.01 ||
            (p.net != null && Math.abs(e.amount - p.net) <= 0.01);
          if (!amountOk) return;
          var diff = Math.abs(daysBetween(p.date, e.date));
          if (diff > 7) return;
          if (!best || diff < best.diff) best = { payment: p, diff: diff };
        });
        if (best) {
          usedPayments[best.payment.id] = true;
          e.matchedPaymentId = best.payment.id;
        }
      });
    /* Extrato × pagamento de conta registrado: mesma saída dos dois
       lados conta uma vez. Exige nome parecido, não só valor igual. */
    var usedTxOut = {};
    entries.filter(function (e) { return e.amount < 0 && e.classification !== 'transferencia' && !e.matchedInvoiceGroupKey; })
      .forEach(function (e) {
        var value = round2(-e.amount);
        var best = null;
        txOut.forEach(function (t) {
          if (usedTxOut[t.id] || Math.abs(t.amount - value) > 0.01) return;
          var diff = Math.abs(daysBetween(t.date, e.date));
          if (diff > 7) return;
          var reference = t.payable ? (t.payable.supplier || '') + ' ' + (t.payable.description || '') : t.description;
          var samePayee = canonicalPayee(reference).key === canonicalPayee(e.description).key;
          if (!samePayee && !tokenOverlap(reference, e.description)) return;
          if (!best || diff < best.diff) best = { tx: t, diff: diff };
        });
        if (best) {
          usedTxOut[best.tx.id] = true;
          e.matchedTxId = best.tx.id;
          best.tx.matchedStatementId = e.id;
        }
      });
    /* Pagamento registrado item a item da fatura + pagamento da
       fatura no extrato: o mesmo dinheiro. O extrato manda no caixa. */
    var invoiceTxCovered = {};
    faturas.forEach(function (g) {
      if (!(g.statementPaid > 0)) return;
      var itemIds = {};
      g.items.forEach(function (item) { itemIds[String(item.id)] = true; });
      var covered = 0;
      txOut.forEach(function (t) {
        if (!t.payableId || !itemIds[String(t.payableId)]) return;
        if (covered + t.amount <= g.statementPaid + 0.01) {
          invoiceTxCovered[t.id] = true;
          covered = round2(covered + t.amount);
        }
      });
    });

    /* ----- entrou ----- */
    var origensMap = {};
    var origem = function (bank, method) {
      var key = bank + '|' + method;
      if (!origensMap[key]) {
        origensMap[key] = { bank: bank, method: method, bruto: 0, taxas: 0, liquido: 0, caiuSemDetalhe: 0, brutoTaxaAConfirmar: 0, count: 0 };
      }
      return origensMap[key];
    };
    var entrouBruto = 0, entrouTaxas = 0, entrouLiquido = 0, brutoTaxaAConfirmar = 0, caiuSemDetalhe = 0, entrouCount = 0;
    payments.filter(function (p) { return inMonth(p.date); }).forEach(function (p) {
      var o = origem(p.bank, p.method);
      o.bruto = round2(o.bruto + p.gross); o.count++;
      entrouBruto = round2(entrouBruto + p.gross); entrouCount++;
      if (p.fee == null) {
        o.brutoTaxaAConfirmar = round2(o.brutoTaxaAConfirmar + p.gross);
        brutoTaxaAConfirmar = round2(brutoTaxaAConfirmar + p.gross);
      } else {
        o.taxas = round2(o.taxas + p.fee);
        o.liquido = round2(o.liquido + p.net);
        entrouTaxas = round2(entrouTaxas + p.fee);
        entrouLiquido = round2(entrouLiquido + p.net);
      }
    });
    entries.filter(function (e) {
      return inMonth(e.date) && e.amount > 0 && !e.matchedPaymentId &&
        ['venda', 'rendimento', 'outro'].indexOf(e.classification) >= 0;
    }).forEach(function (e) {
      var dsc = norm(e.description);
      var method = e.classification === 'rendimento' ? 'Rendimento'
        : /vendas disponivel|maquininha|credito visa|credito master/.test(dsc) ? 'Maquininha (valor que caiu)'
        : /pix/.test(dsc) ? 'Pix pelo extrato'
        : /boleto/.test(dsc) ? 'Boleto pelo extrato'
        : 'Pelo extrato, sem comanda';
      var o = origem(e.account, method);
      o.caiuSemDetalhe = round2(o.caiuSemDetalhe + e.amount);
      o.liquido = round2(o.liquido + e.amount);
      o.count++;
      caiuSemDetalhe = round2(caiuSemDetalhe + e.amount);
      entrouLiquido = round2(entrouLiquido + e.amount);
      entrouCount++;
    });
    var paymentIds = {};
    paymentsAll.forEach(function (p) { paymentIds[String(p.id)] = true; });
    txIn.filter(function (t) {
      return inMonth(t.date) && t.kind === 'receivable_payment' &&
        !(t.paymentId && paymentIds[String(t.paymentId)]);
    }).forEach(function (t) {
      var o = origem('Cobrança de cliente', 'Forma a confirmar');
      o.bruto = round2(o.bruto + t.amount);
      o.brutoTaxaAConfirmar = round2(o.brutoTaxaAConfirmar + t.amount);
      o.count++;
      entrouBruto = round2(entrouBruto + t.amount);
      brutoTaxaAConfirmar = round2(brutoTaxaAConfirmar + t.amount);
      entrouCount++;
    });
    var origens = Object.keys(origensMap).map(function (k) { return origensMap[k]; })
      .sort(function (a, b) { return (b.liquido + b.brutoTaxaAConfirmar) - (a.liquido + a.brutoTaxaAConfirmar); });

    /* ----- saiu da conta (caixa) ----- */
    var saiuTotal = 0, saiuCount = 0, porContaMap = {};
    var somaSaiu = function (account, value) {
      porContaMap[account] = round2((porContaMap[account] || 0) + value);
      saiuTotal = round2(saiuTotal + value); saiuCount++;
    };
    var faturaPagaCasada = 0, faturaPagaSemCasamento = 0;
    entries.filter(function (e) {
      return inMonth(e.date) && e.amount < 0 && e.classification !== 'transferencia';
    }).forEach(function (e) {
      somaSaiu(e.account, round2(-e.amount));
      if (e.matchedInvoiceGroupKey) faturaPagaCasada = round2(faturaPagaCasada - e.amount);
      else if (isInvoicePaymentEntry(e)) faturaPagaSemCasamento = round2(faturaPagaSemCasamento - e.amount);
    });
    txOut.filter(function (t) {
      return inMonth(t.date) && !t.matchedStatementId && !invoiceTxCovered[t.id];
    }).forEach(function (t) {
      somaSaiu('Fora do extrato (dinheiro ou a confirmar)', t.amount);
    });
    var saiuPorConta = Object.keys(porContaMap).map(function (k) {
      return { account: k, total: porContaMap[k] };
    }).sort(function (a, b) { return b.total - a.total; });
    var sobra = round2(entrouLiquido + brutoTaxaAConfirmar - saiuTotal);

    /* ----- gastos do mês (compromisso, pago ou não) ----- */
    var occurrences = [];
    var realPurchaseKeys = {};
    arr(d.payables).forEach(function (p) {
      var m = meta(p);
      if (m.purchase_key && m.projected !== true && String(p.status || '') !== 'Cancelada') {
        realPurchaseKeys[m.purchase_key + '|' + m.installment_no] = true;
      }
    });
    arr(d.payables).filter(function (p) {
      return String(p.status || '') !== 'Cancelada' && num(p.amount) > 0 && dayKey(p.due_at || p.due);
    }).forEach(function (p) {
      var m = meta(p);
      if (m.purchase_key && m.projected === true && realPurchaseKeys[m.purchase_key + '|' + m.installment_no]) return;
      var due = dayKey(p.due_at || p.due);
      var invoice = isInvoicePayable(p);
      occurrences.push({
        date: due, month: due.slice(0, 7),
        name: p.supplier || p.description || 'Conta',
        description: p.description || p.supplier || 'Conta',
        amount: round2(p.amount), category: categoryOf(p, p.description),
        scope: scopeOf(p, p.description),
        source: invoice ? 'fatura' : 'conta',
        projected: m.projected === true || m.kind === 'installment_projection',
        installments: m.installments ? num(m.installments) : null,
        installmentNo: m.installment_no ? num(m.installment_no) : null,
        purchaseKey: m.purchase_key || null, cardName: m.card_name || null,
        fixedBill: m.kind === 'fixed_bill', payableId: p.id
      });
      /* Histórico guardado na conta fixa cadastrada vira evidência
         dos meses em que o extrato não mostra o pagamento. */
      if (m.kind === 'fixed_bill' && Array.isArray(m.history)) {
        m.history.forEach(function (h) {
          if (!/^\d{4}-\d{2}$/.test(String(h.month || '')) || !(num(h.total) > 0)) return;
          var alreadyInStatement = entries.some(function (e) {
            return e.amount < 0 && e.date.slice(0, 7) === h.month &&
              canonicalPayee(e.description).key === canonicalPayee(p.description).key;
          });
          if (alreadyInStatement || h.month === due.slice(0, 7)) return;
          occurrences.push({
            date: h.month + '-15', month: h.month,
            name: p.supplier || p.description, description: p.description,
            amount: round2(h.total), category: categoryOf(p, p.description),
            scope: scopeOf(p, p.description), source: 'historico',
            projected: false, installments: null, installmentNo: null,
            fixedBill: true, evidenceOnly: true
          });
        });
      }
    });
    entries.filter(function (e) {
      return e.amount < 0 && e.classification !== 'transferencia' &&
        !e.matchedInvoiceGroupKey && !e.matchedTxId;
    }).forEach(function (e) {
      /* Pagamento no extrato da mesma conta cadastrada que já entra
         pelo vencimento: conta uma vez no gasto do mês. */
      var payeeKey = canonicalPayee(e.description).key;
      var sameBill = occurrences.some(function (o) {
        return o.source === 'conta' && !o.evidenceOnly &&
          canonicalPayee(o.name).key === payeeKey &&
          (o.fixedBill || KNOWN_FIXED_KEYS.indexOf(payeeKey) >= 0) &&
          Math.abs(o.amount + e.amount) <= Math.max(1, o.amount * 0.02) &&
          Math.abs(daysBetween(o.date, e.date)) <= 45;
      });
      if (sameBill) return;
      var invoicePayment = isInvoicePaymentEntry(e);
      occurrences.push({
        date: e.date, month: e.date.slice(0, 7),
        name: e.description, description: e.description,
        amount: round2(-e.amount),
        category: invoicePayment ? 'Fatura de cartão' : e.category,
        scope: invoicePayment ? 'compartilhada' : e.scope,
        source: 'extrato', projected: false,
        installments: null, installmentNo: null, fixedBill: false,
        invoicePaymentUnmatched: invoicePayment
      });
    });
    txOut.filter(function (t) { return !t.payableId; }).forEach(function (t) {
      occurrences.push({
        date: t.date, month: t.date.slice(0, 7),
        name: t.description.replace(/^Baixa de comissão\s*—\s*/i, ''),
        description: t.description, amount: t.amount,
        category: t.type === 'commission' || t.kind === 'commission_payment' ? 'Equipe/comissão' : t.category,
        scope: t.scope, source: 'equipe', projected: false,
        installments: null, installmentNo: null, fixedBill: false
      });
    });

    var gastosMes = occurrences.filter(function (o) { return o.month === month && !o.evidenceOnly; });
    var gastosTotal = round2(gastosMes.reduce(function (s, o) { return s + o.amount; }, 0));
    var porCategoriaMap = {}, porEscopoMap = {};
    gastosMes.forEach(function (o) {
      if (!porCategoriaMap[o.category]) porCategoriaMap[o.category] = { name: o.category, total: 0, count: 0 };
      porCategoriaMap[o.category].total = round2(porCategoriaMap[o.category].total + o.amount);
      porCategoriaMap[o.category].count++;
      porEscopoMap[o.scope] = round2((porEscopoMap[o.scope] || 0) + o.amount);
    });
    var porCategoria = Object.keys(porCategoriaMap).map(function (k) { return porCategoriaMap[k]; })
      .sort(function (a, b) { return b.total - a.total; });
    var porEscopo = ['salao', 'pessoal', 'compartilhada', 'a_classificar'].map(function (scope) {
      return { scope: scope, label: SCOPE_LABELS[scope], total: round2(porEscopoMap[scope] || 0) };
    }).filter(function (x) { return x.total > 0; });

    var recurring = analyzeRecurring(occurrences);
    var tipoTotais = { fixo: 0, recorrente: 0, variavel: 0 };
    var gruposMes = [];
    recurring.forEach(function (g) {
      var totalMes = round2(g.occurrences.filter(function (o) {
        return o.month === month && !o.evidenceOnly;
      }).reduce(function (s, o) { return s + o.amount; }, 0));
      if (totalMes > 0) {
        g.totalMes = totalMes;
        tipoTotais[g.tipo] = round2(tipoTotais[g.tipo] + totalMes);
        gruposMes.push(g);
      }
    });
    gruposMes.sort(function (a, b) {
      var order = { fixo: 0, recorrente: 1, variavel: 2 };
      return order[a.tipo] - order[b.tipo] || b.totalMes - a.totalMes;
    });

    /* ----- contas a pagar agora ----- */
    var contaEntries = [];
    arr(d.payables).filter(function (p) {
      var m = meta(p);
      /* Previsão de fixa e a confirmar fora da falta de verdade. */
      if (m.kind === 'fixed_bill' && m.confirmation_state !== 'valor_confirmado') return false;
      if (m.confirmation_state === 'a_confirmar') return false;
      return String(p.status || '') !== 'Cancelada' && !isInvoicePayable(p);
    }).forEach(function (p) {
      var missing = round2(num(p.amount) - num(p.paid_amount));
      if (missing <= 0.005) return;
      contaEntries.push({
        label: p.description || p.supplier || 'Conta', due: dayKey(p.due_at || p.due),
        total: round2(p.amount), paid: round2(p.paid_amount), missing: missing, kind: 'conta'
      });
    });
    faturas.forEach(function (g) {
      if (g.missing <= 0.005 || !g.due || g.projected || g.confirmationState === 'a_confirmar') return;
      contaEntries.push({
        label: 'Fatura ' + g.cardName,
        due: g.due, total: g.total, paid: g.paidShown, missing: g.missing, kind: 'fatura'
      });
    });
    var bucket = function (filter) {
      var items = contaEntries.filter(filter).sort(function (a, b) { return String(a.due).localeCompare(String(b.due)); });
      return {
        items: items, count: items.length,
        total: round2(items.reduce(function (s, x) { return s + x.missing; }, 0))
      };
    };
    var contas = {
      vencidas: bucket(function (x) { return x.due && x.due < today; }),
      hoje: bucket(function (x) { return x.due === today; }),
      proximos7: bucket(function (x) { return x.due > today && x.due <= addDays(today, 7); }),
      proximos30: bucket(function (x) { return x.due > addDays(today, 7) && x.due <= addDays(today, 30); })
    };

    var avisos = [];
    if (brutoTaxaAConfirmar > 0) {
      avisos.push('Taxa do banco a confirmar em ' + money(brutoTaxaAConfirmar) +
        ' que entrou: a sobra está antes dessa taxa, porque ela não foi registrada.');
    }
    if (caiuSemDetalhe > 0) {
      avisos.push(money(caiuSemDetalhe) + ' caiu na conta pelo extrato sem comanda correspondente neste mês — ' +
        'entrou no líquido pelo valor que caiu; o bruto e a taxa desse valor não estão detalhados.');
    }
    if (faturaPagaSemCasamento > 0) {
      avisos.push(money(faturaPagaSemCasamento) + ' de pagamento de fatura no extrato não casou com fatura lançada: ' +
        'está contado como gasto uma vez e espera sua confirmação abaixo.');
    }
    var aClassificar = round2(porEscopoMap.a_classificar || 0);
    if (aClassificar > 0) {
      avisos.push(money(aClassificar) + ' de gasto do mês ainda está a classificar entre salão e pessoal.');
    }
    if (historicoConsolidado > 0) {
      avisos.push('O histórico consolidado de ' + money(historicoConsolidado) +
        ' ficou fora desta conta: são vendas de meses anteriores, já contadas mês a mês pelo extrato.');
    }

    return {
      month: month, today: today,
      entrou: {
        bruto: entrouBruto, taxas: entrouTaxas, liquido: entrouLiquido,
        brutoTaxaAConfirmar: brutoTaxaAConfirmar, caiuSemDetalhe: caiuSemDetalhe,
        count: entrouCount, origens: origens
      },
      saiu: {
        total: saiuTotal, count: saiuCount, porConta: saiuPorConta,
        faturaPagaCasada: faturaPagaCasada, faturaPagaSemCasamento: faturaPagaSemCasamento
      },
      sobra: sobra,
      gastos: { total: gastosTotal, porCategoria: porCategoria, porEscopo: porEscopo, ocorrencias: gastosMes },
      contas: contas,
      faturas: faturas,
      faturasMes: faturas.filter(function (g) {
        if (g.confirmationState === 'a_confirmar') return false;
        return g.due && (g.due.slice(0, 7) === month ||
          (g.missing > 0.005 && g.due < month + '-01') ||
          (g.missing > 0.005 && g.due >= today && daysBetween(today, g.due) <= 30));
      }),
      pagamentosFaturaSemCasamento: pagamentosFaturaSemCasamento,
      recorrentes: { grupos: recurring, gruposMes: gruposMes, totaisMes: tipoTotais },
      historicoConsolidado: historicoConsolidado,
      avisos: avisos
    };
  }

  /* Topo das Contas a Pagar: agrupado por vencimento, fatura como
     uma conta só. O restante da tela continua como estava. */
  function payablesTopGroups(d, rowsOverride) {
    var data = rowsOverride && rowsOverride.length
      ? { payables: rowsOverride, cardInvoices: d.cardInvoices, financialTransactions: d.financialTransactions }
      : d;
    var entries = statementEntries(data);
    var faturas = groupInvoices(data);
    matchInvoicePayments(faturas, entries);
    var byDue = {};
    var add = function (due, label, total, paid, missing) {
      if (!due) due = 'sem-data';
      if (!byDue[due]) byDue[due] = { due: due, count: 0, total: 0, paid: 0, missing: 0, labels: [] };
      var g = byDue[due];
      g.count++;
      g.total = round2(g.total + total);
      g.paid = round2(g.paid + paid);
      g.missing = round2(g.missing + missing);
      if (g.labels.length < 3) g.labels.push(label);
    };
    arr(data.payables).filter(function (p) {
      var m = meta(p);
      if (m.kind === 'fixed_bill' && m.confirmation_state !== 'valor_confirmado') return false;
      if (m.confirmation_state === 'a_confirmar') return false;
      return String(p.status || '') !== 'Cancelada' && !isInvoicePayable(p);
    }).forEach(function (p) {
      var paid = round2(p.paid_amount != null ? p.paid_amount : p.total_paid);
      add(dayKey(p.due_at || p.due), p.description || p.supplier || 'Conta',
        round2(p.amount), paid, round2(Math.max(0, num(p.amount) - paid)));
    });
    faturas.forEach(function (g) {
      if (g.projected || g.confirmationState === 'a_confirmar' || g.missing <= 0.005) return;
      add(g.due, 'Fatura ' + g.cardName, g.total, g.paidShown, g.missing);
    });
    return Object.keys(byDue).map(function (k) { return byDue[k]; })
      .sort(function (a, b) { return String(a.due).localeCompare(String(b.due)); });
  }

  /* ===== tela ===== */
  var STYLE = '' +
    '.fs-wrap{display:grid;gap:14px;padding:2px 0 20px;color:#2b2135;max-width:100%;box-sizing:border-box}' +
    '.fs-wrap *{box-sizing:border-box;min-width:0}' +
    '.fs-wrap h2{margin:2px 0 4px;color:#4c1d95;font-size:26px;line-height:1.15}' +
    '.fs-wrap h3{margin:0 0 8px;color:#4c1d95;font-size:16px}' +
    '.fs-sub{margin:0;color:#6f6478;font-size:13px;line-height:1.45}' +
    '.fs-month{display:grid;grid-template-columns:44px 1fr 44px;gap:8px;align-items:stretch}' +
    '.fs-month button{border:1px solid #e3d5ef;background:#fff;border-radius:12px;font-size:20px;color:#64229c;cursor:pointer;min-height:48px}' +
    '.fs-month-mid{display:grid;gap:2px;text-align:center;background:linear-gradient(135deg,#3b145f,#64229c);color:#fff;border-radius:14px;padding:8px}' +
    '.fs-month-mid small{font-size:11px;opacity:.85}.fs-month-mid b{font-size:17px}' +
    '.fs-month-mid input{border:0;border-radius:8px;padding:5px;text-align:center;font:inherit;font-size:13px;width:100%}' +
    '.fs-today{width:100%;border:1px solid #e3d5ef;background:#faf6fd;border-radius:12px;padding:9px;font-weight:700;color:#64229c;cursor:pointer}' +
    '.fs-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}' +
    '.fs-metric{border-radius:15px;padding:13px;background:#f4eafa;display:grid;gap:4px}' +
    '.fs-metric small{font-weight:700;color:#64586d;font-size:12px}.fs-metric b{font-size:21px;color:#4c1d95;overflow-wrap:anywhere}' +
    '.fs-metric span{font-size:11px;color:#7b7180;line-height:1.35}' +
    '.fs-metric.good{background:#e9f7ec}.fs-metric.good b{color:#1e6b34}' +
    '.fs-metric.warn{background:#fff3e0}.fs-metric.warn b{color:#9a5b00}' +
    '.fs-metric.bad{background:#fff0ed}.fs-metric.bad b{color:#a32f2f}' +
    '.fs-metric.gold{background:linear-gradient(135deg,#fff6da,#f7e7ae)}.fs-metric.gold b{color:#7a5200}' +
    '.fs-card{border:1px solid #e7ddea;border-radius:16px;padding:14px;background:#fff;display:grid;gap:9px}' +
    '.fs-row{display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:5px 0;border-bottom:1px dashed #eee3f2}' +
    '.fs-row:last-child{border-bottom:0}.fs-row b{white-space:nowrap}.fs-row span{color:#574b63}' +
    '.fs-note{font-size:12px;color:#776a82;line-height:1.5;margin:0}' +
    '.fs-alert{border:1px solid #e8cf9a;background:#fff8e6;color:#7a5200;border-radius:13px;padding:11px;font-size:12.5px;line-height:1.5}' +
    '.fs-bar{display:grid;gap:4px;font-size:12.5px}' +
    '.fs-bar-top{display:flex;justify-content:space-between;gap:10px}.fs-bar-top b{white-space:nowrap}' +
    '.fs-track{height:10px;border-radius:999px;background:#f0e6f7;overflow:hidden}' +
    '.fs-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#b8860b,#e5c158)}' +
    '.fs-fill.purple{background:linear-gradient(90deg,#64229c,#a632d8)}' +
    '.fs-fill.green{background:linear-gradient(90deg,#2e7d46,#63b87a)}' +
    '.fs-fill.red{background:linear-gradient(90deg,#b94332,#e08a7d)}' +
    '.fs-tag{display:inline-flex;padding:3px 8px;border-radius:999px;font-size:10.5px;font-weight:800;background:#f0e6fa;color:#64229c;white-space:nowrap}' +
    '.fs-tag.gold{background:#f7e7ae;color:#7a5200}.fs-tag.green{background:#dff2e3;color:#236c39}' +
    '.fs-tag.red{background:#ffe2dd;color:#ad3326}.fs-tag.grey{background:#eee9f0;color:#5f5568}' +
    '.fs-item{display:grid;gap:3px;padding:8px 0;border-bottom:1px dashed #eee3f2;font-size:13px}' +
    '.fs-item:last-child{border-bottom:0}' +
    '.fs-item-top{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}' +
    '.fs-item-top b{overflow-wrap:anywhere}.fs-item-top strong{white-space:nowrap;color:#4c1d95}' +
    '.fs-evidence{font-size:11.5px;color:#776a82;line-height:1.45}' +
    '.fs-actions{display:grid;gap:8px}.fs-actions button{width:100%;min-height:48px;border-radius:13px;border:1px solid #e3d5ef;background:#fff;font-weight:800;color:#64229c;cursor:pointer;font-size:14px;padding:10px}' +
    '.fs-actions button.primary{border:0;background:linear-gradient(90deg,#64229c,#a632d8);color:#fff}' +
    '.fs-details summary{cursor:pointer;font-weight:800;color:#64229c;font-size:13.5px;padding:4px 0}' +
    '.fs-progress{height:12px;border-radius:999px;background:#f0e6f7;overflow:hidden}' +
    '.fs-progress i{display:block;height:100%;background:linear-gradient(90deg,#2e7d46,#63b87a)}' +
    '.fs-buckets{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}' +
    '@media(max-width:360px){.fs-metric b{font-size:18px}.fs-wrap h2{font-size:23px}}';
  function ensureStyle() {
    try {
      if (typeof document === 'undefined' || !document.head || document.getElementById('eddu-fin-simples-style')) return;
      var style = document.createElement('style');
      style.id = 'eddu-fin-simples-style';
      style.textContent = STYLE;
      document.head.appendChild(style);
    } catch (_) {}
  }
  var bar = function (label, value, max, kind, sub) {
    var pct = max > 0 ? Math.max(2, Math.min(100, Math.round(value / max * 100))) : 0;
    return '<div class="fs-bar"><div class="fs-bar-top"><span>' + esc(label) +
      (sub ? ' <span class="fs-evidence">' + esc(sub) + '</span>' : '') + '</span><b>' + money(value) + '</b></div>' +
      '<div class="fs-track"><div class="fs-fill ' + (kind || '') + '" style="width:' + pct + '%"></div></div></div>';
  };
  var metric = function (label, value, kind, sub) {
    return '<div class="fs-metric ' + (kind || '') + '"><small>' + esc(label) + '</small><b>' + value + '</b>' +
      (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>';
  };
  var row = function (label, value) {
    return '<div class="fs-row"><span>' + esc(label) + '</span><b>' + value + '</b></div>';
  };
  function selectedMonth() {
    if (!/^\d{4}-\d{2}$/.test(String(window.__EDDU_FIN_MONTH || ''))) {
      var now = new Date();
      window.__EDDU_FIN_MONTH = now.getFullYear() + '-' + pad(now.getMonth() + 1);
    }
    return window.__EDDU_FIN_MONTH;
  }
  window.edduFinSimplesShift = function (delta) {
    window.__EDDU_FIN_MONTH = delta === 0
      ? (function () { var n = new Date(); return n.getFullYear() + '-' + pad(n.getMonth() + 1); })()
      : shiftMonth(selectedMonth(), delta);
    window.__EDDU_FIN_ROUTE = 'finance';
    if (typeof window.render === 'function') window.render('finance');
  };
  window.edduFinSimplesMonth = function (value) {
    if (/^\d{4}-\d{2}$/.test(String(value || ''))) window.__EDDU_FIN_MONTH = value;
    window.__EDDU_FIN_ROUTE = 'finance';
    if (typeof window.render === 'function') window.render('finance');
  };
  function syncWarnings() {
    var out = '';
    if (window.__EDDU_NEON_CONNECTED !== true) {
      out += '<div class="fs-alert">Os dados ainda não atualizaram nesta sessão — os valores podem estar vazios ou velhos. ' +
        '<button type="button" class="fs-today" onclick="edduFinSync&&edduFinSync()">Atualizar agora</button></div>';
    }
    var status = window.__EDDU_NEON_ENTITY_STATUS || {};
    var truncated = ['payments', 'payables', 'card_invoices', 'financial_transactions']
      .filter(function (e) { return status[e] && status[e].truncated; });
    if (truncated.length) {
      out += '<div class="fs-alert">⚠ A lista de registros chegou no limite de leitura desta tela: ' +
        'meses antigos podem estar incompletos aqui. O extrato conferido continua valendo.</div>';
    }
    return out;
  }
  function bucketCard(title, bucket, kind) {
    return '<div class="fs-metric ' + kind + '"><small>' + esc(title) + '</small><b>' + money(bucket.total) + '</b>' +
      '<span>' + bucket.count + ' conta(s) · falta pagar</span></div>' +
      (bucket.items.length
        ? '<div style="grid-column:1/-1">' + bucket.items.slice(0, 4).map(function (x) {
            return '<div class="fs-item"><div class="fs-item-top"><b>' + esc(x.label) + '</b><strong>' + money(x.missing) + '</strong></div>' +
              '<span class="fs-evidence">vence ' + fmtDay(x.due) + ' · total ' + money(x.total) + ' · já pago ' + money(x.paid) + '</span></div>';
          }).join('') +
          (bucket.items.length > 4 ? '<p class="fs-note">…e mais ' + (bucket.items.length - 4) + ' conta(s) em Contas a Pagar.</p>' : '') + '</div>'
        : '');
  }
  function invoiceCard(g, allGroups, recurring) {
    var pct = g.total > 0 ? Math.min(100, Math.round(g.paidShown / g.total * 100)) : 0;
    var statusTag = g.missing <= 0.005 && g.total > 0
      ? '<span class="fs-tag green">paga ✓</span>'
      : g.partial ? '<span class="fs-tag gold">paga em parte</span>'
      : g.projected ? '<span class="fs-tag grey">parcelas projetadas</span>'
      : '<span class="fs-tag red">falta pagar</span>';
    var partials = g.statementPayments.length
      ? '<h3 style="font-size:13.5px;margin-top:6px">Pagamentos que apareceram no extrato</h3>' +
        g.statementPayments.map(function (p) {
          return '<div class="fs-item"><div class="fs-item-top"><b>' + fmtDay(p.date) + ' · ' + esc(p.account) + '</b><strong>' + money(p.amount) + '</strong></div>' +
            '<span class="fs-evidence">' + esc(p.description) + '<br>Por que casou: ' + esc(p.evidence) +
            ' · <b>' + esc(p.confidence) + '</b>' +
            (p.confidence.indexOf('a confirmar') >= 0 ? '<br>Ainda NÃO abatido da falta — confirme em Contas a Pagar.' : '') +
            '</span></div>';
        }).join('')
      : g.itemsPaid > 0
        ? '<p class="fs-note">Já pago registrado nas contas desta fatura: ' + money(g.itemsPaid) +
          ' (sem o detalhe de data nesta tela).</p>'
        : '<p class="fs-note">Nenhum pagamento desta fatura apareceu no extrato guardado ainda.</p>';
    var maxCategory = g.byCategory.length ? g.byCategory[0].total : 0;
    var recurringInInvoice = [];
    var seen = {};
    g.items.forEach(function (item) {
      var payeeKey = canonicalPayee(item.supplier).key;
      recurring.forEach(function (r) {
        if (r.payeeKey === payeeKey && r.tipo !== 'variavel' && !seen[r.key]) {
          seen[r.key] = true;
          recurringInInvoice.push(r);
        }
      });
    });
    var history = allGroups.filter(function (other) {
      return norm(other.cardName) === norm(g.cardName) && other.key !== g.key;
    }).sort(function (a, b) { return String(b.due).localeCompare(String(a.due)); }).slice(0, 6);
    return '<div class="fs-card"><div class="fs-item-top"><h3 style="margin:0">💳 Fatura ' + esc(g.cardName) +
      (g.cardLast4 ? ' · final ' + esc(g.cardLast4) : '') + '</h3>' + statusTag + '</div>' +
      '<p class="fs-sub">Vence ' + fmtDay(g.due) + ' · ' + g.items.length + ' item(ns) detalhado(s) · total pela ' + esc(g.totalSource) + '</p>' +
      row('Total da fatura', money(g.total)) +
      row('Já pago (' + g.paidSource + ')', money(g.paidShown)) +
      row('Falta pagar', money(g.missing)) +
      (g.overpaid > 0 ? row('⚠ Pago acima do total no extrato', money(g.overpaid)) : '') +
      '<div class="fs-progress"><i style="width:' + pct + '%"></i></div>' +
      '<p class="fs-note">' + pct + '% paga.' +
      (g.statementPaid > 0 && g.itemsPaid > 0
        ? ' Pagamento no extrato (' + money(g.statementPaid) + ') e nas contas da fatura (' + money(g.itemsPaid) +
          ') não foram somados, para não contar o mesmo pagamento duas vezes — se foram pagamentos diferentes, me avise para ajustar.'
        : '') + '</p>' +
      partials +
      '<details class="fs-details"><summary>Ver itens, categorias e maiores compras</summary>' +
      (g.byCategory.length
        ? '<h3 style="font-size:13.5px;margin-top:8px">Itens por categoria</h3>' +
          g.byCategory.map(function (c) { return bar(c.name, c.total, maxCategory, 'purple', c.count + ' item(ns)'); }).join('')
        : '<p class="fs-note">Esta fatura foi lançada sem os itens detalhados.</p>') +
      (Object.keys(g.byScope).length
        ? '<h3 style="font-size:13.5px;margin-top:8px">Salão × pessoal nesta fatura</h3>' +
          ['salao', 'pessoal', 'compartilhada', 'a_classificar'].filter(function (s) { return g.byScope[s] > 0; })
            .map(function (s) { return row(SCOPE_LABELS[s], money(g.byScope[s])); }).join('')
        : '') +
      (g.largest.length
        ? '<h3 style="font-size:13.5px;margin-top:8px">Maiores compras</h3>' + g.largest.map(function (item) {
            return '<div class="fs-item"><div class="fs-item-top"><b>' + esc(item.description) + '</b><strong>' + money(item.amount) + '</strong></div>' +
              '<span class="fs-evidence">' + esc(item.category) + ' · ' + esc(SCOPE_LABELS[item.scope]) +
              (item.installments ? ' · parcela ' + item.installmentNo + '/' + item.installments : '') +
              (item.creditApplied > 0 ? ' · estorno abatido ' + money(item.creditApplied) : '') + '</span></div>';
          }).join('')
        : '') +
      (recurringInInvoice.length
        ? '<h3 style="font-size:13.5px;margin-top:8px">Recorrentes nesta fatura</h3>' + recurringInInvoice.map(function (r) {
            return '<div class="fs-item"><div class="fs-item-top"><b>' + esc(r.name) + '</b><span class="fs-tag">' + esc(r.badge) + '</span></div>' +
              '<span class="fs-evidence">Evidência: ' + esc(r.evidence) + '</span></div>';
          }).join('')
        : '') +
      (history.length
        ? '<h3 style="font-size:13.5px;margin-top:8px">Histórico deste cartão</h3>' + history.map(function (h) {
            return row('Vence ' + fmtDay(h.due) + (h.projected ? ' (projeção)' : ''),
              money(h.total) + ' · pago ' + money(h.paidShown) + ' · falta ' + money(h.missing));
          }).join('')
        : '') +
      '</details></div>';
  }

  function financeSimplesView() {
    ensureStyle();
    var month = selectedMonth();
    var x = computeFinance(window.data || {}, month, new Date());
    var maxCategory = x.gastos.porCategoria.length ? x.gastos.porCategoria[0].total : 0;
    var maxEscopo = x.gastos.porEscopo.length
      ? Math.max.apply(null, x.gastos.porEscopo.map(function (s) { return s.total; })) : 0;
    var tipoLabel = { fixo: 'Fixo provável', recorrente: 'Recorrente', variavel: 'Variável' };
    var tipoTag = { fixo: 'gold', recorrente: '', variavel: 'grey' };
    return '<div class="fs-wrap"><div><h2>💰 Dinheiro do salão</h2>' +
      '<p class="fs-sub">Quanto entrou, quanto o banco ficou, quanto saiu e quanto sobrou — ' +
      'só com o que está registrado. O que não dá para saber aparece como <b>a confirmar</b>.</p></div>' +
      '<div class="fs-month"><button type="button" aria-label="Mês anterior" onclick="edduFinSimplesShift(-1)">‹</button>' +
      '<div class="fs-month-mid"><small>Mês escolhido</small><b>' + esc(monthLabel(month)) + '</b>' +
      '<input type="month" value="' + esc(month) + '" onchange="edduFinSimplesMonth(this.value)" aria-label="Escolher mês"></div>' +
      '<button type="button" aria-label="Próximo mês" onclick="edduFinSimplesShift(1)">›</button></div>' +
      '<button type="button" class="fs-today" onclick="edduFinSimplesShift(0)">Voltar para este mês</button>' +
      syncWarnings() +
      '<div class="fs-metrics">' +
      metric('Entrou bruto (antes da taxa)', money(x.entrou.bruto), 'good', x.entrou.count + ' recebimento(s) no mês') +
      metric('Taxa que o banco ficou', '− ' + money(x.entrou.taxas), 'warn',
        x.entrou.brutoTaxaAConfirmar > 0 ? 'mais taxa a confirmar em ' + money(x.entrou.brutoTaxaAConfirmar) : 'taxa conhecida de tudo que entrou') +
      metric('Entrou líquido (de verdade)', money(x.entrou.liquido), 'good',
        x.entrou.caiuSemDetalhe > 0 ? 'inclui ' + money(x.entrou.caiuSemDetalhe) + ' que caiu pelo extrato' : 'bruto menos a taxa') +
      metric('Saiu da conta', '− ' + money(x.saiu.total), 'warn', x.saiu.count + ' pagamento(s) no mês') +
      metric(x.sobra >= 0 ? 'Sobrou no mês' : 'Faltou no mês', money(Math.abs(x.sobra)), x.sobra >= 0 ? 'gold' : 'bad',
        x.entrou.brutoTaxaAConfirmar > 0 ? 'antes da taxa a confirmar' : 'líquido que entrou menos o que saiu') +
      metric('Gastos do mês (contas e compras)', money(x.gastos.total), '',
        'pago ou ainda a pagar; por isso pode diferir do que já saiu') +
      '</div>' +
      x.avisos.map(function (a) { return '<div class="fs-alert">' + esc(a) + '</div>'; }).join('') +

      '<div class="fs-card"><h3>De onde veio o dinheiro</h3>' +
      (x.entrou.origens.length ? x.entrou.origens.map(function (o) {
        return '<div class="fs-item"><div class="fs-item-top"><b>' + esc(o.bank) + ' · ' + esc(o.method) + '</b>' +
          '<strong>' + money(o.liquido + o.brutoTaxaAConfirmar) + '</strong></div>' +
          '<span class="fs-evidence">' + o.count + ' recebimento(s)' +
          (o.bruto > 0 ? ' · bruto ' + money(o.bruto) : '') +
          (o.taxas > 0 ? ' · taxa − ' + money(o.taxas) : '') +
          (o.liquido > 0 ? ' · líquido ' + money(o.liquido) : '') +
          (o.brutoTaxaAConfirmar > 0 ? ' · taxa a confirmar sobre ' + money(o.brutoTaxaAConfirmar) : '') +
          (o.caiuSemDetalhe > 0 ? ' · caiu pelo extrato ' + money(o.caiuSemDetalhe) : '') +
          '</span></div>';
      }).join('') : '<p class="fs-note">Nada entrou neste mês ainda.</p>') + '</div>' +

      '<div class="fs-card"><h3>Para onde saiu o dinheiro</h3>' +
      (x.saiu.porConta.length ? x.saiu.porConta.map(function (c) {
        return row('Conta ' + c.account, money(c.total));
      }).join('') : '<p class="fs-note">Nada saiu neste mês ainda.</p>') +
      (x.saiu.faturaPagaCasada > 0
        ? '<p class="fs-note">Desse total, ' + money(x.saiu.faturaPagaCasada) +
          ' foi pagamento de fatura que casou com fatura lançada: é a liquidação das compras, ' +
          'não uma despesa nova — por isso não entra de novo nos gastos abaixo.</p>' : '') +
      '</div>' +

      '<div class="fs-card"><h3>Gastos do mês por categoria</h3>' +
      '<p class="fs-note">Contas e compras do mês (fatura detalhada item a item), pagas ou ainda a pagar.</p>' +
      (x.gastos.porCategoria.length
        ? x.gastos.porCategoria.slice(0, 10).map(function (c) {
            return bar(c.name, c.total, maxCategory, '', c.count + ' lançamento(s)');
          }).join('') +
          (x.gastos.porCategoria.length > 10
            ? '<p class="fs-note">…e mais ' + (x.gastos.porCategoria.length - 10) + ' categoria(s).</p>' : '')
        : '<p class="fs-note">Nenhum gasto lançado neste mês.</p>') +
      (x.gastos.porEscopo.length
        ? '<h3 style="margin-top:8px">Salão × pessoal</h3>' + x.gastos.porEscopo.map(function (s) {
            return bar(s.label, s.total, maxEscopo,
              s.scope === 'salao' ? 'purple' : s.scope === 'pessoal' ? 'green' : s.scope === 'a_classificar' ? 'red' : '');
          }).join('') +
          '<p class="fs-note">Conta única de casa + salão fica inteira em “casa + salão” até o rateio ser confirmado — nenhum rateio é inventado.</p>'
        : '') + '</div>' +

      '<div class="fs-card"><h3>Fixo, recorrente ou variável?</h3>' +
      '<p class="fs-note">Nem tudo é despesa fixa. A separação usa a evidência dos meses: ' +
      'em quantos meses apareceu e com quais valores. O que não fecha fica <b>a confirmar</b>.</p>' +
      '<div class="fs-metrics">' +
      metric('Fixo provável no mês', money(x.recorrentes.totaisMes.fixo), 'gold') +
      metric('Recorrente no mês', money(x.recorrentes.totaisMes.recorrente), '') +
      metric('Variável no mês', money(x.recorrentes.totaisMes.variavel), '') +
      '</div>' +
      (x.recorrentes.gruposMes.length ? x.recorrentes.gruposMes.slice(0, 14).map(function (g) {
        return '<div class="fs-item"><div class="fs-item-top"><b>' + esc(g.name) + '</b>' +
          '<span><span class="fs-tag ' + tipoTag[g.tipo] + '">' + esc(tipoLabel[g.tipo]) + '</span> <strong>' + money(g.totalMes) + '</strong></span></div>' +
          '<span class="fs-evidence">' + esc(g.badge) + ' · ' + esc(g.category) + ' · ' + esc(SCOPE_LABELS[g.scope]) +
          '<br>Evidência: ' + esc(g.evidence) + '</span></div>';
      }).join('') +
        (x.recorrentes.gruposMes.length > 14
          ? '<p class="fs-note">…e mais ' + (x.recorrentes.gruposMes.length - 14) + ' gasto(s) variável(is)/recorrente(s) no mês.</p>' : '')
        : '<p class="fs-note">Nenhum gasto do mês para separar ainda.</p>') + '</div>' +

      '<div class="fs-card"><h3>Contas a pagar agora</h3>' +
      '<p class="fs-note">A partir de hoje (' + fmtDay(x.today) + '), fatura conta como uma conta só.</p>' +
      '<div class="fs-buckets">' +
      bucketCard('⚠ Vencidas', x.contas.vencidas, x.contas.vencidas.count ? 'bad' : 'good') +
      bucketCard('Vence hoje', x.contas.hoje, x.contas.hoje.count ? 'warn' : 'good') +
      bucketCard('Nos próximos 7 dias', x.contas.proximos7, '') +
      bucketCard('De 8 a 30 dias', x.contas.proximos30, '') +
      '</div>' +
      '<button type="button" class="fs-today" onclick="openSheet(\'payables\')">Ver todas as contas a pagar ›</button></div>' +

      '<div class="fs-card"><h3>Faturas de cartão</h3>' +
      '<p class="fs-note">Faturas do mês escolhido, as anteriores que ainda faltam pagar e as que vencem nos próximos 30 dias, ' +
      'com o que já apareceu pago no extrato (inclusive pagamento parcial).</p></div>' +
      (x.faturasMes.length
        ? x.faturasMes.map(function (g) { return invoiceCard(g, x.faturas, x.recorrentes.grupos); }).join('')
        : '<div class="fs-card"><p class="fs-note">Nenhuma fatura vencendo neste mês e nenhuma anterior em aberto.</p></div>') +
      (x.pagamentosFaturaSemCasamento.length
        ? '<div class="fs-card"><h3>⚠ Pagamento de fatura a confirmar</h3>' +
          '<p class="fs-note">Estes pagamentos apareceram no extrato, mas não casaram com uma fatura lançada ' +
          'com evidência suficiente. Estão contados como gasto uma vez; confirme de qual fatura são.</p>' +
          x.pagamentosFaturaSemCasamento.slice(0, 8).map(function (p) {
            return '<div class="fs-item"><div class="fs-item-top"><b>' + fmtDay(p.date) + ' · ' + esc(p.account) + '</b><strong>' + money(p.amount) + '</strong></div>' +
              '<span class="fs-evidence">' + esc(p.description) + '<br>' + esc(p.reason) + ' — <b>a confirmar</b></span></div>';
          }).join('') + '</div>'
        : '') +

      '<div class="fs-actions">' +
      '<button type="button" class="primary" onclick="openSheet(\'payables\')">💸 Contas a pagar</button>' +
      '<button type="button" onclick="openSheet(\'cardInvoices\')">💳 Lançar fatura de cartão</button>' +
      '<button type="button" onclick="openSheet(\'bankReconciliation\')">🏦 Conferir com o extrato</button>' +
      '<button type="button" onclick="openSheet(\'receivables\')">Quem deve para o salão</button>' +
      '<button type="button" onclick="openSheet(\'gestaoFinanceira\')">Meta, reserva e onde está vazando</button>' +
      '<button type="button" onclick="openSheet(\'alertasCentral\')">🔔 O que depende de você</button>' +
      '</div></div>';
  }

  var priorFinance = views.finance;
  views.finance = financeSimplesView;
  views.financeSimples = financeSimplesView;
  if (typeof priorFinance === 'function' && !views.financeGestao) views.financeGestao = priorFinance;

  /* Contas a Pagar: topo agrupado por vencimento, sem reconstruir
     a tela — o restante continua exatamente como estava. */
  if (typeof views.payables === 'function' && !views.payables.__edduFinSimples) {
    var priorPayables = views.payables;
    var wrappedPayables = function () {
      ensureStyle();
      var rows = window.__EDDU_PAYABLES_UI && Array.isArray(window.__EDDU_PAYABLES_UI.rows)
        ? window.__EDDU_PAYABLES_UI.rows : [];
      var groups = payablesTopGroups(window.data || {}, rows);
      var today = dayKey(new Date());
      var relevant = groups.filter(function (g) {
        return g.missing > 0.005 && (g.due === 'sem-data' || g.due <= addDays(today, 60));
      });
      var overdue = relevant.filter(function (g) { return g.due !== 'sem-data' && g.due < today; });
      var upcoming = relevant.filter(function (g) { return g.due === 'sem-data' || g.due >= today; }).slice(0, 8);
      var shown = overdue.concat(upcoming);
      var top = shown.length
        ? '<div class="fs-wrap" style="gap:10px"><div class="fs-card"><h3>Resumo por vencimento</h3>' +
          '<p class="fs-note">Fatura de cartão entra como uma conta só por vencimento. ' +
          'A lista completa, com pagamento e edição, continua logo abaixo.</p>' +
          shown.map(function (g) {
            return '<div class="fs-item"><div class="fs-item-top"><b>' +
              (g.due === 'sem-data' ? 'Sem vencimento' : 'Vence ' + fmtDay(g.due)) +
              (g.due !== 'sem-data' && g.due < today ? ' <span class="fs-tag red">vencido</span>' : '') +
              (g.due === today ? ' <span class="fs-tag gold">hoje</span>' : '') +
              '</b><strong>falta ' + money(g.missing) + '</strong></div>' +
              '<span class="fs-evidence">' + g.count + ' conta(s): ' + esc(g.labels.join(' · ')) +
              '<br>total ' + money(g.total) + ' · já pago ' + money(g.paid) + ' · falta ' + money(g.missing) + '</span></div>';
          }).join('') + '</div></div>'
        : '';
      var html = String(priorPayables.apply(this, arguments));
      return top + html.replace(/Neon/g, 'sistema');
    };
    wrappedPayables.__edduFinSimples = true;
    views.payables = wrappedPayables;
  }

  window.__EDDU_FIN_SIMPLES__ = {
    computeFinance: computeFinance,
    groupInvoices: groupInvoices,
    matchInvoicePayments: matchInvoicePayments,
    analyzeRecurring: analyzeRecurring,
    categorizeExpense: categorizeExpense,
    canonicalPayee: canonicalPayee,
    paymentMoney: paymentMoney,
    statementEntries: statementEntries,
    payablesTopGroups: payablesTopGroups
  };
  window.EDDU_FINANCEIRO_SIMPLES_READY = true;
})();
