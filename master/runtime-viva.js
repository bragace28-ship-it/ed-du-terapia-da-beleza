/* ED & DU — camada visual viva (21/12/2026, autorizado por Carlos).
   Runtime ADITIVO e último no build: não altera o conceito nem os
   módulos; só enriquece o DOM já renderizado (observer idempotente).
   1) Foto da cliente ao lado dos agendamentos (cockpit hoje, agenda,
      aprovações, comanda): foto real dos campos já existentes no app
      (photo_url/avatar_url/profile_photo_url/photo, https ou ref
      drive: assinada pelo edduFillPhotoImgs); sem foto, avatar 3D
      dourado com as iniciais do nome real. Nada inventado.
   2) Desenhos 3D coesos dourado/roxo (SVG inline, gradientes e
      sombras) para serviços/produtos sem foto: corte, coloração,
      mechas, terapia/reconstrução, escova, selagem/progressiva,
      produto/óleo/máscara e genérico.
   3) Assistente da cliente sem sobreposição: FAB acima da barra
      inferior, respiro reservado no fim do conteúdo, some com folha
      aberta — nunca cobre Lotus Points nem cards.
   4) Lótus metálica colorida de contorno dourado, com brilho que
      respira (animation suave; prefers-reduced-motion respeitado). */
(function () {
  'use strict';
  if (window.EDDU_VIVA_READY) return;
  window.EDDU_VIVA_READY = true;

  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>\"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  };
  var arr = function (v) { return Array.isArray(v) ? v : []; };
  var norm = function (v) {
    return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  };
  function data() { return window.data || {}; }
  function clients() {
    var list = arr(data().clients).slice();
    var cd = window.__EDDU_CLIENT_DATA || {};
    if (cd.client && cd.client.id && !list.some(function (c) { return String(c.id) === String(cd.client.id); })) list.push(cd.client);
    return list;
  }
  function initialsOf(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '✦';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }
  /* Foto real só dos campos que o app já usa; https direto ou ref do
     Drive (data-eddu-photo, assinada pelo edduFillPhotoImgs). */
  function photoRefOf(row) {
    if (!row) return '';
    var ref = row.photo_url || row.avatar_url || row.profile_photo_url || row.photo || row.avatar || row.foto_url || row.image_url || '';
    ref = String(ref || '');
    if (/^https:\/\//i.test(ref) || /^drive(-before|-after|-video)?:/.test(ref)) return ref;
    return '';
  }
  function avatarHtml(client, name) {
    var label = String(name || (client && client.name) || '').trim();
    var ref = photoRefOf(client);
    var ini = initialsOf(label);
    if (ref && /^drive/.test(ref)) {
      return '<span class="viva-avatar viva-avatar-photo" data-viva-avatar="1" data-viva-initials="' + esc(ini) + '" role="img" aria-label="Foto de ' + esc(label || 'cliente') + '">' +
        '<img data-eddu-photo="' + esc(ref) + '" src="" alt=""></span>';
    }
    if (ref) {
      return '<span class="viva-avatar viva-avatar-photo" data-viva-avatar="1" data-viva-initials="' + esc(ini) + '" role="img" aria-label="Foto de ' + esc(label || 'cliente') + '">' +
        '<img src="' + esc(ref) + '" alt="" loading="lazy"></span>';
    }
    return '<span class="viva-avatar" data-viva-avatar="1" role="img" aria-label="' + esc(label || 'Cliente') + '">' +
      '<span class="viva-avatar-ini">' + esc(ini) + '</span></span>';
  }

  /* ---------- 2) arte 3D por categoria ---------- */
  var CATEGORY_RULES = [
    ['mechas', /(mechas|descolor|clareamento|loiro|balayage|ombre|morena iluminada|papel|foil)/],
    ['selagem', /(selagem|progressiva|alisamento|botox capilar|definitiva|realinhamento)/],
    ['coloracao', /(colora|tintura|tonaliz|matiza|pigment|ruivo|castanho|preto azulado)/],
    ['oleo', /(oleo|serum|elixir|ampola|leave)/],
    ['mascara', /(mascara|creme|condicionador|shampoo|kit|home care)/],
    ['terapia', /(terapia|reconstru|nutri|hidrata|bio |pro repair|tratamento|spa capilar|cauteriza|acidific|queratina|reconstrutor)/],
    ['escova', /(escova|modelagem|babyliss|cachea)/],
    ['corte', /(corte|franja|barba|navalha|tesoura|bordado)/],
    ['produto', /(produto|spray|pomada|gel|mousse|protetor|finalizador)/]
  ];
  function categoryOf(text) {
    var t = norm(text);
    for (var i = 0; i < CATEGORY_RULES.length; i++) if (CATEGORY_RULES[i][1].test(t)) return CATEGORY_RULES[i][0];
    return 'generico';
  }
  var uid = 0;
  /* Desenhos: silhueta cheia com gradiente metálico roxo/rosa/dourado,
     contorno dourado, brilho especular e sombra — mesma família visual. */
  function artSvg(category) {
    var id = 'vivaArt' + (++uid);
    var defs = '<defs>' +
      '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#f7e08a"/><stop offset="38%" stop-color="#d4af37"/>' +
      '<stop offset="72%" stop-color="#9b4dca"/><stop offset="100%" stop-color="#4a2078"/></linearGradient>' +
      '<linearGradient id="' + id + 'p" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#f3c6e8"/><stop offset="55%" stop-color="#c86dd7"/><stop offset="100%" stop-color="#5b2a86"/></linearGradient>' +
      '<linearGradient id="' + id + 'core" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#8a5a12"/><stop offset="55%" stop-color="#e8b93e"/><stop offset="100%" stop-color="#fff6d8"/></linearGradient>' +
      '<linearGradient id="' + id + 'mid" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#4a2078"/><stop offset="60%" stop-color="#c86dd7"/><stop offset="100%" stop-color="#f7d774"/></linearGradient>' +
      '<linearGradient id="' + id + 'side" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#2a1245"/><stop offset="60%" stop-color="#6d3bb0"/><stop offset="100%" stop-color="#f3c6e8"/></linearGradient>' +
      '<radialGradient id="' + id + 'h" cx="35%" cy="28%" r="60%">' +
      '<stop offset="0%" stop-color="#ffffff" stop-opacity=".9"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>';
    var gold = 'fill="url(#' + id + 'g)" stroke="#8a6d1f" stroke-width="1.1" stroke-linejoin="round"';
    var pink = 'fill="url(#' + id + 'p)" stroke="#e8c766" stroke-width="1.1" stroke-linejoin="round"';
    var shine = '<ellipse cx="17" cy="14" rx="9" ry="5.5" fill="url(#' + id + 'h)" transform="rotate(-24 17 14)"/>';
    var body = '';
    switch (category) {
      case 'corte': /* tesoura */
        body = '<circle cx="14" cy="36" r="6" ' + pink + '/><circle cx="14" cy="36" r="2.6" fill="#2a1245"/>' +
          '<circle cx="30" cy="38" r="6" ' + pink + '/><circle cx="30" cy="38" r="2.6" fill="#2a1245"/>' +
          '<path d="M17 31 L36 8 L39 11 L21 33 Z" ' + gold + '/><path d="M27 33 L10 10 L13 7 L30 30 Z" ' + gold + '/>' +
          '<circle cx="22" cy="24" r="2.2" fill="#fff3c4" stroke="#8a6d1f"/>';
        break;
      case 'coloracao': /* tubo de tinta + gota */
        body = '<path d="M18 6 h12 l-1.6 6 h-8.8 Z" ' + pink + '/>' +
          '<path d="M16.4 12 h15.2 l2 24 a3 3 0 0 1 -3 3.2 H17.4 a3 3 0 0 1 -3 -3.2 Z" ' + gold + '/>' +
          '<path d="M17 22 h14 l.8 9 H16.2 Z" fill="#4a2078" opacity=".55"/>' +
          '<path d="M24 24 c2.6 3.4 4 5.6 4 7.6 a4 4 0 1 1 -8 0 c0-2 1.4-4.2 4-7.6z" fill="#f3c6e8" stroke="#e8c766"/>';
        break;
      case 'mechas': /* mechas em papel / fios claros */
        body = '<path d="M10 40 C8 26 12 12 22 6 C18 18 18 30 20 40 Z" ' + pink + '/>' +
          '<path d="M20 41 C19 26 23 11 33 5 C28 18 28 31 29 41 Z" ' + gold + '/>' +
          '<path d="M29 41 C29 28 33 15 41 10 C37 21 37 32 37 41 Z" ' + pink + '/>' +
          '<path d="M24 12 C22 22 22 32 23 40 M31 12 C29 22 29 32 30 40" fill="none" stroke="#fffbe8" stroke-width="1.6" stroke-linecap="round" opacity=".85"/>';
        break;
      case 'terapia': /* folha + gota de reconstrução */
        body = '<path d="M38 8 C24 10 12 20 11 36 C26 34 37 24 38 8 Z" ' + pink + '/>' +
          '<path d="M14 34 C20 26 28 18 35 12" fill="none" stroke="#ffeeb0" stroke-width="1.8" stroke-linecap="round"/>' +
          '<path d="M32 28 c3 4 4.6 6.6 4.6 9 a4.6 4.6 0 1 1 -9.2 0 c0-2.4 1.6-5 4.6-9z" ' + gold + '/>';
        break;
      case 'escova': /* escova redonda + fios */
        body = '<rect x="8" y="14" width="24" height="15" rx="7.5" ' + pink + '/>' +
          '<path d="M13 14 v15 M19 14 v15 M25 14 v15" stroke="#ffeeb0" stroke-width="1.5" opacity=".8"/>' +
          '<path d="M32 21 h6 a3 3 0 0 1 3 3 v13 a3 3 0 0 1 -6 0 Z" ' + gold + '/>' +
          '<path d="M10 36 C16 31 24 31 30 36" fill="none" stroke="#e8c766" stroke-width="2.2" stroke-linecap="round"/>';
        break;
      case 'selagem': /* chapinha + vapor */
        body = '<path d="M12 30 L36 12 l3.4 4.6 L15.4 34.6 Z" ' + gold + '/>' +
          '<path d="M12 38 L36 20 l3.4 4.6 L15.4 42.6 Z" ' + pink + '/>' +
          '<path d="M16 24 c-2-3 2-4 0-7 M24 19 c-2-3 2-4 0-7" fill="none" stroke="#f3c6e8" stroke-width="2" stroke-linecap="round" opacity=".9"/>';
        break;
      case 'oleo': /* conta-gotas */
        body = '<rect x="19" y="5" width="10" height="7" rx="2" ' + pink + '/>' +
          '<path d="M21 12 h6 v5 h-6 Z" ' + gold + '/>' +
          '<path d="M17 20 a7 7 0 0 1 14 0 v16 a5 5 0 0 1 -5 5 h-4 a5 5 0 0 1 -5 -5 Z" ' + gold + '/>' +
          '<path d="M24 26 c2.4 3.2 3.7 5.2 3.7 7 a3.7 3.7 0 1 1 -7.4 0 c0-1.8 1.3-3.8 3.7-7z" fill="#4a2078" opacity=".8"/>';
        break;
      case 'mascara': /* pote de máscara */
        body = '<rect x="10" y="13" width="28" height="7" rx="3" ' + pink + '/>' +
          '<path d="M9 22 h30 l-2.2 15 a5 5 0 0 1 -5 4.2 H16.2 a5 5 0 0 1 -5 -4.2 Z" ' + gold + '/>' +
          '<ellipse cx="24" cy="31" rx="7.5" ry="4.4" fill="#4a2078" opacity=".55"/>' +
          '<path d="M24 27.5 c1.8 2.4 2.7 3.9 2.7 5.2 a2.7 2.7 0 1 1 -5.4 0 c0-1.3 .9-2.8 2.7-5.2z" fill="#f3c6e8"/>';
        break;
      case 'produto': /* frasco */
        body = '<path d="M20 5 h9 v4 h6 a2 2 0 0 1 2 2 v3 h-9 v-3 h-8 Z" ' + pink + '/>' +
          '<path d="M18 17 h12 l2.4 5 v15 a4.4 4.4 0 0 1 -4.4 4.4 h-8 a4.4 4.4 0 0 1 -4.4 -4.4 V22 Z" ' + gold + '/>' +
          '<rect x="18.6" y="26" width="10.8" height="9" rx="1.6" fill="#4a2078" opacity=".55"/>';
        break;
      default: /* genérico: lótus pequena */
        body = lotusPetals(id, 24, 38, 0.34);
    }
    return '<svg class="viva-art-svg" viewBox="0 0 48 48" role="img" aria-hidden="true" focusable="false">' +
      defs + '<ellipse cx="24" cy="43" rx="13" ry="2.6" fill="#2a1245" opacity=".22"/>' + body + shine + '</svg>';
  }
  function artHtml(text) {
    var cat = categoryOf(text);
    return '<span class="viva-art" data-viva-art="' + cat + '" aria-hidden="true">' + artSvg(cat) + '</span>';
  }

  /* ---------- 4) lótus metálica viva ---------- */
  function lotusPetals(id, cx, baseY, s) {
    var out = '', i, ang;
    var fills = ['url(#' + id + 'side)', 'url(#' + id + 'mid)', 'url(#' + id + 'core)',
      'url(#' + id + 'mid)', 'url(#' + id + 'side)'];
    for (i = 0; i < 9; i++) {
      ang = -72 + i * 18;
      var fill = i === 4 ? fills[2] : (i === 3 || i === 5 ? fills[1] : fills[0]);
      out += '<g transform="translate(' + cx + ' ' + baseY + ') rotate(' + ang + ') scale(' + s + ') translate(-60 -78)">' +
        '<path d="M60 78 C 46 56, 48 30, 60 10 C 72 30, 74 56, 60 78 Z" fill="' + fill +
        '" stroke="#d4af37" stroke-width="2.4" stroke-linejoin="round"/>' +
        '<path d="M60 72 C 55 52, 56 34, 60 20" fill="none" stroke="#fff3c4" stroke-width="2.6" stroke-linecap="round" opacity=".85"/></g>';
    }
    return out;
  }
  function lotusSvg(size) {
    var id = 'vivaLotus' + (++uid);
    var w = Number(size) || 64;
    return '<svg class="viva-lotus-svg" data-viva-lotus="1" viewBox="0 0 120 96" width="' + w +
      '" role="img" aria-label="Flor de lótus metálica ED &amp; DU"><defs>' +
      '<linearGradient id="' + id + 'core" x1="0" y1="1" x2="0" y2="0">' +
      '<stop offset="0%" stop-color="#8a5a12"/><stop offset="42%" stop-color="#e8b93e"/>' +
      '<stop offset="78%" stop-color="#f7d774"/><stop offset="100%" stop-color="#fff6d8"/></linearGradient>' +
      '<linearGradient id="' + id + 'mid" x1="0" y1="1" x2="0" y2="0">' +
      '<stop offset="0%" stop-color="#4a2078"/><stop offset="45%" stop-color="#9b4dca"/>' +
      '<stop offset="80%" stop-color="#e08fd0"/><stop offset="100%" stop-color="#f7d774"/></linearGradient>' +
      '<linearGradient id="' + id + 'side" x1="0" y1="1" x2="0" y2="0">' +
      '<stop offset="0%" stop-color="#2a1245"/><stop offset="48%" stop-color="#6d3bb0"/>' +
      '<stop offset="82%" stop-color="#c86dd7"/><stop offset="100%" stop-color="#f3c6e8"/></linearGradient>' +
      '<radialGradient id="' + id + 'glow" cx="50%" cy="62%" r="55%">' +
      '<stop offset="0%" stop-color="#f7d774" stop-opacity=".55"/><stop offset="100%" stop-color="#f7d774" stop-opacity="0"/></radialGradient></defs>' +
      '<ellipse class="viva-lotus-glow" cx="60" cy="58" rx="52" ry="38" fill="url(#' + id + 'glow)"/>' +
      '<ellipse cx="60" cy="85" rx="46" ry="7" fill="none" stroke="#d4af37" stroke-width="1.6" opacity=".65"/>' +
      '<ellipse cx="60" cy="85" rx="31" ry="4.6" fill="none" stroke="#f3d27a" stroke-width="1.2" opacity=".8"/>' +
      lotusPetals(id, 60, 78, 1) +
      '<circle cx="60" cy="69" r="5.2" fill="#fff6d8" stroke="#d4af37" stroke-width="1.4"/>' +
      '<path d="M26 30 l1.6 3.8 3.8 1.6 -3.8 1.6 -1.6 3.8 -1.6-3.8 -3.8-1.6 3.8-1.6 Z" fill="#ffeeb0"/>' +
      '<path d="M94 24 l1.3 3 3 1.3 -3 1.3 -1.3 3 -1.3-3 -3-1.3 3-1.3 Z" fill="#f3c6e8"/></svg>';
  }

  /* ---------- CSS ---------- */
  var CSS = [
    /* avatar 3D dourado (foto ou iniciais) */
    '.viva-avatar{position:relative;display:inline-flex;flex:none;width:40px;height:40px;border-radius:50%;align-items:center;justify-content:center;overflow:hidden;' +
      'background:radial-gradient(circle at 32% 26%,#fff6d8 0%,#f3d27a 34%,#d4af37 62%,#8a6d1f 100%);' +
      'border:1.5px solid #e8c766;box-shadow:inset 0 -4px 7px rgba(90,60,5,.5),inset 0 2px 3px rgba(255,255,255,.85),0 3px 8px rgba(42,18,69,.35),0 0 0 2px rgba(74,32,120,.35)}',
    '.viva-avatar-ini{font-family:Georgia,\"Playfair Display\",serif;font-weight:800;font-size:14px;color:#2a1245;text-shadow:0 1px 0 rgba(255,246,216,.9)}',
    '.viva-avatar-photo img{width:100%;height:100%;object-fit:cover;display:block}',
    '.viva-avatar-sm{width:34px;height:34px}.viva-avatar-sm .viva-avatar-ini{font-size:12px}',
    '.cc-agenda-row .viva-avatar,.cc-hello .viva-avatar{width:36px;height:36px}',
    '.viva-row-flex{display:flex;align-items:center;gap:10px;min-width:0}',
    /* arte 3D de serviço/produto */
    '.viva-art{display:inline-flex;flex:none;width:46px;height:46px;border-radius:14px;align-items:center;justify-content:center;margin-right:10px;vertical-align:middle;' +
      'background:radial-gradient(circle at 30% 22%,rgba(255,246,216,.95),rgba(243,210,122,.55) 42%,rgba(74,32,120,.16) 100%),linear-gradient(160deg,#fdf3d8,#e9d8ff);' +
      'border:1px solid rgba(201,162,39,.65);box-shadow:inset 0 -4px 7px rgba(90,60,5,.28),inset 0 2px 3px rgba(255,255,255,.9),0 4px 10px rgba(42,18,69,.22)}',
    '.viva-art-svg{width:36px;height:36px;display:block;filter:drop-shadow(0 2px 2px rgba(42,18,69,.35))}',
    '.service-option,.service-list .option,.eddu-command-item{display:flex;align-items:center}',
    '.service-option>span,.service-list .option>span{flex:1;min-width:0}',
    '.service-option>.viva-art,.service-list .option>.viva-art,.option>.viva-art,.item>.viva-art,.eddu-command-item>.viva-art{flex:none}',
    '.cc-factor .viva-art{width:38px;height:38px;border-radius:12px;margin-right:8px}.cc-factor .viva-art-svg{width:30px;height:30px}',
    '.eddu-command-item>span:not(.viva-art){flex:1;min-width:0}',
    /* lótus metálica que respira */
    '.viva-lotus-svg{display:block;max-width:100%;height:auto;animation:vivaLotusBreath 4.6s ease-in-out infinite;transform-origin:50% 78%;will-change:transform,filter}',
    '.viva-lotus-glow{animation:vivaLotusGlow 4.6s ease-in-out infinite}',
    '@keyframes vivaLotusBreath{0%,100%{transform:scale(1);filter:brightness(1) drop-shadow(0 2px 4px rgba(212,175,55,.35))}50%{transform:scale(1.035);filter:brightness(1.14) drop-shadow(0 3px 9px rgba(212,175,55,.6))}}',
    '@keyframes vivaLotusGlow{0%,100%{opacity:.55}50%{opacity:1}}',
    '.cc-points .viva-lotus-svg,.cc-cock-head .viva-lotus-svg{margin:0 auto}',
    '.cc-thumb .viva-lotus-svg{width:36px}',
    '.cc-lotus-center .viva-lotus-svg{width:30px;animation-duration:5.4s}',
    /* 3) assistente da cliente: acima da barra inferior, sem cobrir cards */
    'body #eddu-client-assistant-fab{bottom:calc(88px + env(safe-area-inset-bottom)) !important;right:14px;z-index:55 !important;' +
      'transition:opacity .22s ease,transform .22s ease;max-width:calc(100vw - 28px)}',
    /* folha aberta: o FAB some (a folha é a tela; nada por cima dela) */
    'body.sheet-open #eddu-client-assistant-fab{opacity:0 !important;pointer-events:none !important;transform:translateY(10px)}',
    /* respiro reservado: último card/Lotus Points nunca sob o FAB nem a barra */
    '#client.cc-home-client .cc-client{padding-bottom:calc(176px + env(safe-area-inset-bottom)) !important;scroll-padding-bottom:176px}',
    '.cc-points,.cc-card{scroll-margin-bottom:176px}',
    'body.viva-client-fab .sheet{padding-bottom:calc(104px + env(safe-area-inset-bottom)) !important;scroll-padding-bottom:104px}',
    '@media (prefers-reduced-motion: reduce){.viva-lotus-svg,.viva-lotus-glow{animation:none !important}' +
      'body #eddu-client-assistant-fab{transition:none}}'
  ].join('\n');
  function ensureStyles() {
    if (typeof document === 'undefined' || !document.head || document.getElementById('eddu-viva-css')) return;
    var s = document.createElement('style');
    s.id = 'eddu-viva-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ---------- resolução de cliente a partir do DOM/dados ---------- */
  function clientById(id) {
    if (!id) return null;
    return clients().filter(function (c) { return String(c.id) === String(id); })[0] || null;
  }
  function clientByName(name) {
    var n = norm(name);
    if (!n) return null;
    return clients().filter(function (c) { return norm(c.name) === n; })[0] ||
      clients().filter(function (c) { return norm(c.name).indexOf(n) === 0 || n.indexOf(norm(c.name)) === 0; })[0] || null;
  }
  function appointmentById(id) {
    var pools = [arr(data().appointments), arr((window.__EDDU_CLIENT_DATA || {}).appointments)];
    for (var i = 0; i < pools.length; i++) {
      var hit = pools[i].filter(function (a) { return String(a.id) === String(id); })[0];
      if (hit) return hit;
    }
    return null;
  }
  function commandById(id) {
    var pools = [arr(data().commands), arr(window.state && window.state.commands),
      arr((window.__EDDU_CLIENT_DATA || {}).commands)];
    for (var i = 0; i < pools.length; i++) {
      var hit = pools[i].filter(function (c) { return String(c.id) === String(id); })[0];
      if (hit) return hit;
    }
    return null;
  }
  function clientOfAppointment(a) {
    if (!a) return null;
    return clientById(a.client_id || a.clientId) ||
      (a.client && typeof a.client === 'object' ? a.client : null) ||
      clientByName(a.client_name || a.clientName || (typeof a.client === 'string' ? a.client : ''));
  }
  function clientOfCommand(c) {
    if (!c) return null;
    return clientById(c.client_id || c.clientId) ||
      (c.client && typeof c.client === 'object' ? c.client : null) ||
      clientByName(c.client_name || c.clientName || (typeof c.client === 'string' ? c.client : ''));
  }

  /* ---------- enriquecimento DOM (idempotente) ---------- */
  function hasAvatar(el) {
    return !!(el.querySelector && el.querySelector('[data-viva-avatar],.cc-mini-avatar,.cc-avatar,.viva-avatar'));
  }
  function prependAvatar(container, client, name, small) {
    if (!container || hasAvatar(container)) return false;
    var wrap = document.createElement('span');
    wrap.innerHTML = avatarHtml(client, name);
    var node = wrap.firstChild;
    if (small && node.classList) node.classList.add('viva-avatar-sm');
    container.insertBefore(node, container.firstChild);
    if (container.classList) container.classList.add('viva-row-flex');
    return true;
  }
  function upgradeCockpitRows(root) {
    /* Cockpit hoje: a linha já traz foto/iniciais; veste o avatar 3D. */
    root.querySelectorAll('.cc-agenda-row').forEach(function (row) {
      if (row.dataset.vivaDone) return;
      row.dataset.vivaDone = '1';
      var mini = row.querySelector('.cc-mini-avatar');
      var img = row.querySelector('img');
      var apt = appointmentById(row.getAttribute('data-appointment-id'));
      var client = clientOfAppointment(apt);
      if (img) {
        img.classList.add('viva-avatar', 'viva-avatar-photo');
        img.setAttribute('data-viva-avatar', '1');
      } else if (mini) {
        var name = (client && client.name) || String(row.getAttribute('aria-label') || '').replace(/^Abrir atendimento de\s+/i, '').replace(/\s+às\s+.*$/, '');
        var ref = photoRefOf(client);
        if (ref) {
          var wrap = document.createElement('span');
          wrap.innerHTML = avatarHtml(client, name);
          mini.replaceWith(wrap.firstChild);
        } else {
          mini.classList.add('viva-avatar');
          mini.setAttribute('data-viva-avatar', '1');
          if (!mini.querySelector('.viva-avatar-ini')) mini.innerHTML = '<span class="viva-avatar-ini">' + esc(initialsOf(name)) + '</span>';
        }
      } else {
        var label = String(row.getAttribute('aria-label') || '');
        var nm = label.replace(/^Abrir atendimento de\s+/i, '').replace(/\s+às\s+.*$/, '');
        var time = row.querySelector('.cc-time-col');
        var holder = document.createElement('span');
        holder.innerHTML = avatarHtml(client || clientByName(nm), (client && client.name) || nm);
        if (time && time.nextSibling) row.insertBefore(holder.firstChild, time.nextSibling);
        else row.insertBefore(holder.firstChild, row.firstChild);
      }
    });
    /* Próxima consulta da cliente: foto dela no lugar da lótus genérica. */
    root.querySelectorAll('.cc-next .cc-thumb').forEach(function (thumb) {
      if (thumb.dataset.vivaDone) return;
      var cd = window.__EDDU_CLIENT_DATA || {};
      var client = cd.client || clientById(window.__EDDU_CLIENT_PREVIEW_ID);
      if (!client) return;
      thumb.dataset.vivaDone = '1';
      thumb.innerHTML = avatarHtml(client, client.name);
    });
  }
  function upgradeApprovals(root) {
    root.querySelectorAll('[data-eddu-aprovar],[data-eddu-recusar]').forEach(function (btn) {
      var card = btn.closest && btn.closest('.card');
      if (!card || card.dataset.vivaAvatarDone) return;
      var row = card.querySelector('.row');
      var nameEl = row && row.querySelector('b');
      var name = nameEl ? nameEl.textContent.trim() : '';
      if (!name) return;
      card.dataset.vivaAvatarDone = '1';
      prependAvatar(row, clientByName(name), name, false);
    });
  }
  function upgradeCommands(root) {
    root.querySelectorAll('.eddu-command-card,.command-tile,[data-command-id]').forEach(function (el) {
      var card = (el.closest && (el.closest('.eddu-command-card') || el.closest('.command-tile') || el.closest('.card'))) || el;
      if (!card || card.dataset.vivaAvatarDone || hasAvatar(card)) return;
      var idEl = card.querySelector('[data-command-id]') || (card.hasAttribute && card.hasAttribute('data-command-id') ? card : null);
      var cmd = commandById(idEl && idEl.getAttribute('data-command-id'));
      var client = clientOfCommand(cmd);
      var head = card.querySelector('.eddu-command-head,.eddu-command-client,.row') || card;
      var name = (client && client.name) || (head.textContent || '').trim().split('\n')[0].trim();
      if (!client && !name) return;
      card.dataset.vivaAvatarDone = '1';
      prependAvatar(head, client || clientByName(name), name, false);
    });
  }
  function upgradeAgendaCards(root) {
    /* Agenda (folha): card com horário + nome de cliente conhecida. */
    var known = clients();
    if (!known.length) return;
    root.querySelectorAll('.sheet .card, #view .card').forEach(function (card) {
      if (card.dataset.vivaAvatarDone || hasAvatar(card)) return;
      var text = card.textContent || '';
      if (text.length > 420 || !/\d{1,2}:\d{2}/.test(text)) return;
      if (card.querySelector('[data-eddu-aprovar],[data-eddu-recusar]')) return;
      var client = known.filter(function (c) { return c.name && text.indexOf(c.name) >= 0; })[0];
      if (!client) return;
      var row = card.querySelector('.row') || card;
      card.dataset.vivaAvatarDone = '1';
      prependAvatar(row, client, client.name, true);
    });
    root.querySelectorAll('[data-appointment-id]:not(.cc-agenda-row)').forEach(function (el) {
      var card = (el.closest && (el.closest('.card') || el.closest('.item') || el.closest('.option'))) || null;
      if (!card || card.dataset.vivaAvatarDone || hasAvatar(card)) return;
      var client = clientOfAppointment(appointmentById(el.getAttribute('data-appointment-id')));
      if (!client) return;
      card.dataset.vivaAvatarDone = '1';
      prependAvatar(card.querySelector('.row') || card, client, client.name, true);
    });
  }
  function knownItemNames() {
    var names = [];
    arr(data().services).concat(arr(data().products)).forEach(function (x) {
      if (x && x.name) names.push(norm(x.name));
    });
    arr(window.EDDU_SERVICES).forEach(function (x) { if (x && x.name) names.push(norm(x.name)); });
    return names;
  }
  function upgradeItemArt(root) {
    var known = knownItemNames();
    var selector = '.service-option,.service-list .option,.eddu-command-item,.cc-factor,.option,.item';
    root.querySelectorAll(selector).forEach(function (el) {
      if (el.dataset.vivaArtDone) return;
      if (el.querySelector('img,.viva-art,input,select,textarea')) return;
      if (el.closest && el.closest('.cc-bottombar,.cc-shortcuts,.cc-orbit,.cc-quick,.cc-rolebar')) return;
      var nameEl = el.querySelector('b,strong');
      var name = nameEl ? nameEl.textContent.trim() : (el.textContent || '').trim().split('\n')[0].trim();
      if (!name || name.length > 90) return;
      if (/^(subtotal|desconto|total)\b/i.test(name)) return;
      var strong = el.classList.contains('service-option') || el.classList.contains('eddu-command-item') ||
        !!(el.closest && el.closest('.service-list'));
      var text = el.textContent || '';
      var isKnown = known.some(function (n) { return n && norm(name).indexOf(n) >= 0; });
      var looksItem = /R\$\s?[\d.,]+/.test(text) || /\b\d+\s?(min|un|unid|ml|g)\b/i.test(text);
      if (!strong && !isKnown && !(looksItem && categoryOf(name) !== 'generico')) return;
      if (!strong && el.classList.contains('cc-factor') && !isKnown && categoryOf(name) === 'generico') return;
      el.dataset.vivaArtDone = '1';
      var wrap = document.createElement('span');
      wrap.innerHTML = artHtml(name);
      el.insertBefore(wrap.firstChild, el.firstChild);
      if (el.classList.contains('cc-factor')) el.classList.add('viva-row-flex');
    });
  }
  function upgradeLotus(root) {
    var targets = root.querySelectorAll(
      '.cc-points svg:not([data-viva-lotus]),.cc-cock-head svg:not([data-viva-lotus]),' +
      '.cc-ba-ph svg:not([data-viva-lotus]),.cc-thumb svg:not([data-viva-lotus]),' +
      '.cc-lotus-center svg:not([data-viva-lotus]),svg[aria-label*="lótus" i]:not([data-viva-lotus])');
    targets.forEach(function (svg) {
      if (svg.closest && svg.closest('.viva-art')) return;
      var w = svg.getAttribute('width') || (svg.closest && svg.closest('.cc-lotus-center') ? 30 : 64);
      var wrap = document.createElement('span');
      wrap.innerHTML = lotusSvg(w);
      svg.replaceWith(wrap.firstChild);
    });
  }
  function refreshFabState() {
    var fab = document.getElementById('eddu-client-assistant-fab');
    var visible = !!(fab && !fab.hidden);
    if (document.body && document.body.classList) {
      document.body.classList.toggle('viva-client-fab', visible);
    }
  }
  var enhancing = false;
  function enhance(root) {
    if (enhancing || typeof document === 'undefined' || !document.querySelectorAll) return;
    enhancing = true;
    try {
      ensureStyles();
      var scope = root && root.querySelectorAll ? root : document;
      upgradeCockpitRows(scope);
      upgradeApprovals(scope);
      upgradeCommands(scope);
      upgradeAgendaCards(scope);
      upgradeItemArt(scope);
      upgradeLotus(scope);
      refreshFabState();
      if (typeof window.edduFillPhotoImgs === 'function' &&
          scope.querySelector && scope.querySelector('img[data-eddu-photo]')) {
        setTimeout(function () { try { window.edduFillPhotoImgs(); } catch (_) {} }, 30);
      }
    } catch (e) {
      if (window.console) console.error('[EDDU viva] enriquecimento visual falhou', e);
    } finally {
      enhancing = false;
    }
  }

  /* Foto que falha vira iniciais 3D (nunca ícone quebrado). */
  function onImgError(event) {
    var img = event.target;
    if (!img || img.tagName !== 'IMG') return;
    var holder = img.closest && img.closest('.viva-avatar');
    if (!holder) return;
    holder.classList.remove('viva-avatar-photo');
    holder.innerHTML = '<span class="viva-avatar-ini">' + esc(holder.getAttribute('data-viva-initials') || '✦') + '</span>';
  }

  function boot() {
    ensureStyles();
    enhance(document);
    document.addEventListener('error', onImgError, true);
    var timer = null;
    var observer = new MutationObserver(function () {
      if (enhancing) return;
      clearTimeout(timer);
      timer = setTimeout(function () { enhance(document); }, 140);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    ['eddu-neon-authenticated', 'eddu-neon-client-authenticated', 'eddu-neon-session-changed',
     'eddu-neon-ready', 'eddu-client-data-loaded', 'eddu-neon-sync-complete'].forEach(function (ev) {
      window.addEventListener(ev, function () { setTimeout(function () { enhance(document); }, 80); });
    });
  }

  window.EDDU_VIVA = {
    categoryOf: categoryOf,
    artSvg: artSvg,
    artHtml: artHtml,
    lotusSvg: lotusSvg,
    avatarHtml: avatarHtml,
    initialsOf: initialsOf,
    photoRefOf: photoRefOf,
    enhance: enhance,
    css: CSS
  };

  if (typeof document !== 'undefined' && document.body && document.querySelectorAll &&
      typeof MutationObserver !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})();
