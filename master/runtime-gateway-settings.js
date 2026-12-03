/* ED & DU — Smart Gateway settings persisted in Neon.
   Payment credentials remain Cloudflare secrets; this module stores only active/method flags and rates. */
(function(){
 'use strict';
 const providers=[
  {gateway:'pagbank',label:'PagBank',defaults:{pix_percent:0.99,credit:{'1':2.99}},pix:true,debit:true,card:true},
  {gateway:'asaas',label:'Asaas',defaults:{pix_percent:0.89,credit:{'1':2.99}},pix:true,debit:false,card:true},
  {gateway:'stripe',label:'Stripe',defaults:{credit:{'1':2.99}},pix:false,debit:false,card:true}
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
   debit:pct(f.debit_percent),
   c1:pct(f.credit?.['1']??f.credit_1x_percent),
   c2:pct(f.credit?.['2']??f.credit_2x_percent),
   c3:pct(f.credit?.['3']??f.credit_3x_percent),
   c4:pct(f.credit?.['4']??f.credit_4x_percent),
   c5:pct(f.credit?.['5']??f.credit_5x_percent),
   c6:pct(f.credit?.['6']??f.credit_6x_percent)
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
   '<label style="display:flex;align-items:center;gap:8px"><input style="width:auto;margin:0" type="checkbox" data-eddu-gateway-toggle="debit_enabled" data-gateway="'+prefix+'" '+(row?.debit_enabled===true?'checked':'')+' '+(!provider.debit?'disabled':'')+'> Débito</label>'+
   '<label style="display:flex;align-items:center;gap:8px"><input style="width:auto;margin:0" type="checkbox" data-eddu-gateway-toggle="credit_card_enabled" data-gateway="'+prefix+'" '+(row?.credit_card_enabled===true?'checked':'')+'> Crédito</label></div>'+
   '<div class="grid2">'+(provider.pix?field(prefix,'pix_percent','PIX',values.pix):'<p class="sub">PIX não homologado neste gateway.</p>')+
   (provider.debit?field(prefix,'debit_percent','Débito',values.debit):'<p class="sub">Débito online não disponível neste gateway.</p>')+
   field(prefix,'credit_1x_percent','Crédito 1x',values.c1)+field(prefix,'credit_2x_percent','Crédito 2x',values.c2)+
   field(prefix,'credit_3x_percent','Crédito 3x',values.c3)+field(prefix,'credit_4x_percent','Crédito 4x',values.c4)+
   field(prefix,'credit_5x_percent','Crédito 5x',values.c5)+field(prefix,'credit_6x_percent','Crédito 6x',values.c6)+'</div>'+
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
    const credit1=number('credit_1x_percent','crédito 1x',true);
    const oldFee=row?.fee_config&&typeof row.fee_config==='object'?row.fee_config:{};
    const credit={...(oldFee.credit&&typeof oldFee.credit==='object'?oldFee.credit:{})};
    for(const [key,rate] of [['1',credit1],['2',number('credit_2x_percent','crédito 2x',true)],['3',number('credit_3x_percent','crédito 3x',true)],['4',number('credit_4x_percent','crédito 4x',true)],['5',number('credit_5x_percent','crédito 5x',true)],['6',number('credit_6x_percent','crédito 6x',true)]]){if(rate===null)delete credit[key];else credit[key]=rate;}
    const debit=provider.debit?number('debit_percent','débito',true):null;
    const fee_config={...oldFee,credit,updated_via:'eddu_master_gateway_settings'};
    if(pix!==null)fee_config.pix_percent=pix;
    if(debit!==null)fee_config.debit_percent=debit;
    const payload={gateway,active:checked('active'),pix_enabled:provider.pix&&checked('pix_enabled'),debit_enabled:provider.debit&&checked('debit_enabled'),credit_card_enabled:checked('credit_card_enabled'),fee_config};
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