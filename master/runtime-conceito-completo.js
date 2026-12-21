/* ED & DU — Conceito completo (21/12/2026, autorizado por Carlos).
   Aura Capilar, Memória do Fio, Cockpit profissional, home da cliente,
   guia home care vivo, dinheiro invisível e marketing do atendimento.
   Tudo calculado de dados reais já sincronizados do Neon (window.data /
   __EDDU_CLIENT_DATA). Sem dado suficiente: estado honesto, nunca % ou
   número inventado. Runtime aditivo; master travado não muda. */
(function () {
  'use strict';
  window.EDDU_CONCEITO_READY = true;
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); };
  var arr = function (v) { return Array.isArray(v) ? v : []; };
  var num = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };
  var money = function (v) { return num(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); };
  var firstName = function (n) { return String(n || '').trim().split(/\s+/)[0] || ''; };
  var dayKey = function (d) { var x = new Date(d); return isNaN(x) ? '' : x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  var fmtDay = function (d) { var x = new Date(d); return isNaN(x) ? '—' : x.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' }); };
  var fmtTime = function (d) { var x = new Date(d); return isNaN(x) ? '' : x.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  var CHEM = /(mechas|colora|progressiva|selagem|alisamento|descolora|clareamento|qu[ií]mica|loiro)/i;
  var THERAPY = /(terapia|reconstru|nutri|hidrata|bio|tratamento|pro repair)/i;
  var FRAGILE = /(quebr|poros|corte qu[ií]mico|fraco|fragil|el[aá]stico|oco|sem massa)/i;

  /* ---------- lógica pura (testável) ---------- */
  // Aura: só existe % com anamnese + sessões reais. Regra transparente.
  function computeAura(input) {
    input = input || {};
    var anamneses = arr(input.anamneses), appointments = arr(input.appointments), commands = arr(input.commands);
    var missing = [];
    if (!anamneses.length) missing.push('anamnese registrada');
    var done = appointments.filter(function (a) { return /conclu|done|completed|finaliz/i.test(String(a.status || '')) || new Date(a.starts_at || a.date) < new Date(); });
    if (!done.length && !commands.length) missing.push('primeira sessão registrada');
    if (missing.length) return { forming: true, percent: null, missing: missing, factors: [] };
    var score = 55, factors = [{ label: 'Base da anamnese', delta: 55 }];
    var therapies = done.filter(function (a) { return THERAPY.test(JSON.stringify(a.services || a.service || '')); }).length;
    var tDelta = Math.min(25, therapies * 5);
    if (tDelta) { score += tDelta; factors.push({ label: therapies + ' sessão(ões) de terapia', delta: tDelta }); }
    var lastChem = null;
    done.forEach(function (a) { if (CHEM.test(JSON.stringify(a.services || a.service || ''))) { var d = new Date(a.starts_at || a.date); if (!lastChem || d > lastChem) lastChem = d; } });
    if (lastChem) {
      var days = Math.floor((Date.now() - lastChem) / 864e5);
      if (days < 30) { score -= 12; factors.push({ label: 'Química recente (' + days + 'd)', delta: -12 }); }
      else if (days < 90) { score -= 5; factors.push({ label: 'Química há ' + days + 'd', delta: -5 }); }
    }
    var fragile = anamneses.some(function (a) { return FRAGILE.test(JSON.stringify(a)); });
    if (fragile) { score -= 10; factors.push({ label: 'Fragilidade registrada na anamnese', delta: -10 }); }
    var checks = arr(input.checklistDone).length;
    if (checks) { var cDelta = Math.min(10, checks * 2); score += cDelta; factors.push({ label: 'Home care cumprido (' + checks + ')', delta: cDelta }); }
    score = Math.max(5, Math.min(98, Math.round(score)));
    return { forming: false, percent: score, missing: [], factors: factors,
      label: score >= 85 ? 'Excelente' : score >= 70 ? 'Forte' : score >= 50 ? 'Em recuperação' : 'Precisa de terapia' };
  }
  function predictiveAlerts(input) {
    input = input || {}; var alerts = [];
    var anamneses = arr(input.anamneses), appointments = arr(input.appointments);
    var fragile = anamneses.some(function (a) { return FRAGILE.test(JSON.stringify(a)); });
    var lastChemDays = null;
    appointments.forEach(function (a) { if (CHEM.test(JSON.stringify(a.services || a.service || ''))) { var d = Math.floor((Date.now() - new Date(a.starts_at || a.date)) / 864e5); if (lastChemDays === null || d < lastChemDays) lastChemDays = d; } });
    if (fragile) alerts.push({ level: 'alto', text: 'Fragilidade registrada: nova química só após avaliação e teste de mecha. Terapia antes protege o fio.' });
    if (lastChemDays !== null && lastChemDays < 30) alerts.push({ level: 'medio', text: 'Última química há ' + lastChemDays + ' dia(s): respeitar o intervalo e priorizar reconstrução antes de nova química.' });
    if (!anamneses.length) alerts.push({ level: 'info', text: 'Sem anamnese registrada: a memória do fio começa na primeira avaliação.' });
    if (!alerts.length) alerts.push({ level: 'ok', text: 'Nenhum risco registrado nas regras atuais. Avaliação presencial continua mandando.' });
    return alerts;
  }
  function hairMemory(input) {
    input = input || {}; var events = [];
    arr(input.anamneses).forEach(function (a) { events.push({ at: a.created_at || a.date, kind: 'Anamnese', title: a.objective || 'Avaliação registrada', detail: '' }); });
    arr(input.appointments).forEach(function (a) { events.push({ at: a.starts_at || a.date, kind: 'Atendimento', title: arr(a.services).map(function (s) { return s.name || s; }).join(', ') || a.service || 'Atendimento', detail: a.professional || '' }); });
    arr(input.gallery).forEach(function (g) { events.push({ at: g.created_at, kind: 'Antes/depois', title: g.title || 'Transformação registrada', detail: g.caption || '', before: g.before_ref || g.before || null, after: g.after_ref || g.after || null }); });
    arr(input.commands).forEach(function (c) { events.push({ at: c.created_at, kind: 'Comanda', title: arr(c.items).map(function (i) { return i.description; }).filter(Boolean).join(', ') || 'Serviços/produtos', detail: c.total != null ? money(c.total) : '' }); });
    return events.filter(function (e) { return e.at; }).sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
  }
  function checklistFromGuide(guide) {
    var payload = guide && (guide.payload || guide) || {};
    var items = arr(payload.items);
    return items.map(function (i, idx) { return { id: String(i.id || idx), name: i.name || 'Item do guia', how: i.how || '', category: i.category || '' }; });
  }
  // Encaixes: buracos reais entre atendimentos de hoje, valor = serviço real mais barato que cabe.
  function suggestedSlots(appointments, services, now) {
    now = now || new Date(); var today = dayKey(now);
    var todays = arr(appointments).filter(function (a) { return dayKey(a.starts_at || a.date) === today && !/cancel/i.test(String(a.status || '')); })
      .sort(function (a, b) { return new Date(a.starts_at || a.date) - new Date(b.starts_at || b.date); });
    var priced = arr(services).map(function (s) { return { name: s.name || s.nome, price: num(s.price_base != null ? s.price_base : s.price), minutes: num(s.duration_minutes || s.duration || 60) }; })
      .filter(function (s) { return s.name && s.price > 0; }).sort(function (a, b) { return a.price - b.price; });
    var slots = [];
    for (var i = 0; i + 1 < todays.length; i++) {
      var end = new Date(todays[i].ends_at || todays[i].starts_at || todays[i].date);
      var next = new Date(todays[i + 1].starts_at || todays[i + 1].date);
      var gap = Math.floor((next - end) / 60000) - 15; // descanso
      if (gap >= 30) {
        var fit = priced.filter(function (s) { return s.minutes <= gap; })[0] || null;
        slots.push({ from: end.toISOString(), to: next.toISOString(), minutes: gap, service: fit ? fit.name : null, value: fit ? fit.price : 0 });
      }
    }
    return slots;
  }
  function dayMoney(input) {
    input = input || {}; var today = dayKey(new Date());
    var received = arr(input.payments).filter(function (p) { return dayKey(p.created_at || p.paid_at || p.date) === today; })
      .reduce(function (s, p) { return s + num(p.amount != null ? p.amount : p.value); }, 0);
    var open = arr(input.commands).filter(function (c) { return /abert|open|pendent/i.test(String(c.status || '')); });
    var pending = open.reduce(function (s, c) { return s + num(c.total); }, 0);
    var goal = num(input.goal);
    return { received: received, pending: pending, openCommands: open.length, goal: goal || null,
      goalPct: goal > 0 ? Math.min(100, Math.round(received / goal * 100)) : null };
  }
  function shareCaption(clientName, service) {
    return '✨ Transformação ED & DU | Terapia da Beleza ✨\n' + (service ? service + ' com calma, exclusividade e memória do fio. ' : 'Beleza com calma, exclusividade e memória do fio. ') +
      'Quer viver o seu momento? Chama a gente no WhatsApp e conta o que você quer fazer no cabelo — a gente avalia a agenda com carinho e te responde. 💛\n#TerapiaDaBeleza #VilaRomana #SaoPaulo #Cabelo';
  }
  window.EDDU_CONCEITO = { computeAura: computeAura, predictiveAlerts: predictiveAlerts, hairMemory: hairMemory,
    checklistFromGuide: checklistFromGuide, suggestedSlots: suggestedSlots, dayMoney: dayMoney, shareCaption: shareCaption };

  /* ---------- dados ---------- */
  function data() { return window.data || {}; }
  function clientBundle(clientId) {
    var d = data(), cd = window.__EDDU_CLIENT_DATA || {};
    if (!clientId && cd.client) return { client: cd.client, appointments: arr(cd.appointments), anamneses: arr(cd.anamneses),
      gallery: arr(cd.beforeAfterGallery), commands: arr(cd.commands), documents: arr(cd.documents), points: cd.loyaltyPoints };
    var byClient = function (rows) { return arr(rows).filter(function (r) { return String(r.client_id || r.clientId || '') === String(clientId); }); };
    var client = arr(d.clients).filter(function (c) { return String(c.id) === String(clientId); })[0] || null;
    var loyalty = byClient(d.loyaltyAccounts)[0];
    return { client: client, appointments: byClient(d.appointments), anamneses: byClient(d.anamneses),
      gallery: byClient(d.beforeAfterGallery), commands: byClient(d.commands), documents: byClient(d.terms),
      points: loyalty ? num(loyalty.points_balance) : null };
  }
  function latestGuide(bundle) {
    return arr(bundle.documents).filter(function (doc) { var p = doc.payload || {}; return (p.kind || doc.kind) === 'home_care_guide'; })
      .sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); })[0] || null;
  }
  function checklistState(guide) {
    var p = guide && guide.payload || {}; var state = p.homeCareChecklist || {};
    var week = dayKey(new Date(Date.now() - ((new Date().getDay() + 6) % 7) * 864e5));
    return { week: week, done: arr(state[week]) };
  }

  /* ---------- visual IDÊNTICO ao conceito apresentado (21/12) ---------- */
  var SERIF = "Georgia,'Playfair Display','Times New Roman',serif";
  var style = document.createElement('style');
  style.textContent =
    '.cc-wrap{box-sizing:border-box;max-width:100%;overflow-x:hidden;font-family:Arial,Helvetica,sans-serif}' +
    '.cc-serif{font-family:' + SERIF + '}' +
    /* cliente marfim/creme */
    '.cc-client{background:linear-gradient(175deg,#fffdf7,#fdf6e7 55%,#f9edd2);border-radius:26px;padding:20px 18px 14px;color:#2a1245;box-sizing:border-box;box-shadow:0 14px 34px rgba(90,60,10,.14)}' +
    '.cc-hello{display:flex;align-items:center;gap:12px}.cc-hello img,.cc-avatar{width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid #c9a227;background:radial-gradient(circle at 35% 30%,#fff3c4,#c9a227);display:flex;align-items:center;justify-content:center;font-size:22px;color:#2a1245;flex:none}' +
    '.cc-hello h2{font-family:' + SERIF + ';font-size:25px;margin:0;font-weight:600;color:#24103f}.cc-hello p{margin:2px 0 0;color:#7a6a55;font-size:13px}' +
    '.cc-card{background:#fffaf0;border:1px solid #e6cf8f;border-radius:20px;padding:16px;margin-top:14px;box-shadow:0 8px 22px rgba(120,90,20,.10);box-sizing:border-box}' +
    '.cc-eyebrow{letter-spacing:.22em;font-size:11px;font-weight:800;color:#8a6d1f;text-transform:uppercase}' +
    '.cc-aura-flex{display:flex;gap:16px;align-items:center;margin-top:10px}' +
    '.cc-ring{width:118px;height:118px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center}' +
    '.cc-ring-in{width:94px;height:94px;border-radius:50%;background:#fffdf6;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}' +
    '.cc-ring-in b{font-family:' + SERIF + ';font-size:30px;color:#24103f;line-height:1}.cc-ring-in small{color:#7a6a55;font-size:10px;margin-top:3px}' +
    '.cc-excellent{color:#1e9e57;font-weight:800;font-size:16px}.cc-up{color:#1e9e57;font-weight:700;font-size:12px}' +
    '.cc-factor{display:flex;justify-content:space-between;gap:10px;font-size:12px;color:#5c4a33;padding:3px 0}' +
    '.cc-next{display:flex;gap:12px;align-items:center;margin-top:10px}.cc-next img,.cc-thumb{width:54px;height:64px;border-radius:12px;object-fit:cover;background:linear-gradient(160deg,#e9d8a6,#b8912a);display:flex;align-items:center;justify-content:center;font-size:24px;flex:none}' +
    '.cc-btn-gold{display:block;width:100%;margin-top:12px;border:0;border-radius:14px;padding:13px;background:linear-gradient(180deg,#e8c766,#c9a227);color:#2a1a05;font-weight:800;font-size:15px;cursor:pointer;box-shadow:0 8px 18px rgba(201,162,39,.35)}' +
    '.cc-points{background:radial-gradient(130% 140% at 85% 0%,#4a2078,#22103f 65%);border:1px solid #c9a227;border-radius:20px;padding:16px;margin-top:14px;color:#fdf3c4;box-shadow:0 12px 26px rgba(29,11,54,.35)}' +
    '.cc-points .cc-eyebrow{color:#e8c766}.cc-points-num{font-family:' + SERIF + ';font-size:34px;color:#fff;margin:4px 0 0}.cc-points-num small{font-size:14px;color:#e8c766}' +
    '.cc-level{font-family:' + SERIF + ';font-style:italic;color:#e8c766;font-size:16px}' +
    '.cc-bar{height:8px;border-radius:99px;background:rgba(201,162,39,.25);overflow:hidden;margin-top:10px}.cc-bar i{display:block;height:100%;background:linear-gradient(90deg,#c9a227,#f3d27a);border-radius:99px}' +
    '.cc-shortcuts{display:flex;justify-content:space-around;margin-top:16px;text-align:center}' +
    '.cc-shortcuts button{background:none;border:0;cursor:pointer;color:#5c4a33;font-size:12px;font-weight:700}.cc-shortcuts span{display:block;font-size:22px;color:#b8912a;margin-bottom:4px}' +
    '.cc-bottombar{display:flex;justify-content:space-around;align-items:center;margin-top:16px;padding:10px 4px 4px;border-top:1px solid #ecd9a8;text-align:center}' +
    '.cc-bottombar button{background:none;border:0;cursor:pointer;color:#7a6a55;font-size:11px;font-weight:700}.cc-bottombar span{display:block;font-size:19px}' +
    '.cc-lotus-center{width:54px;height:54px;border-radius:50%!important;background:radial-gradient(circle at 35% 30%,#fff3c4,#c9a227 70%)!important;color:#2a1245!important;font-size:24px!important;box-shadow:0 8px 20px rgba(201,162,39,.5);margin-top:-26px;border:3px solid #fffaf0!important}' +
    /* cockpit roxo profundo */
    '.cc-cockpit{background:radial-gradient(120% 90% at 50% 0%,#3b1a63,#1d0b36 72%);border:1px solid #c9a227;border-radius:26px;padding:20px 18px 14px;color:#f5ead0;box-sizing:border-box;box-shadow:0 16px 36px rgba(29,11,54,.45)}' +
    '.cc-cockpit .cc-eyebrow{color:#cbb26a}.cc-cockpit h2{font-family:' + SERIF + ';font-size:26px;margin:4px 0 2px;color:#fff;font-weight:600}.cc-cockpit .cc-sub{color:#c9b8e6;font-size:13px;margin:0}' +
    '.cc-dark-card{background:rgba(255,255,255,.05);border:1px solid rgba(201,162,39,.45);border-radius:20px;padding:16px;margin-top:14px}' +
    '.cc-agenda-row{display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid rgba(201,162,39,.18)}.cc-agenda-row:last-child{border-bottom:0}' +
    '.cc-time-col{color:#cbb26a;font-size:12px;font-weight:700;width:42px;flex:none;text-align:right}' +
    '.cc-agenda-row img,.cc-mini-avatar{width:42px;height:42px;border-radius:50%;object-fit:cover;border:1.5px solid #c9a227;background:radial-gradient(circle at 35% 30%,#fff3c4,#8a6d1f);display:flex;align-items:center;justify-content:center;flex:none;color:#24103f}' +
    '.cc-chip{margin-left:auto;flex:none;font-size:11px;font-weight:800;padding:5px 10px;border-radius:99px;background:rgba(30,158,87,.18);color:#5ee39a;border:1px solid rgba(94,227,154,.5)}' +
    '.cc-chip.ia{background:rgba(201,162,39,.16);color:#f3d27a;border-color:rgba(243,210,122,.55)}' +
    '.cc-orb-wrap{text-align:center;padding:18px 0 6px}' +
    '.cc-orb{width:150px;height:150px;border-radius:50%;margin:0 auto;cursor:pointer;position:relative;background:radial-gradient(circle at 50% 50%,#fff7d6 0%,#f3d27a 18%,#c9a227 38%,#5b2a86 68%,#1d0b36 100%);box-shadow:0 0 54px rgba(243,210,122,.55),inset 0 0 34px rgba(255,243,196,.8);animation:ccPulse 2.6s ease-in-out infinite}' +
    '.cc-orb:before,.cc-orb:after{content:"";position:absolute;inset:12px;border-radius:50%;border:2px solid rgba(255,243,196,.55);border-top-color:transparent;border-bottom-color:transparent;transform:rotate(24deg)}' +
    '.cc-orb:after{inset:28px;transform:rotate(-38deg)}' +
    '@keyframes ccPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.045)}}' +
    '.cc-orb-title{font-family:' + SERIF + ';letter-spacing:.34em;color:#f3d27a;font-size:17px;margin-top:14px}' +
    '.cc-kpis{display:flex;gap:10px;margin-top:12px}.cc-kpi{flex:1;min-width:0;background:rgba(255,255,255,.05);border:1px solid rgba(201,162,39,.4);border-radius:16px;padding:12px}' +
    '.cc-kpi small{color:#cbb26a;font-size:11px;display:block}.cc-kpi b{font-family:' + SERIF + ';font-size:20px;color:#fff;display:block;margin-top:3px}.cc-kpi em{color:#5ee39a;font-style:normal;font-size:11px;font-weight:700}' +
    '.cc-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.cc-actions button{flex:1 1 44%;background:rgba(255,255,255,.06);border:1px solid rgba(201,162,39,.5);color:#f5ead0;border-radius:13px;padding:11px 6px;font-weight:700;font-size:13px;cursor:pointer}' +
    '.cc-cockpit .cc-bottombar{border-top-color:rgba(201,162,39,.3)}.cc-cockpit .cc-bottombar button{color:#c9b8e6}' +
    /* transformação */
    '.cc-ba-grid{display:flex;gap:10px;margin-top:12px}.cc-ba-col{flex:1;min-width:0;text-align:center}.cc-ba-col .cc-eyebrow{color:#7a6a55}' +
    '.cc-ba-col img,.cc-ba-ph{width:100%;height:190px;object-fit:cover;border-radius:16px;border:1px solid #e6cf8f;background:linear-gradient(165deg,#f3e2b3,#c9a227);display:flex;align-items:center;justify-content:center;font-size:38px;margin-top:6px;box-sizing:border-box}' +
    '.cc-slider{width:100%;accent-color:#c9a227;margin-top:10px}' +
    '.cc-milestones{display:flex;justify-content:space-between;margin-top:14px;text-align:center;position:relative}' +
    '.cc-milestones:before{content:"";position:absolute;left:8%;right:8%;top:15px;height:2px;background:#e6cf8f}' +
    '.cc-mile{position:relative;flex:1;font-size:11px;color:#7a6a55;font-weight:700}.cc-mile i{display:flex;width:30px;height:30px;margin:0 auto 5px;border-radius:50%;background:#fffaf0;border:2px solid #c9a227;color:#8a6d1f;align-items:center;justify-content:center;font-style:normal;font-size:11px}' +
    '.cc-mile.done i{background:linear-gradient(180deg,#e8c766,#c9a227);color:#2a1a05}' +
    '.cc-check{display:flex;gap:10px;align-items:center;background:#fff;border:1px solid #ecd9a8;border-radius:14px;padding:11px 12px;margin-top:9px;color:#2a1245}' +
    '.cc-check input{width:20px;height:20px;accent-color:#c9a227;flex:none}.cc-check small{color:#7a6a55}' +
    '.cc-alert{border-radius:16px;padding:13px 15px;margin-top:12px;background:#fffaf0;border:1px solid #e6cf8f;color:#2a1245;font-size:14px}' +
    '.cc-title-serif{font-family:' + SERIF + ';font-size:27px;color:#24103f;margin:2px 0 4px;font-weight:600}' +
    /* conceito = HOME de verdade (21/12): cockpit/aura ao abrir, sem Mais */
    '#professional.cc-home-pro{background:radial-gradient(120% 80% at 50% 0%,#3b1a63,#1d0b36 75%)!important}' +
    '#professional.cc-home-pro .eddu-gold-scroll,#client.cc-home-client .eddu-gold-scroll{padding:10px 12px 18px!important;gap:10px!important}' +
    '#professional.cc-home-pro .cc-cockpit,#client.cc-home-client .cc-client{border-radius:24px}' +
    '.cc-home-pro .eddu-gold-top,.cc-home-client .eddu-gold-top{display:flex;justify-content:space-between;align-items:center;gap:10px}' +
    '#professional.cc-home-pro .eddu-gold-pro-nav,#client.cc-home-client .client-bottom-nav-v20{display:none!important}';
  document.head.appendChild(style);

  function auraCard(bundle) {
    var guide = latestGuide(bundle);
    var aura = computeAura({ anamneses: bundle.anamneses, appointments: bundle.appointments, commands: bundle.commands,
      checklistDone: guide ? checklistState(guide).done : [] });
    if (aura.forming) return '<div class="cc-card"><div class="cc-eyebrow">Aura Capilar</div><div class="cc-aura-flex">' +
      '<div class="cc-ring" style="border:3px dashed #c9a227"><div class="cc-ring-in"><b style="font-size:16px">Aura em<br>formação</b></div></div>' +
      '<div><p style="margin:0;color:#5c4a33">Falta: ' + esc(aura.missing.join(' e ')) + '.</p><p class="cc-up">Sem dado real, sem porcentagem inventada.</p></div></div></div>';
    var deg = Math.round(aura.percent * 3.6);
    var trend = aura.factors.filter(function (f) { return f.delta > 0; }).reduce(function (s, f) { return s + f.delta; }, 0);
    return '<div class="cc-card"><div class="cc-eyebrow">Aura Capilar</div><div class="cc-aura-flex">' +
      '<div class="cc-ring" style="background:conic-gradient(#c9a227 ' + deg + 'deg,rgba(201,162,39,.16) ' + deg + 'deg)">' +
      '<div class="cc-ring-in"><b>' + aura.percent + '%</b><small>Saúde Capilar</small></div></div>' +
      '<div><div class="cc-excellent">' + esc(aura.label) + ' ✓</div>' +
      '<p style="margin:5px 0;color:#5c4a33;font-size:13px">Seu cabelo está mais forte, brilhante e equilibrado.</p>' +
      (trend ? '<div class="cc-up">↗ +' + trend + ' pontos de evolução registrada</div>' : '') + '</div></div>' +
      '<details style="margin-top:10px"><summary style="color:#8a6d1f;font-weight:700;font-size:13px;cursor:pointer">Ver diagnóstico completo ›</summary>' +
      aura.factors.map(function (f) { return '<div class="cc-factor"><span>' + esc(f.label) + '</span><b>' + (f.delta > 0 ? '+' : '') + f.delta + '</b></div>'; }).join('') + '</details></div>';
  }
  function alertsHtml(bundle) {
    return predictiveAlerts(bundle).map(function (a) {
      var color = a.level === 'alto' ? '#b91c1c' : a.level === 'medio' ? '#b45309' : a.level === 'ok' ? '#1e9e57' : '#6b21a8';
      return '<div class="cc-alert" style="border-left:5px solid ' + color + '"><b style="color:' + color + '">' +
        (a.level === 'ok' ? '✓ Memória do fio' : '⚠ Memória do fio') + '</b><p style="margin:5px 0;color:#5c4a33">' + esc(a.text) + '</p>' +
        '<small style="color:#7a6a55">Regra transparente do salão — não é diagnóstico médico; a avaliação presencial manda.</small></div>';
    }).join('');
  }
  function checklistHtml(bundle) {
    var guide = latestGuide(bundle);
    if (!guide) return '<div class="cc-card"><div class="cc-eyebrow">Guia Home Care</div><p style="color:#5c4a33">Guia ainda não gerado. Quando o salão gerar o seu, ele vira checklist vivo aqui.</p></div>';
    var items = checklistFromGuide(guide), state = checklistState(guide);
    var doneCount = items.filter(function (i) { return state.done.indexOf(i.id) >= 0; }).length;
    var pct = items.length ? Math.round(doneCount / items.length * 100) : 0;
    return '<div class="cc-card"><div style="display:flex;justify-content:space-between;align-items:baseline"><b class="cc-serif" style="font-size:19px;color:#24103f">Guia Home Care</b><small style="color:#8a6d1f;font-weight:700">Ver tudo ›</small></div>' +
      '<p style="margin:3px 0;color:#7a6a55;font-size:13px">Personalizado para você · semana de ' + esc(fmtDay(state.week)) + '</p>' +
      items.map(function (i) {
        var done = state.done.indexOf(i.id) >= 0;
        return '<label class="cc-check"><input type="checkbox" data-cc-check="' + esc(i.id) + '" data-cc-guide="' + esc(guide.id || '') + '"' + (done ? ' checked' : '') + '>' +
          '<span><b>' + esc(i.name) + '</b>' + (i.how ? '<br><small>' + esc(i.how) + '</small>' : '') + '</span></label>';
      }).join('') +
      '<button class="cc-btn-gold" onclick="openSheet(\'documents\')">Continuar meu ritual ›</button>' +
      '<p style="color:#7a6a55;font-size:12px;margin:10px 0 0">Progresso da semana: ' + doneCount + '/' + items.length + ' cuidados</p>' +
      '<div class="cc-bar"><i style="width:' + pct + '%"></i></div></div>';
  }
  function transformationHtml(bundle) {
    var pair = arr(bundle.gallery).filter(function (g) { return (g.before_ref || g.before) && (g.after_ref || g.after); })[0];
    var events = hairMemory(bundle);
    var stages = ['Diagnóstico', 'Terapia', 'Reconstrução', 'Brilho Ritual'];
    var doneStages = Math.min(4, (bundle.anamneses.length ? 1 : 0) + Math.min(2, bundle.appointments.length) + (pair ? 1 : 0));
    var ba = pair
      ? '<div class="cc-ba-grid"><div class="cc-ba-col"><div class="cc-eyebrow">Antes</div><img id="cc-ba-before" src="' + esc(pair.before_ref || pair.before) + '" alt="Antes"></div>' +
        '<div class="cc-ba-col"><div class="cc-eyebrow">Depois</div><img src="' + esc(pair.after_ref || pair.after) + '" alt="Depois"></div></div>' +
        '<input class="cc-slider" type="range" min="0" max="100" value="50" aria-label="Deslizar antes e depois" oninput="document.getElementById(\'cc-ba-before\').style.opacity=(1-this.value/200)">'
      : '<div class="cc-ba-grid"><div class="cc-ba-col"><div class="cc-eyebrow">Antes</div><div class="cc-ba-ph">🪷</div></div>' +
        '<div class="cc-ba-col"><div class="cc-eyebrow">Depois</div><div class="cc-ba-ph">✨</div></div></div>' +
        '<p style="color:#7a6a55;font-size:13px;text-align:center">Sem fotos reais registradas ainda — nada de antes/depois inventado.</p>';
    return '<div class="cc-card"><div class="cc-eyebrow">Transformação Capilar</div><div class="cc-title-serif">Linha do Tempo</div>' + ba +
      '<div class="cc-milestones">' + stages.map(function (s, i) {
        return '<div class="cc-mile' + (i < doneStages ? ' done' : '') + '"><i>0' + (i + 1) + '</i>' + s + '</div>';
      }).join('') + '</div>' +
      (events.length ? events.slice(0, 8).map(function (e) {
        return '<div class="cc-factor" style="border-top:1px solid #f0e2ba;padding:8px 0"><span><b>' + esc(e.title) + '</b><br><small>' + esc(e.kind) + (e.detail ? ' · ' + esc(e.detail) : '') + '</small></span><small>' + esc(fmtDay(e.at)) + '</small></div>';
      }).join('') : '<p style="color:#7a6a55;font-size:13px">Anamnese, atendimentos e fotos reais aparecem aqui.</p>') + '</div>';
  }
  function nextAppointment(bundle) {
    var now = Date.now();
    return arr(bundle.appointments).filter(function (a) { return new Date(a.starts_at || a.date) >= now && !/cancel/i.test(String(a.status || '')); })
      .sort(function (a, b) { return new Date(a.starts_at || a.date) - new Date(b.starts_at || b.date); })[0] || null;
  }
  function bottomBar(dark) {
    return '<div class="cc-bottombar">' +
      '<button onclick="openSheet(\'conceitoCliente\')"><span>⌂</span>Início</button>' +
      '<button onclick="openSheet(\'appointments\')"><span>▦</span>Agenda</button>' +
      '<button class="cc-lotus-center" aria-label="Aura" onclick="openSheet(\'conceitoCliente\')">🪷</button>' +
      '<button onclick="openSheet(\'documents\')"><span>▤</span>Documentos</button>' +
      '<button onclick="openSheet(\'clientAssistant\')"><span>◉</span>Assistente</button></div>';
  }

  /* ---------- telas ---------- */
  function clientView() {
    var bundle = clientBundle(window.__EDDU_CLIENT_PREVIEW_ID || null);
    var name = firstName(bundle.client && bundle.client.name) || 'você';
    var next = nextAppointment(bundle);
    var hour = new Date().getHours(), greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
    var photo = bundle.client && (bundle.client.photo_url || bundle.client.photo);
    var points = bundle.points == null ? null : num(bundle.points);
    var level = points == null ? '' : points >= 3000 ? 'Nível Platina' : points >= 1000 ? 'Nível Ouro' : 'Nível Lótus';
    var toNext = points == null ? null : points >= 3000 ? 0 : (points >= 1000 ? 3000 - points : 1000 - points);
    return '<div class="cc-wrap"><div class="cc-client">' +
      '<div class="cc-hello">' + (photo ? '<img src="' + esc(photo) + '" alt="">' : '<div class="cc-avatar">🪷</div>') +
      '<div><h2>' + greet + ', ' + esc(name) + '</h2><p>Seu ritual de beleza começa agora.</p></div></div>' +
      auraCard(bundle) + alertsHtml(bundle) +
      '<div class="cc-card"><div class="cc-eyebrow">Próxima Consulta</div><div class="cc-next"><div class="cc-thumb">✨</div><div>' +
      '<b class="cc-serif" style="font-size:17px;color:#24103f">' + (next ? esc(fmtDay(next.starts_at || next.date)) + ' · ' + esc(fmtTime(next.starts_at || next.date)) : 'A agendar') + '</b>' +
      '<p style="margin:3px 0;color:#5c4a33;font-size:13px">' + (next ? esc(arr(next.services).map(function (s) { return s.name || s; }).join(', ') || next.service || 'Ritual ED & DU') : 'Chama a gente e avaliamos sua agenda com carinho') + '</p></div></div>' +
      '<button class="cc-btn-gold" onclick="openSheet(\'appointments\')">Ver detalhes</button></div>' +
      '<div class="cc-points"><div style="display:flex;gap:14px;align-items:center"><div style="font-size:44px">🪷</div><div>' +
      '<div class="cc-eyebrow">Lotus Points</div><div class="cc-points-num">' + (points == null ? '—' : points.toLocaleString('pt-BR')) + ' <small>pontos</small></div>' +
      '<div class="cc-level">' + esc(level || 'Sua lótus está nascendo') + '</div></div></div>' +
      '<div class="cc-bar"><i style="width:' + (points == null ? 0 : Math.min(100, points / 30)) + '%"></i></div>' +
      '<p style="color:#cbb26a;font-size:12px;margin:8px 0 0">' + (points == null ? '1.000 pontos = R$ 100,00' : toNext > 0 ? 'Faltam ' + toNext.toLocaleString('pt-BR') + ' pontos para o próximo nível · 1.000 pontos = R$ 100,00' : 'Nível máximo alcançado · 1.000 pontos = R$ 100,00') + '</p></div>' +
      '<div class="cc-shortcuts">' +
      '<button onclick="openSheet(\'appointments\')"><span>✂</span>Agendar</button>' +
      '<button onclick="openSheet(\'conceitoCliente\')"><span>✦</span>Rituais</button>' +
      '<button onclick="openSheet(\'documents\')"><span>🧴</span>Meus Produtos</button>' +
      '<button onclick="openSheet(\'clientAssistant\')"><span>♡</span>Favoritos</button></div>' +
      transformationHtml(bundle) + checklistHtml(bundle) +
      '<button class="cc-btn-gold" onclick="openSheet(\'clientAssistant\')">💬 Falar com minha assistente</button>' +
      bottomBar(false) + '</div></div>';
  }
  function cockpitView() {
    var d = data(), today = dayKey(new Date());
    var todays = arr(d.appointments).filter(function (a) { return dayKey(a.starts_at || a.date) === today && !/cancel/i.test(String(a.status || '')); })
      .sort(function (a, b) { return new Date(a.starts_at || a.date) - new Date(b.starts_at || b.date); });
    var clientName = function (id) { var c = arr(d.clients).filter(function (x) { return String(x.id) === String(id); })[0]; return c ? c.name : 'Cliente'; };
    var clientPhoto = function (id) { var c = arr(d.clients).filter(function (x) { return String(x.id) === String(id); })[0]; return c && (c.photo_url || c.photo); };
    var slots = suggestedSlots(d.appointments, d.services);
    var slotValue = slots.reduce(function (s, x) { return s + num(x.value); }, 0);
    var moneyDay = dayMoney({ payments: d.payments, commands: d.commands, goal: window.state && window.state.dailyGoal });
    var pendingApprovals = arr(d.appointments).filter(function (a) { return /requested|pendent|aguardando/i.test(String(a.status || '')); }).length;
    var ratings = arr(d.reviews || d.ratings).map(function (r) { return num(r.rating || r.stars); }).filter(Boolean);
    var avgRating = ratings.length ? (ratings.reduce(function (s, x) { return s + x; }, 0) / ratings.length) : null;
    return '<div class="cc-wrap"><div class="cc-cockpit">' +
      '<div class="cc-eyebrow">Cockpit Profissional</div><h2>Olá, Equipe ED &amp; DU</h2><p class="cc-sub">Sua agenda inteligente de hoje.</p>' +
      '<div class="cc-dark-card"><div style="display:flex;justify-content:space-between;align-items:center"><span class="cc-eyebrow">Agenda Inteligente</span><span class="cc-chip ia">Hoje · ' + esc(fmtDay(new Date())) + ' ✦</span></div>' +
      (todays.length ? todays.map(function (a) {
        var photo = clientPhoto(a.client_id);
        var confirmed = /confirm|conclu|done/i.test(String(a.status || ''));
        return '<div class="cc-agenda-row"><div class="cc-time-col">' + esc(fmtTime(a.starts_at || a.date)) + '</div>' +
          (photo ? '<img src="' + esc(photo) + '" alt="">' : '<div class="cc-mini-avatar">🪷</div>') +
          '<div style="min-width:0"><b style="color:#fff">' + esc(clientName(a.client_id)) + '</b><br><small style="color:#c9b8e6">' +
          esc(arr(a.services).map(function (s) { return s.name || s; }).join(', ') || a.service || 'Atendimento') +
          (a.ends_at ? ' · até ' + esc(fmtTime(a.ends_at)) : '') + '</small></div>' +
          '<span class="cc-chip' + (confirmed ? '' : ' ia') + '">' + (confirmed ? 'Confirmada' : 'IA Otimizada') + '</span></div>';
      }).join('') : '<p style="color:#c9b8e6">Nenhum atendimento hoje no Neon. Quando houver agenda real, ela aparece aqui com fotos, horários e chips.</p>') + '</div>' +
      '<div class="cc-orb-wrap"><div class="cc-orb" role="button" aria-label="Orbe IA" onclick="openSheet(\'assistant\')"></div>' +
      '<div class="cc-orb-title">ORBE IA</div>' +
      '<p style="color:#f5ead0;margin:8px 0 2px">' + (slots.length ? slots.length + ' encaixe(s) possível(is) encontrado(s)' : 'Analisando agenda…') + '</p>' +
      '<p style="color:#cbb26a;margin:0;font-size:13px">' + (slots.length ? '+ ' + money(slotValue) + ' em receita potencial (preços reais do cadastro)' : 'Encaixe só aparece com buraco real entre atendimentos, descanso respeitado') + '</p>' +
      '<button class="cc-btn-gold" style="width:auto;padding:11px 26px;margin:14px auto 0" onclick="openSheet(\'agendaAprovacoes\')">Otimizar agenda</button></div>' +
      '<div class="cc-dark-card"><div class="cc-eyebrow">Comando Inteligente</div><div class="cc-kpis">' +
      '<div class="cc-kpi"><small>Meta do dia</small><b>' + (moneyDay.goal ? money(moneyDay.goal) : money(moneyDay.received)) + '</b><em>' + (moneyDay.goal ? moneyDay.goalPct + '% da meta' : 'recebido hoje · sem meta inventada') + '</em></div>' +
      '<div class="cc-kpi"><small>Atendimentos</small><b>' + todays.length + '</b><em>' + pendingApprovals + ' pedido(s) aguardando</em></div>' +
      '<div class="cc-kpi"><small>Avaliação média</small><b>' + (avgRating ? avgRating.toFixed(1).replace('.', ',') + ' ★' : '— ★') + '</b><em>' + (avgRating ? 'Excelente' : 'sem avaliações no Neon') + '</em></div></div>' +
      (moneyDay.goal ? '<div class="cc-bar"><i style="width:' + moneyDay.goalPct + '%"></i></div>' : '') +
      '<p style="color:#c9b8e6;font-size:13px;margin:10px 0 0">Comandas abertas: ' + moneyDay.openCommands + ' · ' + money(moneyDay.pending) + ' pendente</p></div>' +
      '<div class="cc-actions">' +
      '<button onclick="openSheet(\'agenda\')">+ Nova Reserva</button>' +
      '<button onclick="openSheet(\'clients\')">👥 Clientes</button>' +
      '<button onclick="openSheet(\'finance\')">▥ Relatórios</button>' +
      '<button onclick="openSheet(\'estoque\')">▦ Estoque</button></div>' +
      '<div class="cc-actions">' +
      '<button onclick="openSheet(\'agendaAprovacoes\')">📲 Aprovações WhatsApp' + (pendingApprovals ? ' (' + pendingApprovals + ')' : '') + '</button>' +
      '<button onclick="openSheet(\'conceitoMemoria\')">🌸 Memória do fio</button>' +
      '<button onclick="openSheet(\'conceitoMarketing\')">📸 Marketing do atendimento</button>' +
      '<button onclick="openSheet(\'finance\')">💰 Dinheiro invisível</button></div>' +
      '<div class="cc-bottombar">' +
      '<button onclick="closeSheet();window.EDDU_CONCEITO_HOME&&window.EDDU_CONCEITO_HOME(true)"><span>⌂</span>Visão Geral</button>' +
      '<button onclick="openSheet(\'agenda\')"><span>▦</span>Agenda</button>' +
      '<button class="cc-lotus-center" aria-label="Orbe IA" onclick="openSheet(\'assistant\')">🪷</button>' +
      '<button onclick="openSheet(\'clients\')"><span>👥</span>Clientes</button>' +
      '<button onclick="openSheet(\'finance\')"><span>$</span>Financeiro</button>' +
      '<button onclick="openSheet(\'more\')"><span>☰</span>Mais</button></div>' +
      '</div></div>';
  }
  function memoryView() {
    var d = data();
    var selected = window.__EDDU_CONCEITO_CLIENT || (arr(d.clients)[0] && d.clients[0].id) || null;
    var picker = '<label>Cliente</label><select id="cc-client-picker" onchange="window.__EDDU_CONCEITO_CLIENT=this.value;openSheet(\'conceitoMemoria\')">' +
      (arr(d.clients).length ? arr(d.clients).map(function (c) { return '<option value="' + esc(c.id) + '"' + (String(c.id) === String(selected) ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('')
        : '<option>Nenhuma cliente no cadastro ainda</option>') + '</select>';
    if (!selected) return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Transformação Capilar</div><div class="cc-title-serif">Linha do Tempo</div>' + picker +
      '<div class="cc-card"><b>Sem clientes no Neon nesta prévia.</b><p style="color:#5c4a33">Em produção, escolha a cliente e veja aura, antes/depois e guia reais.</p></div></div></div>';
    var bundle = clientBundle(selected);
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Memória do Fio — ' + esc(firstName(bundle.client && bundle.client.name)) + '</div>' + picker +
      auraCard(bundle) + alertsHtml(bundle) + transformationHtml(bundle) + checklistHtml(bundle) +
      '<button class="cc-btn-gold" onclick="openSheet(\'conceitoMarketing\')">📸 Gerar card da transformação</button>' +
      bottomBar(false) + '</div></div>';
  }
  function marketingView() {
    var d = data();
    var pair = arr(d.beforeAfterGallery).filter(function (g) { return (g.before_ref || g.before) && (g.after_ref || g.after); })[0];
    var caption = shareCaption('', pair && pair.title);
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Marketing nasce do atendimento</div>' +
      '<div class="cc-title-serif">Card da Transformação</div>' +
      '<p style="color:#5c4a33">Pronto na identidade dourada — quem publica é você, o app nunca posta sozinho.</p>' +
      (pair ? '<div class="cc-points" style="text-align:center"><div class="cc-serif" style="font-size:24px;color:#fff">ED &amp; DU</div><div class="cc-eyebrow">Terapia da Beleza</div>' +
        '<div class="cc-ba-grid"><div class="cc-ba-col"><img src="' + esc(pair.before_ref || pair.before) + '" alt="Antes"></div>' +
        '<div class="cc-ba-col"><img src="' + esc(pair.after_ref || pair.after) + '" alt="Depois"></div></div>' +
        '<p><b>Antes → Depois</b><br><small style="color:#cbb26a">' + esc(pair.title || 'Transformação registrada') + '</small></p></div>'
        : '<div class="cc-card"><b>Nenhum antes/depois com foto registrado ainda.</b><p style="color:#5c4a33">Ao concluir uma transformação e registrar as fotos, o card nasce aqui. Sem foto real, sem card inventado.</p></div>') +
      '<label>Legenda pronta</label><textarea id="cc-caption" rows="7" style="width:100%;box-sizing:border-box;border:1px solid #e6cf8f;border-radius:14px;padding:12px">' + esc(caption) + '</textarea>' +
      '<button class="cc-btn-gold" onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById(\'cc-caption\').value);window.toast&&window.toast(\'Legenda copiada 💛\')">Copiar legenda</button>' +
      '<button class="cc-btn-gold" onclick="openSheet(\'beforeAfterGallery\')">🌸 Abrir galeria antes/depois</button>' +
      '</div></div>';
  }

  /* Conceito É a home: monta cockpit/aura dentro das seções reais ao abrir. */
  var homeSignature = '';
  function mountHomes(force) {
    if (!document.getElementById) return;
    var pro = document.getElementById('professional');
    var cli = document.getElementById('client');
    if (!pro || !cli) return;
    var d = data();
    var signature = [arr(d.appointments).length, arr(d.clients).length, arr(d.commands).length,
      window.__EDDU_USER_ROLE || '', window.__EDDU_CLIENT_PREVIEW_ID || ''].join('|');
    if (!force && signature === homeSignature && pro.querySelector('.cc-cockpit')) return;
    homeSignature = signature;
    [['professional', 'cc-home-pro', cockpitView], ['client', 'cc-home-client', clientView]].forEach(function (cfg) {
      var section = document.getElementById(cfg[0]);
      var scroll = section && section.querySelector('.eddu-gold-scroll');
      if (!scroll) return;
      var top = scroll.querySelector('.eddu-gold-top');
      var topHtml = top ? top.outerHTML : '';
      section.classList.add(cfg[1]);
      scroll.innerHTML = topHtml + cfg[2]();
    });
  }
  window.EDDU_CONCEITO_HOME = mountHomes;

  function install() {
    mountHomes(false);
    if (!window.views || window.views.__edduConceitoInstalled) return;
    window.views.__edduConceitoInstalled = true;
    window.views.conceitoCockpit = cockpitView;
    window.views.conceitoCliente = clientView;
    window.views.conceitoMemoria = memoryView;
    window.views.conceitoMarketing = marketingView;
    var priorMore = window.views.more;
    if (typeof priorMore === 'function') window.views.more = function () {
      return '<div class="card" onclick="openSheet(\'conceitoCockpit\')" style="cursor:pointer;border:1.5px solid #d4af37"><b>🪷 Cockpit ED &amp; DU — conceito completo</b><p class="sub">Aura, memória do fio, agenda-rio, Orbe IA e dinheiro invisível</p></div>' + priorMore();
    };
    ['documents', 'appointments'].forEach(function (view) {
      var prior = window.views[view];
      if (typeof prior === 'function') window.views[view] = function () {
        return '<div class="card" onclick="openSheet(\'conceitoCliente\')" style="cursor:pointer;border:1.5px solid #d4af37"><b>✨ Minha Aura Capilar</b><p class="sub">Saúde do fio, guia vivo e memória da sua transformação</p></div>' + prior();
      };
    });
  }
  install();
  document.addEventListener('DOMContentLoaded', install);
  document.addEventListener('eddu-neon-ready', function () { mountHomes(true); });
  document.addEventListener('eddu-data-synced', function () { mountHomes(false); });
  setTimeout(install, 500); setTimeout(install, 2000);
  setTimeout(function () { mountHomes(false); }, 4000);
  setTimeout(function () { mountHomes(false); }, 9000);

  // Checklist vivo: grava no payload do guia no Neon (sem tabela nova).
  document.addEventListener('change', async function (event) {
    var box = event.target && event.target.closest && event.target.closest('[data-cc-check]');
    if (!box) return;
    var guideId = box.getAttribute('data-cc-guide'), itemId = box.getAttribute('data-cc-check');
    var bundle = clientBundle(window.__EDDU_CLIENT_PREVIEW_ID || window.__EDDU_CONCEITO_CLIENT || null);
    var guide = latestGuide(bundle);
    if (!guide || String(guide.id) !== String(guideId) || !window.EDDU_NEON_API) {
      if (window.toast) window.toast('Não consegui gravar no Neon agora — marcação não salva.');
      box.checked = !box.checked; return;
    }
    var payload = JSON.parse(JSON.stringify(guide.payload || {}));
    var state = checklistState(guide);
    payload.homeCareChecklist = payload.homeCareChecklist || {};
    var done = arr(payload.homeCareChecklist[state.week]);
    payload.homeCareChecklist[state.week] = box.checked ? Array.from(new Set(done.concat(itemId))) : done.filter(function (x) { return x !== itemId; });
    try {
      await window.EDDU_NEON_API.update('terms', guide.id, { payload: payload });
      guide.payload = payload;
      if (window.toast) window.toast(box.checked ? 'Cuidado registrado 💛' : 'Cuidado desmarcado.');
      if (window.openSheet) window.openSheet(window.__EDDU_USER_ROLE === 'client' ? 'conceitoCliente' : 'conceitoMemoria');
    } catch (e) {
      box.checked = !box.checked;
      if (window.toast) window.toast('Erro real ao gravar: ' + (e && e.message || e));
    }
  });
})();
