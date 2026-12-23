/* ED & DU — Importação de fatura de cartão (lógica pura, testável).
   Transforma os lançamentos conferidos pelo profissional em contas a pagar:
   a parcela do mês vence no vencimento da fatura e as parcelas futuras são
   projetadas mês a mês. Nada é inventado: valor, parcela e vencimento vêm
   da fatura conferida; estorno (valor negativo) não vira conta a pagar,
   apenas abate a conferência do total.
   Categoria e lado (salão/pessoal/casa+salão) são POR ITEM, pelo
   estabelecimento (expense-categories), nunca a fatura inteira como
   "Salão/Cartão": mercado e streaming no mesmo cartão do salão não
   viram gasto do salão. Item sem regra conhecida fica com a
   classificação geral da fatura só como registro, marcado
   a_confirmar no metadata para a tela mostrar "a classificar". */
import { categorizeExpense } from './expense-categories.js';

const round2 = value => Math.round(Number(value || 0) * 100) / 100;
const SCOPE_TO_CLASSIFICATION = { salao: 'Salão', pessoal: 'Casa', compartilhada: 'Híbrida' };
const clean = value => String(value ?? '').trim();

export function addMonthsClamped(isoDate, months) {
  const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return target.getUTCFullYear() + '-' + String(target.getUTCMonth() + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}

/* Impressão digital da fatura para barrar duplicidade: mesmo cartão,
   mesmo vencimento e mesmo total = mesma fatura, mesmo que o arquivo
   tenha outro nome. */
export function invoiceFingerprint({ card_name, card_last4, due_at, total }) {
  const base = [clean(card_name).toLowerCase(), clean(card_last4), clean(due_at).slice(0, 10), round2(total).toFixed(2)].join('|');
  let hash = 0x811c9dc5;
  for (let i = 0; i < base.length; i++) {
    hash ^= base.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return 'inv-' + hash.toString(16).padStart(8, '0');
}

/* Identidade da compra parcelada entre faturas: mesmo cartão, mesmo
   estabelecimento, mesma data de compra (quando lida), mesmo valor da
   parcela e mesmo total de parcelas = mesma compra. É o que permite
   substituir a projeção do mês passado pela parcela real deste mês e
   não duplicar as futuras ao importar a fatura seguinte. Sem data de
   compra, a chave é mais fraca (estabelecimento+valor+parcelas) e a
   substituição só atinge projeções ainda abertas e não pagas. */
export function invoicePurchaseKey(invoice, purchase) {
  const norm = value => clean(value).toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const base = [
    norm(invoice.card_name), clean(invoice.card_last4),
    norm(purchase.merchant), clean(purchase.date).slice(0, 10),
    round2(purchase.amount).toFixed(2), String(purchase.installments || 1)
  ].join('|');
  let hash = 0x811c9dc5;
  for (let i = 0; i < base.length; i++) {
    hash ^= base.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return 'pur-' + hash.toString(16).padStart(8, '0');
}

export function validateInvoiceImport(body) {
  const invoice = body && typeof body === 'object' ? body.invoice : null;
  if (!invoice || typeof invoice !== 'object') throw new Error('Dados da fatura ausentes.');
  const cardName = clean(invoice.card_name).slice(0, 120);
  if (!cardName) throw new Error('Informe o cartão da fatura.');
  const dueAt = clean(invoice.due_at).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueAt) || !Number.isFinite(new Date(dueAt + 'T12:00:00').getTime())) {
    throw new Error('Informe o vencimento da fatura.');
  }
  const total = round2(invoice.total);
  if (!(total > 0)) throw new Error('Informe o total da fatura.');
  const classification = clean(invoice.classification || 'Salão');
  if (!['Salão', 'Casa', 'Híbrida'].includes(classification)) throw new Error('Classificação inválida.');
  const purchases = Array.isArray(body.purchases) ? body.purchases : [];
  if (!purchases.length) throw new Error('Nenhum lançamento marcado para importar.');
  if (purchases.length > 300) throw new Error('Lançamentos demais em uma fatura (limite 300).');
  const items = purchases.map((p, index) => {
    const merchant = clean(p.merchant).slice(0, 180);
    if (!merchant || merchant === 'A conferir') throw new Error('Preencha o estabelecimento do lançamento ' + (index + 1) + '.');
    /* Pagamento da fatura anterior / crédito saldo parc. não é compra
       nem estorno deste mês: o servidor recusa, mesmo se a tela mandar. */
    if (/\b(pagamento\s+(de|da|do)?\s*fatura|pagamento\s+recebido|pagamento\s+efetuado|pagamento\s+anterior|cr[eé]dito\s+saldo|saldo\s+parc|ajuste\s+de\s+saldo)\b/i.test(merchant) ||
        clean(p.kind).toLowerCase() === 'pagamento') {
      throw new Error('"' + merchant + '" é pagamento da fatura anterior ou crédito de saldo, não compra deste mês. Desmarque esse lançamento e confira a soma com o total.');
    }
    const amount = round2(p.amount);
    if (!amount || !Number.isFinite(amount)) throw new Error('Confira o valor de "' + merchant + '".');
    const date = clean(p.date).slice(0, 10);
    const installments = p.installments == null ? null : Number(p.installments);
    const installmentNo = p.installment_no == null ? null : Number(p.installment_no);
    if (installments !== null && (!Number.isInteger(installments) || installments < 2 || installments > 48)) {
      throw new Error('Confira o total de parcelas de "' + merchant + '".');
    }
    if (installments !== null && installmentNo !== null &&
        (!Number.isInteger(installmentNo) || installmentNo < 1 || installmentNo > installments)) {
      throw new Error('Confira o número da parcela de "' + merchant + '".');
    }
    /* Categoria/lado por item: informado na tela vence; senão, a
       regra pelo estabelecimento; sem regra, categoria geral da
       fatura e lado a confirmar (nunca "salão" por chute). */
    const guessed = categorizeExpense(merchant);
    const explicitCategory = clean(p.category).slice(0, 80);
    const category = explicitCategory && explicitCategory !== 'Cartão'
      ? explicitCategory
      : guessed.category !== 'Outras despesas'
        ? guessed.category
        : clean(invoice.category || 'Cartão').slice(0, 80) || 'Cartão';
    const explicitClassification = ['Salão', 'Casa', 'Híbrida'].includes(clean(p.classification))
      ? clean(p.classification) : null;
    const expenseScope = explicitClassification
      ? { 'Salão': 'salao', 'Casa': 'pessoal', 'Híbrida': 'compartilhada' }[explicitClassification]
      : guessed.scope;
    return {
      merchant, amount,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
      installments, installment_no: installments === null ? null : (installmentNo || 1),
      category,
      classification: explicitClassification || SCOPE_TO_CLASSIFICATION[guessed.scope] || classification,
      expense_scope: expenseScope,
      category_source: explicitCategory && explicitCategory !== 'Cartão'
        ? 'informada' : guessed.category !== 'Outras despesas' ? 'pelo estabelecimento' : 'a_confirmar',
      classification_source: explicitClassification
        ? 'informada' : guessed.scope !== 'a_classificar' ? 'pelo estabelecimento' : 'a_confirmar'
    };
  });
  return {
    invoice: {
      card_name: cardName,
      card_last4: clean(invoice.card_last4).replace(/\D/g, '').slice(-4) || null,
      due_at: dueAt, total, classification,
      category: clean(invoice.category || 'Cartão').slice(0, 80) || 'Cartão',
      filename: clean(invoice.filename).slice(0, 200) || null,
      mime_type: clean(invoice.mime_type).slice(0, 100) || null
    },
    purchases: items,
    force: body.force === true,
    /* Trava honesta (21/12/2026): divergência soma×total nunca é
       forçada — nem pela tela, nem direto na API. */
    forceDivergence: false
  };
}

/* Gera as contas a pagar: parcela atual no vencimento da fatura e as
   futuras projetadas. Estorno ABATE as contas do mês (antes só entrava
   na conferência e a soma das contas ficava maior que a fatura):
   primeiro nas compras do mesmo estabelecimento, depois nas demais
   compras do mês, sempre visível na descrição e no metadata
   (gross_amount × credit_applied × amount líquido). Estorno maior que
   as compras do mês fica como credits_unapplied no resumo — nunca
   inventa conta negativa. */
export function buildInvoiceItems(invoice, purchases, invoiceKey) {
  const items = [];
  const credits = purchases.filter(p => p.amount < 0)
    .map(p => ({ merchant: p.merchant, remaining: round2(-p.amount) }));
  let grossCurrentTotal = 0, futureTotal = 0;
  const creditsTotal = round2(purchases.filter(p => p.amount < 0)
    .reduce((sum, p) => sum + p.amount, 0));
  const seenInstallments = new Set();
  for (const p of purchases) {
    if (p.amount < 0) continue;
    const totalInstallments = p.installments || 1;
    const firstNo = p.installment_no || 1;
    const purchaseKey = invoicePurchaseKey(invoice, p);
    if (totalInstallments > 1) {
      const seenKey = purchaseKey + '|' + firstNo;
      if (seenInstallments.has(seenKey)) continue; /* mesma compra/parcela repetida na leitura */
      seenInstallments.add(seenKey);
    }
    for (let no = firstNo; no <= totalInstallments; no++) {
      const offset = no - firstNo;
      const projected = offset > 0;
      const due = projected ? addMonthsClamped(invoice.due_at, offset) : invoice.due_at;
      items.push({
        description: p.merchant + (totalInstallments > 1 ? ' — parcela ' + no + '/' + totalInstallments : ''),
        supplier: p.merchant,
        amount: p.amount,
        due_at: due,
        category: p.category,
        classification: p.classification || invoice.classification,
        metadata: {
          expense_category: p.category,
          expense_scope: p.expense_scope || 'a_classificar',
          category_source: p.category_source || 'a_confirmar',
          classification_source: p.classification_source || 'a_confirmar',
          kind: projected ? 'installment_projection' : 'invoice_purchase',
          invoice_key: invoiceKey,
          purchase_key: totalInstallments > 1 ? purchaseKey : null,
          card_name: invoice.card_name,
          card_last4: invoice.card_last4,
          invoice_due_at: invoice.due_at,
          purchase_date: p.date,
          installment_no: totalInstallments > 1 ? no : null,
          installments: totalInstallments > 1 ? totalInstallments : null,
          projected,
          gross_amount: p.amount,
          credit_applied: 0,
          ocr: true
        }
      });
      if (projected) futureTotal = round2(futureTotal + p.amount);
      else grossCurrentTotal = round2(grossCurrentTotal + p.amount);
    }
  }
  /* Abatimento dos estornos nas contas do mês (não nas projetadas). */
  const norm = value => clean(value).toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').trim();
  let creditsApplied = 0;
  for (const credit of credits) {
    const current = items.filter(i => !i.metadata.projected && i.amount > 0);
    const ordered = [
      ...current.filter(i => norm(i.supplier) === norm(credit.merchant)),
      ...current.filter(i => norm(i.supplier) !== norm(credit.merchant))
    ];
    for (const item of ordered) {
      if (credit.remaining <= 0) break;
      const applied = round2(Math.min(item.amount, credit.remaining));
      if (applied <= 0) continue;
      item.amount = round2(item.amount - applied);
      item.metadata.credit_applied = round2(item.metadata.credit_applied + applied);
      credit.remaining = round2(credit.remaining - applied);
      creditsApplied = round2(creditsApplied + applied);
    }
  }
  for (const item of items) {
    if (item.metadata.credit_applied > 0) {
      item.description += ' — estorno abatido R$ ' +
        item.metadata.credit_applied.toFixed(2).replace('.', ',');
    }
  }
  const creditsUnapplied = round2(credits.reduce((sum, c) => sum + c.remaining, 0));
  const currentTotal = round2(items.filter(i => !i.metadata.projected)
    .reduce((sum, i) => sum + i.amount, 0));
  const checkedTotal = round2(grossCurrentTotal + creditsTotal);
  return {
    items,
    summary: {
      current_total: currentTotal,
      gross_current_total: grossCurrentTotal,
      credits_total: creditsTotal,
      credits_applied: creditsApplied,
      credits_unapplied: creditsUnapplied,
      checked_total: checkedTotal,
      invoice_total: invoice.total,
      divergence: round2(checkedTotal - invoice.total),
      future_total: futureTotal,
      future_count: items.filter(i => i.metadata.projected).length,
      current_count: items.filter(i => !i.metadata.projected).length
    }
  };
}
