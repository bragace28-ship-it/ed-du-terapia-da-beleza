/* PDV manual — Nubank (link colado) e dinheiro (balcão).
   O salão não tem maquininha e cobra pelo Nubank, que não tem integração:
   o profissional gera o link no app do Nubank, cola aqui, o ED & DU envia
   ao cliente (WhatsApp e/ou app do cliente) e a confirmação é manual,
   registrada com quem confirmou, quando e cobrado × recebido. Dinheiro é
   confirmado no balcão com troco calculado. Divergência nunca baixa
   sozinha: fica registrada e a tela mostra o que aconteceu. */
(function(){
'use strict';
const toast=m=>{try{if(typeof window.toast==='function')window.toast(m);else alert(m)}catch(_){}};
const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function open(route){return typeof window.openSheet==='function'?window.openSheet(route):typeof window.__masterOpenSheet==='function'?window.__masterOpenSheet(route):false}
let __pdvJwtCache={token:'',at:0};
async function sessionHeaders(){
 if(window.__EDDU_NEON_SESSION===false)__pdvJwtCache={token:'',at:0};
 if(!window.__EDDU_NEON_SESSION_DATA||!window.__EDDU_USER_ROLE){await window.EDDU_NEON_REFRESH_SESSION?.();}
 const result=window.__EDDU_NEON_SESSION_DATA||await window.EDDU_NEON_GET_SESSION?.();
 const session=result?.data?.session||result?.session||result;
 let token=__pdvJwtCache.token;
 if(!token||Date.now()-__pdvJwtCache.at>10*60*1000){
  token=await window.EDDU_NEON_GET_ACCESS_TOKEN?.()||session?.token||session?.accessToken||session?.access_token||session?.session?.access_token||session?.data?.session?.access_token;
  if(token)__pdvJwtCache={token,at:Date.now()};
 }
 if(!token)throw new Error('Sessão autenticada do Neon indisponível. Entre novamente.');
 return {'Authorization':'Bearer '+token};
}
async function api(path,options){
 const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),30000);
 let r;try{r=await fetch(path,{credentials:'include',cache:'no-store',signal:ctl.signal,...options,headers:{Accept:'application/json','Content-Type':'application/json',...(options?.headers||{}),...await sessionHeaders()}})}finally{clearTimeout(timer)}
 const d=await r.json().catch(()=>({}));
 if(!r.ok||!d.ok)throw new Error(d.message||d.error||('Falha na solicitação ('+r.status+').'));
 return d;
}
function parseAmount(raw){
 let s=String(raw??'').trim().replace(/R\$\s*/i,'').replace(/\s+/g,'');
 if(!s)return NaN;
 if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');
 if(!/^-?\d+(\.\d{1,2})?$/.test(s))return NaN;
 return Math.round(Number(s)*100)/100;
}
function amountInputValue(v){return (Number(v)||0).toFixed(2).replace('.',',')}
function whatsappDigits(raw){
 let d=String(raw??'').replace(/\D/g,'');
 if(d.startsWith('00'))d=d.slice(2);
 if(d.length===10||d.length===11)d='55'+d;
 return d.length>=12&&d.length<=13?d:'';
}
const LABELS={nubank_link:'PDV Nubank (link manual)',cash:'PDV dinheiro'};

window.__edduOpenPdvManual=function(kind){
 const p=window.__edduPendingPayment||{};
 if(!p.commandId){toast('Abra a comanda e escolha Enviar para pagamento antes do PDV manual.');return false}
 const state={kind:kind==='cash'?'cash':'nubank_link',payment:null,loaded:false,error:'',notice:'',divergence:null};
 window.__edduPdvManualState=state;
 window.views=window.views||{};
 window.views.pdvManual=function(){return render(p,state)};
 open('pdvManual');
 setTimeout(()=>{bind(p,state);loadExisting(p,state)},30);
 return true;
};

function headerCard(p,state){
 return '<h2>'+esc(LABELS[state.kind])+'</h2>'+
  '<p class="sub">'+(state.kind==='nubank_link'
   ?'O Nubank não tem integração com o app: gere o link de pagamento no app do Nubank, cole aqui e envie ao cliente. A confirmação é manual — você confirma quando o dinheiro cair.'
   :'Pagamento em espécie no balcão, com confirmação manual registrada. Sem taxa.')+'</p>'+
  '<div class="card"><div class="row"><span>Comanda</span><b>'+esc(String(p.commandId).slice(0,8))+'</b></div>'+
  '<div class="row"><span>Cliente</span><b>'+esc(p.client?.name||'Cliente')+'</b></div>'+
  '<div class="row"><span>Total cobrado</span><b>'+money(p.amount)+'</b></div>'+
  (state.kind==='nubank_link'?'<div class="row"><span>Taxa</span><b>a confirmar</b></div>':'<div class="row"><span>Taxa</span><b>'+money(0)+'</b></div>')+
  '</div>';
}
function statusCard(p,state){
 const pay=state.payment;if(!pay)return '';
 const st=String(pay.status||'').toUpperCase();
 if(st==='PAID'){
  const c=pay.metadata?.manualConfirmation||{};
  return '<div class="card"><h3>✅ Pagamento confirmado</h3>'+
   '<div class="row"><span>Forma</span><b>'+esc(pay.gateway||LABELS[state.kind])+'</b></div>'+
   '<div class="row"><span>Cobrado</span><b>'+money(c.chargedAmount??pay.amount)+'</b></div>'+
   '<div class="row"><span>Recebido</span><b>'+money(c.receivedAmount??pay.amount)+'</b></div>'+
   (Number(c.changeAmount)>0?'<div class="row"><span>Troco</span><b>'+money(c.changeAmount)+'</b></div>':'')+
   (c.by?.name?'<div class="row"><span>Confirmado por</span><b>'+esc(c.by.name)+'</b></div>':'')+
   (c.acceptedDivergence?'<p class="sub">Baixado com divergência registrada'+(c.note?': '+esc(c.note):'')+'</p>':'')+
   '</div>';
 }
 if(st==='CANCELLED')return '<div class="card"><h3>Pagamento manual cancelado</h3><p class="sub">Você pode gerar um novo envio abaixo.</p></div>';
 return '<div class="card"><h3>⏳ Aguardando confirmação manual</h3>'+
  '<p class="sub">'+(state.kind==='nubank_link'?'O link já foi registrado para esta comanda. Quando o cliente pagar e o valor cair no Nubank, confirme abaixo com o valor recebido.':'Confirme abaixo o valor recebido em espécie.')+'</p>'+
  (pay.metadata?.checkoutUrl?'<p class="sub" style="word-break:break-all">Link: '+esc(pay.metadata.checkoutUrl)+'</p>':'')+
  '</div>';
}
function divergenceCard(state){
 const d=state.divergence;if(!d)return '';
 return '<div class="card" style="border:2px solid #c62828"><h3>⚠️ Divergência registrada</h3>'+
  '<p>Recebido <b>'+money(d.paidAmount)+'</b>, cobrado <b>'+money(d.expectedAmount)+'</b>. A comanda <b>não foi baixada</b> e a divergência ficou registrada no Financeiro.</p>'+
  '<p class="sub">Se o cliente completar o valor, confirme de novo com o total recebido. Se foi desconto autorizado, escreva o motivo e baixe com divergência — o registro continua existindo.</p>'+
  '<input id="pdvDivergenceNote" type="text" placeholder="Motivo (ex.: desconto autorizado pelo Carlos)" style="width:100%;margin:8px 0">'+
  '<button class="btn full" id="pdvAcceptDivergence" type="button">Baixar com divergência registrada</button></div>';
}
function nubankForm(p,state){
 const pay=state.payment,pending=pay&&!['PAID','CANCELLED'].includes(String(pay.status||'').toUpperCase());
 const channels=pay?.metadata?.channels||['whatsapp','app'];
 return '<div class="card"><h3>'+(pending?'Link enviado — reenviar ou corrigir':'1 · Cole o link do Nubank')+'</h3>'+
  '<input id="pdvLink" type="url" inputmode="url" placeholder="Cole aqui o link gerado no app do Nubank" value="'+esc(pay?.metadata?.checkoutUrl||'')+'" style="width:100%;margin:8px 0">'+
  '<label class="sub">Parcelas combinadas com o cliente</label>'+
  '<select id="pdvInstallments" style="width:100%;margin:6px 0 10px">'+Array.from({length:12},(_,i)=>'<option value="'+(i+1)+'"'+(Number(pay?.installments||1)===i+1?' selected':'')+'>'+(i+1)+'x</option>').join('')+'</select>'+
  '<label style="display:block;margin:6px 0"><input type="checkbox" id="pdvChannelWhatsapp" '+(channels.includes('whatsapp')?'checked':'')+'> Enviar pelo WhatsApp</label>'+
  '<label style="display:block;margin:6px 0"><input type="checkbox" id="pdvChannelApp" '+(channels.includes('app')?'checked':'')+'> Enviar para o app do cliente</label>'+
  '<button class="btn primary full" id="pdvSend" type="button">'+(pending?'Atualizar link e reenviar':'Enviar para pagamento')+'</button>'+
  '<div id="pdvSendActions" style="margin-top:10px"></div></div>';
}
function confirmForm(p,state){
 const pay=state.payment,pending=pay&&!['PAID','CANCELLED'].includes(String(pay.status||'').toUpperCase());
 if(state.kind==='nubank_link'&&!pending)return '';
 return '<div class="card"><h3>'+(state.kind==='cash'?'Confirmar recebimento em dinheiro':'2 · Confirmar recebimento')+'</h3>'+
  '<label class="sub">Valor recebido (R$)</label>'+
  '<input id="pdvReceived" type="text" inputmode="decimal" value="'+amountInputValue(p.amount)+'" style="width:100%;margin:6px 0">'+
  (state.kind==='cash'?'<p id="pdvChange" class="sub"></p>':'')+
  '<button class="btn primary full" id="pdvConfirm" type="button">'+(state.kind==='cash'?'Recebi — baixar comanda':'Confirmar que caiu no Nubank')+'</button>'+
  (pending?'<button class="btn full" id="pdvCancel" type="button" style="margin-top:8px">Cancelar este pagamento manual</button>':'')+
  '</div>';
}
function render(p,state){
 return headerCard(p,state)+
  (state.error?'<div class="card" style="border:2px solid #c62828"><p>'+esc(state.error)+'</p></div>':'')+
  (state.notice?'<div class="card"><p>'+esc(state.notice)+'</p></div>':'')+
  statusCard(p,state)+divergenceCard(state)+
  (state.kind==='nubank_link'?nubankForm(p,state):'')+
  confirmForm(p,state)+
  '<button class="btn full" type="button" onclick="openSheet(\'gatewayRanking\')">← Voltar ao ranking</button>';
}
function refresh(p,state){open('pdvManual');setTimeout(()=>bind(p,state),30)}
function setError(p,state,message){state.error=String(message||'');state.notice='';refresh(p,state)}
async function loadExisting(p,state){
 try{
  const d=await api('/api/manual-payments?commandId='+encodeURIComponent(p.commandId),{method:'GET'});
  const list=(d.payments||[]).filter(x=>x.metadata?.kind===state.kind);
  const other=(d.payments||[]).find(x=>x.metadata?.kind!==state.kind&&!['PAID','CANCELLED'].includes(String(x.status||'').toUpperCase()));
  state.payment=list[0]||null;state.loaded=true;
  if(other)state.error='Já existe um '+(other.metadata?.label||'pagamento manual')+' aguardando confirmação nesta comanda. Confirme ou cancele ele antes.';
  if(state.payment?.metadata?.amountDivergence&&String(state.payment.status).toUpperCase()!=='PAID')state.divergence=state.payment.metadata.amountDivergence;
  refresh(p,state);
 }catch(error){state.loaded=true;setError(p,state,'Não foi possível consultar o pagamento manual desta comanda: '+String(error?.message||error))}
}
function checkoutMessage(p,link){
 const first=String(p.client?.name||'').trim().split(/\s+/)[0];
 return (first?'Olá, '+first+'! ':'Olá! ')+'Aqui é do ED & DU | Terapia da Beleza. Sua comanda ficou em '+money(p.amount)+'. Para pagar pelo Nubank, é só abrir este link: '+link+' — qualquer dúvida, chama a gente por aqui.';
}
function sendActions(p,state,link,channels){
 const box=document.getElementById('pdvSendActions');if(!box)return;
 const digits=whatsappDigits(p.client?.phone);
 let html='';
 if(channels.includes('app'))html+='<p class="sub">✅ Link disponível no app do cliente (Pagamentos).</p>';
 if(channels.includes('whatsapp')){
  html+=digits
   ?'<a class="btn primary full" style="display:block;text-align:center;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/'+digits+'?text='+encodeURIComponent(checkoutMessage(p,link))+'">Abrir WhatsApp do cliente com a mensagem pronta</a>'
   :'<p class="sub">⚠️ Cliente sem WhatsApp válido no cadastro. Copie a mensagem e envie manualmente:</p><textarea readonly style="width:100%;min-height:90px">'+esc(checkoutMessage(p,link))+'</textarea>';
 }
 box.innerHTML=html;
}
async function ensurePayment(p,state){
 if(state.payment&&!['PAID','CANCELLED'].includes(String(state.payment.status||'').toUpperCase()))return state.payment;
 const body={action:'create',commandId:p.commandId,kind:state.kind,amount:p.amount};
 if(state.kind==='nubank_link'){
  body.checkoutUrl=document.getElementById('pdvLink')?.value||'';
  body.installments=Number(document.getElementById('pdvInstallments')?.value||1);
  body.channels=[];
  if(document.getElementById('pdvChannelWhatsapp')?.checked)body.channels.push('whatsapp');
  if(document.getElementById('pdvChannelApp')?.checked)body.channels.push('app');
 }
 const d=await api('/api/manual-payments',{method:'POST',body:JSON.stringify(body)});
 state.payment=d.payment;
 const localCommand=window.state?.commands?.find(x=>x.id===p.commandId);
 if(localCommand){localCommand.status='payment_pending';localCommand.payment_link=d.checkoutUrl||null;localCommand.payment_gateway=d.payment?.gateway||localCommand.payment_gateway;}
 return d.payment;
}
async function doConfirm(p,state,acceptDivergence){
 const received=parseAmount(document.getElementById('pdvReceived')?.value);
 if(!Number.isFinite(received)||received<0){setError(p,state,'Informe o valor recebido para confirmar.');return}
 try{
  await ensurePayment(p,state);
  const note=document.getElementById('pdvDivergenceNote')?.value||'';
  const d=await api('/api/manual-payments',{method:'POST',body:JSON.stringify({action:'confirm',paymentId:state.payment.id,receivedAmount:received,acceptDivergence:!!acceptDivergence,note})});
  state.payment=d.payment;state.error='';
  if(d.settled){
   state.divergence=null;
   state.notice='Pagamento confirmado e comanda baixada.'+(Number(d.changeAmount)>0?' Troco: '+money(d.changeAmount)+'.':'');
   const localCommand=window.state?.commands?.find(x=>x.id===p.commandId);
   if(localCommand)localCommand.status='paid';
   try{await window.EDDU_NEON_SYNC?.();}catch(syncError){console.error('[EDDU] pdv manual post-confirm sync failed',syncError);}
   toast('Pagamento manual confirmado. Comanda baixada.');
  }else{
   state.divergence=d.divergence||null;
   state.notice='';
   toast('Divergência registrada. A comanda não foi baixada.');
  }
  refresh(p,state);
 }catch(error){setError(p,state,String(error?.message||error))}
}
function bind(p,state){
 const changeEl=document.getElementById('pdvChange'),receivedEl=document.getElementById('pdvReceived');
 const updateChange=()=>{
  if(!changeEl||!receivedEl)return;
  const received=parseAmount(receivedEl.value);
  if(!Number.isFinite(received)){changeEl.textContent='Informe o valor entregue pelo cliente.';return}
  const diff=Math.round(received*100)-Math.round(Number(p.amount)*100);
  changeEl.textContent=diff>1?'Troco: '+money(diff/100):diff>=-1?'Valor exato, sem troco.':'Faltam '+money(-diff/100)+' — confirmar assim registra divergência e não baixa a comanda.';
 };
 receivedEl?.addEventListener('input',updateChange);updateChange();
 document.getElementById('pdvSend')?.addEventListener('click',async()=>{
  try{
   const link=document.getElementById('pdvLink')?.value||'';
   const channels=[];
   if(document.getElementById('pdvChannelWhatsapp')?.checked)channels.push('whatsapp');
   if(document.getElementById('pdvChannelApp')?.checked)channels.push('app');
   // Reenvio/correção de link passa pelo create, que atualiza o pendente.
   const d=await api('/api/manual-payments',{method:'POST',body:JSON.stringify({action:'create',commandId:p.commandId,kind:'nubank_link',amount:p.amount,checkoutUrl:link,installments:Number(document.getElementById('pdvInstallments')?.value||1),channels})});
   state.payment=d.payment;state.error='';state.notice='Link registrado. Comanda aguardando confirmação manual.';
   const localCommand=window.state?.commands?.find(x=>x.id===p.commandId);
   if(localCommand){localCommand.status='payment_pending';localCommand.payment_link=d.checkoutUrl||null;}
   refresh(p,state);
   setTimeout(()=>sendActions(p,state,d.checkoutUrl||link,channels),60);
   toast('Link do Nubank registrado para o cliente.');
  }catch(error){setError(p,state,String(error?.message||error))}
 });
 document.getElementById('pdvConfirm')?.addEventListener('click',()=>doConfirm(p,state,false));
 document.getElementById('pdvAcceptDivergence')?.addEventListener('click',()=>doConfirm(p,state,true));
 document.getElementById('pdvCancel')?.addEventListener('click',async()=>{
  try{
   const d=await api('/api/manual-payments',{method:'POST',body:JSON.stringify({action:'cancel',paymentId:state.payment.id})});
   state.payment=d.payment;state.divergence=null;state.error='';state.notice='Pagamento manual cancelado. A comanda voltou a aguardar pagamento.';
   const localCommand=window.state?.commands?.find(x=>x.id===p.commandId);
   if(localCommand){localCommand.status='awaiting_payment';localCommand.payment_link=null;}
   refresh(p,state);
  }catch(error){setError(p,state,String(error?.message||error))}
 });
}
window.EDDU_PDV_MANUAL_READY=true;
})();
