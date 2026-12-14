/* ED & DU — Importação de fatura de cartão (lógica pura, testável).
   Transforma os lançamentos conferidos pelo profissional em contas a pagar:
   a parcela do mês vence no vencimento da fatura e as parcelas futuras são
   projetadas mês a mês. Nada é inventado: valor, parcela e vencimento vêm
   da fatura conferida; estorno (valor negativo) não vira conta a pagar,
   apenas abate a conferência do total. */

const round2 = value => Math.round(Number(value || 0) * 100) / 100;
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
    return {
      merchant, amount,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
      installments, installment_no: installments === null ? null : (installmentNo || 1),
      category: clean(p.category || invoice.category || 'Cartão').slice(0, 80) || 'Cartão'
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
    force: body.force === true
  };
}

/* Gera as contas a pagar: parcela atual no vencimento da fatura e as
   futuras projetadas. Estornos ficam de fora das contas (só conferência). */
export function buildInvoiceItems(invoice, purchases, invoiceKey) {
  const items = [];
  let currentTotal = 0, futureTotal = 0, creditsTotal = 0;
  for (const p of purchases) {
    if (p.amount < 0) { creditsTotal = round2(creditsTotal + p.amount); continue; }
    const totalInstallments = p.installments || 1;
    const firstNo = p.installment_no || 1;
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
        classification: invoice.classification,
        metadata: {
          kind: projected ? 'installment_projection' : 'invoice_purchase',
          invoice_key: invoiceKey,
          card_name: invoice.card_name,
          card_last4: invoice.card_last4,
          invoice_due_at: invoice.due_at,
          purchase_date: p.date,
          installment_no: totalInstallments > 1 ? no : null,
          installments: totalInstallments > 1 ? totalInstallments : null,
          projected,
          ocr: true
        }
      });
      if (projected) futureTotal = round2(futureTotal + p.amount);
      else currentTotal = round2(currentTotal + p.amount);
    }
  }
  const checkedTotal = round2(currentTotal + creditsTotal);
  return {
    items,
    summary: {
      current_total: currentTotal,
      credits_total: creditsTotal,
      checked_total: checkedTotal,
      invoice_total: invoice.total,
      divergence: round2(checkedTotal - invoice.total),
      future_total: futureTotal,
      future_count: items.filter(i => i.metadata.projected).length,
      current_count: items.filter(i => !i.metadata.projected).length
    }
  };
}
