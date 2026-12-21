// ED & DU — reconsulta oficial do gateway antes de liquidar (auditoria
// 21/12/2026). Webhook assinado prova origem, não prova pagamento: quem
// diz "pago" e o valor é a API oficial do gateway. Sem credencial ou sem
// endpoint de reconsulta configurado, o retorno é verified:false e o
// webhook registra o evento como PENDING_VERIFICATION — nunca baixa a
// comanda pelo payload sozinho.

const clean = v => String(v ?? '').trim();

export async function recheckGatewayPayment(env, provider, ids = {}, fetchImpl = fetch) {
  try {
    if (provider === 'Stripe') {
      const key = clean(env.STRIPE_SECRET_KEY);
      if (!key || !ids.sessionId) return { verified: false, reason: 'STRIPE_RECHECK_NOT_CONFIGURED' };
      const r = await fetchImpl('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(ids.sessionId),
        { headers: { Authorization: 'Bearer ' + key, 'Stripe-Version': '2024-09-30.acacia' } });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return { verified: false, reason: 'STRIPE_RECHECK_FAILED_' + r.status };
      return { verified: true, paid: data.payment_status === 'paid',
        paidAmount: Number.isFinite(Number(data.amount_total)) ? Number(data.amount_total) / 100 : undefined,
        status: String(data.payment_status || '').toUpperCase() };
    }
    if (provider === 'PagBank') {
      const token = clean(env.PAGBANK_TOKEN);
      const base = clean(env.PAGBANK_API_BASE || 'https://api.pagseguro.com').replace(/\/$/, '');
      if (!token || !(ids.checkoutId || ids.chargeId)) return { verified: false, reason: 'PAGBANK_RECHECK_NOT_CONFIGURED' };
      const path = ids.checkoutId ? '/checkouts/' + encodeURIComponent(ids.checkoutId)
        : '/charges/' + encodeURIComponent(ids.chargeId);
      const r = await fetchImpl(base + path,
        { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'User-Agent': 'EDDU-Terapia-da-Beleza/1.0' } });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return { verified: false, reason: 'PAGBANK_RECHECK_FAILED_' + r.status };
      const charge = Array.isArray(data.charges) ? (data.charges[0] || {}) : data;
      const status = String(charge.status || data.status || '').toUpperCase();
      const cents = Number(charge.amount?.value);
      return { verified: true, paid: status === 'PAID',
        paidAmount: Number.isFinite(cents) ? cents / 100 : undefined, status };
    }
    if (provider === 'Asaas') {
      const key = clean(env.ASAAS_API_KEY);
      const base = clean(env.ASAAS_BASE_URL || 'https://api.asaas.com/v3').replace(/\/$/, '');
      if (!key || !(ids.paymentId || ids.checkoutId)) return { verified: false, reason: 'ASAAS_RECHECK_NOT_CONFIGURED' };
      const path = ids.paymentId ? '/payments/' + encodeURIComponent(ids.paymentId)
        : '/checkouts/' + encodeURIComponent(ids.checkoutId);
      const r = await fetchImpl(base + path,
        { headers: { accept: 'application/json', access_token: key, 'user-agent': 'EDDU-Terapia-da-Beleza/1.0' } });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return { verified: false, reason: 'ASAAS_RECHECK_FAILED_' + r.status };
      const status = String(data.status || '').toUpperCase();
      const value = Number(data.value);
      return { verified: true, paid: ['RECEIVED', 'CONFIRMED', 'PAID'].includes(status),
        paidAmount: Number.isFinite(value) && value > 0 ? value : undefined, status };
    }
    if (provider === 'PicPay') {
      // Endpoint de reconsulta por merchantChargeId não está documentado no
      // repo: não inventamos URL. Com PICPAY_CHARGE_STATUS_URL_TEMPLATE
      // (contendo {merchantChargeId}) + credenciais OAuth no painel, a
      // reconsulta roda; sem isso, PicPay nunca liquida pelo webhook.
      const template = clean(env.PICPAY_CHARGE_STATUS_URL_TEMPLATE);
      const clientId = clean(env.PICPAY_CLIENT_ID), secret = clean(env.PICPAY_CLIENT_SECRET);
      if (!template.includes('{merchantChargeId}') || !clientId || !secret || !ids.merchantChargeId) {
        return { verified: false, reason: 'PICPAY_RECHECK_NOT_CONFIGURED' };
      }
      const base = clean(env.PICPAY_API_BASE || 'https://ecommerce-api.svcp.picpay.com').replace(/\/$/, '');
      const tr = await fetchImpl(base + '/oauth2/token', { method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret }) });
      const tb = await tr.json().catch(() => ({}));
      if (!tr.ok || !tb.access_token) return { verified: false, reason: 'PICPAY_RECHECK_AUTH_FAILED' };
      const url = template.replace('{merchantChargeId}', encodeURIComponent(ids.merchantChargeId));
      const r = await fetchImpl(url, { headers: { Accept: 'application/json', Authorization: 'Bearer ' + tb.access_token } });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return { verified: false, reason: 'PICPAY_RECHECK_FAILED_' + r.status };
      const d = data.data || data;
      const tx = Array.isArray(d.transactions) ? (d.transactions[0] || {}) : (d.transaction || {});
      const status = String(d.status || tx.status || tx.transactionStatus || '').toUpperCase();
      const cents = Number(tx.amount);
      return { verified: true, paid: status === 'PAID' || status === 'PAYED',
        paidAmount: Number.isFinite(cents) ? cents / 100 : undefined, status };
    }
    return { verified: false, reason: 'UNKNOWN_PROVIDER' };
  } catch (error) {
    return { verified: false, reason: 'RECHECK_ERROR:' + String(error?.message || error).slice(0, 120) };
  }
}

// Decide a liquidação: só pago verificado liquida; o resto registra evento.
export function settlementDecision(webhookPaid, recheck) {
  if (!webhookPaid) return { paid: false, status: null, verification: 'not_paid_event' };
  if (!recheck?.verified) return { paid: false, status: 'PENDING_VERIFICATION', verification: recheck?.reason || 'unverified' };
  if (!recheck.paid) return { paid: false, status: recheck.status || 'PENDING', verification: 'official_not_paid' };
  return { paid: true, status: 'PAID', verification: 'official', paidAmount: recheck.paidAmount };
}
