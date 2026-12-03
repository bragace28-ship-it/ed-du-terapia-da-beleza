/* ED & DU — Agenda multi-service dropdown with per-appointment pricing. */
(function(){
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
 function upgrade(){
  const list=document.getElementById('aptServicesList');
  if(!list||list.dataset.rebuilt==='1')return;
  const boxes=[...list.querySelectorAll('.apt-service-checkbox')];
  if(!boxes.length)return;
  const opts=boxes.map(b=>{
   const label=b.closest('label'),name=label?.querySelector('b')?.textContent||label?.textContent?.trim()||'Serviço';
   return{id:b.value,name,price:Number(b.dataset.price||0),duration:Number(b.dataset.duration||60),checked:b.checked,box:b};
  });
  const hidden=document.createElement('div');
  hidden.hidden=true;
  hidden.setAttribute('aria-hidden','true');
  hidden.className='eddu-agenda-source-controls';
  opts.forEach(o=>hidden.appendChild(o.box));
  list.dataset.rebuilt='1';
  list.innerHTML=
   '<div class="eddu-agenda-service-picker">'+
    '<button type="button" id="edduAgendaServiceToggle" class="btn full eddu-agenda-service-toggle" aria-expanded="false" aria-controls="edduAgendaServiceDropdown">Selecionar serviços</button>'+
    '<div id="edduAgendaServiceDropdown" class="eddu-agenda-service-dropdown" role="group" aria-label="Serviços disponíveis" hidden>'+
     '<div id="edduAgendaServiceOptions">'+opts.map(o=>
      '<div class="eddu-agenda-service-option">'+
       '<label class="eddu-agenda-service-choice"><input type="checkbox" data-eddu-agenda-service="'+esc(o.id)+'" '+(o.checked?'checked':'')+'><span><b>'+esc(o.name)+'</b><small>'+o.duration+' min</small></span></label>'+
       '<label class="eddu-agenda-service-price"><span>Preço (R$)</span><input type="number" inputmode="decimal" min="0" step="0.01" data-eddu-service-price="'+esc(o.id)+'" value="'+(Number.isFinite(o.price)?o.price.toFixed(2):'0.00')+'" '+(o.checked?'':'disabled')+' aria-label="Preço deste agendamento para '+esc(o.name)+'"></label>'+
      '</div>'
     ).join('')+'</div>'+
    '</div>'+
    '<div id="edduAgendaServiceSummary" class="sub" style="margin-top:10px" aria-live="polite"></div>'+
    '<button type="button" class="btn full" id="edduAddServiceFromAgenda">＋ Adicionar novo serviço</button>'+
   '</div>';
  list.appendChild(hidden);
  const toggle=list.querySelector('#edduAgendaServiceToggle');
  const dropdown=list.querySelector('#edduAgendaServiceDropdown');
  const summary=list.querySelector('#edduAgendaServiceSummary');
  const visibleBoxes=[...list.querySelectorAll('[data-eddu-agenda-service]')];
  const priceInputs=[...list.querySelectorAll('[data-eddu-service-price]')];
  const visibleFor=id=>visibleBoxes.find(x=>x.dataset.edduAgendaService===id);
  const priceFor=id=>priceInputs.find(x=>x.dataset.edduServicePrice===id);
  const update=()=>{
   let total=0,minutes=0,count=0;
   opts.forEach(o=>{
    const visible=visibleFor(o.id),priceInput=priceFor(o.id);
    const checked=!!visible?.checked;
    const value=Number(priceInput?.value??o.price);
    o.box.checked=checked;
    if(priceInput)priceInput.disabled=!checked;
    if(Number.isFinite(value)&&value>=0)o.box.dataset.price=String(value);
    if(checked){
     count++;
     total+=Number.isFinite(value)&&value>=0?value:0;
     minutes+=o.duration;
    }
   });
   const summaryTrigger=opts.find(o=>o.box.checked)?.box||opts[0]?.box;
   summaryTrigger?.dispatchEvent(new Event('change',{bubbles:true}));
   if(toggle){
    toggle.textContent=count?'Serviços selecionados ('+count+') · Editar':'Selecionar serviços';
    toggle.setAttribute('aria-expanded',String(!dropdown.hidden));
   }
   if(summary)summary.textContent=count
    ?count+' serviço(s) · '+money(total)+' · '+minutes+' min no total. Os preços ajustados valem somente para este agendamento.'
    :'Nenhum serviço selecionado.';
  };
  toggle?.addEventListener('click',()=>{
   dropdown.hidden=!dropdown.hidden;
   toggle.setAttribute('aria-expanded',String(!dropdown.hidden));
  });
  visibleBoxes.forEach(input=>input.addEventListener('change',update));
  priceInputs.forEach(input=>input.addEventListener('input',update));
  document.getElementById('edduAddServiceFromAgenda')?.addEventListener('click',()=>{
   if(typeof window.openAgendaServiceCreateM==='function')window.openAgendaServiceCreateM();
   else window.toast?.('Cadastro de serviço não carregado.');
  });
  update();
 }
 document.addEventListener('click',event=>{
  const list=document.getElementById('aptServicesList');
  const dropdown=list?.querySelector('#edduAgendaServiceDropdown');
  if(!list||!dropdown||dropdown.hidden)return;
  if(!list.contains(event.target)||event.target?.closest?.('#edduAddServiceFromAgenda')){
   dropdown.hidden=true;
   document.getElementById('edduAgendaServiceToggle')?.setAttribute('aria-expanded','false');
  }
 });
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  const dropdown=document.getElementById('edduAgendaServiceDropdown');
  if(!dropdown||dropdown.hidden)return;
  dropdown.hidden=true;
  document.getElementById('edduAgendaServiceToggle')?.setAttribute('aria-expanded','false');
 });
 const observer=new MutationObserver(upgrade);
 if(document.body)observer.observe(document.body,{childList:true,subtree:true});
 document.addEventListener('click',e=>{if(e.target?.closest('[onclick*="openAgendaAddM"]'))setTimeout(upgrade,250);},true);
 setTimeout(upgrade,500);
})();
