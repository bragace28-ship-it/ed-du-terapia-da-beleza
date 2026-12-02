/* ED & DU — Receivables / installments lifecycle backed by Neon. */
(function(){
 'use strict';
 const state={rows:[],loaded:false,loading:false,error:'',currentId:null,currentView:'receivables',saving:false};
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const brl=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const remaining=r=>Math.max(0,Number(r?.total_amount||0)-Number(r?.paid_amount||0));
 const money=v=>Math.round(Number(v||0)*100)/100;
 function tokenOf(s){return s?.session?.token||s?.session?.access_token||s?.token||s?.accessToken||s?.session?.accessToken||null;}
 async function request(method='GET',body){
  if(window.__EDDU_NEON_READY!==true)throw new Error('A autenticação Neon ainda não foi inicializada.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();
  if(!session)throw new Error('Entre novamente para continuar.');
  const token=tokenOf(session)||tokenOf(window.__EDDU_NEON_SESSION_DATA);
  if(!token)throw new Error('Token de sessão Neon não disponível.');
  const response=await fetch('/api/receivables',{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok)throw new Error(result.error||('Falha na API de recebíveis ('+response.status+').'));
  return result;
 }
 async function load(force=false){
  if(state.loading)return;
  if(state.loaded&&!force)return;
  state.loading=true;state.error='';
  try{const r=await request('GET');state.rows=Array.isArray(r.receivables)?r.receivables:[];state.loaded=true;}
  catch(e){state.error=String(e?.message||e);state.loaded=false;}
  finally{state.loading=false;if(typeof window.render==='function')window.render(state.currentView||'receivables');}
 }
 function totals(){
  return state.rows.reduce((a,r)=>{a.total+=Number(r.total_amount||0);a.paid+=Number(r.paid_amount||0);a.open+=remaining(r);return a;},{total:0,paid:0,open:0});
 }
 function listView(){
  const t=totals(),rows=state.rows;
  return '<div class="masterFinance"><h2>Contas a receber</h2>'+
   '<div class="metric-grid"><div class="metric"><b>'+brl(t.total)+'</b><small>Total lançado</small></div><div class="metric good"><b>'+brl(t.paid)+'</b><small>Recebido</small></div><div class="metric warn"><b>'+brl(t.open)+'</b><small>Saldo pendente</small></div><div class="metric"><b>'+rows.length+'</b><small>Cobranças</small></div></div>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<button type="button" class="btn primary full" data-eddu-recv-action="new">＋ Nova cobrança</button>'+
   '<button type="button" class="btn full" data-eddu-recv-action="installments">📅 Ver parcelas</button>'+
   (rows.length?rows.map(r=>'<div class="item"><div><b>'+esc(r.client_name||r.description||'Cobrança')+'</b><div class="muted">'+esc(r.description||'')+' · '+esc(r.method||'')+' · venc. '+datePt(r.due_at)+'</div><small>'+esc(r.status||'Em aberto')+' · '+(r.installments||[]).length+' parcela(s)</small></div><div style="text-align:right"><b>'+brl(remaining(r))+'</b><br><button type="button" class="btn" data-eddu-recv-action="open" data-id="'+esc(r.id)+'">Abrir</button></div></div>').join(''):'<div class="card"><b>Nenhuma cobrança encontrada.</b><p class="sub">Cadastros gravados no Neon aparecerão aqui.</p></div>')+
   '<button type="button" class="btn full" onclick="openSheet(\'finance\')">← Financeiro</button></div>';
 }
 function datePt(value){if(!value)return 'Sem data';const d=new Date(String(value).slice(0,10)+'T12:00:00');return Number.isNaN(d.getTime())?'Sem data':d.toLocaleDateString('pt-BR');}
 function clientOptions(){
  const clients=Array.isArray(window.data?.clients)?window.data.clients:[];
  return '<option value="">Sem cliente vinculado</option>'+clients.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name||c.email||c.id)+'</option>').join('');
 }
 function commandOptions(){
  const commands=Array.isArray(window.data?.commands)?window.data.commands:[];
  return '<option value="">Sem comanda vinculada</option>'+commands.map(c=>'<option value="'+esc(c.id)+'">'+esc(String(c.id).slice(0,8))+' · '+esc(c.client||c.client_name||'Comanda')+' · '+brl(c.total)+'</option>').join('');
 }
 function newView(){
  return '<div class="masterFinance"><h2>Nova cobrança</h2><p class="sub">Registre uma conta a receber e gere as parcelas vinculadas no Neon.</p>'+
   '<label>Cliente<select id="edduRecvClient">'+clientOptions()+'</select></label>'+
   '<label>Comanda vinculada (opcional)<select id="edduRecvCommand">'+commandOptions()+'</select></label>'+
   '<label>Descrição<input id="edduRecvDescription" maxlength="180" placeholder="Ex.: Spa Capilar / crédito interno"></label>'+
   '<div class="formgrid"><div><label>Valor total (R$)<input id="edduRecvAmount" type="number" min="0.01" step="0.01" placeholder="0,00"></label></div>'+
   '<div><label>Primeiro vencimento<input id="edduRecvDue" type="date" value="'+today()+'"></label></div>'+
   '<div><label>Forma de recebimento<select id="edduRecvMethod"><option>Pix</option><option>Cartão</option><option>Crédito interno</option><option>Boleto</option><option>Dinheiro</option><option>Outro</option></select></label></div>'+
   '<div><label>Número de parcelas<select id="edduRecvCount"><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option><option value="6">6x</option><option value="12">12x</option><option value="24">24x</option></select></label></div></div>'+
   '<div id="edduRecvError" class="sub" role="alert"></div>'+
   '<button type="button" class="btn primary full" data-eddu-recv-action="save">✓ Salvar cobrança no Neon</button>'+
   '<button type="button" class="btn full" data-eddu-recv-action="back">Cancelar</button></div>';
 }
 function detailView(){
  const r=state.rows.find(x=>x.id===state.currentId);
  if(!r)return '<div class="masterFinance"><h2>Cobrança não encontrada</h2><button class="btn full" data-eddu-recv-action="back">← Voltar</button></div>';
  const payments=Array.isArray(r.metadata?.payments)?r.metadata.payments:[];
  return '<div class="masterFinance"><h2>Detalhe da cobrança</h2><div class="card">'+
   '<div class="row"><span>Cliente</span><b>'+esc(r.client_name||'Não vinculado')+'</b></div>'+
   '<div class="row"><span>Descrição</span><b>'+esc(r.description||'')+'</b></div>'+
   '<div class="row"><span>Comanda</span><b>'+esc(r.command_id?String(r.command_id).slice(0,8):'—')+'</b></div>'+
   '<div class="row"><span>Valor total</span><b>'+brl(r.total_amount)+'</b></div>'+
   '<div class="row"><span>Recebido</span><b>'+brl(r.paid_amount)+'</b></div>'+
   '<div class="row"><span>Saldo</span><b>'+brl(remaining(r))+'</b></div>'+
   '<div class="row"><span>Vencimento</span><b>'+datePt(r.due_at)+'</b></div>'+
   '<div class="row"><span>Status</span><b>'+esc(r.status)+'</b></div></div>'+
   '<h3>Parcelas</h3>'+((r.installments||[]).map(i=>'<div class="option"><span><b>Parcela '+esc(i.installment_no)+'</b><small>'+datePt(i.due_at)+' · '+esc(i.status)+'</small></span><b>'+brl(i.amount)+'</b></div>').join('')||'<p class="sub">Sem parcelas cadastradas.</p>')+
   '<h3>Recebimentos registrados</h3>'+(payments.length?payments.map(p=>'<div class="option"><span><b>'+brl(p.amount)+'</b><small>'+datePt(p.paid_at)+' · '+esc(p.method||'')+' · '+esc(p.notes||'')+'</small></span></div>').join(''):'<p class="sub">Nenhum recebimento registrado.</p>')+
   '<div class="grid2">'+(remaining(r)>0&&r.status!=='Cancelada'?'<button type="button" class="btn primary" data-eddu-recv-action="pay" data-id="'+esc(r.id)+'">Registrar recebimento</button>':'')+
   '<button type="button" class="btn" data-eddu-recv-action="edit" data-id="'+esc(r.id)+'">Editar</button>'+
   (Number(r.paid_amount||0)===0&&r.status!=='Cancelada'?'<button type="button" class="btn" data-eddu-recv-action="cancel" data-id="'+esc(r.id)+'">Cancelar cobrança</button>':'')+
   (r.status==='Cancelada'?'<button type="button" class="btn danger" data-eddu-recv-action="delete" data-id="'+esc(r.id)+'">Excluir cobrança cancelada</button>':'')+
   '</div><button type="button" class="btn full" data-eddu-recv-action="back">← Contas a receber</button></div>';
 }
 function paymentView(){
  const r=state.rows.find(x=>x.id===state.currentId);
  if(!r)return detailView();
  return '<div class="masterFinance"><h2>Registrar recebimento</h2><div class="card"><div class="row"><span>Cliente</span><b>'+esc(r.client_name||'Não vinculado')+'</b></div><div class="row"><span>Saldo em aberto</span><b>'+brl(remaining(r))+'</b></div></div>'+
   '<label>Valor recebido (R$)<input id="edduRecvPaymentAmount" type="number" min="0.01" max="'+remaining(r)+'" step="0.01" value="'+remaining(r).toFixed(2)+'"></label>'+
   '<label>Data do recebimento<input id="edduRecvPaymentDate" type="date" value="'+today()+'"></label>'+
   '<label>Forma<select id="edduRecvPaymentMethod"><option>Pix</option><option>Cartão</option><option>Dinheiro</option><option>Crédito interno</option><option>Boleto</option><option>Outro</option></select></label>'+
   '<label>Observação<input id="edduRecvPaymentNotes" maxlength="500"></label>'+
   '<div id="edduRecvPaymentError" class="sub" role="alert"></div>'+
   '<button type="button" class="btn primary full" data-eddu-recv-action="save-payment" data-id="'+esc(r.id)+'">✓ Confirmar recebimento no Neon</button>'+
   '<button type="button" class="btn full" data-eddu-recv-action="back">Cancelar</button></div>';
 }
 function editView(){
  const r=state.rows.find(x=>x.id===state.currentId);if(!r)return detailView();
  return '<div class="masterFinance"><h2>Editar cobrança</h2><label>Descrição<input id="edduRecvEditDescription" maxlength="180" value="'+esc(r.description||'')+'"></label>'+
   '<label>Vencimento<input id="edduRecvEditDue" type="date" value="'+esc(String(r.due_at||'').slice(0,10))+'"></label>'+
   '<label>Forma<select id="edduRecvEditMethod">'+['Pix','Cartão','Crédito interno','Boleto','Dinheiro','Outro'].map(x=>'<option '+(x===r.method?'selected':'')+'>'+x+'</option>').join('')+'</select></label>'+
   '<div id="edduRecvEditError" class="sub" role="alert"></div>'+
   '<button type="button" class="btn primary full" data-eddu-recv-action="save-edit" data-id="'+esc(r.id)+'">✓ Salvar alterações</button>'+
   '<button type="button" class="btn full" data-eddu-recv-action="back">Cancelar</button></div>';
 }
 function installmentsView(){
  const rows=state.rows.flatMap(r=>(r.installments||[]).map(i=>({...i,receivable_id:r.id,client_name:r.client_name,description:r.description}))).sort((a,b)=>String(a.due_at||'').localeCompare(String(b.due_at||'')));
  return '<div class="masterFinance"><h2>Parcelas de clientes</h2>'+
   (rows.length?rows.map(i=>'<div class="item"><div><b>'+esc(i.client_name||i.description||'Cobrança')+'</b><div class="muted">Parcela '+esc(i.installment_no)+' · '+datePt(i.due_at)+'</div><small>'+esc(i.status)+'</small></div><div style="text-align:right"><b>'+brl(i.amount)+'</b><br><button class="btn" type="button" data-eddu-recv-action="open" data-id="'+esc(i.receivable_id)+'">Abrir cobrança</button></div></div>').join(''):'<div class="card"><p>Nenhuma parcela cadastrada.</p></div>')+
   '<button class="btn full" type="button" data-eddu-recv-action="back">← Contas a receber</button></div>';
 }
 window.views=window.views||{};
 window.views.receivables=function(){state.currentView='receivables';if(!state.loaded&&!state.loading)queueMicrotask(()=>load());return listView();};
 window.views.newReceivable33=newView;
 window.views.receivableDetail=detailView;
 window.views.receivablePayment=paymentView;
 window.views.receivableEdit=editView;
 window.views.installments33=function(){state.currentView='installments33';if(!state.loaded&&!state.loading)queueMicrotask(()=>load());return installmentsView();};
 window.edduReloadReceivables=()=>load(true);
 async function load(force=false){
  if(state.loading)return;
  if(state.loaded&&!force)return;
  state.loading=true;state.error='';
  try{const r=await request('GET');state.rows=Array.isArray(r.receivables)?r.receivables:[];state.loaded=true;}
  catch(e){state.error=String(e?.message||e);state.loaded=false;}
  finally{state.loading=false;if(typeof window.render==='function')window.render('receivables');}
 }
 async function refreshOpen(view){
  state.loaded=false;await load(true);
  if(view&&typeof window.openSheet==='function')window.openSheet(view);
  else if(typeof window.render==='function')window.render('receivables');
 }
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-recv-action]');if(!button)return;
  event.preventDefault();if(button.dataset.busy==='1')return;
  button.dataset.busy='1';const action=button.dataset.edduRecvAction,id=button.dataset.id||state.currentId;
  const fail=(selector,error)=>{const n=$(selector);if(n)n.textContent=String(error?.message||error);window.toast?.(String(error?.message||error));};
  try{
   if(action==='new'){if(!window.EDDU_NEON_API)throw new Error('API do Neon indisponível.');if(!Array.isArray(window.data?.clients)||!window.data.clients.length)await window.EDDU_NEON_API.get('clients');if(!Array.isArray(window.data?.commands)||!window.data.commands.length)await window.EDDU_NEON_API.get('commands');window.openSheet('newReceivable33');return;}
   if(action==='back'){window.openSheet('receivables');return;}
   if(action==='open'){state.currentId=id;window.openSheet('receivableDetail');return;}
   if(action==='installments'){window.openSheet('installments33');return;}
   if(action==='pay'){state.currentId=id;window.openSheet('receivablePayment');return;}
   if(action==='edit'){state.currentId=id;window.openSheet('receivableEdit');return;}
   if(action==='save'){
    const amount=Number($('edduRecvAmount')?.value),description=$('edduRecvDescription')?.value.trim(),due_at=$('edduRecvDue')?.value;
    const installments_count=Number($('edduRecvCount')?.value||1),client_id=$('edduRecvClient')?.value||null,command_id=$('edduRecvCommand')?.value||null;
    if(!description||!(amount>0)||!due_at)throw new Error('Preencha descrição, valor e vencimento.');
    if(!Number.isInteger(installments_count)||installments_count<1||installments_count>24)throw new Error('Quantidade de parcelas inválida.');
    const result=await request('POST',{description,total_amount:amount,due_at,method:$('edduRecvMethod')?.value||'Outro',installments_count,client_id,command_id});
    if(!result.receivable?.id)throw new Error('O Neon não confirmou a cobrança.');
    state.currentId=result.receivable.id;await refreshOpen('receivableDetail');window.toast?.('Cobrança e parcelas gravadas no Neon.');return;
   }
   if(action==='save-payment'){
    const amount=Number($('edduRecvPaymentAmount')?.value),date=$('edduRecvPaymentDate')?.value;
    if(!(amount>0)||!date)throw new Error('Informe valor e data do recebimento.');
    const result=await request('POST',{action:'payment',id,payment_amount:amount,paid_at:date+'T12:00:00',method:$('edduRecvPaymentMethod')?.value,notes:$('edduRecvPaymentNotes')?.value});
    if(!result.receivable?.id)throw new Error('O Neon não confirmou o recebimento.');
    state.currentId=id;await refreshOpen('receivableDetail');window.toast?.('Recebimento gravado e conciliado no financeiro.');return;
   }
   if(action==='save-edit'){
    const result=await request('PATCH',{id,description:$('edduRecvEditDescription')?.value,due_at:$('edduRecvEditDue')?.value,method:$('edduRecvEditMethod')?.value});
    if(!result.receivable?.id)throw new Error('O Neon não confirmou as alterações.');
    state.currentId=id;await refreshOpen('receivableDetail');window.toast?.('Cobrança atualizada no Neon.');return;
   }
   if(action==='cancel'){
    if(!window.confirm('Cancelar esta cobrança? O histórico será mantido.'))return;
    await request('POST',{action:'cancel',id});await refreshOpen('receivableDetail');window.toast?.('Cobrança cancelada no Neon.');return;
   }
   if(action==='delete'){
    if(!window.confirm('Excluir definitivamente esta cobrança cancelada e suas parcelas?'))return;
    await request('DELETE',{id});state.currentId=null;await refreshOpen('receivables');window.toast?.('Cobrança excluída do Neon.');return;
   }
  }catch(error){
   fail(action==='save'?'#edduRecvError':action==='save-payment'?'#edduRecvPaymentError':'#edduRecvEditError',error);
  }finally{button.dataset.busy='0';}
 });
 window.addEventListener('eddu-neon-data-changed',event=>{
  if(['clients','commands'].includes(event.detail?.entity)&&state.loaded){
   // Client/command labels are read from the synchronized Master state.
   if(typeof window.render==='function'&&document.getElementById('view')?.querySelector('h2')?.textContent?.includes('Contas a receber'))window.render('receivables');
  }
 });
 window.EDDU_RECEIVABLES_RUNTIME_READY=true;
})();