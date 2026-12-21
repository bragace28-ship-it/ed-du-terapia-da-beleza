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

  /* ---------- visual ---------- */
  var style = document.createElement('style');
  style.textContent =
    '.cc-wrap{box-sizing:border-box;max-width:100%;overflow-x:hidden}' +
    '.cc-ivory{background:linear-gradient(160deg,#fffaf0,#f7ecd4);border:1.5px solid #d4af37;border-radius:22px;padding:18px;color:#2a1245;box-sizing:border-box}' +
    '.cc-dark{background:radial-gradient(120% 100% at 50% 0%,#3b1a63,#1d0b36 70%);border:1.5px solid #d4af37;border-radius:22px;padding:18px;color:#fdf3c4;box-sizing:border-box}' +
    '.cc-aura{width:132px;height:132px;border-radius:50%;margin:8px auto;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle,#fffdf6 58%,transparent 59%);text-align:center}' +
    '.cc-gold{color:#b8912a;font-weight:800}.cc-dark .cc-gold{color:#f3d27a}' +
    '.cc-row{display:flex;gap:10px;flex-wrap:wrap}.cc-row>*{flex:1 1 140px;min-width:0}' +
    '.cc-kpi{background:rgba(255,255,255,.08);border:1px solid rgba(212,175,55,.55);border-radius:16px;padding:12px}' +
    '.cc-ivory .cc-kpi{background:#fff;border-color:#e3cf8f}' +
    '.cc-kpi b{font-size:20px;display:block}.cc-kpi small{opacity:.8}' +
    '.cc-orb{width:92px;height:92px;border-radius:50%;margin:10px auto;border:2px solid #d4af37;background:radial-gradient(circle at 35% 30%,#fff3c4,#d4af37 45%,#6b21a8 100%);box-shadow:0 0 34px rgba(212,175,55,.65);display:flex;align-items:center;justify-content:center;font-size:30px;cursor:pointer;color:#2a1245}' +
    '.cc-time{border-left:3px solid #d4af37;padding:8px 0 8px 14px;margin-left:6px;position:relative}' +
    '.cc-time:before{content:"";position:absolute;left:-8px;top:14px;width:13px;height:13px;border-radius:50%;background:#d4af37}' +
    '.cc-check{display:flex;gap:10px;align-items:flex-start;background:#fff;border:1px solid #e3cf8f;border-radius:14px;padding:12px;margin:8px 0;color:#2a1245}' +
    '.cc-bar{height:12px;border-radius:99px;background:rgba(120,90,20,.18);overflow:hidden}.cc-bar i{display:block;height:100%;background:linear-gradient(90deg,#d4af37,#f3d27a)}' +
    '.cc-ba{position:relative;border-radius:18px;overflow:hidden;border:1.5px solid #d4af37}.cc-ba img{display:block;width:100%}.cc-ba input{width:100%}';
  document.head.appendChild(style);

  function auraHtml(bundle) {
    var guide = latestGuide(bundle);
    var aura = computeAura({ anamneses: bundle.anamneses, appointments: bundle.appointments, commands: bundle.commands,
      checklistDone: guide ? checklistState(guide).done : [] });
    if (aura.forming) return '<div class="cc-aura" style="border:3px dashed #d4af37"><b style="font-size:17px">Aura em<br>formação</b></div>' +
      '<p class="sub" style="text-align:center">Falta: ' + esc(aura.missing.join(' e ')) + '. Sem dado real, sem porcentagem inventada.</p>';
    var deg = Math.round(aura.percent * 3.6);
    return '<div class="cc-aura" style="border:3px solid #d4af37;background:conic-gradient(#d4af37 ' + deg + 'deg,rgba(212,175,55,.18) ' + deg + 'deg)">' +
      '<span style="background:#fffdf6;border-radius:50%;width:104px;height:104px;display:flex;flex-direction:column;align-items:center;justify-content:center">' +
      '<b style="font-size:30px;color:#2a1245">' + aura.percent + '%</b><small style="color:#6b21a8;font-weight:700">Aura Capilar</small></span></div>' +
      '<p style="text-align:center"><b>' + esc(aura.label) + '</b></p>' +
      aura.factors.map(function (f) { return '<div class="row"><span>' + esc(f.label) + '</span><b>' + (f.delta > 0 ? '+' : '') + f.delta + '</b></div>'; }).join('');
  }
  function alertsHtml(bundle) {
    return predictiveAlerts(bundle).map(function (a) {
      var color = a.level === 'alto' ? '#b91c1c' : a.level === 'medio' ? '#b45309' : a.level === 'ok' ? '#15803d' : '#6b21a8';
      return '<div class="card" style="border-left:5px solid ' + color + '"><b style="color:' + color + '">' +
        (a.level === 'ok' ? '✓ Memória do fio' : '⚠ Memória do fio') + '</b><p class="sub">' + esc(a.text) + '</p>' +
        '<small>Regra transparente do salão — não é diagnóstico médico; a avaliação presencial manda.</small></div>';
    }).join('');
  }
  function checklistHtml(bundle) {
    var guide = latestGuide(bundle);
    if (!guide) return '<div class="card"><b>Guia home care ainda não gerado.</b><p class="sub">Quando o salão gerar seu guia, ele vira checklist vivo aqui.</p></div>';
    var items = checklistFromGuide(guide), state = checklistState(guide);
    var doneCount = items.filter(function (i) { return state.done.indexOf(i.id) >= 0; }).length;
    var pct = items.length ? Math.round(doneCount / items.length * 100) : 0;
    return '<h3>✦ Guia home care vivo</h3><p class="sub">Semana de ' + esc(fmtDay(state.week)) + ' · ' + doneCount + '/' + items.length + ' cuidados</p>' +
      '<div class="cc-bar"><i style="width:' + pct + '%"></i></div>' +
      items.map(function (i) {
        var done = state.done.indexOf(i.id) >= 0;
        return '<label class="cc-check"><input type="checkbox" data-cc-check="' + esc(i.id) + '" data-cc-guide="' + esc(guide.id || '') + '"' + (done ? ' checked' : '') + '>' +
          '<span><b>' + esc(i.name) + '</b>' + (i.how ? '<br><small>' + esc(i.how) + '</small>' : '') + '</span></label>';
      }).join('') + '<p class="sub">Lembrete gentil: pouco e certo vence muito e errado. Na dúvida, chama o salão no WhatsApp.</p>';
  }
  function memoryHtml(bundle) {
    var events = hairMemory(bundle);
    var pair = arr(bundle.gallery).filter(function (g) { return (g.before_ref || g.before) && (g.after_ref || g.after); })[0];
    var slider = pair ? '<h3>Antes / depois</h3><div class="cc-ba"><img src="' + esc(pair.after_ref || pair.after) + '" alt="Depois">' +
      '<img src="' + esc(pair.before_ref || pair.before) + '" alt="Antes" style="position:absolute;inset:0;height:100%;object-fit:cover;clip-path:inset(0 50% 0 0)" id="cc-ba-before"></div>' +
      '<input type="range" min="0" max="100" value="50" aria-label="Deslizar antes e depois" oninput="document.getElementById(\'cc-ba-before\').style.clipPath=\'inset(0 \'+(100-this.value)+\'% 0 0)\'">' : '';
    return slider + '<h3>🌸 Memória do fio</h3>' + (events.length ? events.map(function (e) {
      return '<div class="cc-time"><small>' + esc(fmtDay(e.at)) + ' · ' + esc(e.kind) + '</small><br><b>' + esc(e.title) + '</b>' +
        (e.detail ? '<br><small>' + esc(e.detail) + '</small>' : '') + '</div>';
    }).join('') : '<div class="card"><b>Nenhum registro ainda.</b><p class="sub">Anamnese, atendimentos e fotos reais aparecem aqui — nada fictício.</p></div>');
  }
  function nextAppointment(bundle) {
    var now = Date.now();
    return arr(bundle.appointments).filter(function (a) { return new Date(a.starts_at || a.date) >= now && !/cancel/i.test(String(a.status || '')); })
      .sort(function (a, b) { return new Date(a.starts_at || a.date) - new Date(b.starts_at || b.date); })[0] || null;
  }

  /* ---------- telas ---------- */
  function clientView() {
    var bundle = clientBundle(window.__EDDU_CLIENT_PREVIEW_ID || null);
    var name = firstName(bundle.client && bundle.client.name) || 'você';
    var next = nextAppointment(bundle);
    var hour = new Date().getHours(), greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
    return '<div class="cc-wrap"><h2>' + greet + ', ' + esc(name) + ' ✨</h2><p class="sub">Seu ritual de beleza começa agora.</p>' +
      '<div class="cc-ivory">' + auraHtml(bundle) + '</div>' + alertsHtml(bundle) +
      '<div class="cc-row" style="margin-top:12px"><div class="cc-kpi"><small>Próximo ritual</small><b>' +
      (next ? esc(fmtDay(next.starts_at || next.date)) + ' ' + esc(fmtTime(next.starts_at || next.date)) : 'A agendar') + '</b><small>' +
      (next ? esc(arr(next.services).map(function (s) { return s.name || s; }).join(', ') || next.service || '') : 'Chama a gente e avaliamos sua agenda') + '</small></div>' +
      '<div class="cc-kpi"><small>Lótus fidelidade</small><b>' + (bundle.points == null ? '—' : num(bundle.points).toLocaleString('pt-BR') + ' pontos') + '</b><small>1.000 pontos = R$ 100,00</small></div></div>' +
      checklistHtml(bundle) + memoryHtml(bundle) +
      '<button class="btn primary full" onclick="openSheet(\'clientAssistant\')">💬 Falar com minha assistente</button>' +
      '<button class="btn full" onclick="openSheet(\'documents\')">📄 Meus documentos e guia</button></div>';
  }
  function cockpitView() {
    var d = data(), today = dayKey(new Date());
    var todays = arr(d.appointments).filter(function (a) { return dayKey(a.starts_at || a.date) === today && !/cancel/i.test(String(a.status || '')); })
      .sort(function (a, b) { return new Date(a.starts_at || a.date) - new Date(b.starts_at || b.date); });
    var profs = arr(d.professionals);
    var clientName = function (id) { var c = arr(d.clients).filter(function (x) { return String(x.id) === String(id); })[0]; return c ? c.name : 'Cliente'; };
    var profName = function (id) { var p = profs.filter(function (x) { return String(x.id) === String(id); })[0]; return p ? p.name : ''; };
    var slots = suggestedSlots(d.appointments, d.services);
    var moneyDay = dayMoney({ payments: d.payments, commands: d.commands, goal: window.state && window.state.dailyGoal });
    var pendingApprovals = arr(d.appointments).filter(function (a) { return /requested|pendent|aguardando/i.test(String(a.status || '')); }).length;
    return '<div class="cc-wrap"><h2>🪷 Cockpit ED &amp; DU</h2><p class="sub">O salão inteiro pulsando numa tela só — números reais do Neon ou zero honesto.</p>' +
      '<div class="cc-dark"><div class="cc-orb" role="button" aria-label="Orbe IA" onclick="openSheet(\'assistant\')">✦</div>' +
      '<p style="text-align:center"><b class="cc-gold">Orbe IA</b><br><small>Toque para abrir as áreas · segure o botão da IA para falar · nada grava sem sua revisão</small></p>' +
      '<div class="cc-row"><div class="cc-kpi"><small>Recebido hoje</small><b>' + money(moneyDay.received) + '</b></div>' +
      '<div class="cc-kpi"><small>Comandas abertas</small><b>' + moneyDay.openCommands + ' · ' + money(moneyDay.pending) + '</b></div>' +
      '<div class="cc-kpi"><small>Meta do dia</small><b>' + (moneyDay.goal ? money(moneyDay.goal) + ' (' + moneyDay.goalPct + '%)' : 'Não definida') + '</b></div></div>' +
      (moneyDay.goal ? '<div class="cc-bar" style="margin-top:10px"><i style="width:' + moneyDay.goalPct + '%"></i></div>' : '<p class="sub" style="color:#f3d27a">Sem meta inventada: defina a meta para o termômetro de ouro acender.</p>') + '</div>' +
      '<h3>🌊 Agenda-rio de hoje</h3>' + (todays.length ? todays.map(function (a) {
        return '<div class="cc-time"><small>' + esc(fmtTime(a.starts_at || a.date)) + (a.ends_at ? '–' + esc(fmtTime(a.ends_at)) : '') + ' · ' + esc(profName(a.professional_id)) + '</small><br><b>' + esc(clientName(a.client_id)) + '</b>' +
          '<br><small>' + esc(arr(a.services).map(function (s) { return s.name || s; }).join(', ') || a.service || a.status || '') + '</small> ' +
          '<button class="btn" onclick="window.__EDDU_CONCEITO_CLIENT=\'' + esc(a.client_id || '') + '\';openSheet(\'conceitoMemoria\')">Memória do fio</button></div>';
      }).join('') : '<div class="card"><b>Nenhum atendimento hoje no Neon.</b><p class="sub">Quando houver agenda real, o rio aparece aqui com os dois profissionais e os descansos.</p></div>') +
      '<h3>✨ Encaixes que a agenda permite</h3>' + (slots.length ? slots.map(function (s) {
        return '<div class="card"><b>' + esc(fmtTime(s.from)) + '–' + esc(fmtTime(s.to)) + '</b> · ' + s.minutes + ' min livres (descanso respeitado)' +
          (s.service ? '<p class="sub">Cabe: ' + esc(s.service) + ' · potencial ' + money(s.value) + ' (preço real do cadastro)</p>' : '<p class="sub">Nenhum serviço do cadastro cabe nesse buraco.</p>') + '</div>';
      }).join('') : '<div class="card"><b>Nenhum encaixe calculado.</b><p class="sub">Encaixe só aparece com buraco real entre atendimentos de hoje.</p></div>') +
      '<div class="cc-row"><button class="btn primary" onclick="openSheet(\'agendaAprovacoes\')">📲 Aprovações WhatsApp' + (pendingApprovals ? ' (' + pendingApprovals + ')' : '') + '</button>' +
      '<button class="btn" onclick="openSheet(\'conceitoMemoria\')">🌸 Memória do fio</button></div>' +
      '<div class="cc-row"><button class="btn" onclick="openSheet(\'conceitoMarketing\')">📸 Marketing do atendimento</button>' +
      '<button class="btn" onclick="openSheet(\'finance\')">💰 Dinheiro invisível</button></div></div>';
  }
  function memoryView() {
    var d = data();
    var selected = window.__EDDU_CONCEITO_CLIENT || (arr(d.clients)[0] && d.clients[0].id) || null;
    var picker = '<label>Cliente</label><select id="cc-client-picker" onchange="window.__EDDU_CONCEITO_CLIENT=this.value;openSheet(\'conceitoMemoria\')">' +
      (arr(d.clients).length ? arr(d.clients).map(function (c) { return '<option value="' + esc(c.id) + '"' + (String(c.id) === String(selected) ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('')
        : '<option>Nenhuma cliente no cadastro ainda</option>') + '</select>';
    if (!selected) return '<div class="cc-wrap"><h2>🌸 Memória do fio</h2>' + picker + '<div class="card"><b>Sem clientes no Neon nesta prévia.</b><p class="sub">Em produção, escolha a cliente e veja aura, linha do tempo e alertas reais.</p></div></div>';
    var bundle = clientBundle(selected);
    return '<div class="cc-wrap"><h2>🌸 Memória do fio — ' + esc(firstName(bundle.client && bundle.client.name)) + '</h2>' + picker +
      '<div class="cc-ivory" style="margin-top:12px">' + auraHtml(bundle) + '</div>' + alertsHtml(bundle) +
      checklistHtml(bundle) + memoryHtml(bundle) +
      '<button class="btn full" onclick="openSheet(\'conceitoMarketing\')">📸 Gerar card da transformação</button></div>';
  }
  function marketingView() {
    var d = data();
    var pair = arr(d.beforeAfterGallery).filter(function (g) { return (g.before_ref || g.before) && (g.after_ref || g.after); })[0];
    var caption = shareCaption('', pair && pair.title);
    return '<div class="cc-wrap"><h2>📸 Marketing nasce do atendimento</h2><p class="sub">Card pronto na identidade dourada — quem publica é você, o app nunca posta sozinho.</p>' +
      (pair ? '<div class="cc-dark" style="text-align:center"><b class="cc-gold" style="font-size:22px">ED &amp; DU</b><br><small>TERAPIA DA BELEZA</small>' +
        '<div class="cc-row" style="margin-top:12px"><img src="' + esc(pair.before_ref || pair.before) + '" alt="Antes" style="width:100%;border-radius:14px"><img src="' + esc(pair.after_ref || pair.after) + '" alt="Depois" style="width:100%;border-radius:14px"></div>' +
        '<p><b>Antes → Depois</b><br><small>' + esc(pair.title || 'Transformação registrada') + '</small></p></div>'
        : '<div class="card"><b>Nenhum antes/depois com foto registrado ainda.</b><p class="sub">Ao concluir uma transformação e registrar as fotos, o card nasce aqui. Sem foto real, sem card inventado.</p></div>') +
      '<label>Legenda pronta</label><textarea id="cc-caption" rows="7" style="width:100%">' + esc(caption) + '</textarea>' +
      '<button class="btn primary full" onclick="navigator.clipboard&&navigator.clipboard.writeText(document.getElementById(\'cc-caption\').value);window.toast&&window.toast(\'Legenda copiada 💛\')">Copiar legenda</button>' +
      '<button class="btn full" onclick="openSheet(\'beforeAfterGallery\')">🌸 Abrir galeria antes/depois</button></div>';
  }

  function install() {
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
  setTimeout(install, 500); setTimeout(install, 2000);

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
