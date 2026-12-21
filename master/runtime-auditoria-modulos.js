/* ED & DU — Auditoria de módulos (21/12/2026): Indicações e Cupons reais.
   O master travado (index.html, blob aprovado) trazia o bloco B12 com
   indicação de exemplo semeada, saldo fixo de pontos inventado e
   cupons só em memória do aparelho. Este runtime aditivo, injetado depois
   do master, substitui essas telas/funções pelas versões ligadas ao Neon
   pela API genérica existente (/api/data/<entity> via EDDU_NEON_API):
   - Indicações: gift_cards + referrals (referrer_client_id,
     referred_name, referred_phone, gift_card_id, status, points_awarded).
     Validar credita +100 em loyalty_accounts/loyalty_transactions, uma
     única vez por indicação (transação com referral_id é a trava).
   - Cupons: coupons (code, type, value, service_id, active, starts_at,
     expires_at, usage_limit, usage_count, metadata). Criar/listar/
     inativar/compartilhar leem e gravam no Neon; lista vazia é vazia.
   - Nenhum dado de exemplo, nenhum saldo inventado: sem registro no
     Neon, a tela mostra o estado vazio honesto. Erro da API aparece na
     tela (role=alert), nunca só em toast nem fingindo sucesso.
   - Cliente real não usa a API genérica (o bridge bloqueia o perfil
     cliente de propósito): a indicação dela vai ao salão pelo WhatsApp
     com o texto pronto e a tela diz que o registro no Neon é feito pelo
     salão ao receber — sem fingir que já gravou. */
(function () {
  'use strict';
  window.EDDU_AUDITORIA_MODULOS_RUNTIME_READY = true;

  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  };
  var say = function (t) { if (typeof window.toast === 'function') window.toast(t); };
  var money = function (v) {
    var n = Number(v || 0);
    return 'R$ ' + n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };
  var isClientMode = function () {
    return ['client', 'client_unlinked', 'client_unverified'].indexOf(String(window.__EDDU_USER_ROLE || '')) >= 0;
  };
  var rows = function (key) {
    return (window.data && Array.isArray(window.data[key])) ? window.data[key] : [];
  };
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  var BENEFITS = {
    corte: { title: 'Gift Card Corte de Cabelo', prefix: 'EDDU-CORTE-IND' },
    bio: { title: 'Gift Card Bio Nutrição', prefix: 'EDDU-BIO-IND' }
  };
  var REFERRAL_POINTS = 100;

  function randomSuffix() {
    var alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var out = '';
    var buf = null;
    try {
      if (window.crypto && window.crypto.getRandomValues) {
        buf = new Uint8Array(6);
        window.crypto.getRandomValues(buf);
      }
    } catch (e) { buf = null; }
    for (var i = 0; i < 6; i++) {
      var n = buf ? buf[i] : Math.floor(Math.random() * 256);
      out += alphabet[n % alphabet.length];
    }
    return out;
  }
  function generateCode(prefix) {
    return String(prefix || 'EDDU') + '-' + randomSuffix();
  }

  /* ---------- núcleo puro (smoke) ---------- */
  function buildGiftCardPayload(input) {
    input = input || {};
    var benefit = BENEFITS[input.gift] || BENEFITS.corte;
    return {
      code: String(input.code || '').trim().toUpperCase(),
      title: benefit.title,
      /* Benefício é serviço, sem valor em dinheiro: 0 explícito, nunca
         null (coluna pode ser NOT NULL no banco real). */
      value: 0,
      status: 'Disponível',
      metadata: {
        source: 'referral',
        gift: BENEFITS[input.gift] ? input.gift : 'corte',
        referrer_client_id: input.referrer_client_id || null,
        referrer_name: String(input.referrer_name || '').trim() || null,
        referred_name: String(input.referred_name || '').trim(),
        referred_phone: String(input.referred_phone || '').trim() || null
      }
    };
  }
  function buildReferralPayload(input) {
    input = input || {};
    var referredName = String(input.referred_name || '').trim();
    if (!referredName) throw new Error('Escreva o nome da pessoa indicada.');
    var phone = String(input.referred_phone || '').replace(/\D/g, '');
    if (phone.length < 10) throw new Error('Informe o WhatsApp da pessoa indicada com DDD.');
    return {
      referrer_client_id: UUID.test(String(input.referrer_client_id || '')) ? input.referrer_client_id : null,
      referred_name: referredName,
      referred_phone: String(input.referred_phone || '').trim(),
      gift_card_id: UUID.test(String(input.gift_card_id || '')) ? input.gift_card_id : null,
      status: 'Pendente',
      points_awarded: 0
    };
  }
  function buildCouponPayload(input) {
    input = input || {};
    var type = String(input.type || 'percent').toLowerCase();
    if (['percent', 'fixed', 'service'].indexOf(type) < 0) throw new Error('Tipo de cupom não reconhecido: ' + type);
    var value = Number(String(input.value == null ? '' : input.value).replace(',', '.'));
    if (type === 'percent' && !(value > 0 && value <= 100)) throw new Error('Percentual precisa estar entre 1% e 100%.');
    if (type === 'fixed' && !(value > 0)) throw new Error('Informe um valor de desconto maior que zero.');
    if (type === 'service' && !UUID.test(String(input.service_id || ''))) {
      throw new Error('Selecione o serviço do benefício (cadastro real do Neon).');
    }
    var limit = input.usage_limit === '' || input.usage_limit == null ? 1 : Number(input.usage_limit);
    if (!Number.isInteger(limit) || limit < 1) throw new Error('Limite de usos precisa ser um número inteiro a partir de 1.');
    var expires = String(input.expires_at || '').trim();
    return {
      code: String(input.code || '').trim().toUpperCase(),
      type: type,
      value: type === 'service' ? (Number.isFinite(value) && value > 0 ? value : 0) : value,
      service_id: type === 'service' ? input.service_id : null,
      active: true,
      starts_at: null,
      expires_at: expires ? expires + 'T23:59:59' : null,
      usage_limit: limit,
      usage_count: 0,
      metadata: {
        source: 'manual',
        client_id: UUID.test(String(input.client_id || '')) ? input.client_id : null,
        client: String(input.client_name || '').trim() || null,
        service_name: String(input.service_name || '').trim() || null,
        consumptions: []
      }
    };
  }
  function couponStatus(c, now) {
    if (!c) return 'inexistente';
    if (c.active !== true) return 'inativo';
    var t = (now instanceof Date ? now : new Date()).getTime();
    if (c.starts_at && new Date(c.starts_at).getTime() > t) return 'ainda não vigente';
    if (c.expires_at && new Date(c.expires_at).getTime() < t) return 'expirado';
    if (c.usage_limit != null && Number(c.usage_count || 0) >= Number(c.usage_limit)) return 'esgotado';
    return 'disponível';
  }
  /* Mesma regra da comanda (runtime-command-operations): cupom de serviço
     exige o serviço na comanda e desconta o preço dele (ou o valor do
     cupom, se menor e maior que zero). */
  function discountForCoupon(c, items) {
    var list = Array.isArray(items) ? items : [];
    var subtotal = list.reduce(function (s, i) { return s + Number(i.total != null ? i.total : Number(i.quantity || 1) * Number(i.unit_price || 0)); }, 0);
    var type = String((c && c.type) || '').toLowerCase();
    var value = Number((c && c.value) || 0);
    var discount = 0;
    if (type === 'percent') discount = subtotal * value / 100;
    else if (type === 'fixed') discount = value;
    else if (type === 'service') {
      var match = list.filter(function (i) { return i.service_id && c.service_id && i.service_id === c.service_id; })[0];
      if (!match) return 0;
      var itemTotal = Number(match.total != null ? match.total : Number(match.quantity || 1) * Number(match.unit_price || 0));
      discount = value > 0 ? Math.min(value, itemTotal) : itemTotal;
    }
    return Math.min(subtotal, Math.max(0, discount));
  }
  function validateCouponRow(c, items, now) {
    if (!c) throw new Error('Cupom inexistente no Neon. Confira o código.');
    var status = couponStatus(c, now);
    if (status !== 'disponível') throw new Error('Este cupom está ' + status + ' e não pode ser aplicado.');
    if (c.service_id && !(Array.isArray(items) && items.some(function (i) { return i.service_id === c.service_id; }))) {
      throw new Error('Este cupom só pode ser usado no serviço correspondente, que não está na comanda.');
    }
    var linkedClient = c.metadata && c.metadata.client_id;
    return { ok: true, status: status, linked_client_id: linkedClient || null };
  }

  /* ---------- estado da tela ---------- */
  var referralError = '';
  var referralNotice = '';
  var lastGift = null; /* {code,title,referralId,referredName} p/ mostrar o código gerado */
  var couponError = '';
  var couponNotice = '';
  var busy = false;

  function clientName(id) {
    var c = rows('clients').filter(function (x) { return x.id === id; })[0];
    return c ? (c.name || c.nome || '') : '';
  }
  function giftCardOf(referral) {
    return rows('giftCards').filter(function (g) { return g.id === referral.gift_card_id; })[0] || null;
  }
  function syncLegacyState() {
    /* Leitores antigos enxergam só o que veio do Neon. O saldo fixo do
       master travado não sobrevive: sem ponto real carregado, é null. */
    if (!window.state) window.state = {};
    window.state.referrals = rows('referrals');
    window.state.coupons = rows('coupons');
    window.state.giftCards = rows('giftCards');
    if (window.state.points === 340) window.state.points = null;
  }

  function errorCard(message) {
    return message
      ? '<div class="card" role="alert" style="border-color:#c0392b;color:#8b1e12"><b>Não deu certo:</b> ' + esc(message) + '</div>'
      : '';
  }
  function noticeCard(message) {
    return message ? '<div class="card" role="status">' + esc(message) + '</div>' : '';
  }

  /* ---------- Indicações (profissional) ---------- */
  function referralsHtml() {
    var list = rows('referrals').slice().sort(function (a, b) {
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
    var pending = list.filter(function (r) { return String(r.status || '') !== 'Validado'; });
    var validated = list.filter(function (r) { return String(r.status || '') === 'Validado'; });
    var clients = rows('clients').filter(function (c) { return c.active !== false; });
    var html = '<div class="masterFinance" data-eddu-referrals="1">' +
      '<h2>Indicações &amp; Gift Cards</h2>' +
      '<p class="sub">Registros reais do Neon. Quem indica recebe <b>+' + REFERRAL_POINTS +
      ' pontos</b> somente após o uso do benefício e o fechamento do serviço, validados aqui.</p>' +
      errorCard(referralError) + noticeCard(referralNotice) +
      (lastGift
        ? '<div class="card" role="status" style="border:2px solid #c9a75e;background:#fffdf5">' +
          '<h3>Gift Card gerado no Neon</h3>' +
          '<p>' + esc(lastGift.title) + ' para <b>' + esc(lastGift.referredName) + '</b></p>' +
          '<p style="font-size:22px;font-weight:800;letter-spacing:1px;color:#6e21b2">' + esc(lastGift.code) + '</p>' +
          '<div class="action-row">' +
          '<button type="button" class="btn" data-eddu-gift-copy="' + esc(lastGift.code) + '">Copiar código</button>' +
          (lastGift.referralId
            ? '<button type="button" class="btn primary" data-eddu-ref-share="' + esc(lastGift.referralId) + '">Enviar pelo WhatsApp</button>'
            : '') +
          '</div></div>'
        : '') +
      '<div class="metric-grid">' +
      '<div class="metric"><b>' + list.length + '</b><small>Total de indicações</small></div>' +
      '<div class="metric warn"><b>' + pending.length + '</b><small>Pendentes</small></div>' +
      '<div class="metric good"><b>' + validated.length + '</b><small>Validadas</small></div>' +
      '</div>' +
      '<div class="card"><h3>Nova indicação / gerar Gift Card</h3>' +
      '<label>Cliente que indica (opcional — para creditar os pontos)</label>' +
      '<select id="edduRefFrom"><option value="">Sem indicador vinculado (vincula depois)</option>' +
      clients.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name || c.nome || '') + '</option>'; }).join('') +
      '</select>' +
      '<p class="sub">O Gift Card gera mesmo sem indicador. Os +' + REFERRAL_POINTS + ' pontos só creditam quando houver cliente indicadora vinculada na validação.</p>' +
      '<label>Nome e sobrenome da pessoa indicada</label><input id="edduRefTo" placeholder="Nome e sobrenome">' +
      '<label>WhatsApp da pessoa indicada</label><input id="edduRefPhone" placeholder="(11) 99999-9999" inputmode="tel">' +
      '<label>Benefício</label><select id="edduRefGift">' +
      '<option value="corte">Gift Card Corte de Cabelo</option>' +
      '<option value="bio">Gift Card Bio Nutrição</option></select>' +
      '<button type="button" class="btn primary full" data-eddu-ref-create="1">Gerar Gift Card no Neon</button>' +
      '</div>' +
      '<h3>Indicações pendentes</h3>';
    if (!pending.length) {
      html += '<div class="card"><b>Nenhuma indicação pendente.</b>' +
        '<p class="sub">A lista está vazia de verdade no Neon — nenhuma indicação de exemplo. ' +
        'Registre a primeira no formulário acima.</p></div>';
    } else {
      html += pending.map(function (r) {
        var gift = giftCardOf(r);
        return '<div class="gift"><span class="status">' + esc(r.status || 'Pendente') + '</span>' +
          '<h3>' + esc(clientName(r.referrer_client_id) || (gift && gift.metadata && gift.metadata.referrer_name) || 'Indicador não vinculado') +
          ' → ' + esc(r.referred_name || '') + '</h3>' +
          '<p>' + esc(gift ? gift.title : 'Gift Card') + (gift ? ' · Código: <b>' + esc(gift.code) + '</b>' : '') + '</p>' +
          '<p>WhatsApp: ' + esc(r.referred_phone || '—') + '</p>' +
          (!r.referrer_client_id
            ? '<label>Vincular cliente indicadora (para os pontos)</label>' +
              '<select id="edduRefLink-' + esc(r.id) + '"><option value="">Selecione a cliente cadastrada</option>' +
              clients.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name || c.nome || '') + '</option>'; }).join('') +
              '</select>'
            : '') +
          '<div class="action-row">' +
          '<button type="button" class="btn" data-eddu-ref-share="' + esc(r.id) + '">Reenviar WhatsApp</button>' +
          '<button type="button" class="btn primary" data-eddu-ref-validate="' + esc(r.id) + '">Validar uso + ' + REFERRAL_POINTS + ' pontos</button>' +
          '</div></div>';
      }).join('');
    }
    html += '<h3>Histórico validado</h3>';
    if (!validated.length) {
      html += '<div class="card">Nenhuma validação ainda.</div>';
    } else {
      html += validated.slice(0, 20).map(function (r) {
        return '<div class="option"><span><b>' +
          esc(clientName(r.referrer_client_id) || 'Indicador') + ' → ' + esc(r.referred_name || '') +
          '</b><small>' + esc(r.updated_at ? new Date(r.updated_at).toLocaleDateString('pt-BR') : '') +
          ' · +' + esc(r.points_awarded || REFERRAL_POINTS) + ' pontos</small></span><b>Validado</b></div>';
      }).join('');
    }
    html += '</div>';
    return html;
  }

  function clientReferralHtml() {
    var cd = window.__EDDU_CLIENT_DATA || {};
    var ownName = (cd.client && cd.client.name) || '';
    return '<div class="masterFinance" data-eddu-client-referral="1">' +
      '<h2>Programa de Indicação</h2>' +
      '<p class="sub">Indique uma pessoa e escolha o Gift Card. Você recebe <b>+' + REFERRAL_POINTS +
      ' pontos</b> depois que ela usar o benefício e fechar um serviço no salão.</p>' +
      errorCard(referralError) + noticeCard(referralNotice) +
      '<div class="card">' +
      '<label>Seu nome</label><input id="edduRefFromName" value="' + esc(ownName) + '" placeholder="Nome e sobrenome">' +
      '<label>Nome e sobrenome da pessoa indicada</label><input id="edduRefTo" placeholder="Nome e sobrenome">' +
      '<label>WhatsApp da pessoa indicada</label><input id="edduRefPhone" placeholder="(11) 99999-9999" inputmode="tel">' +
      '<label>Benefício</label><select id="edduRefGift">' +
      '<option value="corte">Gift Card Corte de Cabelo</option>' +
      '<option value="bio">Gift Card Bio Nutrição</option></select>' +
      '<button type="button" class="btn primary full" data-eddu-ref-client-send="1">Enviar indicação ao salão pelo WhatsApp</button>' +
      '<p class="sub">O salão registra a indicação no sistema ao receber a mensagem e envia o Gift Card à pessoa indicada. ' +
      'Nada é gravado automaticamente a partir desta tela.</p>' +
      '</div></div>';
  }

  /* ---------- Cupons (profissional) ---------- */
  function couponBenefitLabel(c) {
    if (c.type === 'percent') return Number(c.value || 0) + '% de desconto';
    if (c.type === 'fixed') return money(c.value) + ' de desconto';
    var service = rows('services').filter(function (s) { return s.id === c.service_id; })[0];
    return 'Serviço: ' + ((service && service.name) || (c.metadata && c.metadata.service_name) || 'serviço vinculado');
  }
  function couponsHtml() {
    var list = rows('coupons').slice().sort(function (a, b) {
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
    var services = rows('services').filter(function (s) { return s.active !== false; });
    var clients = rows('clients').filter(function (c) { return c.active !== false; });
    var html = '<div class="masterFinance" data-eddu-coupons="1">' +
      '<h2>Cupons de desconto</h2>' +
      '<p class="sub">Cupons reais do Neon: o código só vale se estiver ativo, vigente e com usos restantes — ' +
      'a comanda confere no servidor ao aplicar.</p>' +
      errorCard(couponError) + noticeCard(couponNotice) +
      '<div class="card"><h3>Novo cupom</h3>' +
      '<label>Tipo de benefício</label><select id="edduCouponType">' +
      '<option value="percent">Percentual (%)</option><option value="fixed">Valor (R$)</option>' +
      '<option value="service">Serviço</option></select>' +
      '<label>Desconto (percentual ou valor; no serviço, opcional como teto)</label>' +
      '<input id="edduCouponValue" inputmode="decimal" placeholder="Ex.: 20">' +
      '<label>Serviço concedido (só no tipo Serviço)</label><select id="edduCouponService">' +
      '<option value="">Selecione o serviço cadastrado</option>' +
      services.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.name || '') + '</option>'; }).join('') +
      '</select>' +
      '<label>Vincular a cliente (opcional)</label><select id="edduCouponClient">' +
      '<option value="">Uso geral</option>' +
      clients.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name || c.nome || '') + '</option>'; }).join('') +
      '</select>' +
      '<label>Limite de usos</label><input id="edduCouponLimit" inputmode="numeric" value="1">' +
      '<label>Validade (opcional)</label><input id="edduCouponExpiry" type="date">' +
      '<button type="button" class="btn primary full" data-eddu-coupon-create="1">Gerar cupom no Neon</button></div>' +
      '<h3>Cupons cadastrados (' + list.length + ')</h3>';
    if (!list.length) {
      html += '<div class="card"><b>Nenhum cupom cadastrado ainda.</b>' +
        '<p class="sub">A lista está vazia de verdade no Neon — nenhum cupom de exemplo. ' +
        'Gere o primeiro no formulário acima.</p></div>';
    } else {
      html += list.slice(0, 50).map(function (c) {
        var status = couponStatus(c);
        return '<div class="option"><span><b>' + esc(c.code) + '</b><small>' +
          esc(couponBenefitLabel(c)) + ' · ' +
          esc((c.metadata && c.metadata.client) || 'Uso geral') + ' · ' + esc(status) +
          ' · usos ' + esc(c.usage_count || 0) + '/' + esc(c.usage_limit == null ? '∞' : c.usage_limit) +
          (c.expires_at ? ' · validade ' + esc(new Date(c.expires_at).toLocaleDateString('pt-BR')) : '') +
          '</small></span><div>' +
          '<button type="button" class="btn" data-eddu-coupon-copy="' + esc(c.code) + '">Copiar</button> ' +
          '<button type="button" class="btn" data-eddu-coupon-share="' + esc(c.id) + '">WhatsApp</button> ' +
          (c.active === true
            ? '<button type="button" class="btn" data-eddu-coupon-toggle="0" data-id="' + esc(c.id) + '">Inativar</button>'
            : '<button type="button" class="btn" data-eddu-coupon-toggle="1" data-id="' + esc(c.id) + '">Reativar</button>') +
          '</div></div>';
      }).join('');
    }
    html += '</div>';
    return html;
  }

  /* ---------- Neon ---------- */
  function api() {
    if (!window.EDDU_NEON_API) throw new Error('Conexão com o Neon ainda não está pronta. Entre de novo e tente outra vez.');
    return window.EDDU_NEON_API;
  }
  async function reloadReferrals() {
    var db = api();
    await Promise.all([
      db.get('referrals', { limit: 500 }),
      db.get('gift_cards', { limit: 500 }),
      db.get('clients', { limit: 500 })
    ]);
    syncLegacyState();
  }
  async function reloadCoupons() {
    var db = api();
    await Promise.all([
      db.get('coupons', { limit: 500 }),
      db.get('services', { limit: 500 }),
      db.get('clients', { limit: 500 })
    ]);
    syncLegacyState();
  }
  function refreshView(marker, html) {
    var host = document.getElementById('view');
    if (host && host.querySelector(marker)) host.innerHTML = html;
  }

  function shareReferralWhatsApp(referral, gift) {
    var from = clientName(referral.referrer_client_id) ||
      (gift && gift.metadata && gift.metadata.referrer_name) || 'Uma cliente ED & DU';
    var msg = 'ED & DU | Terapia da Beleza\n\nOlá, ' + (referral.referred_name || '') + '! ' + from +
      ' indicou você e enviou ' + ((gift && gift.title) || 'um Gift Card') + '.' +
      (gift ? '\nCódigo: ' + gift.code : '') +
      '\n\nApresente o código ao salão para validar. Quem indicou recebe +' + REFERRAL_POINTS +
      ' pontos somente após o uso do benefício e o fechamento do serviço.';
    var digits = String(referral.referred_phone || '').replace(/\D/g, '');
    var wa = digits.length >= 10 ? '55' + digits.replace(/^55/, '') : '';
    window.open((wa ? 'https://wa.me/' + wa : 'https://wa.me/') + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  }

  function isDuplicateCodeError(e) {
    return /unique|duplicate|already exists|23505|gift_cards_code/i.test(String((e && e.message) || e || ''));
  }
  async function createReferral() {
    var get = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    /* Correção 21/12/2026: gerar Gift Card NÃO trava sem cliente
       indicadora selecionada. Indicador é opcional na geração (vincula
       na validação, para os pontos); nome + WhatsApp da pessoa
       indicada continuam obrigatórios e validados antes de gravar. */
    var referrerId = get('edduRefFrom');
    var gift = get('edduRefGift') || 'corte';
    var input = {
      referrer_client_id: UUID.test(referrerId) ? referrerId : null,
      referrer_name: UUID.test(referrerId) ? clientName(referrerId) : '',
      referred_name: get('edduRefTo'),
      referred_phone: get('edduRefPhone'),
      gift: gift
    };
    buildReferralPayload(input); /* valida nome/telefone antes de gravar qualquer coisa */
    var db = api();
    /* Recarregar é só para evitar código repetido: se a leitura falhar,
       a geração ainda tenta e o erro real (se houver) é o da gravação. */
    try { await reloadReferrals(); } catch (_) {}
    var giftRow = null;
    var lastError = null;
    for (var attempt = 0; attempt < 5 && !giftRow; attempt++) {
      var code = generateCode((BENEFITS[gift] || BENEFITS.corte).prefix);
      if (rows('giftCards').some(function (g) { return String(g.code || '').toUpperCase() === code; })) continue;
      try {
        giftRow = await db.insert('gift_cards', buildGiftCardPayload(Object.assign({}, input, { code: code })));
      } catch (e) {
        lastError = e;
        /* Só código duplicado merece nova tentativa; outro erro
           (permissão, banco, rede) aparece na tela na hora, real. */
        if (!isDuplicateCodeError(e)) break;
      }
    }
    if (!giftRow || !giftRow.id) {
      throw new Error('Não foi possível gerar o Gift Card no Neon' +
        (lastError ? ': ' + String(lastError.message || lastError) : '. Tente de novo.'));
    }
    var referral;
    try {
      referral = await db.insert('referrals', buildReferralPayload(Object.assign({}, input, { gift_card_id: giftRow.id })));
    } catch (e) {
      try { await db.update('gift_cards', giftRow.id, { status: 'Cancelado' }); } catch (_) {}
      throw new Error('O Gift Card foi criado, mas a indicação não gravou no Neon (' +
        String((e && e.message) || e) + '). O Gift Card foi cancelado; tente de novo.');
    }
    if (!referral || !referral.id) throw new Error('O Neon não confirmou a gravação da indicação.');
    lastGift = {
      code: giftRow.code, title: giftRow.title || (BENEFITS[gift] || BENEFITS.corte).title,
      referralId: referral.id, referredName: referral.referred_name || input.referred_name
    };
    /* Já gravou: recarregar a lista não pode transformar sucesso em erro. */
    try { await reloadReferrals(); } catch (_) {}
    referralNotice = 'Gift Card gerado no Neon para ' + lastGift.referredName +
      ' — código ' + giftRow.code + '. Toque em "Enviar pelo WhatsApp" para mandar à pessoa indicada.';
    say(referralNotice);
    /* Sem window.open automático após espera de rede: no celular o
       navegador bloqueia popup fora do toque e parecia que não gerou.
       O envio é o botão do cartão de sucesso, no toque da pessoa. */
  }

  async function validateReferral(id) {
    var db = api();
    await reloadReferrals();
    var referral = rows('referrals').filter(function (r) { return r.id === id; })[0];
    if (!referral) throw new Error('Indicação não encontrada no Neon. Recarregue a tela.');
    if (String(referral.status || '') === 'Validado' || Number(referral.points_awarded || 0) >= REFERRAL_POINTS) {
      throw new Error('Esta indicação já foi validada; os ' + REFERRAL_POINTS + ' pontos não são creditados de novo.');
    }
    if (!UUID.test(String(referral.referrer_client_id || ''))) {
      var linkEl = document.getElementById('edduRefLink-' + referral.id);
      var linkId = linkEl ? linkEl.value : '';
      if (!UUID.test(linkId)) {
        throw new Error('Selecione a cliente indicadora no campo "Vincular cliente indicadora" desta indicação para creditar os pontos.');
      }
      var linked = await db.update('referrals', referral.id, { referrer_client_id: linkId });
      if (!linked || linked.referrer_client_id !== linkId) {
        throw new Error('O Neon não confirmou o vínculo da cliente indicadora.');
      }
      referral = linked;
    }
    await Promise.all([
      db.get('loyalty_accounts', { limit: 500 }),
      db.get('loyalty_transactions', { limit: 500 })
    ]);
    var account = rows('loyaltyAccounts').filter(function (a) { return a.client_id === referral.referrer_client_id; })[0];
    if (!account) {
      account = await db.insert('loyalty_accounts', { client_id: referral.referrer_client_id, points_balance: 0 });
      if (!account || !account.id) throw new Error('O Neon não confirmou a conta de fidelidade da cliente.');
    }
    var already = rows('loyaltyTransactions').some(function (t) { return t.referral_id === referral.id; });
    if (!already) {
      var tx = await db.insert('loyalty_transactions', {
        loyalty_account_id: account.id,
        points: REFERRAL_POINTS,
        reason: 'Indicação validada: ' + (referral.referred_name || ''),
        referral_id: referral.id
      });
      if (!tx || !tx.id) throw new Error('O Neon não confirmou o crédito de pontos.');
    }
    /* Saldo = soma das transações da conta (fonte única, sem drift). */
    await db.get('loyalty_transactions', { limit: 500 });
    var balance = rows('loyaltyTransactions')
      .filter(function (t) { return t.loyalty_account_id === account.id; })
      .reduce(function (s, t) { return s + Number(t.points || 0); }, 0);
    await db.update('loyalty_accounts', account.id, { points_balance: balance });
    var saved = await db.update('referrals', referral.id, { status: 'Validado', points_awarded: REFERRAL_POINTS });
    if (!saved || String(saved.status) !== 'Validado') throw new Error('O Neon não confirmou a validação da indicação.');
    if (referral.gift_card_id) {
      try { await db.update('gift_cards', referral.gift_card_id, { status: 'Utilizado' }); } catch (_) {}
    }
    await reloadReferrals();
    referralNotice = '+' + REFERRAL_POINTS + ' pontos creditados para ' +
      (clientName(referral.referrer_client_id) || 'a cliente indicadora') +
      ' (saldo ' + balance + ' pontos, gravado no Neon).';
    say(referralNotice);
  }

  async function createCoupon() {
    var get = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    var type = get('edduCouponType') || 'percent';
    var serviceId = get('edduCouponService');
    var service = rows('services').filter(function (s) { return s.id === serviceId; })[0];
    var clientId = get('edduCouponClient');
    var input = {
      type: type,
      value: get('edduCouponValue'),
      service_id: serviceId,
      service_name: service ? service.name : '',
      client_id: clientId,
      client_name: clientId ? clientName(clientId) : '',
      usage_limit: get('edduCouponLimit'),
      expires_at: get('edduCouponExpiry')
    };
    buildCouponPayload(Object.assign({}, input, { code: 'VALIDACAO' }));
    var db = api();
    await reloadCoupons();
    var saved = null;
    var lastError = null;
    for (var attempt = 0; attempt < 5 && !saved; attempt++) {
      var code = generateCode('EDDU');
      if (rows('coupons').some(function (c) { return String(c.code || '').toUpperCase() === code; })) continue;
      try {
        saved = await db.insert('coupons', buildCouponPayload(Object.assign({}, input, { code: code })));
      } catch (e) { lastError = e; }
    }
    if (!saved || !saved.id) {
      throw new Error('O Neon não confirmou a gravação do cupom' +
        (lastError ? ': ' + String(lastError.message || lastError) : '.'));
    }
    await reloadCoupons();
    couponNotice = 'Cupom ' + saved.code + ' gravado no Neon (' + couponBenefitLabel(saved) + ').';
    say(couponNotice);
  }

  async function toggleCoupon(id, active) {
    var db = api();
    var saved = await db.update('coupons', id, { active: active });
    if (!saved || saved.active !== active) throw new Error('O Neon não confirmou a alteração do cupom.');
    await reloadCoupons();
    couponNotice = active ? 'Cupom reativado no Neon.' : 'Cupom inativado no Neon (registro mantido).';
    say(couponNotice);
  }

  function shareCoupon(id) {
    var c = rows('coupons').filter(function (x) { return x.id === id; })[0];
    if (!c) throw new Error('Cupom não encontrado na lista carregada. Recarregue a tela.');
    var client = c.metadata && c.metadata.client_id
      ? rows('clients').filter(function (x) { return x.id === c.metadata.client_id; })[0] : null;
    var digits = String((client && (client.phone || client.telefone)) || '').replace(/\D/g, '');
    var msg = 'ED & DU | Terapia da Beleza\n\nVocê recebeu um benefício especial!\n\nCupom: ' + c.code +
      '\nBenefício: ' + couponBenefitLabel(c) +
      (c.expires_at ? '\nValidade: ' + new Date(c.expires_at).toLocaleDateString('pt-BR') : '') +
      '\n\nApresente este cupom no salão para usar.';
    var wa = digits.length >= 10 ? '55' + digits.replace(/^55/, '') : '';
    window.open((wa ? 'https://wa.me/' + wa : 'https://wa.me/') + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  }

  function clientSendReferral() {
    var get = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
    var from = get('edduRefFromName');
    var to = get('edduRefTo');
    var phone = get('edduRefPhone');
    if (!from || !to || phone.replace(/\D/g, '').length < 10) {
      throw new Error('Preencha seu nome, o nome da pessoa indicada e o WhatsApp dela com DDD.');
    }
    var benefit = BENEFITS[get('edduRefGift')] || BENEFITS.corte;
    var msg = 'Olá! Sou ' + from + ' e quero indicar ' + to + ' (WhatsApp ' + phone + ') pelo Programa de Indicação do app. ' +
      'Benefício escolhido: ' + benefit.title + '. Podem registrar a indicação, por favor?';
    window.open('https://wa.me/5511992102905?text=' + encodeURIComponent(msg), '_blank', 'noopener');
    referralNotice = 'Mensagem preparada no WhatsApp para o salão registrar a indicação. ' +
      'Os +' + REFERRAL_POINTS + ' pontos entram após o uso do benefício e a validação do salão.';
  }

  /* ---------- instalação das telas (substitui o bloco do master) ---------- */
  function installViews() {
    if (!window.views || window.views.__edduAuditoriaModulosInstalled) return;
    window.views.__edduAuditoriaModulosInstalled = true;
    syncLegacyState();

    window.views.referralsPro = function () {
      referralError = '';
      if (!isClientMode()) {
        reloadReferrals()
          .then(function () { refreshView('[data-eddu-referrals]', referralsHtml()); })
          .catch(function (e) {
            referralError = String((e && e.message) || e);
            refreshView('[data-eddu-referrals]', referralsHtml());
          });
      }
      return referralsHtml();
    };
    window.views.clientReferral = function () {
      referralError = '';
      return clientReferralHtml();
    };
    window.views.coupons = function () {
      couponError = '';
      reloadCoupons()
        .then(function () { refreshView('[data-eddu-coupons]', couponsHtml()); })
        .catch(function (e) {
          couponError = String((e && e.message) || e);
          refreshView('[data-eddu-coupons]', couponsHtml());
        });
      return couponsHtml();
    };

    /* Funções antigas do master apontam para as telas reais: nenhum
       caminho antigo cria indicação/cupom local nem credita ponto falso. */
    window.b12OpenIndividual = function () { window.openSheet('referralsPro'); };
    window.b12OpenMass = function () {
      referralError = 'Envio em massa para base estimada não existe mais: cada indicação é registrada com cliente real no Neon.';
      window.openSheet('referralsPro');
    };
    window.b12SendIndividual = function () { window.openSheet('referralsPro'); };
    window.b12SendMass = window.b12OpenMass;
    window.b12ClientSend = function () { window.openSheet('clientReferral'); };
    window.b12ValidateUse = function () { window.openSheet('referralsPro'); };
    window.b12ConfirmValidation = function () { window.openSheet('referralsPro'); };
    window.validateReferral = function () { window.openSheet('referralsPro'); };
    window.shareReferralByIndex = function () { window.openSheet('referralsPro'); };
    window.createManualCoupon = function () { window.openSheet('coupons'); };
    window.createManualCouponV32 = function () { window.openSheet('coupons'); };
    window.shareCoupon = function () { window.openSheet('coupons'); };
    window.shareCouponV32 = function () { window.openSheet('coupons'); };
    window.setTestPoints = function () {
      say('Pontos de teste não existem: o saldo vem do Neon (loyalty_accounts).');
    };
  }

  installViews();
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('DOMContentLoaded', installViews);
    document.addEventListener('click', async function (event) {
      var t = event.target && event.target.closest
        ? event.target.closest('[data-eddu-ref-create],[data-eddu-ref-validate],[data-eddu-ref-share],[data-eddu-gift-copy],[data-eddu-ref-client-send],[data-eddu-coupon-create],[data-eddu-coupon-toggle],[data-eddu-coupon-share],[data-eddu-coupon-copy]')
        : null;
      if (!t || busy) return;
      event.preventDefault();
      busy = true;
      try {
        if (t.hasAttribute('data-eddu-ref-create')) {
          referralError = ''; referralNotice = '';
          await createReferral();
          refreshView('[data-eddu-referrals]', referralsHtml());
        } else if (t.hasAttribute('data-eddu-ref-validate')) {
          referralError = ''; referralNotice = '';
          await validateReferral(t.getAttribute('data-eddu-ref-validate'));
          refreshView('[data-eddu-referrals]', referralsHtml());
        } else if (t.hasAttribute('data-eddu-ref-share')) {
          var referral = rows('referrals').filter(function (r) { return r.id === t.getAttribute('data-eddu-ref-share'); })[0];
          if (!referral) throw new Error('Indicação não encontrada na lista carregada. Recarregue a tela.');
          shareReferralWhatsApp(referral, giftCardOf(referral));
        } else if (t.hasAttribute('data-eddu-gift-copy')) {
          var giftCode = t.getAttribute('data-eddu-gift-copy');
          if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(giftCode);
          say('Código copiado: ' + giftCode);
        } else if (t.hasAttribute('data-eddu-ref-client-send')) {
          referralError = ''; referralNotice = '';
          clientSendReferral();
          refreshView('[data-eddu-client-referral]', clientReferralHtml());
        } else if (t.hasAttribute('data-eddu-coupon-create')) {
          couponError = ''; couponNotice = '';
          await createCoupon();
          refreshView('[data-eddu-coupons]', couponsHtml());
        } else if (t.hasAttribute('data-eddu-coupon-toggle')) {
          couponError = ''; couponNotice = '';
          await toggleCoupon(t.getAttribute('data-id'), t.getAttribute('data-eddu-coupon-toggle') === '1');
          refreshView('[data-eddu-coupons]', couponsHtml());
        } else if (t.hasAttribute('data-eddu-coupon-share')) {
          shareCoupon(t.getAttribute('data-eddu-coupon-share'));
        } else if (t.hasAttribute('data-eddu-coupon-copy')) {
          var code = t.getAttribute('data-eddu-coupon-copy');
          if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(code);
          say('Cupom copiado: ' + code);
        }
      } catch (e) {
        var message = String((e && e.message) || e);
        if (t.hasAttribute('data-eddu-coupon-create') || t.hasAttribute('data-eddu-coupon-toggle') ||
            t.hasAttribute('data-eddu-coupon-share')) {
          couponError = message;
          refreshView('[data-eddu-coupons]', couponsHtml());
        } else if (t.hasAttribute('data-eddu-gift-copy')) {
          var giftCode = t.getAttribute('data-eddu-gift-copy');
          if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(giftCode);
          say('Código copiado: ' + giftCode);
        } else if (t.hasAttribute('data-eddu-ref-client-send')) {
          referralError = message;
          refreshView('[data-eddu-client-referral]', clientReferralHtml());
        } else {
          referralError = message;
          refreshView('[data-eddu-referrals]', referralsHtml());
        }
        say(message);
      } finally {
        busy = false;
      }
    });
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('eddu-neon-sync-complete', syncLegacyState);
  }

  /* Núcleo puro exposto para smoke (sem Neon, sem dado real). */
  window.EDDU_AUDITORIA_MODULOS = {
    BENEFITS: BENEFITS,
    REFERRAL_POINTS: REFERRAL_POINTS,
    generateCode: generateCode,
    buildGiftCardPayload: buildGiftCardPayload,
    buildReferralPayload: buildReferralPayload,
    buildCouponPayload: buildCouponPayload,
    couponStatus: couponStatus,
    discountForCoupon: discountForCoupon,
    validateCouponRow: validateCouponRow,
    isDuplicateCodeError: isDuplicateCodeError,
    referralsHtml: referralsHtml,
    clientReferralHtml: clientReferralHtml,
    couponsHtml: couponsHtml
  };
})();
