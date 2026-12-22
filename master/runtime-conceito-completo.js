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
  function isPreview() { return !isRealClient() && !!window.__EDDU_CLIENT_PREVIEW_ID; }
  function isUnlinkedClient() { var r = userRole(); return r === 'client_unlinked' || r === 'client_unverified'; }
  function isVipClient(row) { return !!row && (row.vip === true || row.is_vip === true || String(row.tier || row.plano || '').toLowerCase() === 'vip'); }
  function sessionName() {
    var sd = window.__EDDU_NEON_SESSION_DATA || {};
    var u = sd.user || (sd.session && sd.session.user) || (sd.data && sd.data.session && sd.data.session.user) || {};
    var meta = u.user_metadata || u.metadata || {};
    var name = String(window.__EDDU_USER_NAME || u.name || meta.name || meta.full_name || meta.display_name || '').trim();
    if (!name && u.email && isStaff()) { var local = String(u.email).split('@')[0].replace(/[._-]+/g, ' ').trim(); if (local && !/^\d+$/.test(local)) name = local; }
    return name;
  }
  function unreadNotifications() {
    var cd = window.__EDDU_CLIENT_DATA || {};
    var list = isRealClient() && Array.isArray(cd.notifications) ? cd.notifications : arr(data().notifications);
    return list.filter(function (n) { return n && !n.read_at; }).length;
  }
  function initialsOf(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }
  /* Foto real: ref do Drive vira data-eddu-photo (URL assinada pelo
     edduFillPhotoImgs existente); https direto; resto não vira <img>. */
  function photoImg(ref, cls, alt) {
    var r = String(ref || '');
    if (/^drive(-before|-after|-video)?:/.test(r))
      return '<img class="' + cls + '" data-eddu-photo="' + esc(r) + '" src="" alt="' + esc(alt || '') + '">';
    if (/^https:\/\//i.test(r))
      return '<img class="' + cls + '" src="' + esc(r) + '" alt="' + esc(alt || '') + '" onerror="this.style.display=\'none\'">';
    return '';
  }
  function fillPhotos() { if (typeof window.edduFillPhotoImgs === 'function') setTimeout(function () { window.edduFillPhotoImgs(); }, 30); }
  function serviceNamesOf(a) {
    var names = arr(a && a.services).map(function (x) { return x.name || x; }).filter(Boolean);
    if (names.length) return names;
    var links = arr(data().appointmentServices).filter(function (l) { return String(l.appointment_id) === String(a && a.id); });
    names = links.map(function (l) {
      var sv = arr(data().services).filter(function (x) { return String(x.id) === String(l.service_id); })[0];
      return sv && sv.name;
    }).filter(Boolean);
    if (names.length) return names;
    if (a && (a.service || a.service_name)) return [a.service || a.service_name];
    return [];
  }
  function professionalNameOf(a) {
    if (!a) return '';
    if (a.professional) return String(a.professional);
    var p = arr(data().professionals).filter(function (x) { return String(x.id) === String(a.professional_id); })[0];
    return p ? p.name : '';
  }
  function appointmentMinutes(a) {
    var start = new Date(a && (a.starts_at || a.date)), end = new Date(a && a.ends_at);
    if (!isNaN(start) && !isNaN(end) && end > start) return Math.round((end - start) / 60000);
    var links = arr(data().appointmentServices).filter(function (l) { return String(l.appointment_id) === String(a && a.id); });
    var mins = links.reduce(function (sum, l) {
      var sv = arr(data().services).filter(function (x) { return String(x.id) === String(l.service_id); })[0];
      return sum + num(l.duration_minutes || (sv && (sv.duration_minutes || sv.duration)));
    }, 0);
    if (mins > 0) return mins;
    var fromServices = arr(a && a.services).reduce(function (sum, x) { return sum + num(x.duration_minutes || x.duration); }, 0);
    return fromServices > 0 ? fromServices : null;
  }
  function appointmentEnd(a) {
    if (a && a.ends_at && !isNaN(new Date(a.ends_at))) return new Date(a.ends_at);
    var mins = appointmentMinutes(a), start = new Date(a && (a.starts_at || a.date));
    return mins && !isNaN(start) ? new Date(start.getTime() + mins * 60000) : null;
  }
  var STATUS_LABEL = { confirmed: 'Confirmada', confirmado: 'Confirmada', rescheduled: 'Reagendada', in_progress: 'Em atendimento', completed: 'Concluída', concluido: 'Concluída', requested: 'Aguardando aprovação', pendente: 'Aguardando aprovação', pending: 'Aguardando aprovação', cancelled: 'Cancelada', canceled: 'Cancelada', no_show: 'Não compareceu' };
  function statusLabel(a) {
    var st = String((a && a.status) || '').toLowerCase();
    return STATUS_LABEL[st] || (a && a.status) || 'Agendada';
  }
  function reservationMarker(notes) {
    var m = /\[whatsapp-ia:([a-z-]+)((?:\s+[^\]]*)?)\]/.exec(String(notes || ''));
    if (!m) return null;
    var fields = {};
    String(m[2] || '').trim().split(/\s+/).filter(Boolean).forEach(function (pair) {
      var eq = pair.indexOf('='); if (eq > 0) fields[pair.slice(0, eq)] = pair.slice(eq + 1);
    });
    return { state: m[1], fields: fields };
  }
  function isExpiredReservation(a, nowMs) {
    var marker = reservationMarker(a && a.notes);
    if (marker && marker.state === 'recusada') return true;
    if (marker && marker.fields.expira) {
      var exp = Date.parse(marker.fields.expira);
      if (isFinite(exp) && exp <= (nowMs || Date.now())) return true;
    }
    return false;
  }
  function selectedClientId() {
    if (isRealClient()) {
      var cd = window.__EDDU_CLIENT_DATA || {};
      return (cd.client && cd.client.id) || (window.__EDDU_CLIENT_PROFILE && window.__EDDU_CLIENT_PROFILE.id) || null;
    }
    var id = window.__EDDU_CONCEITO_CLIENT || window.__EDDU_CLIENT_PREVIEW_ID ||
      (window.__EDDU_CURRENT_CLIENT && window.__EDDU_CURRENT_CLIENT.id) || null;
    var clients = arr(data().clients);
    if (id && (!clients.length || clients.some(function (c) { return String(c.id) === String(id); }))) return id;
    return null; /* nunca cai na primeira cliente sem seleção explícita */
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
  /* Base de conhecimento por PRODUTO/LINHA (21/12, pedido do Carlos): a
     cliente NÃO responde pergunta técnica (ela não sabe se tem sulfato).
     Ela escolhe marca/linha/produto que usa; o sistema pontua sozinho pelos
     ATIVOS TÍPICOS estimados da categoria/linha (sulfato, petrolato,
     silicone, ácido) — estimativa transparente da categoria, nunca fórmula
     inventada de um produto específico. Linha manda mais que marca: palavra
     da linha (low-poo, antirresíduos, reconstrução…) ajusta o perfil. */
  var AURA_PRO_BRANDS=/wella|professionnel|kérastase|kerastase|truss|braé|brae|senscience|joico|redken|schwarzkopf|keune|profissional/i;
  function auraProductProfile(brand, line, kind){
    var b=String(brand||''), l=String(line||''), text=(b+' '+l).toLowerCase();
    var pro=AURA_PRO_BRANDS.test(b);
    var profile={tier:pro?'profissional':(/low-poo|co-wash|sólido|solido|natural/i.test(b)?'especial':'mercado'),
      sulfate:pro?'suave':'comum', petrolatum:!pro, silicone:!pro, acid:false, note:'ativos típicos estimados da categoria'};
    if(/low[- ]?poo|sem sulfato|liberado|co[- ]?wash|sólido|solido|natural/.test(text)){profile.sulfate='sem';profile.petrolatum=false;profile.silicone=false;profile.note='linha liberada/sem sulfato: limpeza suave, sem acúmulo típico';}
    if(/antirres|detox|clarif|limpeza profunda|purific/.test(text)){profile.sulfate='forte';profile.note='linha de limpeza profunda: detergente forte típico (SLS/SLES)';}
    if(/reconstru|queratina|prote[ií]na|acidific|vinagre|p\.?h\b/.test(text)){profile.acid=true;profile.note='linha de reconstrução/ácido: acumula no fio com uso repetido';}
    if(/nutri|óleo|oleo|argan|coco|manteiga|boom|cachos|cachead/.test(text)&&!pro){profile.petrolatum=true;profile.silicone=true;}
    if(kind==='mask'||kind==='leavein'){ if(!pro){profile.petrolatum=true;profile.silicone=true;} }
    if(/não sei|nao sei/.test(text)){profile.sulfate='comum';profile.petrolatum=false;profile.silicone=false;profile.note='marca não informada: peso médio de categoria';}
    return profile;
  }
  /* Coloração: numeração completa do dia — alturas 1.0 a 12.x, reflexos
     .0–.8 e duplos, corretores/neutralizadores e oxidante. */
  var COLOR_HEIGHTS=[[1,'Preto'],[2,'Castanho escuríssimo'],[3,'Castanho escuro'],[4,'Castanho médio'],[5,'Castanho claro'],[6,'Loiro escuro'],[7,'Loiro médio'],[8,'Loiro claro'],[9,'Loiro claríssimo'],[10,'Loiro claríssimo especial'],[11,'Superclareador'],[12,'Superclareador especial']];
  var COLOR_REFLEXES=[['0','Natural'],['1','Acinzentado'],['2','Irisado'],['3','Dourado'],['4','Acobreado'],['5','Acaju'],['6','Vermelho'],['7','Marrom'],['8','Pérola'],['11','Cinza intenso'],['22','Irisado intenso'],['33','Dourado intenso'],['44','Cobre intenso'],['66','Vermelho intenso'],['71','Marrom acinzentado'],['73','Marrom dourado'],['31','Dourado acinzentado'],['13','Cinza dourado']];
  var COLOR_NUMBERS=[]; COLOR_HEIGHTS.forEach(function(h){COLOR_REFLEXES.forEach(function(r){COLOR_NUMBERS.push(h[0]+'.'+r[0]);});});
  var COLOR_CORRECTORS=['0.1 corretor cinza/azul','0.2 corretor irisado/violeta','0.3 corretor dourado/amarelo','0.4 corretor cobre/laranja','0.5 corretor acaju','0.6 corretor vermelho','0.7 corretor marrom','0.8 corretor pérola','0.11 neutralizador azul intenso','0.22 neutralizador violeta intenso','000 reforçador de clareamento','Tonalizante (sem amônia)','Descolorante/pó descolorante'];
  var COLOR_OXIDANTS=['6 vol (1,8%)','10 vol (3%)','20 vol (6%)','30 vol (9%)','40 vol (12%)'];
  function parseColorNumber(v){var m=/^(1[0-2]|[1-9])\.(\d{1,2})$/.exec(String(v||'').trim());return m?{height:Number(m[1]),reflex:m[2]}:null;}
  function colorNumberOptionsHtml(selected){
    return '<option value="">Sem coloração hoje / não registrar</option>'+COLOR_HEIGHTS.map(function(h){
      return '<optgroup label="'+h[0]+'.x — '+esc(h[1])+'">'+COLOR_REFLEXES.map(function(r){
        var n=h[0]+'.'+r[0];return '<option value="'+n+'"'+(String(selected||'')===n?' selected':'')+'>'+n+' — '+esc(h[1])+' '+esc(r[1].toLowerCase())+'</option>';
      }).join('')+'</optgroup>';
    }).join('');
  }
  function colorSelectHtml(id,selected,extra){
    return '<select id="'+id+'" '+(extra||'')+' style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;font-size:14px">'+colorNumberOptionsHtml(selected)+'</select>';
  }
  function freqFactor(perWeek){ var n=num(perWeek); if(n<=0)return 0; if(n<1)return .3; if(n<=1)return .6; if(n<=3)return 1; if(n<=6)return 1.25; return 1.5; }
  function computeAuraDiagnostic(input){
    input=input||{}; var q=input.questionnaire||null, pro=input.professional||{};
    var appointments=arr(input.appointments);
    var proAnswered=!!(pro.resistance||pro.porosity||pro.elasticity||pro.strandTest||pro.incompatible||pro.texture||pro.scalp||pro.breakage||pro.massLoss||pro.ends||pro.hairLoss||pro.dandruff||pro.colorNumber||pro.diagnosis);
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
      /* Pontuação automática pelo produto/linha escolhido — nenhuma
         pergunta técnica para a cliente. Resposta antiga (sulfate etc.)
         de parcial já salvo continua valendo, sem ser perguntada de novo. */
      var prof=auraProductProfile(brand,q.shampooLine,'shampoo');
      if(q.shampooType==='lowpoo') prof.sulfate='sem';
      var sid=prof.sulfate==='sem'?'shampoo_lowpoo':prof.sulfate==='forte'?'shampoo_sulfato'
        :prof.sulfate==='suave'?'shampoo_profissional':(brand?'shampoo_comum':null);
      if(sid) add(sid, weightOf(sid)*ff, 'Shampoo: '+brand+(q.shampooLine?' — '+q.shampooLine:'')+' · '+wash+'x/semana ('+prof.note+')');
      if(prof.silicone&&sid!=='shampoo_lowpoo') add('silicone_shampoo', weightOf('silicone')*.4*ff, 'Silicone típico da categoria do shampoo/linha · acúmulo estimado');
      if(q.sulfate&&prof.sulfate!=='forte') add('shampoo_sulfato', weightOf('shampoo_sulfato')*ff*.6, 'Sulfato forte SLS/SLES · '+wash+'x/semana');
      if(wash>=7||q.washDaily) add('lavagem_diaria', weightOf('lavagem_diaria'));
      // rotina: condicionador/máscara/leave-in/óleo
      var mask=num(q.maskFrequency); if(mask>=1) add('mascara', Math.min(4,2+mask), 'Máscara de tratamento '+mask+'x/semana');
      /* Máscara/condicionador e finalizador: a cliente escolhe o produto;
         petrolato/silicone típicos da categoria pontuam sozinhos. */
      if(q.maskBrand&&!/não uso|nao uso/i.test(q.maskBrand)){
        var mp=auraProductProfile(q.maskBrand,q.maskLine,'mask');
        if(mp.petrolatum) add('petrolato', weightOf('petrolato')*.7*freqFactor(mask||2), 'Petrolato/parafina típico de '+q.maskBrand+' (categoria) · acúmulo estimado');
        if(mp.silicone) add('silicone', weightOf('silicone')*.7*freqFactor(mask||2), 'Silicone típico de '+q.maskBrand+' (categoria) · acúmulo estimado');
        if(mp.acid) add('acidificante_mascara', weightOf('acidificante')*.5*freqFactor(mask||2), 'Máscara de reconstrução/ácido ('+q.maskBrand+') · acumula com repetição');
      }
      if(q.leaveIn) add('leavein', 2, 'Leave-in/proteção no dia a dia');
      var finish=String(q.finishProduct||'');
      if(/óleo reparador|oleo reparador|reparador de pontas/i.test(finish)) add('oleo_diario',-3,'Óleo reparador de pontas diário (silicone/petrolato típico da categoria)');
      else if(/creme para pentear|ativador/i.test(finish)) add('finalizador',-2,'Creme para pentear/ativador diário (acúmulo típico da categoria)');
      else if(q.oilDaily) add('oleo_diario', q.oilType==='petrolato'?-3:-1, 'Óleo finalizador diário'+(q.oilType==='petrolato'?' (base petrolato)':''));
      if(q.petrolatum&&!q.maskBrand) add('petrolato', weightOf('petrolato')*freqFactor(num(q.petrolatumFrequency)||3));
      if(q.silicone&&!q.maskBrand) add('silicone', weightOf('silicone')*freqFactor(num(q.siliconeFrequency)||3));
      /* Reconstrução em casa pelo NOME do produto que ela comprou. */
      var recF=q.reconstructionFrequency!=null?num(q.reconstructionFrequency)
        :(q.acidifierFrequency!=null?num(q.acidifierFrequency):(q.acidifier?3:0));
      var recP=String(q.reconstructionProduct||'');
      if(recF>0&&!/nenhum|não uso|nao uso/i.test(recP)){
        var acidLike=/acidific|vinagre|queratina/i.test(recP)||!recP;
        add('acidificante', weightOf('acidificante')*(acidLike?1:.5)*freqFactor(recF),
          (recP?recP:'Acidificante/ácido em casa')+' · '+recF+'x/semana (acumula no fio)');
      }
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
      var hsType=String(q.straighteningType||'');
      if(hsF>0&&!/henê|hene|guanidina|hidróxido|hidroxido/i.test(hsType)) add('progressiva_casa', weightOf('progressiva_casa')*(hsF>=3?1.3:1),
        (hsType||'Progressiva')+' em casa'+(q.homeStraighteningName?': '+q.homeStraighteningName+' (estimativa por categoria)':'')+' · '+hsF+'x no período');
      /* Formol nunca é perguntado: só entra se o nome do produto que ela
         escreveu trouxer a palavra (ou resposta antiga já salva). */
      if(q.formaldehyde||/formol|formalde/i.test(String(q.homeStraighteningName||''))) add('formol', weightOf('formol'), 'Produto com formol/derivados (pelo nome informado)');
      if(q.hene||/henê|hene|guanidina|hidróxido|hidroxido/i.test(hsType)) add('hene_guanidina', weightOf('hene_guanidina'),
        (hsType||'Henê / guanidina / hidróxido')+' no histórico (incompatível com várias químicas)');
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
    /* Tricologia/estrutura profunda (análise do profissional) */
    if(pro.breakage==='alta') add('pro_quebra',-12,'Tricologia: quebra alta ao pentear/manipular');
    if(pro.breakage==='media') add('pro_quebra',-5,'Tricologia: quebra média');
    if(pro.massLoss==='alta') add('pro_massa',-10,'Estrutura: perda de massa alta (fio oco/fino nas pontas)');
    if(pro.massLoss==='media') add('pro_massa',-4,'Estrutura: perda de massa média');
    if(pro.ends==='danificadas') add('pro_pontas',-5,'Pontas danificadas/duplas: corte de limpeza indicado');
    if(pro.ends==='ressecadas') add('pro_pontas',-2,'Pontas ressecadas');
    if(pro.hairLoss==='alta') add('pro_queda',-6,'Tricologia: queda alta relatada/observada — investigar causa');
    if(pro.hairLoss==='media') add('pro_queda',-3,'Tricologia: queda média');
    if(pro.dandruff==='alta') add('pro_descamacao',-4,'Couro cabeludo: descamação/caspa alta');
    if(pro.dandruff==='media') add('pro_descamacao',-2,'Couro cabeludo: descamação média');
    var cn=parseColorNumber(pro.colorNumber);
    if(cn) add('pro_coloracao_dia', cn.height>=9?-7:cn.height>=7?-4:-2,
      'Coloração do dia: numeração '+pro.colorNumber+(pro.colorCorrector?' + '+pro.colorCorrector:'')+(pro.oxidant?' · oxidante '+pro.oxidant:'')+(cn.height>=9?' (altura alta = clareamento forte)':''));
    /* Ficha do salão alimenta o FINAL: última anamnese (fragilidade e
       numeração registrada) entra só com análise do profissional — o
       parcial continua sendo só os cards da cliente. */
    if(proDone){
      var lastAnam=arr(input.anamneses).slice().sort(function(a,b){return new Date(b.created_at||0)-new Date(a.created_at||0);})[0];
      if(lastAnam){
        if(FRAGILE.test(String(lastAnam.analysis||'')+' '+String(lastAnam.private_notes||'')))
          add('ficha_fragilidade',-6,'Ficha do salão: fragilidade registrada na última anamnese');
        var fm=/[Nn]umera[cç][aã]o:\s*(1[0-2]|[1-9])\.(\d{1,2})/.exec(String(lastAnam.private_formula||''));
        if(fm&&!cn){var fh=Number(fm[1]);add('ficha_coloracao',fh>=9?-5:fh>=7?-3:-1,'Ficha do salão: última numeração registrada '+fm[1]+'.'+fm[2]);}
      }
    }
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
    if (!anamneses.length && !input.hasAura) alerts.push({ level: 'info', text: 'Sem anamnese registrada: a memória do fio começa na primeira avaliação.' });
    if (!anamneses.length && input.hasAura) alerts.push({ level: 'ok', text: 'Aura registrada — a memória do fio já começou. A anamnese completa entra na próxima avaliação.' });
    if (!alerts.length) alerts.push({ level: 'ok', text: 'Nenhum risco registrado nas regras atuais. Avaliação presencial continua mandando.' });
    return alerts;
  }
  function hairMemory(input) {
    input = input || {}; var events = [];
    arr(input.anamneses).forEach(function (a) { events.push({ at: a.created_at || a.date, kind: 'Anamnese', title: a.objective || 'Avaliação registrada', detail: '' }); });
    arr(input.appointments).forEach(function (a) { events.push({ at: a.starts_at || a.date, kind: 'Atendimento', title: arr(a.services).map(function (s) { return s.name || s; }).join(', ') || a.service || 'Atendimento', detail: a.professional || '' }); });
    arr(input.gallery).forEach(function (g) { events.push({ at: g.created_at, kind: 'Antes/depois', title: g.title || 'Transformação registrada', detail: g.caption || '', before: g.before_ref || g.before || null, after: g.after_ref || g.after || null }); });
    arr(input.commands).filter(function (c) { return ['paid','completed','closed','paga'].indexOf(String(c.status || '').toLowerCase()) >= 0; }).forEach(function (c) { events.push({ at: c.created_at, kind: 'Comanda', title: arr(c.items).map(function (i) { return i.description; }).filter(Boolean).join(', ') || 'Serviços/produtos', detail: c.total != null ? money(c.total) : '' }); });
    return events.filter(function (e) { return e.at; }).sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
  }
  function checklistFromGuide(guide) {
    var payload = guide && (guide.payload || guide) || {};
    var items = arr(payload.items);
    return items.map(function (i, idx) { return { id: String(i.id || idx), name: i.name || 'Item do guia', how: i.how || '', category: i.category || '' }; });
  }
  /* Encaixes honestos (restauração 21/12): por profissional, só futuro,
     dentro do expediente seg–sáb 09–19 (mesmo padrão da agenda), fim =
     início+duração, descanso de 15 min dos dois lados, bloqueios fora,
     melhor serviço (maior valor) que cabe na janela. Sem profissional ou
     sem duração conhecida: nenhum número é inventado. */
  var WORKING_HOURS = { 0: null, 1: [9, 19], 2: [9, 19], 3: [9, 19], 4: [9, 19], 5: [9, 19], 6: [9, 19] };
  var REST_MINUTES = 15;
  function appointmentOccupies(a, nowMs) {
    var st = String((a && a.status) || '').toLowerCase();
    if (['confirmed', 'confirmado', 'rescheduled', 'in_progress', 'completed', 'concluido'].indexOf(st) >= 0) return true;
    if (st === 'requested' || st === 'pendente' || st === 'pending') return !isExpiredReservation(a, nowMs);
    return false;
  }
  function suggestedSlots(appointments, services, now, opts) {
    now = now || new Date(); opts = opts || {};
    var hours = WORKING_HOURS[now.getDay()];
    if (!hours) return [];
    var today = dayKey(now);
    var open = new Date(now); open.setHours(hours[0], 0, 0, 0);
    var close = new Date(now); close.setHours(hours[1], 0, 0, 0);
    var priced = arr(services).map(function (sv) {
      return { name: sv.name || sv.nome, price: num(sv.price_base != null ? sv.price_base : sv.price),
        minutes: num(sv.duration_minutes || sv.duration) };
    }).filter(function (sv) { return sv.name && sv.price > 0 && sv.minutes > 0; })
      .sort(function (a, b) { return b.price - a.price; });
    if (!priced.length) return [];
    var todays = arr(appointments).filter(function (a) {
      return dayKey(a.starts_at || a.date) === today && appointmentOccupies(a, now.getTime());
    });
    var professionals = arr(opts.professionals).filter(function (x) { return x && x.active !== false; });
    if (!professionals.length) {
      var seen = {};
      todays.forEach(function (a) { if (a.professional_id) seen[String(a.professional_id)] = { id: a.professional_id, name: a.professional || '' }; });
      professionals = Object.keys(seen).map(function (k) { return seen[k]; });
    }
    if (!professionals.length) return []; /* sem profissional conhecido, encaixe é incerto */
    var blocks = arr(opts.blocks).filter(function (b) {
      var bd = b.date || (b.starts_at ? dayKey(b.starts_at) : '');
      return String(bd).slice(0, 10) === today;
    });
    var slots = [];
    professionals.forEach(function (prof) {
      var busy = [];
      todays.filter(function (a) { return String(a.professional_id || '') === String(prof.id); }).forEach(function (a) {
        var start = new Date(a.starts_at || a.date);
        var mins = num(a.duration_minutes) || null;
        var end = a.ends_at ? new Date(a.ends_at) : (mins ? new Date(start.getTime() + mins * 60000) : null);
        if (!isNaN(start) && end && !isNaN(end) && end > start) busy.push({ start: start, end: end, rest: true });
      });
      blocks.filter(function (b) { return !b.professional_id || String(b.professional_id) === String(prof.id); }).forEach(function (b) {
        var start = b.starts_at ? new Date(b.starts_at) : new Date(today + 'T' + (b.start || '00:00') + ':00');
        var end = b.ends_at ? new Date(b.ends_at) : new Date(today + 'T' + (b.end || '00:00') + ':00');
        if (!isNaN(start) && !isNaN(end) && end > start) busy.push({ start: start, end: end, rest: false });
      });
      busy.sort(function (a, b) { return a.start - b.start; });
      var cursor = open, cursorRest = false;
      var gaps = [];
      busy.forEach(function (b) {
        if (b.start > cursor) gaps.push({ from: cursor, fromRest: cursorRest, to: b.start, toRest: b.rest });
        if (b.end > cursor) { cursor = b.end; cursorRest = b.rest; }
      });
      if (close > cursor) gaps.push({ from: cursor, fromRest: cursorRest, to: close, toRest: false });
      gaps.forEach(function (g) {
        var start = new Date(Math.max(g.from.getTime() + (g.fromRest ? REST_MINUTES * 60000 : 0), now.getTime()));
        var end = new Date(g.to.getTime() - (g.toRest ? REST_MINUTES * 60000 : 0));
        var minutes = Math.floor((end - start) / 60000);
        if (minutes < 30) return;
        var fit = priced.filter(function (sv) { return sv.minutes <= minutes; })[0] || null;
        if (!fit) return;
        slots.push({ from: start.toISOString(), to: end.toISOString(), minutes: minutes,
          service: fit.name, serviceMinutes: fit.minutes, value: fit.price,
          professional_id: prof.id, professional: prof.name || '' });
      });
    });
    return slots.sort(function (a, b) { return new Date(a.from) - new Date(b.from); });
  }
  var PAID_STATUSES = ['paid', 'paga', 'pago', 'recebido', 'received', 'confirmed', 'payed', 'settled', 'approved'];
  function isPaidStatus(st) { return PAID_STATUSES.indexOf(String(st || '').toLowerCase()) >= 0; }
  var OPEN_COMMAND_STATUSES = ['open', 'aberta', 'aberto', 'awaiting_payment', 'payment_pending', 'pendent', 'pendente'];
  function isOpenCommand(c) { return OPEN_COMMAND_STATUSES.indexOf(String((c && c.status) || 'open').toLowerCase()) >= 0; }
  function dayMoney(input) {
    input = input || {}; var today = dayKey(new Date());
    var received = arr(input.payments).filter(function (pay) {
      var hist = (pay.metadata && pay.metadata.kind === 'historical_consolidated') || pay.gateway === 'historico';
      return isPaidStatus(pay.status) && !hist && dayKey(pay.paid_at || pay.updated_at || pay.created_at || pay.date) === today;
    }).reduce(function (sum, pay) { return sum + num(pay.amount != null ? pay.amount : pay.value); }, 0);
    var open = arr(input.commands).filter(isOpenCommand);
    var pending = open.reduce(function (sum, c) { return sum + num(c.total != null ? c.total : c.subtotal); }, 0);
    var goal = num(input.goal);
    return { received: received, pending: pending, openCommands: open.length, goal: goal || null,
      goalPct: goal > 0 ? Math.min(100, Math.round(received / goal * 100)) : null };
  }
  function paidInRange(d, fromDay, toDay) {
    var inRange = function (v) { var k = dayKey(v); return k && k >= fromDay && k <= toDay; };
    var tx = arr(d.financialTransactions).filter(function (x) {
      return x.direction === 'in' && x.type !== 'bank_statement' && isPaidStatus(x.status) && inRange(x.paid_at || x.due_date || x.created_at);
    });
    if (tx.length) return tx.reduce(function (n, x) { return n + num(x.amount); }, 0);
    return arr(d.commands).filter(function (c) {
      return isPaidStatus(c.status) && inRange(c.paid_at || c.closed_at || c.updated_at || c.created_at);
    }).reduce(function (n, c) { return n + num(c.total != null ? c.total : c.subtotal); }, 0);
  }
  /* Desempenho Comercial mensal: meta ÚNICA do salão = mês anterior
     real + 10%, critério pago — o mesmo do Financeiro/gestão
     (21/12/2026). Sem venda real no mês anterior, meta null: nenhum
     R$ 7.000 inventado. Stats hoje/semana dos dados reais. */
  function performanceStats(d, now, rating) {
    d = d || {}; now = now || new Date();
    var today = dayKey(now);
    var monthStart = today.slice(0, 8) + '01';
    var prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    var prevStart = dayKey(prev);
    var prevEnd = dayKey(new Date(now.getFullYear(), now.getMonth(), 0));
    var monthSales = paidInRange(d, monthStart, today);
    var prevSales = paidInRange(d, prevStart, prevEnd);
    var hasHistory = arr(d.commands).some(function (c) {
      return !/cancel/i.test(String(c.status || '')) && dayKey(c.created_at || c.updated_at) && dayKey(c.created_at || c.updated_at) < monthStart;
    }) || arr(d.financialTransactions).some(function (x) {
      return x.direction === 'in' && isPaidStatus(x.status) && dayKey(x.paid_at || x.created_at) && dayKey(x.paid_at || x.created_at) < monthStart;
    });
    var meta = prevSales > 0 ? Math.round(prevSales * 1.10) : null;
    var weekStartDate = new Date(now); weekStartDate.setHours(0, 0, 0, 0);
    weekStartDate.setDate(weekStartDate.getDate() - weekStartDate.getDay());
    var weekStart = dayKey(weekStartDate);
    var appts = arr(d.appointments).filter(function (a) { return !/cancel|no_show/i.test(String(a.status || '')); });
    var todayAppts = appts.filter(function (a) { return dayKey(a.starts_at || a.date) === today; }).length;
    var weekClients = {};
    appts.forEach(function (a) {
      var k = dayKey(a.starts_at || a.date);
      if (k && k >= weekStart && k <= today && a.client_id) weekClients[String(a.client_id)] = true;
    });
    return { monthSales: monthSales, prevSales: prevSales, meta: meta,
      pct: meta ? Math.min(100, Math.round(monthSales / meta * 100)) : null,
      todayAppts: todayAppts, weekClients: Object.keys(weekClients).length,
      weekRevenue: paidInRange(d, weekStart, today),
      rating: rating ? String(rating).replace('.', ',') : null };
  }
  function approvalsPending(appointments, now) {
    now = now || new Date();
    return arr(appointments).filter(function (a) {
      var st = String(a.status || '').toLowerCase();
      if (['requested', 'pendente', 'pending', 'aguardando'].indexOf(st) < 0) return false;
      if (isExpiredReservation(a, now.getTime())) return false;
      var start = new Date(a.starts_at || a.date);
      return isNaN(start) || start >= new Date(now.getTime() - 864e5);
    }).length;
  }
  function lowStockCount(products) {
    return arr(products).filter(function (prod) {
      if (!prod || prod.active === false) return false;
      var stock = num(prod.stock), min = num(prod.minimum_stock);
      return stock <= 0 || (min > 0 && stock <= min);
    }).length;
  }
  function shareCaption(clientName, service) {
    return '✨ Transformação ED & DU | Terapia da Beleza ✨\n' + (service ? service + ' com calma, exclusividade e memória do fio. ' : 'Beleza com calma, exclusividade e memória do fio. ') +
      'Quer viver o seu momento? Chama a gente no WhatsApp e conta o que você quer fazer no cabelo — a gente avalia a agenda com carinho e te responde. 💛\n#TerapiaDaBeleza #VilaRomana #SaoPaulo #Cabelo';
  }

  var AURA_STEPS=[
    {id:'shampoo',title:'Seu shampoo',hint:'Só escolha o produto que você usa — nada de pergunta técnica. A gente estima os ativos típicos da marca/linha.'},
    {id:'lavagem',title:'Lavagem',hint:'Quantas vezes você lava multiplica o efeito do produto.'},
    {id:'rotina',title:'Sua rotina em casa',hint:'Escolha os produtos que você usa: máscara/condicionador e finalizador.'},
    {id:'acumulo',title:'Reconstrução em casa',hint:'Produto de reconstrução que você comprou, pelo nome dele — e quantas vezes usa.'},
    {id:'calor',title:'Calor',hint:'Chapinha e secador: frequência e proteção.'},
    {id:'quimicas',title:'Químicas de cor',hint:'Coloração e descoloração no seu histórico.'},
    {id:'alisamento',title:'Alisamento em casa',hint:'O tipo de produto que você usou em casa, pelo nome dele.'},
    {id:'ambiente',title:'Mar, piscina e sol',hint:'E se você segue o guia do salão.'}
  ];
  /* Respostas mínimas por card: Continuar só avança com o card respondido
     (checkbox desmarcado é resposta "não"; select vazio não é resposta). */
  var AURA_REQUIRED = [
    [{ field: 'shampooBrand', label: 'qual shampoo você usa' }],
    [{ field: 'washFrequency', label: 'quantas vezes lava por semana' }],
    [{ field: 'maskFrequency', label: 'frequência da máscara em casa' }],
    [{ field: 'reconstructionFrequency', label: 'frequência do produto de reconstrução em casa' }],
    [{ field: 'heatFrequency', label: 'frequência de chapinha/secador' }],
    [{ field: 'bleachSessions', label: 'descoloração/mechas no histórico' }, { field: 'colorFrequency', label: 'frequência da coloração' }],
    [{ field: 'homeStraighteningFrequency', label: 'progressiva/selagem em casa' }],
    [{ field: 'seaPoolFrequency', label: 'frequência de mar/piscina/sol' }]
  ];
  function auraStepMissing(d, step) {
    return arr(AURA_REQUIRED[step]).filter(function (r) {
      if (!d) return true;
      if (r.field === 'reconstructionFrequency' && d.acidifierFrequency != null && String(d.acidifierFrequency).trim() !== '') return false;
      return d[r.field] == null || String(d[r.field]).trim() === '';
    });
  }
  function auraMissingSteps(d) {
    var out = [];
    AURA_STEPS.forEach(function (_, i) { if (auraStepMissing(d, i).length) out.push(i); });
    return out;
  }
  window.EDDU_CONCEITO = { computeAura: computeAura, predictiveAlerts: predictiveAlerts, hairMemory: hairMemory,
    checklistFromGuide: checklistFromGuide, suggestedSlots: suggestedSlots, dayMoney: dayMoney, shareCaption: shareCaption, performanceStats: performanceStats, approvalsPending: approvalsPending, lowStockCount: lowStockCount, isPreview: isPreview, isVipClient: isVipClient, bottomBarHtml: bottomBar,
    computeAuraDiagnostic: computeAuraDiagnostic, AURA_SHAMPOOS: AURA_SHAMPOOS, AURA_WEIGHTS: AURA_WEIGHTS, auraProductProfile: auraProductProfile, COLOR_NUMBERS: COLOR_NUMBERS, COLOR_CORRECTORS: COLOR_CORRECTORS, COLOR_OXIDANTS: COLOR_OXIDANTS, parseColorNumber: parseColorNumber, colorNumberOptionsHtml: colorNumberOptionsHtml, shouldAutoSync: shouldAutoSync, freqFactor: freqFactor, AURA_STEPS: AURA_STEPS,
    auraStepMissing: auraStepMissing, auraMissingSteps: auraMissingSteps, fichaHtml: fichaHtml, isRealClient: isRealClient, isStaff: isStaff, isAdmin: isAdmin, isLoggedIn: isLoggedIn, selectedClientId: selectedClientId, rolebarHtml: rolebar };

  var AUTO_SYNC_MS = 10 * 60 * 1000;
  function shouldAutoSync(lastAt, now) { now = now || Date.now(); return !lastAt || (now - lastAt) >= AUTO_SYNC_MS; }
  /* ---------- dados ---------- */
  function data() { return window.data || {}; }
  function clientBundle(clientId) {
    var d = data(), cd = window.__EDDU_CLIENT_DATA || {};
    if (!clientId && cd.client) return { client: cd.client, appointments: arr(cd.appointments), anamneses: arr(cd.anamneses),
      gallery: arr(cd.beforeAfterGallery).slice().sort(function (a, b) { return new Date(b.created_at || 0) - new Date(a.created_at || 0); }),
      commands: arr(cd.commands), documents: arr(cd.documents), points: cd.loyaltyPoints };
    var byClient = function (rows) { return arr(rows).filter(function (r) { return String(r.client_id || r.clientId || '') === String(clientId); }); };
    var client = arr(d.clients).filter(function (c) { return String(c.id) === String(clientId); })[0] || null;
    var loyalty = byClient(d.loyaltyAccounts)[0];
    return { client: client, appointments: byClient(d.appointments), anamneses: byClient(d.anamneses),
      gallery: byClient(d.beforeAfterGallery).slice().sort(function (a, b) { return new Date(b.created_at || 0) - new Date(a.created_at || 0); }),
      commands: byClient(d.commands), documents: byClient(d.terms),
      points: loyalty ? num(loyalty.points_balance) : (client ? 0 : null) };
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
    var d = data(), selected = selectedClientId();
    var sorted = arr(d.clients).slice().sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'); });
    return '<label>Cliente</label><select id="cc-client-picker-' + esc(view) + '" onchange="window.EDDU_CONCEITO_SELECT_CLIENT(this.value,\'' + esc(view) + '\')" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;font-size:14px;margin:4px 0 10px">' +
      '<option value=""' + (!selected ? ' selected' : '') + '>Escolha a cliente…</option>' +
      (sorted.length ? sorted.map(function (c) { return '<option value="' + esc(c.id) + '"' + (String(c.id) === String(selected) ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('')
        : '<option value="" disabled>Nenhuma cliente no cadastro ainda</option>') + '</select>';
  }
  window.EDDU_CONCEITO_SELECT_CLIENT = function (id, view) {
    var client = arr(data().clients).filter(function (c) { return String(c.id) === String(id); })[0] || null;
    window.__EDDU_CONCEITO_CLIENT = client ? client.id : null;
    window.__EDDU_CURRENT_CLIENT = client ? { id: client.id, name: client.name } : null;
    if (isPreview() && client) {
      window.__EDDU_CLIENT_PREVIEW_ID = client.id;
      window.__EDDU_CLIENT_PREVIEW_NAME = client.name;
      if (window.edduSyncViewAsClient) window.edduSyncViewAsClient();
    }
    if (view && window.openSheet) window.openSheet(view);
    mountHomes(true);
  };
  function chooseClientHtml(view, title) {
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">ED &amp; DU</div>' +
      '<div class="cc-title-serif">' + esc(title) + '</div>' + clientPickerHtml(view) +
      '<div class="cc-card"><b>Escolha a cliente para ver os dados dela.</b>' +
      '<p style="color:#5c4a33">Nada é mostrado de outra cliente sem você escolher — nem a primeira da lista.</p></div>' +
      bottomBar(false) + '</div></div>';
  }
  function previewBannerHtml() {
    if (!isPreview()) return '';
    var name = window.__EDDU_CLIENT_PREVIEW_NAME || firstName((currentBundle().client || {}).name) || 'cliente';
    return '<div class="cc-preview-seal" role="status"><span>Vendo como <b>' + esc(name) + '</b> · pré-visualização do salão</span>' +
      '<button type="button" onclick="window.EDDU_CONCEITO_SWITCH(\'professional\')">Área do profissional</button></div>';
  }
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
    'body.sheet-open #eddu-client-assistant-fab{z-index:1002!important}' +
    '#professional.cc-home-pro .eddu-gold-scroll,#client.cc-home-client .eddu-gold-scroll{height:100%;overflow-y:auto;padding:0!important;gap:0!important;scrollbar-width:none;background:none!important}' +
    '#professional.cc-home-pro .eddu-gold-scroll::-webkit-scrollbar,#client.cc-home-client .eddu-gold-scroll::-webkit-scrollbar{display:none}' +
    /* cliente marfim/creme compacto */
    '.cc-client{background:linear-gradient(175deg,#fffdf7,#fdf6e7 55%,#f9edd2);min-height:100%;max-width:681px;margin:0 auto;padding:calc(14px + env(safe-area-inset-top)) 16px 92px;color:#2a1245}' +
    '.cc-rolebar{display:flex;gap:6px;align-items:center;margin-bottom:10px}.cc-rolebar button{border:1px solid rgba(201,162,39,.55);background:rgba(255,255,255,.06);color:#e8c766;border-radius:999px;padding:4px 12px;font-size:10.5px;font-weight:700;cursor:pointer}.cc-rolebar button.on{background:linear-gradient(180deg,#f3d27a,#c9a227);color:#24103f}.cc-rolebar .cc-signin{margin-left:auto}' +
    '.cc-client .cc-rolebar button{background:#fffaf0;color:#8a6d1f}.cc-client .cc-rolebar button.on{background:linear-gradient(180deg,#f3d27a,#c9a227);color:#24103f}' +
    '.cc-hello{display:flex;align-items:center;gap:10px}.cc-hello img,.cc-avatar{width:38px;height:38px;border-radius:50%;object-fit:cover;border:1.5px solid #c9a227;background:radial-gradient(circle at 35% 30%,#fff3c4,#c9a227);display:flex;align-items:center;justify-content:center;font-size:16px;color:#2a1245;flex:none}' +
    '.cc-hello h2{font-family:' + SERIF + ';font-size:17px!important;line-height:1.2!important;margin:0!important;font-weight:600;color:#24103f;overflow-wrap:anywhere}.cc-hello p{margin:1px 0 0;color:#8a7a5f;font-size:11px}' +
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
    '.cc-cockpit{background:radial-gradient(115% 62% at 50% 0%,#34145c,#160826 72%);min-height:100%;max-width:681px;margin:0 auto;padding:calc(14px + env(safe-area-inset-top)) 16px 92px;color:#f5ead0}' +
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
    '.cc-title-serif{font-family:' + SERIF + ';font-size:18px;color:#24103f;margin:2px 0 3px;font-weight:600}' +
    /* restaurações 21/12: alvos >=44, selos, órbita, barra contextual */
    '.cc-rolebar button{min-height:44px;padding:4px 14px}' +
    '.cc-hello-icons button{min-width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;position:relative}' +
    '.cc-badge{position:absolute;top:2px;right:0;min-width:17px;height:17px;border-radius:99px;background:#b42318;color:#fff;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 4px}' +
    '.cc-vip{display:inline-block;vertical-align:middle;margin-left:6px;padding:3px 9px;border-radius:999px;background:linear-gradient(180deg,#fdf3c4,#d4af37);color:#2a1245;font:800 10px/1.3 Arial,sans-serif;letter-spacing:1px}' +
    '.cc-preview-seal{display:flex;gap:8px;align-items:center;justify-content:space-between;background:linear-gradient(180deg,#fdf3c4,#f3d97a);border:1px solid #c9a227;color:#2a1245;border-radius:12px;padding:6px 8px 6px 12px;margin-bottom:10px;font-size:12px}' +
    '.cc-preview-seal button{min-height:44px;border:1px solid #8a6d1f;background:#fffaf0;color:#5c430a;border-radius:99px;padding:6px 12px;font-weight:800;cursor:pointer;white-space:nowrap}' +
    '.cc-preview-note{color:#8a6d1f;background:#fdf3d7;border:1px solid #ecd9a8;border-radius:10px;padding:8px 10px;font-size:12px;font-weight:600}' +
    '.cc-bottombar{width:min(100vw,681px);left:50%;right:auto;transform:translateX(-50%)}' +
    '.cc-bottombar button{min-height:48px;min-width:44px;flex:1;padding:2px 0}.cc-bottombar button[aria-current="page"]{color:#8a6d1f;font-weight:800}' +
    '.cc-cockpit .cc-bottombar button[aria-current="page"]{color:#f3d27a}' +
    '.cc-bottombar.cc-hidden{display:none!important}' +
    '.cc-bottombar .cc-lotus-center{flex:none;width:52px;height:52px}' +
    '.cc-shortcuts button{min-height:64px;min-width:44px;flex:1}.cc-shortcuts span{width:44px;height:44px;box-shadow:inset 0 -3px 6px rgba(120,85,0,.35),inset 0 2px 3px rgba(255,255,255,.9),0 4px 10px rgba(120,90,20,.28)}' +
    '.cc-actions button,.cc-actions2 button{min-height:44px}' +
    '.cc-btn-gold{min-height:44px}' +
    '.cc-orbit{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}' +
    '.cc-orbit button{background:rgba(255,255,255,.05);border:1px solid rgba(201,162,39,.38);border-radius:14px;padding:10px 4px 8px;color:#f5ead0;font-size:10.5px;font-weight:700;cursor:pointer;min-height:76px;line-height:1.25;position:relative}' +
    '.cc-orbit .cc-3d{display:flex;width:40px;height:40px;margin:0 auto 5px;border-radius:50%;box-shadow:inset 0 -4px 7px rgba(60,35,0,.45),inset 0 2px 3px rgba(255,255,255,.75),0 4px 10px rgba(0,0,0,.4);align-items:center;justify-content:center;color:#fff}' +
    '.cc-orbit .cc-3d svg{width:20px;height:20px}' +
    '.cc-orbit .cc-stock-badge{position:absolute;top:6px;right:8px;min-width:19px;height:19px;border-radius:99px;background:#b42318;color:#fff;font-size:10.5px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 5px}' +
    '.cc-agenda-row{width:100%;background:none;border:0;border-bottom:1px solid rgba(201,162,39,.16);text-align:left;cursor:pointer;min-height:56px;font:inherit}' +
    '.cc-orb{display:block;background:none;border:0;padding:0}' +
    '.cc-orb:focus-visible,.cc-bottombar button:focus-visible,.cc-orbit button:focus-visible{outline:2px solid #f3d27a;outline-offset:2px}' +
    '.cc-perf{display:block;width:100%;text-align:left;background:rgba(255,255,255,.045);border:1px solid rgba(201,162,39,.38);border-radius:15px;padding:11px 13px;margin-top:11px;color:#f5ead0;cursor:pointer;font:inherit;min-height:44px}' +
    '.cc-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:9px}' +
    '.cc-stat{background:rgba(255,255,255,.05);border:1px solid rgba(201,162,39,.3);border-radius:12px;padding:8px 6px;text-align:center;min-width:0}' +
    '.cc-stat b{font-family:' + SERIF + ';font-size:13.5px;color:#fff;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.cc-stat small{color:#cbb26a;font-size:9px;display:block;line-height:1.25}' +
    'body.sheet-open .sheet:has(.cc-wrap){padding:10px 10px calc(84px + env(safe-area-inset-bottom))}' +
    'body.sheet-open .sheet:has(.cc-wrap) .close{margin:2px 2px 6px auto;position:relative;z-index:2}';
  document.head.appendChild(style);

  function auraCard(bundle) {
    var guide = latestGuide(bundle);
    var aq = auraQuestionnaire(bundle);
    var aura = computeAura({ questionnaire: aq && aq.answers, professional: aq && aq.professional, anamneses: bundle.anamneses, appointments: bundle.appointments, commands: bundle.commands,
      checklistDone: guide ? checklistState(guide).done : [] });
    if (aura.forming) return '<div class="cc-card"><div class="cc-eyebrow">Aura Capilar</div>' + (isPreview() ? '<p class="cc-preview-note">Pré-visualização do salão — leitura da Aura dela.</p>' : '') + '<div class="cc-aura-flex">' +
      '<div class="cc-ring" style="border:3px dashed #c9a227"><div class="cc-ring-in"><b style="font-size:16px">Aura em<br>formação</b></div></div>' +
      '<div><p style="margin:0;color:#5c4a33">Responda o questionário rápido e descubra a integridade do seu fio.</p></div></div>' +
      '<button class="cc-btn-gold" onclick="openSheet(\'conceitoAuraForm\')">Responder em 1 minuto</button><button class="cc-btn-gold" onclick="window.EDDU_AURA_V5&&window.EDDU_AURA_V5.open()">🧪 Motor Cosmético V5 — analisar produtos (Novex, INCI, OCR)</button></div>';
    var deg = Math.round(aura.percent * 3.6);
    var trend = aura.factors.filter(function (f) { return f.delta > 0 && /terapia|home care|checklist|guia|tratamento/i.test(f.label || ''); }).reduce(function (s, f) { return s + f.delta; }, 0);
    return '<div class="cc-card"><div class="cc-eyebrow">Aura Capilar</div><div class="cc-aura-flex">' +
      '<div class="cc-ring" style="background:conic-gradient(#c9a227 ' + deg + 'deg,rgba(201,162,39,.16) ' + deg + 'deg)">' +
      '<div class="cc-ring-in"><b>' + aura.percent + '%</b><small>Saúde Capilar</small></div></div>' +
       '<div><div class="cc-excellent">' + esc(aura.label) + ' </div>' +
      (aura.stage ? '<div class="cc-up" style="background:' + (aura.stage === 'final' ? '#e7f6ec;color:#1e7a46' : '#fdf3d7;color:#8a6d1f') + '">' + (aura.stage === 'final' ? 'Resultado final · análise do profissional' : 'Resultado parcial · falta a análise do profissional') + '</div>' : '') +
      '<p style="margin:5px 0;color:#5c4a33;font-size:13px">Seu cabelo está mais forte, brilhante e equilibrado.</p>' +
      (trend ? '<div class="cc-up">↗ +' + trend + ' pontos de recuperação (terapia e cuidados)</div>' : '') + '</div></div>' +
      '<details style="margin-top:10px"><summary style="color:#8a6d1f;font-weight:700;font-size:13px;cursor:pointer">Ver diagnóstico completo ›</summary>' +
      aura.factors.map(function (f) { return '<div class="cc-factor"><span>' + esc(f.label) + '</span><b>' + (f.delta > 0 ? '+' : '') + f.delta + '</b></div>'; }).join('') + '</details>' +
      '<button class="cc-btn-gold" onclick="window.EDDU_AURA_V5&&window.EDDU_AURA_V5.open()">🧪 Motor Cosmético V5 — analisar produtos (Novex, INCI, OCR)</button></div>';
  }
  function alertsHtml(bundle) {
    return predictiveAlerts(Object.assign({}, bundle, { hasAura: !!(auraQuestionnaire(bundle) && auraQuestionnaire(bundle).answers) })).map(function (a) {
      var color = a.level === 'alto' ? '#b91c1c' : a.level === 'medio' ? '#b45309' : a.level === 'ok' ? '#1e9e57' : '#6b21a8';
      return '<div class="cc-alert" style="border-left:5px solid ' + color + '"><b style="color:' + color + '">' +
        (a.level === 'ok' ? '✓ Memória do fio' : 'Memória do fio') + '</b><p style="margin:5px 0;color:#5c4a33">' + esc(a.text) + '</p>' +
        '<small style="color:#7a6a55">Regra transparente do salão — não é diagnóstico médico; a avaliação presencial manda.</small></div>';
    }).join('');
  }
  function checklistHtml(bundle) {
    var guide = latestGuide(bundle);
    if (!guide) {
      var cta = '';
      if (!isRealClient() && bundle.client && bundle.client.id)
        cta = '<button class="cc-btn-gold" onclick="window.edduOpenHomeCare&&window.edduOpenHomeCare(\'' + esc(bundle.client.id) + '\')">Gerar guia home care para ' + esc(firstName(bundle.client.name)) + '</button>';
      else if (isRealClient())
        cta = '<button class="cc-btn-gold" onclick="window.salonWA&&window.salonWA()">Pedir meu guia no WhatsApp</button>';
      return '<div class="cc-card"><div class="cc-eyebrow">Guia Home Care</div><p style="color:#5c4a33">Guia ainda não gerado. Quando o salão gerar o seu, ele vira checklist vivo aqui.</p>' + cta + '</div>';
    }
    var items = checklistFromGuide(guide), state = checklistState(guide);
    var doneCount = items.filter(function (i) { return state.done.indexOf(i.id) >= 0; }).length;
    var pct = items.length ? Math.round(doneCount / items.length * 100) : 0;
    return '<div class="cc-card"><div style="display:flex;justify-content:space-between;align-items:baseline"><b class="cc-serif" style="font-size:19px;color:#24103f">Guia Home Care</b><button type="button" style="background:none;border:0;color:#8a6d1f;font-weight:700;cursor:pointer;padding:0" onclick="openSheet(\'documents\')">Ver tudo ›</button></div>' +
      '<p style="margin:3px 0;color:#7a6a55;font-size:13px">Personalizado para você · semana de ' + esc(fmtDay(state.week)) + '</p>' +
      (isPreview() ? '<p class="cc-preview-note">Pré-visualização: leitura apenas — a marcação é da cliente, na conta dela. Nada é gravado por ela aqui.</p>'
        : !isRealClient() ? '<p class="cc-preview-note">Você está marcando pela cliente' + (bundle.client ? ' (' + esc(firstName(bundle.client.name)) + ')' : '') + ' — fica registrado no guia dela.</p>' : '') +
      items.map(function (i) {
        var done = state.done.indexOf(i.id) >= 0;
        return '<label class="cc-check"><input type="checkbox" data-cc-check="' + esc(i.id) + '" data-cc-guide="' + esc(guide.id || '') + '"' + (done ? ' checked' : '') + (isPreview() ? ' disabled aria-disabled="true"' : '') + '>' +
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
    var baImg = function (ref, which, label) {
      var img = photoImg(ref, '', label);
      return img ? img.replace('<img ', '<img data-cc-ba-' + which + ' ') : '<div class="cc-ba-ph">' + lotusSvg(54) + '</div>';
    };
    var ba = pair
      ? '<div class="cc-ba-grid"><div class="cc-ba-col"><div class="cc-eyebrow">Antes</div>' + baImg(pair.before_ref || pair.before, 'before', 'Antes') + '</div>' +
        '<div class="cc-ba-slider-col"><i></i><b></b><i></i></div>' +
        '<div class="cc-ba-col"><div class="cc-eyebrow">Depois</div>' + baImg(pair.after_ref || pair.after, 'after', 'Depois') + '</div></div>' +
        '<p style="color:#7a6a55;font-size:11.5px;text-align:center;margin:6px 0 0">Mais recente' + (pair.created_at ? ' · ' + esc(fmtDay(pair.created_at)) : '') + (pair.title ? ' · ' + esc(pair.title) : '') + '</p>' +
        '<input class="cc-slider" type="range" min="0" max="100" value="50" aria-label="Deslizar antes e depois" oninput="window.EDDU_CONCEITO_BA_SLIDE&&window.EDDU_CONCEITO_BA_SLIDE(this)">' +
        (arr(bundle.gallery).length > 1 ? '<details style="margin-top:8px"><summary style="color:#8a6d1f;font-weight:700;font-size:13px;cursor:pointer;min-height:44px;display:flex;align-items:center">Histórico de transformações (' + arr(bundle.gallery).length + ')</summary>' +
          arr(bundle.gallery).slice(1).map(function (g) {
            return '<div class="cc-factor" style="border-top:1px solid #f0e2ba;padding:8px 0"><span><b>' + esc(g.title || 'Transformação registrada') + '</b></span><small>' + esc(fmtDay(g.created_at)) + '</small></div>';
          }).join('') + '</details>' : '')
      : '<div class="cc-ba-grid"><div class="cc-ba-col"><div class="cc-eyebrow">Antes</div><div class="cc-ba-ph">' + lotusSvg(54) + '</div></div>' +
        '<div class="cc-ba-slider-col"><i></i><b></b><i></i></div>' +
        '<div class="cc-ba-col"><div class="cc-eyebrow">Depois</div><div class="cc-ba-ph">' + lotusSvg(54) + '</div></div></div>' +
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
    return arr(bundle.appointments).filter(function (a) {
      var st = String(a.status || '').toLowerCase();
      if (['cancelled', 'canceled', 'cancelado', 'completed', 'concluido', 'no_show'].indexOf(st) >= 0) return false;
      if (isExpiredReservation(a, now)) return false;
      var start = new Date(a.starts_at || a.date);
      var end = a.ends_at ? new Date(a.ends_at) : new Date(start.getTime() + 60 * 60000);
      if (st === 'in_progress') return end >= now && start <= now + 12 * 3600000 && start.toDateString() === new Date(now).toDateString();
      return start >= now - 15 * 60000;
    }).sort(function (a, b) { return new Date(a.starts_at || a.date) - new Date(b.starts_at || b.date); })[0] || null;
  }
  function pendingTerm(bundle) {
    return arr(bundle.documents).filter(function (doc) {
      var p = doc.payload || {};
      var kind = p.kind || doc.kind;
      if (kind === 'home_care_guide' || kind === 'aura_questionnaire') return false;
      return !doc.signed_at && !(p.signature && p.signature.signed_at) && !/assinado|signed/i.test(String(doc.status || ''));
    }).sort(function (a, b) { return new Date(b.created_at || b.sent_at || 0) - new Date(a.created_at || a.sent_at || 0); })[0] || null;
  }
  /* Barra inferior contextual (restauração): nunca removida do DOM —
     dedupe vira hide por contexto; fechar folha/switchRole restaura a
     barra da home ativa. Início da cliente = fechar folha + topo. */
  function bottomBar(dark, current) {
    if (dark) {
      var item = function (key, label, ico, onclick) {
        return '<button type="button"' + (current === key ? ' aria-current="page"' : '') + ' onclick="' + onclick + '">' + icon(ico) + label + '</button>';
      };
      return '<div class="cc-bottombar" data-cc-bottombar="pro" role="navigation" aria-label="Navegação profissional">' +
        item('home', 'Visão Geral', 'home', 'window.EDDU_CONCEITO_GO_HOME&&window.EDDU_CONCEITO_GO_HOME()') +
        item('agenda', 'Agenda', 'calendar', "openSheet('agenda')") +
        '<button type="button" class="cc-lotus-center" aria-label="Orbe IA — toque para abrir, segure para falar" title="Toque para abrir · segure para falar com a IA" onpointerdown="window.EDDU_CONCEITO_ORB_DOWN(event)" onpointerup="window.EDDU_CONCEITO_ORB_UP(event)" onpointerleave="window.EDDU_CONCEITO_ORB_UP(event)" onpointercancel="window.EDDU_CONCEITO_ORB_UP(event)" onclick="window.EDDU_CONCEITO_ORB_CLICK(event)">' + icon('lotus') + '</button>' +
        item('clients', 'Clientes', 'users', "openSheet('clients')") +
        item('finance', 'Financeiro', 'money', "openSheet('finance')") +
        item('more', 'Mais', 'menu', "openSheet('more')") + '</div>';
    }
    var citem = function (key, label, ico, onclick) {
      return '<button type="button"' + (current === key ? ' aria-current="page"' : '') + ' onclick="' + onclick + '">' + icon(ico) + label + '</button>';
    };
    return '<div class="cc-bottombar" data-cc-bottombar="client" role="navigation" aria-label="Navegação da cliente">' +
      citem('home', 'Início', 'home', 'window.EDDU_CONCEITO_GO_HOME&&window.EDDU_CONCEITO_GO_HOME()') +
      citem('agenda', 'Agenda', 'calendar', "openSheet('appointments')") +
      '<button type="button" class="cc-lotus-center" aria-label="Minha Aura" onclick="window.EDDU_CONCEITO_GO_AURA&&window.EDDU_CONCEITO_GO_AURA()">' + icon('lotus') + '</button>' +
      citem('payments', 'Pagamentos', 'card', "openSheet('payments')") +
      citem('documents', 'Documentos', 'doc', "openSheet('documents')") + '</div>';
  }
  window.EDDU_CONCEITO_GO_HOME = function () {
    if (window.closeSheet) window.closeSheet();
    mountHomes(false);
    var active = document.querySelector && document.querySelector('section.active .eddu-gold-scroll');
    if (active) active.scrollTop = 0;
    if (window.scrollTo) window.scrollTo(0, 0);
    dedupeBottomBars();
  };
  window.EDDU_CONCEITO_GO_AURA = function () {
    if (window.closeSheet) window.closeSheet();
    mountHomes(false);
    var card = document.querySelector && document.querySelector('#client.active .cc-card, section.active .cc-card');
    if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    dedupeBottomBars();
  };
  function sheetIsOpen() {
    var shade = document.getElementById && document.getElementById('shade');
    return !!(shade && shade.classList && shade.classList.contains('show'));
  }
  function dedupeBottomBars() {
    if (!document.querySelectorAll) return;
    var bars = document.querySelectorAll('.cc-bottombar');
    if (!bars.length) return;
    var open = sheetIsOpen();
    var keep = null;
    Array.prototype.forEach.call(bars, function (b) {
      var inSheet = b.closest && b.closest('#view');
      var inActive = b.closest && b.closest('section.active');
      if (open && inSheet) keep = b;
      else if (!open && inActive) keep = b;
    });
    if (!keep) {
      Array.prototype.forEach.call(bars, function (b) {
        if (!keep && b.closest && b.closest('section.active')) keep = b;
      });
    }
    keep = keep || bars[bars.length - 1];
    Array.prototype.forEach.call(bars, function (b) {
      var hide = b !== keep;
      if (b.classList) b.classList.toggle('cc-hidden', hide);
      b.style.display = hide ? 'none' : '';
      if (hide) b.setAttribute('aria-hidden', 'true'); else b.removeAttribute('aria-hidden');
    });
  }
  function rolebar(active) {
    var signin = isLoggedIn() ? '' :
      '<button type="button" class="cc-signin" onclick="window.__EDDU_NEON_AUTH_REQUIRED&&window.__EDDU_NEON_AUTH_REQUIRED()">Entrar</button>';
    if (isRealClient()) return '<div class="cc-rolebar"><button type="button" class="on" aria-current="page">Cliente</button></div>';
    if (!isStaff()) {
      return '<div class="cc-rolebar"><button type="button" class="' + (active === 'professional' ? 'on' : '') + '" onclick="window.EDDU_CONCEITO_SWITCH(\'professional\')">Profissional</button>' +
        '<button type="button" class="' + (active === 'client' ? 'on' : '') + '" onclick="window.EDDU_CONCEITO_SWITCH(\'client\')">Cliente</button>' + signin + '</div>';
    }
    if (active === 'client' && isPreview()) {
      return '<div class="cc-rolebar"><button type="button" class="on" aria-current="page">Ver como cliente</button></div>' + previewBannerHtml();
    }
    return '<div class="cc-rolebar">' +
      '<button type="button" class="' + (active === 'professional' ? 'on' : '') + '"' + (active === 'professional' ? ' aria-current="page"' : '') + ' onclick="window.EDDU_CONCEITO_SWITCH(\'professional\')">Profissional</button>' +
      '<button type="button" class="' + (active === 'client' ? 'on' : '') + '" onclick="window.EDDU_CONCEITO_SWITCH(\'client\')">Ver como cliente</button>' + signin + '</div>';
  }
  window.EDDU_CONCEITO_SWITCH = function (role) {
    if (isRealClient() && role === 'professional') {
      if (window.toast) window.toast('Sua conta é de cliente — a área do profissional não abre por aqui.');
      return;
    }
    if (role === 'client' && isStaff() && !isPreview()) {
      /* Ver como cliente passa pelo seletor real: escolher seta preview. */
      if (window.openSheet) { window.openSheet('clientPreviewPicker'); return; }
    }
    if (role === 'professional') {
      window.__EDDU_CLIENT_PREVIEW_ID = null;
      window.__EDDU_CLIENT_PREVIEW_NAME = null;
      if (window.edduSyncViewAsClient) window.edduSyncViewAsClient();
      if (document.body && document.body.classList) document.body.classList.remove('eddu-view-as-client');
    }
    if (window.switchRole) window.switchRole(role);
    if (window.closeSheet) window.closeSheet();
    mountHomes(true);
    dedupeBottomBars();
  };
  window.EDDU_CONCEITO_VISITOR_BOOKING = function () {
    try {
      var url = new URL(window.location.href);
      url.searchParams.set('entry', 'agendar');
      window.history.pushState(null, '', url.pathname + url.search + url.hash);
    } catch (e) { /* sem URL: abre o login, que tem o botão visitante */ }
    if (window.__EDDU_NEON_AUTH_REQUIRED) window.__EDDU_NEON_AUTH_REQUIRED();
    else if (window.toast) window.toast('Entre ou continue como visitante para agendar.');
  };
  window.EDDU_CONCEITO_NEW_COMMAND = function () {
    /* Carlos 22/12: área Comandas abre listando as abertas (layout
       desenhado); Nova Comanda é o botão visível dentro da lista. */
    window.__EDDU_COMMAND_MODE = 'list';
    window.__EDDU_COMMAND_FILTER = 'open';
    if (window.openSheet) window.openSheet('command');
  };
  window.EDDU_CONCEITO_OPEN_COMMANDS = function () {
    window.__EDDU_COMMAND_MODE = 'list';
    window.__EDDU_COMMAND_FILTER = 'open';
    if (window.openSheet) window.openSheet('command');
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
    whatsapp: '<path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z"/><path d="M9 8.5c0 3.5 3 6.5 6.5 6.5l1-2-2.5-1.2-1 .8a5.6 5.6 0 0 1-2.3-2.3l.8-1L10.3 6.8z"/>',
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
  function visitorView() {
    var unlinked = isUnlinkedClient();
    return '<div class="cc-wrap"><div class="cc-client">' +
      rolebar('client') +
      '<div style="text-align:center;padding-top:6px">' + lotusSvg(76) +
      '<div class="cc-eyebrow">ED &amp; DU · Terapia da Beleza</div>' +
      '<div class="cc-title-serif" style="font-size:22px">' + (unlinked ? 'Falta concluir seu cadastro' : 'Seu ritual de beleza começa aqui') + '</div>' +
      '<p style="color:#5c4a33;font-size:13px;margin:6px 0 0">' + (unlinked
        ? 'Você já entrou — conclua o cadastro (CPF e data de nascimento) para ver sua Aura, seus Lotus Points e agendar.'
        : 'Agende como visitante ou entre na sua conta para ver sua Aura Capilar, seus Lotus Points e seu guia home care.') + '</p></div>' +
      '<div class="cc-card"><div class="cc-eyebrow">Agendar um horário</div>' +
      '<p style="color:#5c4a33;font-size:13px">Sem conta ainda? Continue como visitante: a gente cria seu acesso na hora e avalia a agenda com carinho — nada é confirmado sem a aprovação do salão.</p>' +
      '<button type="button" class="cc-btn-gold" onclick="window.EDDU_CONCEITO_VISITOR_BOOKING&&window.EDDU_CONCEITO_VISITOR_BOOKING()">' + (unlinked ? 'Concluir cadastro e agendar' : 'Agendar como visitante') + '</button>' +
      '<button type="button" class="cc-btn-gold" style="background:#fff;color:#8a6d1f;border:1px solid #e6cf8f" onclick="window.__EDDU_NEON_AUTH_REQUIRED&&window.__EDDU_NEON_AUTH_REQUIRED()">Entrar na minha conta</button>' +
      '<button type="button" class="cc-btn-gold" style="background:#1da851;color:#fff" onclick="window.salonWA&&window.salonWA()">Falar no WhatsApp do salão</button></div>' +
      '<div class="cc-card"><div class="cc-eyebrow">Aura Capilar · Lotus Points</div>' +
      '<p style="color:#5c4a33;font-size:13px">Sua Aura e seus pontos nascem dos seus atendimentos reais — aparecem aqui depois que você entrar. Nada fingido para visitante.</p></div>' +
      bottomBar(false, 'home') + '</div></div>';
  }
  function clientView() {
    if (!isRealClient() && !isPreview() && !isStaff()) return visitorView();
    if (isUnlinkedClient()) return visitorView();
    if (isStaff() && !isPreview() && !selectedClientId()) {
      /* Staff na home da cliente sem escolher: estado honesto, sem cair
         na primeira cliente da lista. */
      return '<div class="cc-wrap"><div class="cc-client">' + rolebar('client') +
        '<div class="cc-card"><div class="cc-eyebrow">Ver como cliente</div>' +
        '<p style="color:#5c4a33">Escolha qual cliente você quer ver — pontos, documentos e pagamentos dela, sem misturar com outra.</p>' +
        '<button type="button" class="cc-btn-gold" onclick="openSheet(\'clientPreviewPicker\')">Escolher cliente</button></div>' +
        bottomBar(false, 'home') + '</div></div>';
    }
    var bundle = clientHomeBundle();
    var name = firstName(bundle.client && bundle.client.name) || 'você';
    var vip = isVipClient(bundle.client);
    var next = nextAppointment(bundle);
    var nextPending = next && ['requested', 'pendente', 'pending', 'aguardando'].indexOf(String(next.status || '').toLowerCase()) >= 0;
    var hour = new Date().getHours(), greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
    var photoRef = bundle.client && (bundle.client.photo_url || bundle.client.avatar_url || bundle.client.profile_photo_url || bundle.client.photo);
    var photo = photoImg(photoRef, '', 'Foto de ' + name);
    var points = bundle.points == null ? null : num(bundle.points);
    var unread = unreadNotifications();
    var term = pendingTerm(bundle);
    var guide = latestGuide(bundle);
    var nextEnd = next ? appointmentEnd(next) : null;
    var nextMins = next ? appointmentMinutes(next) : null;
    fillPhotos();
    return '<div class="cc-wrap"><div class="cc-client">' +
      rolebar('client') +
      '<div class="cc-hello">' +
      '<button type="button" aria-label="Meu perfil" title="Meu perfil" style="background:none;border:0;padding:0;cursor:pointer;min-width:44px;min-height:44px;display:flex;align-items:center" onclick="openSheet(\'v44Profile\')">' +
      (photo ? photo.replace('<img ', '<img style="width:38px;height:38px;border-radius:50%;object-fit:cover;border:1.5px solid #c9a227" ')
             : '<span class="cc-avatar" style="color:#7a5c14;font-weight:800;font-size:13px">' + esc(initialsOf(bundle.client && bundle.client.name)) + '</span>') + '</button>' +
      '<div><h2>' + greet + ', ' + esc(name) + (vip ? '<span class="cc-vip">VIP</span>' : '') + '</h2><p>Seu ritual de beleza começa agora.</p></div>' +
      '<div class="cc-hello-icons">' +
      '<button type="button" aria-label="WhatsApp do salão" title="WhatsApp do salão" style="background:none;border:0;color:#1da851;cursor:pointer;padding:0" onclick="window.salonWA&&window.salonWA()">' + icon('whatsapp') + '</button>' +
      '<button type="button" aria-label="Notificações' + (unread ? ' — ' + unread + ' não lidas' : '') + '" title="Notificações" style="background:none;border:0;color:inherit;cursor:pointer;padding:0" onclick="openSheet(\'v44Notifications\')">' + icon('bell') +
      (unread ? '<span class="cc-badge">' + (unread > 99 ? '99+' : unread) + '</span>' : '') + '</button></div></div>' +
      (term ? '<div class="cc-alert" style="border-left:5px solid #b45309"><b style="color:#b45309">Termo aguardando sua assinatura</b>' +
        '<p style="margin:5px 0;color:#5c4a33">O termo de responsabilidade está nos seus documentos, esperando você ler e assinar.</p>' +
        '<button type="button" class="cc-btn-gold" onclick="openSheet(\'documents\')">Ler e assinar em Documentos</button></div>' : '') +
      auraCard(bundle) +
      '<div class="cc-card"><div class="cc-eyebrow">Próxima Consulta</div><div class="cc-next"><div class="cc-thumb">' + lotusSvg(34) + '</div><div>' +
      '<b class="cc-serif" style="font-size:17px;color:#24103f">' + (next ? esc(fmtDay(next.starts_at || next.date)) + ' · ' + esc(fmtTime(next.starts_at || next.date)) + (nextEnd ? '–' + esc(fmtTime(nextEnd)) : '') : 'A agendar') + '</b>' +
      '<p style="margin:3px 0;color:#5c4a33;font-size:13px">' + (next
        ? esc(serviceNamesOf(next).join(', ') || 'Ritual ED & DU') +
          (professionalNameOf(next) ? ' · com ' + esc(professionalNameOf(next)) : '') +
          (nextMins ? ' · ' + nextMins + ' min' : '')
        : 'Chama a gente e avaliamos sua agenda com carinho') + '</p>' +
      (nextPending ? '<span class="cc-up" style="background:#fdf3d7;color:#8a6d1f">Aguardando aprovação do salão — ainda não é confirmação</span>'
        : next ? '<span class="cc-up">' + esc(statusLabel(next)) + '</span>' : '') +
      '</div></div>' +
      (next ? '<button type="button" class="cc-btn-gold" onclick="openSheet(\'appointments\')">Ver detalhes</button>'
            : '<button type="button" class="cc-btn-gold" onclick="openSheet(\'booking\')">Agendar meu ritual</button>') + '</div>' +
      '<div class="cc-points"><div style="display:flex;gap:14px;align-items:center"><div style="flex:none">' + lotusSvg(66) + '</div><div>' +
      '<div class="cc-eyebrow">Lotus Points' + (vip ? ' · VIP' : '') + '</div><div class="cc-points-num">' + (points == null ? '—' : points.toLocaleString('pt-BR')) + ' <small>/ 1.000 pontos</small></div>' +
      '<div class="cc-level">' + (points == null ? 'Seus pontos aparecem ao entrar' : points >= 1000 ? 'Resgate liberado: R$ 100,00 de desconto' : 'Faltam ' + (1000 - points).toLocaleString('pt-BR') + ' pontos para resgatar') + '</div></div></div>' +
      '<div class="cc-bar"><i style="width:' + (points == null ? 0 : Math.min(100, points / 10)) + '%"></i></div>' +
      '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;color:#cbb26a;font-size:11px;margin-top:8px"><span>1.000 pontos = R$ 100,00 de desconto' + (points != null ? ' · disponível agora ' + money(points / 10) : '') + '</span>' +
      '<button type="button" style="background:none;border:0;color:#f3d27a;font-weight:700;cursor:pointer;padding:0;min-height:44px" onclick="openSheet(\'loyalty\')">Ver benefícios ›</button></div></div>' +
      '<div class="cc-shortcuts">' +
      '<button type="button" onclick="openSheet(\'booking\')"><span>' + icon('scissors') + '</span>Agendar</button>' +
      '<button type="button" onclick="openSheet(\'conceitoRituais\')"><span>' + icon('sparkle') + '</span>Rituais</button>' +
      '<button type="button" onclick="openSheet(\'conceitoMeusProdutos\')"><span>' + icon('bottle') + '</span>Meus Produtos</button>' +
      '<button type="button" onclick="openSheet(\'conceitoFavoritos\')"><span>' + icon('heart') + '</span>Favoritos</button></div>' +
      '<div class="cc-shortcuts">' +
      '<button type="button" onclick="openSheet(\'payments\')"><span>' + icon('money') + '</span>Pagamentos</button>' +
      '<button type="button" onclick="openSheet(\'clientReferral\')"><span>' + icon('gift') + '</span>Indicação<br><small>+100 pts</small></button>' +
      '<button type="button" onclick="openSheet(\'documents\')"><span>' + icon('doc') + '</span>Documentos</button>' +
      '<button type="button" onclick="openSheet(\'clientAssistant\')"><span>' + icon('chat') + '</span>Assistente</button></div>' +
      alertsHtml(bundle) + transformationHtml(bundle) + checklistHtml(bundle) +
      (guide ? '' : '') +
      '<button type="button" class="cc-btn-gold" onclick="openSheet(\'clientAssistant\')">Falar com minha assistente</button>' +
      bottomBar(false, 'home') + '</div></div>';
  }
  function rituaisView() {
    var bundle = clientHomeBundle();
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Meus Rituais</div>' +
      '<div class="cc-title-serif">Seu ritual de beleza</div>' +
      auraCard(bundle) + checklistHtml(bundle) + alertsHtml(bundle) +
      '<button class="cc-btn-gold" onclick="openSheet(\'booking\')">Agendar um ritual</button>' +
      bottomBar(false, 'home') + '</div></div>';
  }
  function meusProdutosView() {
    var bundle = clientHomeBundle();
    var guide = latestGuide(bundle);
    var guideItems = guide ? checklistFromGuide(guide) : [];
    var bought = [];
    arr(bundle.commands).forEach(function (c) {
      arr(c.items).forEach(function (i) {
        var isProduct = !!i.product_id || String(i.item_type || i.type || '').toLowerCase() === 'product';
        if (!isProduct) return; /* serviço não é produto */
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
  function orbitIcon(grad, inner) {
    return '<span class="cc-3d" style="background:radial-gradient(circle at 32% 28%,rgba(255,255,255,.85),transparent 55%),linear-gradient(180deg,' + grad + ')">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg></span>';
  }
  function cockpitView() {
    if (isRealClient()) return clientView();
    var d = data(), today = dayKey(new Date());
    var todays = arr(d.appointments).filter(function (a) { return dayKey(a.starts_at || a.date) === today && !/cancel|no_show/i.test(String(a.status || '')); })
      .sort(function (a, b) { return new Date(a.starts_at || a.date) - new Date(b.starts_at || b.date); });
    var clientOf = function (id) { return arr(d.clients).filter(function (x) { return String(x.id) === String(id); })[0] || null; };
    var slots = suggestedSlots(d.appointments, d.services, new Date(), { professionals: d.professionals, blocks: d.blocks });
    var slotValue = slots.reduce(function (sum, x) { return sum + num(x.value); }, 0);
    var moneyDay = dayMoney({ payments: d.payments, commands: d.commands, goal: window.state && window.state.dailyGoal });
    var pendingApprovals = approvalsPending(d.appointments);
    var rating = null;
    try { rating = window.localStorage && window.localStorage.getItem('eddu_google_places_rating'); } catch (e) { rating = null; }
    var perf = performanceStats(d, new Date(), rating);
    var lowStock = lowStockCount(d.products);
    var unread = unreadNotifications();
    var greetName = firstName(sessionName());
    var hour = new Date().getHours(), greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
    fillPhotos();
    var agendaRows = todays.length ? todays.map(function (a) {
      var client = clientOf(a.client_id);
      var displayName = (client && client.name) || a.client || a.client_name || 'Cliente';
      var photo = photoImg(client && (client.photo_url || client.avatar_url || client.profile_photo_url || client.photo), '', '');
      var confirmed = /confirm|conclu|done|in_progress|rescheduled/i.test(String(a.status || ''));
      var optimized = !!(a.ia_optimized || a.optimized || (a.metadata && (a.metadata.ia_optimized || a.metadata.optimized)));
      var chip = optimized && !confirmed ? 'IA Otimizada' : statusLabel(a);
      var end = appointmentEnd(a), mins = appointmentMinutes(a);
      var meta = [serviceNamesOf(a).join(', ') || 'Atendimento',
        professionalNameOf(a) ? 'com ' + professionalNameOf(a) : '',
        mins ? mins + ' min' + (end ? ' · até ' + fmtTime(end) : '') : ''].filter(Boolean).join(' · ');
      return '<button type="button" class="cc-agenda-row" data-eddu-agenda-action="file" data-appointment-id="' + esc(a.id) + '" aria-label="Abrir atendimento de ' + esc(displayName) + ' às ' + esc(fmtTime(a.starts_at || a.date)) + '">' +
        '<span class="cc-time-col">' + esc(fmtTime(a.starts_at || a.date)) + '</span>' +
        (photo ? photo.replace('<img ', '<img style="width:33px;height:33px;border-radius:50%;object-fit:cover;border:1.5px solid #c9a227;flex:none" ')
               : '<span class="cc-mini-avatar" style="color:#7a5c14;font-weight:800;font-size:11px">' + esc(initialsOf(displayName)) + '</span>') +
        '<span style="min-width:0;flex:1"><b style="color:#fff">' + esc(displayName) + '</b><br><small style="color:#c9b8e6">' + esc(meta) + '</small></span>' +
        '<span class="cc-chip' + (confirmed ? '' : ' ia') + '">' + esc(chip) + '</span></button>';
    }).join('') : '<p style="color:#c9b8e6">Nenhum atendimento hoje. Quando houver agenda, ela aparece aqui com fotos, horários e status.</p>';
    var orbit =
      '<div class="cc-orbit" aria-label="Acesso rápido">' +
      '<button type="button" onclick="window.EDDU_CONCEITO_NEW_COMMAND&&window.EDDU_CONCEITO_NEW_COMMAND()">' + orbitIcon('#fdf3c4,#d4af37 55%,#9a7b1e', ICONS.receipt) + 'Nova Comanda</button>' +
      '<button type="button" onclick="openSheet(\'agenda\')">' + orbitIcon('#d8b4fe,#a855f7 55%,#7e22ce', ICONS.calendar) + 'Agenda</button>' +
      '<button type="button" onclick="openSheet(\'clients\')">' + orbitIcon('#6ee7b7,#10b981 55%,#047857', ICONS.users) + 'Clientes</button>' +
      '<button type="button" onclick="openSheet(\'reports\')">' + orbitIcon('#fbcfe8,#ec4899 55%,#be185d', ICONS.chart) + 'Relatórios</button>' +
      '<button type="button" onclick="openSheet(\'payables\')">' + orbitIcon('#fdf3c4,#e8b93e 55%,#8a5a12', ICONS.money) + 'Contas a Pagar</button>' +
      '<button type="button" onclick="openSheet(\'settings\')">' + orbitIcon('#a5b4fc,#6366f1 55%,#4338ca', ICONS.gear) + 'Configurações</button></div>';
    return '<div class="cc-wrap"><div class="cc-cockpit">' +
      rolebar('professional') +
      '<div class="cc-cock-head"><div style="flex:none">' + lotusSvg(46) + '</div>' +
      '<div style="min-width:0"><div class="cc-eyebrow">Cockpit Profissional</div>' +
      '<h2 style="font-size:21px;line-height:1.2;margin:0;background:linear-gradient(180deg,#fdf3c4,#d4af37 60%,#b8912a);-webkit-background-clip:text;background-clip:text;color:transparent">' + greet + (greetName ? ', ' + esc(greetName) : ', Equipe ED &amp; DU') + '</h2>' +
      '<p class="cc-sub">Sua agenda inteligente de hoje.</p></div>' +
      '<button type="button" aria-label="Notificações' + (unread ? ' — ' + unread + ' não lidas' : '') + '" title="Notificações" style="margin-left:auto;position:relative;background:rgba(255,255,255,.06);border:1px solid rgba(201,162,39,.5);color:#f3d27a;border-radius:50%;width:44px;height:44px;flex:none;cursor:pointer;display:flex;align-items:center;justify-content:center" onclick="openSheet(\'v44Notifications\')">' +
      '<span style="width:19px;height:19px;display:block">' + icon('bell') + '</span>' +
      (unread ? '<span class="cc-badge">' + (unread > 99 ? '99+' : unread) + '</span>' : '') + '</button></div>' +
      '<div class="cc-orb-wrap"><button type="button" class="cc-orb" aria-label="Orbe IA — toque para abrir, segure para falar" title="Toque para abrir · segure para falar com a IA" ' +
      'onpointerdown="window.EDDU_CONCEITO_ORB_DOWN(event)" onpointerup="window.EDDU_CONCEITO_ORB_UP(event)" onpointerleave="window.EDDU_CONCEITO_ORB_UP(event)" onpointercancel="window.EDDU_CONCEITO_ORB_UP(event)" onclick="window.EDDU_CONCEITO_ORB_CLICK(event)">' + orbSvg() + '</button>' +
      '<div class="cc-orb-title">ORBE IA</div>' +
      '<p style="color:#b7a3d9;font-size:10.5px;margin:3px 0 0">Toque para abrir · segure para falar</p>' +
      '<p style="color:#f5ead0;margin:8px 0 2px">' + (slots.length ? slots.length + ' encaixe(s) possível(is) hoje' : 'Nenhum encaixe livre e certo na agenda de hoje') + '</p>' +
      (slots.length ? '<p style="color:#cbb26a;margin:0;font-size:12.5px">+ ' + money(slotValue) + ' em receita potencial · ' +
        slots.slice(0, 3).map(function (x) { return esc(fmtTime(x.from)) + ' ' + esc(x.service) + (x.professional ? ' com ' + esc(firstName(x.professional)) : ''); }).join(' · ') + '</p>'
        : '<p style="color:#cbb26a;margin:0;font-size:12.5px">Encaixe só com buraco real, expediente e descanso respeitados</p>') +
      '<button type="button" class="cc-btn-gold" style="width:auto;padding:7px 20px;margin:10px auto 0;background:rgba(255,255,255,.06);border:1px solid rgba(201,162,39,.55);color:#f3d27a;box-shadow:none" onclick="window.EDDU_CONCEITO_OPEN_APROVACOES()">Ver encaixes e aprovações' + (pendingApprovals ? ' (' + pendingApprovals + ')' : '') + '</button></div>' +
      orbit +
      '<div class="cc-dark-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="cc-eyebrow">Agenda Inteligente</span><span class="cc-chip ia">Hoje · ' + esc(fmtDay(new Date())) + '</span></div>' +
      agendaRows +
      '<button type="button" class="cc-btn-gold" style="background:rgba(255,255,255,.06);border:1px solid rgba(201,162,39,.55);color:#f3d27a;box-shadow:none" onclick="openSheet(\'agenda\')">Abrir agenda completa</button></div>' +
      '<button type="button" class="cc-perf" onclick="openSheet(\'performance\')" aria-label="Abrir Desempenho Comercial">' +
      '<span class="cc-eyebrow">Comando Inteligente · Desempenho Comercial</span>' +
      (perf.meta
        ? '<span style="display:flex;justify-content:space-between;gap:10px;align-items:baseline;margin-top:4px"><b style="font-family:' + SERIF + ';font-size:16px;color:#fff">Meta do mês: ' + money(perf.meta) + '</b><b style="color:#5ee39a">' + perf.pct + '%</b></span>' +
          '<span class="cc-bar" style="display:block"><i style="width:' + perf.pct + '%"></i></span>' +
          '<span style="color:#b7a3d9;font-size:11px;display:block;margin-top:6px">' + perf.pct + '% da meta atingida (' + money(perf.monthSales) + ' vendido no mês, critério pago · meta = mês anterior + 10%)</span>'
        : '<span style="display:flex;justify-content:space-between;gap:10px;align-items:baseline;margin-top:4px"><b style="font-family:' + SERIF + ';font-size:16px;color:#fff">Meta do mês: ainda sem meta</b></span>' +
          '<span style="color:#b7a3d9;font-size:11px;display:block;margin-top:6px">' + money(perf.monthSales) + ' vendido no mês (critério pago). A meta nasce do mês anterior real + 10% — sem mês anterior, nenhuma meta é inventada.</span>') + '</button>' +
      '<div class="cc-stats">' +
      '<div class="cc-stat"><b>' + perf.todayAppts + '</b><small>Atendimentos hoje</small></div>' +
      '<div class="cc-stat"><b>' + perf.weekClients + '</b><small>Clientes esta semana</small></div>' +
      '<div class="cc-stat"><b>' + money(perf.weekRevenue) + '</b><small>Faturamento semana (pago)</small></div>' +
      '<div class="cc-stat"><b>' + (perf.rating ? esc(perf.rating) + ' ' : '— ') + '</b><small>' + (perf.rating ? 'Avaliação Google' : 'Avaliação Google não ligada') + '</small></div></div>' +
      '<div class="cc-kpis">' +
      '<button type="button" class="cc-kpi" style="text-align:left;cursor:pointer;font:inherit" onclick="openSheet(\'finance\')"><small>Recebido hoje (pago)</small><b>' + money(moneyDay.received) + '</b><em>' + (moneyDay.goal ? moneyDay.goalPct + '% da meta do dia' : 'só pagamentos confirmados') + '</em></button>' +
      '<button type="button" class="cc-kpi" style="text-align:left;cursor:pointer;font:inherit" onclick="window.EDDU_CONCEITO_OPEN_COMMANDS&&window.EDDU_CONCEITO_OPEN_COMMANDS()"><small>Comandas abertas</small><b>' + moneyDay.openCommands + '</b><em>' + money(moneyDay.pending) + ' pendente</em></button>' +
      '<button type="button" class="cc-kpi" style="text-align:left;cursor:pointer;font:inherit" onclick="window.EDDU_CONCEITO_OPEN_APROVACOES()"><small>Aprovações</small><b>' + pendingApprovals + '</b><em>' + (pendingApprovals ? 'aguardando você' : 'fila em dia') + '</em></button></div>' +
      '<p id="cc-sync-status" style="color:#b7a3d9;font-size:11px;margin:10px 2px 0">' + esc(window.__EDDU_SYNC_STATUS || (isAdmin() ? 'Agenda: sincronização automática a cada 10 min com o app aberto.' : isLoggedIn() ? 'Agenda: sincronização automática só para administradores.' : 'Agenda: entre como administrador para sincronizar automaticamente.')) + '</p>' +
      '<div class="cc-actions">' +
      '<button type="button" onclick="openSheet(\'agendaAdd\')">+ Nova Reserva</button>' +
      '<button type="button" onclick="window.EDDU_CONCEITO_OPEN_COMMANDS&&window.EDDU_CONCEITO_OPEN_COMMANDS()">' + icon('receipt') + 'Comandas abertas</button>' +
      '<button type="button" onclick="openSheet(\'productsStock\')">' + icon('box') + 'Estoque' + (lowStock ? ' (' + lowStock + ' baixo)' : '') + '</button></div>' +
      '<div class="cc-actions2">' +
      '<button type="button" onclick="window.EDDU_CONCEITO_OPEN_APROVACOES()">Aprovações' + (pendingApprovals ? ' (' + pendingApprovals + ')' : '') + '</button>' +
      '<button type="button" onclick="openSheet(\'conceitoMemoria\')">Memória do fio</button>' +
      '<button type="button" onclick="openSheet(\'conceitoMarketing\')">Marketing</button>' +
      '<button type="button" onclick="openSheet(\'finance\')">Dinheiro</button></div>' +
      '<div class="cc-dark-card"><div class="cc-eyebrow">Acesso rápido — tudo que já existia</div><div class="cc-quick">' +
      '<button type="button" onclick="window.EDDU_AURA_V5&&window.EDDU_AURA_V5.open()"><span class="cc-3d">' + icon('sparkle') + '</span>Motor Cosmético V5</button>' +
      '<button type="button" onclick="openSheet(\'receivables\')"><span class="cc-3d">' + icon('money') + '</span>Contas a Receber</button>' +
      '<button type="button" onclick="openSheet(\'documents\')"><span class="cc-3d">' + icon('doc') + '</span>Documentos</button>' +
      '<button type="button" onclick="openSheet(\'serviceCatalog\')"><span class="cc-3d">' + icon('scissors') + '</span>Catálogo</button>' +
      '<button type="button" onclick="openSheet(\'cardInvoices\')"><span class="cc-3d">' + icon('card') + '</span>Faturas</button>' +
      '<button type="button" onclick="openSheet(\'saleSimulation\')"><span class="cc-3d">' + icon('sparkle') + '</span>Simulação</button>' +
      '<button type="button" onclick="openSheet(\'referralsPro\')"><span class="cc-3d">' + icon('gift') + '</span>Indicações</button>' +
      '<button type="button" onclick="openSheet(\'coupons\')"><span class="cc-3d">' + icon('ticket') + '</span>Cupons</button>' +
      '<button type="button" onclick="openSheet(\'backupData\')"><span class="cc-3d">' + icon('box') + '</span>Backup</button>' +
      '</div></div>' +
      bottomBar(true, 'home') +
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
    if (!isRealClient() && !selectedClientId()) return chooseClientHtml('conceitoAuraForm', 'Aura Capilar');
    var d = auraDraft(), step = window.__EDDU_AURA_STEP || 0;
    var chk = function (id, label) { return '<label class="cc-check"><input type="checkbox" data-aura-field="' + id + '"' + (d[id] ? ' checked' : '') + '><span>' + label + '</span></label>'; };
    var sel = function (id, label, opts) { return '<label style="display:block;margin:12px 0 4px;font-weight:700;color:#5c4a33;font-size:13px">' + label + '</label><select data-aura-field="' + id + '" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;font-size:14px">' +
      (opts.length && opts[0][0] !== '' ? '<option value=""' + (d[id] == null || d[id] === '' ? ' selected' : '') + '>Escolha…</option>' : '') +
      opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(d[id] == null ? '' : d[id]) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; };
    var txt = function (id, ph) { return '<input data-aura-field="' + id + '" placeholder="' + ph + '" value="' + esc(d[id] || '') + '" style="width:100%;box-sizing:border-box;padding:11px;border:1px solid #e6cf8f;border-radius:11px;margin-top:8px;font-size:14px">'; };
    var freq = [['0','Não uso / nunca'],['0.5','1-2x por mês'],['1','1x por semana'],['2','2-3x por semana'],['4','4-6x por semana'],['7','Todo dia']];
    var brandOptions = function (field, placeholder) {
      return '<option value="">' + placeholder + '</option>' + AURA_SHAMPOOS.map(function (g) {
        return '<optgroup label="' + esc(g.group) + '">' + g.brands.map(function (b) { return '<option' + (d[field] === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') + '</optgroup>';
      }).join('');
    };
    var brands = brandOptions('shampooBrand', 'Escolha seu shampoo…');
    var cards = [
      '<label style="font-weight:700;color:#5c4a33;font-size:13px">Qual shampoo você usa?</label>' +
        '<select data-aura-field="shampooBrand" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;margin-top:4px;font-size:14px">' + brands + '</select>' +
        txt('shampooLine', 'Nome da linha no rótulo (ex.: Hidra Hialurônico, Boom, Detox) — se souber') +
        '<p style="color:#7a6a55;font-size:11.5px;margin:8px 0 0">Você não precisa saber composição nenhuma: pelo produto e pela linha que você escolheu, o sistema estima os ativos típicos (limpeza forte ou suave, acúmulo) e pontua sozinho.</p>',
      sel('washFrequency', 'Quantas vezes você lava por semana?', [['1','1x'],['2','2-3x'],['4','4-6x'],['7','Todo dia']]),
      sel('maskFrequency', 'Máscara / condicionador de tratamento em casa', freq) +
        '<label style="display:block;margin:12px 0 4px;font-weight:700;color:#5c4a33;font-size:13px">Qual marca é sua máscara/condicionador?</label>' +
        '<select data-aura-field="maskBrand" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;font-size:14px">' +
        '<option value="Não uso"' + (d.maskBrand === 'Não uso' ? ' selected' : '') + '>Não uso máscara/condicionador</option>' +
        brandOptions('maskBrand', 'Escolha a marca…') + '</select>' +
        txt('maskLine', 'Nome da linha no rótulo — se souber') +
        chk('leaveIn', 'Uso leave-in / protetor no dia a dia') +
        sel('finishProduct', 'Finalizador que você usa todo dia', [['','Nenhum / não uso'],['Creme para pentear','Creme para pentear / ativador de cachos'],['Óleo reparador de pontas','Óleo reparador de pontas'],['Spray finalizador','Spray finalizador / protetor']]),
      sel('reconstructionProduct', 'Produto de reconstrução que você usa em casa', [['','Nenhum / não uso'],['Acidificante','Acidificante (nome no rótulo)'],['Queratina líquida','Queratina líquida'],['Máscara de reconstrução','Máscara de reconstrução'],['Vinagre de maçã','Vinagre de maçã / enxágue ácido'],['Outro produto de reconstrução','Outro produto de reconstrução']]) +
        sel('reconstructionFrequency', 'Quantas vezes você usa esse produto?', freq),
      sel('heatFrequency', 'Chapinha / secador quente', freq) +
        chk('heatProtect', 'Uso proteção térmica antes do calor'),
      sel('bleachSessions', 'Descoloração / mechas no histórico', [['0','Nunca'],['1','1 vez'],['2','2 vezes'],['3','3 ou mais']]) +
        sel('colorFrequency', 'Coloração permanente', [['0','Não uso'],['1','De vez em quando'],['2','Frequente (raiz todo mês)']]),
      sel('homeStraighteningFrequency', 'Alisamento feito em casa (último ano)', [['0','Nunca'],['1','1 vez'],['2','2 vezes'],['3','3 ou mais']]) +
        sel('straighteningType', 'Que tipo de produto era?', [['','Não sei / não fiz'],['Progressiva','Progressiva'],['Selagem / botox capilar','Selagem / botox capilar'],['Henê','Henê'],['Relaxamento (guanidina/hidróxido)','Relaxamento (guanidina/hidróxido)']]) +
        txt('homeStraighteningName', 'Nome do produto no rótulo (se souber)'),
      sel('seaPoolFrequency', 'Mar / piscina / sol forte', freq) +
        chk('seaPoolProtect', 'Protejo o cabelo (óleo/touca/enxágue antes)') +
        chk('followsGuide', 'Sigo o guia home care do salão')
    ];
    var head = '<div class="cc-wrap"><div class="cc-client">' + previewBannerHtml() +
      (isPreview() ? '<p class="cc-preview-note">Pré-visualização do salão: você está vendo o questionário como a cliente vê. Salvar aqui grava no documento dela, rotulado como preenchido pela equipe — nunca silencioso como se fosse ela.</p>'
        : !isRealClient() ? '<p class="cc-preview-note">Equipe preenchendo pela cliente selecionada — fica registrado no documento dela.</p>' : '') +
      '<div style="text-align:center">' + lotusSvg(72) + '</div>' +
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
      return head + '<div class="cc-title-serif" style="text-align:center">Seu resultado parcial </div>' +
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
      '<button class="cc-btn-gold" style="flex:2" onclick="window.EDDU_AURA_GO(' + (step + 1) + ')">' + (step === AURA_STEPS.length - 1 ? 'Ver meu resultado parcial ' : 'Continuar →') + '</button></div>' +
      bottomBar(false) + '</div></div>';
  }
  function auraProView() {
    if (!isRealClient() && !selectedClientId()) return chooseClientHtml('conceitoAuraPro', 'Análise físico-química da Aura');
    var bundle = currentBundle();
    var aq = auraQuestionnaire(bundle), pro = aq ? aq.professional : {};
    var partial = aq ? computeAuraDiagnostic({ questionnaire: aq.answers, professional: {}, appointments: bundle.appointments }) : null;
    var sel = function (id, label, opts) { return '<label style="display:block;margin:12px 0 4px;font-weight:700;color:#5c4a33;font-size:13px">' + label + '</label><select id="cc-pro-' + id + '" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;font-size:14px">' +
      opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(pro[id] || '') === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; };
    var area = function (id, label, ph) { return '<label style="display:block;margin:12px 0 4px;font-weight:700;color:#5c4a33;font-size:13px">' + label + '</label>' +
      '<textarea id="cc-pro-' + id + '" placeholder="' + ph + '" style="width:100%;box-sizing:border-box;min-height:64px;padding:11px;border:1px solid #e6cf8f;border-radius:11px;font-size:14px;font-family:inherit">' + esc(pro[id] || '') + '</textarea>'; };
    var lv = [['', 'Não avaliado'], ['baixa', 'Baixa'], ['media', 'Média'], ['alta', 'Alta']];
    var overrides = (pro && pro.weightOverrides) || {};
    /* Ficha do salão alimenta a análise: última anamnese + químicas recentes
       aparecem aqui e entram no cálculo do resultado final. */
    var lastAnam = arr(bundle.anamneses).slice().sort(function (a, b) { return new Date(b.created_at || 0) - new Date(a.created_at || 0); })[0];
    var chemRecent = arr(bundle.appointments).filter(function (a) { return CHEM.test(JSON.stringify(a.services || a.service || '')); }).length;
    var fichaHtml = '<div class="cc-card" style="border:1.5px solid #c9a227"><div class="cc-eyebrow">Da ficha do salão (alimenta o resultado final)</div>' +
      (lastAnam ? '<p style="color:#5c4a33;font-size:13px;margin:6px 0"><b>Última anamnese</b> ' + esc(lastAnam.created_at ? new Date(lastAnam.created_at).toLocaleDateString('pt-BR') : '') +
        (lastAnam.objective ? '<br>Nota para a cliente: ' + esc(lastAnam.objective) : '') +
        (lastAnam.analysis ? '<br>Análise: ' + esc(String(lastAnam.analysis).slice(0, 220)) : '') +
        (lastAnam.private_formula ? '<br><b>Cor/fórmula registrada:</b> ' + esc(String(lastAnam.private_formula).slice(0, 220)) : '') + '</p>'
        : '<p style="color:#5c4a33;font-size:13px;margin:6px 0">Nenhuma anamnese registrada ainda — registre na ficha para a Aura final nascer completa.</p>') +
      '<p style="color:#5c4a33;font-size:13px;margin:6px 0">Atendimentos com química no histórico: <b>' + chemRecent + '</b>' +
      (aq && aq.answers && aq.answers.shampooBrand ? ' · Produto em casa: <b>' + esc(aq.answers.shampooBrand) + (aq.answers.shampooLine ? ' — ' + esc(aq.answers.shampooLine) : '') + '</b> (ativos típicos estimados pelo sistema)' : '') + '</p></div>';
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Aura Capilar · profissional</div>' +
      '<div class="cc-title-serif">Análise físico-química da Aura — ' + esc(firstName(bundle.client && bundle.client.name) || 'cliente') + '</div>' +
      (isRealClient() ? '' : clientPickerHtml('conceitoAuraPro')) +
      (partial && !partial.forming ? '<div class="cc-alert">Resultado parcial da cliente (cards): <b>' + partial.percent + '%</b> (' + esc(partial.label) + '). Cards + ficha do salão + esta análise = <b>resultado final</b>.</div>'
        : '<div class="cc-alert">Cliente ainda não concluiu a investigação por cards — o resultado final nasce do parcial + ficha + esta análise.</div>') +
      fichaHtml +
      '<div class="cc-card"><div class="cc-eyebrow">Tricologia — couro cabeludo</div>' +
      sel('scalp', 'Couro cabeludo', [['', 'Não avaliado'], ['normal', 'Normal'], ['oleoso', 'Oleoso'], ['sensivel', 'Sensível/irritado'], ['seco', 'Seco']]) +
      sel('dandruff', 'Descamação / caspa', lv) +
      sel('hairLoss', 'Queda observada/relatada', lv) +
      '</div><div class="cc-card"><div class="cc-eyebrow">Estrutura do fio</div>' +
      sel('texture', 'Textura / diâmetro do fio', [['', 'Não avaliada'], ['fina', 'Fina'], ['media', 'Média'], ['grossa', 'Grossa']]) +
      sel('elasticity', 'Elasticidade (teste do fio molhado)', [['', 'Não testado'], ['alta', 'Estica e volta'], ['media', 'Retorno lento'], ['baixa', 'Não volta / quebra']]) +
      sel('resistance', 'Resistência à tração', lv) +
      sel('porosity', 'Porosidade (cutícula)', lv) +
      sel('massLoss', 'Perda de massa (fio oco/afina nas pontas)', lv) +
      sel('breakage', 'Quebra ao pentear/manipular', lv) +
      sel('ends', 'Pontas', [['', 'Não avaliadas'], ['saudaveis', 'Saudáveis'], ['ressecadas', 'Ressecadas'], ['danificadas', 'Danificadas/duplas']]) +
      '</div><div class="cc-card"><div class="cc-eyebrow">Química do dia — coloração</div>' +
      '<label style="display:block;margin:12px 0 4px;font-weight:700;color:#5c4a33;font-size:13px">Numeração feita hoje (1.0 a 12.x, reflexos .0–.8 e duplos)</label>' +
      colorSelectHtml('cc-pro-colorNumber', pro.colorNumber) +
      sel('colorCorrector', 'Corretor / neutralizador usado', [['', 'Nenhum']].concat(COLOR_CORRECTORS.map(function (c) { return [c, c]; }))) +
      sel('oxidant', 'Oxidante', [['', 'Não registrar']].concat(COLOR_OXIDANTS.map(function (c) { return [c, c]; }))) +
      sel('strandTest', 'Teste de mecha', [['', 'Não feito'], ['aprovado', 'Aprovado'], ['reprovado', 'Reprovado — química suspensa']]) +
      '<input id="cc-pro-incompatible" placeholder="Química incompatível no histórico (se houver)" value="' + esc(pro.incompatible || '') + '" style="width:100%;box-sizing:border-box;padding:11px;border:1px solid #e6cf8f;border-radius:11px;margin-top:12px;font-size:14px">' +
      '</div><div class="cc-card"><div class="cc-eyebrow">Diagnóstico e conduta</div>' +
      area('diagnosis', 'Diagnóstico técnico', 'Leitura completa: tricologia, estrutura, histórico químico e cards da cliente…') +
      area('protocol', 'Protocolo / conduta de hoje', 'O que foi feito e o que fica proibido até recuperar…') +
      area('nextStep', 'Próxima etapa', 'Retorno, terapia seguinte, intervalo de química…') +
      '<details style="margin-top:12px"><summary style="color:#8a6d1f;font-weight:700;cursor:pointer;font-size:13px">Tabela de pesos (produto/categoria × frequência)</summary>' +
      AURA_WEIGHTS.map(function (w) {
        var val = overrides[w.id] != null ? overrides[w.id] : w.weight;
        return '<div class="cc-factor" style="align-items:center"><span>' + esc(w.label) + '<br><small>' + esc(w.note) + '</small></span>' +
          '<input type="number" min="-50" max="50" step="1" data-cc-weight="' + esc(w.id) + '" data-cc-weight-default="' + w.weight + '" value="' + esc(val) + '" aria-label="Peso de ' + esc(w.label) + '" style="width:64px;flex:none;padding:7px;border:1px solid #e6cf8f;border-radius:9px;text-align:center;font-weight:700"></div>';
      }).join('') +
      '<small style="color:#7a6a55">Pesos editáveis por categoria/ativo típico do produto. Alterou, salvou — fica registrado como peso ajustado pelo profissional. Estimativa transparente; a avaliação presencial manda.</small></details></div>' +
      '<p id="cc-pro-error" role="alert" style="color:#b42318;font-weight:700"></p>' +
      '<button class="cc-btn-gold" style="padding:16px;font-size:15px;font-weight:800" onclick="window.EDDU_CONCEITO_SAVE_AURA_PRO&&window.EDDU_CONCEITO_SAVE_AURA_PRO()">Salvar análise e gerar resultado final da Aura</button>' +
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
    var payload = { kind: 'aura_questionnaire', answers: aq ? aq.answers : {}, professional: aq ? aq.professional : {}, answered_at: new Date().toISOString(),
      filled_by: isRealClient() ? 'client' : (isPreview() ? 'staff_preview' : 'staff') };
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
    if (ok) { resetAuraDraft(); if (window.toast) window.toast('Resultado parcial salvo '); if (window.openSheet) window.openSheet('conceitoCliente'); mountHomes(true); }
  };
  window.EDDU_CONCEITO_SAVE_AURA_PRO = async function () {
    var err = document.getElementById('cc-pro-error');
    var v = function (id) { var e = document.getElementById('cc-pro-' + id); return e ? e.value : ''; };
    if (isRealClient()) { if (err) err.textContent = 'A análise físico-química é do profissional — nada foi salvo.'; return; }
    var pro = { resistance: v('resistance'), elasticity: v('elasticity'), porosity: v('porosity'),
      texture: v('texture'), scalp: v('scalp'), strandTest: v('strandTest'), incompatible: v('incompatible'),
      dandruff: v('dandruff'), hairLoss: v('hairLoss'), massLoss: v('massLoss'), breakage: v('breakage'),
      ends: v('ends'), colorNumber: v('colorNumber'), colorCorrector: v('colorCorrector'), oxidant: v('oxidant'),
      diagnosis: v('diagnosis'), protocol: v('protocol'), nextStep: v('nextStep') };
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
    if (ok) { resetAuraDraft(); if (window.toast) window.toast('Resultado final da Aura gerado '); if (window.openSheet) window.openSheet('conceitoMemoria'); mountHomes(true); }
  };
  function memoryView() {
    var selected = selectedClientId();
    var picker = isRealClient() ? '' : clientPickerHtml('conceitoMemoria');
    if (!isRealClient() && !selected) return chooseClientHtml('conceitoMemoria', 'Memória do Fio');
    var bundle = currentBundle();
    fillPhotos();
    return '<div class="cc-wrap"><div class="cc-client">' + previewBannerHtml() + '<div class="cc-eyebrow">Memória do Fio — ' + esc(firstName(bundle.client && bundle.client.name)) + '</div>' + picker +
      auraCard(bundle) + (isRealClient() ? '' : '<button class="cc-btn-gold" style="padding:16px;font-size:15px;font-weight:800" onclick="openSheet(\'conceitoAuraPro\')">Análise físico-química da Aura</button><p style="text-align:center;color:#8a6d1f;font-size:11.5px;font-weight:700;margin:4px 0 0">Tricologia + estrutura + ficha + cards = resultado final</p>') + alertsHtml(bundle) + transformationHtml(bundle) + checklistHtml(bundle) +
      '<button class="cc-btn-gold" onclick="openSheet(\'conceitoMarketing\')">Gerar card da transformação</button>' +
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
      if (window.toast) window.toast('Legenda copiada ');
    } catch (e) {
      area.focus(); area.select();
      if (err) err.textContent = 'Não consegui copiar automaticamente (' + (e && e.message || e) + '). A legenda ficou selecionada: toque e segure para copiar.';
      if (window.toast) window.toast('Cópia automática falhou — legenda selecionada para copiar na mão.');
    }
  };
  function marketingView() {
    if (!isRealClient() && !selectedClientId()) return chooseClientHtml('conceitoMarketing', 'Marketing da transformação');
    var bundle = currentBundle();
    fillPhotos();
    var pair = arr(bundle.gallery).filter(function (g) { return (g.before_ref || g.before) && (g.after_ref || g.after); })[0];
    var caption = shareCaption(firstName(bundle.client && bundle.client.name), pair && pair.title);
    return '<div class="cc-wrap"><div class="cc-client"><div class="cc-eyebrow">Marketing nasce do atendimento</div>' +
      '<div class="cc-title-serif">Card da Transformação' + (bundle.client ? ' — ' + esc(firstName(bundle.client.name)) : '') + '</div>' +
      (isRealClient() ? '' : clientPickerHtml('conceitoMarketing')) +
      '<p style="color:#5c4a33">Pronto na identidade dourada — quem publica é você, o app nunca posta sozinho.</p>' +
      (pair ? '<div class="cc-points" style="text-align:center"><div class="cc-serif" style="font-size:24px;color:#fff">ED &amp; DU</div><div class="cc-eyebrow">Terapia da Beleza</div>' +
        '<div class="cc-ba-grid"><div class="cc-ba-col">' + (photoImg(pair.before_ref || pair.before, '', 'Antes') || '<div class="cc-ba-ph">' + lotusSvg(54) + '</div>').replace('<img ', '<img data-cc-ba-before ') + '</div>' +
        '<div class="cc-ba-col">' + (photoImg(pair.after_ref || pair.after, '', 'Depois') || '<div class="cc-ba-ph">' + lotusSvg(54) + '</div>').replace('<img ', '<img data-cc-ba-after ') + '</div></div>' +
        '<input class="cc-slider" type="range" min="0" max="100" value="50" aria-label="Deslizar antes e depois" oninput="window.EDDU_CONCEITO_BA_SLIDE&&window.EDDU_CONCEITO_BA_SLIDE(this)">' +
        '<p><b>Antes → Depois</b><br><small style="color:#cbb26a">' + esc(pair.title || 'Transformação registrada') + '</small></p></div>'
        : '<div class="cc-card"><b>Nenhum antes/depois com foto desta cliente ainda.</b><p style="color:#5c4a33">Ao concluir uma transformação e registrar as fotos dela, o card nasce aqui. Sem foto real, sem card inventado.</p></div>') +
      '<label>Legenda pronta</label><textarea id="cc-caption" rows="7" style="width:100%;box-sizing:border-box;border:1px solid #e6cf8f;border-radius:14px;padding:12px">' + esc(caption) + '</textarea>' +
      '<p id="cc-caption-error" role="alert" style="color:#b42318;font-weight:700;font-size:12.5px"></p>' +
      '<button class="cc-btn-gold" onclick="window.EDDU_CONCEITO_COPY_CAPTION&&window.EDDU_CONCEITO_COPY_CAPTION()">Copiar legenda</button>' +
      '<button class="cc-btn-gold" onclick="openSheet(\'beforeAfterGallery\')">Abrir galeria antes/depois</button>' +
      '</div></div>';
  }

  /* Conceito É a home: monta cockpit/aura dentro das seções reais.
     Remontagem (restauração): eventos reais + assinatura rica (status,
     valores, pontos, docs, galeria, notificações, preview), scroll
     preservado e nada remonta com folha aberta — adia até fechar. */
  var homeSignature = '', mountPending = false;
  function homeDataSignature() {
    var d = data(), cd = window.__EDDU_CLIENT_DATA || {};
    var parts = [
      window.__EDDU_USER_ROLE || '', window.__EDDU_CLIENT_PREVIEW_ID || '',
      window.__EDDU_CONCEITO_CLIENT || '', sessionName(),
      cd.loyaltyPoints == null ? '' : cd.loyaltyPoints,
      arr(d.appointments).map(function (a) { return a.id + ':' + a.status + ':' + (a.starts_at || a.date); }).join(','),
      arr(d.commands).map(function (c) { return c.id + ':' + c.status + ':' + c.total; }).join(','),
      arr(d.payments).map(function (x) { return x.id + ':' + x.status + ':' + x.amount + ':' + (x.paid_at || ''); }).join(','),
      arr(d.clients).map(function (c) { return c.id + ':' + c.name + ':' + (isVipClient(c) ? 'vip' : ''); }).join(','),
      arr(d.loyaltyAccounts).map(function (x) { return x.client_id + ':' + x.points_balance; }).join(','),
      arr(d.terms).concat(arr(cd.documents)).map(function (t) {
        var pl = t.payload || {};
        return t.id + ':' + t.status + ':' + (t.signed_at || '') + ':' + (pl.kind || '') + ':' + JSON.stringify(pl.homeCareChecklist || {});
      }).join(','),
      arr(d.beforeAfterGallery).concat(arr(cd.beforeAfterGallery)).map(function (g) { return g.id + ':' + (g.before_ref || '') + ':' + (g.after_ref || ''); }).join(','),
      arr(d.notifications).concat(arr(cd.notifications)).map(function (n) { return n.id + ':' + (n.read_at ? '1' : '0'); }).join(','),
      arr(d.products).map(function (x) { return x.id + ':' + x.stock + ':' + x.minimum_stock; }).join(','),
      arr(d.services).length, arr(d.professionals).length, arr(d.blocks).length,
      window.__EDDU_SYNC_STATUS || ''
    ].join('|');
    var hash = 5381;
    for (var i = 0; i < parts.length; i++) hash = ((hash << 5) + hash + parts.charCodeAt(i)) >>> 0;
    return hash + ':' + parts.length;
  }
  function mountHomes(force) {
    if (!document.getElementById) return;
    var pro = document.getElementById('professional');
    var cli = document.getElementById('client');
    if (!pro || !cli) return;
    if (sheetIsOpen()) { mountPending = true; dedupeBottomBars(); return; }
    var signature = homeDataSignature();
    if (!force && signature === homeSignature && pro.querySelector('.cc-cockpit')) { dedupeBottomBars(); return; }
    homeSignature = signature;
    mountPending = false;
    [['professional', 'cc-home-pro', isRealClient() ? clientView : cockpitView], ['client', 'cc-home-client', clientView]].forEach(function (cfg) {
      var section = document.getElementById(cfg[0]);
      var scroll = section && section.querySelector('.eddu-gold-scroll');
      if (!scroll) return;
      var savedScroll = scroll.scrollTop || 0;
      section.classList.add(cfg[1]);
      /* Home antiga oculta sem apagar o conceito nem os <defs> 3D
         originais (gradientes eddu3d-* da órbita): sobe do scroll até a
         seção, garante ancestrais visíveis e esconde só irmãos fora do
         caminho — o svg de defs (0x0) fica. */
      var node = scroll;
      while (node && node !== section) {
        if (node.style && node.style.display === 'none') node.style.display = '';
        var parent = node.parentElement;
        if (parent) Array.prototype.forEach.call(parent.children, function (child) {
          if (child === node) return;
          if (child.tagName && child.tagName.toLowerCase() === 'svg' && child.querySelector && child.querySelector('defs')) {
            child.style.display = 'block'; child.style.position = 'absolute';
            child.style.width = '0'; child.style.height = '0'; child.style.overflow = 'hidden';
            return;
          }
          child.style.display = 'none';
        });
        node = parent;
      }
      scroll.style.display = '';
      scroll.innerHTML = cfg[2]();
      scroll.scrollTop = savedScroll;
    });
    dedupeBottomBars();
    fillPhotos();
  }
  window.EDDU_CONCEITO_HOME = mountHomes;
  window.EDDU_CONCEITO_FICHA_OPEN = function (view, clientId) {
    var client = arr(data().clients).filter(function (c) { return String(c.id) === String(clientId); })[0] || null;
    if (client) {
      window.__EDDU_CONCEITO_CLIENT = client.id;
      window.__EDDU_CURRENT_CLIENT = { id: client.id, name: client.name };
    }
    if (window.openSheet) window.openSheet(view);
  };

  /* ---------- Ficha da cliente reorganizada (21/12) ----------
     Uma tela só, sem botão duplicado: cadastro, botão GRANDE da análise
     físico-química, o que é COMPARTILHADO com a cliente (atendimento,
     saúde do fio/Aura, guia) separado do INTERNO da equipe (anamnese,
     fórmula/numeração, documentos). Ações existentes, uma vez cada. */
  function fichaHtml(client) {
    var bundle = clientBundle(client.id);
    var aq = auraQuestionnaire(bundle);
    var aura = computeAura({ questionnaire: aq && aq.answers, professional: aq && aq.professional,
      anamneses: bundle.anamneses, appointments: bundle.appointments, commands: bundle.commands,
      checklistDone: latestGuide(bundle) ? checklistState(latestGuide(bundle)).done : [] });
    var anams = arr(bundle.anamneses).slice().sort(function (a, b) { return new Date(b.created_at || 0) - new Date(a.created_at || 0); });
    var appts = arr(bundle.appointments).slice().sort(function (a, b) { return new Date(b.starts_at || b.date || 0) - new Date(a.starts_at || a.date || 0); });
    var next = nextAppointment(bundle), lastAnam = anams[0] || null, guide = latestGuide(bundle);
    var pendingMedia = anams.reduce(function (sum, r) {
      return sum + arr(r.files).filter(function (f) { return String(f).indexOf('pending:') === 0; }).length;
    }, 0);
    window.__EDDU_CLIENT_VISITS = anams.map(function (a) { return { kind: 'anamnesis', id: a.id }; });
    var id = esc(client.id);
    var row = function (k, v) { return '<div class="row"><span>' + k + '</span><b>' + esc(v || 'Não informado') + '</b></div>'; };
    var birth = client.birth_date ? new Date(String(client.birth_date).slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR') : '';
    return '<h2>Ficha — ' + esc(client.name) + '</h2>' +
      '<p class="sub">' + (client.active === false ? 'Cliente inativa · ' : '') + appts.length + ' atendimento(s) · ' + anams.length + ' anamnese(s)</p>' +
      '<div class="card">' + row('WhatsApp', client.phone) + row('E-mail', client.email) + row('CPF', client.cpf) +
      row('Nascimento', birth) + row('Status', client.active === false ? 'Inativo' : 'Ativo') +
      (client.notes ? '<p class="sub">' + esc(client.notes) + '</p>' : '') +
      '<div class="grid2"><button type="button" class="btn" onclick="editRegisteredClient(\'' + id + '\')">Editar cadastro</button>' +
      (client.active === false ? '' : '<button type="button" class="btn" onclick="deactivateRegisteredClient(\'' + id + '\')">Inativar cliente</button>') + '</div></div>' +
      (pendingMedia ? '<div class="card"><b>⏳ ' + pendingMedia + ' mídia(s) pendente(s) de envio ao Drive</b><p class="sub">Abra a anamnese no histórico abaixo e escolha o arquivo para enviar agora.</p></div>' : '') +
      '<button type="button" class="btn primary full" data-cc-ficha-aura="1" style="padding:18px;font-size:16px;font-weight:800;border-radius:16px" onclick="window.EDDU_CONCEITO_FICHA_OPEN(\'conceitoAuraPro\',\'' + id + '\')">✦ Análise físico-química da Aura</button>' +
      '<p class="sub" style="text-align:center;margin:4px 0 0">Tricologia + estrutura do fio + ficha + cards da cliente = resultado final</p>' +
      '<h3>👀 Compartilhado com a cliente</h3>' +
      '<div class="card"><div class="row"><span><b>Saúde do fio — Aura Capilar</b><small>' +
      (aura.forming ? 'Aura em formação: faltam os cards da cliente' : aura.percent + '% · ' + esc(aura.label) + (aura.stage === 'final' ? ' · resultado final' : ' · resultado parcial')) +
      '</small></span><b>' + (aura.forming ? '—' : aura.percent + '%') + '</b></div>' +
      '<div class="grid2"><button type="button" class="btn" onclick="window.EDDU_CONCEITO_FICHA_OPEN(\'conceitoAuraForm\',\'' + id + '\')">Cards da Aura</button>' +
      '<button type="button" class="btn" onclick="window.EDDU_CONCEITO_FICHA_OPEN(\'conceitoMemoria\',\'' + id + '\')">Memória do fio</button></div>' +
      '<div class="row"><span><b>Próximo atendimento</b><small>' + (next ? esc(fmtDay(next.starts_at || next.date)) + ' · ' + esc(fmtTime(next.starts_at || next.date)) + ' · ' + esc(serviceNamesOf(next).join(', ') || 'Atendimento') + ' · ' + esc(statusLabel(next)) : 'Nenhum agendamento futuro') + '</small></span></div>' +
      (lastAnam && lastAnam.objective ? '<p class="sub"><b>Última nota para a cliente:</b> ' + esc(lastAnam.objective) + '</p>' : '') +
      '<div class="row"><span><b>Guia home care</b><small>' + (guide ? 'Guia gerado e no documento dela' : 'Ainda sem guia gerado') + '</small></span></div>' +
      '<button type="button" class="btn primary full" onclick="edduOpenHomeCare(\'' + id + '\')">🪷 Guia home care</button></div>' +
      '<h3>🔒 Interno da equipe</h3>' +
      '<div class="card">' +
      (lastAnam ? '<p class="sub"><b>Última anamnese</b> ' + esc(lastAnam.created_at ? new Date(lastAnam.created_at).toLocaleDateString('pt-BR') : '') + '</p>' +
        (lastAnam.analysis ? '<p class="sub"><b>Análise:</b> ' + esc(String(lastAnam.analysis).slice(0, 260)) + '</p>' : '') +
        (lastAnam.private_formula ? '<p class="sub"><b>Cor / fórmula / numeração:</b> ' + esc(String(lastAnam.private_formula).slice(0, 260)) + '</p>' : '<p class="sub">Sem fórmula/numeração registrada na última anamnese.</p>')
        : '<p class="sub">Nenhuma anamnese registrada ainda.</p>') +
      '<div class="grid2" data-eddu-ficha-actions="1">' +
      '<button type="button" class="btn" onclick="newAnamnesis(\'' + id + '\')">＋ Nova anamnese</button>' +
      '<button type="button" class="btn" onclick="edduOpenClientGallery(\'' + id + '\')">📷 Galeria antes/depois</button>' +
      '<button type="button" class="btn" onclick="edduOpenResponsibilityTerm(\'' + id + '\')">✍️ Termo de responsabilidade</button>' +
      '<button type="button" class="btn" onclick="openSheet(\'documents\')">📄 Documentos</button>' +
      '<button type="button" class="btn" onclick="window.EDDU_CONCEITO_FICHA_OPEN(\'conceitoMarketing\',\'' + id + '\')">Marketing da transformação</button>' +
      '</div></div>' +
      '<h3>Histórico de atendimentos</h3>' +
      (appts.length ? appts.slice(0, 12).map(function (a) {
        return '<div class="card"><div class="row"><span><b>' + esc(serviceNamesOf(a).join(', ') || a.service || a.service_name || 'Atendimento') + '</b><small>' +
          esc(a.starts_at || a.date ? new Date(a.starts_at || a.date).toLocaleString('pt-BR') : '') + '</small></span><b>' + esc(statusLabel(a)) + '</b></div></div>';
      }).join('') : '<div class="card"><p class="sub">Nenhum atendimento registrado ainda.</p></div>') +
      '<h3>Anamneses (interno)</h3>' +
      (anams.length ? anams.map(function (a, i) {
        return '<div class="card" onclick="openHistory(\'' + id + '\',' + i + ')" style="cursor:pointer"><div class="row"><span><b>' +
          esc(a.created_at ? new Date(a.created_at).toLocaleDateString('pt-BR') : 'Anamnese') + '</b><small>' + esc(a.objective || '') + '</small></span><b>›</b></div></div>';
      }).join('') : '<div class="card"><p class="sub">A anamnese aparece aqui depois do primeiro registro.</p></div>') +
      '<button type="button" class="btn full" onclick="openSheet(\'clients\')">← Voltar aos clientes</button>';
  }
  /* Atendimento: entrada ÓBVIA da Aura + numeração do dia, injetada na
     ficha do atendimento existente (sem mexer na agenda/comanda). */
  function injectAttendanceAura() {
    try {
      if (isRealClient()) return;
      var host = document.getElementById('view');
      if (!host || host.querySelector('[data-cc-attendance-aura]')) return;
      var name = window.__EDDU_ATTENDANCE_CLIENT || '';
      var client = arr(data().clients).filter(function (c) { return c.name === name; })[0] ||
        (window.__EDDU_CURRENT_CLIENT && arr(data().clients).filter(function (c) { return String(c.id) === String(window.__EDDU_CURRENT_CLIENT.id); })[0]);
      if (!client) return;
      var notesEl = document.getElementById('edduAttendanceNotes');
      var marker = /\[colora[cç][aã]o-dia:\s*([^\]]+)\]/.exec(notesEl ? notesEl.value : '');
      var current = marker ? marker[1].trim().split(/\s+/)[0] : '';
      var div = document.createElement('div');
      div.setAttribute('data-cc-attendance-aura', '1');
      div.innerHTML =
        '<button type="button" class="btn primary full" style="padding:18px;font-size:16px;font-weight:800;border-radius:16px;margin:10px 0 4px" onclick="window.EDDU_CONCEITO_FICHA_OPEN(\'conceitoAuraPro\',\'' + esc(client.id) + '\')">✦ Análise físico-química da Aura</button>' +
        '<p class="sub" style="text-align:center;margin:0 0 8px">Tricologia + estrutura + ficha + cards = resultado final</p>' +
        '<div class="card"><label style="font-weight:700">Coloração feita hoje — numeração (1.0 a 12.x)</label>' +
        colorSelectHtml('cc-attendance-color', current) +
        '<label style="display:block;margin:10px 0 4px;font-weight:700">Corretor / neutralizador</label>' +
        '<select id="cc-attendance-corrector" style="width:100%;padding:11px;border:1px solid #e6cf8f;border-radius:11px;background:#fff;font-size:14px"><option value="">Nenhum</option>' +
        COLOR_CORRECTORS.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select>' +
        '<p id="cc-attendance-color-error" role="alert" style="color:#b42318;font-weight:700"></p>' +
        '<button type="button" class="btn full" onclick="window.EDDU_CONCEITO_SAVE_COLOR_NUMBER&&window.EDDU_CONCEITO_SAVE_COLOR_NUMBER()">Salvar numeração no atendimento</button></div>';
      var h2 = host.querySelector('h2');
      if (h2 && h2.parentNode === host) host.insertBefore(div, h2.nextSibling);
      else host.insertBefore(div, host.firstChild);
    } catch (e) { /* atendimento original já está na tela */ }
  }
  window.EDDU_CONCEITO_SAVE_COLOR_NUMBER = async function () {
    var err = document.getElementById('cc-attendance-color-error');
    var sel = document.getElementById('cc-attendance-color');
    var corr = document.getElementById('cc-attendance-corrector');
    var saveBtn = document.querySelector('[data-eddu-agenda-save-notes]');
    var apptId = saveBtn && saveBtn.getAttribute('data-eddu-agenda-save-notes');
    var notesEl = document.getElementById('edduAttendanceNotes');
    if (!sel || !sel.value) { if (err) err.textContent = 'Escolha a numeração feita hoje antes de salvar — nada foi gravado.'; return; }
    if (!apptId || !window.EDDU_NEON_API) { if (err) err.textContent = 'Atendimento não identificado ou sem login — numeração não gravada.'; return; }
    var base = String(notesEl ? notesEl.value : '').replace(/\s*\[colora[cç][aã]o-dia:[^\]]*\]/g, '').trim();
    var notes = (base ? base + '\n' : '') + '[coloração-dia: ' + sel.value + (corr && corr.value ? ' + ' + corr.value : '') + ']';
    try {
      var saved = await window.EDDU_NEON_API.update('appointments', apptId, { notes: notes });
      if (!saved || !saved.id) throw new Error('o Neon não confirmou a gravação');
      var apt = arr(data().appointments).filter(function (a) { return String(a.id) === String(apptId); })[0];
      if (apt) apt.notes = notes;
      if (notesEl) notesEl.value = notes;
      if (err) err.textContent = '';
      if (window.toast) window.toast('Numeração ' + sel.value + ' salva no atendimento ✓');
    } catch (e) { if (err) err.textContent = 'Erro real ao salvar a numeração: ' + (e && e.message || e); }
  };

  function install() {
    mountHomes(false);
    if (typeof window.openSheet === 'function' && !window.openSheet.__ccDedupe) {
      var priorOpenSheet = window.openSheet;
      var wrappedOpenSheet = function () {
        var result = priorOpenSheet.apply(this, arguments);
        var viewName = arguments[0];
        setTimeout(function () { dedupeBottomBars(); fillPhotos(); if (viewName === 'attendanceFile') injectAttendanceAura(); }, 0);
        return result;
      };
      wrappedOpenSheet.__ccDedupe = true;
      window.openSheet = wrappedOpenSheet;
    }
    if (typeof window.closeSheet === 'function' && !window.closeSheet.__ccDedupe) {
      var priorCloseSheet = window.closeSheet;
      var wrappedCloseSheet = function () {
        var result = priorCloseSheet.apply(this, arguments);
        setTimeout(function () {
          if (mountPending) mountHomes(true); else dedupeBottomBars();
        }, 0);
        return result;
      };
      wrappedCloseSheet.__ccDedupe = true;
      window.closeSheet = wrappedCloseSheet;
    }
    if (typeof window.switchRole === 'function' && !window.switchRole.__ccHome) {
      var priorSwitchRole = window.switchRole;
      var wrappedSwitchRole = function (role) {
        if (role === 'professional') {
          window.__EDDU_CLIENT_PREVIEW_ID = null;
          window.__EDDU_CLIENT_PREVIEW_NAME = null;
          if (document.body && document.body.classList) document.body.classList.remove('eddu-view-as-client');
        }
        var result = priorSwitchRole.apply(this, arguments);
        setTimeout(function () { mountHomes(true); dedupeBottomBars(); }, 30);
        return result;
      };
      wrappedSwitchRole.__ccHome = true;
      window.switchRole = wrappedSwitchRole;
    }
    if (typeof window.previewClientApp === 'function' && !window.previewClientApp.__ccHome) {
      var priorPreview = window.previewClientApp;
      var wrappedPreview = function (id) {
        var result = priorPreview.apply(this, arguments);
        var client = arr(data().clients).filter(function (c) { return String(c.id) === String(id); })[0] || null;
        if (client && window.__EDDU_CLIENT_PREVIEW_ID) {
          window.__EDDU_CONCEITO_CLIENT = client.id;
          window.__EDDU_CURRENT_CLIENT = { id: client.id, name: client.name };
          if (document.body && document.body.classList) document.body.classList.add('eddu-view-as-client');
          if (window.edduSyncViewAsClient) window.edduSyncViewAsClient();
        }
        setTimeout(function () { mountHomes(true); dedupeBottomBars(); }, 60);
        return result;
      };
      wrappedPreview.__ccHome = true;
      window.previewClientApp = wrappedPreview;
    }
    if (typeof window.clientFile === 'function' && !window.clientFile.__ccFicha) {
      var priorClientFile = window.clientFile;
      var wrappedClientFile = function (n) {
        if (isRealClient()) return priorClientFile.apply(this, arguments);
        var client = arr(data().clients).filter(function (c) { return String(c.id) === String(n) || c.name === n; })[0];
        if (!client || !window.views || typeof window.openSheet !== 'function') return priorClientFile.apply(this, arguments);
        window.__EDDU_CONCEITO_CLIENT = client.id;
        window.__EDDU_CURRENT_CLIENT = { id: client.id, name: client.name };
        window.__EDDU_ACTIVE_CLIENT_ID = client.id;
        window.views.clientRecord = function () { return fichaHtml(client); };
        var result = window.openSheet('clientRecord');
        setTimeout(fillPhotos, 30);
        return result;
      };
      wrappedClientFile.__ccFicha = true;
      window.clientFile = wrappedClientFile;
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
    /* Mais sem card Cockpit redundante: o cockpit já é a home. */
    var priorMore = window.views.more;
    if (typeof priorMore === 'function' && !priorMore.__edduAuraV5Entry) {
      var wrappedMore = function () {
        var html = String(priorMore.apply(this, arguments));
        if (html.indexOf('EDDU_AURA_V5') >= 0 || isRealClient()) return html;
        return '<div class="option" onclick="window.EDDU_AURA_V5&&window.EDDU_AURA_V5.open()" style="cursor:pointer"><span><b>🧪 Aura Capilar — Motor Cosmético V5</b><small>Analisar produtos e INCI · Novex Blindagem · foto/OCR de rótulo · 3 indicadores</small></span>›</div>' + html;
      };
      wrappedMore.__edduAuraV5Entry = true;
      window.views.more = wrappedMore;
    }
    /* Configurações: entrada para trocar o PIN financeiro, se a tela
       existente ainda não trouxer a entrada. */
    var priorSettings = window.views.settings;
    if (typeof priorSettings === 'function' && typeof window.views.pinSettingsV9 === 'function') {
      window.views.settings = function () {
        var html = String(priorSettings.apply(this, arguments));
        if (html.indexOf('pinSettingsV9') >= 0 || isRealClient()) return html;
        return html + '<div class="option" onclick="openSheet(\'pinSettingsV9\')" style="cursor:pointer"><span><b>PIN Financeiro</b><small>Trocar o PIN · 4 a 6 dígitos · só módulos financeiros</small></span>›</div>';
      };
    }
    var priorClientAssistant = window.views.clientAssistant;
    if (typeof priorClientAssistant === 'function') {
      window.views.clientAssistant = function () {
        var html = String(priorClientAssistant.apply(this, arguments));
        if (!isPreview()) return html;
        return '<div class="cc-preview-seal" role="status"><span>Vendo como <b>' + esc(window.__EDDU_CLIENT_PREVIEW_NAME || 'cliente') + '</b></span>' +
          '<button type="button" onclick="window.EDDU_CONCEITO_SWITCH(\'professional\')">Área do profissional</button></div>' +
          '<p class="cc-preview-note">Pré-visualização: leitura apenas. A assistente não envia nada como se fosse ela aqui.</p>' + html;
      };
    }
    if (typeof window.edduClientAssistantSend === 'function' && !window.edduClientAssistantSend.__ccPreview) {
      var priorSend = window.edduClientAssistantSend;
      var wrappedSend = function () {
        if (isPreview()) {
          if (window.toast) window.toast('Pré-visualização: leitura apenas — nada é enviado como a cliente.');
          return;
        }
        return priorSend.apply(this, arguments);
      };
      wrappedSend.__ccPreview = true;
      window.edduClientAssistantSend = wrappedSend;
    }
    /* Card da Aura só no contexto da cliente (real ou ver-como-cliente):
       nunca injetado nos Documentos/Agendamentos do profissional. */
    ['documents', 'appointments'].forEach(function (view) {
      var prior = window.views[view];
      if (typeof prior === 'function') window.views[view] = function () {
        if (!isRealClient() && !window.__EDDU_CLIENT_PREVIEW_ID) return prior();
        return '<div class="card" onclick="openSheet(\'conceitoCliente\')" style="cursor:pointer;border:1.5px solid #d4af37"><b>Minha Aura Capilar</b><p class="sub">Saúde do fio, guia vivo e memória da sua transformação</p></div>' + prior();
      };
    });
  }
  /* Anti-flash (Carlos 22/12): home antiga nunca aparece antes do
     conceito — scroll sem cockpit/home cliente fica invisível até
     montar; fallback libera após 5s se algo falhar. goHome monta
     sincronamente no mesmo frame. */
  try {
    var antiFlash = document.createElement('style'); antiFlash.id = 'cc-anti-flash';
    antiFlash.textContent = '#professional .eddu-gold-scroll:not(:has(.cc-cockpit)),#client .eddu-gold-scroll:not(:has(.cc-client)){visibility:hidden}body.cc-flash-fallback #professional .eddu-gold-scroll,body.cc-flash-fallback #client .eddu-gold-scroll{visibility:visible}';
    document.head.appendChild(antiFlash);
    setTimeout(function () { if (document.body) document.body.classList.add('cc-flash-fallback'); }, 5000);
  } catch (e) {}
  if (typeof window.goHome === 'function' && !window.goHome.__ccNoFlash) {
    var priorGoHome = window.goHome;
    window.goHome = function () { priorGoHome(); mountHomes(true); dedupeBottomBars(); };
    window.goHome.__ccNoFlash = true;
  }
  install();
  document.addEventListener('DOMContentLoaded', install);
  var remountTimer = null;
  var scheduleRemount = function () {
    if (remountTimer) clearTimeout(remountTimer);
    remountTimer = setTimeout(function () { mountHomes(false); }, 60);
  };
  ['eddu-client-data-loaded', 'eddu-neon-session-changed', 'eddu-neon-sync-complete',
   'eddu-neon-ready', 'eddu-data-synced', 'eddu-neon-data-loaded', 'eddu-neon-data-changed',
   'eddu-neon-client-authenticated', 'eddu-neon-authenticated', 'eddu-notifications-read'
  ].forEach(function (name) {
    if (window.addEventListener) window.addEventListener(name, scheduleRemount);
    document.addEventListener(name, scheduleRemount);
  });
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
      if (res.status >= 500) { // abertura concorrente/Neon acordando: uma nova tentativa antes de mostrar erro
        await new Promise(function (r) { setTimeout(r, 2000); });
        res = await fetch('/api/agenda-approvals', { headers: { 'Authorization': 'Bearer ' + token }, credentials: 'same-origin' });
      }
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
    if (isPreview()) { fail('Pré-visualização: leitura apenas — a marcação é da cliente, na conta dela. Nada foi gravado.'); return; }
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
      if (window.toast) window.toast(box.checked ? 'Cuidado registrado ' : 'Cuidado desmarcado.');
    } catch (e) {
      fail('Erro real ao gravar: ' + (e && e.message || e));
    }
  });
})();
