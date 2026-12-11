/* MASTER V46 — unified gateway ranking/checkout bridge
   Functional-only layer. the approved Master UI remains immutable.
*/
(function(){
'use strict';
const toast=m=>{try{if(typeof window.toast==='function')window.toast(m);else alert(m)}catch(_){}};
const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const gateways=['PagBank','PicPay','Asaas','Stripe'];
function currentCommand(){try{const active=window.state?.commands?.find(x=>x.id===window.state?.activeCommandId);const c=[active,window.state?.currentCommand,window.state?.selectedCommand,window.data?.currentCommand,window.currentCommand,window.selectedCommand,window.state?.command].find(Boolean);if(c)return c;for(const k of ['eddu_current_command_v46','eddu_current_command','eddu_command_draft']){const v=JSON.parse(localStorage.getItem(k)||'null');if(v)return v}}catch(_){}return null}
function amountOf(c){return Number(c?.total??c?.amount??c?.valor??c?.grandTotal??c?.finalTotal??c?.net_amount??c?.netAmount??0)||0}
function commandId(c){return c?.id||c?.commandId||c?.number||c?.codigo||'CMD-'+Date.now()}
function clientOf(c){const x=c?.client||c?.customer||c?.cliente||{};return typeof x==='string'?{id:c?.client_id||c?.clientId||null,name:x,email:c?.clientEmail||c?.client_email||'',phone:c?.clientPhone||c?.client_phone||'',document:c?.clientCpf||c?.cpf||''}:{id:x?.id||c?.client_id||c?.clientId,name:x?.name||x?.nome||c?.clientName||c?.client_name,email:x?.email||c?.clientEmail||c?.client_email,phone:x?.phone||x?.telefone||c?.clientPhone||c?.client_phone,document:x?.cpf||x?.document||c?.clientCpf||c?.cpf}}
function open(route){return typeof window.openSheet==='function'?window.openSheet(route):typeof window.__masterOpenSheet==='function'?window.__masterOpenSheet(route):false}
function persist(p){try{localStorage.setItem('eddu_gateway_checkout_pending',JSON.stringify(p))}catch(_){}}
function providerLabel(g){return g}
/* Adequações dez/2026 — ranking colorido por líquido: 1º verde (maior
   líquido), 2º laranja, 3º amarelo, 4º em diante vermelho (menor líquido).
   Só visual — nenhum valor de taxa muda aqui. */
function ensureRankStyles(){
 if(document.getElementById('eddu-gateway-rank-colors'))return;
 const st=document.createElement('style');st.id='eddu-gateway-rank-colors';
 st.textContent='.gateway-choice.eddu-rank-1{border:2px solid #2e7d32!important;background:#e8f5e9!important}.gateway-choice.eddu-rank-1 b{color:#1b5e20}.gateway-choice.eddu-rank-2{border:2px solid #ef6c00!important;background:#fff3e0!important}.gateway-choice.eddu-rank-2 b{color:#bf360c}.gateway-choice.eddu-rank-3{border:2px solid #f9a825!important;background:#fffde7!important}.gateway-choice.eddu-rank-3 b{color:#8d6e00}.gateway-choice.eddu-rank-4{border:2px solid #c62828!important;background:#fdecea!important}.gateway-choice.eddu-rank-4 b{color:#b71c1c}.eddu-rank-dot{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:6px;vertical-align:-1px}.eddu-rank-tag{font-size:12px;font-weight:700;color:#1b5e20}';
 document.head.appendChild(st);
}
/* Correção dez/2026 — a Simulação (v17CalcGateway) usa a mesma escala de cores
   do ranking do checkout; ela garante que os estilos existam antes de renderizar. */
window.__edduEnsureGatewayRankStyles=ensureRankStyles;
function rankClass(position){return 'eddu-rank-'+Math.min(Math.max(Number(position)||4,1),4)}
function rankDot(position){const colors={1:'#2e7d32',2:'#ef6c00',3:'#f9a825',4:'#c62828'};return colors[Math.min(Math.max(Number(position)||4,1),4)]||'#c62828'}
let __edduJwtCache={token:'',at:0};
async function sessionHeaders(){
 if(window.__EDDU_NEON_SESSION===false)__edduJwtCache={token:'',at:0};
 if(!window.__EDDU_NEON_SESSION_DATA||!window.__EDDU_USER_ROLE){await window.EDDU_NEON_REFRESH_SESSION?.();}
 const result=window.__EDDU_NEON_SESSION_DATA||await window.EDDU_NEON_GET_SESSION?.();
 const session=result?.data?.session||result?.session||result;
 let token=__edduJwtCache.token;
 if(!token||Date.now()-__edduJwtCache.at>10*60*1000){
  token=await window.EDDU_NEON_GET_ACCESS_TOKEN?.()||session?.token||session?.accessToken||session?.access_token||session?.session?.access_token||session?.data?.session?.access_token;
  if(token)__edduJwtCache={token,at:Date.now()};
 }
 if(!token)throw new Error('Sessão autenticada do Neon indisponível. Entre novamente.');
 return {'Authorization':'Bearer '+token};
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function byIdOrName(list,id,name){return (Array.isArray(list)?list:[]).find(x=>(id&&x.id===id)||(!id&&name&&String(x.name||'').trim().toLowerCase()===String(name).trim().toLowerCase()))||null}
async function persistCommandBeforeCheckout(command){
 const c=command||currentCommand();
 if(!c||typeof c!=='object')throw new Error('Não encontrei a comanda atual. Abra a comanda e tente novamente.');
 const data=window.data||(window.data={});
 const commands=Array.isArray(window.state?.commands)?window.state.commands:(Array.isArray(data.commands)?data.commands:[]);
 if(!commands.includes(c))commands.unshift(c);
 data.commands=commands;
 const client=clientOf(c),clients=Array.isArray(data.clients)?data.clients:[];
 const clientRow=byIdOrName(clients,client.id,client.name||c.client);
 c.client_id=c.client_id||c.clientId||clientRow?.id||null;
 if(!UUID.test(String(c.client_id||'')))throw new Error('Selecione um cliente cadastrado no Neon antes de salvar a comanda.');
 const professional=c.professional&&typeof c.professional==='object'?c.professional:{};
 const professionalRow=byIdOrName(data.professionals,c.professional_id||c.professionalId,professional.name||c.professional);
 c.professional_id=c.professional_id||c.professionalId||professionalRow?.id||null;
 const amount=amountOf(c);
 if(!(amount>0))throw new Error('A comanda está sem valor total. Confira os serviços e produtos lançados.');
 c.subtotal=Number(c.subtotal??c.grossAmount??amount);
 c.total=amount;
 c.discount=Number(c.discount||0);
 if(['paid','closed','cancelled','refunded'].includes(String(c.status||'').toLowerCase()))throw new Error('Esta comanda já foi encerrada e não pode ser cobrada novamente.');
 const sourceItems=Array.isArray(c.items)?c.items:(Array.isArray(c.services)?c.services:[]);
 if(!sourceItems.length)throw new Error('A comanda não possui serviços ou produtos vinculados. Adicione ao menos um item antes de enviar para pagamento.');
 c.items=sourceItems.map(item=>{
  const product=!!(item.product_id||item.productId||item.item_type==='product');
  const list=product?data.products:data.services;
  const found=byIdOrName(list,product?(item.product_id||item.productId):(item.service_id||item.serviceId),item.description||item.service||item.name);
  const id=product?(item.product_id||item.productId||found?.id):(item.service_id||item.serviceId||found?.id);
  if(!UUID.test(String(id||'')))throw new Error('O item "'+String(item.description||item.service||item.name||'sem nome')+'" não está vinculado a um '+(product?'produto':'serviço')+' cadastrado no Neon.');
  const quantity=Number(item.quantity??item.qty??1),unitPrice=Number(item.unit_price??item.price??item.unitPrice??0);
  if(!(quantity>0)||unitPrice<0||!Number.isFinite(unitPrice))throw new Error('Confira a quantidade e o valor dos itens da comanda.');
  return {...item,item_type:product?'product':'service',service_id:product?null:id,product_id:product?id:null,description:item.description||item.service||item.name||found?.name||'Item da comanda',quantity,unit_price:unitPrice,total:Number(item.total??quantity*unitPrice),professional_id:item.professional_id||item.professionalId||c.professional_id||null};
 });
 const itemsToSave=c.items.slice();
 if(!window.EDDU_NEON_API)throw new Error('A API de gravação do Neon não foi carregada. Recarregue o aplicativo.');
 if(window.__EDDU_NEON_READY!==true||window.__EDDU_NEON_SESSION!==true||window.__EDDU_NEON_CONNECTED!==true)throw new Error('Aguarde a autenticação e a sincronização das comandas no Neon.');
 const api=window.EDDU_NEON_API;
 const commandPayload={client_id:c.client_id,professional_id:c.professional_id||null,appointment_id:c.appointment_id||c.appointmentId||null,subtotal:c.subtotal,total:c.total,discount:c.discount,items:itemsToSave.map(item=>({item_type:item.item_type,service_id:item.service_id||null,product_id:item.product_id||null,description:item.description,quantity:item.quantity,unit_price:item.unit_price,total:item.total,unit_cost:Number(item.unit_cost||0),commission_percent:Number(item.commission_percent||0)}))};
 if(!UUID.test(String(c.professional_id||'')))throw new Error('Selecione um profissional cadastrado no Neon antes de salvar a comanda.');
 const originalCommandId=c.id;
 const headers=await sessionHeaders();
 const response=await fetch('/api/commands',{method:UUID.test(String(c.id||''))?'PATCH':'POST',credentials:'include',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',...headers},body:JSON.stringify({...commandPayload,...(UUID.test(String(c.id||''))?{id:c.id}:{})})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok||!result.ok)throw new Error(result.message||result.error||'Falha ao salvar a comanda no Neon ('+response.status+').');
 const savedCommand=result.command,savedItems=result.items;
 if(!savedCommand?.id||!Array.isArray(savedItems)||savedItems.length!==itemsToSave.length)throw new Error('O Neon não confirmou a comanda e todos os seus itens.');
 Object.assign(c,savedCommand,{items:savedItems});
 const confirmed=savedCommand;
 data.commands=[c,...(Array.isArray(data.commands)?data.commands.filter(x=>x.id!==c.id):[])];
 data.commandItems=[...(Array.isArray(data.commandItems)?data.commandItems.filter(x=>x.command_id!==c.id):[]),...savedItems];
 window.state=window.state||{};window.state.commands=data.commands;window.state.activeCommandId=c.id;
 if(!(data.commands||[]).some(x=>x.id===c.id)||savedItems.length!==itemsToSave.length)throw new Error('A confirmação da comanda e de seus itens ficou incompleta.');
 window.__EDDU_NEON_LAST_COMMAND_SAVE={at:new Date().toISOString(),commandId:c.id,itemCount:savedItems.length,status:confirmed.status};
 return c;
}
window.__edduOpenGatewayRanking=async function(command){
 let c;
 try{c=await persistCommandBeforeCheckout(command||currentCommand())}catch(error){toast('Não foi possível salvar a comanda no Neon: '+String(error?.message||error));return false}
 const id=commandId(c);
 if(!UUID.test(String(id||''))){toast('O identificador da comanda não é válido no Neon.');return false}
 const p={commandId:id,amount:amountOf(c),command:c,client:clientOf(c)};window.__edduPendingPayment=p;
 window.views=window.views||{};
 window.views.gatewayRanking=function(){return '<h2>Ranking Gateway</h2><p class="sub">O sistema consulta os gateways conectados e compara as condições disponíveis. <b>Verde</b> = maior líquido · <b>laranja</b> · <b>amarelo</b> · <b style="color:#c62828">vermelho</b> = menor líquido.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Cliente</span><b>'+esc(p.client.name||'Cliente')+'</b></div><div class="row"><span>Total</span><b>'+money(p.amount)+'</b></div></div><div class="card"><h3>Forma de pagamento</h3><select id="v52Method"><option value="pix">PIX</option><option value="card">Cartão de crédito</option><option value="wallet">Carteira PicPay</option><option value="pdv">PDV presencial</option></select><select id="v52RankInstallments" style="display:none;margin-top:10px"><option value="1">1x</option><option value="12">12x</option></select><div id="v52RankBox" style="margin-top:12px">Consultando gateways…</div></div><button class="btn full" type="button" onclick="openSheet(\'command\')">← Voltar à comanda</button>'};
 open('gatewayRanking');
 setTimeout(async()=>{
  ensureRankStyles();
  const methodEl=document.getElementById('v52Method'),installmentsEl=document.getElementById('v52RankInstallments'),box=document.getElementById('v52RankBox');
  const render=async()=>{const method=methodEl?.value||'pix',installments=method==='card'?Number(installmentsEl?.value||1):1;if(installmentsEl)installmentsEl.style.display=method==='card'?'block':'none';if(method==='pdv'){box.innerHTML='<div class="option"><span><b>PDV presencial</b><small>Registrar pagamento feito na máquina/PDV.</small></span><strong>›</strong></div><button class="btn primary full" id="v52Pdv" type="button">Registrar pagamento no PDV</button>';document.getElementById('v52Pdv')?.addEventListener('click',()=>window.__edduSelectGateway('PDV'));return}
   try{const u='/api/payments?mode=rank&amount='+encodeURIComponent(p.amount)+'&method='+method+'&installments='+installments;const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),15000);let r;try{r=await fetch(u,{credentials:'include',headers:await sessionHeaders(),signal:ctl.signal})}finally{clearTimeout(timer)}const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||'Falha ao consultar ranking');const rows=d.ranking||[];box.innerHTML=(rows.length?rows.map(x=>'<button class="option gateway-choice '+rankClass(x.position)+'" data-gateway="'+esc(x.gateway)+'" style="width:100%;text-align:left;margin:7px 0" type="button"><span><b><span class="eddu-rank-dot" style="background:'+rankDot(x.position)+'"></span>'+esc(x.position)+'. '+esc(providerLabel(x.gateway))+(Number(x.position)===1?' <span class="eddu-rank-tag">· Maior líquido</span>':'')+'</b><small>'+(x.fee_known?('Líquido estimado: '+money(x.net_amount)+' · taxa '+Number(x.fee_percent).toFixed(2)+'%'):'Conectado · taxa a confirmar')+'</small></span><strong>›</strong></button>').join(''):(method==='debit_card'?'<p>Débito online não tem gateway habilitado.</p>':'<p>Nenhum gateway com credencial disponível no ambiente.</p>'))+'<button class="option gateway-choice" data-gateway="Nubank" style="width:100%;text-align:left;margin:7px 0" type="button"><span><b>Nubank — link manual</b><small>Gere no Nu Empresas, cole aqui e compartilhe com o cliente.</small></span><strong>›</strong></button>';
    box.querySelectorAll('.gateway-choice').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();window.__edduSelectGateway(b.dataset.gateway,method,installments)}));
   }catch(e){if(/UNAUTHORIZED/i.test(String(e?.message||'')))__edduJwtCache={token:'',at:0};const timedOut=e&&e.name==='AbortError';box.innerHTML='<p>'+(timedOut?'A consulta demorou demais (15 s). Verifique a conexão e tente de novo.':'Não foi possível consultar os gateways automáticos: '+esc(e.message))+'</p><button class="btn full" type="button" id="v52RankRetry">Tentar de novo</button><button class="option gateway-choice" data-gateway="Nubank" style="width:100%;text-align:left;margin:7px 0" type="button"><span><b>Nubank — link manual</b><small>Continuar com link gerado no Nu Empresas.</small></span><strong>›</strong></button>';document.getElementById('v52RankRetry')?.addEventListener('click',render);box.querySelectorAll('.gateway-choice').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();window.__edduSelectGateway(b.dataset.gateway,method,installments)}))}
  };
  methodEl?.addEventListener('change',render);installmentsEl?.addEventListener('change',render);render();
 },30);
 return true
};
window.__edduSelectGateway=function(gateway,method,installments){
 const p=window.__edduPendingPayment||{};
 p.gateway=gateway;p.method=method||'pix';p.installments=p.method==='card'?Number(installments||1):1;
 window.__edduPendingPayment=p;persist(p);
 if(gateway==='PDV'){toast('Fluxo PDV selecionado. Registre o pagamento presencial para lançar a quitação.');open('payments');return}
 if(gateway==='Nubank'){
  window.views=window.views||{};
  window.views.gatewayPayment=function(){return '<h2>Link Nubank</h2><p class="sub">Cole o link gerado no Nu Empresas. O recebimento será confirmado manualmente após conferir o crédito na conta.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Cliente</span><b>'+esc(p.client?.name||'Cliente')+'</b></div><div class="row"><span>Total da comanda</span><b>'+money(p.amount)+'</b></div><label for="v52NubankLink">Link de pagamento do Nu Empresas</label><input id="v52NubankLink" type="url" inputmode="url" placeholder="https://..." style="width:100%;margin:8px 0;padding:12px;border:1px solid #ddd;border-radius:8px"><p class="sub">Gere o link no aplicativo Nu Empresas e cole acima.</p><button class="btn primary full" type="button" id="v52NubankSave">Salvar link e compartilhar</button><div id="v52CheckoutInfo" style="margin-top:12px"></div></div><button class="btn full" type="button" onclick="openSheet(\'gatewayRanking\')">Voltar ao ranking</button>'};
  open('gatewayPayment');
  setTimeout(()=>{
   const save=document.getElementById('v52NubankSave');
   save?.addEventListener('click',async()=>{
    const link=String(document.getElementById('v52NubankLink')?.value||'').trim();
    if(!link.startsWith('https://')){toast('Informe um link HTTPS válido gerado no Nubank.');return}
    save.disabled=true;save.textContent='Registrando link…';
    try{
     const headers=await sessionHeaders(),idem='EDDU-'+p.commandId+'-NUBANK-MANUAL';
     const response=await fetch('/api/payments/manual',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':idem,...headers},body:JSON.stringify({action:'create_link',commandId:p.commandId,link})});
     const data=await response.json().catch(()=>({}));
     if(!response.ok||!data.ok)throw new Error(data.error||'Não foi possível registrar o link Nubank.');
     const rec={...p,gateway:'Nubank',method:'manual_link',payment:data.payment,checkoutUrl:data.checkoutUrl,status:'AWAITING_MANUAL_CONFIRMATION'};
     persist(rec);window.__edduPendingPayment=rec;
     const phone=String(p.client?.phone||'').replace(/[^0-9]/g,'');
     const message=encodeURIComponent('Olá '+(p.client?.name||'')+'! Segue o link para pagamento da sua comanda ED & DU: '+link);
     const wa=phone?'https://wa.me/'+(phone.startsWith('55')?phone:'55'+phone)+'?text='+message:'';
     const info=document.getElementById('v52CheckoutInfo');
     if(info)info.innerHTML='<p>Link registrado. A comanda permanece aguardando pagamento.</p><p><a href="'+esc(link)+'" target="_blank" rel="noopener">Abrir link de pagamento</a></p>'+(wa?'<p><a href="'+wa+'" target="_blank" rel="noopener">Compartilhar pelo WhatsApp</a></p>':'<p class="sub">Telefone do cliente não cadastrado; use o compartilhamento do link.</p>')+'<hr><h3>Confirmar recebimento</h3><p class="sub">Consulte o extrato do Nubank e informe os valores efetivamente recebidos.</p><label for="v52NubankGross">Valor bruto (R$)</label><input id="v52NubankGross" type="number" min="0.01" step="0.01" value="'+Number(p.amount).toFixed(2)+'" style="width:100%;margin:6px 0 10px;padding:10px;border:1px solid #ddd;border-radius:8px"><label for="v52NubankNet">Valor líquido creditado (R$)</label><input id="v52NubankNet" type="number" min="0.01" step="0.01" value="'+Number(p.amount).toFixed(2)+'" style="width:100%;margin:6px 0 10px;padding:10px;border:1px solid #ddd;border-radius:8px"><label for="v52NubankNote">Observação (opcional)</label><textarea id="v52NubankNote" rows="2" style="width:100%;margin:6px 0 10px;padding:10px;border:1px solid #ddd;border-radius:8px"></textarea><button class="btn primary full" type="button" id="v52NubankConfirm">Confirmar recebimento no Nubank</button>';
     save.textContent='Link registrado';
     document.getElementById('v52NubankConfirm')?.addEventListener('click',async()=>{
      const gross=Number(String(document.getElementById('v52NubankGross')?.value||'').replace(',','.'));
      const net=Number(String(document.getElementById('v52NubankNet')?.value||'').replace(',','.'));
      const note=String(document.getElementById('v52NubankNote')?.value||'');
      const confirm=document.getElementById('v52NubankConfirm');confirm.disabled=true;confirm.textContent='Confirmando recebimento…';
      try{
       const h=await sessionHeaders(),r=await fetch('/api/payments/manual',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',...h},body:JSON.stringify({action:'confirm_receipt',commandId:p.commandId,paymentId:data.payment.id,grossAmount:gross,netAmount:net,modality:'Nubank link',note})});
       const d=await r.json().catch(()=>({}));if(!r.ok||!d.ok)throw new Error(d.error||'Falha ao confirmar recebimento.');
       if(info)info.innerHTML='<p><b>Recebimento confirmado.</b></p><p>Bruto: '+money(d.grossAmount)+' · Líquido: '+money(d.netAmount)+' · Taxas: '+money(d.feeAmount)+'</p><p class="sub">Comanda quitada e lançamento financeiro atualizado no Neon.</p>';
       toast('Recebimento Nubank registrado no Financeiro.');
      }catch(error){confirm.disabled=false;confirm.textContent='Confirmar recebimento no Nubank';toast('Não foi possível confirmar: '+String(error?.message||error));}
     });
     toast('Link Nubank registrado. Compartilhe com o cliente.');
    }catch(error){save.disabled=false;save.textContent='Salvar link e compartilhar';toast('Falha no link Nubank: '+String(error?.message||error));}
   });
  },40);
  return
 }
 const n=p.installments;
  window.views=window.views||{};
 window.views.gatewayPayment=function(){return '<h2>Pagamento enviado ao cliente</h2><p class="sub">Criando a cobrança no gateway escolhido. O checkout ficará disponível na área do cliente; a comanda só será quitada após a confirmação do provedor.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Gateway</span><b>'+esc(providerLabel(gateway))+'</b></div><div class="row"><span>Forma</span><b>'+(p.method==='card'?'Cartão de crédito':p.method==='wallet'?'Carteira PicPay':'PIX')+'</b></div><div class="row"><span>Parcelas</span><b>'+n+'x</b></div><div class="row"><span>Total</span><b>'+money(p.amount)+'</b></div><p id="v52CheckoutInfo">Conectando ao provedor…</p></div><button class="btn full" type="button" onclick="openSheet(\'gatewayRanking\')">← Voltar ao ranking</button>'};
 open('gatewayPayment');
 (async()=>{
  try{
   const body={commandId:p.commandId,clientId:p.client?.id||null,amount:p.amount,gateway,method:p.method,installments:n,customerName:p.client?.name||'Cliente ED & DU',customerEmail:p.client?.email||'',customerPhone:p.client?.phone||'',customerDocument:p.client?.document||'',description:'Comanda '+p.commandId};
   const idem='EDDU-'+p.commandId+'-'+gateway+'-'+p.method+'-'+n;
   const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),30000);let r;try{r=await fetch('/api/payments',{method:'POST',credentials:'include',signal:ctl.signal,headers:{'Content-Type':'application/json','Idempotency-Key':idem,...await sessionHeaders()},body:JSON.stringify(body)})}finally{clearTimeout(timer)}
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
    const info=document.getElementById('v52CheckoutInfo');
    const phone=String(p.client?.phone||'').replace(/[^0-9]/g,'');
    const message=encodeURIComponent('Olá '+(p.client?.name||'')+'! Segue o link para pagamento da sua comanda ED & DU: '+d.checkoutUrl);
    const wa=phone?'https://wa.me/'+(phone.startsWith('55')?phone:'55'+phone)+'?text='+message:'';
    if(info)info.innerHTML='Cobrança criada. O cliente pode pagar pelo portal ED & DU ou pelo link abaixo.<p><a href="'+esc(d.checkoutUrl)+'" target="_blank" rel="noopener">Abrir link de pagamento</a></p>'+(wa?'<p><a href="'+wa+'" target="_blank" rel="noopener">Compartilhar pelo WhatsApp</a></p>':'<p class="sub">Telefone do cliente não cadastrado; copie o link e compartilhe manualmente.</p>')+'<p class="sub">Aguardando confirmação automática do gateway.</p>';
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
   const info=document.getElementById('v52CheckoutInfo');
   if(error&&error.name==='AbortError'){if(info)info.textContent='O provedor demorou para responder (30 s). A cobrança pode ter sido criada — verifique o ranking antes de tentar de novo.';toast('O provedor demorou para responder. Verifique o ranking antes de tentar de novo.');}
   else{if(info)info.textContent='Falha ao criar cobrança: '+String(error?.message||error);toast('Não foi possível gerar a cobrança: '+String(error?.message||error));}
  }
 })();
};
function isClose(el){if(!el)return false;const t=((el.innerText||el.textContent||'')+' '+(el.getAttribute('aria-label')||'')).toLowerCase().replace(/\s+/g,' ');return /(fechar|finalizar|encerrar)\s*(comanda|atendimento)|fechar\s*comanda|finalizar\s*comanda/.test(t)}
document.addEventListener('click',e=>{const el=e.target?.closest?.('button,a,[role="button"],[onclick]');if(!isClose(el)||el.closest('.gateway-choice')||el.id==='v52Checkout')return;e.preventDefault();e.stopImmediatePropagation();window.__edduOpenGatewayRanking(currentCommand())},true);
window.closeCommandAndOpenGateway=c=>window.__edduOpenGatewayRanking(c||currentCommand());
document.addEventListener('click',function(event){
 const button=event.target?.closest?.('button,a,[role="button"],[onclick]');
 if(!button)return;
 if(button.matches?.('[data-eddu-command-action]')||/edduSendCommandToPayment|edduCreateCommand|edduCancelCommand/.test(button.getAttribute('onclick')||''))return;
 const label=String(button.innerText||button.textContent||'').replace(/\s+/g,' ').trim().toLowerCase();
 if(/salvar e enviar para pagamento|enviar para pagamento|liberar para o cliente|escolher gateway e gerar cobrança real|aprovar pagamento de teste/.test(label)){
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
 async function fetchInbox(){
  const result=await fetch('/api/client/commands',{credentials:'include',headers:await sessionHeaders()});
  const data=await result.json().catch(()=>({}));
  if(!result.ok||!data.ok)throw new Error(data.error||'Não foi possível consultar as cobranças.');
  return {commands:data.commands||[],preview:false,client:null};
 }
 async function fetchPreviewInbox(previewId){
  const result=await fetch('/api/client/preview-commands?clientId='+encodeURIComponent(previewId),{credentials:'include',headers:await sessionHeaders()});
  const data=await result.json().catch(()=>({}));
  if(!result.ok||!data.ok)throw new Error(data.error||'Não foi possível consultar as cobranças.');
  return {commands:data.commands||[],preview:true,client:data.client||null};
 }
 async function load(){
  const node=document.getElementById('edduClientPendingCommands');if(!node)return;
  node.innerHTML='<p class="sub">Consultando cobranças vinculadas à sua conta…</p>';
  const previewId=window.__EDDU_CLIENT_PREVIEW_ID||null;
  try{
   let inbox;
   try{inbox=await fetchInbox();}
   catch(realError){
    /* Defeito 22:05 (b): a caixa real exige conta de cliente vinculada com
       e-mail verificado. Na pré-visualização do salão a sessão é da equipe,
       então a caixa real devolve EMAIL_NOT_VERIFIED. Nesse caso, e só nele,
       a prévia usa o endpoint da equipe para o cliente escolhido — a caixa
       real continua intacta e exigindo o vínculo do cliente. */
    if(!previewId)throw realError;
    try{inbox=await fetchPreviewInbox(previewId);}
    catch(previewError){throw new Error('Conta do cliente: '+String(realError?.message||realError)+' · Prévia do salão: '+String(previewError?.message||previewError));}
   }
   const list=inbox.commands||[];
   const previewNote=inbox.preview?'<p class="sub">Pré-visualização do salão — cobranças de '+escHtml(inbox.client?.name||window.__EDDU_CLIENT_PREVIEW_NAME||'cliente selecionado')+'.</p>':'';
   node.innerHTML='<h3>Comandas aguardando pagamento</h3>'+previewNote+(list.length?list.map(c=>{
    const items=Array.isArray(c.items)?c.items:[];
    return '<article class="card" style="margin:10px 0"><div class="row"><b>Comanda '+escHtml(String(c.command_id).slice(0,8))+'</b><b>'+brl(c.total)+'</b></div>'+
     '<p>'+items.map(i=>escHtml(i.description)+' × '+escHtml(i.quantity)).join(' · ')+'</p>'+
     (Number(c.discount||0)>0?'<p>Desconto: − '+brl(c.discount)+' '+escHtml(c.discount_reason||'')+'</p>':'')+
     (c.payment_id?'<p class="sub">Gateway: '+escHtml(c.gateway||'')+' · '+escHtml(c.method||'')+'</p>':'<p class="sub">A comanda foi fechada e aguarda o salão gerar a cobrança.</p>')+
     (c.checkout_url?'<button type="button" class="btn primary full" data-eddu-client-pay="'+escHtml(c.checkout_url)+'">Pagar agora</button>':
      (c.qr_code_base64?'<img alt="QR Code PIX" style="width:min(260px,100%);display:block;margin:12px auto" src="data:image/png;base64,'+escHtml(c.qr_code_base64)+'">':'')+
      (c.qr_code?'<textarea readonly style="width:100%;min-height:90px">'+escHtml(c.qr_code)+'</textarea>':'<p class="sub">Aguardando o link de pagamento do salão.</p>'))+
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