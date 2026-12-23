/* ED & DU — Análise de Contas a Pagar (lógica pura, testável).
   Calcula tudo a partir das contas reais do Neon: total do mês,
   vencimentos próximos, parcelas futuras projetadas por mês, maiores
   gastos, gasto por cartão e comparação com o mês anterior.
   Conta cancelada não entra em nada; saldo = valor − já pago. */

const round2 = value => Math.round(Number(value || 0) * 100) / 100;

function isoDay(v) {
  if (!v) return '';
  if (v instanceof Date) return isNaN(v) ? '' : v.toISOString().slice(0, 10);
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s); return isNaN(d) ? '' : d.toISOString().slice(0, 10);
}
function monthKey(iso) { return isoDay(iso).slice(0, 7); }
function addMonthsToKey(key, months) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
}
function daysBetween(fromIso, toIso) {
  return Math.round((new Date(toIso + 'T12:00:00') - new Date(fromIso + 'T12:00:00')) / 86400000);
}

export function computePayablesAnalysis(rows, referenceIso) {
  const ref = /^\d{4}-\d{2}-\d{2}$/.test(String(referenceIso || ''))
    ? String(referenceIso).slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const active = (Array.isArray(rows) ? rows : [])
    .filter(r => r && r.status !== 'Cancelada' && r.due_at)
    .map(r => {
      const amount = round2(r.amount);
      const paid = round2(r.paid_amount ?? r.total_paid ?? 0);
      const metadata = r.metadata && typeof r.metadata === 'object' ? r.metadata : {};
      return {
        description: String(r.description || ''),
        supplier: String(r.supplier || ''),
        category: String(r.category || 'Outros'),
        amount, paid, remaining: Math.max(0, round2(amount - paid)),
        due_at: isoDay(r.due_at),
        card_invoice: r.card_invoice === true,
        card_name: metadata.card_name ? String(metadata.card_name) : null,
        projected: metadata.projected === true || metadata.kind === 'installment_projection',
        /* Falta de verdade: fora previsão de fixa, a confirmar e projeção. */
        real: !(metadata.projected === true || metadata.kind === 'installment_projection' ||
          metadata.confirmation_state === 'a_confirmar' ||
          (metadata.kind === 'fixed_bill' && metadata.confirmation_state !== 'valor_confirmado'))
      };
    });

  const currentMonth = monthKey(ref);
  const previousMonth = addMonthsToKey(currentMonth, -1);
  const inMonth = key => active.filter(r => r.real && monthKey(r.due_at) === key);
  const sumRemaining = list => round2(list.reduce((s, r) => s + r.remaining, 0));
  const sumAmount = list => round2(list.reduce((s, r) => s + r.amount, 0));

  const monthRows = inMonth(currentMonth);
  const previousRows = inMonth(previousMonth);
  const monthTotal = sumAmount(monthRows);
  const previousTotal = sumAmount(previousRows);

  const upcoming = {};
  for (const days of [7, 15, 30]) {
    const list = active.filter(r => {
      if (!r.real) return false;
      const diff = daysBetween(ref, r.due_at);
      return r.remaining > 0 && diff >= 0 && diff <= days;
    });
    upcoming['next_' + days] = { total: sumRemaining(list), count: list.length };
  }
  const overdue = active.filter(r => r.real && r.remaining > 0 && r.due_at < ref);

  const futureInstallments = [];
  for (let i = 1; i <= 12; i++) {
    const key = addMonthsToKey(currentMonth, i);
    const list = active.filter(r => r.projected && monthKey(r.due_at) === key && r.remaining > 0);
    if (list.length) futureInstallments.push({ month: key, total: sumRemaining(list), count: list.length });
  }

  const bySupplier = new Map();
  for (const r of monthRows) {
    const key = r.supplier || r.description || 'Sem origem';
    bySupplier.set(key, round2((bySupplier.get(key) || 0) + r.amount));
  }
  const topExpenses = [...bySupplier.entries()]
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  const byCard = new Map();
  for (const r of monthRows) {
    if (!r.card_invoice && !r.card_name) continue;
    const key = r.card_name || 'Cartão';
    byCard.set(key, round2((byCard.get(key) || 0) + r.amount));
  }
  const byCategory = new Map();
  for (const r of monthRows) byCategory.set(r.category, round2((byCategory.get(r.category) || 0) + r.amount));

  return {
    reference: ref,
    month: currentMonth,
    month_total: monthTotal,
    month_remaining: sumRemaining(monthRows),
    month_count: monthRows.length,
    previous_month: previousMonth,
    previous_total: previousTotal,
    month_change: round2(monthTotal - previousTotal),
    month_change_percent: previousTotal > 0 ? round2(((monthTotal - previousTotal) / previousTotal) * 100) : null,
    overdue_total: sumRemaining(overdue),
    overdue_count: overdue.length,
    upcoming,
    future_installments: futureInstallments,
    future_installments_total: round2(futureInstallments.reduce((s, x) => s + x.total, 0)),
    top_expenses: topExpenses,
    by_card: [...byCard.entries()].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total),
    by_category: [...byCategory.entries()].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total),
    pending_total: sumRemaining(active.filter(r => r.real)),
    falta_real: sumRemaining(active.filter(r => r.real))
  };
}
