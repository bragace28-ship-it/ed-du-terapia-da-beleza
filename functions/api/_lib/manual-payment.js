// PDV manual — Nubank (link colado) e dinheiro (balcão).
// Decisão do Carlos (06/12/2026): o salão não tem maquininha e cobra pelo
// Nubank; o Nubank não tem integração/API nem link que abra a cobrança já
// preenchida, e o tap (NuTap) só funciona dentro do app do Nubank. Então o
// profissional gera o link no app do Nubank, cola aqui, o ED & DU envia ao
// cliente como checkout e a confirmação é MANUAL (quem confirmou e quando
// ficam registrados). Dinheiro é o mesmo princípio no balcão, com troco.
// Regra de pagamento do Carlos: pago tem que ser igual ao cobrado;
// divergência é registrada, nunca some em silêncio e nunca baixa sozinha.

export const MANUAL_KINDS = {
  nubank_link: { gateway: 'Nubank (manual)', method: 'MANUAL_LINK', label: 'PDV Nubank (link manual)' },
  cash: { gateway: 'Dinheiro (manual)', method: 'CASH', label: 'PDV dinheiro' }
};

export function manualMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100) / 100;
}

// Aceita "1.234,56", "1234,56", "1234.56" e "R$ 1.234,56".
export function parseManualAmountInput(raw) {
  if (typeof raw === 'number') return manualMoney(raw);
  let s = String(raw ?? '').trim().replace(/R\$\s*/i, '').replace(/\s+/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return manualMoney(Number(s));
}

// O link colado é validado quanto ao formato, mas NUNCA é buscado/executado
// pelo servidor — quem abre é o cliente, no aparelho dele.
export function validateManualLink(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return { ok: false, error: 'Cole o link de pagamento gerado no app do Nubank.' };
  if (value.length > 2048) return { ok: false, error: 'O link colado é longo demais. Confira se colou só o link.' };
  let url;
  try { url = new URL(value); } catch { return { ok: false, error: 'O texto colado não é um link válido. Gere o link no app do Nubank e cole aqui.' }; }
  if (url.protocol !== 'https:') return { ok: false, error: 'O link precisa começar com https://. Confira o link gerado no Nubank.' };
  if (url.username || url.password) return { ok: false, error: 'Link com usuário/senha embutidos não é aceito.' };
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return { ok: false, error: 'O endereço do link não parece válido. Confira o link gerado no Nubank.' };
  return { ok: true, url: url.toString() };
}

// Resultado da confirmação manual.
// - dinheiro: recebido >= cobrado baixa e devolve o troco; recebido menor é
//   divergência (não baixa).
// - link Nubank: o valor que caiu tem que ser igual ao cobrado (tolerância
//   de 1 centavo, igual ao P0 dos gateways); qualquer diferença, para mais
//   ou para menos, é divergência registrada e não baixa sozinha.
export function manualConfirmOutcome({ kind, charged, received }) {
  const chargedAmount = manualMoney(charged);
  const receivedAmount = manualMoney(received);
  if (!Number.isFinite(chargedAmount) || chargedAmount <= 0) return { state: 'invalid', error: 'Valor cobrado inválido.' };
  if (!Number.isFinite(receivedAmount) || receivedAmount < 0) return { state: 'invalid', error: 'Informe o valor recebido.' };
  const diffCents = Math.round(receivedAmount * 100) - Math.round(chargedAmount * 100);
  const diff = diffCents / 100;
  if (kind === 'cash') {
    if (diffCents >= -1) return { state: diffCents > 1 ? 'change' : 'exact', settles: true, chargedAmount, receivedAmount, changeAmount: Math.max(0, diff), diffAmount: diff };
    return { state: 'divergence', settles: false, chargedAmount, receivedAmount, changeAmount: 0, diffAmount: diff };
  }
  if (Math.abs(diffCents) <= 1) return { state: 'exact', settles: true, chargedAmount, receivedAmount, changeAmount: 0, diffAmount: diff };
  return { state: 'divergence', settles: false, chargedAmount, receivedAmount, changeAmount: 0, diffAmount: diff };
}

export function normalizeWhatsappPhone(raw) {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 10 || digits.length === 11) digits = '55' + digits;
  if (digits.length < 12 || digits.length > 13) return '';
  return digits;
}

export function whatsappLink(phone, message) {
  const digits = normalizeWhatsappPhone(phone);
  if (!digits) return '';
  return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(String(message ?? ''));
}

export function manualCheckoutMessage({ clientName, amountLabel, checkoutUrl }) {
  const first = String(clientName ?? '').trim().split(/\s+/)[0];
  const greeting = first ? 'Olá, ' + first + '! ' : 'Olá! ';
  return greeting + 'Aqui é do ED & DU | Terapia da Beleza. Sua comanda ficou em ' + amountLabel +
    '. Para pagar pelo Nubank, é só abrir este link: ' + checkoutUrl +
    ' — qualquer dúvida, chama a gente por aqui.';
}
