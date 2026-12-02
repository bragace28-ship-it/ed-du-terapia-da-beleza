/* Agenda service picker: readable checklist cards, preserving the original checked inputs and save workflow. */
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
  const hidden=document.createElement('div');hidden.hidden=true;hidden.setAttribute('aria-hidden','true');
  opts.forEach(o=>hidden.appendChild(o.box));
  list.dataset.rebuilt='1';
  list.innerHTML='<div class="eddu-agenda-service-picker"><b>Serviços disponíveis</b><p class="sub">Marque todos os procedimentos deste atendimento. Os valores e tempos são somados automaticamente.</p><div id="edduAgendaServiceOptions" style="display:grid;gap:9px">'+opts.map(o=>'<label style="display:flex;align-items:center;gap:12px;border:1px solid var(--border,#ddd);border-radius:12px;padding:12px;cursor:pointer"><input type="checkbox" data-eddu-agenda-service="'+esc(o.id)+'" '+(o.checked?'checked':'')+' style="width:20px;height:20px;flex:0 0 auto"><span style="flex:1;min-width:0"><b>'+esc(o.name)+'</b><small style="display:block;color:var(--muted,#706777)">'+money(o.price)+' · '+o.duration+' min</small></span></label>').join('')+'</div><div id="edduAgendaServiceSummary" class="sub" style="margin-top:10px"></div><button type="button" class="btn full" id="edduAddServiceFromAgenda">＋ Adicionar novo serviço</button></div>';
  list.appendChild(hidden);
  const update=()=>{
   let total=0,minutes=0,count=0;
   opts.forEach(o=>{
    const checked=!!list.querySelector('[data-eddu-agenda-service="'+CSS.escape(o.id)+'"]')?.checked;
    o.box.checked=checked;
    if(checked){count++;total+=o.price;minutes+=o.duration;}
    o.box.dispatchEvent(new Event('change',{bubbles:true}));
   });
   const summary=document.getElementById('edduAgendaServiceSummary');
   if(summary)summary.textContent=count?count+' serviço(s) · '+money(total)+' · '+minutes+' min no total':'Nenhum serviço selecionado.';
  };
  list.querySelectorAll('[data-eddu-agenda-service]').forEach(input=>input.addEventListener('change',update));
  update();
  document.getElementById('edduAddServiceFromAgenda')?.addEventListener('click',()=>{
   if(typeof window.openAgendaServiceCreateM==='function')window.openAgendaServiceCreateM();
   else window.toast?.('Cadastro de serviço não carregado.');
  });
 }
 const observer=new MutationObserver(upgrade);
 if(document.body)observer.observe(document.body,{childList:true,subtree:true});
 document.addEventListener('click',e=>{if(e.target?.closest('[onclick*="openAgendaAddM"]'))setTimeout(upgrade,250);},true);
 setTimeout(upgrade,500);
})();