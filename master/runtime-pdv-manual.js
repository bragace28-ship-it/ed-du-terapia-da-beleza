/* Cobrança manual — SÓ PagBank maquininha física, Nubank link/Tap,
   PicPay link/Tap e dinheiro. Nada além.
   Decisão do Carlos (15/12/2026): cansou dos gateways; a cobrança é só
   nesses três bancos, no fluxo manual: escolher o banco abre o app dele
   (Android: intent pelo pacote; iPhone/outros: instrução clara, sem deep
   link inventado), o profissional gera/copia o link lá, volta e cola aqui,
   o ED & DU envia ao cliente (WhatsApp e/ou app do cliente) e a confirmação
   é manual, registrada com quem confirmou, quando e cobrado × recebido.
   Dinheiro continua no balcão, com troco calculado. Divergência nunca
   baixa sozinha: fica registrada e a tela mostra o que aconteceu. */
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
 if(d.startsWith('0')&&(d.length===11||d.length===12))d=d.slice(1);
 if(d.length===10||d.length===11)d='55'+d;
 if(!(d.length===12||d.length===13)||!d.startsWith('55'))return '';
 const ddd=Number(d.slice(2,4)),sub=d.slice(4);
 return ddd>=11&&ddd<=99&&((sub.length===9&&sub[0]==='9')||sub.length===8)?d:'';
}
function phoneOfRow(row){for(const k of ['phone','whatsapp','telefone','celular','mobile','client_phone','clientPhone','whatsapp_phone']) {const d=whatsappDigits(row?.[k]);if(d)return d}return ''}
function normName(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ')}
function clientWhatsappDigits(p){
 const direct=[p?.client,p?.command].map(phoneOfRow).find(Boolean);if(direct)return direct;
 const lists=[window.data?.clients,window.state?.clients,window.clients].filter(Array.isArray);
 const rows=lists.flat();const id=p?.client?.id||p?.command?.client_id||p?.command?.clientId;
 const byId=rows.find(x=>id&&x.id===id&&phoneOfRow(x));if(byId)return phoneOfRow(byId);
 const name=normName(p?.client?.name||p?.command?.client_name||p?.command?.clientName||(typeof p?.command?.client==='string'?p.command.client:''));
 if(!name)return '';
 const exact=rows.find(x=>normName(x.name||x.nome)===name&&phoneOfRow(x));if(exact)return phoneOfRow(exact);
 // Duplicada agenda só primeiro nome × ficha completa: mesmo primeiro nome e um nome contido no outro, só aceita se houver um único telefone válido.
 const candidates=[...new Set(rows.filter(x=>{const n=normName(x.name||x.nome);return phoneOfRow(x)&&n&&(n===name||n.startsWith(name+' ')||name.startsWith(n+' '))}).map(phoneOfRow))];
 return candidates.length===1?candidates[0]:'';
}
const BANKS={
 pagbank_maquininha:{bank:'PagBank',bankKey:'pagbank',mode:'presential',label:'PagBank — maquininha física',androidPackage:null,knownHosts:[],instruction:'Cobre na maquininha física do PagBank com o valor da comanda (Pix ou cartão, nas parcelas combinadas). Quando aprovar na maquininha, confirme o recebimento abaixo.'},
 nubank_link:{bank:'Nubank',bankKey:'nubank',mode:'link',label:'Nubank — link de pagamento',androidPackage:'com.nu.production',knownHosts:['nubank.com.br','nu.com.br'],instruction:'No app do Nubank, abra a área de cobrança/link de pagamento, gere o link com o valor da comanda, copie o link e volte para cá para colar. Pix pelo Nubank é 0% de taxa.'},
 nubank_tap:{bank:'Nubank',bankKey:'nubank',mode:'presential',label:'Nubank — Tap (aproximação)',androidPackage:'com.nu.production',knownHosts:[],instruction:'Abra o Tap/NuTap dentro do app do Nubank, digite o valor da comanda e peça para a cliente aproximar o cartão ou celular. Quando aprovar, confirme o recebimento abaixo.'},
 picpay_link:{bank:'PicPay',bankKey:'picpay',mode:'link',label:'PicPay — link de pagamento',androidPackage:'com.picpay',knownHosts:['picpay.com','picpay.me'],instruction:'No app do PicPay, abra a área de cobrança/link de pagamento, gere o link com o valor da comanda, copie o link e volte para cá para colar.'},
 picpay_tap:{bank:'PicPay',bankKey:'picpay',mode:'presential',label:'PicPay — Tap (aproximação)',androidPackage:'com.picpay',knownHosts:[],instruction:'Abra o Tap dentro do app do PicPay, digite o valor da comanda e peça para a cliente aproximar o cartão ou celular. Quando aprovar, confirme o recebimento abaixo.'},
 cash:{bank:null,bankKey:null,mode:'cash',label:'PDV dinheiro',androidPackage:null,knownHosts:[],instruction:''},
 pagbank_link:{bank:'PagBank',bankKey:'pagbank',mode:'link',label:'PagBank (link manual)',androidPackage:'br.com.uol.ps.myaccount',knownHosts:['pagbank.com.br','pagseguro.com.br','pagseguro.uol.com.br'],instruction:'No app do PagBank, abra a área de vendas/cobranças, gere um link de pagamento com o valor da comanda, copie o link e volte para cá para colar.'}
};
const LABELS=Object.fromEntries(Object.entries(BANKS).map(([k,v])=>[k,v.label]));
function isLinkKind(kind){return BANKS[kind]?.mode==='link'}
function isPresentialKind(kind){return BANKS[kind]?.mode==='presential'}
function bankAppOpenUrl(kind,userAgent){
 const spec=BANKS[kind];
 if(!spec||!spec.androidPackage)return '';
 if(!/android/i.test(String(userAgent??'')))return '';
 return 'intent:#Intent;package='+spec.androidPackage+';action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end';
}
function validateLinkClient(raw,kind){
 const spec=BANKS[kind],bankName=spec?.bank||'banco';
 const value=String(raw??'').trim();
 if(!value)return {ok:false,error:'Cole o link de pagamento gerado no app do '+bankName+'.'};
 let url;try{url=new URL(value)}catch(_){return {ok:false,error:'O texto colado não é um link válido. Gere o link no app do '+bankName+' e cole aqui.'}}
 if(url.protocol!=='https:')return {ok:false,error:'O link precisa começar com https://. Confira o link gerado no '+bankName+'.'};
 if(url.username||url.password)return {ok:false,error:'Link com usuário/senha embutidos não é aceito.'};
 const host=url.hostname.toLowerCase();
 const matches=hosts=>hosts.some(h=>host===h||host.endsWith('.'+h));
 for(const [otherKind,other] of Object.entries(BANKS)){
  if(otherKind!==kind&&other.knownHosts.length&&matches(other.knownHosts))
   return {ok:false,error:'Esse link é do '+other.bank+', mas você escolheu cobrar pelo '+bankName+'. Cole o link gerado no app do '+bankName+' ou volte e escolha o '+other.bank+'.'};
 }
 if(spec&&spec.knownHosts.length&&!matches(spec.knownHosts))
  return {ok:true,url:url.toString(),warning:'O endereço do link ('+host+') não é um domínio conhecido do '+bankName+'. Confira se o link foi gerado no app do '+bankName+' antes de enviar ao cliente.'};
 return {ok:true,url:url.toString()};
}
function methodLabelOf(state){
 if(state.kind==='cash')return 'Dinheiro';
 if(state.method!=='card')return 'Pix';
 const n=Number(state.installments||1);
 // Link (Nubank/PicPay): Carlos escolhe o TETO — cliente decide 1x..Nx.
 return isLinkKind(state.kind)?('Cartão de crédito em até '+n+'x'):('Cartão de crédito em '+n+'x');
}

window.__edduOpenPdvManual=function(kind,opts){
 const p=window.__edduPendingPayment||{};
 if(!p.commandId){toast('Abra a comanda e escolha Enviar para pagamento antes de cobrar pelo banco.');return false}
 const safeKind=BANKS[kind]?kind:'nubank_link';
 const o=opts&&typeof opts==='object'?opts:{};
 const state={kind:safeKind,method:o.method||p.method||'pix',installments:Number(o.installments||p.installments||1),rate:o.rate||p.rate||null,channel:o.channel||p.channel||'ambos',payment:null,loaded:false,error:'',notice:'',warning:'',divergence:null};
 if(state.method!=='card')state.installments=1;
 window.__edduPdvManualState=state;
 window.views=window.views||{};
 window.views.pdvManual=function(){return render(p,state)};
 open('pdvManual');
 setTimeout(()=>{bind(p,state);loadExisting(p,state)},30);
 return true;
};

function headerCard(p,state){
 const spec=BANKS[state.kind],rate=state.rate;
 const feeRow=state.kind==='cash'
  ?'<div class="row"><span>Taxa</span><b>'+money(0)+'</b></div>'
  :rate&&rate.fee_known
   ?'<div class="row"><span>Taxa estimada ('+esc(spec.bank)+')</span><b>'+Number(rate.fee_percent).toFixed(2).replace('.',',')+'% · líquido '+money(rate.net_amount)+(rate.rate_status==='pendente'?' · taxa pendente de validação':'')+'</b></div>'
   :'<div class="row"><span>Taxa</span><b>pendente de validação no cadastro</b></div>';
 const pixZero=(state.kind==='nubank_link'||state.kind==='nubank_tap')&&state.method!=='card'
  ?'<p class="sub" style="border:2px solid #c9a227;border-radius:10px;padding:8px 10px"><b>Pix Nubank 0% de taxa</b> — o valor inteiro é do salão.</p>':'';
 return '<h2>'+esc(LABELS[state.kind])+'</h2>'+
  '<p class="sub">'+(isLinkKind(state.kind)
   ?'Cobrança manual pelo '+esc(spec.bank)+', sem gateway automático: abra o app do banco, gere o link de pagamento, volte e cole aqui. O ED & DU envia ao cliente (WhatsApp e/ou área do cliente) e você confirma na mão quando o valor cair.'
   :isPresentialKind(state.kind)?'Cobrança presencial pelo '+esc(spec.bank)+' ('+(state.kind==='pagbank_maquininha'?'maquininha física':'Tap por aproximação')+'), sem link: cobre a cliente na hora e confirme o recebimento abaixo.'
   :'Pagamento em espécie no balcão, com confirmação manual registrada. Sem taxa.')+'</p>'+pixZero+
  '<div class="card"><div class="row"><span>Comanda</span><b>'+esc(String(p.commandId).slice(0,8))+'</b></div>'+
  '<div class="row"><span>Cliente</span><b>'+esc(p.client?.name||'Cliente')+'</b></div>'+
  '<div class="row"><span>Total cobrado</span><b>'+money(p.amount)+'</b></div>'+
  '<div class="row"><span>Forma</span><b>'+esc(methodLabelOf(state))+'</b></div>'+feeRow+
  '</div>';
}
function openBankCard(p,state){
 if(isPresentialKind(state.kind)){
  const spec=BANKS[state.kind];
  const ua=(typeof navigator!=='undefined'&&navigator.userAgent)||'';
  const intentUrl=bankAppOpenUrl(state.kind,ua);
  return '<div class="card" style="border:2px solid #c9a227"><h3>1 · Cobre a cliente agora</h3>'+
   '<p class="sub">'+esc(spec.instruction)+'</p>'+
   '<p class="sub">Valor para cobrar: <b>'+money(p.amount)+'</b> · '+esc(methodLabelOf(state))+'</p>'+
   (intentUrl?'<a class="btn primary full" style="display:block;text-align:center;text-decoration:none" href="'+esc(intentUrl)+'">Abrir o app do '+esc(spec.bank)+'</a>':'')+
   '<button class="btn full" type="button" id="pdvCopyAmount">Copiar o valor ('+money(p.amount)+')</button></div>';
 }
 if(!isLinkKind(state.kind))return '';
 const spec=BANKS[state.kind];
 const ua=(typeof navigator!=='undefined'&&navigator.userAgent)||'';
 const intentUrl=bankAppOpenUrl(state.kind,ua);
 return '<div class="card" style="border:2px solid #c9a227"><h3>1 · Gere o link no app do '+esc(spec.bank)+'</h3>'+
  '<p class="sub">'+esc(spec.instruction)+'</p>'+
  '<p class="sub">Valor para gerar no banco: <b>'+money(p.amount)+'</b> · '+esc(methodLabelOf(state))+'</p>'+
  (intentUrl
   ?'<a class="btn primary full" style="display:block;text-align:center;text-decoration:none" href="'+esc(intentUrl)+'">Abrir o app do '+esc(spec.bank)+'</a><p class="sub">Se o app não abrir, abra o '+esc(spec.bank)+' manualmente na tela inicial do celular, gere o link e volte para esta tela — a comanda continua aberta aqui.</p>'
   :'<p class="sub"><b>Abra o app do '+esc(spec.bank)+' manualmente</b> na tela inicial do celular (neste aparelho não dá para abrir o banco direto daqui), gere o link e volte para esta tela — a comanda continua aberta aqui.</p>')+
  '<button class="btn full" type="button" id="pdvCopyAmount">Copiar o valor ('+money(p.amount)+')</button></div>';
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
  '<p class="sub">'+(isLinkKind(state.kind)?'O link já foi registrado para esta comanda. Quando o cliente pagar e o valor cair no '+(BANKS[state.kind].bank||'banco')+', confirme abaixo com o valor recebido.':state.kind==='cash'?'Confirme abaixo o valor recebido em espécie.':'Cobrança presencial registrada. Confirme abaixo o valor aprovado.')+'</p>'+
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
function bankForm(p,state){
 const spec=BANKS[state.kind];
 const pay=state.payment,pending=pay&&!['PAID','CANCELLED'].includes(String(pay.status||'').toUpperCase());
 const channels=pay?.metadata?.channels||(state.channel==='whatsapp'?['whatsapp']:state.channel==='app'?['app']:['whatsapp','app']);
 const installments=Number(pay?.installments||state.installments||1);
 return '<div class="card"><h3>'+(pending?'Link enviado — reenviar ou corrigir':'2 · Cole o link do '+esc(spec.bank))+'</h3>'+
  '<input id="pdvLink" type="url" inputmode="url" placeholder="Cole aqui o link gerado no app do '+esc(spec.bank)+'" value="'+esc(pay?.metadata?.checkoutUrl||'')+'" style="width:100%;margin:8px 0">'+
  (state.method==='card'
   ? '<label class="sub">Cliente pode pagar em até quantas parcelas?</label><select id="pdvInstallments" style="width:100%;margin:6px 0 10px">'+Array.from({length:12},(_,i)=>'<option value="'+(i+1)+'"'+(installments===i+1?' selected':'')+'>'+(i===0?'1x (à vista)':'Até '+(i+1)+'x')+'</option>').join('')+'</select><p class="sub">Gere o link no banco com o mesmo teto: a cliente escolhe de 1x até esse número. A taxa estimada usa o teto escolhido.</p>'
   :'<input type="hidden" id="pdvInstallments" value="1">')+
  '<label style="display:block;margin:6px 0"><input type="checkbox" id="pdvChannelWhatsapp" '+(channels.includes('whatsapp')?'checked':'')+'> Enviar pelo WhatsApp</label>'+
  '<label style="display:block;margin:6px 0"><input type="checkbox" id="pdvChannelApp" '+(channels.includes('app')?'checked':'')+'> Enviar para o app do cliente</label>'+
   '<button class="btn primary full" id="pdvSend" data-pdv-action="send-link" type="button">'+(pending?'Atualizar link e reenviar ao cliente':'Enviar link ao cliente')+'</button>'+
  '<div id="pdvSendActions" style="margin-top:10px"></div></div>';
}
function confirmForm(p,state){
 const pay=state.payment,pending=pay&&!['PAID','CANCELLED'].includes(String(pay.status||'').toUpperCase());
 if(isLinkKind(state.kind)&&!pending)return '';
 return  '<div class="card"><h3>'+(state.kind==='cash'?'Confirmar recebimento em dinheiro':isPresentialKind(state.kind)?'2 · Confirmar recebimento':'3 · Confirmar recebimento')+'</h3>'+
  '<label class="sub">Valor recebido (R$)</label>'+
  '<input id="pdvReceived" type="text" inputmode="decimal" value="'+amountInputValue(p.amount)+'" style="width:100%;margin:6px 0">'+
  (state.kind==='cash'?'<p id="pdvChange" class="sub"></p>':'')+
  '<button class="btn primary full" id="pdvConfirm" type="button">'+(state.kind==='cash'?'Recebi — baixar comanda':isPresentialKind(state.kind)?'Aprovou — baixar comanda':'Confirmar que caiu no '+(BANKS[state.kind].bank||'banco'))+'</button>'+
  (pending?'<button class="btn full" id="pdvCancel" type="button" style="margin-top:8px">Cancelar este pagamento manual</button>':'')+
  '</div>';
}
function render(p,state){
 return headerCard(p,state)+
  (state.error?'<div class="card" style="border:2px solid #c62828"><p>'+esc(state.error)+'</p></div>':'')+
  (state.notice?'<div class="card"><p>'+esc(state.notice)+'</p></div>':'')+
  (state.warning?'<div class="card" style="border:2px solid #c9a227"><p>'+esc(state.warning)+'</p></div>':'')+
  statusCard(p,state)+divergenceCard(state)+openBankCard(p,state)+
  (isLinkKind(state.kind)?bankForm(p,state):'')+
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
  if(state.payment){state.method=state.payment.metadata?.chargeMethod||state.method;state.installments=Number(state.payment.installments||state.installments||1);state.warning=state.payment.metadata?.linkWarning||'';}
  if(other)state.error='Já existe um '+(other.metadata?.label||'pagamento manual')+' aguardando confirmação nesta comanda. Confirme ou cancele ele antes.';
  if(state.payment?.metadata?.amountDivergence&&String(state.payment.status).toUpperCase()!=='PAID')state.divergence=state.payment.metadata.amountDivergence;
  refresh(p,state);
 }catch(error){state.loaded=true;setError(p,state,'Não foi possível consultar o pagamento manual desta comanda: '+String(error?.message||error))}
}
function checkoutMessage(p,link,state){
 const first=String(p.client?.name||'').trim().split(/\s+/)[0];
 const bank=(state&&BANKS[state.kind]?.bank)||'Nubank';
 const method=state?methodLabelOf(state):'';
 return (first?'Olá, '+first+'! ':'Olá! ')+'Aqui é do ED & DU | Terapia da Beleza. Sua comanda ficou em '+money(p.amount)+(method?' ('+method+')':'')+'. Para pagar pelo '+bank+', é só abrir este link: '+link+' — qualquer dúvida, chama a gente por aqui.';
}
function sendActions(p,state,link,channels,delivery){
 const box=document.getElementById('pdvSendActions');if(!box)return;
 const digits=clientWhatsappDigits(p);
 let html='';
 // Área da cliente nasce na ficha: sem login vinculado o link fica
 // guardado na área dela (pendente de ativação) e aparece quando ela
 // entrar — não é erro. WhatsApp segue como canal imediato.
 if(channels.includes('app')){
  if(delivery&&(delivery.appDelivery==='pending_activation'||delivery.clientAppStatus==='pending_activation'||delivery.clientHasAppAccount===false))html+='<p class="sub">✅ Link guardado na área da cliente — <b>pendente de ativação</b>. Quando ela baixar o app e entrar, o link estará lá. Por agora, envie pelo WhatsApp abaixo.</p>';
  else if(delivery&&delivery.notifiedApp)html+='<p class="sub">✅ Link enviado para o app do cliente (Pagamentos) — notificação registrada.</p>';
  else html+='<p class="sub">⚠️ Não foi possível confirmar a entrega no app do cliente. Confira pelo WhatsApp abaixo para não deixar a cliente sem o link.</p>';
 }
 if(channels.includes('whatsapp')){
  html+=digits
   ?'<a class="btn primary full" style="display:block;text-align:center;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/'+digits+'?text='+encodeURIComponent(checkoutMessage(p,link,state))+'">Abrir WhatsApp do cliente com a mensagem pronta</a>'
   :'<p class="sub">⚠️ Cliente sem WhatsApp válido no cadastro. Copie a mensagem e envie manualmente:</p><textarea readonly style="width:100%;min-height:90px">'+esc(checkoutMessage(p,link,state))+'</textarea>';
 }
 box.innerHTML=html;
}
async function ensurePayment(p,state){
 if(state.payment&&!['PAID','CANCELLED'].includes(String(state.payment.status||'').toUpperCase()))return state.payment;
 const body={action:'create',commandId:p.commandId,kind:state.kind,amount:p.amount,method:state.method};
 if(isLinkKind(state.kind)){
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
 document.getElementById('pdvCopyAmount')?.addEventListener('click',async()=>{
  const value=(Number(p.amount)||0).toFixed(2).replace('.',',');
  try{await navigator.clipboard.writeText(value);toast('Valor copiado: '+money(p.amount)+'. Cole no app do banco.')}
  catch(_){toast('Não foi possível copiar. Valor da comanda: '+money(p.amount)+'.')}
 });
 const changeEl=document.getElementById('pdvChange'),receivedEl=document.getElementById('pdvReceived');
 const updateChange=()=>{
  if(!changeEl||!receivedEl)return;
  const received=parseAmount(receivedEl.value);
  if(!Number.isFinite(received)){changeEl.textContent='Informe o valor entregue pelo cliente.';return}
  const diff=Math.round(received*100)-Math.round(Number(p.amount)*100);
  changeEl.textContent=diff>1?'Troco: '+money(diff/100):diff>=-1?'Valor exato, sem troco.':'Faltam '+money(-diff/100)+' — confirmar assim registra divergência e não baixa a comanda.';
 };
 receivedEl?.addEventListener('input',updateChange);updateChange();
 document.getElementById('pdvInstallments')?.addEventListener('change',e=>{state.installments=Number(e.target.value||1)});
 document.getElementById('pdvSend')?.addEventListener('click',async()=>{
  try{
   const link=document.getElementById('pdvLink')?.value||'';
   const check=validateLinkClient(link,state.kind);
   if(!check.ok){setError(p,state,check.error);return}
   state.warning=check.warning||'';
   const channels=[];
   if(document.getElementById('pdvChannelWhatsapp')?.checked)channels.push('whatsapp');
   if(document.getElementById('pdvChannelApp')?.checked)channels.push('app');
   // Reenvio/correção de link passa pelo create, que atualiza o pendente.
   state.installments=Number(document.getElementById('pdvInstallments')?.value||1);const d=await api('/api/manual-payments',{method:'POST',body:JSON.stringify({action:'create',commandId:p.commandId,kind:state.kind,amount:p.amount,method:state.method,checkoutUrl:check.url,installments:state.installments,installmentsMode:'max',channels})});
   state.payment=d.payment;state.error='';state.notice='Link do '+(BANKS[state.kind].bank||'banco')+' registrado. Comanda aguardando confirmação manual.'+(channels.includes('app')&&d.appDelivery==='pending_activation'?' Link guardado na área da cliente, pendente de ativação — aparece quando ela entrar no app.':'');state.warning=d.linkWarning||state.warning||'';
   const localCommand=window.state?.commands?.find(x=>x.id===p.commandId);
   if(localCommand){localCommand.status='payment_pending';localCommand.payment_link=d.checkoutUrl||null;}
   refresh(p,state);
   setTimeout(()=>sendActions(p,state,d.checkoutUrl||check.url,channels,{notifiedApp:d.notifiedApp===true,clientHasAppAccount:d.clientHasAppAccount,clientAppStatus:d.clientAppStatus,appDelivery:d.appDelivery}),60);
   toast('Link do '+(BANKS[state.kind].bank||'banco')+' registrado para o cliente.');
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
window.__edduManualBankHelpers={BANKS,LABELS,isLinkKind,isPresentialKind,bankAppOpenUrl,validateLinkClient,methodLabelOf,checkoutMessage};
window.EDDU_PDV_MANUAL_READY=true;
})();
