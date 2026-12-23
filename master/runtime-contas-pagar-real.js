/* ED & DU — Contas a Pagar REAL (produção, 23/12/2026, reorganização autorizada por Carlos)
 *
 * Regra única: só é "falta de verdade" obrigação com fonte + evidência.
 *  1. Fatura fechada  -> UMA obrigação (total oficial do card_invoices;
 *     itens são detalhe, nunca contas separadas). Falta = total - pago
 *     CONFIRMADO. Pagamento provável no extrato NÃO abate: aparece como
 *     "a confirmar" com a falta que restaria se confirmar.
 *  2. Conta manual/boleto -> obrigação (fonte: lançamento manual/anexo).
 *  3. Fixa CONFIRMADA (Carlos confirmou o cadastro) -> seção própria,
 *     valor PREVISTO, subtotal separado da falta real.
 *  4. Fixa PROVÁVEL (detectada no extrato) -> seção "a confirmar",
 *     NUNCA cria conta, NUNCA entra em total de falta.
 *  5. Parcela projetada de fatura futura -> "compromisso futuro",
 *     separado; não é vencida nem falta de hoje.
 *  6. Cancelada/desativada/dispensada -> histórico recolhido, fora de
 *     todos os totais, com motivo. Nada é apagado.
 *
 * Entrada: linhas como já existem no Neon (payables, cardInvoices,
 * financialTransactions de extrato). Saída: modelo puro testável.
 * Sem dependências; roda no navegador e no Node (testes).
 */
(function (root) {
  'use strict';
  var round2 = function (v) { return Math.round((Number(v) || 0) * 100) / 100; };
  var arr = function (v) { return Array.isArray(v) ? v : []; };
  var meta = function (r) { return r && r.metadata && typeof r.metadata === 'object' ? r.metadata : {}; };
  var day = function (v) { var s = String(v || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''; };
  var norm = function (v) {
    return String(v == null ? '' : v).toLowerCase().normalize('NFD')
      .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  var KNOWN = [
    { key: 'aluguel-suely', name: 'Aluguel — Suely', test: function (d) { return d.indexOf('suely') >= 0; } },
    { key: 'internet-vivo', name: 'Internet Vivo (casa + salão)', test: function (d) { return /(^| )vivo( |$)|telefonica/.test(d); } },
    { key: 'luz-enel', name: 'Luz — Enel (casa + salão)', test: function (d) { return d.indexOf('enel') >= 0; } },
    { key: 'agua-sabesp', name: 'Água — Sabesp (casa + salão)', test: function (d) { return d.indexOf('sabesp') >= 0; } },
    { key: 'condominio', name: 'Condomínio', test: function (d) { return d.indexOf('condominio') >= 0; } },
    { key: 'faculdade', name: 'Faculdade', test: function (d) { return /faculdade|universidade|anhanguera|unip|estacio|uninove|mackenzie/.test(d); } },
    { key: 'terapia-william', name: 'Terapia — William', test: function (d) { return /william panf/.test(d); } },
    { key: 'academia', name: 'Academia', test: function (d) { return /academia|totalpass|smart ?fit|bluefit|wellhub/.test(d); } },
    { key: 'das-simples', name: 'DAS — Simples Nacional', test: function (d) { return /das simples|simples nacional/.test(d); } }
  ];
  function payeeKey(description) {
    var d = norm(description);
    for (var i = 0; i < KNOWN.length; i++) if (KNOWN[i].test(d)) return KNOWN[i];
    var base = d.replace(/^(transferencia enviada pelo pix|transferencia enviada|pix enviado|pagamento de boleto efetuado|pagamento de boleto|pagamento efetuado|pagamento|boleto|compra no cartao|compra|debito automatico|debito) /, '')
      .split(' ').filter(function (w) { return w.length > 2 && !/^\d+$/.test(w); }).slice(0, 4).join(' ');
    return { key: 'rec-' + (base || d.slice(0, 30)).replace(/ /g, '-'), name: String(description || base).slice(0, 60) };
  }
  function isInvoiceItem(p) {
    var m = meta(p);
    return p.card_invoice === true || !!m.invoice_id || !!m.invoice_key ||
      m.kind === 'invoice_purchase' || m.kind === 'installment_projection';
  }
  function isProjected(p) { var m = meta(p); return m.projected === true || m.kind === 'installment_projection'; }
  function statementOut(t) {
    var m = meta(t);
    if (!(t.type === 'bank_statement' || m.kind === 'bank_statement' || String(t.status || '') === 'statement')) return null;
    var signed = m.signed_amount != null ? Number(m.signed_amount)
      : (t.direction === 'out' ? -Math.abs(Number(t.amount) || 0) : Number(t.amount) || 0);
    if (!(signed < 0)) return null;
    return {
      id: t.id, date: day(t.paid_at || t.due_date || t.created_at),
      description: t.description || '', amount: round2(-signed),
      account: m.account || m.bank || 'Conta não informada',
      classification: m.classification || t.category || null,
      invoicePayment: m.invoice_payment === true || /pagamento (de |da |do )?fatura|pagto fatura|fatura cartao|picpay instituicao|cartao brb|banco csf|banco afinz|sicredi vale|banco digio/.test(norm(t.description)),
      invoiceMatchedNote: m.invoice_matched || null,
      invoiceId: m.invoice_id || null, invoiceKey: m.invoice_key || null,
      matchConfirmed: m.invoice_match_confirmed === true || !!m.invoice_matched
    };
  }
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  function monthKey(due) {
    var s = day(due);
    return s ? s.slice(0, 7) : 'sem-vencimento';
  }
  function monthLabel(key) {
    if (!/^\d{4}-\d{2}$/.test(key || '')) return 'Sem vencimento';
    return MESES[Number(key.slice(5, 7)) - 1] + '/' + key.slice(0, 4);
  }
  /* A confirmar NUNCA soma meses diferentes num total só: dezembro e
     janeiro são leituras separadas (correção de Carlos, 23/12: o total
     misto parecia falta do mês e não era). */
  function groupByDueMonth(list) {
    var groups = {}, order = [];
    list.forEach(function (x) {
      var key = monthKey(x.due);
      if (!groups[key]) {
        groups[key] = { month: key, label: monthLabel(key), count: 0, valor: 0, items: [] };
        order.push(groups[key]);
      }
      groups[key].count++;
      groups[key].valor = round2(groups[key].valor + x.missing);
      groups[key].items.push(x);
    });
    return order.sort(function (a, b) { return a.month.localeCompare(b.month); });
  }
  function daysBetween(a, b) {
    if (!a || !b) return 9999;
    var pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 864e5);
  }

  function buildModel(data, opts) {
    data = data || {}; opts = opts || {};
    var today = day(opts.today) || new Date().toISOString().slice(0, 10);
    var dismissed = {};
    arr(opts.dismissedKeys).forEach(function (k) { dismissed[k] = true; });
    var payables = arr(data.payables);
    var entries = arr(data.financialTransactions).map(statementOut).filter(Boolean);
    var historico = [], futuras = [], reais = [], fixasConfirmadas = [], aConfirmar = [];

    /* --- canceladas/desativadas: histórico, fora de tudo --- */
    payables.filter(function (p) { return String(p.status || '') === 'Cancelada'; })
      .forEach(function (p) {
        historico.push({
          id: p.id, key: meta(p).fixed_key || null,
          label: p.description || p.supplier || 'Conta', due: day(p.due_at),
          total: round2(p.amount), paid: round2(p.paid_amount),
          missing: 0, kind: 'desativada',
          source: 'Desativada' + (p.cancelled_reason ? ' — ' + p.cancelled_reason : ''),
          evidence: 'Fora dos totais. Registro guardado, não apagado.'
        });
      });

    var active = payables.filter(function (p) { return String(p.status || '') !== 'Cancelada'; });

    /* --- parcelas projetadas: compromisso futuro, não falta --- */
    var futureGroups = {};
    active.filter(isProjected).forEach(function (p) {
      var m = meta(p), due = day(p.due_at);
      var key = norm(m.card_name || p.supplier || 'Cartão') + '|' + due;
      if (!futureGroups[key]) futureGroups[key] = {
        label: 'Parcelas ' + (m.card_name || 'cartão') + ' (fatura ainda não fechou)',
        due: due, total: 0, paid: 0, missing: 0, kind: 'compromisso-futuro', items: 0,
        source: 'Projeção da fatura importada',
        evidence: 'Só vira falta quando a fatura desse mês fechar.'
      };
      futureGroups[key].total = round2(futureGroups[key].total + round2(p.amount));
      futureGroups[key].items++;
    });
    Object.keys(futureGroups).forEach(function (k) { futuras.push(futureGroups[k]); });

    /* --- faturas fechadas: uma obrigação por fatura --- */
    var invoiceItems = active.filter(function (p) { return isInvoiceItem(p) && !isProjected(p); });
    var groups = {}, order = [];
    invoiceItems.forEach(function (p) {
      var m = meta(p);
      var key = m.invoice_id ? 'id|' + m.invoice_id
        : m.invoice_key ? 'key|' + m.invoice_key
        : 'card|' + norm(m.card_name || p.supplier) + '|' + day(p.due_at);
      if (!groups[key]) {
        groups[key] = {
          key: key, cardName: m.card_name || p.supplier || 'Cartão',
          invoiceId: m.invoice_id || null, invoiceKey: m.invoice_key || null,
          due: day(p.due_at), itemsTotal: 0, itemsPaid: 0, items: 0,
          invoiceTotal: null, filename: null, confirmationState: null, sourceNote: null, evidenceNote: null, recordedPaid: 0, recordedPayments: []
        };
        order.push(groups[key]);
      }
      var g = groups[key];
      g.itemsTotal = round2(g.itemsTotal + round2(p.amount));
      g.itemsPaid = round2(g.itemsPaid + Math.min(round2(p.paid_amount), round2(p.amount)));
      g.items++;
    });
    arr(data.cardInvoices).filter(function (inv) { return String(inv.status || '') !== 'Cancelada'; })
      .forEach(function (inv) {
        var m = meta(inv), due = day(inv.due_at);
        var match = order.filter(function (g) {
          return (m.invoice_key && g.invoiceKey === m.invoice_key) ||
            (g.invoiceId && String(g.invoiceId) === String(inv.id)) ||
            (norm(g.cardName) === norm(inv.card_name) && g.due === due);
        })[0];
        if (match) {
          match.invoiceTotal = round2(inv.amount);
          match.filename = m.filename || null;
          match.confirmationState = m.confirmation_state || null;
          match.sourceNote = m.source_note || null;
          match.evidenceNote = m.evidence_note || null;
          match.recordedPaid = round2(m.paid_total);
          match.recordedPayments = arr(m.payments);
          match.breakdown = m.breakdown && typeof m.breakdown === 'object' ? m.breakdown : null;
          if (!match.invoiceId) match.invoiceId = inv.id;
          if (!match.invoiceKey) match.invoiceKey = m.invoice_key || null;
        } else {
          var g2 = {
            key: 'inv|' + inv.id, cardName: inv.card_name || 'Cartão',
            invoiceId: inv.id, invoiceKey: m.invoice_key || null, due: due,
            itemsTotal: 0, itemsPaid: 0, items: 0,
            invoiceTotal: round2(inv.amount), filename: m.filename || null,
            confirmationState: m.confirmation_state || null,
            sourceNote: m.source_note || null, evidenceNote: m.evidence_note || null,
            recordedPaid: round2(m.paid_total), recordedPayments: arr(m.payments),
            breakdown: m.breakdown && typeof m.breakdown === 'object' ? m.breakdown : null
          };
          order.push(g2);
        }
      });

    /* Pagamento de fatura no extrato: confirmado só com ligação
       explícita (invoice_id/key ou casamento gravado na importação
       histórica confirmada). Nome do cartão + valor + data = provável,
       mostrado à parte, SEM abater da falta. */
    var probablePayments = [];
    order.forEach(function (g) {
      g.total = g.invoiceTotal != null ? g.invoiceTotal : g.itemsTotal;
      g.confirmedStatementPaid = 0; g.probable = [];
    });
    entries.filter(function (e) { return e.invoicePayment; }).forEach(function (e) {
      var explicit = order.filter(function (g) {
        return (e.invoiceId && String(e.invoiceId) === String(g.invoiceId)) ||
          (e.invoiceKey && g.invoiceKey && e.invoiceKey === g.invoiceKey) ||
          (e.invoiceMatchedNote && norm(e.invoiceMatchedNote).indexOf(norm(g.cardName).split(' ')[0]) >= 0 &&
            e.invoiceMatchedNote.indexOf(g.due) >= 0);
      })[0];
      if (explicit && e.matchConfirmed) {
        explicit.confirmedStatementPaid = round2(explicit.confirmedStatementPaid + e.amount);
        return;
      }
      var candidates = order.filter(function (g) {
        if (!g.due || !(g.total > 0)) return false;
        var diff = daysBetween(g.due, e.date);
        if (diff < -60 || diff > 20) return false;
        if (norm(e.description).indexOf(norm(g.cardName).split(' ')[0]) < 0) return false;
        return e.amount <= g.total + 0.01;
      }).sort(function (a, b) { return Math.abs(daysBetween(a.due, e.date)) - Math.abs(daysBetween(b.due, e.date)); });
      if (candidates.length) {
        var rec = { id: e.id, date: e.date, amount: e.amount, account: e.account, description: e.description };
        candidates[0].probable.push(rec);
        probablePayments.push(rec);
      }
    });

    order.forEach(function (g) {
      var paidConfirmed = round2(Math.max(g.itemsPaid, g.confirmedStatementPaid, g.recordedPaid || 0));
      var missing = round2(Math.max(0, g.total - paidConfirmed));
      var probableTotal = round2(g.probable.reduce(function (s, p) { return s + p.amount; }, 0));
      var bd = g.breakdown || {};
      var charges = bd.charges && typeof bd.charges === 'object' ? bd.charges : {};
      var creditCost = bd.charges_total != null ? round2(bd.charges_total)
        : round2((Number(charges.juros) || 0) + (Number(charges.iof) || 0) +
            (Number(charges.multa) || 0) + (Number(charges.outros) || 0));
      var hasCreditCost = bd.charges_total != null || Object.keys(charges).length > 0;
      var ob = {
        id: g.invoiceId, invoiceKey: g.invoiceKey,
        creditCost: hasCreditCost ? creditCost : null,
        previousBalance: bd.previous_balance != null ? round2(bd.previous_balance) : null,
        trace: 'Rastreio: fatura ' + (g.invoiceKey || g.invoiceId || g.cardName) +
          (g.recordedPayments && g.recordedPayments.length
            ? ' · ' + g.recordedPayments.length + ' pagamento(s) registrado(s)' : '') +
          (g.items ? ' · ' + g.items + ' item(ns) de detalhe, sem virar conta separada' : ''),
        label: 'Fatura ' + g.cardName, due: g.due, total: g.total,
        paid: paidConfirmed, missing: missing, kind: 'fatura',
        source: g.sourceNote || (g.invoiceTotal != null
          ? 'Fatura fechada' + (g.filename ? ' · ' + g.filename : '') + (g.items ? ' · ' + g.items + ' item(ns) no detalhe' : '')
          : 'Soma dos itens importados (' + g.items + ') — fatura oficial não localizada, conferir'),
        evidence: (g.evidenceNote ? g.evidenceNote + ' ' : '') +
          (hasCreditCost ? 'Custo do crédito nesta fatura (juros/IOF/multa da própria fatura): ' +
            money(creditCost) + '. ' : 'Custo do crédito: não informado na fatura — não inventado. ') +
          (bd.previous_balance != null && round2(bd.previous_balance) > 0
            ? 'Saldo anterior não pago: ' + money(bd.previous_balance) + ' (sinal de rotativo). ' : '') +
          'Pago confirmado: ' + (g.recordedPayments && g.recordedPayments.length
            ? g.recordedPayments.map(function (p) { return fmtDay(p.date) + ' ' + money(p.amount); }).join(' · ')
            : g.confirmedStatementPaid > 0 ? 'extrato ligado a esta fatura' :
            g.itemsPaid > 0 ? 'pagamento registrado nas contas da fatura' : 'nenhum ainda') + '.',
        probablePaid: probableTotal,
        missingIfProbableConfirmed: round2(Math.max(0, missing - probableTotal)),
        probable: g.probable
      };
      if (missing > 0.005 && g.confirmationState === 'a_confirmar')
        aConfirmar.push(Object.assign({}, ob, { kind: 'fatura-a-confirmar' }));
      else if (missing > 0.005) reais.push(ob);
      else historico.push(Object.assign({}, ob, { kind: 'paga', source: ob.source + ' · quitada' }));
    });

    /* --- fixas confirmadas × contas manuais --- */
    var confirmedKeys = {};
    active.filter(function (p) { return !isInvoiceItem(p); }).forEach(function (p) {
      var m = meta(p);
      var total = round2(p.amount), paid = round2(p.paid_amount);
      var missing = round2(Math.max(0, total - paid));
      if (m.kind === 'fixed_bill' && m.confirmation_state !== 'valor_confirmado') {
        var key = m.fixed_key || payeeKey(p.description).key;
        confirmedKeys[key] = true;
        var months = arr(m.history).length;
        var aConf = m.confirmation_state === 'a_confirmar';
        var ob = {
          id: p.id,
          label: p.description || p.supplier || 'Conta fixa', due: day(p.due_at),
          total: total, paid: paid, missing: missing,
          kind: aConf ? 'fixa-a-confirmar' : 'fixa-confirmada',
          key: key, expected: true,
          source: (aConf ? 'Provável fixa detectada no extrato — a confirmar' : 'Fixa confirmada por você') +
            (months ? ' · vista em ' + months + ' mês(es) no extrato' : '') +
            (m.scope_note ? ' · ' + m.scope_note : (p.classification ? ' · ' + p.classification : '')),
          evidence: (m.evidence_note ? m.evidence_note + ' ' : '') +
            'Valor previsto pelo histórico — fora da falta de verdade até você confirmar ou o boleto/conta chegar com o valor real.'
        };
        if (missing > 0.005 && aConf) aConfirmar.push(ob);
        else if (missing > 0.005) fixasConfirmadas.push(ob);
        else historico.push(Object.assign({}, ob, { kind: 'paga' }));
      } else {
        var ob2 = {
          id: p.id,
          label: p.description || p.supplier || 'Conta', due: day(p.due_at),
          total: total, paid: paid, missing: missing, kind: 'manual',
          source: m.source_note || ('Lançamento manual' + (p.supplier ? ' · ' + p.supplier : '') +
            (p.attachment_ref ? ' · com anexo' : '')),
          evidence: m.evidence_note || 'Cadastrada na tela de contas a pagar.'
        };
        if (missing > 0.005) reais.push(ob2);
        else historico.push(Object.assign({}, ob2, { kind: 'paga' }));
      }
    });

    /* --- prováveis: só leitura do extrato, nunca viram conta --- */
    var byPayee = {};
    entries.filter(function (e) { return !e.invoicePayment && e.date; }).forEach(function (e) {
      if (e.classification === 'transferencia') return;
      if (/carlos eduardo braga/.test(norm(e.description))) return;
      var pk = payeeKey(e.description);
      if (confirmedKeys[pk.key] || dismissed[pk.key]) return;
      if (!byPayee[pk.key]) byPayee[pk.key] = { key: pk.key, name: pk.name, months: {}, days: [] };
      var month = e.date.slice(0, 7);
      byPayee[pk.key].months[month] = round2((byPayee[pk.key].months[month] || 0) + e.amount);
      byPayee[pk.key].days.push(Number(e.date.slice(8, 10)) || 10);
    });
    var provaveis = Object.keys(byPayee).map(function (k) {
      var g = byPayee[k];
      var months = Object.keys(g.months).sort();
      var values = months.map(function (m) { return g.months[m]; });
      var sorted = values.slice().sort(function (a, b) { return a - b; });
      return {
        key: g.key, label: g.name, kind: 'fixa-provavel',
        monthsSeen: months.length,
        typical: sorted[Math.floor(sorted.length / 2)] || 0,
        dueDay: Math.min(28, Math.max(1, g.days.slice().sort(function (a, b) { return a - b; })[Math.floor(g.days.length / 2)] || 10)),
        history: months.map(function (m) { return { month: m, total: g.months[m] }; }),
        evidence: months.length + ' mês(es) no extrato: ' +
          months.slice(-6).map(function (m) { return m + ' R$ ' + g.months[m].toFixed(2).replace('.', ','); }).join(' · '),
        source: 'Detectada no extrato — ainda não é conta'
      };
    }).filter(function (g) {
      var known = KNOWN.some(function (k) { return k.key === g.key; });
      return known ? g.monthsSeen >= 2 : g.monthsSeen >= 3;
    }).sort(function (a, b) { return b.monthsSeen - a.monthsSeen || b.typical - a.typical; });

    var byDue = function (a, b) {
      return String(a.due || '9999').localeCompare(String(b.due || '9999')) || b.missing - a.missing;
    };
    reais.sort(byDue); fixasConfirmadas.sort(byDue); futuras.sort(byDue); aConfirmar.sort(byDue);
    historico.sort(function (a, b) { return String(b.due || '').localeCompare(String(a.due || '')); });

    var sumMissing = function (list) { return round2(list.reduce(function (s, x) { return s + x.missing; }, 0)); };
    /* Inteligência: leitura rastreável, sem valor inventado. */
    var insights = [];
    reais.filter(function (x) { return x.kind === 'fatura' && x.due && x.due < today && x.missing > 0.005; })
      .forEach(function (x) {
        insights.push({ level: 'alerta', text: x.label + ' vencida com falta de ' + money(x.missing) +
          ': pagamento parcial/atrasado costuma gerar juros e IOF na próxima fatura — o valor só entra quando a fatura trouxer.' });
      });
    var probableTotal = round2(reais.concat(aConfirmar).reduce(function (sum, x) {
      return sum + (x.probablePaid || 0); }, 0));
    if (probableTotal > 0)
      insights.push({ level: 'confirmar', text: money(probableTotal) +
        ' de pagamento provável no extrato aguardando sua confirmação — ainda não abatido de nenhuma falta.' });
    groupByDueMonth(aConfirmar).forEach(function (g) {
      insights.push({ level: 'confirmar', text: g.label + ': ' + g.count +
        ' item(ns) a confirmar somando ' + money(g.valor) +
        ', fora da falta de verdade até você decidir. (Só ' + g.label +
        ' — meses diferentes não se somam.)' });
    });
    var creditKnown = reais.concat(aConfirmar, historico).filter(function (x) { return x.creditCost != null; });
    if (creditKnown.length)
      insights.push({ level: 'custo', text: 'Custo do crédito conhecido nas faturas com fonte: ' +
        money(round2(creditKnown.reduce(function (sum, x) { return sum + x.creditCost; }, 0))) +
        ' (juros/IOF/multa lidos da própria fatura).' });
    reais.concat(aConfirmar).filter(function (x) { return x.previousBalance > 0; })
      .forEach(function (x) {
        insights.push({ level: 'alerta', text: x.label + ' trouxe saldo anterior de ' +
          money(x.previousBalance) + ': parte da fatura passada ficou em aberto e tende a custar juros.' });
      });
    if (futuras.length)
      insights.push({ level: 'futuro', text: 'Compromisso futuro em parcelas: ' +
        money(round2(futuras.reduce(function (sum, x) { return sum + x.total; }, 0))) +
        ', separado da falta de hoje; só vira falta quando cada fatura fechar.' });
    return {
      insights: insights,
      today: today,
      reais: reais,
      aConfirmar: aConfirmar,
      aConfirmarPorMes: groupByDueMonth(aConfirmar),
      fixasConfirmadas: fixasConfirmadas,
      provaveis: provaveis,
      futuras: futuras,
      historico: historico,
      totals: {
        faltaReal: sumMissing(reais),
        vencidaReal: sumMissing(reais.filter(function (x) { return x.due && x.due < today; })),
        fixasConfirmadasPrevisto: sumMissing(fixasConfirmadas),
        /* Sem total misto de meses: só por mês de vencimento. */
        aConfirmarPorMes: groupByDueMonth(aConfirmar).map(function (g) {
          return { month: g.month, label: g.label, count: g.count, valor: g.valor };
        }),
        aConfirmarCount: aConfirmar.length,
        compromissoFuturo: round2(futuras.reduce(function (s, x) { return s + x.total; }, 0)),
        provaveisCount: provaveis.length
      }
    };
  }

  /* ===== tela (390px, linguagem simples) ===== */
  function money(v) {
    return 'R$ ' + (Number(v) || 0).toFixed(2).replace('.', ',')
      .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  function fmtDay(key) {
    var p = String(key || '').split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : 'sem vencimento';
  }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  var STYLE = '.cpr{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#2b2135;display:grid;gap:14px;max-width:100%;box-sizing:border-box}' +
    '.cpr *{box-sizing:border-box;min-width:0}.cpr h2{margin:0;color:#4c1d95;font-size:24px}' +
    '.cpr .sub{margin:0;color:#6f6478;font-size:13px;line-height:1.45}' +
    '.cpr .hero{background:linear-gradient(135deg,#3b145f,#64229c);color:#fff;border-radius:16px;padding:16px;display:grid;gap:4px}' +
    '.cpr .hero small{opacity:.85;font-size:12px;font-weight:700}.cpr .hero b{font-size:30px}' +
    '.cpr .hero span{font-size:12px;opacity:.9;line-height:1.4}' +
    '.cpr .card{border:1px solid #e7ddea;border-radius:16px;padding:14px;background:#fff;display:grid;gap:9px}' +
    '.cpr .card h3{margin:0;color:#4c1d95;font-size:16px}.cpr .card .note{margin:0;font-size:12px;color:#776a82;line-height:1.45}' +
    '.cpr .item{display:grid;gap:3px;padding:9px 0;border-bottom:1px dashed #eee3f2;font-size:13px}' +
    '.cpr .item:last-child{border-bottom:0}.cpr .top{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}' +
    '.cpr .top b{overflow-wrap:anywhere}.cpr .top strong{white-space:nowrap;color:#4c1d95}' +
    '.cpr .ev{font-size:11.5px;color:#776a82;line-height:1.45;overflow-wrap:anywhere}' +
    '.cpr .tag{display:inline-flex;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:800;background:#f0e6fa;color:#64229c;white-space:nowrap}' +
    '.cpr .tag.red{background:#ffe2dd;color:#ad3326}.cpr .tag.gold{background:#f7e7ae;color:#7a5200}' +
    '.cpr .tag.grey{background:#eee9f0;color:#5f5568}.cpr .tag.green{background:#dff2e3;color:#236c39}' +
    '.cpr .prob{border:1px solid #e8cf9a;background:#fff8e6;color:#7a5200;border-radius:11px;padding:9px;font-size:12px;line-height:1.5}' +
    '.cpr .actions{display:grid;grid-template-columns:1fr 1fr;gap:8px}.cpr .actions button{min-height:44px;border-radius:11px;border:1px solid #e3d5ef;background:#fff;font-weight:800;color:#64229c;cursor:pointer;font-size:13px}' +
    '.cpr .actions button.primary{border:0;background:linear-gradient(90deg,#64229c,#a632d8);color:#fff}' +
    '.cpr details summary{cursor:pointer;font-weight:800;color:#64229c;font-size:14px;padding:4px 0}';

  function itemHtml(x, today) {
    var tag = x.kind === 'fatura-a-confirmar' || x.kind === 'fixa-a-confirmar'
        ? '<span class="tag gold">a confirmar — fora da falta</span>'
      : x.due && x.due < today ? '<span class="tag red">vencida</span>'
      : x.due === today ? '<span class="tag gold">vence hoje</span>'
      : x.kind === 'fixa-confirmada' ? '<span class="tag gold">fixa confirmada · valor previsto</span>'
      : x.kind === 'fatura' ? '<span class="tag">fatura fechada</span>'
      : '<span class="tag grey">manual</span>';
    var html = '<div class="item"><div class="top"><b>' + esc(x.label) + ' ' + tag + '</b>' +
      '<strong>' + (x.kind.indexOf('a-confirmar') >= 0 ? 'valor ' : 'falta ') + money(x.missing) + '</strong></div>' +
      '<span class="ev">Vence ' + fmtDay(x.due) + ' · total ' + money(x.total) +
      ' · já pago ' + money(x.paid) + ' · falta ' + money(x.missing) + '<br>' +
      'Origem: ' + esc(x.source) + '<br>' + esc(x.evidence) +
      (x.trace ? '<br>' + esc(x.trace) : '') + '</span>';
    if (x.probablePaid > 0) {
      html += '<div class="prob">Pagamento provável no extrato: ' + money(x.probablePaid) +
        ' — ainda NÃO abatido. Se confirmar, a falta cai para ' +
        money(x.missingIfProbableConfirmed) + '.' +
        (x.probable || []).map(function (pp) {
          return '<br>' + fmtDay(pp.date) + ' · ' + money(pp.amount) + ' · ' + esc(pp.account) +
            ' <button type="button" data-cpr-action="confirm-invoice-payment" data-id="' + esc(pp.id || '') +
            '" data-invoice-key="' + esc(x.invoiceKey || '') + '" data-invoice-id="' + esc(x.id || '') +
            '">Confirmar este pagamento</button>';
        }).join('') + '</div>';
    }
    var btn = function (action, label, primary) {
      return '<button type="button" class="' + (primary ? 'primary' : '') + '" data-cpr-action="' + action +
        '" data-id="' + esc(x.id || '') + '">' + label + '</button>';
    };
    if (x.kind === 'manual')
      html += '<div class="actions">' + btn('pay-manual', 'Registrar pagamento', true) + btn('edit-manual', 'Editar') + '</div>';
    else if (x.kind === 'fatura')
      html += '<div class="actions">' + btn('pay-invoice', 'Registrar pagamento', true) + btn('new-manual', 'Nova conta manual') + '</div>';
    else if (x.kind === 'fixa-confirmada')
      html += '<div class="actions">' + btn('confirm-value', 'Chegou o boleto — valor real', true) + btn('deactivate', 'Desativar fixa') + '</div>';
    else if (x.kind === 'fixa-a-confirmar')
      html += '<div class="actions">' + btn('confirm-fixed', 'É fixa — confirmar', true) + btn('deactivate', 'Não é fixa — desativar') + '</div>';
    else if (x.kind === 'fatura-a-confirmar')
      html += '<div class="actions">' + btn('confirm-invoice', 'É falta real — confirmar', true) +
        btn('quit-invoice', 'Já paguei — quitar') + btn('deactivate-invoice', 'Desativar') + '</div>';
    return html + '</div>';
  }

  function renderHtml(model, opts) {
    opts = opts || {};
    var t = model.totals;
    var section = function (title, note, body) {
      return '<section class="card"><h3>' + title + '</h3>' +
        (note ? '<p class="note">' + note + '</p>' : '') + body + '</section>';
    };
    var listOr = function (list, empty) {
      return list.length ? list.map(function (x) { return itemHtml(x, model.today); }).join('')
        : '<p class="note">' + empty + '</p>';
    };
    return '<style>' + STYLE + '</style><div class="cpr">' +
      '<h2>Contas a Pagar</h2>' +
      (opts.error ? '<div class="prob" role="alert"><b>Erro real:</b> ' + esc(opts.error) + '</div>' : '') +
      (opts.loading ? '<p class="sub">Carregando as contas do sistema…</p>' : '') +
      '<p class="sub">Só obrigação de verdade, com origem. O resto fica separado, sem inflar a falta.</p>' +
      '<div class="hero"><small>FALTA DE VERDADE (fatura fechada + conta manual)</small>' +
      '<b>' + money(t.faltaReal) + '</b>' +
      '<span>' + (t.vencidaReal > 0 ? money(t.vencidaReal) + ' já vencido · ' : 'Nada vencido · ') +
      model.reais.length + ' conta(s), por vencimento</span></div>' +
      (model.insights && model.insights.length
        ? section('Leitura do sistema', 'Só com evidência da fatura/extrato — nenhum valor inventado.',
            model.insights.map(function (i) {
              return '<div class="item"><span class="ev">' + esc(i.text) + '</span></div>';
            }).join(''))
        : '') +
      section('Por vencimento — falta de verdade', '', listOr(model.reais, 'Nenhuma obrigação real em aberto.')) +
      '<div class="actions"><button type="button" class="primary" data-cpr-action="new-manual">＋ Nova conta manual</button>' +
      '<button type="button" data-cpr-action="new-invoice">💳 Lançar fatura de cartão</button></div>' +
      section('A confirmar — fora da falta, por mês de vencimento',
        'Provável ou sem quitação confirmada. Não entra na falta de verdade até você confirmar. Cada mês tem seu subtotal — meses diferentes nunca se somam num total só. Se já pagou, quite; se não é conta, desative — nada é apagado.',
        model.aConfirmarPorMes && model.aConfirmarPorMes.length
          ? model.aConfirmarPorMes.map(function (g) {
              return '<div class="item"><div class="top"><b>' + esc(g.label) +
                ' — a confirmar</b><strong>' + money(g.valor) + '</strong></div>' +
                '<span class="ev">' + g.count + ' item(ns) vencendo em ' + esc(g.label) +
                ', fora da falta de verdade.</span></div>' +
                g.items.map(function (x) { return itemHtml(x, model.today); }).join('');
            }).join('')
          : '<p class="note">Nada esperando confirmação.</p>') +
      section('Fixas confirmadas — valor previsto (' + money(t.fixasConfirmadasPrevisto) + ')',
        'Você confirmou estas. Ficam fora da falta de verdade até o valor real chegar.',
        listOr(model.fixasConfirmadas, 'Nenhuma fixa confirmada em aberto.')) +
      section('Prováveis — a confirmar (' + t.provaveisCount + ')',
        'O sistema viu no extrato. Não são contas e não entram em nenhum total. Confirme só as que são fixas de verdade.',
        model.provaveis.length ? model.provaveis.map(function (g) {
          return '<div class="item"><div class="top"><b>' + esc(g.label) +
            ' <span class="tag grey">provável</span></b><strong>~' + money(g.typical) + '/mês</strong></div>' +
            '<span class="ev">' + esc(g.source) + '<br>Evidência: ' + esc(g.evidence) + '</span>' +
            '<div class="actions"><button type="button" class="primary" data-cpr-action="confirm-probable" data-key="' + esc(g.key) + '">É fixa — confirmar</button>' +
            '<button type="button" data-cpr-action="dismiss-probable" data-key="' + esc(g.key) + '">Não é fixa</button></div></div>';
        }).join('') : '<p class="note">Nenhuma provável nova.</p>') +
      section('Compromisso futuro — parcelas (' + money(t.compromissoFuturo) + ')',
        'Parcelas de faturas que ainda não fecharam. Não é falta de hoje.',
        model.futuras.length ? model.futuras.map(function (x) {
          return '<div class="item"><div class="top"><b>' + esc(x.label) + '</b>' +
            '<strong>' + money(x.total) + '</strong></div>' +
            '<span class="ev">Vencimento previsto ' + fmtDay(x.due) + ' · ' + x.items +
            ' parcela(s)<br>' + esc(x.source) + '. ' + esc(x.evidence) + '</span></div>';
        }).join('') : '<p class="note">Nenhuma parcela futura projetada.</p>') +
      '<section class="card"><details><summary>Histórico e desativadas (' + model.historico.length + ')</summary>' +
      (model.historico.length ? model.historico.map(function (x) {
        return '<div class="item"><div class="top"><b>' + esc(x.label) +
          ' <span class="tag grey">' + esc(x.kind) + '</span></b><strong>' + money(x.total) + '</strong></div>' +
          '<span class="ev">Venceu ' + fmtDay(x.due) + ' · ' + esc(x.source) + '<br>' + esc(x.evidence) + '</span></div>';
      }).join('') : '<p class="note">Nada no histórico.</p>') +
      '</details></section></div>';
  }

  var api = { buildModel: buildModel, renderHtml: renderHtml, payeeKey: payeeKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.EDDU_CONTAS_PAGAR_REAL = api;

  /* ===== integração com a tela do app (uma fonte só) =====
     GET /api/payables?real=1 traz contas + faturas + extrato no mesmo
     carregamento. Substitui o topo+lista antigos (duas verdades). */
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && window.views) {
    var st = window.__EDDU_CONTAS_PAGAR_REAL_UI = window.__EDDU_CONTAS_PAGAR_REAL_UI ||
      { loaded: false, loading: false, error: '', data: null, model: null };
    var sessionHeaders = async function () {
      var result = await window.EDDU_NEON_REFRESH_SESSION?.();
      var session = result?.session || result?.data?.session || result;
      var token = await window.EDDU_NEON_GET_ACCESS_TOKEN?.() || session?.token || session?.accessToken ||
        session?.access_token || session?.session?.access_token || session?.data?.session?.access_token;
      if (!token) throw new Error('Sessão não disponível. Entre novamente.');
      return { Authorization: 'Bearer ' + token };
    };
    var apiCall = async function (path, method, body) {
      var headers = await sessionHeaders();
      var response = await fetch(path, {
        method: method || 'GET', credentials: 'same-origin', cache: 'no-store',
        headers: Object.assign({ Accept: 'application/json' }, headers,
          body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      var result = await response.json().catch(function () { return {}; });
      if (!response.ok || result.ok === false)
        throw new Error(result.message || result.error || ('Falha ao comunicar com o sistema (' + response.status + ').'));
      return result;
    };
    var rerender = function () {
      if (typeof window.render === 'function') window.render('payables');
    };
    var load = async function () {
      if (st.loading) return;
      st.loading = true;
      try {
        var result = await apiCall('/api/payables?real=1');
        st.data = {
          payables: result.payables || [],
          cardInvoices: result.cardInvoices || [],
          financialTransactions: result.financialTransactions || []
        };
        st.dismissedKeys = result.dismissedKeys || [];
        st.model = buildModel(st.data, { dismissedKeys: st.dismissedKeys });
        st.loaded = true; st.error = '';
        /* A tela antiga de nova conta/pagamento manual continua
           valendo para conta manual: alimenta o estado dela. */
        if (window.__EDDU_PAYABLES_UI) {
          window.__EDDU_PAYABLES_UI.rows = st.data.payables;
          window.__EDDU_PAYABLES_UI.loaded = true;
        }
      } catch (error) {
        st.error = String(error?.message || error);
      } finally {
        st.loading = false;
        rerender();
      }
    };
    var act = async function (fn) {
      try { st.error = ''; await fn(); st.loaded = false; await load(); }
      catch (error) { st.error = String(error?.message || error); rerender(); }
    };
    var askMoney = function (label) {
      var raw = window.prompt(label);
      if (raw == null) return null;
      var value = Number(String(raw).replace(/\./g, '').replace(',', '.'));
      if (!(value > 0)) throw new Error('Valor inválido: ' + raw);
      return round2(value);
    };
    document.addEventListener('click', function (event) {
      var el = event.target.closest ? event.target.closest('[data-cpr-action]') : null;
      if (!el) return;
      var action = el.getAttribute('data-cpr-action');
      var id = el.getAttribute('data-id') || '';
      var key = el.getAttribute('data-key') || '';
      if (action === 'new-manual') {
        if (window.__EDDU_PAYABLES_UI) window.__EDDU_PAYABLES_UI.editId = null;
        window.openSheet('payableNew'); return;
      }
      if (action === 'new-invoice') { window.openSheet('cardInvoices'); return; }
      if (action === 'edit-manual') {
        if (window.__EDDU_PAYABLES_UI) window.__EDDU_PAYABLES_UI.editId = id;
        window.openSheet('payableNew'); return;
      }
      if (action === 'pay-manual') {
        if (window.__EDDU_PAYABLES_UI) window.__EDDU_PAYABLES_UI.paymentId = id;
        window.openSheet('payablePayment'); return;
      }
      if (action === 'pay-invoice') return act(async function () {
        var amount = askMoney('Quanto você pagou desta fatura? (ex.: 934,50)');
        if (amount == null) return;
        var paidAt = window.prompt('Data do pagamento (AAAA-MM-DD)', new Date().toISOString().slice(0, 10));
        if (!paidAt) return;
        await apiCall('/api/payables', 'POST',
          { action: 'invoice-payment-register', id: id, amount: amount, paid_at: paidAt, method: 'Manual' });
      });
      if (action === 'confirm-invoice-payment') return act(async function () {
        await apiCall('/api/payables', 'POST', {
          action: 'invoice-payment-confirm', statement_id: id,
          invoice_key: el.getAttribute('data-invoice-key') || '',
          invoice_id: el.getAttribute('data-invoice-id') || ''
        });
      });
      if (action === 'confirm-fixed') return act(async function () {
        await apiCall('/api/payables', 'POST', { action: 'payable-confirm', id: id });
      });
      if (action === 'confirm-value') return act(async function () {
        var amount = askMoney('Valor real do boleto/conta que chegou? (ex.: 246,29)');
        if (amount == null) return;
        await apiCall('/api/payables', 'POST', { action: 'payable-confirm-value', id: id, amount: amount });
      });
      if (action === 'deactivate') return act(async function () {
        if (!window.confirm('Desativar esta conta? Ela sai dos totais e fica no histórico com o motivo — nada é apagado.')) return;
        await apiCall('/api/payables', 'POST',
          { action: 'cancel', id: id, reason: 'Desativada por Carlos em Contas a Pagar (não é fixa / não é obrigação)' });
      });
      if (action === 'confirm-invoice') return act(async function () {
        await apiCall('/api/payables', 'POST', { action: 'invoice-confirm', id: id, decision: 'falta' });
      });
      if (action === 'quit-invoice') return act(async function () {
        if (!window.confirm('Marcar esta fatura como quitada? O registro fica no histórico.')) return;
        await apiCall('/api/payables', 'POST', { action: 'invoice-confirm', id: id, decision: 'quitada' });
      });
      if (action === 'deactivate-invoice') return act(async function () {
        if (!window.confirm('Desativar esta fatura? Ela sai dos totais e fica no histórico — nada é apagado.')) return;
        await apiCall('/api/payables', 'POST', { action: 'invoice-confirm', id: id, decision: 'desativar' });
      });
      if (action === 'dismiss-probable') return act(async function () {
        await apiCall('/api/payables', 'POST', { action: 'fixed-dismiss', key: key });
      });
      if (action === 'confirm-probable') return act(async function () {
        var g = (st.model?.provaveis || []).filter(function (x) { return x.key === key; })[0];
        if (!g) throw new Error('Provável não encontrada — recarregue a tela.');
        await apiCall('/api/payables', 'POST', {
          action: 'fixed-confirm-probable', key: g.key, name: g.label,
          expected_amount: g.typical, due_day: g.dueDay, history: g.history
        });
      });
    });
    window.views.payables = function () {
      window.__EDDU_PAYABLES_RETURN_VIEW = 'payables';
      if (!st.loaded && !st.loading) setTimeout(load, 0);
      if (!st.model) return renderHtml(buildModel({}, {}), { loading: true, error: st.error });
      return renderHtml(st.model, { error: st.error });
    };
    window.EDDU_CONTAS_PAGAR_REAL_READY = true;
  }
})(typeof window !== 'undefined' ? window : globalThis);
