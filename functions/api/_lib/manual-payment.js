// Bancos manuais — PagBank, Nubank e PicPay (link colado) e dinheiro.
// Decisão do Carlos (15/12/2026): cansou dos gateways; a cobrança da comanda
// é só nesses três bancos, no fluxo manual (abre o app do banco, gera/copia
// o link lá, volta e cola aqui, envia ao cliente e confirma na mão).
// Asaas/Stripe saem da tela de cobrança por enquanto — código e histórico
// deles não são apagados.
// Decisão do Carlos (06/12/2026): o salão não tem maquininha e cobra pelo
// Nubank; o Nubank não tem integração/API nem link que abra a cobrança já
// preenchida, e o tap (NuTap) só funciona dentro do app do Nubank. Então o
// profissional gera o link no app do Nubank, cola aqui, o ED & DU envia ao
// cliente como checkout e a confirmação é MANUAL (quem confirmou e quando
// ficam registrados). Dinheiro é o mesmo princípio no balcão, com troco.
// Regra de pagamento do Carlos: pago tem que ser igual ao cobrado;
// divergência é registrada, nunca some em silêncio e nunca baixa sozinha.

export const MANUAL_BANKS = {
  pagbank: {
    bank: 'PagBank', kind: 'pagbank_maquininha', androidPackage: 'br.com.uol.ps.myaccount',
    knownHosts: ['pagbank.com.br', 'pagseguro.com.br', 'pagseguro.uol.com.br'],
    instruction: 'No app do PagBank, abra a área de vendas/cobranças, gere um link de pagamento com o valor da comanda, copie o link e volte para cá para colar.'
  },
  nubank: {
    bank: 'Nubank', kind: 'nubank_link', androidPackage: 'com.nu.production',
    knownHosts: ['nubank.com.br', 'nu.com.br'],
    instruction: 'No app do Nubank, abra a área de cobrança/link de pagamento, gere o link com o valor da comanda, copie o link e volte para cá para colar. Pix pelo Nubank é 0% de taxa.'
  },
  picpay: {
    bank: 'PicPay', kind: 'picpay_link', androidPackage: 'com.picpay',
    knownHosts: ['picpay.com', 'picpay.me'],
    instruction: 'No app do PicPay, abra a área de cobrança/link de pagamento, gere o link com o valor da comanda, copie o link e volte para cá para colar.'
  }
};

/* Cobrança da comanda — SÓ estas modalidades (Carlos, 21/12/2026):
   PagBank = maquininha física; Nubank = link ou Tap; PicPay = link ou
   Tap; + dinheiro no balcão. Nada além. pagbank_link fica só como
   legado para confirmar/cancelar/reenviar cobrança já pendente. */
export const MANUAL_KINDS = {
  pagbank_maquininha: { gateway: 'PagBank (maquininha)', method: 'MANUAL_MAQUININHA', label: 'PagBank — maquininha física', bank: 'PagBank', bankKey: 'pagbank', modality: 'maquininha', presential: true },
  nubank_link: { gateway: 'Nubank (manual)', method: 'MANUAL_LINK', label: 'Nubank — link de pagamento', bank: 'Nubank', bankKey: 'nubank', modality: 'link', presential: false },
  nubank_tap: { gateway: 'Nubank (Tap)', method: 'MANUAL_TAP', label: 'Nubank — Tap (aproximação)', bank: 'Nubank', bankKey: 'nubank', modality: 'tap', presential: true },
  picpay_link: { gateway: 'PicPay (manual)', method: 'MANUAL_LINK', label: 'PicPay — link de pagamento', bank: 'PicPay', bankKey: 'picpay', modality: 'link', presential: false },
  picpay_tap: { gateway: 'PicPay (Tap)', method: 'MANUAL_TAP', label: 'PicPay — Tap (aproximação)', bank: 'PicPay', bankKey: 'picpay', modality: 'tap', presential: true },
  cash: { gateway: 'Dinheiro (manual)', method: 'CASH', label: 'PDV dinheiro', bank: null, bankKey: null, modality: 'cash', presential: true },
  pagbank_link: { gateway: 'PagBank (manual)', method: 'MANUAL_LINK', label: 'PagBank (link manual)', bank: 'PagBank', bankKey: 'pagbank', modality: 'link', presential: false, legacy: true }
};
export const CHARGEABLE_MANUAL_KINDS = ['pagbank_maquininha','nubank_link','nubank_tap','picpay_link','picpay_tap','cash'];

export function isManualLinkKind(kind) {
  return MANUAL_KINDS[kind]?.modality === 'link';
}
export function isManualBankKind(kind) {
  return !!MANUAL_KINDS[kind]?.bank;
}

/* Abrir o app do banco: no Android dá para tentar abrir o app instalado
   pelo pacote (intent). Não há esquema iOS verificado dos três bancos, então
   no iPhone/outros a tela mostra a instrução de abrir manualmente — nunca
   inventamos um deep link. Abrir o app não preenche valor nem gera o link:
   isso continua sendo feito pelo profissional dentro do app do banco. */
export function bankAppOpenUrl(bankKey, userAgent) {
  const spec = MANUAL_BANKS[bankKey];
  if (!spec) return '';
  if (!/android/i.test(String(userAgent ?? ''))) return '';
  return 'intent:#Intent;package=' + spec.androidPackage +
    ';action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end';
}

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
export function validateManualLink(raw, bankKey) {
  const bank = MANUAL_BANKS[bankKey] || null;
  const bankName = bank ? bank.bank : 'banco';
  const value = String(raw ?? '').trim();
  if (!value) return { ok: false, error: 'Cole o link de pagamento gerado no app do ' + bankName + '.' };
  if (value.length > 2048) return { ok: false, error: 'O link colado é longo demais. Confira se colou só o link.' };
  let url;
  try { url = new URL(value); } catch { return { ok: false, error: 'O texto colado não é um link válido. Gere o link no app do ' + bankName + ' e cole aqui.' }; }
  if (url.protocol !== 'https:') return { ok: false, error: 'O link precisa começar com https://. Confira o link gerado no ' + bankName + '.' };
  if (url.username || url.password) return { ok: false, error: 'Link com usuário/senha embutidos não é aceito.' };
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return { ok: false, error: 'O endereço do link não parece válido. Confira o link gerado no ' + bankName + '.' };
  const host = url.hostname.toLowerCase();
  const hostMatches = hosts => hosts.some(h => host === h || host.endsWith('.' + h));
  if (bank) {
    // Link de outro banco colado aqui é erro quase certo: recusa com o nome.
    for (const [key, other] of Object.entries(MANUAL_BANKS)) {
      if (key !== bankKey && hostMatches(other.knownHosts)) {
        return { ok: false, error: 'Esse link é do ' + other.bank + ', mas você escolheu cobrar pelo ' + bank.bank + '. Cole o link gerado no app do ' + bank.bank + ' ou volte e escolha o ' + other.bank + '.' };
      }
    }
    if (!hostMatches(bank.knownHosts)) {
      // Domínio fora dos conhecidos: aceita (encurtador/link novo do banco),
      // mas avisa na tela para conferir antes de enviar ao cliente.
      return { ok: true, url: url.toString(), host, hostKnown: false, warning: 'O endereço do link (' + host + ') não é um domínio conhecido do ' + bank.bank + '. Confira se o link foi gerado no app do ' + bank.bank + ' antes de enviar ao cliente.' };
    }
    return { ok: true, url: url.toString(), host, hostKnown: true };
  }
  return { ok: true, url: url.toString(), host, hostKnown: null };
}

// Resultado da confirmação manual.
// - dinheiro: recebido >= cobrado baixa e devolve o troco; recebido menor é
//   divergência (não baixa).
// - link de banco manual: o valor que caiu tem que ser igual ao cobrado (tolerância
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

export function manualCheckoutMessage({ clientName, amountLabel, checkoutUrl, bankName, methodLabel }) {
  const first = String(clientName ?? '').trim().split(/\s+/)[0];
  const greeting = first ? 'Olá, ' + first + '! ' : 'Olá! ';
  const bank = String(bankName ?? '').trim() || 'Nubank';
  const method = String(methodLabel ?? '').trim();
  return greeting + 'Aqui é do ED & DU | Terapia da Beleza. Sua comanda ficou em ' + amountLabel +
    (method ? ' (' + method + ')' : '') +
    '. Para pagar pelo ' + bank + ', é só abrir este link: ' + checkoutUrl +
    ' — qualquer dúvida, chama a gente por aqui.';
}
