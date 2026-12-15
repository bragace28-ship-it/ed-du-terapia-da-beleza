/* ED & DU — frente UX Dribbble e Behance (14/12/2026).
   Padrões estudados nos cases, identidade ED & DU mantida (marfim/creme,
   roxo escuro, dourado, lótus, órbita com IA no centro, app do cliente
   nunca escuro):
   1) Barra inferior flutuante, item ativo em pílula dourada.
   2) Hierarquia por respiro: títulos maiores, cartões com sombra difusa
      e contorno leve, metadados pequenos em cinza.
   3) Financeiro número-herói + gráfico de dados reais + chips de período
      (conciliação e Contas a Pagar; sem dado, sem herói — nada inventado).
   4) Agenda em faixa de dias com o selecionado em destaque dourado.
   5) CTA primário em pílula larga nas folhas; secundário discreto.
   6) Listas financeiras com ícone circular e valor à direita. */
(function(){
 'use strict';
 function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function money(v){return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);}
 function signedMoney(v){var n=Number(v)||0;return (n>0?'+ ':'')+money(n);}
 function monthLabel(key){
  var label=new Date(String(key||'')+'-15T12:00:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
  return label.charAt(0).toUpperCase()+label.slice(1);
 }
 function monthShort(key){
  return new Date(String(key||'')+'-15T12:00:00').toLocaleDateString('pt-BR',{month:'short'}).replace('.','');
 }
 function keyOf(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
 function monthKeyOffset(offset,from){
  var base=from?new Date(String(from).slice(0,10)+'T12:00:00'):new Date();
  return keyOf(new Date(base.getFullYear(),base.getMonth()+offset,15)).slice(0,7);
 }

 /* ---------- 3) Número-herói: conciliação ---------- */
 /* Série diária REAL dos lançamentos do mês (transferência entre contas
    fora, igual à análise). Dia sem movimento não entra — nada inventado. */
 function dailySeries(entries,month){
  var byDay={};
  (Array.isArray(entries)?entries:[]).forEach(function(e){
   if(!e||String(e.date).slice(0,7)!==month)return;
   if(e.classification==='transferencia')return;
   var day=String(e.date).slice(8,10);
   if(!byDay[day])byDay[day]={day:day,in:0,out:0};
   var amount=Number(e.amount)||0;
   if(amount>0)byDay[day].in+=amount;else byDay[day].out+=-amount;
  });
  return Object.keys(byDay).sort().map(function(day){
   var x=byDay[day];
   x.in=Math.round(x.in*100)/100;x.out=Math.round(x.out*100)/100;
   return x;
  });
 }
 function periodChips(reference,handler){
  var refMonth=String(reference||'').slice(0,7);
  var current=monthKeyOffset(0),previous=monthKeyOffset(-1);
  return '<div class="eddu-ux-chips" role="group" aria-label="Período">'
   +'<button type="button" class="'+(refMonth===current?'active':'')+'" onclick="'+handler+'(0)">Mês atual</button>'
   +'<button type="button" class="'+(refMonth===previous?'active':'')+'" onclick="'+handler+'(-1)">Mês anterior</button>'
   +'</div>';
 }
 function bankHero(state){
  var h=state&&state.history,a=h&&h.analysis;
  if(!a||!a.total_entries)return '';
  var series=dailySeries(h.entries,a.month);
  var max=series.reduce(function(m,x){return Math.max(m,x.in,x.out);},0);
  var chart='';
  if(series.length&&max>0){
   chart='<div class="eddu-ux-chart" aria-label="Entradas e saídas por dia em '+esc(monthLabel(a.month))+'">'
    +series.map(function(x){
      return '<div class="eddu-ux-bar-day" title="Dia '+esc(x.day)+' · entrou '+esc(money(x.in))+' · saiu '+esc(money(x.out))+'">'
       +'<div class="eddu-ux-bars">'
       +'<span class="in" style="height:'+Math.max(3,Math.round(x.in/max*100))+'%"></span>'
       +'<span class="out" style="height:'+Math.max(3,Math.round(x.out/max*100))+'%"></span>'
       +'</div><small>'+esc(x.day)+'</small></div>';
     }).join('')
    +'</div><div class="eddu-ux-legend"><span class="in">Entrou</span><span class="out">Saiu</span><span>por dia, sem transferências entre contas</span></div>';
  }
  var change=a.net_change>0?'▲ '+money(a.net_change):a.net_change<0?'▼ '+money(-a.net_change):'igual';
  return '<section class="eddu-ux-hero"><small>Resultado de '+esc(monthLabel(a.month).toLowerCase())
   +(state.account&&state.account!=='Todas'?' · '+esc(state.account):' · todas as contas')+'</small>'
   +'<b class="eddu-ux-hero-number">'+esc(signedMoney(a.current.net))+'</b>'
   +'<div class="eddu-ux-hero-sub"><span>Entrou <b>'+esc(money(a.current.in))+'</b></span>'
   +'<span>Saiu <b>'+esc(money(a.current.out))+'</b></span>'
   +'<span>'+esc(change)+' vs. '+esc(monthLabel(a.previous_month).toLowerCase())+'</span></div>'
   +periodChips(state.reference,'window.edduUxBankMonth')
   +chart+'</section>';
 }

 /* ---------- 3) Número-herói: Contas a Pagar ---------- */
 function payablesHero(state){
  var a=state&&state.analysis;
  if(!a||(!a.month_count&&!a.pending_total))return '';
  var future=Array.isArray(a.future_installments)?a.future_installments:[];
  var max=future.reduce(function(m,x){return Math.max(m,Number(x.total)||0);},0);
  var chart='';
  if(future.length&&max>0){
   chart='<div class="eddu-ux-chart months" aria-label="Parcelas futuras projetadas por mês">'
    +future.map(function(x){
      return '<div class="eddu-ux-bar-day" title="'+esc(monthLabel(x.month))+' · '+esc(x.count)+' parcela(s) · '+esc(money(x.total))+'">'
       +'<div class="eddu-ux-bars"><span class="gold" style="height:'+Math.max(3,Math.round((Number(x.total)||0)/max*100))+'%"></span></div>'
       +'<small>'+esc(monthShort(x.month))+'</small></div>';
     }).join('')
    +'</div><div class="eddu-ux-legend"><span class="gold">Parcelas futuras projetadas</span><span>total comprometido '+esc(money(a.future_installments_total))+'</span></div>';
  }
  var change=a.month_change_percent===null||a.month_change_percent===undefined
   ?'sem base no mês anterior'
   :(a.month_change>0?'▲ ':a.month_change<0?'▼ ':'')+money(Math.abs(a.month_change))+' vs. '+monthLabel(a.previous_month).toLowerCase();
  return '<section class="eddu-ux-hero"><small>Total de contas de '+esc(monthLabel(a.month).toLowerCase())+'</small>'
   +'<b class="eddu-ux-hero-number">'+esc(money(a.month_total))+'</b>'
   +'<div class="eddu-ux-hero-sub"><span>'+esc(a.month_count)+' conta(s)</span>'
   +'<span>Falta pagar <b>'+esc(money(a.month_remaining))+'</b></span>'
   +'<span>'+esc(change)+'</span></div>'
   +periodChips(state.reference,'window.edduUxPayablesMonth')
   +chart+'</section>';
 }

 /* ---------- 4) Agenda em faixa de dias ---------- */
 function monthDiff(fromKey,toKey){
  var a=String(fromKey||'').slice(0,7).split('-'),b=String(toKey||'').slice(0,7).split('-');
  if(a.length<2||b.length<2)return 0;
  return (Number(b[0])-Number(a[0]))*12+(Number(b[1])-Number(a[1]));
 }
 function dayStrip(selectedKey,busyKeys){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(selectedKey||'')))return '';
  var busy={};(busyKeys||[]).forEach(function(k){busy[k]=true;});
  var base=new Date(selectedKey+'T12:00:00');
  var today=keyOf(new Date());
  var days='';
  for(var i=-3;i<=10;i++){
   var d=new Date(base.getFullYear(),base.getMonth(),base.getDate()+i);
   var k=keyOf(d);
   var weekday=d.toLocaleDateString('pt-BR',{weekday:'short'}).replace('.','');
   days+='<button type="button" class="eddu-ux-day'+(k===selectedKey?' selected':'')+(k===today?' today':'')+'"'
    +' data-eddu-ux-day="'+k+'" aria-label="'+esc(d.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'}))+(busy[k]?' (com agendamento)':'')+'"'
    +(k===selectedKey?' aria-current="date"':'')
    +' onclick="window.edduUxSelectDay(\''+k+'\')">'
    +'<small>'+esc(weekday)+'</small><b>'+d.getDate()+'</b>'
    +'<i>'+(busy[k]?'●':'')+'</i></button>';
  }
  return '<div class="eddu-ux-daystrip" role="group" aria-label="Dias da agenda">'+days+'</div>';
 }
 function agendaStripFromHtml(html){
  var selected=null,busy=[];
  var re=/cal-day\s+(busy|clean)\s+(selected\s*)?"\s+onclick="masterAgendaSelectDay\('(\d{4}-\d{2}-\d{2})'\)"/g,m;
  while((m=re.exec(html))!==null){
   if(m[1]==='busy')busy.push(m[3]);
   if(m[2])selected=m[3];
  }
  if(!selected)return '';
  return dayStrip(selected,busy);
 }

 /* Funções puras expostas (smoke + reuso). */
 window.edduUxDailySeries=dailySeries;
 window.edduUxBankHero=bankHero;
 window.edduUxPayablesHero=payablesHero;
 window.edduUxDayStrip=dayStrip;
 window.edduUxMonthDiff=monthDiff;
 window.edduUxAgendaStripFromHtml=agendaStripFromHtml;

 if(typeof document==='undefined')return;

 /* ---------- Estilos ---------- */
 function ensureStyles(){
  if(document.getElementById('eddu-ux-css'))return;
  var s=document.createElement('style');s.id='eddu-ux-css';
  s.textContent=[
   /* 1) Barra inferior flutuante (profissional e cliente). */
   'body #eddu-old-home .eddu-gold-pro-nav{flex:0 0 auto !important;min-height:0 !important;margin:0 12px calc(10px + env(safe-area-inset-bottom)) !important;padding:8px 6px !important;border:1px solid #c7a452 !important;border-radius:28px !important;background:linear-gradient(180deg,#fffdf5,#f3e3b0) !important;box-shadow:0 14px 30px rgba(94,69,42,.28),inset 0 2px 4px rgba(255,255,255,.9) !important}',
   'body #eddu-old-home .eddu-gold-pro-nav button{gap:3px !important;padding:7px 2px !important;color:#7a6a4a !important;border-radius:999px !important}',
   'body #eddu-old-home .eddu-gold-pro-nav button.active{color:#2a1245 !important;background:linear-gradient(165deg,#fbeea9,#f3d97a 45%,#d4af37) !important;border:1px solid #b8912a !important;border-radius:999px !important;box-shadow:0 6px 14px rgba(120,90,20,.35),inset 0 2px 3px rgba(255,255,255,.8) !important}',
   'body #client.eddu-gold-home .client-bottom-nav-v20{margin:auto 12px calc(10px + env(safe-area-inset-bottom)) !important;padding:8px 6px !important;border:1px solid #c7a452 !important;border-radius:28px !important;background:linear-gradient(180deg,#fffdf5,#f3e3b0) !important;box-shadow:0 14px 30px rgba(94,69,42,.28),inset 0 2px 4px rgba(255,255,255,.9) !important}',
   'body #client.eddu-gold-home .client-bottom-nav-v20 button{color:#7a6a4a !important;border-radius:999px !important;padding:7px 2px !important}',
   'body #client.eddu-gold-home .client-bottom-nav-v20 button.active{color:#2a1245 !important;background:linear-gradient(165deg,#fbeea9,#f3d97a 45%,#d4af37) !important;border:1px solid #b8912a !important;border-radius:999px !important;box-shadow:0 6px 14px rgba(120,90,20,.35),inset 0 2px 3px rgba(255,255,255,.8) !important}',
   /* Botões flutuantes da IA acompanham a barra mais baixa, sem cobrir. */
   'body #eddu-assistant-fab{bottom:calc(112px + env(safe-area-inset-bottom)) !important}',
   'body #eddu-client-assistant-fab{bottom:calc(112px + env(safe-area-inset-bottom)) !important}',
   /* 2) Hierarquia por respiro nas folhas. */
   '#shade .sheet h2{font-size:30px;font-weight:900;letter-spacing:-.01em;line-height:1.12}',
   '#shade .sheet h3{font-size:13px;font-weight:900;text-transform:uppercase;letter-spacing:.05em;color:#8a6d1b}',
   '#shade .sheet .sub{color:#7b7180;font-size:13.5px}',
   '#shade .sheet .card{border:1px solid rgba(212,175,55,.35) !important;border-radius:18px !important;box-shadow:0 10px 24px rgba(94,69,42,.10) !important}',
   '#shade .sheet .kpi,#shade .sheet .metric{border:1px solid rgba(212,175,55,.30) !important;border-radius:16px !important;box-shadow:0 8px 20px rgba(94,69,42,.08) !important}',
   '#shade .sheet .option{border-radius:16px !important;box-shadow:0 8px 20px rgba(94,69,42,.08)}',
   /* 5) CTA primário em pílula larga; secundário discreto. */
   '#shade .sheet .btn.primary.full,#shade .sheet .btn.green.full{border-radius:999px !important;min-height:56px;font-size:16px}',
   '#shade .sheet .btn.full:not(.primary):not(.green){border-radius:999px !important;min-height:50px;background:linear-gradient(180deg,#fffdf5,#faf1da) !important;color:#4a1568 !important;border:1px solid #d8c08a !important;box-shadow:none !important}',
   /* 3) Número-herói financeiro. */
   '.eddu-ux-hero{border-radius:22px;padding:18px 16px 14px;display:grid;gap:8px;color:#fdf6dd;background:radial-gradient(ellipse at 85% -20%,rgba(212,175,55,.55),transparent 55%),linear-gradient(150deg,#3b1660,#2a1245 70%);border:1px solid #b8912a;box-shadow:0 16px 32px rgba(42,18,69,.35)}',
   '.eddu-ux-hero>small{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:#f3d97a}',
   '.eddu-ux-hero-number{font-size:38px;font-weight:900;line-height:1.05;color:#fff;letter-spacing:-.01em}',
   '.eddu-ux-hero-sub{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:12.5px;color:#e9dcff}',
   '.eddu-ux-hero-sub b{color:#fbeea9}',
   '.eddu-ux-chips{display:flex;gap:8px;margin-top:2px}',
   '.eddu-ux-chips button{border:1px solid rgba(243,217,122,.65);background:transparent;color:#f3d97a;border-radius:999px;padding:8px 14px;font:inherit;font-size:13px;font-weight:800;cursor:pointer}',
   '.eddu-ux-chips button.active{background:linear-gradient(165deg,#fbeea9,#d4af37);color:#2a1245;border-color:#f7e08a}',
   '.eddu-ux-chart{display:flex;align-items:flex-end;gap:4px;height:96px;margin-top:8px;padding-top:6px;border-top:1px solid rgba(243,217,122,.35);overflow-x:auto}',
   '.eddu-ux-chart.months{gap:10px}',
   '.eddu-ux-bar-day{flex:1 0 18px;display:grid;grid-template-rows:1fr auto;gap:4px;height:100%;text-align:center}',
   '.eddu-ux-chart.months .eddu-ux-bar-day{flex-basis:34px}',
   '.eddu-ux-bars{display:flex;align-items:flex-end;justify-content:center;gap:2px;height:100%}',
   '.eddu-ux-bars span{display:block;width:7px;border-radius:4px 4px 0 0;min-height:3px}',
   '.eddu-ux-bars span.in{background:linear-gradient(180deg,#7ee2a8,#25a55f)}',
   '.eddu-ux-bars span.out{background:linear-gradient(180deg,#f0a35e,#c2502e)}',
   '.eddu-ux-bars span.gold{width:18px;background:linear-gradient(180deg,#fbeea9,#d4af37)}',
   '.eddu-ux-bar-day small{font-size:10px;color:#d9c8f5;font-weight:700}',
   '.eddu-ux-legend{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:11px;color:#d9c8f5}',
   '.eddu-ux-legend .in:before,.eddu-ux-legend .out:before,.eddu-ux-legend .gold:before{content:"";display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:5px}',
   '.eddu-ux-legend .in:before{background:#25a55f}.eddu-ux-legend .out:before{background:#c2502e}.eddu-ux-legend .gold:before{background:#d4af37}',
   /* 4) Faixa de dias da agenda. */
   '.eddu-ux-daystrip{display:flex;gap:8px;overflow-x:auto;padding:10px 2px 12px;scrollbar-width:none;-webkit-overflow-scrolling:touch}',
   '.eddu-ux-daystrip::-webkit-scrollbar{display:none}',
   '.eddu-ux-day{flex:0 0 52px;display:grid;justify-items:center;gap:1px;padding:9px 0 7px;border:1px solid rgba(212,175,55,.45);border-radius:18px;background:linear-gradient(180deg,#fffdf5,#faf1da);color:#4a1568;font:inherit;cursor:pointer;box-shadow:0 6px 14px rgba(94,69,42,.10)}',
   '.eddu-ux-day small{font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:#8a6d1b}',
   '.eddu-ux-day b{font-size:19px;font-weight:900;line-height:1.1}',
   '.eddu-ux-day i{font-style:normal;font-size:8px;line-height:1;height:8px;color:#b8912a}',
   '.eddu-ux-day.today{border-color:#6e21b2}',
   '.eddu-ux-day.selected{background:linear-gradient(165deg,#fbeea9,#f3d97a 45%,#d4af37);border-color:#b8912a;color:#2a1245;box-shadow:0 10px 20px rgba(120,90,20,.35),inset 0 2px 3px rgba(255,255,255,.8)}',
   '.eddu-ux-day.selected small,.eddu-ux-day.selected i{color:#5b3a00}',
   /* 6) Listas financeiras: ícone circular + valor à direita. */
   '.eddu-bank-entry:before{content:"↓";flex:0 0 auto;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:16px;background:linear-gradient(165deg,#dcfce7,#86efac);color:#15803d;box-shadow:inset 0 2px 3px rgba(255,255,255,.7)}',
   '.eddu-bank-entry:has(strong.out):before{content:"↑";background:linear-gradient(165deg,#ffe4d6,#f0a35e);color:#9a3d16}',
   '.eddu-pay-compact:before{content:"$";flex:0 0 auto;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:15px;background:linear-gradient(165deg,#fbeea9,#d4af37);color:#5b3a00;box-shadow:inset 0 2px 3px rgba(255,255,255,.8)}',
   '.eddu-pay-compact.is-overdue:before{background:linear-gradient(165deg,#ffe2dd,#f08a7a);color:#8f2418}',
   '.eddu-bank-row>span:before,.eddu-pay-analysis-row>span:before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#d4af37;margin-right:8px;vertical-align:1px}'
  ].join('\n');
  document.head.appendChild(s);
 }

 /* ---------- Ações dos chips e da faixa ---------- */
 window.edduUxBankMonth=function(offset){
  if(typeof window.edduBankSetReference==='function')
   window.edduBankSetReference(monthKeyOffset(offset)+'-15');
 };
 window.edduUxPayablesMonth=function(offset){
  var state=window.__EDDU_PAYABLES_UI;
  if(state)state.reference=monthKeyOffset(offset)+'-15';
  if(typeof window.edduPayablesReload==='function')window.edduPayablesReload(true);
  else if(typeof window.render==='function')window.render('payables');
 };
 window.edduUxSelectDay=function(key){
  var current=document.querySelector('.cal-day.selected');
  var onclick=current?current.getAttribute('onclick')||'':'';
  var match=onclick.match(/'(\d{4}-\d{2}-\d{2})'/);
  var diff=match?monthDiff(match[1],key):0;
  var step=diff>0?'masterAgendaNextMonth':'masterAgendaPrevMonth';
  for(var i=0;i<Math.abs(diff);i++){
   if(typeof window[step]==='function')window[step]();
  }
  if(typeof window.masterAgendaSelectDay==='function')window.masterAgendaSelectDay(key);
 };

 /* ---------- Envoltórios das telas (sem perder função) ---------- */
 function wrapViews(){
  if(!window.views)return;
  if(typeof window.views.agenda==='function'&&!window.views.agenda.__edduUx){
   var agenda=window.views.agenda;
   var wrappedAgenda=function(){
    var html=String(agenda.apply(this,arguments));
    if(html.indexOf('eddu-ux-daystrip')>=0)return html;
    var strip=agendaStripFromHtml(html);
    if(!strip)return html;
    return html.replace('<h2>Minha agenda</h2>','<h2>Minha agenda</h2>'+strip);
   };
   wrappedAgenda.__edduUx=true;
   window.views.agenda=wrappedAgenda;
  }
  if(typeof window.views.bankReconciliation==='function'&&!window.views.bankReconciliation.__edduUx){
   var bank=window.views.bankReconciliation;
   var wrappedBank=function(){
    var html=String(bank.apply(this,arguments));
    if(html.indexOf('eddu-ux-hero')>=0)return html;
    var hero=bankHero(window.__EDDU_BANK_UI);
    if(!hero)return html;
    var marker='<section class="eddu-bank-analysis">';
    return html.indexOf(marker)>=0?html.replace(marker,hero+marker):html+hero;
   };
   wrappedBank.__edduUx=true;
   window.views.bankReconciliation=wrappedBank;
  }
  if(typeof window.views.payables==='function'&&!window.views.payables.__edduUx){
   var payables=window.views.payables;
   var wrappedPayables=function(){
    var html=String(payables.apply(this,arguments));
    if(html.indexOf('eddu-ux-hero')>=0)return html;
    var hero=payablesHero(window.__EDDU_PAYABLES_UI);
    if(!hero)return html;
    var marker='<section class="eddu-pay-analysis">';
    return html.indexOf(marker)>=0?html.replace(marker,hero+marker):html+hero;
   };
   wrappedPayables.__edduUx=true;
   window.views.payables=wrappedPayables;
  }
 }
 var lastStripKey='';
 function centerSelectedDay(){
  var selected=document.querySelector('.eddu-ux-day.selected');
  if(!selected)return;
  var key=selected.getAttribute('data-eddu-ux-day');
  if(key===lastStripKey)return;
  lastStripKey=key;
  try{selected.scrollIntoView({block:'nearest',inline:'center'});}catch(_){}
 }
 function boot(){
  ensureStyles();wrapViews();centerSelectedDay();
  setInterval(function(){ensureStyles();wrapViews();centerSelectedDay();},700);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);
 else boot();
 window.EDDU_UX_DRIBBLE_BEHANCE_RUNTIME_READY=true;
})();
