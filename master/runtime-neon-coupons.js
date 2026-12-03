/* ED & DU — coupon administration backed by Neon; redemption is enforced by /api/commands. */
(function(){
 'use strict';
 const state=window.__EDDU_COUPONS_UI=window.__EDDU_COUPONS_UI||{loaded:false,loading:false,error:'',saving:false};
 const $=id=>document.getElementById(id);
 const rows=key=>Array.isArray(window.data?.[key])?window.data[key]:[];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const toast=m=>window.toast?.(m);
 async function api(){
  if(window.__EDDU_NEON_READY!==true||!window.EDDU_NEON_API)throw new Error('Conexão autenticada do Neon não está pronta.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();if(!session)throw new Error('Entre novamente para continuar.');
  return window.EDDU_NEON_API;
 }
 async function load(force=false){
  if(state.loading)return;
  if(state.loaded&&!force)return;
  state.loading=true;state.error='';
  try{
   const db=await api();
   await Promise.all([db.get('coupons',{limit:500}),db.get('services',{limit:500}),db.get('clients',{limit:500})]);
   state.loaded=true;
  }catch(e){state.error=String(e?.message||e);state.loaded=false;}
  finally{state.loading=false;}
 }
 function codePool(){
  const used=new Set(rows('coupons').map(x=>String(x.code||'').toUpperCase()));
  const pool=Array.isArray(window.EDDU_COUPON_POOL)?window.EDDU_COUPON_POOL:[];
  const next=pool.find(x=>!used.has(String(x).toUpperCase()));
  if(!next)throw new Error(pool.length?'A base de 5.000 códigos únicos está esgotada.':'A base aprovada de 5.000 códigos não foi carregada.');
  return String(next).toUpperCase();
 }
 function status(c){
  if(c.active!==true)return 'Inativo';
  if(c.expires_at&&new Date(c.expires_at).getTime()<Date.now())return 'Expirado';
  if(c.usage_limit!=null&&Number(c.usage_count||0)>=Number(c.usage_limit))return 'Utilizado';
  return 'Disponível';
 }
 function couponView(){
  const list=rows('coupons').slice().sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const services=rows('services').filter(x=>x.active!==false).slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'pt-BR'));
  const clients=rows('clients').filter(x=>x.active!==false).slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'pt-BR'));
  const active=list.filter(x=>status(x)==='Disponível').length,used=list.filter(x=>status(x)==='Utilizado').length;
  return '<div class="masterFinance"><h2>Cupons de desconto</h2><p class="sub">Base única de 5.000 códigos. Cada cupom é gravado no Neon e tem utilização, validade e vínculo validados no servidor ao salvar a Comanda.</p>'+
   '<div class="metric-grid"><div class="metric"><b>'+list.length+'</b><small>Gerados</small></div><div class="metric good"><b>'+active+'</b><small>Disponíveis</small></div><div class="metric"><b>'+used+'</b><small>Utilizados</small></div><div class="metric"><b>'+Math.max(0,5000-list.length)+'</b><small>Códigos restantes</small></div></div>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<div class="card"><h3>Novo cupom</h3><label>Tipo de benefício<select id="edduCouponType"><option value="percent">Percentual (%)</option><option value="fixed">Valor fixo (R$)</option><option value="service">Serviço gratuito</option></select></label>'+
   '<div id="edduCouponValueWrap"><label>Desconto<input id="edduCouponValue" type="number" min="0.01" step="0.01" placeholder="Ex.: 20"></label></div>'+
   '<div id="edduCouponServiceWrap" style="display:none"><label>Serviço vinculado<select id="edduCouponService"><option value="">Selecione</option>'+services.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join('')+'</select></label></div>'+
   '<label>Cliente vinculado (opcional)<select id="edduCouponClient"><option value="">Uso geral</option>'+clients.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+' · '+esc(c.phone||c.email||'')+'</option>').join('')+'</select></label>'+
   '<label>Validade (opcional)<input id="edduCouponExpiry" type="date"></label>'+
   '<label>Limite de utilizações<input id="edduCouponLimit" type="number" min="1" max="5000" step="1" value="1"></label>'+
   '<div id="edduCouponError" class="sub" role="alert"></div>'+
   '<button type="button" class="btn primary full" data-eddu-coupon-action="create">＋ Gerar e salvar no Neon</button></div>'+
   '<h3>Cupons gerados</h3>'+
   (list.length?list.map(c=>{
    const meta=c.metadata&&typeof c.metadata==='object'?c.metadata:{};
    const benefit=c.type==='percent'?Number(c.value)+'% de desconto':c.type==='fixed'?money(c.value)+' de desconto':'Serviço gratuito';
    const linked=meta.client_name||'Uso geral',expire=c.expires_at?new Date(c.expires_at).toLocaleDateString('pt-BR'):'Sem validade';
    return '<div class="item"><div><b>'+esc(c.code)+'</b><div class="muted">'+esc(benefit)+' · '+esc(linked)+'</div><small>'+esc(status(c))+' · '+Number(c.usage_count||0)+'/'+(c.usage_limit==null?'∞':Number(c.usage_limit))+' uso(s) · '+expire+'</small></div>'+
     '<div style="text-align:right"><button type="button" class="btn" data-eddu-coupon-action="copy" data-code="'+esc(c.code)+'">Copiar</button> <button type="button" class="btn" data-eddu-coupon-action="share" data-code="'+esc(c.code)+'">WhatsApp</button>'+
     (c.active===true?'<button type="button" class="btn" data-eddu-coupon-action="toggle" data-id="'+esc(c.id)+'">Desativar</button>':'<button type="button" class="btn" data-eddu-coupon-action="toggle" data-id="'+esc(c.id)+'">Ativar</button>')+'</div></div>';
   }).join(''):'<div class="card"><p class="sub">Nenhum cupom gravado no Neon ainda.</p></div>')+
   '<button type="button" class="btn full" onclick="openSheet(\'more\')">← Voltar aos módulos</button></div>';
 }
 window.views=window.views||{};
 window.views.coupons=function(){if(!state.loaded&&!state.loading)queueMicrotask(()=>load().then(()=>window.render?.('coupons')));return couponView();};
 window.views.loyaltyCoupon=function(){
  const coupon=window.__EDDU_LAST_REDEEMED_COUPON;
  if(!coupon)return '<div class="masterFinance"><h2>Nenhum cupom gerado</h2><button class="btn full" onclick="closeSheet()">Fechar</button></div>';
  return '<div class="masterFinance"><h2>Seu cupom foi gerado</h2><p class="sub">O resgate foi confirmado no Neon e os pontos foram debitados do saldo.</p><div class="coupon-box"><div class="coupon-code">'+esc(coupon.code)+'</div><p><b>Desconto: '+money(coupon.discount)+'</b></p><button class="btn primary full" type="button" data-eddu-coupon-action="copy" data-code="'+esc(coupon.code)+'">Copiar cupom</button></div><p class="sub">Uso único. O cupom será conferido no servidor no momento de salvar a Comanda.</p><button class="btn full" onclick="closeSheet()">Fechar</button></div>';
 };
 window.createManualCoupon=async function(){
  if(state.saving)return false;state.saving=true;
  const button=document.querySelector('[data-eddu-coupon-action="create"]');if(button)button.disabled=true;
  try{
   const db=await api(),type=$('edduCouponType')?.value||'percent',value=Number($('edduCouponValue')?.value),serviceId=$('edduCouponService')?.value||null,clientId=$('edduCouponClient')?.value||null,expiry=$('edduCouponExpiry')?.value||'',usageLimit=Number($('edduCouponLimit')?.value||1);
   if(type!=='service'&&(!Number.isFinite(value)||value<=0||(type==='percent'&&value>100)))throw new Error('Informe um desconto válido.');
   if(type==='service'&&!serviceId)throw new Error('Selecione o serviço gratuito.');
   if(!Number.isInteger(usageLimit)||usageLimit<1||usageLimit>5000)throw new Error('O limite de uso deve ficar entre 1 e 5.000.');
   let code=codePool();
   const client=clientId?rows('clients').find(x=>x.id===clientId):null;
   const service=serviceId?rows('services').find(x=>x.id===serviceId):null;
   if(clientId&&!client)throw new Error('Cliente vinculado não encontrado.');
   if(serviceId&&!service)throw new Error('Serviço vinculado não encontrado.');
   const result=await db.insert('coupons',{
    code,type,value:type==='service'?0:value,service_id:serviceId,active:true,
    starts_at:new Date().toISOString(),
    expires_at:expiry?expiry+'T23:59:59-03:00':null,
    usage_limit:usageLimit,usage_count:0,
    metadata:{source:'manual',client_id:client?.id||null,client_name:client?.name||null,service_name:service?.name||null}
   });
   if(!result?.id)throw new Error('O Neon não confirmou a criação do cupom.');
   state.loaded=true;toast('Cupom '+code+' gerado e salvo no Neon.');
   await load(true);if(typeof window.render==='function')window.render('coupons');
   return true;
  }catch(error){const n=$('edduCouponError');if(n)n.textContent=String(error?.message||error);toast('Não foi possível gerar o cupom: '+String(error?.message||error));return false;}
  finally{state.saving=false;if(button)button.disabled=false;}
 };
 window.shareCoupon=function(code){
  const c=rows('coupons').find(x=>x.code===code);if(!c)return toast('Cupom não encontrado.');
  const meta=c.metadata&&typeof c.metadata==='object'?c.metadata:{};
  const benefit=c.type==='percent'?Number(c.value)+'% de desconto':c.type==='fixed'?money(c.value)+' de desconto':'serviço gratuito';
  const msg='ED & DU | Terapia da Beleza\n\nVocê recebeu um benefício especial!\nCupom: '+c.code+'\nBenefício: '+benefit+'\n'+(c.expires_at?'Validade: '+new Date(c.expires_at).toLocaleDateString('pt-BR')+'\n':'')+'\nApresente o código no checkout do seu próximo atendimento.';
  const phone=meta.client_id?rows('clients').find(x=>x.id===meta.client_id)?.phone:'';
  const url='https://wa.me/'+String(phone||'').replace(/\D/g,'')+'?text='+encodeURIComponent(msg);
  if(phone)window.open(url,'_blank','noopener');else window.open('https://wa.me/?text='+encodeURIComponent(msg),'_blank','noopener');
 };
 window.copyManagedCoupon=async function(code){try{await navigator.clipboard.writeText(code);toast('Cupom copiado: '+code)}catch{toast('Cupom: '+code)}};
 document.addEventListener('change',event=>{
  if(event.target?.id==='edduCouponType'){
   const service=event.target.value==='service';const a=$('edduCouponServiceWrap'),b=$('edduCouponValueWrap');
   if(a)a.style.display=service?'block':'none';if(b)b.style.display=service?'none':'block';
  }
 });
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-coupon-action]');if(!button)return;
  event.preventDefault();if(button.dataset.busy==='1')return;button.dataset.busy='1';
  try{
   const action=button.dataset.edduCouponAction,code=button.dataset.code||'';
   if(action==='create'){await window.createManualCoupon();return;}
   if(action==='copy'){await window.copyManagedCoupon(code);return;}
   if(action==='share'){window.shareCoupon(code);return;}
   if(action==='toggle'){
    const row=rows('coupons').find(x=>x.id===button.dataset.id);if(!row)throw new Error('Cupom não encontrado.');
    const next=row.active!==true;
    if(!confirm((next?'Ativar':'Desativar')+' este cupom?'))return;
    const saved=await api().then(db=>db.update('coupons',row.id,{active:next}));
    if(!saved?.id)throw new Error('Neon não confirmou a alteração.');
    await load(true);window.render?.('coupons');toast('Status do cupom atualizado no Neon.');
   }
  }catch(error){toast('Cupom: '+String(error?.message||error));}
  finally{button.dataset.busy='0';}
 });
 window.EDDU_COUPONS_RUNTIME_READY=true;
})();