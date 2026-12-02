/* ED & DU — Smart Gateway settings persisted in Neon.
   Payment credentials remain Cloudflare secrets; this module stores only active/method flags and rates. */
(function(){
 'use strict';
 const providers=[
  {gateway:'pagbank',label:'PagBank',defaults:{pix_percent:0.99,credit:{'1':2.99,'12':8.49,'24':14.49}},pix:true,card:true},
  {gateway:'asaas',label:'Asaas',defaults:{pix_percent:0.89,credit:{'1':2.99,'12':6.29,'24':9.89}},pix:true,card:true},
  {gateway:'stripe',label:'Stripe',defaults:{credit:{'1':2.99,'12':6.99}},pix:false,card:true}
 ];
 const state={rows:[],loaded:false,loading:false,error:'',saving:false};
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const pct=v=>v===undefined||v===null?'':String(v);
 function api(){if(window.__EDDU_NEON_READY!==true||!window.EDDU_NEON_API)throw new Error('A conexão autenticada com o Neon ainda não está pronta.');return window.EDDU_NEON_API;}
 function configOf(gateway){return state.rows.find(x=>String(x.gateway).toLowerCase()===gateway)||null;}
 function valueOf(row,provider){
  const f=row?.fee_config&&typeof row.fee_config==='object'?row.fee_config:provider.defaults;
  return {
   pix:pct(f.pix_percent??f.pix),
   c1:pct(f.credit?.['1']??f.credit_1x_percent),
   c12:pct(f.credit?.['12']??f.credit_12x_percent),
   c24:pct(f.credit?.['24']??f.credit_24x_percent)
  };
 }
 function field(gateway,name,label,value,disabled=false){
  return '<label>'+label+' (%)<input type="number" min="0" max="100" step="0.01" data-eddu-gateway-field="'+name+'" data-gateway="'+gateway+'" value="'+esc(value)+'" '+(disabled?'disabled':'')+'></label>';
 }
 function card(provider){
  const row=configOf(provider.gateway),values=valueOf(row,provider),prefix=provider.gateway;
  return '<section class="card" data-eddu-gateway-card="'+prefix+'">'+
   '<div class="row"><b>'+provider.label+'</b><label style="display:flex;align-items:center;gap:8px;margin:0"><input style="width:auto;margin:0" type="checkbox" data-eddu-gateway-toggle="active" data-gateway="'+prefix+'" '+(row?.active===true?'checked':'')+'> Ativo</label></div>'+
   '<div class="grid2"><label style="display:flex;align-items:center;gap:8px"><input style="width:auto;margin:0" type="checkbox" data-eddu-gateway-toggle="pix_enabled" data-gateway="'+prefix+'" '+(row?.pix_enabled===true?'checked':'')+' '+(!provider.pix?'disabled':'')+'> PIX</label>'+
   '<label style="display:flex;align-items:center;gap:8px"><input style="width:auto;margin:0" type="checkbox" data-eddu-gateway-toggle="credit_card_enabled" data-gateway="'+prefix+'" '+(row?.credit_card_enabled===true?'checked':'')+' '+(!provider.card?'disabled':'')+'> Cartão</label></div>'+
   '<div class="grid2">'+(provider.pix?field(prefix,'pix_percent','PIX',values.pix):'<p class="sub">PIX não homologado neste gateway.</p>')+
   field(prefix,'credit_1x_percent','Cartão 1x',values.c1)+field(prefix,'credit_12x_percent','Cartão 12x',values.c12)+field(prefix,'credit_24x_percent','Cartão 24x',values.c24)+'</div>'+
   '<small class="sub">'+(row?'Configuração gravada no Neon.':'Taxas de referência; ainda não gravadas no Neon.')+'</small></section>';
 }
 function view(){
  return '<div class="masterFinance"><h2>Smart Gateway</h2><p class="sub">Ative apenas gateways cujas credenciais estejam configuradas nos segredos do Cloudflare. As taxas abaixo são usadas pelo ranking e pela estimativa líquida; a cobrança real continua sujeita à tarifa final do provedor.</p>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   providers.map(card).join('')+
   '<button type="button" class="btn primary full" data-eddu-gateway-action="save" '+(state.saving?'disabled':'')+'>✓ Salvar regras no Neon</button>'+
   '<button type="button" class="btn full" onclick="openSheet(\'saleSimulation\')">← Simulação</button></div>';
 }
 async function load(force=false){
  if(state.loading)return;
  if(state.loaded&&!force){if(typeof window.render==='function')window.render('gatewaySettings');return;}
  state.loading=true;state.error='';
  try{state.rows=await api().get('payment_gateway_configs');state.loaded=true;}
  catch(e){state.error=String(e?.message||e);state.loaded=false;}
  finally{state.loading=false;if(typeof window.render==='function')window.render('gatewaySettings');}
 }
 window.views=window.views||{};
 window.views.gatewaySettings=function(){if(!state.loaded&&!state.loading)queueMicrotask(()=>load());return view();};
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-gateway-action="save"]');if(!button)return;
  event.preventDefault();if(state.saving)return;
  state.saving=true;button.disabled=true;state.error='';
  try{
   const client=api();
   for(const provider of providers){
    const gateway=provider.gateway,row=configOf(gateway),read=(name)=>document.querySelector('[data-eddu-gateway-field="'+name+'"][data-gateway="'+gateway+'"]')?.value;
    const checked=(name)=>document.querySelector('[data-eddu-gateway-toggle="'+name+'"][data-gateway="'+gateway+'"]')?.checked===true;
    const number=(name,label,optional=false)=>{
     const raw=read(name);if(optional&&raw==='')return null;
     const n=Number(raw);if(raw===''||!Number.isFinite(n)||n<0||n>100)throw new Error('Taxa inválida: '+label+' do '+provider.label+'.');
     return n;
    };
    const pix=provider.pix?number('pix_percent','PIX',true):null;
    const credit1=number('credit_1x_percent','cartão 1x',true);
    const credit12=number('credit_12x_percent','cartão 12x',true);
    const credit24=number('credit_24x_percent','cartão 24x',true);
    const fee_config={credit:{},updated_via:'eddu_master_gateway_settings'};
    if(pix!==null)fee_config.pix_percent=pix;
    if(credit1!==null)fee_config.credit['1']=credit1;
    if(credit12!==null)fee_config.credit['12']=credit12;
    if(credit24!==null)fee_config.credit['24']=credit24;
    const payload={gateway,active:checked('active'),pix_enabled:provider.pix&&checked('pix_enabled'),credit_card_enabled:checked('credit_card_enabled'),fee_config};
    if(row)await client.update('payment_gateway_configs',row.id,payload);
    else await client.insert('payment_gateway_configs',payload);
   }
   state.loaded=false;await load(true);
   if(!state.error)window.toast?.('Regras do Smart Gateway salvas e confirmadas no Neon.');
  }catch(error){state.error=String(error?.message||error);window.toast?.('Falha ao salvar regras: '+state.error);}
  finally{state.saving=false;if(typeof window.render==='function')window.render('gatewaySettings');}
 });
 window.EDDU_GATEWAY_SETTINGS_RUNTIME_READY=true;
})();