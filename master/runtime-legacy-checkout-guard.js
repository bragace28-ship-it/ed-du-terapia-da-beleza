/* ED & DU — retire legacy local/test checkout screens in favor of the real Neon gateway flow. */
(function(){
 'use strict';
 function currentCommand(){
  const id=window.state?.activeCommandId;
  return window.state?.commands?.find(x=>x.id===id)||window.data?.commands?.find(x=>x.id===id)||window.state?.currentCommand||window.state?.command||null;
 }
 function statusOf(c){return String(c?.status||'').trim().toLowerCase().replace(/\s+/g,'_');}
 function openClientPayments(){
  if(typeof window.openSheet==='function')window.openSheet('payments');
  else window.toast?.('Abra a área Pagamentos do portal do cliente.');
 }
 function removeUnsupportedInstallments(){
  document.querySelectorAll('#inst option[value="12"],#v52RankInstallments option[value="12"]').forEach(option=>option.remove());
  const select=document.getElementById('inst');
  if(select&&Number(select.value)>6)select.value='1';
 }
 const installmentObserver=new MutationObserver(removeUnsupportedInstallments);
 if(document.documentElement)installmentObserver.observe(document.documentElement,{childList:true,subtree:true});
 removeUnsupportedInstallments();
 window.views=window.views||{};
 window.views.clientCheckout=function(){
  if(String(window.__EDDU_USER_ROLE||'').toLowerCase()==='client'){
   return '<div class="masterFinance"><h2>Pagamento de comanda</h2><p class="sub">As cobranças do cliente são disponibilizadas pelo profissional e aparecem na área Pagamentos. Esta tela não cria uma segunda cobrança.</p><button type="button" class="btn primary full" data-eddu-legacy-checkout="client">Ver minhas cobranças</button></div>';
  }
  const c=currentCommand();
  if(!c)return '<div class="masterFinance"><h2>Pagamento de comanda</h2><p class="sub">Abra uma comanda cadastrada para iniciar o checkout real.</p><button type="button" class="btn full" onclick="openSheet(\'command\')">← Voltar às comandas</button></div>';
  const pending=['payment_pending','aguardando_pagamento'].includes(statusOf(c));
  return '<div class="masterFinance"><h2>Checkout da comanda</h2><div class="card"><div class="row"><span>Comanda</span><b>'+String(c.id||'').slice(0,8)+'</b></div><div class="row"><span>Cliente</span><b>'+String(c.client?.name||c.client||c.client_name||'').replace(/[&<>"]/g,'')+'</b></div><div class="row"><span>Total</span><b>'+new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(c.total||c.netAmount||0))+'</b></div><div class="row"><span>Status</span><b>'+String(c.status||'').replace(/[&<>"]/g,'')+'</b></div></div>'+
   (pending?'<p class="sub">Esta comanda já possui cobrança pendente. Consulte o portal do cliente; não será criada uma cobrança duplicada.</p><button type="button" class="btn primary full" data-eddu-legacy-checkout="pending">Voltar à comanda</button>':'<button type="button" class="btn primary full" data-eddu-legacy-checkout="professional">Abrir ranking e gerar cobrança real</button>')+
   '<button type="button" class="btn full" onclick="openSheet(\'command\')">← Voltar à comanda</button></div>';
 };
 window.views.commandClientCheckout=window.views.clientCheckout;
 window.sendCommandToClientV30=function(){
  const c=currentCommand();
  if(!c){window.toast?.('Abra uma comanda real antes de enviar para pagamento.');return false;}
  if(['payment_pending','aguardando_pagamento'].includes(statusOf(c))){window.toast?.('Já existe uma cobrança pendente para esta comanda.');return false;}
  return window.__edduOpenGatewayRanking?.(c)||false;
 };
 window.payCommandTestV30=function(){
  window.toast?.('O checkout de teste foi desativado. Use o fluxo de gateway real da comanda.');
  return false;
 };
 document.addEventListener('click',event=>{
  const button=event.target?.closest?.('[data-eddu-legacy-checkout]');if(!button)return;
  event.preventDefault();
  const action=button.dataset.edduLegacyCheckout;
  if(action==='client'){openClientPayments();return;}
  if(action==='pending'){window.openSheet?.('command');return;}
  const c=currentCommand();if(!c){window.toast?.('Comanda ativa não encontrada.');return;}
  if(['payment_pending','aguardando_pagamento'].includes(statusOf(c))){window.toast?.('Já existe cobrança pendente. Não será duplicada.');openClientPayments();return;}
  window.__edduOpenGatewayRanking?.(c);
 });
 window.EDDU_LEGACY_CHECKOUT_GUARD_READY=true;
})();