/* ED & DU — Importação histórica financeira (dez/2026).
   O sistema confere sozinho: soma, dedupe entre arquivos/períodos
   sobrepostos, transferência entre contas fora, fatura paga no
   extrato casando com a fatura importada (sem duplicar despesa) e
   consolidação por mês/categoria. Carlos só dá o sim final nos
   totais; exceção real (divergência) é o único chamado. Lógica pura. */
import { validateStatementImport, normalizeDescription, CLASSIFICATION_LABELS, isOwnHolderDescription } from './bank-reconciliation.js';
import { detectFixedBills } from './fixed-bills.js';
import { categorizeExpense, SCOPE_LABELS } from './expense-categories.js';

const round2 = v => Math.round(Number(v || 0) * 100) / 100;
const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();

export function isInvoicePaymentDescription(description) {
  const d = normalizeDescription(description);
  return /(pagamento (de |da |do )?fatura|pagto fatura|fatura cartao|pagamento cartao|debito fatura|pagamento.*(nubank|picpay|pagbank|inter|itau|bradesco|santander).*(cartao|fatura))/.test(d)
    || /^(pagamento|pagto) .*(cartao de credito|fatura)/.test(d);
}

/* Consolida vários arquivos já lidos no aparelho + faturas importadas.
   files: [{account, filename, entries:[...]}]
   invoices: [{id?, card_name, total, due_at}] (faturas já no app ou
   lidas do PDF só para casamento — compra de fatura não entra aqui,
   para nunca duplicar despesa com o extrato). */
export function consolidateHistory(files, invoices = [], unread = []) {
  const exceptions = (Array.isArray(unread) && unread.length)
    ? [{ kind: 'arquivo_ilegivel', message: 'Não consegui ler: ' + unread.map(clean).join(', ') + '. Se pedir senha, digite a senha do PDF e leia de novo.' }]
    : [];
  const all = [];
  let received = 0, duplicatesInFiles = 0;
  const seenKeys = new Set();
  for (const file of Array.isArray(files) ? files : []) {
    /* Defesa no servidor: arquivo de fatura NUNCA entra como
       movimentação (item de fatura não é venda nem despesa aqui;
       despesa de cartão entra uma vez, pelo pagamento no extrato). */
    if (file?.kind === 'invoice' || file?.source === 'invoice') continue;
    let validated;
    try {
      validated = validateStatementImport(file);
    } catch (error) {
      exceptions.push({ kind: 'arquivo', message: 'Arquivo "' + clean(file?.filename || 'extrato') + '": ' + error.message });
      continue;
    }
    received += validated.entries.length;
    for (const entry of validated.entries) {
      if (seenKeys.has(entry.dedupe_key)) { duplicatesInFiles++; continue; }
      seenKeys.add(entry.dedupe_key);
      all.push({ ...entry, account: validated.account, source_file: validated.filename });
    }
  }
  all.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  /* Classificação conferida pelo sistema (a tela pode mandar errado):
     transferência em nome próprio é dinheiro mudando de conta, fora
     de venda e de despesa dos dois lados. Pagamento à instituição
     do cartão é fatura (despesa uma vez), não transferência. */
  for (const entry of all) {
    const d = normalizeDescription(entry.description);
    if (entry.amount < 0 && /(picpay|nubank|pagbank) instituicao/.test(d)) {
      entry.classification = 'despesa';
    } else if (isOwnHolderDescription(entry.description)
      && /(transferencia|pix|ted|doc|enviado|recebido|deposito)/.test(d)) {
      entry.classification = 'transferencia';
    }
  }
  /* Par entre contas próprias: saída numa conta e entrada de mesmo
     valor em outra, em até 3 dias, com sinal de transferência num
     dos lados — os dois lados saem de venda/despesa. */
  const paired = new Set();
  for (const entry of all) {
    if (paired.has(entry) || entry.amount >= 0) continue;
    const d = normalizeDescription(entry.description);
    const transferish = entry.classification === 'transferencia'
      || /(transferencia|pix|ted|doc)/.test(d);
    if (!transferish) continue;
    const counterpart = all.find(other => other !== entry && !paired.has(other)
      && other.account !== entry.account
      && Math.abs(other.amount + entry.amount) < 0.005
      && Math.abs(new Date(other.date + 'T12:00:00Z') - new Date(entry.date + 'T12:00:00Z')) <= 3 * 86400000);
    if (counterpart) {
      entry.classification = 'transferencia';
      counterpart.classification = 'transferencia';
      paired.add(entry); paired.add(counterpart);
    }
  }

  /* Fatura paga no extrato × fatura importada: valor exato e data
     perto do vencimento. Casou = liquidação, fora da despesa (a
     despesa já está nas compras da fatura). Sem casamento, vira
     exceção para decisão — nunca some nem duplica em silêncio. */
  const invoiceList = (Array.isArray(invoices) ? invoices : []).map(inv => ({
    id: inv.id || null, card_name: clean(inv.card_name), total: round2(inv.total),
    due_at: clean(inv.due_at).slice(0, 10), matched: false, paid: 0
  })).filter(inv => inv.total > 0 && /^\d{4}-\d{2}-\d{2}$/.test(inv.due_at));
  /* Dedupe de faturas repetidas (mesmo cartão/vencimento/total). */
  const dedupedInvoices = [];
  const seenInvoice = new Set();
  for (const inv of invoiceList) {
    const k = normalizeDescription(inv.card_name) + '|' + inv.due_at + '|' + inv.total;
    if (seenInvoice.has(k)) continue;
    seenInvoice.add(k); dedupedInvoices.push(inv);
  }
  invoiceList.length = 0; invoiceList.push(...dedupedInvoices);
  const periodTo = all.length ? all[all.length - 1].date : null;
  let invoicePaymentsMatched = 0, invoicePaymentsTotal = 0;
  const unmatchedPayments = [];
  for (const entry of all) {
    const d = normalizeDescription(entry.description);
    const mentionsCard = invoiceList.some(inv => {
      const card = normalizeDescription(inv.card_name).split(' ')[0];
      return card && card.length >= 4 && d.includes(card);
    });
    entry.invoice_payment = entry.amount < 0 && !isOwnHolderDescription(entry.description)
      && (isInvoicePaymentDescription(entry.description)
        || /(picpay|nubank|pagbank) instituicao/.test(d)
        || (mentionsCard && /(pix|pagamento|pagto|transferencia|boleto)/.test(d)));
    if (!entry.invoice_payment) continue;
    const value = Math.abs(entry.amount);
    /* Casa exato ou parcial: pagamentos somam até o total da fatura,
       na janela de 60 dias antes a 20 depois do vencimento, cartão
       compatível quando a descrição nomeia o banco. */
    const candidates = invoiceList.filter(inv => !inv.matched
      && inv.paid + value <= inv.total + 0.01
      && Math.abs(new Date(entry.date + 'T12:00:00Z') - new Date(inv.due_at + 'T12:00:00Z')) <= 60 * 86400000
      && new Date(entry.date + 'T12:00:00Z') - new Date(inv.due_at + 'T12:00:00Z') <= 20 * 86400000);
    const named = candidates.find(inv => {
      const card = normalizeDescription(inv.card_name).split(' ')[0];
      return card && d.includes(card);
    });
    const match = named || candidates.sort((a, b) =>
      Math.abs(new Date(entry.date) - new Date(a.due_at)) - Math.abs(new Date(entry.date) - new Date(b.due_at)))[0];
    if (match) {
      match.paid = round2(match.paid + value);
      entry.invoice_matched = match.card_name + ' · venc. ' + match.due_at;
      if (match.paid >= match.total - 0.01) match.matched = true;
      invoicePaymentsTotal = round2(invoicePaymentsTotal + value);
    } else {
      unmatchedPayments.push(entry);
    }
  }
  invoicePaymentsMatched = invoiceList.filter(inv => inv.matched).length;
  /* Exceção só real e agrupada: pagamento de fatura sem nenhuma
     fatura importada compatível vira UM chamado, não um por linha. */
  if (unmatchedPayments.length) {
    const totalUnmatched = round2(unmatchedPayments.reduce((sum, e) => sum + Math.abs(e.amount), 0));
    exceptions.push({
      kind: 'fatura_sem_casamento',
      message: unmatchedPayments.length + ' pagamento(s) de fatura somando ' +
        totalUnmatched.toFixed(2).replace('.', ',') +
        ' não casaram com as faturas importadas. Suba as faturas desses meses ou confirme que são despesa.'
    });
  }
  for (const inv of invoiceList) {
    if (inv.matched) continue;
    if (periodTo && inv.due_at > periodTo && inv.paid === 0) continue; /* ainda não venceu no período */
    if (inv.paid > 0) {
      exceptions.push({
        kind: 'fatura_parcial',
        message: 'Fatura ' + inv.card_name + ' de ' + inv.total.toFixed(2).replace('.', ',') +
          ' (venc. ' + inv.due_at + ') foi paga parcialmente nos extratos: ' +
          inv.paid.toFixed(2).replace('.', ',') + '. Falta ' +
          round2(inv.total - inv.paid).toFixed(2).replace('.', ',') + '.'
      });
    } else {
      exceptions.push({
        kind: 'fatura_sem_pagamento',
        message: 'Fatura ' + inv.card_name + ' de ' + inv.total.toFixed(2).replace('.', ',') +
          ' (venc. ' + inv.due_at + ') ainda não apareceu paga nos extratos do período.'
      });
    }
  }

  const months = new Map();
  const byScope = {}, byExpenseCategory = {};
  let salesTotal = 0, salesCount = 0, inTotal = 0, outTotal = 0, transfersTotal = 0;
  for (const entry of all) {
    const month = entry.date.slice(0, 7);
    if (!months.has(month)) months.set(month, { month, in: 0, out: 0, net: 0, sales: 0, count: 0, by_category: {} });
    const m = months.get(month);
    m.count++;
    const cat = entry.invoice_matched ? 'fatura_paga' : entry.classification;
    m.by_category[cat] = round2((m.by_category[cat] || 0) + entry.amount);
    if (entry.classification === 'transferencia' && !entry.invoice_payment) { transfersTotal = round2(transfersTotal + entry.amount); continue; }
    if (entry.amount > 0) { m.in = round2(m.in + entry.amount); inTotal = round2(inTotal + entry.amount); }
    else {
      m.out = round2(m.out - entry.amount); outTotal = round2(outTotal - entry.amount);
      const c = categorizeExpense(entry.description);
      /* Fatura paga casada é liquidação das compras já detalhadas,
         não despesa nova: a categoria guardada diz isso, para o
         Financeiro não contar a mesma despesa duas vezes. */
      entry.expense_category = entry.invoice_matched ? 'Fatura paga (liquidação)' : c.category;
      entry.expense_scope = entry.invoice_matched ? 'compartilhada' : c.scope;
      byScope[c.scope] = round2((byScope[c.scope] || 0) - entry.amount);
      byExpenseCategory[c.category] = round2((byExpenseCategory[c.category] || 0) - entry.amount);
    }
    if (entry.classification === 'venda' && entry.amount > 0) {
      m.sales = round2(m.sales + entry.amount);
      salesTotal = round2(salesTotal + entry.amount);
      salesCount++;
    }
  }
  const byMonth = [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
  for (const m of byMonth) m.net = round2(m.in - m.out);
  const period = all.length ? { from: all[0].date, to: all[all.length - 1].date } : null;
  return {
    entries: all,
    period,
    received,
    unique: all.length,
    duplicates_in_files: duplicatesInFiles,
    totals: {
      in: inTotal, out: outTotal, net: round2(inTotal - outTotal),
      sales: salesTotal, sales_count: salesCount, transfers: transfersTotal,
      invoice_payments_matched: invoicePaymentsMatched,
      invoice_payments_total: invoicePaymentsTotal
    },
    by_month: byMonth,
    by_scope: byScope, scope_labels: SCOPE_LABELS, by_expense_category: byExpenseCategory,
    category_labels: { ...CLASSIFICATION_LABELS, fatura_paga: 'Fatura paga (liquidação)' },
    invoices: invoiceList,
    fixed_bills: detectFixedBills(all),
    exceptions,
    /* Selo: conferido pelo sistema; exceção real é o único chamado. */
    checked: exceptions.length === 0,
    seal: exceptions.length === 0
      ? '✓ Conferido pelo sistema — soma, duplicidades, transferências e faturas pagas verificados.'
      : '⚠ ' + exceptions.length + ' exceção(ões) para a sua decisão — o restante já foi conferido pelo sistema.'
  };
}

export function historicalCommandMarker(period) {
  return 'historico-consolidado:' + period.from + ':' + period.to;
}

export function validateHistoricalCommand(body, storedSales) {
  const from = clean(body?.from).slice(0, 10);
  const to = clean(body?.to).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    throw new Error('Período histórico inválido.');
  }
  if (body?.confirm !== true) throw new Error('A comanda histórica só é gerada com o seu sim final nos totais.');
  const total = round2(storedSales?.total);
  const count = Number(storedSales?.count || 0);
  if (!(total > 0) || !count) {
    throw new Error('Nenhuma venda histórica guardada neste período. Importe os extratos primeiro.');
  }
  return { from, to, total, count, marker: historicalCommandMarker({ from, to }) };
}
