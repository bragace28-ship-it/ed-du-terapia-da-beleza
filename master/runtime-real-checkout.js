/* MASTER V46 — unified gateway ranking/checkout bridge
   Functional-only layer. the approved Master UI remains immutable.
*/
(function(){
'use strict';
const toast=m=>{try{if(typeof window.toast==='function')window.toast(m);else alert(m)}catch(_){}};
const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const gateways=['PagBank','Nubank','PicPay']; // SÓ: PagBank maquininha, Nubank link/Tap, PicPay link/Tap (+dinheiro)
function currentCommand(){try{const active=window.state?.commands?.find(x=>x.id===window.state?.activeCommandId);const c=[active,window.state?.currentCommand,window.state?.selectedCommand,window.data?.currentCommand,window.currentCommand,window.selectedCommand,window.state?.command].find(Boolean);if(c)return c;for(const k of ['eddu_current_command_v46','eddu_current_command','eddu_command_draft']){const v=JSON.parse(localStorage.getItem(k)||'null');if(v)return v}}catch(_){}return null}
function amountOf(c){return Number(c?.total??c?.amount??c?.valor??c?.grandTotal??c?.finalTotal??c?.net_amount??c?.netAmount??0)||0}
function commandId(c){return c?.id||c?.commandId||c?.number||c?.codigo||'CMD-'+Date.now()}
function clientOf(c){const x=c?.client||c?.customer||c?.cliente||{};return typeof x==='string'?{id:c?.client_id||c?.clientId||null,name:x,email:c?.clientEmail||c?.client_email||'',phone:c?.clientPhone||c?.client_phone||c?.whatsapp||c?.telefone||c?.celular||'',document:c?.clientCpf||c?.cpf||''}:{id:x?.id||c?.client_id||c?.clientId,name:x?.name||x?.nome||c?.clientName||c?.client_name,email:x?.email||c?.clientEmail||c?.client_email,phone:x?.phone||x?.whatsapp||x?.telefone||x?.celular||c?.clientPhone||c?.client_phone||c?.whatsapp,document:x?.cpf||x?.document||c?.clientCpf||c?.cpf}}
function open(route){return typeof window.openSheet==='function'?window.openSheet(route):typeof window.__masterOpenSheet==='function'?window.__masterOpenSheet(route):false}
function persist(p){try{localStorage.setItem('eddu_gateway_checkout_pending',JSON.stringify(p))}catch(_){}}
function providerLabel(g){return g}
/* Enviar para pagamento com escolha de canal (pedido do Carlos, 08/12 14:07):
   WhatsApp, app do cliente, ou ambos — E-MAIL FORA. Os dois canais usam a
   MESMA cobrança: uma única criação no gateway (chave de idempotência no
   servidor), entregue pelo link no WhatsApp e/ou pela área Pagamentos do
   cliente (notificação + comanda aguardando, já gravados no Neon pelo
   /api/payments). O link só existe se o gateway devolver URL pública
   (PagBank links[rel=PAY], Asaas link, Stripe url; PicPay segue desligado
   e só devolveria QR) — nenhuma URL é inventada aqui. */
const CHECKOUT_CHANNELS=['whatsapp','app','ambos'];
function normalizeChannel(v){const c=String(v||'').trim().toLowerCase();return CHECKOUT_CHANNELS.includes(c)?c:'ambos'}
function channelIncludes(channel,part){const c=normalizeChannel(channel);return c==='ambos'||c===part}
function channelLabel(channel){return {whatsapp:'WhatsApp',app:'App do cliente',ambos:'WhatsApp + app do cliente'}[normalizeChannel(channel)]}
function waDigits(phone){let d=String(phone||'').replace(/\D/g,'');if(d.startsWith('00'))d=d.slice(2);if(d.startsWith('0')&&(d.length===11||d.length===12))d=d.slice(1);if(d.length===10||d.length===11)d='55'+d;if(!(d.length===12||d.length===13)||!d.startsWith('55'))return '';const ddd=Number(d.slice(2,4)),sub=d.slice(4);return ddd>=11&&ddd<=99&&((sub.length===9&&sub[0]==='9')||sub.length===8)?d:''}
function phoneOfRow(row){for(const k of ['phone','whatsapp','telefone','celular','mobile','client_phone','clientPhone','whatsapp_phone']){const d=waDigits(row?.[k]);if(d)return d}return ''}
function normClientName(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ')}
function clientPhoneOf(p){
 const direct=[p?.client,p?.command].map(phoneOfRow).find(Boolean);if(direct)return direct;
 const rows=[window.data?.clients,window.state?.clients,window.clients].filter(Array.isArray).flat();
 const id=p?.client?.id||p?.command?.client_id||p?.command?.clientId;
 const byId=rows.find(x=>id&&x.id===id&&phoneOfRow(x));if(byId)return phoneOfRow(byId);
 const name=normClientName(p?.client?.name||p?.command?.client_name||p?.command?.clientName||(typeof p?.command?.client==='string'?p.command.client:''));
 if(!name)return '';
 const exact=rows.find(x=>normClientName(x.name||x.nome)===name&&phoneOfRow(x));if(exact)return phoneOfRow(exact);
 const candidates=[...new Set(rows.filter(x=>{const n=normClientName(x.name||x.nome);return phoneOfRow(x)&&n&&(n===name||n.startsWith(name+' ')||name.startsWith(n+' '))}).map(phoneOfRow))];
 return candidates.length===1?candidates[0]:'';
}
function checkoutServices(p){
 const items=Array.isArray(p?.command?.items)?p.command.items:(Array.isArray(p?.command?.services)?p.command.services:[]);
 const names=items.map(i=>String(i.description||i.service||i.name||'').trim()).filter(Boolean);
 return names.length?names.join(' + '):'Comanda ED & DU';
}
function whatsappCheckoutMessage(p){
 const methodLabel=p.method==='card'?('Cartão de crédito'+(p.installments>1?' em '+p.installments+'x':' à vista')):'PIX';
 const payLine=p.checkoutUrl?('Pague pelo link: '+p.checkoutUrl):(p.qrCode?('Pague pelo PIX copia e cola:\n'+p.qrCode):'O pagamento está disponível na área do cliente no aplicativo ED & DU.');
 return 'Olá, '+(p.client?.name||'cliente')+'! Aqui é da ED & DU | Terapia da Beleza.\n\nSua cobrança está pronta:\n• Serviço: '+checkoutServices(p)+'\n• Total: '+money(p.amount)+' ('+methodLabel+')\n• Gateway: '+providerLabel(p.gateway)+'\n\n'+payLine+'\n\nQualquer dúvida, chama a gente aqui!';
}
/* Validação clara ANTES de tentar (defeito 08/12): lista exatamente o que
   falta — comanda, cliente, profissional, itens, valor, WhatsApp do canal —
   em vez de erro genérico. Espelha a resolução de cliente/profissional do
   persistCommandBeforeCheckout para não bloquear quem ele aceitaria; a
   gravação no Neon continua sendo a autoridade. */
function checkoutValidationIssues(command,channel){
 const issues=[];const c=command;
 if(!c||typeof c!=='object'){issues.push('Nenhuma comanda selecionada — abra a comanda do atendimento antes de enviar para pagamento.');return issues}
 const data=window.data||{};
 const client=clientOf(c);
 const clientRow=byIdOrName(data.clients,client.id,client.name||c.client);
 const clientId=c.client_id||c.clientId||client.id||clientRow?.id||null;
 if(!UUID.test(String(clientId||'')))issues.push('Cliente não selecionado — escolha um cliente cadastrado na comanda.');
 const professional=c.professional&&typeof c.professional==='object'?c.professional:{};
 const professionalRow=byIdOrName(data.professionals,c.professional_id||c.professionalId,professional.name||c.professional);
 const professionalId=c.professional_id||c.professionalId||professionalRow?.id||null;
 if(!UUID.test(String(professionalId||'')))issues.push('Profissional não selecionado — escolha o profissional do atendimento na comanda.');
 const items=Array.isArray(c.items)?c.items:(Array.isArray(c.services)?c.services:[]);
 if(!items.length)issues.push('Comanda sem itens — adicione ao menos um serviço ou produto.');
 if(!(amountOf(c)>0))issues.push('Comanda sem valor total — confira os serviços e produtos lançados.');
 if(['paid','closed','cancelled','refunded'].includes(String(c.status||'').toLowerCase()))issues.push('Esta comanda já foi encerrada e não pode ser cobrada novamente.');
 if(channel&&channelIncludes(channel,'whatsapp')){
  const phone=clientPhoneOf({client,command:c})||phoneOfRow(clientRow);
  if(!waDigits(phone))issues.push('WhatsApp do cliente não cadastrado — cadastre o WhatsApp de '+(client.name||clientRow?.name||'cliente')+' na ficha, ou escolha o canal "App do cliente".');
 }
 return issues;
}
function showCheckoutValidation(issues){
 document.getElementById('edduCheckoutValidation')?.remove();
 const box=document.createElement('div');box.id='edduCheckoutValidation';
 box.setAttribute('role','alert');
 box.style.cssText='position:fixed;inset:auto 12px 84px 12px;z-index:9999;background:#fff8e1;border:2px solid #c9a227;border-radius:14px;padding:14px 16px;box-shadow:0 8px 28px rgba(0,0,0,.28);color:#3e2723';
 box.innerHTML='<b>Antes de enviar para pagamento, falta:</b><ul style="margin:8px 0 10px 18px;padding:0">'+issues.map(i=>'<li>'+esc(i)+'</li>').join('')+'</ul><button class="btn full" type="button" id="edduCheckoutValidationClose">Entendi, vou corrigir</button>';
 document.body.appendChild(box);
 document.getElementById('edduCheckoutValidationClose')?.addEventListener('click',()=>box.remove());
}
function checkoutStatusLabel(command,payment){
 const cs=String(command?.status||'').toLowerCase(),ps=String(payment?.status||'').toLowerCase();
 if(['paid','closed'].includes(cs)||['paid','approved','settled'].includes(ps))return 'Pago — confirmação do gateway registrada no Neon.';
 if(ps==='divergence')return 'Divergência de valor registrada — confira antes de quitar (pago × cobrado).';
 return 'Enviado — aguardando pagamento do cliente.';
}
async function refreshCheckoutStatus(p){
 const el=document.getElementById('v52CheckoutStatus');if(el)el.textContent='Consultando o Neon…';
 try{await window.EDDU_NEON_SYNC?.()}catch(_){}
 const command=window.state?.commands?.find(x=>x.id===p.commandId)||window.data?.commands?.find(x=>x.id===p.commandId);
 const payment=(Array.isArray(window.data?.payments)?window.data.payments:[]).find(x=>x.id===p.payment?.id||x.command_id===p.commandId);
 if(el)el.textContent=checkoutStatusLabel(command,payment||p.payment);
}
function showCheckoutShare(p){
 const info=document.getElementById('v52CheckoutInfo');if(!info)return;
 const channel=normalizeChannel(p.channel);
 const url=/^https:\/\//i.test(String(p.checkoutUrl||''))?String(p.checkoutUrl):'';
 let html='<p><b>Cobrança criada.</b> Canal escolhido: <b>'+esc(channelLabel(channel))+'</b>.</p>';
 html+='<p id="v52CheckoutStatus">'+esc(checkoutStatusLabel({status:'payment_pending'},p.payment))+'</p>';
 if(channelIncludes(channel,'app')){
  html+='<p>✅ <b>App do cliente:</b> a cobrança já está na área Pagamentos do cliente'+(url?' com o botão "Pagar agora"':'')+'.</p>';
 }
 if(channelIncludes(channel,'whatsapp')){
  if(url){
   html+='<p><a href="'+esc(url)+'" target="_blank" rel="noopener" style="word-break:break-all">'+esc(url)+'</a></p>';
   html+='<button class="btn full" type="button" id="v52CopyCheckoutLink">Copiar link de pagamento</button>';
   const wa=waDigits(clientPhoneOf(p));
   if(wa)html+='<button class="btn primary full" type="button" id="v52SendWhatsApp" style="margin-top:10px">Enviar pelo WhatsApp</button>';
   else html+='<p style="margin-top:10px"><b>WhatsApp do cliente não está na ficha.</b> Cadastre o WhatsApp de '+esc(p.client?.name||'cliente')+' na ficha do cliente para enviar o link por WhatsApp.</p>';
  }else if(p.qrCode||p.qrCodeBase64){
   html+=(p.qrCodeBase64?'<img alt="QR Code Pix" style="width:min(260px,100%);display:block;margin:12px auto" src="data:image/png;base64,'+esc(p.qrCodeBase64)+'">':'')+(p.qrCode?'<textarea readonly style="width:100%;min-height:90px">'+esc(p.qrCode)+'</textarea>':'');
   const wa=waDigits(clientPhoneOf(p));
   if(wa&&p.qrCode)html+='<button class="btn primary full" type="button" id="v52SendWhatsApp" style="margin-top:10px">Enviar PIX pelo WhatsApp</button>';
   html+='<p>Este gateway não devolve link de pagamento — o cliente paga pelo QR Code/PIX acima.</p>';
  }else{
   html+='<p>Este gateway não devolveu link de pagamento. O cliente pode pagar pela área do cliente no aplicativo.</p>';
  }
 }
 html+='<button class="btn full" type="button" id="v52RefreshCheckoutStatus" style="margin-top:10px">Atualizar status</button>';
 html+='<p class="sub">A comanda só será quitada após a confirmação do gateway, com o valor pago igual ao cobrado.</p>';
 info.innerHTML=html;
 document.getElementById('v52CopyCheckoutLink')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(url);toast('Link de pagamento copiado.')}catch(_){toast('Não foi possível copiar. Copie o link acima.')}});
 document.getElementById('v52SendWhatsApp')?.addEventListener('click',()=>{window.open('https://wa.me/'+waDigits(clientPhoneOf(p))+'?text='+encodeURIComponent(whatsappCheckoutMessage(p)),'_blank');toast('WhatsApp aberto com a mensagem pronta.')});
 document.getElementById('v52RefreshCheckoutStatus')?.addEventListener('click',()=>refreshCheckoutStatus(p));
}
window.__edduCheckoutChannels={CHECKOUT_CHANNELS,normalizeChannel,channelIncludes,channelLabel,waDigits,whatsappCheckoutMessage,checkoutValidationIssues,checkoutStatusLabel};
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
 const draft=command||currentCommand();
 const issues=checkoutValidationIssues(draft);
 if(issues.length){showCheckoutValidation(issues);return false}
 let c;
 try{c=await persistCommandBeforeCheckout(draft)}catch(error){showCheckoutValidation([String(error?.message||error)]);return false}
 const id=commandId(c);
 if(!UUID.test(String(id||''))){toast('O identificador da comanda não é válido no Neon.');return false}
 const p={commandId:id,amount:amountOf(c),command:c,client:clientOf(c)};window.__edduPendingPayment=p;
 window.views=window.views||{};
 window.views.gatewayRanking=function(){return '<h2>Cobrança da comanda</h2><p class="sub">Só <b>PagBank maquininha física</b>, <b>Nubank link ou Tap</b> e <b>PicPay link ou Tap</b> (+ dinheiro). Link: você gera no app do banco, cola aqui e o ED & DU envia ao cliente. Maquininha/Tap: cobre na hora e confirma. Confirmação sempre na mão. Ordenado pelo maior líquido: <b>verde</b> = maior líquido confirmado · <b>laranja</b> · <b>amarelo</b> · <b style="color:#c62828">vermelho</b> = menor líquido. Taxa pendente fica fora da coroa. Pix geralmente Nubank — <b>Pix Nubank 0%</b>.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Cliente</span><b>'+esc(p.client.name||'Cliente')+'</b></div><div class="row"><span>Total</span><b>'+money(p.amount)+'</b></div></div><div class="card"><h3>Enviar link ao cliente por onde?</h3><p class="sub">Vale para Nubank/PicPay por link. Maquininha, Tap e dinheiro são presenciais, sem envio.</p><label style="display:block;margin:8px 0"><input type="radio" name="v52Channel" value="whatsapp"> WhatsApp do cliente</label><label style="display:block;margin:8px 0"><input type="radio" name="v52Channel" value="app"> App do cliente (área Pagamentos)</label><label style="display:block;margin:8px 0"><input type="radio" name="v52Channel" value="ambos" checked> Ambos (mesma cobrança)</label><p id="v52ChannelError" role="alert" style="color:#b71c1c;font-weight:600"></p></div><div class="card"><h3>Forma de pagamento</h3><p class="sub">No link, as parcelas são o teto: a cliente escolhe de 1x até esse número.</p><select id="v52Method"><option value="pix">Pix</option><option value="card">Cartão de crédito</option></select><select id="v52RankInstallments" style="display:none;margin-top:10px"><option value="1">1x (à vista)</option><option value="2">Até 2x</option><option value="3">Até 3x</option><option value="4">Até 4x</option><option value="5">Até 5x</option><option value="6">Até 6x</option><option value="7">Até 7x</option><option value="8">Até 8x</option><option value="9">Até 9x</option><option value="10">Até 10x</option><option value="11">Até 11x</option><option value="12">Até 12x</option></select><div id="v52RankBox" style="margin-top:12px">Consultando os bancos…</div></div><button class="btn full" type="button" onclick="openSheet(\'command\')">← Voltar à comanda</button>'};
 open('gatewayRanking');
 setTimeout(async()=>{
  ensureRankStyles();
  const methodEl=document.getElementById('v52Method'),installmentsEl=document.getElementById('v52RankInstallments'),box=document.getElementById('v52RankBox');
  const manualSection='<div style="margin-top:14px"><h3>Dinheiro (confirmação na mão)</h3><button class="option" data-pdv-manual="cash" style="width:100%;text-align:left;margin:7px 0" type="button"><span><b>PDV dinheiro</b><small>Espécie no balcão, com troco calculado · sem taxa</small></span><strong>›</strong></button></div>';
  const bindManual=()=>{box.querySelectorAll('[data-pdv-manual]').forEach(b=>b.addEventListener('click',()=>{if(typeof window.__edduOpenPdvManual==='function')window.__edduOpenPdvManual(b.dataset.pdvManual);else toast('Cobrança manual não carregou. Recarregue o aplicativo.')}))};
  const render=async()=>{const method=methodEl?.value||'pix',installments=method==='card'?Number(installmentsEl?.value||1):1;if(installmentsEl)installmentsEl.style.display=method==='card'?'block':'none';
   try{const u='/api/payments?mode=rank&amount='+encodeURIComponent(p.amount)+'&method='+method+'&installments='+installments;const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),15000);let r;try{r=await fetch(u,{credentials:'include',headers:await sessionHeaders(),signal:ctl.signal})}finally{clearTimeout(timer)}const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.message||d.error||'Falha ao consultar os bancos');const rows=(d.ranking||[]).filter(x=>['PagBank','Nubank','PicPay'].includes(x.gateway));
    const bankHtml=rows.length?rows.map(x=>{const colorPos=x.fee_known?(x.color_position||x.position):4;const pixZero=x.gateway==='Nubank'&&method==='pix'&&Number(x.fee_percent)===0;return '<button class="option gateway-choice '+rankClass(colorPos)+'" data-manual-bank="'+esc(x.kind||'')+'" data-bank="'+esc(x.gateway)+'" style="width:100%;text-align:left;margin:7px 0'+(pixZero?';border:2px solid #c9a227':'')+'" type="button"><span><b><span class="eddu-rank-dot" style="background:'+(x.fee_known?rankDot(colorPos):'#9e9e9e')+'"></span>'+esc(x.position)+'. '+esc(x.label||x.gateway)+(x.crown?' <span class="eddu-rank-tag">· Maior líquido</span>':'')+(pixZero?' <span class="eddu-rank-tag">· Pix 0% — sem taxa</span>':'')+'</b><small>'+(x.fee_known?('Líquido estimado: '+money(x.net_amount)+' · taxa '+Number(x.fee_percent).toFixed(2).replace('.',',')+'%'+(x.settlement?' · recebimento: '+esc(x.settlement):'')+(x.rate_status==='pendente'?' · taxa pendente de validação (fora da coroa)':'')):'Taxa pendente de validação no cadastro — sem líquido estimado · confirmação na mão')+(x.modality==='link'?' · gere o link no app do '+esc(x.gateway)+', cole aqui e envie ao cliente':x.modality==='maquininha'?' · cobre na maquininha física e confirme aqui':' · cobre por aproximação (Tap) e confirme aqui')+'</small></span><strong>›</strong></button>'}).join(''):'<p>Não foi possível montar o ranking dos bancos. Tente de novo.</p>';
    box.innerHTML=bankHtml+manualSection;
    box.querySelectorAll('[data-manual-bank]').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();const channel=normalizeChannel(document.querySelector('input[name="v52Channel"]:checked')?.value);const channelIssues=checkoutValidationIssues(p.command,channel);const errEl=document.getElementById('v52ChannelError');if(channelIssues.length){if(errEl)errEl.textContent=channelIssues.join(' ');showCheckoutValidation(channelIssues);return}if(errEl)errEl.textContent='';const row=rows.find(x=>x.kind===b.dataset.manualBank)||null;p.channel=channel;p.method=method;p.installments=installments;p.rate=row;p.gateway=b.dataset.bank;window.__edduPendingPayment=p;if(typeof window.__edduOpenPdvManual==='function')window.__edduOpenPdvManual(b.dataset.manualBank,{method,installments,rate:row,channel});else toast('Cobrança manual não carregou. Recarregue o aplicativo.')}));
    bindManual();
   }catch(e){if(/UNAUTHORIZED/i.test(String(e?.message||'')))__edduJwtCache={token:'',at:0};const timedOut=e&&e.name==='AbortError';box.innerHTML='<p>'+(timedOut?'A consulta demorou demais (15 s). Verifique a conexão e tente de novo.':'Não foi possível consultar os bancos: '+esc(e.message))+'</p><button class="btn full" type="button" id="v52RankRetry">Tentar de novo</button>';document.getElementById('v52RankRetry')?.addEventListener('click',render)}
  };
  methodEl?.addEventListener('change',render);installmentsEl?.addEventListener('change',render);render();
 },30);
 return true
};
window.__edduSelectGateway=function(gateway,method,installments){
 const p=window.__edduPendingPayment||{};
 p.gateway=gateway;p.method=method||'pix';p.installments=p.method==='card'?Number(installments||1):1;p.channel=normalizeChannel(p.channel);
 window.__edduPendingPayment=p;persist(p);
 const manualKind={PDV:'nubank_link',PDV_NUBANK:'nubank_link',PDV_CASH:'cash',PagBank:'pagbank_maquininha',Nubank:'nubank_link',PicPay:'picpay_link',pagbank_maquininha:'pagbank_maquininha',nubank_link:'nubank_link',nubank_tap:'nubank_tap',picpay_link:'picpay_link',picpay_tap:'picpay_tap',cash:'cash'}[gateway];
 if(!manualKind){toast('Cobrança só com PagBank maquininha, Nubank link/Tap, PicPay link/Tap ou dinheiro.');open('gatewayRanking');return}
 if(manualKind){if(typeof window.__edduOpenPdvManual==='function')window.__edduOpenPdvManual(manualKind,{method:p.method,installments:p.installments,channel:p.channel,rate:p.rate||null});else toast('Cobrança manual não carregou. Recarregue o aplicativo.');return}
 const n=p.installments;
  window.views=window.views||{};
 window.views.gatewayPayment=function(){return '<h2>Pagamento enviado ao cliente</h2><p class="sub">Criando a cobrança no gateway escolhido para enviar por <b>'+esc(channelLabel(p.channel))+'</b>. A comanda só será quitada após a confirmação do provedor.</p><div class="card"><div class="row"><span>Comanda</span><b>'+esc(p.commandId)+'</b></div><div class="row"><span>Canal</span><b>'+esc(channelLabel(p.channel))+'</b></div><div class="row"><span>Gateway</span><b>'+esc(providerLabel(gateway))+'</b></div><div class="row"><span>Forma</span><b>'+(p.method==='card'?'Cartão de crédito':'PIX')+'</b></div><div class="row"><span>Parcelas</span><b>'+n+'x</b></div><div class="row"><span>Total</span><b>'+money(p.amount)+'</b></div><p id="v52CheckoutInfo">Conectando ao provedor…</p></div><button class="btn full" type="button" onclick="openSheet(\'gatewayRanking\')">← Voltar ao ranking</button>'};
 open('gatewayPayment');
 (async()=>{
  try{
   const body={commandId:p.commandId,clientId:p.client?.id||null,amount:p.amount,gateway,method:p.method,installments:n,customerName:p.client?.name||'Cliente ED & DU',customerEmail:p.client?.email||'',customerPhone:p.client?.phone||'',customerDocument:p.client?.document||'',description:'Comanda '+p.commandId};
   const idem='EDDU-'+p.commandId+'-'+gateway+'-'+p.method+'-'+n;
   const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),30000);let r;try{r=await fetch('/api/payments',{method:'POST',credentials:'include',signal:ctl.signal,headers:{'Content-Type':'application/json','Idempotency-Key':idem,...await sessionHeaders()},body:JSON.stringify(body)})}finally{clearTimeout(timer)}
   const d=await r.json().catch(()=>({}));
   if(!r.ok||!d.ok)throw new Error(d.error||'Não foi possível gerar a cobrança.');
   const record={...p,channel:normalizeChannel(p.channel),payment:d.payment,checkoutUrl:d.checkoutUrl||null,qrCode:d.qrCode||null,qrCodeBase64:d.qrCodeBase64||null,status:'CHECKOUT_PENDING',createdAt:new Date().toISOString()};
   persist(record);window.__edduPendingPayment=record;
   const localCommand=window.state?.commands?.find(x=>x.id===p.commandId);if(localCommand){localCommand.status='payment_pending';localCommand.payment_link=d.checkoutUrl||null;}
   if(window.data){window.data.payments=[d.payment,...(Array.isArray(window.data.payments)?window.data.payments.filter(x=>x.id!==d.payment?.id):[])];}
   try{await window.EDDU_NEON_SYNC?.();}catch(syncError){console.error('[EDDU] checkout post-create sync failed',syncError);}
   const confirmedCommand=window.state?.commands?.find(x=>x.id===p.commandId)||window.data?.commands?.find(x=>x.id===p.commandId);
   if(!confirmedCommand||String(confirmedCommand.status||'').toLowerCase()!=='payment_pending')throw new Error('O gateway criou a cobrança, mas a comanda não confirmou o status de pagamento pendente no Neon.');
   window.dispatchEvent(new CustomEvent('eddu-neon-data-changed',{detail:{operation:'update',entity:'commands',row:confirmedCommand}}));
   /* Uma única cobrança para os dois canais: o WhatsApp recebe o link/PIX
      desta criação e o app do cliente lê a mesma cobrança do Neon. */
   showCheckoutShare(record);
   toast('Cobrança criada e enviada por '+channelLabel(record.channel)+'. Aguardando confirmação do gateway.');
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
 if(button.matches?.('[data-eddu-command-action],[data-pdv-action],[data-pdv-manual],[data-manual-bank]')||/^pdv/.test(button.id||'')||/edduSendCommandToPayment|edduCreateCommand|edduCancelCommand/.test(button.getAttribute('onclick')||''))return;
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
 async function fetchJsonTimeout(url){
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),15000);
  try{return await fetch(url,{credentials:'include',headers:await sessionHeaders(),signal:ctl.signal})}finally{clearTimeout(timer)}
 }
 async function fetchInbox(){
  const result=await fetchJsonTimeout('/api/client/commands');
  const data=await result.json().catch(()=>({}));
  if(!result.ok||!data.ok)throw new Error(data.error||'Não foi possível consultar as cobranças.');
  return {commands:data.commands||[],preview:false,client:null};
 }
 async function fetchPreviewInbox(previewId){
  const result=await fetchJsonTimeout('/api/client/preview-commands?clientId='+encodeURIComponent(previewId));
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
     (c.payment_id?'<p class="sub">'+escHtml(c.gateway||'')+(c.installments_label?' · Cartão em '+escHtml(c.installments_label)+(c.installments_mode==='max'?' — você escolhe as parcelas no link':''):'')+'</p>':'<p class="sub">A comanda foi fechada e aguarda o salão gerar a cobrança.</p>')+
     (c.checkout_url?'<button type="button" class="btn primary full" data-eddu-client-pay="'+escHtml(c.checkout_url)+'">Pagar agora</button>':
      (c.qr_code_base64?'<img alt="QR Code PIX" style="width:min(260px,100%);display:block;margin:12px auto" src="data:image/png;base64,'+escHtml(c.qr_code_base64)+'">':'')+
      (c.qr_code?'<textarea readonly style="width:100%;min-height:90px">'+escHtml(c.qr_code)+'</textarea>':'<p class="sub">Aguardando o link de pagamento do salão.</p>'))+
     '</article>';
   }).join(''):'<p class="sub">Você não possui cobranças pendentes.</p>');
  }catch(error){
   const timedOut=error&&error.name==='AbortError';
   const notVerified=/EMAIL_NOT_VERIFIED/i.test(String(error?.message||''));
   node.innerHTML='<p class="sub">'+(timedOut?'A consulta demorou demais (15 s). Verifique a conexão e tente de novo.':notVerified?'Seu e-mail ainda não foi confirmado — confirme o e-mail da sua conta para ver as cobranças.':'Não foi possível carregar as cobranças: '+escHtml(error.message))+'</p><button class="btn full" type="button" id="edduClientCommandsRetry">Tentar de novo</button>';
   document.getElementById('edduClientCommandsRetry')?.addEventListener('click',load);
  }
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