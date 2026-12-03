/* ED & DU — financial reconciliation backed by bank_transactions + confirmed Neon payments. */
(function(){
 'use strict';
 const state={bankTransactions:[],payments:[],summary:{matched_count:0,matched_amount:0,pending_count:0,pending_amount:0},loaded:false,loading:false,error:''};
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const brl=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const datePt=v=>{const d=new Date(String(v||'').slice(0,10)+'T12:00:00');return Number.isFinite(d.getTime())?d.toLocaleDateString('pt-BR'):'—';};
 function tokenOf(s){return s?.session?.token||s?.session?.access_token||s?.token||s?.accessToken||s?.session?.accessToken||null;}
 async function request(method='GET',body){
  if(window.__EDDU_NEON_READY!==true)throw new Error('A autenticação Neon ainda não foi inicializada.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();
  if(!session)throw new Error('Entre novamente para continuar.');
  const token=tokenOf(session)||tokenOf(window.__EDDU_NEON_SESSION_DATA);
  if(!token)throw new Error('Token de sessão Neon não disponível.');
  const response=await fetch('/api/reconciliation',{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok)throw new Error(result.error||('Falha na conciliação ('+response.status+').'));
  return result;
 }
 async function load(force=false){
  if(state.loading)return;
  if(state.loaded&&!force)return;
  state.loading=true;state.error='';
  try{
   const result=await request('GET');
   state.bankTransactions=Array.isArray(result.bankTransactions)?result.bankTransactions:[];
   state.payments=Array.isArray(result.payments)?result.payments:[];
   state.summary=result.summary||state.summary;
   state.loaded=true;
  }catch(error){state.error=String(error?.message||error);state.loaded=false;}
  finally{state.loading=false;if(typeof window.render==='function')window.render('reconciliation33');}
 }
 function candidates(bank){
  return state.payments.filter(p=>Math.abs(Number(p.amount||0)-Number(bank.amount||0))<=0.01||Math.abs(Number(p.net_amount||p.amount||0)-Number(bank.amount||0))<=0.01);
 }
 function view(){
  const s=state.summary||{};
  const matched=state.bankTransactions.filter(x=>x.reconciliation_status==='matched');
  const pending=state.bankTransactions.filter(x=>x.reconciliation_status!=='matched');
  return '<div class="masterFinance"><h2>Conciliação financeira</h2>'+
   '<p class="sub">Movimentos bancários são conciliados somente com pagamentos confirmados no Neon e valor compatível. Um clique não transforma uma cobrança pendente em pagamento recebido.</p>'+
   '<div class="metric-grid"><div class="metric good"><b>'+brl(s.matched_amount)+'</b><small>Movimentos conciliados</small><span>'+Number(s.matched_count||0)+' registro(s)</span></div>'+
   '<div class="metric warn"><b>'+brl(s.pending_amount)+'</b><small>Movimentos pendentes</small><span>'+Number(s.pending_count||0)+' registro(s)</span></div>'+
   '<div class="metric"><b>'+state.payments.length+'</b><small>Pagamentos confirmados disponíveis</small></div></div>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<div class="card"><h3>Registrar movimento bancário</h3><p class="sub">Use os dados do extrato ou comprovante. A integração automática com banco ainda não está habilitada.</p>'+
   '<div class="formgrid"><div><label>Banco / origem<input id="edduReconProvider" maxlength="80" value="Manual" placeholder="Ex.: Banco / adquirente"></label></div>'+
   '<div><label>Identificador externo<input id="edduReconExternalId" maxlength="180" placeholder="ID do extrato (opcional)"></label></div>'+
   '<div><label>Data do movimento<input id="edduReconDate" type="date" value="'+today()+'"></label></div>'+
   '<div><label>Valor recebido (R$)<input id="edduReconAmount" type="number" min="0.01" step="0.01" placeholder="0,00"></label></div>'+
   '<div class="wide"><label>Descrição do extrato<input id="edduReconDescription" maxlength="240" placeholder="Identificação do crédito no banco"></label></div></div>'+
   '<button type="button" class="btn primary full" data-eddu-recon-action="register">＋ Registrar movimento</button></div>'+
   '<div class="row" style="align-items:center;justify-content:space-between"><h3>Movimentos pendentes</h3><button type="button" class="btn" data-eddu-recon-action="refresh">Atualizar</button></div>'+
   (pending.length?pending.map(b=>{
    const options=candidates(b);
    return '<div class="item"><div><b>'+esc(b.provider||'Banco')+' · '+brl(b.amount)+'</b><div class="muted">'+datePt(b.occurred_at)+' · '+esc(b.description||'Sem descrição')+'</div><small>'+esc(b.external_id||'Sem ID externo')+'</small></div>'+
     '<div style="min-width:100%;display:grid;gap:7px"><label>Pagamento confirmado com valor correspondente<select id="edduReconPayment_'+esc(b.id)+'"><option value="">Selecione um pagamento</option>'+
     options.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.client_name||'Cliente')+' · '+brl(p.amount)+' · '+esc(p.gateway||p.method||'Gateway')+' · '+datePt(p.paid_at||p.created_at)+'</option>').join('')+
     '</select></label><button type="button" class="btn primary" data-eddu-recon-action="match" data-bank-id="'+esc(b.id)+'" '+(options.length?'':'disabled')+'>Conciliar movimento</button>'+
     (options.length?'':'<small class="sub">Nenhum pagamento confirmado com valor igual. Confira o extrato e o pagamento.</small>')+'</div></div>';
   }).join(''):'<div class="card"><b>Nenhum movimento pendente.</b><p class="sub">Registre um movimento bancário para iniciar a conferência.</p></div>')+
   '<h3>Movimentos conciliados</h3>'+
   (matched.length?matched.map(b=>'<div class="item"><div><b>'+esc(b.provider||'Banco')+' · '+brl(b.amount)+'</b><div class="muted">'+datePt(b.occurred_at)+' · '+esc(b.description||'')+'</div><small>Pagamento '+esc(String(b.matched_payment_id||'').slice(0,8))+'</small></div>'+
     '<button type="button" class="btn" data-eddu-recon-action="unmatch" data-bank-id="'+esc(b.id)+'">Desfazer</button></div>').join(''):'<div class="card"><p class="sub">Nenhum movimento conciliado.</p></div>')+
   '<button type="button" class="btn full" onclick="openSheet(\'finance\')">← Voltar ao Financeiro</button></div>';
 }
 window.views=window.views||{};
 window.views.reconciliation33=function(){if(!state.loaded&&!state.loading)queueMicrotask(()=>load());return view();};
 window.edduReconciliationReload=()=>load(true);
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-recon-action]');
  if(!button)return;
  event.preventDefault();if(button.dataset.busy==='1')return;
  button.dataset.busy='1';button.disabled=true;
  try{
   const action=button.dataset.edduReconAction;
   if(action==='refresh'){state.loaded=false;await load(true);return;}
   if(action==='register'){
    const amount=Number($('edduReconAmount')?.value),date=$('edduReconDate')?.value,description=$('edduReconDescription')?.value.trim();
    if(!(amount>0)||!date||!description)throw new Error('Preencha data, valor e descrição do movimento.');
    await request('POST',{action:'register',provider:$('edduReconProvider')?.value||'Manual',external_id:$('edduReconExternalId')?.value,occurred_at:date+'T12:00:00',amount,description});
    state.loaded=false;await load(true);window.toast?.('Movimento bancário registrado no Neon.');return;
   }
   const bankId=button.dataset.bankId;
   if(action==='match'){
    const paymentId=$('edduReconPayment_'+bankId)?.value;
    if(!paymentId)throw new Error('Selecione o pagamento confirmado correspondente.');
    await request('POST',{action:'match',bank_transaction_id:bankId,payment_id:paymentId});
    state.loaded=false;await load(true);window.toast?.('Movimento conciliado com pagamento confirmado.');return;
   }
   if(action==='unmatch'){
    if(!window.confirm('Desfazer esta conciliação? O movimento voltará para pendente.'))return;
    await request('POST',{action:'unmatch',bank_transaction_id:bankId});
    state.loaded=false;await load(true);window.toast?.('Conciliação desfeita.');return;
   }
  }catch(error){window.toast?.('Não foi possível concluir: '+String(error?.message||error));}
  finally{button.dataset.busy='0';button.disabled=false;}
 });
 window.EDDU_RECONCILIATION_RUNTIME_READY=true;
})();