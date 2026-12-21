/* ED & DU — Importação histórica financeira (dez/2026).
   O sistema confere sozinho: soma, dedupe entre arquivos/períodos
   sobrepostos, transferência entre contas fora, fatura paga no
   extrato casando com a fatura importada (sem duplicar despesa) e
   consolidação por mês/categoria. Carlos só dá o sim final nos
   totais; exceção real (divergência) é o único chamado. Lógica pura. */
import { validateStatementImport, normalizeDescription, CLASSIFICATION_LABELS } from './bank-reconciliation.js';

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
export function consolidateHistory(files, invoices = []) {
  const exceptions = [];
  const all = [];
  let received = 0, duplicatesInFiles = 0;
  const seenKeys = new Set();
  for (const file of Array.isArray(files) ? files : []) {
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

  /* Fatura paga no extrato × fatura importada: valor exato e data
     perto do vencimento. Casou = liquidação, fora da despesa (a
     despesa já está nas compras da fatura). Sem casamento, vira
     exceção para decisão — nunca some nem duplica em silêncio. */
  const invoiceList = (Array.isArray(invoices) ? invoices : []).map(inv => ({
    id: inv.id || null, card_name: clean(inv.card_name), total: round2(inv.total),
    due_at: clean(inv.due_at).slice(0, 10), matched: false
  })).filter(inv => inv.total > 0 && /^\d{4}-\d{2}-\d{2}$/.test(inv.due_at));
  let invoicePaymentsMatched = 0, invoicePaymentsTotal = 0;
  for (const entry of all) {
    entry.invoice_payment = entry.amount < 0 && isInvoicePaymentDescription(entry.description);
    if (!entry.invoice_payment) continue;
    const value = Math.abs(entry.amount);
    const match = invoiceList.find(inv => !inv.matched
      && Math.abs(inv.total - value) <= 0.01
      && Math.abs(new Date(entry.date + 'T12:00:00Z') - new Date(inv.due_at + 'T12:00:00Z')) <= 15 * 86400000);
    if (match) {
      match.matched = true;
      entry.invoice_matched = match.card_name + ' · venc. ' + match.due_at;
      invoicePaymentsMatched++;
      invoicePaymentsTotal = round2(invoicePaymentsTotal + value);
    } else {
      exceptions.push({
        kind: 'fatura_sem_casamento',
        message: 'Pagamento de fatura de ' + value.toFixed(2).replace('.', ',') + ' em ' + entry.date +
          ' ("' + entry.description + '") não casou com nenhuma fatura importada. Suba a fatura desse mês ou confirme que é despesa.'
      });
    }
  }
  for (const inv of invoiceList) {
    if (!inv.matched) {
      exceptions.push({
        kind: 'fatura_sem_pagamento',
        message: 'Fatura ' + inv.card_name + ' de ' + inv.total.toFixed(2).replace('.', ',') +
          ' (venc. ' + inv.due_at + ') ainda não apareceu paga nos extratos do período.'
      });
    }
  }

  const months = new Map();
  let salesTotal = 0, salesCount = 0, inTotal = 0, outTotal = 0, transfersTotal = 0;
  for (const entry of all) {
    const month = entry.date.slice(0, 7);
    if (!months.has(month)) months.set(month, { month, in: 0, out: 0, net: 0, sales: 0, count: 0, by_category: {} });
    const m = months.get(month);
    m.count++;
    const cat = entry.invoice_payment && entry.invoice_matched ? 'fatura_paga' : entry.classification;
    m.by_category[cat] = round2((m.by_category[cat] || 0) + entry.amount);
    if (entry.classification === 'transferencia') { transfersTotal = round2(transfersTotal + entry.amount); continue; }
    if (entry.invoice_payment && entry.invoice_matched) continue; /* liquidação, não despesa nova */
    if (entry.amount > 0) { m.in = round2(m.in + entry.amount); inTotal = round2(inTotal + entry.amount); }
    else { m.out = round2(m.out - entry.amount); outTotal = round2(outTotal - entry.amount); }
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
    category_labels: { ...CLASSIFICATION_LABELS, fatura_paga: 'Fatura paga (liquidação)' },
    invoices: invoiceList,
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
