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
  /* Papéis reais (neon-auth-client/session): cliente real nunca vê cockpit
     nem botão Profissional; staff vê "ver como cliente"; Entrar só deslogado. */
  function userRole() { return String(window.__EDDU_USER_ROLE || '').toLowerCase(); }
  function isRealClient() { var r = userRole(); return r === 'client' || r === 'cliente' || r.indexOf('client_') === 0; }
  function isStaff() { return ['admin', 'owner', 'super_admin', 'administrator', 'professional', 'manager', 'receptionist', 'finance'].indexOf(userRole()) >= 0; }
  function isAdmin() { return ['admin', 'owner', 'super_admin', 'administrator'].indexOf(userRole()) >= 0; }
  function isLoggedIn() { return !!userRole() || window.__EDDU_NEON_SESSION === true; }
  function selectedClientId() {
    if (isRealClient()) {
      var cd = window.__EDDU_CLIENT_DATA || {};
      return (cd.client && cd.client.id) || (window.__EDDU_CLIENT_PROFILE && window.__EDDU_CLIENT_PROFILE.id) || null;
    }
    var id = window.__EDDU_CONCEITO_CLIENT || window.__EDDU_CLIENT_PREVIEW_ID || null;
    var clients = arr(data().clients);
    if (id && (!clients.length || clients.some(function (c) { return String(c.id) === String(id); }))) return id;
    return clients.length ? clients[0].id : null;
  }
  function rememberSelectedClient() {
    var id = selectedClientId();
    if (id && !isRealClient()) window.__EDDU_CONCEITO_CLIENT = id;
    return id;
  }

  /* ---------- lógica pura (testável) ---------- */
  // Aura: só existe % com anamnese + sessões reais. Regra transparente.
  function computeAura(input) {
    input = input || {};
    if (input.questionnaire || input.professional) return computeAuraDiagnostic(input);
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

  /* ---------- Aura diagnóstica: catálogo + tabela de pesos (21/12) ----------
     Pesos por CATEGORIA de produto/ativo (estimativa transparente do salão,
     editável pelo profissional no questionário) — nunca composição inventada
     de marca específica. 100% = fio íntegro; dano reduz, terapia recupera. */
  var AURA_SHAMPOOS = [
    { group: 'Mercado / farmácia', brands: ['Elseve (L\u2019Oréal Paris)','Pantene','Seda','Dove','TRESemmé','Salon Line','Novex (Embelleze)','Niely','Skala','Haskell','Bio Extratus','Monange','Neutrox','Outra marca de mercado'] },
    { group: 'Profissional / salão', brands: ['Wella Professionals','L\u2019Oréal Professionnel','Kérastase','Truss','Braé','Senscience','Joico','Redken','Schwarzkopf Professional','Keune','Outra marca profissional'] },
    { group: 'Especial / natural', brands: ['Low-poo / sem sulfato (qualquer marca)','Co-wash','Shampoo sólido / natural','Não sei / não uso shampoo'] }
  ];
  var AURA_WEIGHTS = [
    { id:'shampoo_sulfato', label:'Shampoo com sulfato forte (SLS/SLES) uso contínuo', weight:-8, note:'detergente forte remove lipídios do fio' },
    { id:'shampoo_comum', label:'Shampoo comum de mercado (categoria estimativa)', weight:-6, note:'peso por categoria, sem composição da marca' },
    { id:'shampoo_profissional', label:'Shampoo profissional/de salão (categoria estimativa)', weight:-3, note:'formulação mais suave, ainda é detergente' },
    { id:'shampoo_lowpoo', label:'Low-poo / sem sulfato', weight:-1, note:'limpeza suave' },
    { id:'petrolato', label:'Petrolato / parafina / óleo mineral contínuo', weight:-5, note:'filme que acumula e mascara ressecamento' },
    { id:'silicone', label:'Silicone insolúvel contínuo (dimethicone etc.)', weight:-4, note:'acúmulo, exige limpeza forte depois' },
    { id:'acidificante', label:'Acidificante/ácido de uso contínuo em casa', weight:-7, note:'ácido acumula no fio com uso repetido' },
    { id:'progressiva_casa', label:'Progressiva/selagem feita em casa', weight:-16, note:'categoria generalizada; nome informado ajuda a estimar' },
    { id:'formol', label:'Produto com formol/derivados', weight:-20, note:'dano alto + risco à saúde' },
    { id:'descoloracao', label:'Descoloração/mechas no histórico recente', weight:-14, note:'perda de massa e resistência' },
    { id:'coloracao', label:'Coloração permanente frequente', weight:-8, note:'amônia/peróxido repetidos' },
    { id:'hene_guanidina', label:'Henê / guanidina / hidróxido', weight:-18, note:'incompatível com várias químicas' },
    { id:'calor', label:'Chapinha/secador quente frequente sem proteção', weight:-7, note:'dano térmico acumulado' },
    { id:'lavagem_diaria', label:'Lava todo dia', weight:-4, note:'remoção diária da proteção natural' },
    { id:'mar_piscina', label:'Mar/piscina frequente sem proteção', weight:-5, note:'sal/cloro/sol' },
    { id:'terapia_sessao', label:'Sessão de terapia/reconstrução no salão', weight:5, note:'recupera massa e resistência (por sessão, teto +25)' },
    { id:'coloracao_tratamento', label:'Coloração com tratamento no salão', weight:2, note:'química controlada + reposição' },
    { id:'home_care_guia', label:'Segue o guia home care do salão', weight:4, note:'cuidado certo em casa' }
  ];
  function weightOf(id){ var w=AURA_WEIGHTS.filter(function(x){return x.id===id;})[0]; return w?w.weight:0; }
  function freqFactor(perWeek){ var n=num(perWeek); if(n<=0)return 0; if(n<1)return .3; if(n<=1)return .6; if(n<=3)return 1; if(n<=6)return 1.25; return 1.5; }
  function computeAuraDiagnostic(input){
    input=input||{}; var q=input.questionnaire||null, pro=input.professional||{};
    var appointments=arr(input.appointments);
    var proAnswered=!!(pro.resistance||pro.porosity||pro.elasticity||pro.strandTest||pro.incompatible||pro.texture||pro.scalp);
    /* Aura vazia/incompleta NÃO ganha %: mínimo é shampoo + frequência de
       lavagem respondidos (ou análise do profissional preenchida). */
    if(!proAnswered && (!q || !String(q.shampooBrand||'').trim() || q.washFrequency==null || String(q.washFrequency).trim()===''))
      return {forming:true,percent:null,missing:['investigação da Aura por cards (shampoo + lavagem)'],factors:[],estimate:true,stage:'formacao',topFactors:[]};
    q=q||{};
    var score=100, factors=[{id:'base',label:'Fio íntegro (referência 100%)',delta:100}];
    var add=function(id,delta,label){ delta=Math.round(delta); if(delta){score+=delta; factors.push({id:id,label:label||id,delta:delta,estimate:true});} };
    var wlabel=function(id){var w=AURA_WEIGHTS.filter(function(x){return x.id===id;})[0];return w?w.label:id;};
    if(q){
      var wash=q.washFrequency==null||q.washFrequency===''?0:num(q.washFrequency), ff=freqFactor(wash);
      var brand=String(q.shampooBrand||'');
      var sid=/low-poo|co-wash|sólido|natural/i.test(brand)||q.shampooType==='lowpoo'?'shampoo_lowpoo'
        :/wella|professionnel|kérastase|truss|braé|senscience|joico|redken|schwarzkopf|keune|profissional/i.test(brand)?'shampoo_profissional'
        :(brand&&!/não sei/i.test(brand))?'shampoo_comum':null;
      if(sid) add(sid, weightOf(sid)*ff, 'Shampoo: '+brand+(q.shampooLine?' — '+q.shampooLine:'')+' · '+wash+'x/semana (composição estimada × frequência)');
      if(q.sulfate) add('shampoo_sulfato', weightOf('shampoo_sulfato')*ff*.6, 'Sulfato forte SLS/SLES · '+wash+'x/semana');
      if(wash>=7||q.washDaily) add('lavagem_diaria', weightOf('lavagem_diaria'));
      // rotina: condicionador/máscara/leave-in/óleo
      var mask=num(q.maskFrequency); if(mask>=1) add('mascara', Math.min(4,2+mask), 'Máscara de tratamento '+mask+'x/semana');
      if(q.leaveIn) add('leavein', 2, 'Leave-in/proteção no dia a dia');
      if(q.oilDaily) add('oleo_diario', q.oilType==='petrolato'?-3:-1, 'Óleo finalizador diário'+(q.oilType==='petrolato'?' (base petrolato)':''));
      if(q.petrolatum) add('petrolato', weightOf('petrolato')*freqFactor(num(q.petrolatumFrequency)||3));
      if(q.silicone) add('silicone', weightOf('silicone')*freqFactor(num(q.siliconeFrequency)||3));
      var acidF=q.acidifierFrequency!=null?num(q.acidifierFrequency):(q.acidifier?3:0);
      if(acidF>0) add('acidificante', weightOf('acidificante')*freqFactor(acidF), 'Acidificante/ácido em casa · '+acidF+'x/semana (acumula no fio)');
      var heatF=q.heatFrequency!=null?num(q.heatFrequency):(q.heat?3:0);
      if(heatF>0) add('calor', weightOf('calor')*freqFactor(heatF)*(q.heatProtect?.5:1),
        'Calor (chapinha/secador) '+heatF+'x/semana'+(q.heatProtect?' com proteção térmica':' sem proteção'));
      var seaF=q.seaPoolFrequency!=null?num(q.seaPoolFrequency):(q.seaPool?2:0);
      if(seaF>0) add('mar_piscina', weightOf('mar_piscina')*freqFactor(seaF)*(q.seaPoolProtect?.5:1),
        'Mar/piscina/sol '+seaF+'x/semana'+(q.seaPoolProtect?' com proteção':' sem proteção'));
      // químicas: frequência/recência pesam
      var bleachN=q.bleachSessions!=null?num(q.bleachSessions):(q.bleach?1:0);
      if(bleachN>0) add('descoloracao', weightOf('descoloracao')*(bleachN>=3?1.4:bleachN===2?1.2:1), 'Descoloração/mechas ('+bleachN+' sessão(ões) no histórico)');
      var colorF=q.colorFrequency!=null?num(q.colorFrequency):(q.permanentColor?1:0);
      if(colorF>0) add('coloracao', weightOf('coloracao')*(colorF>=2?1.3:1), 'Coloração permanente '+(colorF>=2?'frequente':'regular'));
      var hsF=q.homeStraighteningFrequency!=null?num(q.homeStraighteningFrequency):(q.homeStraightening?1:0);
      if(hsF>0) add('progressiva_casa', weightOf('progressiva_casa')*(hsF>=3?1.3:1),
        'Progressiva em casa'+(q.homeStraighteningName?': '+q.homeStraighteningName+' (estimativa por categoria)':'')+' · '+hsF+'x no período');
      if(q.formaldehyde) add('formol', weightOf('formol'));
      if(q.hene) add('hene_guanidina', weightOf('hene_guanidina'));
      if(q.followsGuide) add('home_care_guia', weightOf('home_care_guia'));
    }
    // análise físico-química do profissional -> resultado final
    var proDone=proAnswered;
    if(pro.resistance==='baixa') add('pro_resistencia',-10,'Análise do profissional: resistência baixa');
    if(pro.resistance==='media') add('pro_resistencia',-4,'Análise do profissional: resistência média');
    if(pro.elasticity==='baixa') add('pro_elasticidade',-12,'Teste de elasticidade: fio estica e não volta / quebra');
    if(pro.elasticity==='media') add('pro_elasticidade',-5,'Teste de elasticidade: retorno lento');
    if(pro.elasticity==='alta') add('pro_elasticidade',3,'Teste de elasticidade: estica e volta (córtex íntegro)');
    if(pro.porosity==='alta') add('pro_porosidade',-8,'Análise do profissional: porosidade alta (cutícula aberta)');
    if(pro.porosity==='media') add('pro_porosidade',-3,'Análise do profissional: porosidade média');
    if(pro.texture==='fina') add('pro_textura',-3,'Textura fina: fio mais vulnerável a química/calor');
    if(pro.scalp==='sensivel') add('pro_couro',-4,'Couro cabeludo sensível/irritado');
    if(pro.scalp==='oleoso') add('pro_couro',-2,'Couro cabeludo oleoso (lavagem mais frequente)');
    if(pro.strandTest==='reprovado') add('pro_mecha',-15,'Teste de mecha reprovado: química suspensa até recuperar');
    if(pro.strandTest==='aprovado') add('pro_mecha',3,'Teste de mecha aprovado');
    if(pro.incompatible) add('pro_incompativel',-12,'Química incompatível no histórico: '+pro.incompatible);
    var done=appointments.filter(function(a){return /conclu|done|completed|finaliz/i.test(String(a.status||''))||new Date(a.starts_at||a.date)<new Date();});
    var therapies=done.filter(function(a){return THERAPY.test(JSON.stringify(a.services||a.service||''));}).length;
    if(therapies) add('terapia_sessao', Math.min(25,therapies*5), therapies+' sessão(ões) de terapia/reconstrução');
    var colorTreat=done.filter(function(a){var t=JSON.stringify(a.services||a.service||'');return /colora/i.test(t)&&THERAPY.test(t);}).length;
    if(colorTreat) add('coloracao_tratamento', colorTreat*2, colorTreat+' coloração(ões) com tratamento');
    var checks=arr(input.checklistDone).length;
    if(checks) add('checklist', Math.min(8,checks*2), 'Home care cumprido ('+checks+')');
    // pesos editados pelo profissional substituem o delta do fator (por id)
    var overrides=(q&&q.weightOverrides)||pro.weightOverrides;
    if(overrides) Object.keys(overrides).forEach(function(id){
      var f=factors.filter(function(x){return x.id===id;})[0];
      if(f){ score+=num(overrides[id])-f.delta; f.delta=num(overrides[id]); f.label+=' (peso ajustado pelo profissional)'; }
    });
    score=Math.max(5,Math.min(98,Math.round(score)));
    var top=factors.filter(function(f){return f.id!=='base';}).slice().sort(function(a,b){return Math.abs(b.delta)-Math.abs(a.delta);}).slice(0,4);
    return {forming:false,percent:score,missing:[],factors:factors,topFactors:top,estimate:true,
      stage:proDone?'final':'parcial',
      label:score>=85?'Excelente':score>=70?'Forte':score>=50?'Em recuperação':'Precisa de terapia'};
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

  var AURA_STEPS=[
    {id:'shampoo',title:'Seu shampoo',hint:'Marca e linha importam: a composição muda de linha pra linha.'},
    {id:'lavagem',title:'Lavagem',hint:'Frequência multiplica o efeito da composição.'},
    {id:'rotina',title:'Sua rotina em casa',hint:'Condicionador, máscara, leave-in e óleo.'},
    {id:'acumulo',title:'O que acumula no fio',hint:'Petrolato, silicone e ácido de uso contínuo.'},
    {id:'calor',title:'Calor',hint:'Chapinha e secador: frequência e proteção.'},
    {id:'quimicas',title:'Químicas de cor',hint:'Coloração e descoloração no seu histórico.'},
    {id:'alisamento',title:'Alisamento em casa',hint:'Progressiva, formol, henê/guanidina.'},
    {id:'ambiente',title:'Mar, piscina e sol',hint:'E se você segue o guia do salão.'}
  ];
  /* Respostas mínimas por card: Continuar só avança com o card respondido
     (checkbox desmarcado é resposta "não"; select vazio não é resposta). */
  var AURA_REQUIRED = [
    [{ field: 'shampooBrand', label: 'qual shampoo você usa' }],
    [{ field: 'washFrequency', label: 'quantas vezes lava por semana' }],
    [{ field: 'maskFrequency', label: 'frequência da máscara em casa' }],
    [{ field: 'acidifierFrequency', label: 'frequência do acidificante/ácido' }],
    [{ field: 'heatFrequency', label: 'frequência de chapinha/secador' }],
    [{ field: 'bleachSessions', label: 'descoloração/mechas no histórico' }, { field: 'colorFrequency', label: 'frequência da coloração' }],
    [{ field: 'homeStraighteningFrequency', label: 'progressiva/selagem em casa' }],
    [{ field: 'seaPoolFrequency', label: 'frequência de mar/piscina/sol' }]
  ];
  function auraStepMissing(d, step) {
    return arr(AURA_REQUIRED[step]).filter(function (r) {
      return !d || d[r.field] == null || String(d[r.field]).trim() === '';
    });
  }
  function auraMissingSteps(d) {
    var out = [];
    AURA_STEPS.forEach(function (_, i) { if (auraStepMissing(d, i).length) out.push(i); });
    return out;
  }
  window.EDDU_CONCEITO = { computeAura: computeAura, predictiveAlerts: predictiveAlerts, hairMemory: hairMemory,
    checklistFromGuide: checklistFromGuide, suggestedSlots: suggestedSlots, dayMoney: dayMoney, shareCaption: shareCaption,
    computeAuraDiagnostic: computeAuraDiagnostic, AURA_SHAMPOOS: AURA_SHAMPOOS, AURA_WEIGHTS: AURA_WEIGHTS, shouldAutoSync: shouldAutoSync, freqFactor: freqFactor, AURA_STEPS: AURA_STEPS,
    auraStepMissing: auraStepMissing, auraMissingSteps: auraMissingSteps, isRealClient: isRealClient, isStaff: isStaff, isAdmin: isAdmin, isLoggedIn: isLoggedIn, selectedClientId: selectedClientId, rolebarHtml: rolebar };

  var AUTO_SYNC_MS = 10 * 60 * 1000;
  function shouldAutoSync(lastAt, now) { now = now || Date.now(); return !lastAt || (now - lastAt) >= AUTO_SYNC_MS; }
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
  /* Bundle do contexto certo: cliente real = só os dados dela; staff =
     cliente selecionada em __EDDU_CONCEITO_CLIENT (não a primeira da lista). */
  function currentBundle() {
    return isRealClient() ? clientBundle(null) : clientBundle(rememberSelectedClient());
  }
  function clientHomeBundle() {
    var previewId = window.__EDDU_CLIENT_PREVIEW_ID || null;
    if (previewId && !isRealClient()) window.__EDDU_CONCEITO_CLIENT = previewId;
    return isRealClient() ? clientBundle(null) : clientBundle(previewId || rememberSelectedClient());
  }
  function clientPickerHtml(view) {
    var d = data(), selected = rememberSelectedClient();
    return '<label>Cliente</label><select id="cc-client-picker-' + esc(view) + '" onchange="window.EDDU_CONCEITO_SELECT_CLIENT(this.value,\'' + esc(view) + '\')">' +
      (arr(d.clients).length ? arr(d.clients).map(function (c) { return '<option value="' + esc(c.id) + '"' + (String(c.id) === String(selected) ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('')
        : '<option value="">Nenhuma cliente no cadastro ainda</option>') + '</select>';
  }
  window.EDDU_CONCEITO_SELECT_CLIENT = function (id, view) {
    window.__EDDU_CONCEITO_CLIENT = id || null;
    if (view && window.openSheet) window.openSheet(view);
  };
  function auraQuestionnaire(bundle) {
    var doc = arr(bundle.documents).filter(function (d) { var p = d.payload || {}; return (p.kind || d.kind) === 'aura_questionnaire'; })
      .sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); })[0];
    return doc ? { doc: doc, answers: (doc.payload || {}).answers || {}, professional: (doc.payload || {}).professional || {} } : null;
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
  /* Precisão (21/12, refazer): escala compacta da tela do celular na imagem
     conceito — fontes pequenas, full-bleed, sem moldura creme. */
  style.textContent =
    '.cc-wrap{box-sizing:border-box;max-width:100%;min-height:100%;overflow-x:hidden;font-family:-apple-system,"Segoe UI",Arial,Helvetica,sans-serif;font-size:13px;line-height:1.35}' +
    '.cc-wrap *{box-sizing:border-box}' +
    '.cc-serif{font-family:' + SERIF + '}' +
    /* homes full-bleed: mata aspect-ratio/moldura da arte antiga */
    '#professional.cc-home-pro,#client.cc-home-client{height:100dvh!important;aspect-ratio:auto!important;overflow:hidden!important;background:#160826!important}' +
    '#professional.cc-home-pro.active,#client.cc-home-client.active{position:fixed!important;inset:0!important;z-index:40;width:100%!important}' +
    '#client.cc-home-client{background:#fbf3df!important}' +
    '#professional.cc-home-pro .v21-stage,#client.cc-home-client .v21-stage,#professional.cc-home-pro #eddu-old-home,#client.cc-home-client #eddu-old-home{height:100%!important;width:100%!important;max-width:none!important;aspect-ratio:auto!important;padding:0!important;margin:0!important}' +
    '#professional.cc-home-pro #eddu-lotus-asset,#professional.cc-home-pro .eddu-identity-greeting,#client.cc-home-client .client-bottom-nav-v20,#client.cc-home-client .eddu-identity-points,#client.cc-home-client .v44-header-actions{display:none!important}' +
    'body:has(#client.cc-home-client.active) #eddu-client-assistant-fab{display:none!important}' +
    '#professional.cc-home-pro .eddu-gold-scroll,#client.cc-home-client .eddu-gold-scroll{height:100%;overflow-y:auto;padding:0!important;gap:0!important;scrollbar-width:none;background:none!important}' +
    '#professional.cc-home-pro .eddu-gold-scroll::-webkit-scrollbar,#client.cc-home-client .eddu-gold-scroll::-webkit-scrollbar{display:none}' +
    /* cliente marfim/creme compacto */
    '.cc-client{background:linear-gradient(175deg,#fffdf7,#fdf6e7 55%,#f9edd2);min-height:100%;padding:14px 16px 76px;color:#2a1245}' +
    '.cc-rolebar{display:flex;gap:6px;align-items:center;margin-bottom:10px}.cc-rolebar button{border:1px solid rgba(201,162,39,.55);background:rgba(255,255,255,.06);color:#e8c766;border-radius:999px;padding:4px 12px;font-size:10.5px;font-weight:700;cursor:pointer}.cc-rolebar button.on{background:linear-gradient(180deg,#f3d27a,#c9a227);color:#24103f}.cc-rolebar .cc-signin{margin-left:auto}' +
    '.cc-client .cc-rolebar button{background:#fffaf0;color:#8a6d1f}.cc-client .cc-rolebar button.on{background:linear-gradient(180deg,#f3d27a,#c9a227);color:#24103f}' +
    '.cc-hello{display:flex;align-items:center;gap:10px}.cc-hello img,.cc-avatar{width:38px;height:38px;border-radius:50%;object-fit:cover;border:1.5px solid #c9a227;background:radial-gradient(circle at 35% 30%,#fff3c4,#c9a227);display:flex;align-items:center;justify-content:center;font-size:16px;color:#2a1245;flex:none}' +
    '.cc-hello h2{font-family:' + SERIF + ';font-size:15.5px;margin:0;font-weight:600;color:#24103f}.cc-hello p{margin:1px 0 0;color:#8a7a5f;font-size:11px}' +
    '.cc-hello-icons{margin-left:auto;display:flex;gap:14px;color:#5c4a33}.cc-hello-icons svg{width:17px;height:17px}' +
    '.cc-card{background:#fffaf0;border:1px solid #e9d49a;border-radius:16px;padding:12px 14px;margin-top:11px;box-shadow:0 4px 14px rgba(120,90,20,.08)}' +
    '.cc-eyebrow{letter-spacing:.18em;font-size:9.5px;font-weight:800;color:#8a6d1f;text-transform:uppercase}' +
    '.cc-aura-flex{display:flex;gap:14px;align-items:center;margin-top:8px}' +
    '.cc-ring{width:76px;height:76px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center}' +
    '.cc-ring-in{width:61px;height:61px;border-radius:50%;background:#fffdf6;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}' +
    '.cc-ring-in b{font-family:' + SERIF + ';font-size:19px;color:#24103f;line-height:1}.cc-ring-in small{color:#8a7a5f;font-size:8.5px;margin-top:2px}' +
    '.cc-excellent{color:#1e9e57;font-weight:700;font-size:13.5px}.cc-up{color:#1e9e57;font-weight:600;font-size:10.5px;background:rgba(30,158,87,.09);border-radius:6px;padding:2px 6px;display:inline-block}' +
    '.cc-factor{display:flex;justify-content:space-between;gap:10px;font-size:11.5px;color:#5c4a33;padding:3px 0}' +
    '.cc-next{display:flex;gap:11px;align-items:center;margin-top:8px}.cc-next img,.cc-thumb{width:42px;height:50px;border-radius:9px;object-fit:cover;background:linear-gradient(160deg,#e9d8a6,#b8912a);display:flex;align-items:center;justify-content:center;font-size:18px;flex:none}' +
    '.cc-btn-gold{display:block;width:100%;margin-top:10px;border:0;border-radius:99px;padding:9px;background:linear-gradient(180deg,#dfba55,#c39a2b);color:#fff8e6;font-weight:600;font-size:12.5px;cursor:pointer;box-shadow:0 4px 12px rgba(201,162,39,.35)}' +
    '.cc-points{background:radial-gradient(130% 150% at 88% 0%,#4a2078,#22103f 65%);border:1px solid rgba(201,162,39,.6);border-radius:16px;padding:13px 14px;margin-top:11px;color:#fdf3c4}' +
    '.cc-points .cc-eyebrow{color:#e8c766}.cc-points-num{font-family:' + SERIF + ';font-size:22px;color:#fff;margin:2px 0 0;line-height:1.05}.cc-points-num small{font-size:11px;color:#e8c766}' +
    '.cc-level{font-family:' + SERIF + ';font-style:italic;color:#e8c766;font-size:13px}' +
    '.cc-bar{height:5px;border-radius:99px;background:rgba(201,162,39,.28);overflow:hidden;margin-top:8px}.cc-bar i{display:block;height:100%;background:linear-gradient(90deg,#c9a227,#f3d27a);border-radius:99px}' +
    '.cc-shortcuts{display:flex;justify-content:space-around;margin-top:14px;text-align:center}' +
    '.cc-shortcuts button{background:none;border:0;cursor:pointer;color:#5c4a33;font-size:10.5px;font-weight:600;padding:0}.cc-shortcuts span{display:flex;width:38px;height:38px;margin:0 auto 4px;border-radius:50%;background:#fdf3d8;border:1px solid #ecd9a8;align-items:center;justify-content:center;color:#b8912a}.cc-shortcuts svg{width:17px;height:17px}' +
    /* barra inferior fixa */
    '.cc-bottombar{position:fixed;left:0;right:0;bottom:0;z-index:60;display:flex;justify-content:space-around;align-items:flex-end;padding:7px 6px calc(7px + env(safe-area-inset-bottom));text-align:center;background:linear-gradient(180deg,#fffdf6,#fdf3d8);border-top:1px solid #ecd9a8}' +
    '.cc-bottombar button{background:none;border:0;cursor:pointer;color:#8a7a5f;font-size:9.5px;font-weight:600;padding:0;line-height:1.2}.cc-bottombar svg{width:18px;height:18px;display:block;margin:0 auto 2px}' +
    '.cc-lotus-center{width:44px;height:44px;border-radius:50%!important;background:radial-gradient(circle at 35% 30%,#fff3c4,#c9a227 72%)!important;color:#2a1245!important;box-shadow:0 5px 14px rgba(201,162,39,.5);margin-top:-20px;border:2.5px solid #fffaf0!important;display:flex;align-items:center;justify-content:center}.cc-lotus-center svg{width:22px;height:22px;margin:0}' +
    /* cockpit roxo profundo full-bleed compacto */
    '.cc-cockpit{background:radial-gradient(115% 62% at 50% 0%,#34145c,#160826 72%);min-height:100%;padding:14px 16px 76px;color:#f5ead0}' +
    '.cc-cockpit .cc-eyebrow{color:#cbb26a}.cc-cockpit h2{font-family:' + SERIF + ';font-size:17.5px;margin:3px 0 1px;color:#fff;font-weight:600}.cc-cockpit .cc-sub{color:#b7a3d9;font-size:11px;margin:0}' +
    '.cc-cock-head{display:flex;align-items:flex-start;gap:10px}.cc-cock-head img,.cc-cock-avatar{width:38px;height:38px;border-radius:50%;object-fit:cover;border:1.5px solid #c9a227;background:radial-gradient(circle at 35% 30%,#fff3c4,#8a6d1f);display:flex;align-items:center;justify-content:center;color:#24103f;flex:none;margin-left:auto}' +
    '.cc-dark-card{background:rgba(255,255,255,.045);border:1px solid rgba(201,162,39,.38);border-radius:15px;padding:11px 13px;margin-top:11px}' +
    '.cc-agenda-row{display:flex;gap:10px;align-items:center;padding:7px 0;border-bottom:1px solid rgba(201,162,39,.16)}.cc-agenda-row:last-child{border-bottom:0;padding-bottom:2px}' +
    '.cc-time-col{color:#cbb26a;font-size:10.5px;font-weight:600;width:34px;flex:none}' +
    '.cc-agenda-row img,.cc-mini-avatar{width:33px;height:33px;border-radius:50%;object-fit:cover;border:1.5px solid #c9a227;background:radial-gradient(circle at 35% 30%,#fff3c4,#8a6d1f);display:flex;align-items:center;justify-content:center;flex:none;color:#24103f;font-size:13px}' +
    '.cc-agenda-row b{font-size:11.5px;color:#fff;font-weight:600}.cc-agenda-row small{color:#b7a3d9;font-size:10.5px}' +
    '.cc-chip{margin-left:auto;flex:none;font-size:9.5px;font-weight:700;padding:3px 8px;border-radius:99px;background:rgba(30,158,87,.16);color:#5ee39a;border:1px solid rgba(94,227,154,.45)}' +
    '.cc-chip.ia{background:rgba(201,162,39,.15);color:#f3d27a;border-color:rgba(243,210,122,.5)}' +
    '.cc-orb-wrap{text-align:center;padding:8px 0 2px}' +
    '.cc-orb{width:176px;max-width:62vw;margin:0 auto;cursor:pointer;animation:ccPulse 3.2s ease-in-out infinite}' +
    '.cc-orb svg{width:100%;height:auto;display:block;overflow:visible}' +
    '@keyframes ccPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.025)}}' +
    '.cc-orb-title{font-family:' + SERIF + ';letter-spacing:.3em;color:#f3d27a;font-size:14px;margin-top:2px}' +
    '.cc-kpis{display:flex;gap:8px;margin-top:9px}.cc-kpi{flex:1;min-width:0;background:rgba(255,255,255,.05);border:1px solid rgba(201,162,39,.35);border-radius:12px;padding:9px 10px;overflow:hidden}' +
    '.cc-kpi small{color:#cbb26a;font-size:9.5px;display:block;white-space:nowrap}.cc-kpi b{font-family:' + SERIF + ';font-size:14px;color:#fff;display:block;margin-top:2px;white-space:nowrap}.cc-kpi em{color:#5ee39a;font-style:normal;font-size:9.5px;font-weight:600;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.cc-kpi .cc-bar{margin-top:6px;height:4px}' +
    '.cc-actions{display:flex;gap:7px;margin-top:11px}.cc-actions button{flex:1;min-width:0;background:rgba(255,255,255,.055);border:1px solid rgba(201,162,39,.42);color:#f5ead0;border-radius:10px;padding:8px 2px;font-weight:600;font-size:10.5px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap}.cc-actions svg{width:13px;height:13px;color:#e8c766;flex:none}' +
    '.cc-actions2{display:flex;gap:7px;margin-top:7px}.cc-actions2 button{flex:1;min-width:0;background:transparent;border:1px solid rgba(201,162,39,.28);color:#cbb26a;border-radius:10px;padding:7px 2px;font-weight:600;font-size:10px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.cc-quick{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:9px}.cc-quick button{background:rgba(255,255,255,.045);border:1px solid rgba(201,162,39,.32);border-radius:13px;padding:9px 2px 7px;color:#f5ead0;font-size:9.5px;font-weight:600;cursor:pointer;line-height:1.25}.cc-quick .cc-3d{display:flex;width:34px;height:34px;margin:0 auto 5px;border-radius:50%;background:radial-gradient(circle at 32% 28%,#fff6d8,#e8c766 45%,#a87e1c 82%);box-shadow:inset 0 -3px 6px rgba(90,60,5,.45),0 3px 8px rgba(0,0,0,.35);align-items:center;justify-content:center;color:#3a2703}.cc-quick .cc-3d svg{width:17px;height:17px}.cc-quick .cc-coin{font-family:' + SERIF + ';font-size:17px;font-weight:700;color:#5c430a}' +
    '.cc-cockpit .cc-bottombar{background:linear-gradient(180deg,#24103f,#160826);border-top:1px solid rgba(201,162,39,.35)}.cc-cockpit .cc-bottombar button{color:#b7a3d9}.cc-cockpit .cc-lotus-center{border-color:#24103f!important}' +
    /* transformação compacta */
    '.cc-ba-grid{display:flex;gap:12px;margin-top:9px;align-items:stretch}.cc-ba-col{flex:1;min-width:0;text-align:center}.cc-ba-col .cc-eyebrow{color:#8a7a5f}' +
    '.cc-ba-col img,.cc-ba-ph{width:100%;height:138px;object-fit:cover;border-radius:13px;border:1px solid #e9d49a;background:linear-gradient(165deg,#f3e2b3,#c9a227);display:flex;align-items:center;justify-content:center;font-size:28px;margin-top:5px}' +
    '.cc-ba-slider-col{width:14px;flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center}.cc-ba-slider-col i{width:1.5px;flex:1;background:#e0c47c}.cc-ba-slider-col b{width:11px;height:11px;border-radius:50%;background:#fffaf0;border:2px solid #c9a227;flex:none}' +
    '.cc-slider{width:100%;accent-color:#c9a227;margin-top:8px;height:18px}' +
    '.cc-milestones{display:flex;justify-content:space-between;margin-top:12px;text-align:center;position:relative}' +
    '.cc-milestones:before{content:"";position:absolute;left:9%;right:9%;top:11px;height:1.5px;background:#e9d49a}' +
    '.cc-mile{position:relative;flex:1;font-size:9.5px;color:#8a7a5f;font-weight:600}.cc-mile i{display:flex;width:22px;height:22px;margin:0 auto 4px;border-radius:50%;background:#fffaf0;border:1.5px solid #c9a227;color:#8a6d1f;align-items:center;justify-content:center;font-style:normal;font-size:9.5px}' +
    '.cc-mile.done i{background:linear-gradient(180deg,#e8c766,#c9a227);color:#2a1a05}' +
    '.cc-check{display:flex;gap:9px;align-items:center;padding:8px 2px;border-bottom:1px solid #f3e6c2;color:#2a1245;font-size:12.5px}.cc-check:last-of-type{border-bottom:0}' +
    '.cc-check input{width:17px;height:17px;accent-color:#c9a227;flex:none}.cc-check small{color:#8a7a5f;font-size:10.5px}' +
    '.cc-alert{border-radius:13px;padding:10px 12px;margin-top:10px;background:#fffaf0;border:1px solid #e9d49a;color:#2a1245;font-size:12px}' +
    '.cc-title-serif{font-family:' + SERIF + ';font-size:18px;color:#24103f;margin:2px 0 3px;font-weight:600}';
  document.head.appendChild(style);

  function auraCard(bundle) {
    var guide = latestGuide(bundle);
    var aq = auraQuestionnaire(bundle);
    var aura = computeAura({ questionnaire: aq && aq.answers, professional: aq && aq.professional, anamneses: bundle.anamneses, appointments: bundle.appointments, commands: bundle.commands,
      checklistDone: guide ? checklistState(guide).done : [] });
    if (aura.forming) return '<div class="cc-card"><div class="cc-eyebrow">Aura Capilar</div><div class="cc-aura-flex">' +
      '<div class="cc-ring" style="border:3px dashed #c9a227"><div class="cc-ring-in"><b style="font-size:16px">Aura em<br>formação</b></div></div>' +
      '<div><p style="margin:0;color:#5c4a33">Responda o questionário rápido e descubra a integridade do seu fio.</p></div></div>' +
      '<button class="cc-btn-gold" onclick="openSheet(\'conceitoAuraForm\')">Responder em 1 minuto</button></div>';
    var deg = Math.round(aura.percent * 3.6);
    var trend = aura.factors.filter(function (f) { return f.delta > 0 && f.label !== 'Base da anamnese'; }).reduce(function (s, f) { return s + f.delta; }, 0);
    return '<div class="cc-card"><div class="cc-eyebrow">Aura Capilar</div><div class="cc-aura-flex">' +
      '<div class="cc-ring" style="background:conic-gradient(#c9a227 ' + deg + 'deg,rgba(201,162,39,.16) ' + deg + 'deg)">' +
      '<div class="cc-ring-in"><b>' + aura.percent + '%</b><small>Saúde Capilar</small></div></div>' +
       '<div><div class="cc-excellent">' + esc(aura.label) + ' ✓</div>' +
      (aura.stage ? '<div class="cc-up" style="background:' + (aura.stage === 'final' ? '#e7f6ec;color:#1e7a46' : '#fdf3d7;color:#8a6d1f') + '">' + (aura.stage === 'final' ? 'Resultado final · análise do profissional' : 'Resultado parcial · falta a análise do profissional') + '</div>' : '') +
      '<p style="margin:5px 0;color:#5c4a33;font-size:13px">Seu cabelo está mais forte, brilhante e equilibrado.</p>' +
      (trend ? '<div class="cc-up">↗ +' + trend + ' de evolução registrada</div>' : '') + '</div></div>' +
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
    return '<div class="cc-card"><div style="display:flex;justify-content:space-between;align-items:baseline"><b class="cc-serif" style="font-size:19px;color:#24103f">Guia Home Care</b><button type="button" style="background:none;border:0;color:#8a6d1f;font-weight:700;cursor:pointer;padding:0" onclick="openSheet(\'documents\')">Ver tudo ›</button></div>' +
      '<p style="margin:3px 0;color:#7a6a55;font-size:13px">Personalizado para você · semana de ' + esc(fmtDay(state.week)) + '</p>' +
      items.map(function (i) {
        var done = state.done.indexOf(i.id) >= 0;
        return '<label class="cc-check"><input type="checkbox" data-cc-check="' + esc(i.id) + '" data-cc-guide="' + esc(guide.id || '') + '"' + (done ? ' checked' : '') + '>' +
          '<span><b>' + esc(i.name) + '</b>' + (i.how ? '<br><small>' + esc(i.how) + '</small>' : '') + '</span></label>';
      }).join('') +
      '<button class="cc-btn-gold" onclick="openSheet(\'documents\')">Continuar meu ritual ›</button>' +
      '<p data-cc-guide-progress="' + esc(guide.id || '') + '" style="color:#7a6a55;font-size:12px;margin:10px 0 0">Progresso da semana: ' + doneCount + '/' + items.length + ' cuidados</p>' +
      '<div class="cc-bar"><i data-cc-guide-bar="' + esc(guide.id || '') + '" style="width:' + pct + '%"></i></div>' +
      '<p data-cc-check-error role="alert" style="color:#b42318;font-weight:700;font-size:12px;margin:8px 0 0"></p></div>';
  }
  function transformationHtml(bundle) {
    var pair = arr(bundle.gallery).filter(function (g) { return (g.before_ref || g.before) && (g.after_ref || g.after); })[0];
    var events = hairMemory(bundle);
    var stages = ['Diagnóstico', 'Terapia', 'Reconstrução', 'Brilho Ritual'];
    var doneStages = Math.min(4, (bundle.anamneses.length ? 1 : 0) + Math.min(2, bundle.appointments.length) + (pair ? 1 : 0));
    var ba = pair
      ? '<div class="cc-ba-grid"><div class="cc-ba-col"><div class="cc-eyebrow">Antes</div><img data-cc-ba-before src="' + esc(pair.before_ref || pair.before) + '" alt="Antes"></div>' +
        '<div class="cc-ba-slider-col"><i></i><b></b><i></i></div>' +
        '<div class="cc-ba-col"><div class="cc-eyebrow">Depois</div><img data-cc-ba-after src="' + esc(pair.after_ref || pair.after) + '" alt="Depois"></div></div>' +
        '<input class="cc-slider" type="range" min="0" max="100" value="50" aria-label="Deslizar antes e depois" oninput="window.EDDU_CONCEITO_BA_SLIDE&&window.EDDU_CONCEITO_BA_SLIDE(this)">'
      : '<div class="cc-ba-grid"><div class="cc-ba-col"><div class="cc-eyebrow">Antes</div><div class="cc-ba-ph">🪷</div></div>' +
        '<div class="cc-ba-slider-col"><i></i><b></b><i></i></div>' +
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
  /* Slider antes/depois por contexto (sem id: home+sheet não duplicam). */
  window.EDDU_CONCEITO_BA_SLIDE = function (input) {
    var card = input.closest && (input.closest('.cc-card') || input.closest('.cc-points') || input.parentElement);
    if (!card) return;
    var before = card.querySelector('[data-cc-ba-before]'), after = card.querySelector('[data-cc-ba-after]');
    var v = num(input.value);
    if (before) before.style.opacity = String(1 - v / 100);
    if (after) after.style.opacity = String(0.35 + (v / 100) * 0.65);
  };
  function nextAppointment(bundle) {
    var now = Date.now();
    return arr(bundle.appointments).filter(function (a) { return new Date(a.starts_at || a.date) >= now && !/cancel/i.test(String(a.status || '')); })
      .sort(function (a, b) { return new Date(a.starts_at || a.date) - new Date(b.starts_at || b.date); })[0] || null;
  }
  function bottomBar(dark) {
    return '<div class="cc-bottombar" data-cc-bottombar="1">' +
      '<button onclick="openSheet(\'conceitoCliente\')">' + icon('home') + 'Início</button>' +
      '<button onclick="openSheet(\'appointments\')">' + icon('calendar') + 'Agenda</button>' +
      '<button class="cc-lotus-center" aria-label="Aura" onclick="openSheet(\'conceitoCliente\')">' + icon('lotus') + '</button>' +
      '<button onclick="openSheet(\'documents\')">' + icon('doc') + 'Documentos</button>' +
      '<button onclick="openSheet(\'clientAssistant\')">' + icon('chat') + 'Assistente</button></div>';
  }


  /* Barra da cliente sem duplicar: home e sheet renderizam a mesma tela;
     fica só a barra do contexto visível (seção ativa ou sheet aberto). */
  function dedupeBottomBars() {
    if (!document.querySelectorAll) return;
    var bars = document.querySelectorAll('.cc-bottombar');
    if (bars.length < 2) return;
    var keep = null;
    Array.prototype.forEach.call(bars, function (b) {
      var ctx = b.closest && b.closest('#view, section.active');
      if (ctx) keep = b;
    });
    keep = keep || bars[bars.length - 1];
    Array.prototype.forEach.call(bars, function (b) {
      if (b !== keep && b.parentNode) b.parentNode.removeChild(b);
    });
  }
  function rolebar(active) {
    var signin = isLoggedIn() ? '' :
      '<button class="cc-signin" onclick="window.__EDDU_NEON_AUTH_REQUIRED&&window.__EDDU_NEON_AUTH_REQUIRED()">Entrar</button>';
    if (isRealClient()) return '<div class="cc-rolebar"><button class="on">Cliente</button></div>';
    var proLabel = active === 'client' && isStaff() ? 'Área do profissional' : 'Profissional';
    var cliLabel = isStaff() ? 'Ver como cliente' : 'Cliente';
    return '<div class="cc-rolebar">' +
      '<button class="' + (active === 'professional' ? 'on' : '') + '" onclick="window.EDDU_CONCEITO_SWITCH(\'professional\')">' + proLabel + '</button>' +
      '<button class="' + (active === 'client' ? 'on' : '') + '" onclick="window.EDDU_CONCEITO_SWITCH(\'client\')">' + cliLabel + '</button>' + signin + '</div>';
  }
  window.EDDU_CONCEITO_SWITCH = function (role) {
    if (isRealClient() && role === 'professional') {
      if (window.toast) window.toast('Sua conta é de cliente — a área do profissional não abre por aqui.');
      return;
    }
    if (window.switchRole) window.switchRole(role);
    mountHomes(true);
  };
  /* Aprovações sempre pela função que registra a view e recarrega a fila
     (openSheet direto podia abrir folha "undefined"/desatualizada). */
  window.EDDU_CONCEITO_OPEN_APROVACOES = function () {
    if (typeof window.edduOpenAgendaAprovacoes === 'function') { window.edduOpenAgendaAprovacoes(); return; }
    if (window.views && typeof window.views.agendaAprovacoes === 'function' && window.openSheet) { window.openSheet('agendaAprovacoes'); return; }
    if (window.toast) window.toast('Aprovações ainda carregando — tente de novo em instantes.');
  };

  /* ícones finos dourados (sem emoji) + Orbe espiral detalhada */
  var ICONS = {
    home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5M16 5.2a3.5 3.5 0 0 1 0 5.9M17.8 15.3c2 .7 3.3 2.2 3.8 4.7"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
    box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"/>',
    money: '<circle cx="12" cy="12" r="9"/><path d="M12 6v12M15.5 8.8c-.6-1-1.9-1.5-3.5-1.5-2 0-3.4 1-3.4 2.4 0 3.4 7 1.8 7 4.6 0 1.4-1.5 2.4-3.6 2.4-1.7 0-3-.6-3.6-1.7"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15zM10 21a2.2 2.2 0 0 0 4 0"/>',
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 7.8L20 19M8.5 16.2L20 5"/>',
    sparkle: '<path d="M12 3l1.8 5.6L19 10l-5.2 1.4L12 17l-1.8-5.6L5 10l5.2-1.4zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
    bottle: '<path d="M10 3h4M11 3v4l-2 3v10a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V10l-2-3V3M9 14h6"/>',
    heart: '<path d="M12 20.5C6 16.5 3 13.3 3 9.6 3 6.8 5.1 5 7.6 5c1.7 0 3.4 1 4.4 2.5C13 6 14.7 5 16.4 5 18.9 5 21 6.8 21 9.6c0 3.7-3 6.9-9 10.9z"/>',
    doc: '<path d="M6 2.5h8l5 5v14H6zM14 2.5v5h5"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
    gift: '<rect x="3.5" y="9" width="17" height="11" rx="1.5"/><path d="M3.5 13h17M12 9v11M12 9c-3.6 0-4.6-2.2-3.2-3.6C10 4 12 5.2 12 9zm0 0c3.6 0 4.6-2.2 3.2-3.6C14 4 12 5.2 12 9z"/>',
    ticket: '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2.5a2.5 2.5 0 0 0 0 5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2.5a2.5 2.5 0 0 0 0-5zM13.5 7v2M13.5 11v2M13.5 15v2"/>',
    card: '<rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M2.5 10h19M6 15h4"/>',
    receipt: '<path d="M6 2.5h12V21l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21zM9 7.5h6M9 11.5h6"/>',
    chat: '<path d="M21 12a8 8 0 0 1-8 8c-1.4 0-2.8-.3-4-1L3 20l1.1-5.4A8 8 0 1 1 21 12z"/>',
    lotus: '<path d="M12 20c-4.5 0-8-2.6-9.5-6.5C5.4 13 8 14 9.6 15 8.4 11.8 8.8 8 12 4.5c3.2 3.5 3.6 7.3 2.4 10.5 1.6-1 4.2-2 7.1-1.5C20 17.4 16.5 20 12 20z"/>'
  };
  function icon(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function orbSvg() {
    var particles = '', i, ang, rad, x, y;
    for (i = 0; i < 46; i++) {
      ang = i * 2.39996; rad = 8 + (i * 37 % 88);
      x = 110 + Math.cos(ang) * rad * 1.08; y = 62 + Math.sin(ang) * rad * 0.52;
      particles += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (0.7 + (i % 3) * 0.55).toFixed(2) + '" fill="#f3d27a" opacity="' + (0.35 + (i % 5) * 0.13).toFixed(2) + '"/>';
    }
    var arms = '';
    [0, 120, 240].forEach(function (rot) {
      arms += '<g transform="rotate(' + rot + ' 110 62)"><path d="M110 62 C 132 52, 158 56, 178 44 C 160 66, 134 74, 110 62 Z" fill="url(#ccOrbArm)" opacity=".85"/>' +
        '<path d="M110 62 C 128 56, 148 58, 164 50" fill="none" stroke="#ffe9a8" stroke-width="1.6" stroke-linecap="round" opacity=".9"/></g>';
    });
    return '<svg viewBox="0 0 220 124" role="img" aria-label="Orbe IA">' +
      '<defs><radialGradient id="ccOrbCore" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0%" stop-color="#fffbe8"/><stop offset="22%" stop-color="#ffe9a8"/><stop offset="48%" stop-color="#e8b93e"/><stop offset="78%" stop-color="#8a5a12" stop-opacity=".55"/><stop offset="100%" stop-color="#8a5a12" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="ccOrbArm" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#f3d27a" stop-opacity=".95"/><stop offset="100%" stop-color="#c9a227" stop-opacity="0"/></linearGradient></defs>' +
      '<ellipse cx="110" cy="62" rx="104" ry="50" fill="url(#ccOrbCore)" opacity=".5"/>' +
      '<g transform="rotate(-14 110 62)">' + arms +
      '<ellipse cx="110" cy="62" rx="88" ry="40" fill="none" stroke="#c9a227" stroke-width="1" opacity=".45"/>' +
      '<ellipse cx="110" cy="62" rx="68" ry="30" fill="none" stroke="#f3d27a" stroke-width="1.1" opacity=".65"/>' +
      '<ellipse cx="110" cy="62" rx="46" ry="20" fill="none" stroke="#ffe9a8" stroke-width="1.3" opacity=".8"/></g>' +
      particles +
      '<circle cx="110" cy="62" r="17" fill="url(#ccOrbCore)"/><circle cx="110" cy="62" r="6.5" fill="#fffbe8"/></svg>';
  }


  function lotusSvg(size) {
    var petals='',i,ang;
    for(i=0;i<9;i++){ang=-72+i*18;petals+='<g transform="rotate('+ang+' 60 78)"><path d="M60 78 C 48 58, 50 34, 60 14 C 70 34, 72 58, 60 78 Z" fill="url(#ccLotusP)" stroke="#8a6d1f" stroke-width=".8" opacity="'+(0.72+Math.abs(4-i)*-0.04+0.28)+'"/><path d="M60 74 C 56 56, 57 38, 60 22" fill="none" stroke="#fff3c4" stroke-width="1.1" opacity=".8"/></g>';}
    return '<svg viewBox="0 0 120 96" width="'+(size||64)+'" role="img" aria-label="Flor de lótus dourada"><defs>'+
      '<linearGradient id="ccLotusP" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#8a5a12"/><stop offset="45%" stop-color="#e8b93e"/><stop offset="100%" stop-color="#ffeeb0"/></linearGradient></defs>'+
      '<ellipse cx="60" cy="84" rx="46" ry="7" fill="none" stroke="#c9a227" stroke-width="1.2" opacity=".55"/>'+
      '<ellipse cx="60" cy="84" rx="32" ry="4.5" fill="none" stroke="#f3d27a" stroke-width="1" opacity=".7"/>'+petals+
      '<circle cx="60" cy="70" r="5" fill="#fff3c4"/></svg>';
  }
  /* ---------- telas ---------- */
  function clientView() {
    var bundle = clientHomeBundle();
    var name = firstName(bundle.client && bundle.client.name) || 'você';
    var next = nextAppointment(bundle);
    var hour = new Date().getHours(), greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
    var photo = bundle.client && (bundle.client.photo_url || bundle.client.photo);
    var points = bundle.points == null ? null : num(bundle.points);
    var level = points == null ? '' : points >= 3000 ? 'Nível Platina' : points >= 1000 ? 'Nível Ouro' : 'Nível Lótus';
    var toNext = points == null ? null : points >= 3000 ? 0 : (points >= 1000 ? 3000 - points : 1000 - points);
    return '<div class="cc-wrap"><div class="cc-client">' +
      rolebar('client') +
      '<div class="cc-hello">' + (photo ? '<img src="' + esc(photo) + '" alt="">' : '<div class="cc-avatar" style="color:#7a5c14">' + icon('lotus') + '</div>') +
      '<div><h2>' + greet + ', ' + esc(name) + '</h2><p>Seu ritual de beleza começa agora.</p></div>' +
      '<div class="cc-hello-icons">' +
      '<button type="button" aria-label="Buscar ritual ou serviço" title="Buscar ritual ou serviço" style="background:none;border:0;color:inherit;cursor:pointer;padding:0" onclick="openSheet(\'booking\')">' + icon('search') + '</button>' +
      '<button type="button" aria-label="Notificações" title="Notificações" style="background:none;border:0;color:inherit;cursor:pointer;padding:0" onclick="openSheet(\'notifications\')">' + icon('bell') + '</button></div></div>' +
      auraCard(bundle) +
      '<div class="cc-card"><div class="cc-eyebrow">Próxima Consulta</div><div class="cc-next"><div class="cc-thumb">✨</div><div>' +
      '<b class="cc-serif" style="font-size:17px;color:#24103f">' + (next ? esc(fmtDay(next.starts_at || next.date)) + ' · ' + esc(fmtTime(next.starts_at || next.date)) : 'A agendar') + '</b>' +
      '<p style="margin:3px 0;color:#5c4a33;font-size:13px">' + (next ? esc(arr(next.services).map(function (s) { return s.name || s; }).join(', ') || next.service || 'Ritual ED & DU') : 'Chama a gente e avaliamos sua agenda com carinho') + '</p></div></div>' +
      (next ? '<button class="cc-btn-gold" onclick="openSheet(\'appointments\')">Ver detalhes</button>'
            : '<button class="cc-btn-gold" onclick="openSheet(\'booking\')">Agendar meu ritual</button>') + '</div>' +
      '<div class="cc-points"><div style="display:flex;gap:14px;align-items:center"><div style="flex:none">' + lotusSvg(66) + '</div><div>' +
      '<div class="cc-eyebrow">Lotus Points</div><div class="cc-points-num">' + (points == null ? '—' : points.toLocaleString('pt-BR')) + ' <small>pontos</small></div>' +
      '<div class="cc-level">' + esc(level || 'Sua lótus está nascendo') + '</div></div></div>' +
      '<div class="cc-bar"><i style="width:' + (points == null ? 0 : Math.min(100, points / 30)) + '%"></i></div>' +
      '<div style="display:flex;justify-content:space-between;gap:10px;color:#cbb26a;font-size:11px;margin-top:8px"><span>' + (points == null ? '1.000 pontos = R$ 100,00' : toNext > 0 ? 'Faltam ' + toNext.toLocaleString('pt-BR') + ' pontos para ' + (points >= 1000 ? 'Platina' : 'Ouro') : 'Nível máximo alcançado') + '</span><button type="button" style="background:none;border:0;color:#f3d27a;font-weight:700;cursor:pointer;padding:0" onclick="openSheet(\'loyalty\')">Ver benefícios ›</button></div></div>' +
      '<div class="cc-shortcuts">' +
      '<button onclick="openSheet(\'booking\')"><span>' + icon('scissors') + '</span>Agendar</button>' +
      '<button onclick="openSheet(\'conceitoRituais\')"><span>' + icon('sparkle') + '</span>Rituais</button>' +
      '<button onclick="openSheet(\'conceitoMeusProdutos\')"><span>' + icon('bottle') + '</span>Meus Produtos</button>' +
      '<button onclick="openSheet(\'conceitoFavoritos\')"><span>' + icon('heart') + '</span>Favoritos</button></div>' +
      '<div class="cc-shortcuts">' +
      '<button onclick="openSheet(\'payments\')"><span>' + icon('money') + '</span>Pagamentos</button>' +
      '<button onclick="openSheet(\'clientReferral\')"><span>' + icon('gift') + '</span>Indicação</button>' +
      '<button onclick="openSheet(\'loyalty\')"><span>' + icon('gift') + '</span>Benefícios</button>' +
      '<button onclick="openSheet(\'clientAssistant\')"><span>' + icon('chat') + '</span>Assistente</button></div>' +
      alertsHtml(bundle) + transformationHtml(bundle) + checklistHtml(bundle) +
      '<button class="cc-btn-gold" onclick="openSheet(\'clientAssistant\')">💬 Falar com minha assistente</button>' +
      bottomBar(false) + '</div></div>';
  }
  function rituaisView() {
    var bundle = clientHomeBundle();
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Meus Rituais</div>' +
      '<div class="cc-title-serif">Seu ritual de beleza</div>' +
      auraCard(bundle) + checklistHtml(bundle) + alertsHtml(bundle) +
      '<button class="cc-btn-gold" onclick="openSheet(\'booking\')">Agendar um ritual</button>' +
      bottomBar(false) + '</div></div>';
  }
  function meusProdutosView() {
    var bundle = clientHomeBundle();
    var guide = latestGuide(bundle);
    var guideItems = guide ? checklistFromGuide(guide) : [];
    var bought = [];
    arr(bundle.commands).forEach(function (c) {
      arr(c.items).forEach(function (i) {
        var name = i.description || i.name;
        if (name && bought.indexOf(name) < 0) bought.push(name);
      });
    });
    var rows = guideItems.map(function (i) {
      return '<div class="cc-factor" style="border-top:1px solid #f0e2ba;padding:8px 0"><span><b>' + esc(i.name) + '</b>' +
        (i.how ? '<br><small>' + esc(i.how) + '</small>' : '') + '</span><small>guia home care</small></div>';
    }).join('') + bought.map(function (name) {
      return '<div class="cc-factor" style="border-top:1px solid #f0e2ba;padding:8px 0"><span><b>' + esc(name) + '</b></span><small>comanda</small></div>';
    }).join('');
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Meus Produtos</div>' +
      '<div class="cc-title-serif">O que você usa em casa</div>' +
      '<div class="cc-card">' + (rows || '<p style="color:#5c4a33">Nenhum produto no seu guia ou nas suas comandas ainda — quando o salão montar seu guia, ele aparece aqui.</p>') + '</div>' +
      '<button class="cc-btn-gold" onclick="openSheet(\'documents\')">Ver meu guia completo</button>' +
      bottomBar(false) + '</div></div>';
  }
  function favoritosView() {
    var bundle = clientHomeBundle();
    var counts = {};
    arr(bundle.appointments).forEach(function (a) {
      arr(a.services).forEach(function (sv) {
        var name = sv.name || sv;
        if (name) counts[name] = (counts[name] || 0) + 1;
      });
      if (!arr(a.services).length && a.service) counts[a.service] = (counts[a.service] || 0) + 1;
    });
    var favs = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 8);
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Favoritos</div>' +
      '<div class="cc-title-serif">Os rituais que você mais ama</div>' +
      '<div class="cc-card">' + (favs.length ? favs.map(function (name) {
        return '<div class="cc-factor" style="border-top:1px solid #f0e2ba;padding:8px 0"><span><b>' + esc(name) + '</b></span><small>' +
          counts[name] + ' vez(es) no seu histórico</small></div>';
      }).join('') : '<p style="color:#5c4a33">Seus favoritos nascem do seu histórico real de atendimentos — nada inventado por aqui.</p>') + '</div>' +
      '<button class="cc-btn-gold" onclick="openSheet(\'booking\')">Agendar de novo</button>' +
      bottomBar(false) + '</div></div>';
  }
  function cockpitView() {
    if (isRealClient()) return clientView();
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
      rolebar('professional') +
      '<div class="cc-cock-head"><div><div class="cc-eyebrow">Cockpit Profissional</div><h2>Olá, Equipe ED &amp; DU</h2><p class="cc-sub">Sua agenda inteligente de hoje.</p></div>' +
      '<div class="cc-cock-avatar">' + icon('lotus') + '</div></div>' +
      '<div class="cc-dark-card"><div style="display:flex;justify-content:space-between;align-items:center"><span class="cc-eyebrow">Agenda Inteligente</span><span class="cc-chip ia">Hoje · ' + esc(fmtDay(new Date())) + ' ✦</span></div>' +
      (todays.length ? todays.map(function (a) {
        var photo = clientPhoto(a.client_id);
        var confirmed = /confirm|conclu|done/i.test(String(a.status || ''));
        var optimized = !!(a.ia_optimized || a.optimized || (a.metadata && (a.metadata.ia_optimized || a.metadata.optimized)));
        var chip = confirmed ? 'Confirmada' : optimized ? 'IA Otimizada' : (/requested|pendent|aguardando/i.test(String(a.status || '')) ? 'Aguardando' : String(a.status || 'Agendada'));
        return '<div class="cc-agenda-row"><div class="cc-time-col">' + esc(fmtTime(a.starts_at || a.date)) + '</div>' +
          (photo ? '<img src="' + esc(photo) + '" alt="">' : '<div class="cc-mini-avatar" style="color:#7a5c14">' + icon('lotus') + '</div>') +
          '<div style="min-width:0"><b style="color:#fff">' + esc(clientName(a.client_id)) + '</b><br><small style="color:#c9b8e6">' +
          esc(arr(a.services).map(function (s) { return s.name || s; }).join(', ') || a.service || 'Atendimento') +
          '</small></div>' +
          '<span class="cc-chip' + (confirmed ? '' : ' ia') + '">' + esc(chip) + '</span></div>';
      }).join('') : '<p style="color:#c9b8e6">Nenhum atendimento hoje. Quando houver agenda, ela aparece aqui com fotos, horários e status.</p>') + '</div>' +
      '<div class="cc-orb-wrap"><div class="cc-orb" role="button" tabindex="0" aria-label="Orbe IA — toque para abrir, segure para falar" title="Toque para abrir · segure para falar com a IA" ' +
      'onpointerdown="window.EDDU_CONCEITO_ORB_DOWN(event)" onpointerup="window.EDDU_CONCEITO_ORB_UP(event)" onpointerleave="window.EDDU_CONCEITO_ORB_UP(event)" onpointercancel="window.EDDU_CONCEITO_ORB_UP(event)" onclick="window.EDDU_CONCEITO_ORB_CLICK(event)">' + orbSvg() + '</div>' +
      '<div class="cc-orb-title">ORBE IA</div>' +
      '<p style="color:#b7a3d9;font-size:10.5px;margin:3px 0 0">Toque para abrir · segure para falar</p>' +
      '<p style="color:#f5ead0;margin:8px 0 2px">' + (slots.length ? slots.length + ' encaixe(s) possível(is) encontrado(s)' : 'Nenhum encaixe livre na agenda de hoje') + '</p>' +
      '<p style="color:#cbb26a;margin:0;font-size:13px">' + (slots.length ? '+ ' + money(slotValue) + ' em receita potencial (preços reais do cadastro)' : 'Encaixe só com buraco real, descanso respeitado') + '</p>' +
      '<button class="cc-btn-gold" style="width:auto;padding:7px 20px;margin:10px auto 0;background:rgba(255,255,255,.06);border:1px solid rgba(201,162,39,.55);color:#f3d27a;box-shadow:none" onclick="window.EDDU_CONCEITO_OPEN_APROVACOES()">Otimizar agenda</button></div>' +
      '<div class="cc-dark-card"><div class="cc-eyebrow">Comando Inteligente</div><div class="cc-kpis">' +
      (moneyDay.goal
        ? '<div class="cc-kpi"><small>Meta do dia</small><b>' + money(moneyDay.goal) + '</b><em>↗ ' + moneyDay.goalPct + '% da meta</em><div class="cc-bar"><i style="width:' + moneyDay.goalPct + '%"></i></div></div>'
        : '<div class="cc-kpi"><small>Recebido hoje</small><b>' + money(moneyDay.received) + '</b><em>sem meta definida</em></div>') +
      '<div class="cc-kpi"><small>Atendimentos</small><b>' + todays.length + '</b><em>' + pendingApprovals + ' novo pedido</em></div>' +
      '<div class="cc-kpi"><small>Avaliação média</small><b>' + (avgRating ? avgRating.toFixed(1).replace('.', ',') + ' ★' : '— ★') + '</b><em>' + (avgRating ? 'Excelente' : 'sem avaliações') + '</em></div></div>' +
      '<p style="color:#b7a3d9;font-size:11px;margin:9px 0 0">Comandas abertas: ' + moneyDay.openCommands + ' · ' + money(moneyDay.pending) + ' pendente' + (moneyDay.goal ? '' : ' · sem meta inventada') + '</p></div>' +
      '<p id="cc-sync-status" style="color:#b7a3d9;font-size:11px;margin:10px 2px 0">' + esc(window.__EDDU_SYNC_STATUS || (isAdmin() ? 'Agenda: sincronização automática a cada 10 min com o app aberto.' : isLoggedIn() ? 'Agenda: sincronização automática só para administradores.' : 'Agenda: entre como administrador para sincronizar automaticamente.')) + '</p>' +
      '<div class="cc-actions">' +
      '<button onclick="openSheet(\'agendaAdd\')">+ Nova Reserva</button>' +
      '<button onclick="openSheet(\'clients\')">' + icon('users') + 'Clientes</button>' +
      '<button onclick="openSheet(\'reports\')">' + icon('chart') + 'Relatórios</button>' +
      '<button onclick="openSheet(\'productsStock\')">' + icon('box') + 'Estoque</button></div>' +
      '<div class="cc-actions2">' +
      '<button onclick="window.EDDU_CONCEITO_OPEN_APROVACOES()">Aprovações' + (pendingApprovals ? ' (' + pendingApprovals + ')' : '') + '</button>' +
      '<button onclick="openSheet(\'conceitoMemoria\')">Memória do fio</button>' +
      '<button onclick="openSheet(\'conceitoMarketing\')">Marketing</button>' +
      '<button onclick="openSheet(\'finance\')">Dinheiro</button></div>' +
      '<div class="cc-dark-card"><div class="cc-eyebrow">Acesso rápido — tudo que já existia</div><div class="cc-quick">' +
      '<button onclick="openSheet(\'command\')"><span class="cc-3d">' + icon('receipt') + '</span>Nova Comanda</button>' +
      '<button onclick="openSheet(\'payables\')"><span class="cc-3d"><span class="cc-coin">$</span></span>Contas a Pagar</button>' +
      '<button onclick="openSheet(\'receivables\')"><span class="cc-3d">' + icon('money') + '</span>Contas a Receber</button>' +
      '<button onclick="openSheet(\'reports\')"><span class="cc-3d">' + icon('chart') + '</span>Relatórios</button>' +
      '<button onclick="openSheet(\'documents\')"><span class="cc-3d">' + icon('doc') + '</span>Documentos</button>' +
      '<button onclick="openSheet(\'serviceCatalog\')"><span class="cc-3d">' + icon('scissors') + '</span>Catálogo</button>' +
      '<button onclick="openSheet(\'cardInvoices\')"><span class="cc-3d">' + icon('card') + '</span>Faturas</button>' +
      '<button onclick="openSheet(\'saleSimulation\')"><span class="cc-3d">' + icon('sparkle') + '</span>Simulação</button>' +
      '<button onclick="openSheet(\'referralsPro\')"><span class="cc-3d">' + icon('gift') + '</span>Indicações</button>' +
      '<button onclick="openSheet(\'coupons\')"><span class="cc-3d">' + icon('ticket') + '</span>Cupons</button>' +
      '<button onclick="openSheet(\'backupData\')"><span class="cc-3d">' + icon('box') + '</span>Backup</button>' +
      '<button onclick="openSheet(\'settings\')"><span class="cc-3d">' + icon('gear') + '</span>Configurações</button>' +
      '</div></div>' +
      '<div class="cc-bottombar">' +
      '<button onclick="closeSheet();window.EDDU_CONCEITO_HOME&&window.EDDU_CONCEITO_HOME(true)">' + icon('users') + 'Visão Geral</button>' +
      '<button onclick="openSheet(\'agenda\')">' + icon('calendar') + 'Agenda</button>' +
      '<button class="cc-lotus-center" aria-label="Orbe IA — toque para abrir, segure para falar" title="Toque para abrir · segure para falar com a IA" onpointerdown="window.EDDU_CONCEITO_ORB_DOWN(event)" onpointerup="window.EDDU_CONCEITO_ORB_UP(event)" onpointerleave="window.EDDU_CONCEITO_ORB_UP(event)" onpointercancel="window.EDDU_CONCEITO_ORB_UP(event)" onclick="window.EDDU_CONCEITO_ORB_CLICK(event)">' + icon('lotus') + '</button>' +
      '<button onclick="openSheet(\'clients\')">' + icon('users') + 'Clientes</button>' +
      '<button onclick="openSheet(\'finance\')">' + icon('money') + 'Financeiro</button>' +
      '<button onclick="openSheet(\'more\')">' + icon('menu') + 'Mais</button></div>' +
      '</div></div>';
  }

  /* Orbe: segurar = falar (voz existente edduIaVoiceToggle, bolinha
     pulsante); toque = abre o assistente. Igual ao botão órbita antigo. */
  window.EDDU_CONCEITO_ORB_DOWN = function (event) {
    var el = event.currentTarget;
    el.__ccOrbHeld = false;
    if (el.__ccOrbTimer) clearTimeout(el.__ccOrbTimer);
    el.__ccOrbTimer = setTimeout(function () {
      el.__ccOrbHeld = true;
      if (typeof window.edduIaVoiceToggle === 'function') window.edduIaVoiceToggle();
      else if (window.openSheet) window.openSheet('assistant');
    }, 450);
  };
  window.EDDU_CONCEITO_ORB_UP = function (event) {
    var el = event.currentTarget;
    if (el.__ccOrbTimer) { clearTimeout(el.__ccOrbTimer); el.__ccOrbTimer = null; }
  };
  window.EDDU_CONCEITO_ORB_CLICK = function (event) {
    var el = event.currentTarget;
    if (el.__ccOrbHeld) { el.__ccOrbHeld = false; event.preventDefault(); return; }
    if (window.openSheet) window.openSheet('assistant');
  };
  /* Draft POR CLIENTE: trocar a cliente selecionada não mistura respostas;
     após salvar, o draft daquela cliente reseta e recarrega do salvo. */
  function auraDraftKey() {
    var id = isRealClient() ? selectedClientId()
      : (window.__EDDU_CONCEITO_CLIENT || window.__EDDU_CLIENT_PREVIEW_ID || selectedClientId());
    return String(id || 'sem-cliente');
  }
  function auraDraft() {
    var key = auraDraftKey();
    window.__EDDU_AURA_DRAFTS = window.__EDDU_AURA_DRAFTS || {};
    window.__EDDU_AURA_STEP_BY_CLIENT = window.__EDDU_AURA_STEP_BY_CLIENT || {};
    if (!window.__EDDU_AURA_DRAFTS[key]) {
      var aq = auraQuestionnaire(currentBundle());
      window.__EDDU_AURA_DRAFTS[key] = aq ? Object.assign({}, aq.answers) : {};
      window.__EDDU_AURA_STEP_BY_CLIENT[key] = 0;
    }
    window.__EDDU_AURA_DRAFT = window.__EDDU_AURA_DRAFTS[key];
    window.__EDDU_AURA_STEP = window.__EDDU_AURA_STEP_BY_CLIENT[key] || 0;
    return window.__EDDU_AURA_DRAFT;
  }
  function setAuraStep(step) {
    var key = auraDraftKey();
    window.__EDDU_AURA_STEP_BY_CLIENT = window.__EDDU_AURA_STEP_BY_CLIENT || {};
    window.__EDDU_AURA_STEP_BY_CLIENT[key] = step;
    window.__EDDU_AURA_STEP = step;
  }
  function resetAuraDraft() {
    var key = auraDraftKey();
    if (window.__EDDU_AURA_DRAFTS) delete window.__EDDU_AURA_DRAFTS[key];
    if (window.__EDDU_AURA_STEP_BY_CLIENT) delete window.__EDDU_AURA_STEP_BY_CLIENT[key];
    window.__EDDU_AURA_DRAFT = null;
    window.__EDDU_AURA_STEP = 0;
  }
  window.EDDU_AURA_COLLECT = function () {
    var d = auraDraft();
    document.querySelectorAll('[data-aura-field]').forEach(function (e) {
      d[e.getAttribute('data-aura-field')] = e.type === 'checkbox' ? !!e.checked : e.value;
    });
    return d;
  };
  window.EDDU_AURA_GO = function (step) {
    var d = window.EDDU_AURA_COLLECT();
    var cur = window.__EDDU_AURA_STEP || 0;
    var showMissing = function (missing) {
      var err = document.getElementById('cc-aq-step-error');
      if (err) err.textContent = 'Para continuar, responda: ' + missing.map(function (m) { return m.label; }).join('; ') + '.';
    };
    if (step > cur) {
      var missing = auraStepMissing(d, cur);
      if (missing.length) { showMissing(missing); return; }
      if (step >= AURA_STEPS.length) {
        var missSteps = auraMissingSteps(d);
        if (missSteps.length) {
          setAuraStep(missSteps[0]);
          if (window.openSheet) window.openSheet('conceitoAuraForm');
          setTimeout(function () { showMissing(auraStepMissing(d, missSteps[0])); }, 60);
          return;
        }
      }
    }
    setAuraStep(Math.max(0, Math.min(AURA_STEPS.length, step)));
    if (window.openSheet) window.openSheet('conceitoAuraForm');
  };
  function auraField(id, inner) { return inner; }
  function auraFormView() {
    var d = auraDraft(), step = window.__EDDU_AURA_STEP || 0;
    var chk = function (id, label) { return '<label class="cc-check"><input type="checkbox" data-aura-field="' + id + '"' + (d[id] ? ' checked' : '') + '><span>' + label + '</span></label>'; };
    var sel = function (id, label, opts) { return '<label style="display:block;margin:12px 0 4px;font-weight:700;color:#5c4a33;font-size:13px">' + label + '</label><select data-aura-field="' + id + '" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;font-size:14px">' +
      (opts.length && opts[0][0] !== '' ? '<option value=""' + (d[id] == null || d[id] === '' ? ' selected' : '') + '>Escolha…</option>' : '') +
      opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(d[id] == null ? '' : d[id]) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; };
    var txt = function (id, ph) { return '<input data-aura-field="' + id + '" placeholder="' + ph + '" value="' + esc(d[id] || '') + '" style="width:100%;box-sizing:border-box;padding:11px;border:1px solid #e6cf8f;border-radius:11px;margin-top:8px;font-size:14px">'; };
    var freq = [['0','Não uso / nunca'],['0.5','1-2x por mês'],['1','1x por semana'],['2','2-3x por semana'],['4','4-6x por semana'],['7','Todo dia']];
    var brands = '<option value="">Escolha seu shampoo…</option>' + AURA_SHAMPOOS.map(function (g) {
      return '<optgroup label="' + esc(g.group) + '">' + g.brands.map(function (b) { return '<option' + (d.shampooBrand === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') + '</optgroup>';
    }).join('');
    var cards = [
      '<label style="font-weight:700;color:#5c4a33;font-size:13px">Qual shampoo você usa?</label>' +
        '<select data-aura-field="shampooBrand" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;margin-top:4px;font-size:14px">' + brands + '</select>' +
        txt('shampooLine', 'Linha do shampoo (ex.: Hidra Hialurônico) — se souber') +
        '<p style="color:#7a6a55;font-size:11.5px;margin:8px 0 0">Marca não é fórmula: quase toda marca tem linha com e sem sulfato. O peso nasce da categoria/composição estimada, nunca de composição inventada.</p>',
      sel('washFrequency', 'Quantas vezes você lava por semana?', [['1','1x'],['2','2-3x'],['4','4-6x'],['7','Todo dia']]) +
        chk('sulfate', 'Meu shampoo tem sulfato forte / faz muita espuma'),
      sel('maskFrequency', 'Máscara de tratamento em casa', freq) +
        chk('leaveIn', 'Uso leave-in / protetor no dia a dia') +
        chk('oilDaily', 'Uso óleo finalizador todo dia') +
        sel('oilType', 'Esse óleo é mais…', [['','Não sei'],['vegetal','Óleo vegetal/argan'],['silicone','Silicone (brilho imediato)'],['petrolato','Petrolato/parafina']]),
      sel('acidifierFrequency', 'Acidificante / ácido em casa', freq) +
        chk('petrolatum', 'Uso produtos com petrolato/parafina/óleo mineral') +
        chk('silicone', 'Uso silicone insolúvel com frequência'),
      sel('heatFrequency', 'Chapinha / secador quente', freq) +
        chk('heatProtect', 'Uso proteção térmica antes do calor'),
      sel('bleachSessions', 'Descoloração / mechas no histórico', [['0','Nunca'],['1','1 vez'],['2','2 vezes'],['3','3 ou mais']]) +
        sel('colorFrequency', 'Coloração permanente', [['0','Não uso'],['1','De vez em quando'],['2','Frequente (raiz todo mês)']]),
      sel('homeStraighteningFrequency', 'Progressiva/selagem feita em casa (último ano)', [['0','Nunca'],['1','1 vez'],['2','2 vezes'],['3','3 ou mais']]) +
        txt('homeStraighteningName', 'Nome da progressiva de casa (se souber)') +
        chk('formaldehyde', 'Produto com formol/derivados') +
        chk('hene', 'Henê / guanidina / hidróxido'),
      sel('seaPoolFrequency', 'Mar / piscina / sol forte', freq) +
        chk('seaPoolProtect', 'Protejo o cabelo (óleo/touca/enxágue antes)') +
        chk('followsGuide', 'Sigo o guia home care do salão')
    ];
    var head = '<div class="cc-wrap"><div class="cc-client"><div style="text-align:center">' + lotusSvg(72) + '</div>' +
      '<div class="cc-eyebrow" style="text-align:center">Aura Capilar · investigação</div>';
    if (step >= AURA_STEPS.length) {
      var missSteps = auraMissingSteps(d);
      if (missSteps.length) {
        return head + '<div class="cc-title-serif" style="text-align:center">Aura em formação</div>' +
          '<div class="cc-card" style="text-align:center"><p style="color:#5c4a33;font-size:13px">Ainda faltam respostas (' +
          missSteps.map(function (i) { return 'card ' + (i + 1); }).join(', ') +
          ') — sem elas não existe % honesto para mostrar.</p></div>' +
          '<button class="cc-btn-gold" onclick="window.EDDU_AURA_GO(' + missSteps[0] + ')">Responder o que falta</button>' +
          bottomBar(false) + '</div></div>';
      }
      var bundle = currentBundle();
      var aq = auraQuestionnaire(bundle);
      var aura = computeAuraDiagnostic({ questionnaire: d, professional: {}, appointments: bundle.appointments,
        checklistDone: latestGuide(bundle) ? checklistState(latestGuide(bundle)).done : [] });
      var deg = Math.round(aura.percent * 3.6);
      return head + '<div class="cc-title-serif" style="text-align:center">Seu resultado parcial 💛</div>' +
        '<div class="cc-card" style="text-align:center"><div class="cc-ring" style="margin:6px auto;background:conic-gradient(#c9a227 ' + deg + 'deg,rgba(201,162,39,.16) ' + deg + 'deg)">' +
        '<div class="cc-ring-in"><b>' + aura.percent + '%</b><small>Integridade parcial</small></div></div>' +
        '<div class="cc-excellent">' + esc(aura.label) + '</div>' +
        '<p style="color:#5c4a33;font-size:13px">Esse é o retrato pelos produtos e hábitos que você contou — composição × frequência. Na sua avaliação, o profissional faz a análise físico-química do fio e fecha o <b>resultado final</b>.</p>' +
        '<div style="text-align:left"><b style="color:#24103f;font-size:13px">O que mais pesou</b>' +
        aura.topFactors.map(function (f) { return '<div class="cc-factor"><span>' + esc(f.label) + '</span><b>' + (f.delta > 0 ? '+' : '') + f.delta + '</b></div>'; }).join('') + '</div></div>' +
        '<p id="cc-aq-error" role="alert" style="color:#b42318;font-weight:700"></p>' +
        '<button class="cc-btn-gold" onclick="window.EDDU_CONCEITO_SAVE_AURA&&window.EDDU_CONCEITO_SAVE_AURA()">Salvar meu resultado parcial</button>' +
        '<button class="cc-btn-gold" style="background:#fff;color:#8a6d1f;border:1px solid #e6cf8f" onclick="window.EDDU_AURA_GO(' + (AURA_STEPS.length - 1) + ')">← Voltar e revisar</button>' +
        bottomBar(false) + '</div></div>';
    }
    var st = AURA_STEPS[step], pct = Math.round((step + 1) / AURA_STEPS.length * 100);
    return head +
      '<div style="height:6px;background:#f3e6c2;border-radius:99px;margin:10px 0 4px"><div style="height:6px;width:' + pct + '%;background:linear-gradient(90deg,#e8c766,#c9a227);border-radius:99px"></div></div>' +
      '<p style="text-align:center;color:#8a6d1f;font-size:11.5px;font-weight:700;margin:2px 0">Card ' + (step + 1) + ' de ' + AURA_STEPS.length + '</p>' +
      '<div class="cc-card"><div class="cc-title-serif">' + esc(st.title) + '</div>' +
      '<p style="color:#7a6a55;font-size:12.5px;margin:2px 0 8px">' + esc(st.hint) + '</p>' + cards[step] +
      '<p id="cc-aq-step-error" role="alert" style="color:#b42318;font-weight:700;font-size:12.5px;margin:10px 0 0"></p></div>' +
      '<div style="display:flex;gap:10px;margin-top:12px">' +
      (step > 0 ? '<button class="cc-btn-gold" style="flex:1;background:#fff;color:#8a6d1f;border:1px solid #e6cf8f" onclick="window.EDDU_AURA_GO(' + (step - 1) + ')">← Voltar</button>' : '') +
      '<button class="cc-btn-gold" style="flex:2" onclick="window.EDDU_AURA_GO(' + (step + 1) + ')">' + (step === AURA_STEPS.length - 1 ? 'Ver meu resultado parcial ✨' : 'Continuar →') + '</button></div>' +
      bottomBar(false) + '</div></div>';
  }
  function auraProView() {
    var bundle = currentBundle();
    var aq = auraQuestionnaire(bundle), pro = aq ? aq.professional : {};
    var partial = aq ? computeAuraDiagnostic({ questionnaire: aq.answers, professional: {}, appointments: bundle.appointments }) : null;
    var sel = function (id, label, opts) { return '<label style="display:block;margin:12px 0 4px;font-weight:700;color:#5c4a33;font-size:13px">' + label + '</label><select id="cc-pro-' + id + '" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;font-size:14px">' +
      opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(pro[id] || '') === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; };
    var lv = [['', 'Não avaliado'], ['baixa', 'Baixa'], ['media', 'Média'], ['alta', 'Alta']];
    var overrides = (pro && pro.weightOverrides) || {};
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Aura Capilar · profissional</div>' +
      '<div class="cc-title-serif">Análise físico-química — ' + esc(firstName(bundle.client && bundle.client.name) || 'cliente') + '</div>' +
      (isRealClient() ? '' : clientPickerHtml('conceitoAuraPro')) +
      (partial && !partial.forming ? '<div class="cc-alert">Resultado parcial da cliente: <b>' + partial.percent + '%</b> (' + esc(partial.label) + '). Sua análise fecha o resultado final.</div>'
        : '<div class="cc-alert">Cliente ainda não concluiu a investigação por cards — o resultado final nasce do parcial + esta análise.</div>') +
      '<div class="cc-card">' +
      sel('resistance', 'Resistência do fio', lv) +
      sel('elasticity', 'Elasticidade (teste do fio molhado)', [['', 'Não testado'], ['alta', 'Estica e volta'], ['media', 'Retorno lento'], ['baixa', 'Não volta / quebra']]) +
      sel('porosity', 'Porosidade (cutícula)', lv) +
      sel('texture', 'Textura do fio', [['', 'Não avaliada'], ['fina', 'Fina'], ['media', 'Média'], ['grossa', 'Grossa']]) +
      sel('scalp', 'Couro cabeludo', [['', 'Não avaliado'], ['normal', 'Normal'], ['oleoso', 'Oleoso'], ['sensivel', 'Sensível/irritado'], ['seco', 'Seco']]) +
      sel('strandTest', 'Teste de mecha', [['', 'Não feito'], ['aprovado', 'Aprovado'], ['reprovado', 'Reprovado — química suspensa']]) +
      '<input id="cc-pro-incompatible" placeholder="Química incompatível (se houver)" value="' + esc(pro.incompatible || '') + '" style="width:100%;box-sizing:border-box;padding:11px;border:1px solid #e6cf8f;border-radius:11px;margin-top:12px;font-size:14px">' +
      '<details style="margin-top:12px"><summary style="color:#8a6d1f;font-weight:700;cursor:pointer;font-size:13px">Tabela de pesos (composição × frequência)</summary>' +
      AURA_WEIGHTS.map(function (w) {
        var val = overrides[w.id] != null ? overrides[w.id] : w.weight;
        return '<div class="cc-factor" style="align-items:center"><span>' + esc(w.label) + '<br><small>' + esc(w.note) + '</small></span>' +
          '<input type="number" min="-50" max="50" step="1" data-cc-weight="' + esc(w.id) + '" data-cc-weight-default="' + w.weight + '" value="' + esc(val) + '" aria-label="Peso de ' + esc(w.label) + '" style="width:64px;flex:none;padding:7px;border:1px solid #e6cf8f;border-radius:9px;text-align:center;font-weight:700"></div>';
      }).join('') +
      '<small style="color:#7a6a55">Pesos editáveis: o número ao lado é o delta final do fator quando ele entra no cálculo (base por categoria/ativo × frequência). Alterou, salvou — fica registrado como peso ajustado pelo profissional. Estimativa transparente; a avaliação presencial manda.</small></details></div>' +
      '<p id="cc-pro-error" role="alert" style="color:#b42318;font-weight:700"></p>' +
      '<button class="cc-btn-gold" onclick="window.EDDU_CONCEITO_SAVE_AURA_PRO&&window.EDDU_CONCEITO_SAVE_AURA_PRO()">Salvar análise e gerar resultado final</button>' +
      (isRealClient() ? bottomBar(false) : '') + '</div></div>';
  }
  /* Cliente real salva SÓ pela action escopada do dashboard dela (o servidor
     resolve quem ela é pelo token; nenhum client_id vai daqui). Staff salva
     no documento da cliente selecionada via Neon API. Erro real na tela. */
  async function clientDashboardAction(body) {
    var session = window.EDDU_NEON_REFRESH_SESSION ? await window.EDDU_NEON_REFRESH_SESSION() : null;
    var token = window.EDDU_NEON_GET_ACCESS_TOKEN ? await window.EDDU_NEON_GET_ACCESS_TOKEN()
      : (session && (session.session && session.session.token || session.token || session.access_token));
    if (!token) throw new Error('Sessão não encontrada — entre na sua conta para salvar.');
    var res = await fetch('/api/client/dashboard', {
      method: 'PATCH', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify(body)
    });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok || out.ok === false) throw new Error(out.message || out.error || ('Falha ao salvar (' + res.status + ')'));
    return out;
  }
  async function saveAuraPayload(mutator, errId) {
    var err = document.getElementById(errId);
    var bundle = currentBundle();
    var aq = auraQuestionnaire(bundle);
    var payload = { kind: 'aura_questionnaire', answers: aq ? aq.answers : {}, professional: aq ? aq.professional : {}, answered_at: new Date().toISOString() };
    mutator(payload);
    try {
      if (isRealClient()) {
        await clientDashboardAction({ action: 'save_aura_questionnaire', answers: payload.answers, partial_at: payload.partial_at || payload.answered_at });
        if (typeof window.EDDU_CLIENT_REFRESH === 'function') await window.EDDU_CLIENT_REFRESH();
        return true;
      }
      var clientId = bundle.client && bundle.client.id;
      if (!clientId || !window.EDDU_NEON_API) { if (err) err.textContent = 'Entre na sua conta para salvar — nesta prévia sem login nada é gravado.'; return false; }
      if (aq && aq.doc && aq.doc.id) { await window.EDDU_NEON_API.update('terms', aq.doc.id, { payload: payload }); aq.doc.payload = payload; }
      else await window.EDDU_NEON_API.insert('terms', { client_id: clientId, status: 'sent', sent_at: new Date().toISOString(), payload: payload });
      return true;
    } catch (e) { if (err) err.textContent = 'Erro real ao salvar: ' + (e && e.message || e); return false; }
  }
  window.EDDU_CONCEITO_SAVE_AURA = async function () {
    var d = window.EDDU_AURA_COLLECT();
    var err = document.getElementById('cc-aq-error');
    var missSteps = auraMissingSteps(d);
    if (missSteps.length) {
      if (err) err.textContent = 'Ainda faltam respostas (' + missSteps.map(function (i) { return 'card ' + (i + 1); }).join(', ') + ') — nada foi salvo.';
      return;
    }
    var ok = await saveAuraPayload(function (p) { p.answers = d; p.partial_at = new Date().toISOString(); }, 'cc-aq-error');
    if (ok) { resetAuraDraft(); if (window.toast) window.toast('Resultado parcial salvo 💛'); if (window.openSheet) window.openSheet('conceitoCliente'); mountHomes(true); }
  };
  window.EDDU_CONCEITO_SAVE_AURA_PRO = async function () {
    var err = document.getElementById('cc-pro-error');
    var v = function (id) { var e = document.getElementById('cc-pro-' + id); return e ? e.value : ''; };
    if (isRealClient()) { if (err) err.textContent = 'A análise físico-química é do profissional — nada foi salvo.'; return; }
    var pro = { resistance: v('resistance'), elasticity: v('elasticity'), porosity: v('porosity'),
      texture: v('texture'), scalp: v('scalp'), strandTest: v('strandTest'), incompatible: v('incompatible') };
    var filled = Object.keys(pro).some(function (k) { return String(pro[k] || '').trim() !== ''; });
    if (!filled) { if (err) err.textContent = 'Análise vazia não gera resultado final — preencha ao menos um campo da análise físico-química. Nada foi salvo.'; return; }
    var bundle = currentBundle(), aq = auraQuestionnaire(bundle);
    if (!aq || auraMissingSteps(aq.answers).length) {
      if (err) err.textContent = 'A cliente ainda não concluiu a investigação por cards — o resultado final nasce do parcial + esta análise. Nada foi salvo.';
      return;
    }
    var overrides = {};
    document.querySelectorAll('[data-cc-weight]').forEach(function (input) {
      var val = num(input.value), def = num(input.getAttribute('data-cc-weight-default'));
      if (isFinite(val) && val !== def) overrides[input.getAttribute('data-cc-weight')] = Math.max(-50, Math.min(50, Math.round(val)));
    });
    pro.weightOverrides = overrides;
    pro.analyzed_at = new Date().toISOString();
    var ok = await saveAuraPayload(function (p) { p.professional = pro; }, 'cc-pro-error');
    if (ok) { resetAuraDraft(); if (window.toast) window.toast('Resultado final da Aura gerado ✨'); if (window.openSheet) window.openSheet('conceitoMemoria'); mountHomes(true); }
  };
  function memoryView() {
    var selected = rememberSelectedClient();
    var picker = isRealClient() ? '' : clientPickerHtml('conceitoMemoria');
    if (!selected) return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Transformação Capilar</div><div class="cc-title-serif">Linha do Tempo</div>' + picker +
      '<div class="cc-card"><b>Sem clientes nesta prévia.</b><p style="color:#5c4a33">Em produção, escolha a cliente e veja aura, antes/depois e guia reais.</p></div></div></div>';
    var bundle = currentBundle();
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Memória do Fio — ' + esc(firstName(bundle.client && bundle.client.name)) + '</div>' + picker +
      auraCard(bundle) + '<button class="cc-btn-gold" onclick="openSheet(\'conceitoAuraPro\')">🔬 Análise físico-química (resultado final)</button>' + alertsHtml(bundle) + transformationHtml(bundle) + checklistHtml(bundle) +
      '<button class="cc-btn-gold" onclick="openSheet(\'conceitoMarketing\')">📸 Gerar card da transformação</button>' +
      (isRealClient() ? bottomBar(false) : '') + '</div></div>';
  }
  window.EDDU_CONCEITO_COPY_CAPTION = async function () {
    var area = document.getElementById('cc-caption');
    var err = document.getElementById('cc-caption-error');
    if (!area) return;
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('área de transferência indisponível neste navegador');
      await navigator.clipboard.writeText(area.value);
      if (err) err.textContent = '';
      if (window.toast) window.toast('Legenda copiada 💛');
    } catch (e) {
      area.focus(); area.select();
      if (err) err.textContent = 'Não consegui copiar automaticamente (' + (e && e.message || e) + '). A legenda ficou selecionada: toque e segure para copiar.';
      if (window.toast) window.toast('Cópia automática falhou — legenda selecionada para copiar na mão.');
    }
  };
  function marketingView() {
    var bundle = currentBundle();
    var pair = arr(bundle.gallery).filter(function (g) { return (g.before_ref || g.before) && (g.after_ref || g.after); })[0];
    var caption = shareCaption(firstName(bundle.client && bundle.client.name), pair && pair.title);
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Marketing nasce do atendimento</div>' +
      '<div class="cc-title-serif">Card da Transformação' + (bundle.client ? ' — ' + esc(firstName(bundle.client.name)) : '') + '</div>' +
      (isRealClient() ? '' : clientPickerHtml('conceitoMarketing')) +
      '<p style="color:#5c4a33">Pronto na identidade dourada — quem publica é você, o app nunca posta sozinho.</p>' +
      (pair ? '<div class="cc-points" style="text-align:center"><div class="cc-serif" style="font-size:24px;color:#fff">ED &amp; DU</div><div class="cc-eyebrow">Terapia da Beleza</div>' +
        '<div class="cc-ba-grid"><div class="cc-ba-col"><img data-cc-ba-before src="' + esc(pair.before_ref || pair.before) + '" alt="Antes"></div>' +
        '<div class="cc-ba-col"><img data-cc-ba-after src="' + esc(pair.after_ref || pair.after) + '" alt="Depois"></div></div>' +
        '<input class="cc-slider" type="range" min="0" max="100" value="50" aria-label="Deslizar antes e depois" oninput="window.EDDU_CONCEITO_BA_SLIDE&&window.EDDU_CONCEITO_BA_SLIDE(this)">' +
        '<p><b>Antes → Depois</b><br><small style="color:#cbb26a">' + esc(pair.title || 'Transformação registrada') + '</small></p></div>'
        : '<div class="cc-card"><b>Nenhum antes/depois com foto desta cliente ainda.</b><p style="color:#5c4a33">Ao concluir uma transformação e registrar as fotos dela, o card nasce aqui. Sem foto real, sem card inventado.</p></div>') +
      '<label>Legenda pronta</label><textarea id="cc-caption" rows="7" style="width:100%;box-sizing:border-box;border:1px solid #e6cf8f;border-radius:14px;padding:12px">' + esc(caption) + '</textarea>' +
      '<p id="cc-caption-error" role="alert" style="color:#b42318;font-weight:700;font-size:12.5px"></p>' +
      '<button class="cc-btn-gold" onclick="window.EDDU_CONCEITO_COPY_CAPTION&&window.EDDU_CONCEITO_COPY_CAPTION()">Copiar legenda</button>' +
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
    [['professional', 'cc-home-pro', isRealClient() ? clientView : cockpitView], ['client', 'cc-home-client', clientView]].forEach(function (cfg) {
      var section = document.getElementById(cfg[0]);
      var scroll = section && section.querySelector('.eddu-gold-scroll');
      if (!scroll) return;
      section.classList.add(cfg[1]);
      /* Home antiga oculta sem apagar o conceito: o scroll vive dentro de
         .v21-stage > #eddu-old-home, então esconder os filhos diretos da
         seção escondia o próprio palco (tela roxa vazia sem login, 21/12).
         Sobe do scroll até a seção: garante cada ancestral visível e
         esconde só os irmãos fora do caminho. */
      var node = scroll;
      while (node && node !== section) {
        if (node.style && node.style.display === 'none') node.style.display = '';
        var parent = node.parentElement;
        if (parent) Array.prototype.forEach.call(parent.children, function (child) {
          if (child !== node) child.style.display = 'none';
        });
        node = parent;
      }
      scroll.style.display = '';
      scroll.innerHTML = cfg[2]();
    });
    dedupeBottomBars();
  }
  window.EDDU_CONCEITO_HOME = mountHomes;

  function install() {
    mountHomes(false);
    if (typeof window.openSheet === 'function' && !window.openSheet.__ccDedupe) {
      var priorOpenSheet = window.openSheet;
      var wrappedOpenSheet = function () {
        var result = priorOpenSheet.apply(this, arguments);
        setTimeout(dedupeBottomBars, 0);
        return result;
      };
      wrappedOpenSheet.__ccDedupe = true;
      window.openSheet = wrappedOpenSheet;
    }
    if (!window.views || window.views.__edduConceitoInstalled) return;
    window.views.__edduConceitoInstalled = true;
    window.views.conceitoCockpit = cockpitView;
    window.views.conceitoCliente = clientView;
    window.views.conceitoMemoria = memoryView;
    window.views.conceitoMarketing = marketingView;
    window.views.conceitoAuraForm = auraFormView;
    window.views.conceitoAuraPro = auraProView;
    window.views.conceitoRituais = rituaisView;
    window.views.conceitoMeusProdutos = meusProdutosView;
    window.views.conceitoFavoritos = favoritosView;
    var priorMore = window.views.more;
    if (typeof priorMore === 'function') window.views.more = function () {
      if (isRealClient()) return priorMore();
      return '<div class="card" onclick="openSheet(\'conceitoCockpit\')" style="cursor:pointer;border:1.5px solid #d4af37"><b>🪷 Cockpit ED &amp; DU — conceito completo</b><p class="sub">Aura, memória do fio, agenda-rio, Orbe IA e dinheiro invisível</p></div>' + priorMore();
    };
    /* Card da Aura só no contexto da cliente (real ou ver-como-cliente):
       nunca injetado nos Documentos/Agendamentos do profissional. */
    ['documents', 'appointments'].forEach(function (view) {
      var prior = window.views[view];
      if (typeof prior === 'function') window.views[view] = function () {
        if (!isRealClient() && !window.__EDDU_CLIENT_PREVIEW_ID) return prior();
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
  /* Guarda anti-tela-vazia: se outro runtime re-esconder o palco da home
     ativa (ex.: ao dispensar o login), remonta o conceito na hora. */
  if (document.querySelector) setInterval(function () {
    dedupeBottomBars();
    var active = document.querySelector('#professional.active .cc-cockpit, #client.active .cc-client');
    if (!active) return;
    var rect = active.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) mountHomes(true);
  }, 1500);


  /* Agenda automática: ao abrir e a cada 10 min com o app aberto, puxa o
     calendário (endpoint idempotente, dedupe por UID no servidor). App
     fechado não sincroniza — sem fingir: status e erro reais no cockpit. */
  var lastSyncAt = 0, lastSyncAttemptAt = 0, syncing = false, lastSyncSignature = '';
  async function autoSyncCalendar(force) {
    if (syncing) return;
    if (!isAdmin()) return; // endpoint é de admin: cliente/staff comum não chama
    if (!force && !shouldAutoSync(lastSyncAttemptAt)) return;
    if (!window.EDDU_NEON_GET_ACCESS_TOKEN && !window.EDDU_NEON_REFRESH_SESSION) return;
    syncing = true;
    lastSyncAttemptAt = Date.now(); // sucesso OU erro: próxima só em 10 min
    try {
      var session = window.EDDU_NEON_REFRESH_SESSION ? await window.EDDU_NEON_REFRESH_SESSION() : null;
      var token = window.EDDU_NEON_GET_ACCESS_TOKEN ? await window.EDDU_NEON_GET_ACCESS_TOKEN()
        : (session && (session.session && session.session.token || session.token || session.access_token));
      if (!token) { lastSyncAttemptAt = 0; return; } // sem login: sem erro falso
      var res = await fetch('/api/agenda-approvals', { headers: { 'Authorization': 'Bearer ' + token }, credentials: 'same-origin' });
      var out = await res.json().catch(function () { return {}; });
      if (!res.ok || out.ok === false) throw new Error(out.message || out.error || ('Falha (' + res.status + ')'));
      lastSyncAt = Date.now();
      var ci = out.calendar_import || {};
      var pending = arr(out.pending).length;
      window.__EDDU_SYNC_STATUS = 'Agenda sincronizada às ' + fmtTime(new Date(lastSyncAt)) +
        ' · próxima automática em 10 min' + (pending ? ' · ' + pending + ' pedido(s) aguardando aprovação' : ' · nenhum pedido novo') +
        (ci.message ? ' · ' + ci.message : '');
      var signature = pending + '|' + (ci.message || '');
      if (signature !== lastSyncSignature) {
        lastSyncSignature = signature;
        mountHomes(true); // tela atualiza com pedidos novos, sem remontar à toa
      }
    } catch (e) {
      window.__EDDU_SYNC_STATUS = 'Erro real na sincronização da agenda: ' + (e && e.message || e) + ' · nova tentativa em 10 min.';
    } finally {
      syncing = false;
      var el = document.getElementById('cc-sync-status');
      if (el && window.__EDDU_SYNC_STATUS) el.textContent = window.__EDDU_SYNC_STATUS;
    }
  }
  window.EDDU_AUTO_SYNC_CALENDAR = autoSyncCalendar;
  setTimeout(function () { autoSyncCalendar(false); }, 6000);
  setInterval(function () { autoSyncCalendar(false); }, 60 * 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) autoSyncCalendar(false); });

  // Checklist vivo no contexto certo (cliente real = action escopada do
  // dashboard dela; staff = documento da cliente selecionada). Atualiza o
  // progresso no lugar, sem remontar a tela e perder contexto/scroll.
  document.addEventListener('change', async function (event) {
    var box = event.target && event.target.closest && event.target.closest('[data-cc-check]');
    if (!box) return;
    var guideId = box.getAttribute('data-cc-guide'), itemId = box.getAttribute('data-cc-check');
    var card = box.closest && box.closest('.cc-card');
    var errEl = card && card.querySelector('[data-cc-check-error]');
    var fail = function (message) {
      box.checked = !box.checked;
      if (errEl) errEl.textContent = message;
      if (window.toast) window.toast(message);
    };
    var bundle = currentBundle();
    var guide = latestGuide(bundle);
    if (!guide || String(guide.id) !== String(guideId)) {
      fail('Guia não encontrado neste contexto — marcação não salva.');
      return;
    }
    if (!isRealClient() && !window.EDDU_NEON_API) {
      fail('Entre na sua conta para gravar — nesta prévia sem login nada é salvo.');
      return;
    }
    var payload = JSON.parse(JSON.stringify(guide.payload || {}));
    var state = checklistState(guide);
    payload.homeCareChecklist = payload.homeCareChecklist || {};
    var done = arr(payload.homeCareChecklist[state.week]);
    var nextDone = box.checked ? Array.from(new Set(done.concat(itemId))) : done.filter(function (x) { return x !== itemId; });
    payload.homeCareChecklist[state.week] = nextDone;
    try {
      if (isRealClient()) {
        await clientDashboardAction({ action: 'home_care_checklist', guide_id: guide.id, id: guide.id,
          week: state.week, done: nextDone, item_id: itemId, checked: !!box.checked });
      } else {
        await window.EDDU_NEON_API.update('terms', guide.id, { payload: payload });
      }
      guide.payload = payload;
      if (errEl) errEl.textContent = '';
      var items = checklistFromGuide(guide);
      var doneCount = items.filter(function (i) { return nextDone.indexOf(i.id) >= 0; }).length;
      document.querySelectorAll('[data-cc-guide-progress="' + guide.id + '"]').forEach(function (el) {
        el.textContent = 'Progresso da semana: ' + doneCount + '/' + items.length + ' cuidados';
      });
      document.querySelectorAll('[data-cc-guide-bar="' + guide.id + '"]').forEach(function (el) {
        el.style.width = (items.length ? Math.round(doneCount / items.length * 100) : 0) + '%';
      });
      if (window.toast) window.toast(box.checked ? 'Cuidado registrado 💛' : 'Cuidado desmarcado.');
    } catch (e) {
      fail('Erro real ao gravar: ' + (e && e.message || e));
    }
  });
})();
