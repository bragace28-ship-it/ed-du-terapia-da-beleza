/* Lançamento rápido — 1 tela, 1 toque (Carlos 22/12/2026: fluxo comanda/
   pagamento complicado demais com cliente na cadeira). Nome cria/vincula
   ficha, itens texto+valor, total automático, forma de pagamento e salvar
   paga ou a receber. Sem agenda, sem CPF/e-mail, profissional opcional
   (padrão primeiro cadastrado, só para comissão). Reusa APIs provadas:
   clients, /api/commands, /api/manual-payments create+confirm. */
(function(){
'use strict';
var esc=function(v){return String(v==null?'':v).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
var money=function(v){return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0)};
var norm=function(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ')};
function parseAmount(raw){var s=String(raw==null?'':raw).trim().replace(/R\$\s*/i,'').replace(/\s+/g,'');if(!s)return NaN;if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');if(!/^\d+(\.\d{1,2})?$/.test(s))return NaN;return Math.round(Number(s)*100)/100}
var FORMS=[
 {id:'dinheiro',label:'💵 Dinheiro',kind:'cash',method:'cash',paid:true},
 {id:'cartao',label:'💳 Cartão',kind:'pagbank_maquininha',method:'card',paid:true},
 {id:'pix',label:'⚡ Pix',kind:'nubank_tap',method:'pix',paid:true},
 {id:'link',label:'🔗 Link',kind:'nubank_link',method:'card',paid:false},
 {id:'receber',label:'🕐 A receber',kind:null,method:null,paid:false}
];
var state=null;
function fresh(){return{name:'',items:[{desc:'',value:''},{desc:'',value:''}],form:'dinheiro',installments:1,link:'',split:false,splitValue:'',splitForm:'cartao',professionalId:'',busy:false,error:'',done:''}}
async function headers(){
 var result=window.__EDDU_NEON_SESSION_DATA||await (window.EDDU_NEON_GET_SESSION&&window.EDDU_NEON_GET_SESSION());
 var session=result&&result.data&&result.data.session||result&&result.session||result;
 var token=session&&(session.access_token||session.accessToken||session.token);
 if(!token&&window.EDDU_NEON_GET_JWT)token=await window.EDDU_NEON_GET_JWT();
 if(!token)throw new Error('Sessão indisponível. Entre novamente.');
 return{Authorization:'Bearer '+token};
}
async function api(path,body){
 var r=await fetch(path,{method:'POST',credentials:'include',cache:'no-store',headers:Object.assign({Accept:'application/json','Content-Type':'application/json'},await headers()),body:JSON.stringify(body)});
 var d=await r.json().catch(function(){return{}});
 if(!r.ok||!d.ok)throw new Error(d.message||d.error||('Falha ('+r.status+')'));
 return d;
}
function total(){return state.items.reduce(function(n,x){var v=parseAmount(x.value);return n+(isFinite(v)?v:0)},0)}
function render(){
 var el=document.getElementById('edduQuick');if(!el)return;
 var t=total();
 el.innerHTML=
 '<div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">⚡ Lançamento rápido</h2><button type="button" id="qClose" style="border:0;background:#3b1d63;color:#f5d67b;border-radius:50%;width:38px;height:38px;font-size:18px">×</button></div>'+
 '<p style="opacity:.8;margin:6px 0 12px">Nome, serviço, valor, como pagou. Salvar e pronto.</p>'+
 (state.error?'<p style="background:#5b1220;color:#ffd7dd;padding:10px;border-radius:10px">'+esc(state.error)+'</p>':'')+
 (state.done?'<p style="background:#123d24;color:#c9f5d8;padding:10px;border-radius:10px">'+esc(state.done)+'</p>':'')+
 '<label>Cliente<br><input id="qName" value="'+esc(state.name)+'" placeholder="Nome da cliente" autocomplete="off" style="width:100%;padding:13px;border-radius:12px;border:1px solid #7a5aa8;font-size:17px;box-sizing:border-box"></label>'+
 '<div id="qItems" style="margin-top:12px">'+state.items.map(function(x,i){
   return '<div style="display:flex;gap:8px;margin-bottom:8px"><input data-qdesc="'+i+'" value="'+esc(x.desc)+'" placeholder="Serviço" style="flex:2;padding:12px;border-radius:12px;border:1px solid #7a5aa8;font-size:16px;min-width:0"><input data-qval="'+i+'" value="'+esc(x.value)+'" placeholder="0,00" inputmode="decimal" style="flex:1;padding:12px;border-radius:12px;border:1px solid #7a5aa8;font-size:16px;min-width:0;text-align:right"></div>';
 }).join('')+'</div>'+
 '<button type="button" id="qAdd" style="background:none;border:1px dashed #c9a227;color:#f5d67b;border-radius:12px;padding:10px;width:100%">+ outro serviço</button>'+
 '<div style="display:flex;justify-content:space-between;font-size:20px;margin:14px 2px"><span>Total</span><b>'+money(t)+'</b></div>'+
 '<div style="display:flex;flex-wrap:wrap;gap:8px">'+FORMS.map(function(f){
   return '<button type="button" data-qform="'+f.id+'" style="padding:12px 14px;border-radius:999px;font-size:16px;border:2px solid '+(state.form===f.id?'#f5d67b':'#5b3a86')+';background:'+(state.form===f.id?'linear-gradient(135deg,#f5d67b,#c9a227)':'#2a1547')+';color:'+(state.form===f.id?'#2a1547':'#fff')+'">'+f.label+'</button>';
 }).join('')+'</div>'+
 ((state.form==='cartao'||state.form==='link')?'<label style="display:block;margin-top:10px">Parcelas '+(state.form==='link'?'(até)':'')+'<br><select id="qInst" style="padding:12px;border-radius:12px;font-size:16px">'+[1,2,3,4,5,6,7,8,9,10,11,12].map(function(n){return '<option value="'+n+'"'+(state.installments===n?' selected':'')+'>'+(state.form==='link'&&n>1?'até ':'')+n+'x</option>'}).join('')+'</select></label>':'')+
 (state.form==='link'?'<label style="display:block;margin-top:10px">Link do Nubank (cole se já gerou; sem link fica a receber)<br><input id="qLink" value="'+esc(state.link)+'" placeholder="https://…" style="width:100%;padding:12px;border-radius:12px;border:1px solid #7a5aa8;box-sizing:border-box"></label>':'')+
 '<label style="display:flex;gap:8px;align-items:center;margin-top:14px"><input type="checkbox" id="qSplit" '+(state.split?'checked':'')+'> Pagou dividido (2 formas)</label>'+
 (state.split?'<div style="display:flex;gap:8px;margin-top:8px"><input id="qSplitValue" value="'+esc(state.splitValue)+'" placeholder="Valor da 2ª forma" inputmode="decimal" style="flex:1;padding:12px;border-radius:12px;border:1px solid #7a5aa8;min-width:0"><select id="qSplitForm" style="flex:1;padding:12px;border-radius:12px">'+FORMS.filter(function(f){return f.paid}).map(function(f){return '<option value="'+f.id+'"'+(state.splitForm===f.id?' selected':'')+'>'+f.label+'</option>'}).join('')+'</select></div><p style="opacity:.8">A 1ª forma cobre o restante: '+money(Math.max(0,t-(parseAmount(state.splitValue)||0)))+'</p>':'')+
 '<button type="button" id="qSave" '+(state.busy?'disabled':'')+' style="width:100%;margin-top:16px;padding:17px;border:0;border-radius:16px;font-size:18px;font-weight:700;background:linear-gradient(135deg,#f5d67b,#c9a227);color:#2a1547">'+(state.busy?'Salvando…':(FORMS.find(function(f){return f.id===state.form}).paid?'Salvar paga ✓':'Salvar a receber ✓'))+'</button>'+
 '<button type="button" id="qAgain" style="width:100%;margin-top:8px;padding:12px;border-radius:16px;background:none;border:1px solid #5b3a86;color:#fff">Limpar / próximo lançamento</button>';
 bind();
}
function collect(){
 state.name=document.getElementById('qName').value;
 document.querySelectorAll('[data-qdesc]').forEach(function(i){state.items[Number(i.dataset.qdesc)].desc=i.value});
 document.querySelectorAll('[data-qval]').forEach(function(i){state.items[Number(i.dataset.qval)].value=i.value});
 var inst=document.getElementById('qInst');if(inst)state.installments=Number(inst.value);
 var link=document.getElementById('qLink');if(link)state.link=link.value.trim();
 var sv=document.getElementById('qSplitValue');if(sv)state.splitValue=sv.value;
 var sf=document.getElementById('qSplitForm');if(sf)state.splitForm=sf.value;
}
function bind(){
 document.getElementById('qClose').onclick=close;
 document.getElementById('qAdd').onclick=function(){collect();state.items.push({desc:'',value:''});render()};
 document.querySelectorAll('[data-qform]').forEach(function(b){b.onclick=function(){collect();state.form=b.dataset.qform;render()}});
 document.querySelectorAll('[data-qval]').forEach(function(i){i.oninput=function(){collect();var t=total();var el=document.querySelector('#edduQuick b');if(el)el.textContent=money(t)}});
 var sp=document.getElementById('qSplit');if(sp)sp.onchange=function(){collect();state.split=sp.checked;render()};
 document.getElementById('qAgain').onclick=function(){state=fresh();render()};
 document.getElementById('qSave').onclick=save;
}
async function payPart(commandId,formId,amount,partial){
 var f=FORMS.find(function(x){return x.id===formId});
 var body={action:'create',commandId:commandId,kind:f.kind,amount:amount,method:f.method,partial:!!partial};
 if(f.method==='card')body.installments=state.installments;
 var created=await api('/api/manual-payments',body);
 if(f.paid)await api('/api/manual-payments',{action:'confirm',paymentId:created.payment.id,receivedAmount:amount});
 return created;
}
async function save(){
 collect();state.error='';state.done='';
 var name=state.name.trim();
 var items=state.items.map(function(x){return{desc:x.desc.trim(),value:parseAmount(x.value)}}).filter(function(x){return x.desc||isFinite(x.value)});
 if(!name){state.error='Escreva o nome da cliente.';render();return}
 if(!items.length||items.some(function(x){return !x.desc||!isFinite(x.value)||x.value<=0})){state.error='Cada serviço precisa de nome e valor maior que zero.';render();return}
 var t=Math.round(items.reduce(function(n,x){return n+x.value},0)*100)/100;
 var splitValue=state.split?parseAmount(state.splitValue):0;
 if(state.split&&(!isFinite(splitValue)||splitValue<=0||splitValue>=t)){state.error='Valor da 2ª forma precisa ser menor que o total.';render();return}
 state.busy=true;render();
 try{
  var db=window.EDDU_NEON_API;
  if(!db)throw new Error('Neon indisponível agora — nada foi gravado.');
  var clients=await db.get('clients',{limit:500});
  var client=(clients||[]).find(function(c){return norm(c.name)===norm(name)});
  if(!client){
   var first=norm(name).split(' ')[0];
   var cands=(clients||[]).filter(function(c){return norm(c.name).split(' ')[0]===first});
   if(cands.length===1&&norm(cands[0].name).indexOf(norm(name))===0)client=cands[0];
  }
  if(!client)client=await db.insert('clients',{name:name,active:true});
  var pros=await db.get('professionals',{limit:50});
  var pro=(pros||[]).find(function(p){return norm(p.name)==='edu'})||(pros||[])[0];
  if(!pro)throw new Error('Nenhum profissional cadastrado para vincular a comanda.');
  var cmd=await api('/api/commands',{client_id:client.id,professional_id:pro.id,appointment_id:null,subtotal:t,discount:0,total:t,
   items:items.map(function(x){return{item_type:'service',service_id:null,product_id:null,description:x.desc,quantity:1,unit_price:x.value,total:x.value,unit_cost:0,commission_percent:0}})});
  var commandId=cmd.command.id;
  var form=FORMS.find(function(f){return f.id===state.form});
  if(form.id==='link'&&state.link){
   await api('/api/manual-payments',{action:'create',commandId:commandId,kind:'nubank_link',amount:t,method:'card',installments:state.installments,checkoutUrl:state.link,channels:['app']});
   state.done='✓ '+name+' — '+money(t)+' a receber pelo link. Comanda aberta.';
  }else if(form.paid){
   if(state.split){
    await payPart(commandId,state.form,Math.round((t-splitValue)*100)/100,true);
    await payPart(commandId,state.splitForm,splitValue,true);
   }else await payPart(commandId,state.form,t,false);
   state.done='✓ '+name+' — '+money(t)+' paga e baixada.';
  }else{
   state.done='✓ '+name+' — '+money(t)+' salva a receber. Comanda aberta.';
  }
  try{await window.EDDU_NEON_SYNC&&window.EDDU_NEON_SYNC()}catch(_){}
  var keepDone=state.done;state=fresh();state.done=keepDone;
 }catch(e){state.error='Não salvou: '+String(e&&e.message||e)}
 state.busy=false;render();
}
function open(){
 state=fresh();
 var old=document.getElementById('edduQuickWrap');if(old)old.remove();
 var wrap=document.createElement('div');wrap.id='edduQuickWrap';
 wrap.style.cssText='position:fixed;inset:0;z-index:9999;background:rgba(16,6,32,.72);display:flex;align-items:flex-end;justify-content:center';
 wrap.innerHTML='<div id="edduQuick" style="background:#22103d;color:#fff;width:100%;max-width:560px;max-height:94dvh;overflow:auto;border-radius:24px 24px 0 0;padding:20px;box-sizing:border-box;font-family:inherit"></div>';
 document.body.appendChild(wrap);
 wrap.addEventListener('click',function(e){if(e.target===wrap)close()});
 render();
 setTimeout(function(){var n=document.getElementById('qName');if(n)n.focus()},80);
}
function close(){var w=document.getElementById('edduQuickWrap');if(w)w.remove()}
window.EDDU_LANCAMENTO_RAPIDO=open;
/* Entrada visível: Acesso rápido + topo das Comandas, sem esconder. */
function inject(){
 document.querySelectorAll('.cc-quick').forEach(function(box){
  if(box.querySelector('[data-quick-sale]'))return;
  var b=document.createElement('button');b.type='button';b.dataset.quickSale='1';
  b.innerHTML='⚡<span>Lançamento rápido</span>';
  b.onclick=open;box.insertBefore(b,box.firstChild);
 });
}
new MutationObserver(inject).observe(document.documentElement,{childList:true,subtree:true});
document.addEventListener('DOMContentLoaded',inject);inject();
window.__edduQuickSaleHelpers={parseAmount:parseAmount,FORMS:FORMS};
})();
