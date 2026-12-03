/* ED & DU — commissions ledger, payable and history backed by Neon. */
(function(){
 'use strict';
 const state=window.__EDDU_COMMISSION_UI=window.__EDDU_COMMISSION_UI||{rows:[],loaded:false,loading:false,saving:false,error:'',month:new Date().toISOString().slice(0,7)};
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const brl=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const $=id=>document.getElementById(id);
 const toast=m=>window.toast?.(m);
 function tokenOf(s){return s?.session?.token||s?.session?.access_token||s?.token||s?.accessToken||s?.session?.accessToken;}
 async function request(method='GET',body){
  if(window.__EDDU_NEON_READY!==true)throw new Error(window.__EDDU_NEON_LAST_ERROR||'A autenticação do Neon ainda não foi inicializada.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();if(!session)throw new Error('Sua sessão expirou. Entre novamente.');
  const token=tokenOf(session)||tokenOf(window.__EDDU_NEON_SESSION_DATA);if(!token)throw new Error('Token de sessão não disponível.');
  const response=await fetch('/api/commissions',{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok)throw new Error(result.message||result.error||('Falha nas comissões ('+response.status+').'));
  return result;
 }
 async function load(force=false){
  if(state.loading)return;
  if(state.loaded&&!force)return;
  state.loading=true;state.error='';
  try{const result=await request('GET');state.rows=Array.isArray(result.commissions)?result.commissions:[];state.loaded=true;}
  catch(error){state.error=String(error?.message||error);state.loaded=false;}
  finally{state.loading=false;if(typeof window.render==='function')window.render('commissionsFinanceV14');}
 }
 const periodRows=()=>state.rows.filter(x=>String(x.created_at||'').slice(0,7)===state.month);
 function monthLabel(value){const d=new Date(value+'-01T12:00:00');return Number.isFinite(d.getTime())?d.toLocaleDateString('pt-BR',{month:'long',year:'numeric'}):value;}
 function summary(rows){
  return rows.reduce((a,x)=>{a.generated+=Number(x.commission_amount||0);a.paid+=Number(x.paid_amount||0);a.outstanding+=Math.max(0,Number(x.commission_amount||0)-Number(x.paid_amount||0));return a;},{generated:0,paid:0,outstanding:0});
 }
 function view(){
  const list=periodRows(),s=summary(list);
  const groups=new Map();
  for(const row of list){const name=row.professional_name||'Profissional não identificado';const g=groups.get(name)||{name,generated:0,paid:0,outstanding:0,rows:[]};g.generated+=Number(row.commission_amount||0);g.paid+=Number(row.paid_amount||0);g.outstanding+=Math.max(0,Number(row.commission_amount||0)-Number(row.paid_amount||0));g.rows.push(row);groups.set(name,g);}
  return '<div class="masterFinance"><h2>Comissões</h2><p class="sub">Somente comissões geradas por pagamentos confirmados no gateway são exibidas. Baixas parciais e totais ficam registradas no Neon e no Financeiro.</p>'+
   '<div class="card"><label>Competência<input id="edduCommissionMonth" type="month" value="'+esc(state.month)+'"></label></div>'+
   '<div class="metric-grid"><div class="metric"><b>'+brl(s.generated)+'</b><small>Comissão gerada</small></div><div class="metric good"><b>'+brl(s.paid)+'</b><small>Comissão paga</small></div><div class="metric warn"><b>'+brl(s.outstanding)+'</b><small>Saldo a pagar</small></div><div class="metric"><b>'+list.length+'</b><small>Atendimentos com comissão</small></div></div>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<h3>Apuração de '+esc(monthLabel(state.month))+'</h3>'+
   (groups.size?[...groups.values()].map(g=>'<div class="card"><div class="row"><b>'+esc(g.name)+'</b><b>'+brl(g.generated)+'</b></div><div class="row"><span>Pago</span><b>'+brl(g.paid)+'</b></div><div class="row"><span>Saldo</span><b>'+brl(g.outstanding)+'</b></div>'+
    g.rows.map(row=>{
     const outstanding=Math.max(0,Number(row.commission_amount||0)-Number(row.paid_amount||0));
     const paid=Array.isArray(row.payments)?row.payments:[];
     return '<div class="item"><div><b>'+brl(row.commission_amount)+'</b><div class="muted">'+esc(row.client_name||'Cliente')+' · '+new Date(row.created_at).toLocaleDateString('pt-BR')+'</div><small>Base '+brl(row.base_amount)+' · '+Number(row.commission_rate||0).toFixed(2)+'% · '+esc(row.status)+'</small>'+
      (paid.length?'<small>'+paid.length+' pagamento(s) registrado(s)</small>':'')+'</div><div style="text-align:right"><b>Saldo '+brl(outstanding)+'</b>'+(outstanding>0?'<br><button type="button" class="btn primary" data-eddu-commission-action="pay" data-id="'+esc(row.id)+'" data-balance="'+outstanding+'">Registrar baixa</button>':'<br><span class="pill ok">Quitada</span>')+'</div></div>';
    }).join('')+'</div>').join(''):'<div class="card"><b>Nenhuma comissão nesta competência.</b><p class="sub">A comissão é criada automaticamente depois que o provedor confirma o pagamento de uma comanda e o webhook fecha o lançamento.</p></div>')+
   '<button type="button" class="btn" data-eddu-commission-action="refresh">Atualizar dados do Neon</button><button type="button" class="btn full" onclick="openSheet(\'finance\')">← Voltar ao Financeiro</button></div>';
 }
 window.views=window.views||{};
 window.views.commissionsFinanceV14=function(){if(!state.loaded&&!state.loading)queueMicrotask(()=>load());return view();};
 window.views.commissionsFinance=window.views.commissionsFinanceV14;
 window.edduCommissionsReload=()=>load(true);
 document.addEventListener('change',event=>{
  if(event.target?.id==='edduCommissionMonth'){state.month=event.target.value||new Date().toISOString().slice(0,7);if(typeof window.render==='function')window.render('commissionsFinanceV14');}
 });
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-commission-action]');if(!button)return;
  event.preventDefault();if(button.dataset.busy==='1')return;
  const action=button.dataset.edduCommissionAction;
  if(action==='refresh'){state.loaded=false;await load(true);return;}
  if(action==='pay'){
   const id=button.dataset.id,balance=Number(button.dataset.balance||0);
   const raw=window.prompt('Valor da baixa (até '+brl(balance)+'):',balance.toFixed(2).replace('.',','));
   if(raw===null)return;
   const amount=Number(String(raw).replace(/\./g,'').replace(',','.'));
   if(!(amount>0)||amount>balance+0.001)return toast('Informe um valor válido, até o saldo pendente.');
   button.dataset.busy='1';button.disabled=true;
   try{
    const result=await request('POST',{action:'pay',commission_id:id,amount,method:'PIX',notes:'Baixa registrada no módulo de Comissões'});
    if(!result.commission?.id)throw new Error('O Neon não confirmou a baixa.');
    state.loaded=false;await load(true);toast('Baixa da comissão registrada no Neon e no Financeiro.');
   }catch(error){toast('Não foi possível registrar a baixa: '+String(error?.message||error));}
   finally{button.dataset.busy='0';button.disabled=false;}
  }
 });
 window.EDDU_NEON_COMMISSIONS_RUNTIME_READY=true;
})();