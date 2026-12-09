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
function providerLabel(g){return g==='PicPay'?'PicPay Checkout':g==='Nubank'?'Nubank — manual':g}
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
 window.views.gatewayRanking=function(){return '<h2>Ranking Gateway</h2><p class="sub">O sistema consulta os gateways conectados e compara as condições disponíveis. <b>Verde</b> = maior líquido · <b>laranja</b> · <b>amarelo</b> · <b style="color:#c62828">vermelho</b> = menor líquido.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Cliente</span><b>'+esc(p.client.name||'Cliente')+'</b></div><div class="row"><span>Total</span><b>'+money(p.amount)+'</b></div></div><div class="card"><h3>Forma de pagamento</h3><select id="v52Method"><option value="pix">PIX</option><option value="card">Cartão de crédito</option><option value="pdv">PDV presencial</option></select><select id="v52RankInstallments" style="display:none;margin-top:10px"><option value="1">1x</option><option value="12">12x</option></select><button class="btn full" id="v52Diagnose" type="button" style="margin:12px 0">Verificar credenciais sem gerar cobrança</button><div id="v52DiagnoseResult" class="sub" role="status"></div><div id="v52RankBox" style="margin-top:12px">Consultando gateways…</div></div><button class="btn full" type="button" onclick="openSheet(\'command\')">← Voltar à comanda</button>'};
 open('gatewayRanking');
 setTimeout(async()=>{
  ensureRankStyles();
  const methodEl=document.getElementById('v52Method'),installmentsEl=document.getElementById('v52RankInstallments'),box=document.getElementById('v52RankBox');
  const diagButton=document.getElementById('v52Diagnose'),diagResult=document.getElementById('v52DiagnoseResult');
  diagButton?.addEventListener('click',async()=>{
   diagButton.disabled=true;diagButton.textContent='Verificando credenciais…';diagResult.textContent='Consulta sem geração de cobrança.';
   try{
    const response=await fetch('/api/payments?mode=diagnose',{credentials:'include',cache:'no-store',headers:await sessionHeaders()});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)throw new Error(data.error||'Falha ao verificar credenciais.');
    diagResult.innerHTML=Object.entries(data.providers||{}).map(([name,p])=>{
     const lines=(name==='PagBank'||name==='Asaas')?(p.environmentChecks||[]).map(x=>x.base+': credencial '+(x.authenticated?'aceita':'não confirmada')+' · checkout HTTP '+(x.checkoutProbe?.httpStatus||'—')+(x.checkoutProbe?.apiAccessConfirmed?' · endpoint acessível':x.checkoutProbe?.allowlistBlocked?' · exige liberação/homologação':'')+(x.credentialRejected?' · Authorization recusado':'')+(x.keyExists?' · chave pública webhook obtida':'')+(name==='Asaas'?' · webhook '+(x.webhookActive?'ativo':x.webhookFound?'incompleto':'não encontrado')+(x.webhookId?' · ID '+x.webhookId:'')+' · ID local '+(x.webhookIdMatches?'correto':x.webhookIdConfigured?'divergente':'ausente')+' · token local '+(x.webhookTokenConfigured?'presente':'ausente')+(x.webhookTokenMatch?' · '+x.webhookTokenMatch:''):'')).join(' | '):name==='Stripe'?'conta HTTP '+(p.httpStatus||'—')+(p.authenticated?' · autenticada':' · não autenticada')+(p.chargesEnabled?' · cobranças ativas':'')+(p.payoutsEnabled?' · repasses ativos':'')+' · webhook '+(p.webhookEndpointActive?'ativo':p.webhookEndpointFound?'incompleto':'não registrado')+(p.webhookEndpointId?' · ID '+p.webhookEndpointId:'')+' · segredo local '+(p.webhookSecretConfigured?'presente':'ausente')+' · vínculo segredo/endpoint '+(p.webhookSecretEndpointConfirmed?'confirmado':'pendente')+(p.webhookEventsMissing?.length?' · eventos faltando '+p.webhookEventsMissing.join(', '):''):(name==='PicPay'?'OAuth HTTP '+(p.httpStatus||'—')+(p.authenticated?' · autenticada':' · não autenticada')+' · webhook '+(p.readyForRealCheckout?'configurado':'aguardando token do webhook no Cloudflare'):'status indisponível');
     const accessOk=!!(p.authenticated||p.authenticatedInAnyEnvironment||p.checkoutProbe?.apiAccessConfirmed||(p.environmentChecks||[]).some(x=>x.authenticated||x.checkoutProbe?.apiAccessConfirmed));
     return '<p><b>'+esc(name)+'</b> — '+(accessOk?'✅':'⚠️')+' '+esc(lines||p.error||'sem resposta')+(p.error&&!accessOk?' · '+esc(p.error):'')+'</p>';
    }).join('')+'<small>Verificação de autenticação; nenhuma cobrança foi criada.</small>';
   }catch(error){diagResult.textContent='Não foi possível verificar: '+String(error?.message||error);}
   finally{diagButton.disabled=false;diagButton.textContent='Verificar credenciais sem gerar cobrança';}
  });
  const render=async()=>{const method=methodEl?.value||'pix',installments=method==='card'?Number(installmentsEl?.value||1):1;if(installmentsEl)installmentsEl.style.display=method==='card'?'block':'none';if(method==='pdv'){box.innerHTML='<div class="option"><span><b>PDV presencial</b><small>Registrar pagamento feito na máquina/PDV.</small></span><strong>›</strong></div><button class="btn primary full" id="v52Pdv" type="button">Registrar pagamento no PDV</button>';document.getElementById('v52Pdv')?.addEventListener('click',()=>window.__edduSelectGateway('PDV'));return}
   try{const u='/api/payments?mode=rank&amount='+encodeURIComponent(p.amount)+'&method='+method+'&installments='+installments;const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),15000);let r;try{r=await fetch(u,{credentials:'include',headers:await sessionHeaders(),signal:ctl.signal})}finally{clearTimeout(timer)}const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||'Falha ao consultar ranking');const rows=d.ranking||[];box.innerHTML=(rows.length?rows.map(x=>'<button class="option gateway-choice '+rankClass(x.position)+'" data-gateway="'+esc(x.gateway)+'" style="width:100%;text-align:left;margin:7px 0" type="button"><span><b><span class="eddu-rank-dot" style="background:'+rankDot(x.position)+'"></span>'+esc(x.position)+'. '+esc(providerLabel(x.gateway))+(Number(x.position)===1?' <span class="eddu-rank-tag">· Maior líquido</span>':'')+'</b><small>'+(x.fee_known?('Líquido estimado: '+money(x.net_amount)+' · taxa '+Number(x.fee_percent).toFixed(2)+'%'):'Conectado · taxa a confirmar')+'</small></span><strong>›</strong></button>').join(''):'<p>Nenhum gateway automático habilitado para esta modalidade.</p>')+"<button class=\"option gateway-choice\" data-gateway=\"Nubank\" style=\"width:100%;text-align:left;margin:10px 0;border:1px dashed #a68a48\" type=\"button\"><span><b>Nubank — Link ou Tap to Pay</b><small>Operação manual no Nu Empresas; taxa confirmada pelo valor líquido recebido.</small></span><strong>›</strong></button>";
    box.querySelectorAll('.gateway-choice').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();window.__edduSelectGateway(b.dataset.gateway,method,installments)}));
   }catch(e){if(/UNAUTHORIZED/i.test(String(e?.message||'')))__edduJwtCache={token:'',at:0};const timedOut=e&&e.name==='AbortError';box.innerHTML='<p>'+(timedOut?'A consulta demorou demais (15 s). Verifique a conexão e tente de novo.':'Não foi possível consultar os gateways automáticos: '+esc(e.message))+'</p><button class="btn full" type="button" id="v52RankRetry">Tentar de novo</button>'+"<button class=\"option gateway-choice\" data-gateway=\"Nubank\" style=\"width:100%;text-align:left;margin:10px 0;border:1px dashed #a68a48\" type=\"button\"><span><b>Nubank — Link ou Tap to Pay</b><small>Operação manual no Nu Empresas; taxa confirmada pelo valor líquido recebido.</small></span><strong>›</strong></button>";document.getElementById('v52RankRetry')?.addEventListener('click',render);box.querySelectorAll('.gateway-choice').forEach(b=>b.addEventListener('click',event=>{event.preventDefault();window.__edduSelectGateway(b.dataset.gateway,method,installments)}))}
  };
  methodEl?.addEventListener('change',render);installmentsEl?.addEventListener('change',render);render();
 },30);
 return true
};
function openNubankManual(p,method,defaultInstallments){
 const client=p.client||{},phone=String(client.phone||'').replace(/\\D/g,'');
 const safeName=esc(client.name||'Cliente');
 const amount=Number(p.amount)||0;
 window.views=window.views||{};
 window.views.gatewayPayment=function(){return '<h2>Pagamento Nubank</h2><p class="sub">O Nubank não fornece uma API pública para o ED & DU criar a cobrança ou confirmar o Tap automaticamente. A operação é feita no app Nu Empresas e registrada aqui no Neon.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Cliente</span><b>'+safeName+'</b></div><div class="row"><span>Total</span><b>'+money(amount)+'</b></div><label for="v52NubankInstallments">Parcelas informadas no Nu Empresas</label><select id="v52NubankInstallments" style="width:100%;margin:8px 0;padding:10px"><option value="1">1x</option>'+Array.from({length:11},(_,i)=>'<option value="'+(i+2)+'">'+(i+2)+'x</option>').join('')+'</select></div><div class="card"><h3>1. Link de pagamento</h3><p class="sub">Gere o link no Nu Empresas, copie a URL HTTPS e cole abaixo. O ED & DU salva o link no Neon e entrega pelo portal do cliente.</p><label for="v52NubankLink">Link gerado no Nubank</label><input id="v52NubankLink" type="url" inputmode="url" placeholder="https://..." style="width:100%;margin:8px 0;padding:12px;border:1px solid #ddd;border-radius:8px"><button class="btn primary full" type="button" id="v52NubankSaveLink">Salvar link e compartilhar</button></div>'+(method==='card'?'<div class="card"><h3>2. Tap to Pay presencial</h3><p class="sub">No celular habilitado, abra Nu Empresas → Cobrar → Tap to Pay, informe o valor de '+money(amount)+' e aguarde o cliente aproximar o cartão. O aplicativo não consegue preencher esse valor dentro do Nubank.</p><button class="btn full" type="button" id="v52NubankTap">Registrar cobrança presencial no Neon</button></div>':'<div class="card"><h3>2. Tap to Pay presencial</h3><p class="sub">Tap to Pay aceita cartão. Selecione Cartão de crédito no ranking para habilitar essa modalidade.</p></div>')+'<div class="card"><h3>3. Confirmar recebimento</h3><p class="sub">Depois de conferir o crédito no extrato do Nubank, informe o valor bruto e o valor líquido efetivamente recebido. A taxa será calculada pela diferença, sem usar percentuais estimados.</p><label for="v52NubankGross">Valor bruto recebido (R$)</label><input id="v52NubankGross" type="number" min="0.01" step="0.01" value="" placeholder="Informe o valor verificado" required style="width:100%;margin:6px 0 10px;padding:10px;border:1px solid #ddd;border-radius:8px"><label for="v52NubankNet">Valor líquido creditado (R$)</label><input id="v52NubankNet" type="number" min="0.01" step="0.01" value="" placeholder="Informe o valor verificado" required style="width:100%;margin:6px 0 10px;padding:10px;border:1px solid #ddd;border-radius:8px"><label for="v52NubankNote">Observação (opcional)</label><textarea id="v52NubankNote" rows="2" style="width:100%;margin:6px 0 10px;padding:10px;border:1px solid #ddd;border-radius:8px"></textarea><button class="btn primary full" type="button" id="v52NubankConfirm" disabled>Confirmar recebimento após conferência</button><p class="sub" id="v52NubankStatus">Primeiro registre um link ou uma cobrança Tap no Nubank.</p></div><button class="btn full" type="button" onclick="openSheet(\'gatewayRanking\')">← Voltar ao ranking</button>'};
 open('gatewayPayment');
 setTimeout(()=>{
  const info=document.getElementById('v52NubankStatus');
  let payment=null,mode=null;
  const save=async(action,link)=>{
   const button=action==='create_link'?document.getElementById('v52NubankSaveLink'):document.getElementById('v52NubankTap');
   const old=button?.textContent;if(button){button.disabled=true;button.textContent='Registrando no Neon…'}
   try{
    const headers=await sessionHeaders(),installments=Number(document.getElementById('v52NubankInstallments')?.value||defaultInstallments||1);
    const response=await fetch('/api/payments/manual',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':'EDDU-NUBANK-'+p.commandId,...headers},body:JSON.stringify({action,commandId:p.commandId,link:link||undefined,installments})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)throw new Error(data.message||data.error||'Não foi possível registrar a cobrança manual.');
    payment=data.payment;mode=action==='create_link'?'Nubank link':'Nubank Tap to Pay';
    p.gateway='Nubank';p.method=action==='create_link'?'manual_link':'tap_to_pay';p.installments=installments;p.payment=payment;p.checkoutUrl=data.checkoutUrl||null;p.status='AWAITING_MANUAL_CONFIRMATION';window.__edduPendingPayment=p;persist(p);
    const command=window.state?.commands?.find(x=>x.id===p.commandId);if(command){command.status='payment_pending';command.payment_gateway='Nubank';command.payment_link=data.checkoutUrl||null;}
    const confirm=document.getElementById('v52NubankConfirm');if(confirm)confirm.disabled=false;
    const status=document.getElementById('v52NubankStatus');
    if(action==='create_link'){
     const message=encodeURIComponent('Olá, '+(client.name||'tudo bem')+'! Segue o link para pagamento do atendimento ED & DU: '+link);
     const whatsapp=phone?'https://wa.me/'+(phone.startsWith('55')?phone:'55'+phone)+'?text='+message:'';
     if(status)status.innerHTML='Link Nubank salvo no Neon e disponibilizado no portal do cliente.<p><a href="'+esc(link)+'" target="_blank" rel="noopener">Abrir link de pagamento</a></p>'+(whatsapp?'<p><a href="'+whatsapp+'" target="_blank" rel="noopener">Compartilhar pelo WhatsApp</a></p>':'<p class="sub">Sem telefone cadastrado; copie o link para compartilhar.</p>')+'Agora aguarde o pagamento e confira o crédito no extrato Nubank.';
    }else if(status){
     status.textContent='Cobrança Tap to Pay registrada no Neon como pendente. Conclua a venda no aplicativo Nu Empresas e só depois confirme abaixo.';
    }
    toast('Cobrança Nubank registrada como pendente. A comanda ainda não foi quitada.');
   }catch(error){toast('Falha ao registrar Nubank: '+String(error?.message||error));}
   finally{if(button){button.disabled=false;button.textContent=old|| (action==='create_link'?'Salvar link e compartilhar':'Registrar cobrança presencial no Neon')}}
  };
  document.getElementById('v52NubankSaveLink')?.addEventListener('click',()=>{
   const link=String(document.getElementById('v52NubankLink')?.value||'').trim();
   if(!link){toast('Cole o link HTTPS gerado no Nubank.');return}
   save('create_link',link);
  });
  document.getElementById('v52NubankTap')?.addEventListener('click',()=>save('create_tap',null));
  document.getElementById('v52NubankConfirm')?.addEventListener('click',async()=>{
   if(!payment){toast('Registre primeiro a cobrança Nubank.');return}
   const gross=Number(document.getElementById('v52NubankGross')?.value||0);
   const net=Number(document.getElementById('v52NubankNet')?.value||0);
   const note=String(document.getElementById('v52NubankNote')?.value||'');
   const button=document.getElementById('v52NubankConfirm');button.disabled=true;button.textContent='Conferindo recebimento…';
   try{
    const headers=await sessionHeaders(),response=await fetch('/api/payments/manual',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({action:'confirm_receipt',commandId:p.commandId,paymentId:payment.id,grossAmount:gross,netAmount:net,modality:mode,note})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)throw new Error(data.error||'Recebimento não confirmado.');
    const status=document.getElementById('v52NubankStatus');
    if(status)status.innerHTML='<b>Recebimento confirmado.</b><p>Bruto: '+money(data.grossAmount)+' · Líquido: '+money(data.netAmount)+' · Taxa efetiva: '+money(data.feeAmount)+'</p><p class="sub">Comanda quitada e lançamento financeiro atualizado no Neon.</p>';
    button.textContent='Recebimento registrado';toast('Recebimento Nubank registrado no Financeiro.');
   }catch(error){button.disabled=false;button.textContent='Confirmar recebimento após conferência';toast('Não foi possível confirmar: '+String(error?.message||error));}
  });
 },30);
}
window.__edduSelectGateway=function(gateway,method,installments){
 const p=window.__edduPendingPayment||{};
 p.gateway=gateway;p.method=method||'pix';p.installments=p.method==='card'?Number(installments||1):1;
 window.__edduPendingPayment=p;persist(p);
 if(gateway==='PDV'){toast('Fluxo PDV selecionado. Registre o pagamento presencial para lançar a quitação.');open('payments');return}
 if(gateway==='Nubank'){openNubankManual(p,method,installments);return}
 const n=p.installments;
  window.views=window.views||{};
 window.views.gatewayPayment=function(){return '<h2 id="v52CheckoutTitle">Gerando cobrança</h2><p class="sub">Criando a cobrança no gateway escolhido. O checkout ficará disponível na área do cliente; a comanda só será quitada após a confirmação do provedor.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Gateway</span><b>'+esc(providerLabel(gateway))+'</b></div><div class="row"><span>Forma</span><b>'+(p.method==='card'?'Cartão de crédito':'PIX')+'</b></div><div class="row"><span>Parcelas</span><b>'+n+'x</b></div><div class="row"><span>Total</span><b>'+money(p.amount)+'</b></div><p id="v52CheckoutInfo">Conectando ao provedor…</p></div><button class="btn full" type="button" onclick="openSheet(\'gatewayRanking\')">← Voltar ao ranking</button>'};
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
   const heading=document.getElementById('v52CheckoutTitle');if(heading)heading.textContent='Cobrança criada';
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
   const info=document.getElementById('v52CheckoutInfo'),heading=document.getElementById('v52CheckoutTitle');
   if(error&&error.name==='AbortError'){if(heading)heading.textContent='Resposta do gateway não confirmada';if(info)info.textContent='O provedor demorou para responder (30 s). Não faça nova tentativa até conferir o histórico no gateway e no Neon.';toast('Resposta do gateway não confirmada. Confira antes de tentar novamente.');}
   else{if(heading)heading.textContent='Falha ao criar cobrança';if(info)info.textContent='O gateway recusou a criação da cobrança: '+String(error?.message||error);toast('Falha ao criar cobrança: '+String(error?.message||error));}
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

// No-charge gateway credential test is also available from Smart Gateway settings;
// this route does not require opening or saving a command.
window.__edduRunGatewayDiagnostics=async function(){
 const button=document.getElementById('edduGatewayDiagnosticsRun'),node=document.getElementById('edduGatewayDiagnosticsResult');
 if(!node)return;
 if(button){button.disabled=true;button.textContent='Verificando credenciais…';}
 node.textContent='Consulta autenticada, sem criar Checkout ou cobrança.';
 try{
  const response=await fetch('/api/payments?mode=diagnose',{credentials:'include',cache:'no-store',headers:await sessionHeaders()});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok)throw new Error(data.error||'Falha ao verificar credenciais.');
  node.innerHTML=Object.entries(data.providers||{}).map(([name,p])=>{
   const checks=(name==='PagBank'||name==='Asaas')?(p.environmentChecks||[]).map(x=>x.base+': credencial '+(x.authenticated?'aceita':'não confirmada')+' · checkout HTTP '+(x.checkoutProbe?.httpStatus||'—')+(x.checkoutProbe?.apiAccessConfirmed?' · endpoint acessível':x.checkoutProbe?.allowlistBlocked?' · requer homologação':'')+(x.credentialRejected?' · Authorization recusado':'')+(x.keyExists?' · chave webhook obtida':'')).join(' | '):'conta HTTP '+(p.httpStatus||'—')+(p.authenticated?' · autenticada':' · não autenticada')+' · checkout HTTP '+(p.checkoutProbe?.httpStatus||'—')+(p.checkoutProbe?.apiAccessConfirmed?' · endpoint acessível':'')+(p.chargesEnabled?' · cobranças ativas':'')+(p.payoutsEnabled?' · repasses ativos':'')+(p.accountId?' · conta '+esc(p.accountId):'');
   const ok=!!(p.authenticated||p.authenticatedInAnyEnvironment||p.checkoutProbe?.apiAccessConfirmed||(p.environmentChecks||[]).some(x=>x.authenticated||x.checkoutProbe?.apiAccessConfirmed));
   return '<p><b>'+esc(name)+'</b> — '+(ok?'✅':'⚠️')+' '+esc(checks||p.error||'sem resposta')+(p.error&&!ok?' · '+esc(p.error):'')+'</p>';
  }).join('')+'<small>Diagnóstico executado. Cobranças e sessões criadas: 0.</small>';
 }catch(error){node.textContent='Não foi possível verificar: '+String(error?.message||error);}
 finally{if(button){button.disabled=false;button.textContent='Verificar credenciais sem gerar cobrança';}}
};
const __gatewaySettingsOriginal=window.views?.gatewaySettings;
if(typeof __gatewaySettingsOriginal==='function'){
 window.views.gatewaySettings=function(){
  const html=String(__gatewaySettingsOriginal());
  const at=html.lastIndexOf('</div>');
  const section='<section class="card" style="margin-top:14px"><h3>Diagnóstico dos gateways</h3><p class="sub">Verifique a autenticação de Stripe, Asaas e PagBank sem abrir uma comanda e sem gerar cobrança.</p><button class="btn primary full" id="edduGatewayDiagnosticsRun" type="button">Verificar credenciais sem gerar cobrança</button><div id="edduGatewayDiagnosticsResult" class="sub" role="status" style="margin-top:10px"></div></section>';
  return at>=0?html.slice(0,at)+section+html.slice(at):html+section;
 };
}
document.addEventListener('click',event=>{
 const button=event.target?.closest?.('#edduGatewayDiagnosticsRun');if(!button)return;
 event.preventDefault();window.__edduRunGatewayDiagnostics?.();
},true);
window.EDDU_MASTER_V53_UNIFIED_GATEWAYS=true;
})();