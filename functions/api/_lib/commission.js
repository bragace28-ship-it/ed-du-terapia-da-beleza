/* ED & DU — Comissão por item da comanda (lógica pura, testável).
   Correção da varredura 15/12/2026: antes a comissão era
   max(percentual dos itens) aplicado sobre a SOMA dos itens, ignorando
   desconto e percentuais diferentes por item/profissional. Agora é
   Σ (total do item × percentual do item), com o desconto da comanda
   rateado proporcionalmente entre os itens (fator = total líquido da
   comanda / soma bruta dos itens, limitado a 0–1: desconto nunca vira
   acréscimo). Percentual do item ausente/zero cai para o percentual
   cadastrado do profissional; sem nenhum, o item não gera comissão. */

const round2 = value => Math.round(Number(value || 0) * 100) / 100;

export function commissionDiscountFactor(itemsGrossTotal, commandTotal) {
  const gross = Number(itemsGrossTotal || 0);
  const net = Number(commandTotal || 0);
  if (!(gross > 0)) return 1;
  if (!Number.isFinite(net) || net < 0) return 1;
  return Math.min(1, Math.max(0, net / gross));
}

/* items: [{professional_id, total|quantity+unit_price,
   commission_percent, professional_rate}] já com o profissional
   resolvido (item ou comanda). Devolve uma linha por profissional:
   {professional_id, base_amount (líquida, após rateio),
    commission_amount, commission_rate (média ponderada)}. */
export function computeCommissionRows(items, commandTotal) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const grossOf = item => {
    const total = Number(item.total);
    if (Number.isFinite(total)) return total;
    return Number(item.quantity || 1) * Number(item.unit_price || 0);
  };
  const grossTotal = list.reduce((sum, item) => sum + grossOf(item), 0);
  const factor = commissionDiscountFactor(grossTotal, commandTotal);
  const byProfessional = new Map();
  for (const item of list) {
    const professionalId = item.professional_id || null;
    if (!professionalId) continue;
    const itemPercent = Number(item.commission_percent || 0);
    const rate = itemPercent > 0 ? itemPercent : Number(item.professional_rate || 0);
    if (!(rate > 0)) continue;
    const base = grossOf(item) * factor;
    const row = byProfessional.get(professionalId) || {
      professional_id: professionalId, base_amount: 0, commission_amount: 0
    };
    row.base_amount += base;
    row.commission_amount += base * rate / 100;
    byProfessional.set(professionalId, row);
  }
  return [...byProfessional.values()]
    .filter(row => row.commission_amount > 0)
    .map(row => ({
      professional_id: row.professional_id,
      base_amount: round2(row.base_amount),
      commission_amount: round2(row.commission_amount),
      commission_rate: row.base_amount > 0
        ? Math.round((row.commission_amount / row.base_amount * 100) * 10000) / 10000
        : 0
    }));
}
