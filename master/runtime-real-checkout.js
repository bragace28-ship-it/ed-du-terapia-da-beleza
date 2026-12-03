/* MASTER V46 — unified gateway ranking/checkout bridge
   Functional-only layer. the approved Master UI remains immutable.
*/
(function(){
'use strict';
const toast=m=>{try{if(typeof window.toast==='function')window.toast(m);else alert(m)}catch(_){}};
const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const gateways=['PagBank','Asaas','Stripe'];
function currentCommand(){try{const active=window.state?.commands?.find(x=>x.id===window.state?.activeCommandId);const c=[active,window.state?.currentCommand,window.state?.selectedCommand,window.data?.currentCommand,window.currentCommand,window.selectedCommand,window.state?.command].find(Boolean);if(c)return c;for(const k of ['eddu_current_command_v46','eddu_current_command','eddu_command_draft']){const v=JSON.parse(localStorage.getItem(k)||'null');if(v)return v}}catch(_){}return null}
function amountOf(c){return Number(c?.total??c?.amount??c?.valor??c?.grandTotal??c?.finalTotal??c?.net_amount??c?.netAmount??0)||0}
function commandId(c){return c?.id||c?.commandId||c?.number||c?.codigo||'CMD-'+Date.now()}
function clientOf(c){const x=c?.client||c?.customer||c?.cliente||{};return typeof x==='string'?{id:c?.client_id||c?.clientId||null,name:x,email:c?.clientEmail||c?.client_email||'',phone:c?.clientPhone||c?.client_phone||'',document:c?.clientCpf||c?.cpf||''}:{id:x?.id||c?.client_id||c?.clientId,name:x?.name||x?.nome||c?.clientName||c?.client_name,email:x?.email||c?.clientEmail||c?.client_email,phone:x?.phone||x?.telefone||c?.clientPhone||c?.client_phone,document:x?.cpf||x?.document||c?.clientCpf||c?.cpf}}
function open(route){return typeof window.openSheet==='function'?window.openSheet(route):typeof window.__masterOpenSheet==='function'?window.__masterOpenSheet(route):false}
function persist(p){try{localStorage.setItem('eddu_gateway_checkout_pending',JSON.stringify(p))}catch(_){}}
function providerLabel(g){return g}
async function sessionHeaders(){
 const refreshed=await window.EDDU_NEON_REFRESH_SESSION?.();
 const result=refreshed||await window.EDDU_NEON_GET_SESSION?.();
 const session=result?.data?.session||result?.session||result;
 const token=session?.token||session?.accessToken||session?.access_token;
 if(!token)throw new Error('Sessão autenticada do Neon indisponível. Entre novamente.');
 return {'Authorization':'Bearer '+token};
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function byIdOrName(list,id,name){return (Array.isArray(list)?list:[]).find(x=>(id&&x.id===id)||(!id&&name&&String(x.name||'').trim().toLowerCase()===String(name).trim().toLowerCase()))||null}
async function persistCommandBeforeCheckout(command){
 const candidate=command||currentCommand(),id=commandId(candidate);
 if(!candidate||!UUID.test(String(id||'')))throw new Error('Abra uma comanda válida do Neon antes de enviar para pagamento.');
 if(window.__EDDU_NEON_READY!==true||window.__EDDU_NEON_SESSION!==true||window.__EDDU_NEON_CONNECTED!==true)throw new Error('Aguarde a autenticação e a sincronização das comandas no Neon.');
 // Payment handoff is read-only. A closed command is already persisted and must not be PATCHed as an open draft.
 await window.EDDU_NEON_SYNC?.();
 const data=window.data||(window.data={});
 const stateCommands=Array.isArray(window.state?.commands)?window.state.commands:[];
 const dataCommands=Array.isArray(data.commands)?data.commands:[];
 const saved=[...stateCommands,...dataCommands].find(x=>x.id===id);
 if(!saved)throw new Error('A comanda não foi localizada no Neon após a sincronização. Atualize a lista e tente novamente.');
 const status=String(saved.status||'').toLowerCase();
 if(!['open','in_service','awaiting_payment'].includes(status))throw new Error('A comanda não está em um estado permitido para gerar cobrança: '+(saved.status||'sem status')+'.');
 const payments=Array.isArray(data.payments)?data.payments:[];
 const activePayment=payments.find(p=>{
  if(p.command_id!==id)return false;
  const paymentStatus=String(p.status||'').trim().toLowerCase();
  return !['cancelled','canceled','failed','refunded','expired','rejected'].includes(paymentStatus);
 });
 if(activePayment)throw new Error('Esta comanda já possui uma cobrança ativa ou quitada. Consulte o pagamento antes de gerar outra.');
 const savedItems=(Array.isArray(data.commandItems)?data.commandItems:[]).filter(item=>item.command_id===id);
 if(!savedItems.length)throw new Error('O Neon não retornou os itens gravados desta comanda. Nenhuma cobrança foi iniciada.');
 const clientId=saved.client_id||saved.clientId,professionalId=saved.professional_id||saved.professionalId;
 if(!UUID.test(String(clientId||'')))throw new Error('A comanda não possui um cliente cadastrado no Neon.');
 if(!UUID.test(String(professionalId||'')))throw new Error('A comanda não possui um profissional cadastrado no Neon.');
 const clients=Array.isArray(data.clients)?data.clients:[],professionals=Array.isArray(data.professionals)?data.professionals:[];
 const clientRow=clients.find(x=>x.id===clientId),professionalRow=professionals.find(x=>x.id===professionalId);
 if(!clientRow||!professionalRow)throw new Error('Cliente ou profissional não foi encontrado no cadastro sincronizado do Neon.');
 const amount=amountOf(saved);
 if(!(amount>0))throw new Error('A comanda está sem valor total válido.');
 const itemTotal=savedItems.reduce((sum,item)=>sum+Number(item.total??Number(item.quantity||1)*Number(item.unit_price||0)),0),discount=Number(saved.discount||0);
 if(!Number.isFinite(itemTotal)||Math.abs((itemTotal-discount)-amount)>0.01)throw new Error('Os itens e o total da comanda não conferem com os dados gravados no Neon.');
 for(const item of savedItems){
  if(!Number.isFinite(Number(item.quantity))||Number(item.quantity)<=0||!Number.isFinite(Number(item.unit_price))||Number(item.unit_price)<0)throw new Error('Há item com quantidade ou preço inválido na comanda gravada.');
  if(item.item_type==='service'&&!UUID.test(String(item.service_id||'')))throw new Error('Há serviço sem vínculo válido no Neon.');
  if(item.item_type==='product'&&!UUID.test(String(item.product_id||'')))throw new Error('Há produto sem vínculo válido no Neon.');
 }
 const hydrated={...candidate,...saved,client:clientRow,professional:professionalRow,items:savedItems};
 data.commands=[saved,...dataCommands.filter(x=>x.id!==id)];
 window.state=window.state||{};
 window.state.commands=[saved,...stateCommands.filter(x=>x.id!==id)];
 window.state.activeCommandId=id;
 window.__EDDU_NEON_LAST_COMMAND_SAVE={at:new Date().toISOString(),commandId:id,itemCount:savedItems.length,status};
 return hydrated;
}
window.__edduOpenGatewayRanking=async function(command){
 let c;
 try{c=await persistCommandBeforeCheckout(command||currentCommand())}catch(error){toast('Não foi possível salvar a comanda no Neon: '+String(error?.message||error));return false}
 const id=commandId(c);
 if(!UUID.test(String(id||''))){toast('O identificador da comanda não é válido no Neon.');return false}
 const p={commandId:id,amount:amountOf(c),command:c,client:clientOf(c)};window.__edduPendingPayment=p;
 window.views=window.views||{};
 window.views.gatewayRanking=function(){return '<h2>Ranking Gateway</h2><p class="sub">O sistema consulta os gateways conectados e compara as condições disponíveis.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Cliente</span><b>'+esc(p.client.name||'Cliente')+'</b></div><div class="row"><span>Total</span><b>'+money(p.amount)+'</b></div></div><div class="card"><h3>Forma de pagamento</h3><select id="v52Method"><option value="pix">PIX</option><option value="debit_card">Cartão de débito</option><option value="card">Cartão de crédito</option><option value="pdv">PDV presencial</option></select><select id="v52RankInstallments style="display:none;margin-top:10px"><option value="1">1x</option><option value="2">2x</option><option value="3">3x</option><option value="4">4x</option><option value="5">5x</option><option value="6">6x</option></select><div id="v52RankBox" style="margin-top:12px">Consultando gateways…</div></div><button class="btn full" type="button" onclick="openSheet(\'command\')">← Voltar à comanda</button>'};
 open('gatewayRanking');
 setTimeout(async()=>{
  const methodEl=document.getElementById('v52Method'),installmentsEl=document.getElementById('v52RankInstallments'),box=document.getElementById('v52RankBox');
  const render=async()=>{const method=methodEl?.value||'pix',installments=method==='card'?Number(installmentsEl?.value||1):1;if(installmentsEl)installmentsEl.style.display=method==='card'?'block':'none';if(method==='pdv'){box.innerHTML='<div class="option"><span><b>PDV presencial</b><small>Registrar pagamento feito na máquina/PDV.</small></span><strong>›</strong></div><button class="btn primary full" id="v52Pdv" type="button">Registrar pagamento no PDV</button>';document.getElementById('v52Pdv')?.addEventListener('click',()=>window.__edduSelectGateway('PDV'));return}if(!['pix','debit_card','card'].includes(method)){box.innerHTML='<p>Selecione PIX, débito ou crédito para consultar as condições disponíveis.</p>';return}
   try{const u='/api/payments?mode=rank&amount='+encodeURIComponent(p.amount)+'&method='+method+'&installments='+installments;const r=await fetch(u,{credentials:'include',headers:await sessionHeaders()});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||'Falha ao consultar ranking');const rows=d.ranking||[];box.innerHTML=rows.length?rows.map(x=>'<button class="option gateway-choice" data-gateway="'+esc(x.gateway)+'" style="width:100%;text-align:left;margin:7px 0" type="button"><span><b>'+esc(x.position)+'. '+esc(providerLabel(x.gateway))+'</b><small>'+(x.fee_known?('Líquido estimado: '+money(x.net_amount)+' · taxa '+Number(x.fee_percent).toFixed(2)+'%'):'Conectado · taxa a confirmar')+'</small></span><strong>›</strong></button>').join(''):'<p>Nenhum gateway com credencial disponível no ambiente.</p>';
    box.querySelectorAll('.gateway-choice').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();window.__edduSelectGateway(b.dataset.gateway,method,installments)}));
   }catch(e){box.innerHTML='<p>Não foi possível consultar o ranking: '+esc(e.message)+'</p>'}
  };
  methodEl?.addEventListener('change',render);installmentsEl?.addEventListener('change',render);render();
 },30);
 return true
};
window.__edduSelectGateway=function(gateway,method,installments){
 const p=window.__edduPendingPayment||{};
 p.gateway=gateway;p.method=method||'pix';p.installments=p.method==='card'?Number(installments||1):1;
 window.__edduPendingPayment=p;persist(p);
 if(gateway==='PDV'){toast('Fluxo PDV selecionado. Registre o pagamento presencial para lançar a quitação.');open('payments');return true}if(!['PagBank','Asaas','Stripe'].includes(gateway)){toast('Gateway não disponível para cobrança.');return false}
 const n=p.installments;
  window.views=window.views||{};
 window.views.gatewayPayment=function(){return '<h2>Pagamento enviado ao cliente</h2><p class="sub">Criando a cobrança no gateway escolhido. O checkout ficará disponível na área do cliente; a comanda só será quitada após a confirmação do provedor.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Gateway</span><b>'+esc(providerLabel(gateway))+'</b></div><div class="row"><span>Forma</span><b>'+(p.method==='card'?'Cartão de crédito':p.method==='debit_card'?'Cartão de débito':'PIX')+'</b></div><div class="row"><span>Parcelas</span><b>'+n+'x</b></div><div class="row"><span>Total</span><b>'+money(p.amount)+'</b></div><p id="v52CheckoutInfo">Conectando ao provedor…</p></div><button class="btn full" type="button" onclick="openSheet(\'gatewayRanking\')">← Voltar ao ranking</button>'};
 open('gatewayPayment');
 (async()=>{
  try{
   const body={commandId:p.commandId,clientId:p.client?.id||null,amount:p.amount,gateway,method:p.method,installments:n,customerName:p.client?.name||'Cliente ED & DU',customerEmail:p.client?.email||'',customerPhone:p.client?.phone||'',customerDocument:p.client?.document||'',description:'Comanda '+p.commandId};
   const idem='EDDU-'+p.commandId+'-'+gateway+'-'+p.method+'-'+n;
   const r=await fetch('/api/payments',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':idem,...await sessionHeaders()},body:JSON.stringify(body)});
   const d=await r.json().catch(()=>({}));
   if(!r.ok||!d.ok)throw new Error(d.error||'Não foi possível gerar a cobrança.');
   const record={...p,payment:d.payment,checkoutUrl:d.checkoutUrl||null,qrCode:d.qrCode||null,qrCodeBase64:d.qrCodeBase64||null,status:'CHECKOUT_PENDING',createdAt:new Date().toISOString()};
   persist(record);window.__edduPendingPayment=record;
   const localCommand=window.state?.commands?.find(x=>x.id===p.commandId);if(localCommand){localCommand.status='payment_pending';localCommand.payment_link=d.checkoutUrl||null;}
   if(window.data){window.data.payments=[d.payment,...(Array.isArray(window.data.payments)?window.data.payments.filter(x=>x.id!==d.payment?.id):[])];}
   try{await window.EDDU_NEON_SYNC?.();}catch(syncError){console.error('[EDDU] checkout post-create sync failed',syncError);}
   const confirmedCommand=window.state?.commands?.find(x=>x.id===p.commandId)||window.data?.commands?.find(x=>x.id===p.commandId);
   if(!confirmedCommand||String(confirmedCommand.status||'').toLowerCase()!=='payment_pending')throw new Error('O gateway criou a cobrança, mas a comanda não confirmou o status de pagamento pendente no Neon.');
   window.dispatchEvent(new CustomEvent('eddu-neon-data-changed',{detail:{operation:'update',entity:'commands',row:confirmedCommand}}));
   if(d.checkoutUrl){
    const info=document.getElementById('v52CheckoutInfo');if(info)info.textContent='Cobrança criada. O cliente já pode abrir o checkout pelo aplicativo ED & DU. Aguardando confirmação do pagamento.';
    toast('Cobrança criada e disponibilizada para o cliente no aplicativo.');
   }else if(d.qrCode||d.qrCodeBase64){
    const info=document.getElementById('v52CheckoutInfo');
    if(info)info.innerHTML=(d.qrCodeBase64?'<img alt="QR Code Pix" style="width:min(260px,100%);display:block;margin:12px auto" src="data:image/png;base64,'+esc(d.qrCodeBase64)+'">':'')+(d.qrCode?'<textarea readonly style="width:100%;min-height:90px">'+esc(d.qrCode)+'</textarea>':'')+'<p>Pagamento aguardando confirmação automática do gateway.</p>';
    toast('Cobrança PIX criada e disponibilizada para o cliente. Aguardando confirmação do gateway.');
   }else{
    const info=document.getElementById('v52CheckoutInfo');if(info)info.textContent='Cobrança criada e aguardando confirmação do gateway.';
    toast('Cobrança criada. Aguardando confirmação do gateway.');
   }
  }catch(error){
   const info=document.getElementById('v52CheckoutInfo');if(info)info.textContent='Falha ao criar cobrança: '+String(error?.message||error);
   toast('Não foi possível gerar a cobrança: '+String(error?.message||error));
  }
 })();
};
function isClose(el){if(!el)return false;const t=((el.innerText||el.textContent||'')+' '+(el.getAttribute('aria-label')||'')).toLowerCase().replace(/\s+/g,' ');return /(fechar|finalizar|encerrar)\s*(comanda|atendimento)|fechar\s*comanda|finalizar\s*comanda/.test(t)}
document.addEventListener('click',e=>{const el=e.target?.closest?.('button,a,[role="button"],[onclick]');if(!isClose(el)||el.matches?.('[data-eddu-command-action]')||el.closest?.('[data-eddu-command-action]')||el.closest('.gateway-choice')||el.id==='v52Checkout')return;e.preventDefault();e.stopImmediatePropagation();window.__edduOpenGatewayRanking(currentCommand())},true);
window.closeCommandAndOpenGateway=c=>window.__edduOpenGatewayRanking(c||currentCommand());
document.addEventListener('click',function(event){
 const button=event.target?.closest?.('button,a,[role="button"],[onclick]');
 if(!button)return;
 if(button.matches?.('[data-eddu-command-action]')||/edduSendCommandToPayment|edduCreateCommand|edduCancelCommand/.test(button.getAttribute('onclick')||''))return;
 const label=String(button.innerText||button.textContent||'').replace(/\s+/g,' ').trim().toLowerCase();
 if(/salvar e enviar para pagamento|enviar para pagamento|escolher gateway e gerar cobrança real|aprovar pagamento de teste/.test(label)){
  event.preventDefault();event.stopImmediatePropagation();
  window.__edduOpenGatewayRanking(currentCommand());
  return;
 }
 if(/^💾?\s*salvar comanda$/.test(label)){
  event.preventDefault();event.stopImmediatePropagation();
  persistCommandBeforeCheckout(currentCommand()).then(()=>toast('Comanda salva no Neon.')).catch(error=>toast('Não foi possível salvar a comanda: '+String(error?.message||error)));
 }
},true);

/* Client-side payment inbox: a signed-in client only receives commands linked to their own client record. */
(function(){
 const original=window.views?.payments;
 const escHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const brl=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
 async function load(){
  const node=document.getElementById('edduClientPendingCommands');if(!node)return;
  node.innerHTML='<p class="sub">Consultando cobranças vinculadas à sua conta…</p>';
  try{
   const result=await fetch('/api/client/commands',{credentials:'include',headers:await sessionHeaders()});
   const data=await result.json().catch(()=>({}));
   if(!result.ok||!data.ok)throw new Error(data.error||'Não foi possível consultar as cobranças.');
   const list=data.commands||[];
   node.innerHTML='<h3>Comandas aguardando pagamento</h3>'+(list.length?list.map(c=>{
    const items=Array.isArray(c.items)?c.items:[];
    return '<article class="card" style="margin:10px 0"><div class="row"><b>Comanda '+escHtml(String(c.command_id).slice(0,8))+'</b><b>'+brl(c.total)+'</b></div>'+
     '<p>'+items.map(i=>escHtml(i.description)+' × '+escHtml(i.quantity)).join(' · ')+'</p>'+
     (Number(c.discount||0)>0?'<p>Desconto: − '+brl(c.discount)+' '+escHtml(c.discount_reason||'')+'</p>':'')+
     '<p class="sub">Gateway: '+escHtml(c.gateway||'')+' · '+escHtml(c.method||'')+'</p>'+
     (c.checkout_url?'<button type="button" class="btn primary full" data-eddu-client-pay="'+escHtml(c.checkout_url)+'">Pagar agora</button>':
      (c.qr_code_base64?'<img alt="QR Code PIX" style="width:min(260px,100%);display:block;margin:12px auto" src="data:image/png;base64,'+escHtml(c.qr_code_base64)+'">':'')+
      (c.qr_code?'<textarea readonly style="width:100%;min-height:90px">'+escHtml(c.qr_code)+'</textarea>':'<p class="sub">Aguardando link do gateway.</p>'))+
     '</article>';
   }).join(''):'<p class="sub">Você não possui cobranças pendentes.</p>');
  }catch(error){node.innerHTML='<p class="sub">Não foi possível carregar as cobranças: '+escHtml(error.message)+'</p>';}
 }
 if(window.views){
  window.views.payments=function(){
   const base=typeof original==='function'?original():'<h2>Pagamentos</h2>';
   setTimeout(load,0);
   return base+'<section id="edduClientPendingCommands" style="margin-top:18px"><p class="sub">Carregando cobranças do cliente…</p></section>';
  };
 }
 document.addEventListener('click',event=>{
  const button=event.target?.closest?.('[data-eddu-client-pay]');if(!button)return;
  const url=button.getAttribute('data-eddu-client-pay')||'';
  if(!/^https:\/\//i.test(url)){toast('Link de pagamento inválido.');return;}
  event.preventDefault();window.open(url,'_blank','noopener');
 });
})();

window.EDDU_MASTER_V53_UNIFIED_GATEWAYS=true;
})();