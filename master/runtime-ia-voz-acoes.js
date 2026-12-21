/* ED & DU — IA com voz, ações e anexos + × pequeno (15/12/2026).
   Pedidos do Carlos (prints da prévia):
   1) × de fechar: caixinha só do tamanho da bolinha, sem arrastar o
      layout pro lado e sem cobrir conteúdo ao rolar.
   2) Voz: pressionar e segurar o botão da IA (órbita ou flutuante) abre
      a bolinha animada captando a voz; toque normal abre a telinha de
      escolher a área, como hoje. Transcrição visível antes de agir.
   3) Ações: "abre uma nova comanda para a cliente X, inclui o serviço Y
      no valor Z" / "lança conta de luz de R$ 200 vencendo dia 20" — a IA
      mostra o que entendeu e SÓ grava após confirmação com um toque.
      Nunca inventa cliente/serviço/valor: sem cadastro real, para e avisa.
   4) Anexo: foto (câmera/galeria) ou PDF lidos no aparelho (mesmos
      leitores da fatura: pdf.js + Tesseract), revisão editável e
      confirmação antes de lançar em Contas a Pagar. Senha de PDF só no
      aparelho, limpa após a leitura.
   Assistente do cliente continua separado, sem voz/ações/anexo internos. */
(function(){
 'use strict';
 var STAFF_ROLES=['admin','manager','receptionist','finance','professional','owner','super_admin','administrator'];
 function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function toast(m){try{if(typeof window.toast==='function')window.toast(m);else alert(m);}catch(_){}}
 function money(v){return 'R$ '+Number(v||0).toFixed(2).replace('.',',');}
 function isClientRole(){return String(window.__EDDU_USER_ROLE||'').toLowerCase()==='client';}
 function isStaffSession(){return !!window.__EDDU_NEON_SESSION&&STAFF_ROLES.indexOf(String(window.__EDDU_USER_ROLE||'').toLowerCase())>=0;}

 /* ---------- núcleo puro (testável) ---------- */
 function norm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim();}
 function parseMoney(text){
  var t=String(text||'');
  var m=t.match(/r\$\s*([\d.]+,\d{2}|\d+(?:[.,]\d{1,2})?)/i)||t.match(/(?:valor|de|por)\s+([\d.]+,\d{2}|\d+(?:[.,]\d{1,2})?)\s*(?:reais)?/i)||t.match(/([\d.]+,\d{2})\s*(?:reais)?/i)||t.match(/(\d+(?:[.,]\d{1,2})?)\s+reais/i);
  if(!m)return null;
  var raw=m[1].replace(/\.(?=\d{3}(?:,|$))/g,'').replace(',','.');
  var v=Number(raw);
  return Number.isFinite(v)&&v>0?Math.round(v*100)/100:null;
 }
 function parseDueDate(text,todayISO){
  var t=norm(text);var today=todayISO?new Date(todayISO+'T12:00:00'):new Date();
  function iso(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  if(/\bamanha\b/.test(t)){var d=new Date(today);d.setDate(d.getDate()+1);return iso(d);}
  if(/\bhoje\b/.test(t))return iso(today);
  var m=t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if(m){var y=m[3]?Number(m[3]):today.getFullYear();if(y<100)y+=2000;
   var dd=new Date(y,Number(m[2])-1,Number(m[1]),12);
   if(dd.getDate()!==Number(m[1]))return null;
   if(!m[3]&&dd<today)dd=new Date(y+1,Number(m[2])-1,Number(m[1]),12);
   return iso(dd);}
  m=t.match(/(?:venc\w*|dia)\s+(\d{1,2})\b/);
  if(m){var day=Number(m[1]);if(day<1||day>31)return null;
   var cand=new Date(today.getFullYear(),today.getMonth(),day,12);
   if(cand<today)cand=new Date(today.getFullYear(),today.getMonth()+1,day,12);
   return iso(cand);}
  return null;
 }
 function findByName(list,text,nameOf){
  var t=' '+norm(text)+' ';
  var exact=(list||[]).filter(function(x){var n=norm(nameOf(x));return n&&t.indexOf(n)>=0;});
  if(exact.length===1)return {item:exact[0]};
  if(exact.length>1){
   exact.sort(function(a,b){return norm(nameOf(b)).length-norm(nameOf(a)).length;});
   if(norm(nameOf(exact[0]))!==norm(nameOf(exact[1])))return {item:exact[0]};
   return {ambiguous:exact};
  }
  return {};
 }
 function extractClientName(text){
  var m=String(text||'').match(/para\s+(?:a\s+|o\s+)?(?:cliente\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{1,60}?)(?:,|\s+inclu|\s+com\s+o\s+servi|\s+servi[cç]o|\s+no\s+valor|\s+valor|$)/i);
  return m?m[1].trim():'';
 }
 /* Interpreta o comando contra o cadastro REAL (clientes/serviços/
    profissionais carregados do Neon). Nunca inventa: faltou ou ambíguo,
    volta missing/errors e nada é gravado. requiresConfirmation sempre. */
 function parseCommand(text,catalog,todayISO){
  catalog=catalog||{};
  var clients=catalog.clients||[],services=catalog.services||[],professionals=catalog.professionals||[];
  var t=norm(text);
  var base={kind:null,ok:false,requiresConfirmation:true,missing:[],errors:[],draft:null,heard:String(text||'')};
  if(/\bcomanda\b/.test(t)){
   base.kind='command';
   var client=findByName(clients,text,function(c){return c.name;});
   if(client.ambiguous){base.errors.push('Achei mais de uma cliente com esse nome: '+client.ambiguous.map(function(c){return c.name;}).join(', ')+'. Fale o nome completo.');return base;}
   if(!client.item){
    var heard=extractClientName(text);
    base.errors.push(heard?('Não achei a cliente "'+heard+'" no cadastro. Confira o nome ou cadastre a cliente antes — não vou inventar cliente.'):'Não entendi para qual cliente é a comanda. Fale o nome completo da cliente.');
    return base;
   }
   var service=findByName(services,text,function(s){return s.name;});
   if(service.ambiguous){base.errors.push('Achei mais de um serviço parecido: '+service.ambiguous.map(function(s){return s.name;}).join(', ')+'. Fale o nome completo do serviço.');return base;}
   var amount=parseMoney(text);
   if(!service.item&&amount===null){base.missing.push('serviço ou valor');base.errors.push('Não achei esse serviço no cadastro e não ouvi o valor. Fale o serviço cadastrado ou o valor.');return base;}
   var price=amount!==null?amount:Number(service.item.price_base!=null?service.item.price_base:(service.item.price||0));
   if(!(price>0)){base.errors.push('O serviço "'+service.item.name+'" está sem preço no cadastro e não ouvi o valor. Fale o valor.');return base;}
   var pro=findByName(professionals,text,function(p){return p.name;});
   var draft={client_id:client.item.id,client_name:client.item.name,
    service_id:service.item?service.item.id:null,
    description:service.item?service.item.name:'Serviço avulso (valor falado)',
    unit_price:price,quantity:1,
    professional_id:pro.item?pro.item.id:(professionals.length===1?professionals[0].id:null),
    professional_name:pro.item?pro.item.name:(professionals.length===1?professionals[0].name:'')};
   if(!draft.professional_id)base.missing.push('profissional');
   base.draft=draft;base.ok=base.missing.length===0;
   return base;
  }
  if(/\bconta\b|\bboleto\b|\bpagar\b/.test(t)){
   base.kind='payable';
   var amt=parseMoney(text);
   if(amt===null){base.missing.push('valor');base.errors.push('Não ouvi o valor da conta. Fale, por exemplo: "lança conta de luz de 200 reais vencendo dia 20".');return base;}
   var due=parseDueDate(text,todayISO);
   if(!due){base.missing.push('vencimento');base.errors.push('Não ouvi o vencimento da conta. Fale o dia ou a data, por exemplo "vencendo dia 20".');return base;}
   var dm=String(text||'').match(/conta\s+(?:de|da|do|das|dos)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{1,50}?)(?:\s+de\s+r?\$?\s*\d|\s+no\s+valor|\s+valor|\s+venc|\s+dia\s+\d|,|$)/i);
   var description=dm?('Conta de '+dm[1].trim()):'Conta lançada pela IA';
   base.draft={description:description,supplier:dm?dm[1].trim():'',amount:amt,due_at:due,category:'Outros',classification:'Salão'};
   base.ok=true;return base;
  }
  return base;
 }
 /* Anexo: fatura (parser existente) ou conta avulsa (valor+vencimento).
    Sem valor/vencimento lidos, volta missing — revisão editável completa. */
 function parseAttachmentText(text,fileName,invoiceParse,todayISO){
  var parsed=null;
  try{parsed=typeof invoiceParse==='function'?invoiceParse(text,fileName||''):null;}catch(_){parsed=null;}
  if(parsed&&parsed.purchases&&parsed.purchases.length&&parsed.total>0){
   return {kind:'invoice',requiresConfirmation:true,parsed:parsed,
    divergence:Math.round((Number(parsed.divergence||0))*100)/100,
    missing:parsed.due_at?[]:['vencimento']};
  }
  var amount=parseMoney(text);
  var due=parseDueDate(text,todayISO);
  var firstLine=String(text||'').split('\n').map(function(l){return l.trim();}).filter(Boolean)[0]||'';
  var missing=[];
  if(amount===null)missing.push('valor');
  if(!due)missing.push('vencimento');
  return {kind:'payable',requiresConfirmation:true,missing:missing,
   draft:{description:firstLine.slice(0,120)||'Conta do anexo',supplier:'',amount:amount||0,
    due_at:due||'',category:'Outros',classification:'Salão'}};
 }
 function voiceSupport(win){
  var SR=win&&(win.SpeechRecognition||win.webkitSpeechRecognition);
  return SR?{supported:true,Recognition:SR}:{supported:false,
   message:'Este navegador não tem reconhecimento de voz. Escreva o comando no campo de texto — funciona do mesmo jeito.'};
 }
 window.edduIaVozParseCommand=parseCommand;
 window.edduIaVozParseAttachment=parseAttachmentText;
 window.edduIaVozSupport=voiceSupport;

 /* ---------- estilos: × pequeno + painel + bolinha de voz ---------- */
 function ensureStyles(){
  if(document.getElementById('eddu-ia-voz-css'))return;
  var s=document.createElement('style');s.id='eddu-ia-voz-css';
  s.textContent=[
   /* 1) × pequeno: caixa só do tamanho da bolinha (36px), absoluta no
      canto, sem float/margem que empurre ou arraste o layout; título
      reserva espaço à direita para nunca ficar embaixo dela. */
   '#shade .sheet{box-sizing:border-box;max-width:100vw !important;overflow-x:hidden !important}',
   '#shade .sheet>.close,#shade .sheet>.master-sheet-close{position:absolute !important;top:10px !important;right:10px !important;left:auto !important;float:none !important;width:36px !important;height:36px !important;min-width:36px !important;max-width:36px !important;min-height:36px !important;max-height:36px !important;padding:0 !important;margin:0 !important;font-size:20px !important;line-height:36px !important;text-align:center;z-index:30}',
   '#shade .sheet #view>h2:first-child{padding-right:48px}',
   /* Painel de ações/anexo dentro do assistente da equipe. */
   '.eddu-ia-panel{margin-top:12px;border:1px solid #d4af37;border-radius:16px;background:#fffdf5;padding:12px}',
   '.eddu-ia-panel h3{margin:0 0 6px;color:#2a1245}',
   '.eddu-ia-actions{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}',
   '.eddu-ia-actions .btn{flex:1 1 auto}',
   '.eddu-ia-review{margin-top:10px;border:1px solid #b8912a;border-radius:14px;background:#fff8e1;padding:12px;color:#2a1245}',
   '.eddu-ia-review label{display:block;margin:8px 0;font-size:13px;font-weight:700}',
   '.eddu-ia-review input,.eddu-ia-review select{width:100%;box-sizing:border-box;margin-top:4px}',
   '.eddu-ia-err{margin-top:10px;border:1px solid #e5b4ac;border-radius:14px;background:#fff0ed;color:#8f1d1d;padding:12px;font-size:14px}',
   '.eddu-ia-ok{margin-top:10px;border:1px solid #9ccc9c;border-radius:14px;background:#eef7ee;color:#1c5c2e;padding:12px;font-size:14px}',
   /* Bolinha de voz (captando som), dourada e pulsante. */
   '#eddu-voice-overlay{position:fixed;inset:0;z-index:100050;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:rgba(26,10,46,.72);color:#fff8e1;text-align:center;padding:24px}',
   '#eddu-voice-overlay[hidden]{display:none}',
   '#eddu-voice-ball{width:120px;height:120px;border-radius:50%;border:2px solid #f7e08a;background:radial-gradient(circle at 35% 30%,#fbeea9,#d4af37 60%,#b8912a);box-shadow:0 0 0 0 rgba(212,175,55,.55);animation:edduVoicePulse 1.1s ease-in-out infinite;transition:transform .12s ease}',
   '@keyframes edduVoicePulse{0%{box-shadow:0 0 0 0 rgba(212,175,55,.55)}50%{box-shadow:0 0 0 34px rgba(212,175,55,0)}100%{box-shadow:0 0 0 0 rgba(212,175,55,0)}}',
   '#eddu-voice-transcript{max-width:520px;font-size:18px;font-weight:700;line-height:1.45;min-height:52px}',
   '#eddu-voice-hint{font-size:14px;opacity:.9}'
  ].join('\n');
  document.head.appendChild(s);
 }

 /* ---------- estado + sessão ---------- */
 var state={draft:null,attachment:null,sending:false,voiceOn:false,heard:''};
 function catalog(){
  var d=window.data||{};
  var active=function(rows){return (Array.isArray(rows)?rows:[]).filter(function(x){return x&&x.active!==false;});};
  return {clients:active(d.clients),services:active(d.services),professionals:active(d.professionals)};
 }
 async function sessionHeaders(){
  var result=await window.EDDU_NEON_REFRESH_SESSION?.();
  var session=(result&&result.data&&result.data.session)||(result&&result.session)||result;
  var token=await window.EDDU_NEON_GET_ACCESS_TOKEN?.()||(session&&(session.token||session.accessToken||session.access_token));
  if(!token)throw new Error('Sessão autenticada do Neon indisponível. Entre novamente.');
  return {Authorization:'Bearer '+token};
 }
 async function apiPost(path,body){
  var headers=await sessionHeaders();
  var r=await fetch(path,{method:'POST',credentials:'include',
   headers:Object.assign({'Content-Type':'application/json'},headers),body:JSON.stringify(body)});
  var data=await r.json().catch(function(){return null;});
  if(!r.ok||!data||data.ok===false)throw new Error((data&&(data.message||data.detail||data.error))||('HTTP_'+r.status));
  return data;
 }

 /* ---------- painel dentro do assistente ---------- */
 function panelHtml(){
  var support=voiceSupport(window);
  return '<div class="eddu-ia-panel" id="eddu-ia-panel">'
   +'<h3>🎙️ Voz, ações e anexos</h3>'
   +'<p class="sub">Segure o botão da IA e fale, ou toque em Falar: “abre uma nova comanda para a cliente … inclui o serviço … no valor …” ou “lança conta de luz de 200 reais vencendo dia 20”. Eu mostro o que entendi e só gravo depois da sua confirmação.</p>'
   +(support.supported?'':'<p class="sub" style="color:#8f1d1d;font-weight:700">'+esc(support.message)+'</p>')
   +'<div class="eddu-ia-actions">'
   +'<button type="button" class="btn primary" onclick="window.edduIaVoiceToggle()"'+(support.supported?'':' disabled')+'>🎙️ Falar com a IA</button>'
   +'<label class="btn" style="text-align:center;cursor:pointer">📷 Foto da conta<input type="file" accept="image/*" capture="environment" hidden onchange="window.edduIaAttach(this)"></label>'
   +'<label class="btn" style="text-align:center;cursor:pointer">🖼️ Galeria ou PDF<input type="file" accept="image/*,application/pdf,.pdf" hidden onchange="window.edduIaAttach(this)"></label>'
   +'</div>'
   +'<label style="display:block;font-size:13px;font-weight:700">Senha do PDF (só se o anexo pedir)<input id="eddu-ia-pdf-password" type="password" autocomplete="off" placeholder="Digite a senha do PDF" style="width:100%;box-sizing:border-box;margin-top:4px"></label>'
   +'<p class="eddu-assistant-note">A leitura do anexo é feita neste aparelho; a senha não é salva nem enviada. Nada é lançado sem a sua confirmação.</p>'
   +'<div id="eddu-ia-result"></div>'
   +'</div>';
 }
 function resultBox(){return document.getElementById('eddu-ia-result');}
 function showError(msg){var b=resultBox();if(b)b.innerHTML='<div class="eddu-ia-err">'+esc(msg)+'</div>';toast(msg);}
 function showOk(msg){var b=resultBox();if(b)b.innerHTML='<div class="eddu-ia-ok">✓ '+esc(msg)+'</div>';toast(msg);}

 function renderReview(parsed){
  var b=resultBox();if(!b)return;
  state.draft=parsed;
  if(parsed.errors&&parsed.errors.length){showError(parsed.errors.join(' '));return;}
  if(parsed.kind==='command'){
   var d=parsed.draft;var pros=catalog().professionals;
   var proSelect=pros.length>1
    ?'<label>Profissional<select id="eddu-ia-pro">'+pros.map(function(p){return '<option value="'+esc(p.id)+'"'+(p.id===d.professional_id?' selected':'')+'>'+esc(p.name)+'</option>';}).join('')+'</select></label>'
    :'<p class="sub">Profissional: <b>'+esc(d.professional_name||'—')+'</b></p>';
   b.innerHTML='<div class="eddu-ia-review"><h3>Entendi assim — confira antes de gravar</h3>'
    +'<p class="sub">Nova comanda para <b>'+esc(d.client_name)+'</b></p>'
    +'<label>Serviço<input id="eddu-ia-desc" value="'+esc(d.description)+'" maxlength="180"></label>'
    +'<label>Valor (R$)<input id="eddu-ia-amount" type="number" step="0.01" min="0.01" value="'+Number(d.unit_price).toFixed(2)+'"></label>'
    +proSelect
    +'<div class="eddu-ia-actions"><button type="button" class="btn primary" onclick="window.edduIaConfirm()">✓ Confirmar e criar comanda</button>'
    +'<button type="button" class="btn" onclick="window.edduIaCancel()">Cancelar</button></div></div>';
   return;
  }
  if(parsed.kind==='payable'){
   var p=parsed.draft;
   b.innerHTML='<div class="eddu-ia-review"><h3>Entendi assim — confira antes de gravar</h3>'
    +'<label>Conta<input id="eddu-ia-desc" value="'+esc(p.description)+'" maxlength="180"></label>'
    +'<label>Valor (R$)<input id="eddu-ia-amount" type="number" step="0.01" min="0.01" value="'+Number(p.amount||0).toFixed(2)+'"></label>'
    +'<label>Vencimento<input id="eddu-ia-due" type="date" value="'+esc(p.due_at||'')+'"></label>'
    +(parsed.missing&&parsed.missing.length?'<p class="sub" style="color:#8f1d1d;font-weight:700">Não consegui ler: '+esc(parsed.missing.join(', '))+'. Complete acima antes de confirmar.</p>':'')
    +'<div class="eddu-ia-actions"><button type="button" class="btn primary" onclick="window.edduIaConfirm()">✓ Confirmar e lançar conta</button>'
    +'<button type="button" class="btn" onclick="window.edduIaCancel()">Cancelar</button></div></div>';
   return;
  }
  if(parsed.kind==='invoice'){
   var inv=parsed.parsed;
   var rows=inv.purchases.map(function(x){return '<div class="row"><span>'+esc(x.merchant)+'</span><b>'+money(x.amount)+'</b></div>';}).join('');
   b.innerHTML='<div class="eddu-ia-review"><h3>Fatura lida — confira antes de gravar</h3>'
    +'<p class="sub">'+esc(inv.layout_message||'')+' · '+inv.purchases.length+' lançamento(s) · total '+money(inv.total)+'</p>'
    +rows
    +'<label>Cartão<input id="eddu-ia-card" value="'+esc(inv.card_name||'')+'" maxlength="120"></label>'
    +'<label>Vencimento da fatura<input id="eddu-ia-due" type="date" value="'+esc(inv.due_at||'')+'"></label>'
    +(Math.abs(parsed.divergence)>0.01?'<p class="sub" style="color:#8f1d1d;font-weight:700">⚠ A soma não fecha com o total: divergência de '+money(parsed.divergence)+'. Confira na tela de Contas a Pagar → Lançar fatura, ou lance mesmo assim com a divergência registrada.</p>':'<p class="sub">✓ Soma confere com o total.</p>')
    +'<div class="eddu-ia-actions"><button type="button" class="btn primary" onclick="window.edduIaConfirm()">✓ Confirmar e lançar fatura</button>'
    +'<button type="button" class="btn" onclick="window.edduIaCancel()">Cancelar</button></div></div>';
  }
 }
 window.edduIaCancel=function(){state.draft=null;var b=resultBox();if(b)b.innerHTML='';};

 window.edduIaConfirm=async function(){
  var parsed=state.draft;
  if(!parsed||state.sending)return;
  var val=function(id){var el=document.getElementById(id);return el?el.value:'';};
  state.sending=true;
  try{
   if(parsed.kind==='command'){
    var d=parsed.draft;
    var amount=Number(val('eddu-ia-amount'));
    var desc=String(val('eddu-ia-desc')||'').trim();
    var proId=val('eddu-ia-pro')||d.professional_id;
    if(!desc||!(amount>0))throw new Error('Confira o serviço e o valor antes de confirmar.');
    if(!proId)throw new Error('Escolha o profissional da comanda.');
    var item={item_type:'service',service_id:d.service_id||null,description:desc,quantity:1,unit_price:amount,total:amount};
    await apiPost('/api/commands',{client_id:d.client_id,professional_id:proId,items:[item],subtotal:amount,discount:0,total:amount});
    showOk('Comanda criada para '+d.client_name+': '+desc+' · '+money(amount)+'.');
   }else if(parsed.kind==='payable'){
    var p=parsed.draft;
    var amt=Number(val('eddu-ia-amount'));
    var due=String(val('eddu-ia-due')||'').slice(0,10);
    var description=String(val('eddu-ia-desc')||'').trim();
    if(!description||!(amt>0)||!/^\d{4}-\d{2}-\d{2}$/.test(due))throw new Error('Confira a conta, o valor e o vencimento antes de confirmar.');
    await apiPost('/api/payables',{description:description,supplier:p.supplier||null,amount:amt,due_at:due,
     category:p.category||'Outros',classification:p.classification||'Salão',
     metadata:{source:'ia-voz-anexo'}});
    showOk('Conta lançada: '+description+' · '+money(amt)+' · vencimento '+due.split('-').reverse().join('/')+'.');
   }else if(parsed.kind==='invoice'){
    var inv=parsed.parsed;
    var card=String(val('eddu-ia-card')||'').trim();
    var dueAt=String(val('eddu-ia-due')||'').slice(0,10);
    if(!card||!/^\d{4}-\d{2}-\d{2}$/.test(dueAt))throw new Error('Informe o cartão e o vencimento da fatura.');
    var res=await apiPost('/api/payables',{action:'invoice-import',
     invoice:{card_name:card,card_last4:inv.card_last4||null,due_at:dueAt,total:inv.total,
      category:'Cartão',classification:'Salão',filename:state.attachmentName||null,mime_type:state.attachmentType||null},
     purchases:inv.purchases.map(function(x){return {merchant:x.merchant,amount:x.amount,date:x.date||null,
      installments:x.installments||null,installment_no:x.installment_no||null};}),
     raw_text:String(inv.raw_text||'').slice(0,4000)});
    var imp=res.import||{};
    if(imp.duplicate)throw new Error('Esta fatura já foi lançada antes. Nada foi duplicado.');
    showOk('Fatura lançada: '+(imp.created_count||0)+' conta(s) a pagar criada(s).');
   }
   state.draft=null;
   try{await window.EDDU_NEON_SYNC?.();}catch(_){}
   try{if(typeof window.edduPayablesReload==='function')await window.edduPayablesReload(false);}catch(_){}
  }catch(e){
   showError('Não consegui gravar: '+String((e&&e.message)||e));
  }finally{state.sending=false;}
 };

 /* Comando por texto/voz: ação reconhecida vai para revisão; pergunta
    comum continua no chat normal (campo preenchido, sem gravar nada). */
 function handleHeard(text){
  var clean=String(text||'').trim();
  if(!clean)return;
  if(typeof window.openSheet==='function')window.openSheet('assistant');
  setTimeout(function(){
   ensurePanel();
   var parsed=parseCommand(clean,catalog());
   if(parsed.kind){
    var input=document.getElementById('eddu-assistant-input');
    if(input)input.value=clean;
    renderReview(parsed);
   }else{
    var box=document.getElementById('eddu-assistant-input');
    if(box){box.value=clean;box.focus();}
    if(typeof window.edduAssistantDraft==='function')window.edduAssistantDraft(clean);
    toast('Ouvi: "'+clean+'". Toque em Enviar para perguntar, ou fale um comando de comanda/conta.');
   }
  },120);
 }
 window.edduIaHandleHeard=handleHeard;

 /* ---------- anexo: leitura no aparelho ---------- */
 function isPdf(file){return /pdf$/i.test(file.type||'')||/\.pdf$/i.test(file.name||'');}
 async function extractText(file,pdfPassword){
  if(isPdf(file)){
   var pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs');
   pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
   var buf=await file.arrayBuffer();
   var options={data:buf};if(pdfPassword)options.password=pdfPassword;
   var pdf=await pdfjs.getDocument(options).promise;
   try{
    var out='';
    for(var p=1;p<=pdf.numPages;p++){
     var tc=await (await pdf.getPage(p)).getTextContent();
     var rows=new Map();
     (tc.items||[]).forEach(function(item){
      if(!item||!item.str)return;
      var y=item.transform?Math.round(item.transform[5]):0;
      var x=item.transform?item.transform[4]:0;
      var key=null;rows.forEach(function(_,k){if(key===null&&Math.abs(k-y)<=2)key=k;});
      if(key===null){key=y;rows.set(key,[]);}
      rows.get(key).push({x:x,str:item.str});
     });
     out+=Array.from(rows.entries()).sort(function(a,b){return b[0]-a[0];})
      .map(function(e){return e[1].sort(function(a,b){return a.x-b.x;}).map(function(i){return i.str;}).join(' ');}).join('\n')+'\n';
    }
    return out;
   }finally{try{await pdf.destroy();}catch(_){}}
  }
  var Tesseract=await import('https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.esm.min.mjs');
  var worker=await Tesseract.createWorker(['por','eng']);
  try{
   var result=await worker.recognize(file);
   return result&&result.data?result.data.text:'';
  }finally{try{await worker.terminate();}catch(_){}}
 }
 window.edduIaAttach=async function(input){
  var file=input&&input.files?input.files[0]:null;
  if(input)input.value='';
  if(!file)return;
  if(!isStaffSession()||isClientRole()){showError('Anexo da IA é só para a equipe do salão.');return;}
  var passwordEl=document.getElementById('eddu-ia-pdf-password');
  var pdfPassword=isPdf(file)&&passwordEl?String(passwordEl.value||''):'';
  var b=resultBox();if(b)b.innerHTML='<div class="eddu-ia-review">Lendo o anexo no aparelho… Na primeira vez o leitor é baixado (grátis) e pode demorar alguns segundos.</div>';
  try{
   var text=await extractText(file,pdfPassword);
   if(!text||!text.trim())throw new Error('Não consegui ler texto neste anexo (foto escura ou PDF sem texto). Tente outra foto ou lance manualmente.');
   state.attachmentName=file.name;state.attachmentType=file.type||'';
   renderReview(parseAttachmentText(text,file.name,window.edduInvoiceOcrParse));
  }catch(e){
   var msg=String((e&&e.message)||e);
   if(/password|senha/i.test(msg))msg='Este PDF pede senha. Digite a senha no campo do painel e anexe de novo — a senha fica só neste aparelho.';
   showError(msg);
  }finally{
   pdfPassword='';if(passwordEl)passwordEl.value='';
  }
 };

 /* ---------- voz: bolinha animada ---------- */
 var recognition=null;
 function overlay(show,transcript){
  var el=document.getElementById('eddu-voice-overlay');
  if(!el){
   el=document.createElement('div');el.id='eddu-voice-overlay';el.hidden=true;
   el.innerHTML='<div id="eddu-voice-ball" aria-hidden="true"></div>'
    +'<div id="eddu-voice-transcript" role="status" aria-live="polite"></div>'
    +'<div id="eddu-voice-hint">Ouvindo… fale o comando. Toque na tela para parar.</div>';
   el.addEventListener('click',function(){stopVoice();});
   document.body.appendChild(el);
  }
  el.hidden=!show;
  if(transcript!=null){
   var t=document.getElementById('eddu-voice-transcript');if(t)t.textContent=transcript;
   var ball=document.getElementById('eddu-voice-ball');
   if(ball)ball.style.transform='scale('+(1+Math.min(0.35,String(transcript).length/220))+')';
  }
 }
 function stopVoice(){
  if(recognition){try{recognition.stop();}catch(_){}}
 }
 function startVoice(){
  if(!isStaffSession()||isClientRole()){toast('A IA com voz é só para a equipe do salão.');return;}
  var support=voiceSupport(window);
  if(!support.supported){toast(support.message);if(typeof window.openSheet==='function')window.openSheet('assistant');return;}
  if(state.voiceOn){stopVoice();return;}
  var rec=new support.Recognition();
  recognition=rec;state.voiceOn=true;state.heard='';
  rec.lang='pt-BR';rec.interimResults=true;rec.continuous=false;rec.maxAlternatives=1;
  overlay(true,'');
  rec.onresult=function(ev){
   var finalText='',interim='';
   for(var i=ev.resultIndex;i<ev.results.length;i++){
    if(ev.results[i].isFinal)finalText+=ev.results[i][0].transcript;
    else interim+=ev.results[i][0].transcript;
   }
   if(finalText)state.heard=(state.heard+' '+finalText).trim();
   overlay(true,(state.heard+' '+interim).trim()||'…');
  };
  rec.onerror=function(ev){
   var code=ev&&ev.error?ev.error:'';
   state.voiceOn=false;overlay(false);
   if(code==='not-allowed'||code==='service-not-allowed')toast('Microfone bloqueado. Libere o microfone do navegador ou escreva o comando no campo de texto.');
   else if(code==='no-speech')toast('Não ouvi nada. Segure o botão da IA e fale de novo, ou escreva o comando.');
   else if(code!=='aborted')toast('A voz falhou agora ('+code+'). Escreva o comando no campo de texto.');
  };
  rec.onend=function(){
   state.voiceOn=false;overlay(false);
   var heard=state.heard.trim();state.heard='';
   if(heard)handleHeard(heard);
  };
  try{rec.start();}catch(e){state.voiceOn=false;overlay(false);toast('Não consegui ligar o microfone agora. Escreva o comando no campo de texto.');}
 }
 window.edduIaVoiceToggle=function(){if(state.voiceOn)stopVoice();else startVoice();};

 /* Pressionar e segurar (órbita + flutuante) = voz; toque = telinha. */
 function bindHold(el){
  if(!el||el.__edduHoldBound)return;
  el.__edduHoldBound=true;
  var timer=null,held=false;
  el.addEventListener('pointerdown',function(){
   held=false;
   timer=setTimeout(function(){held=true;startVoice();},450);
  });
  ['pointerup','pointerleave','pointercancel'].forEach(function(ev){
   el.addEventListener(ev,function(){if(timer){clearTimeout(timer);timer=null;}});
  });
  el.addEventListener('click',function(ev){
   if(held){ev.preventDefault();ev.stopImmediatePropagation();held=false;}
  },true);
  el.setAttribute('title','Toque para abrir · segure para falar com a IA');
 }
 function ensurePanel(){
  if(!isStaffSession()||isClientRole())return;
  var input=document.getElementById('eddu-assistant-input');
  if(!input||document.getElementById('eddu-ia-panel'))return;
  var row=input.closest?input.closest('.eddu-assistant-row'):null;
  var holder=document.createElement('div');
  holder.innerHTML=panelHtml();
  var panel=holder.firstChild;
  if(row&&row.parentNode)row.parentNode.insertBefore(panel,row.nextSibling);
  else input.parentNode.appendChild(panel);
 }
 function refresh(){
  ensureStyles();
  bindHold(document.getElementById('eddu-orbit-ai'));
  bindHold(document.getElementById('eddu-assistant-fab'));
  ensurePanel();
 }
 function boot(){
  refresh();
  setInterval(refresh,500);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);
 else boot();
 window.EDDU_IA_VOZ_ACOES_RUNTIME_READY=true;
})();
