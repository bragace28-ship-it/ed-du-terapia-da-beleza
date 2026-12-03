/* ED & DU — referral and Gift Card workflow backed by Neon and paid commands. */
(function(){
 'use strict';
 const admin={rows:[],paidCommands:[],loaded:false,loading:false,error:'',validating:false};
 const client={rows:[],loading:false,loaded:false,error:'',saving:false};
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const digits=v=>String(v??'').replace(/\D/g,'');
 const brl=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const toast=m=>window.toast?.(m);
 function tokenOf(s){return s?.session?.token||s?.session?.access_token||s?.token||s?.accessToken||s?.session?.accessToken;}
 async function request(path,method='GET',body){
  if(window.__EDDU_NEON_READY!==true)throw new Error('A autenticação do Neon ainda não está pronta.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();if(!session)throw new Error('Sua sessão expirou. Entre novamente.');
  const token=tokenOf(session)||tokenOf(window.__EDDU_NEON_SESSION_DATA);if(!token)throw new Error('Token de sessão não disponível.');
  const response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok)throw new Error(result.message||result.error||('Falha nas indicações ('+response.status+').'));
  return result;
 }
 async function loadAdmin(force=false){
  if(admin.loading||admin.loaded&&!force)return;
  admin.loading=true;admin.error='';
  try{const result=await request('/api/referrals');admin.rows=result.referrals||[];admin.paidCommands=result.paidCommands||[];admin.loaded=true;}
  catch(e){admin.error=String(e?.message||e);admin.loaded=false;}
  finally{admin.loading=false;}
 }
 async function loadClient(force=false){
  if(client.loading||client.loaded&&!force)return;
  client.loading=true;client.error='';
  try{const result=await request('/api/client/referrals');client.rows=result.referrals||[];client.loaded=true;}
  catch(e){client.error=String(e?.message||e);client.loaded=false;}
  finally{client.loading=false;}
 }
 function matches(referral,command){
  const phone=digits(referral.referred_phone),commandPhone=digits(command.client_phone);
  const name=String(referral.referred_name||'').trim().toLocaleLowerCase('pt-BR'),clientName=String(command.client_name||'').trim().toLocaleLowerCase('pt-BR');
  const personMatch=(phone&&commandPhone&&phone===commandPhone)||name===clientName;
  const meta=referral.gift_metadata||{},serviceId=String(meta.service_id||''),serviceName=String(meta.service_name||'').trim().toLocaleLowerCase('pt-BR');
  const itemMatch=(command.items||[]).some(i=>serviceId&&String(i.service_id||'')===serviceId||serviceName&&String(i.description||'').trim().toLocaleLowerCase('pt-BR')===serviceName);
  return personMatch&&itemMatch;
 }
 function whatsApp(referral){
  const message='ED & DU | Terapia da Beleza\n\nOlá, '+referral.referred_name+'! Você recebeu um Gift Card de '+referral.gift_title+'.\nCódigo: '+referral.gift_code+'\nServiço: '+referral.service_name+'\n\nApresente este código no salão. Quem indicou recebe 100 pontos somente após o uso do benefício e o fechamento de um serviço pago.';
  const phone=digits(referral.referred_phone),url=(phone?'https://wa.me/55'+phone.replace(/^55/,''):'https://wa.me/')+'?text='+encodeURIComponent(message);
  window.open(url,'_blank','noopener');
 }
 function clientView(){
  const rows=client.rows||[];
  return '<div class="masterFinance"><h2>Indique um amigo</h2><p class="sub">Envie um Gift Card para um amigo. Você recebe +100 pontos somente depois que o benefício for utilizado e o serviço for concluído e pago.</p>'+
   (client.error?'<div class="card" role="alert">'+esc(client.error)+'</div>':'')+
   '<div class="card"><label>Nome do amigo<input id="edduReferralName" maxlength="160" placeholder="Nome e sobrenome"></label>'+
   '<label>WhatsApp do amigo<input id="edduReferralPhone" maxlength="40" inputmode="tel" placeholder="(11) 99999-9999"></label>'+
   '<label>Gift Card<select id="edduReferralBenefit"><option value="corte">Gift Card Corte de Cabelo</option><option value="bio">Gift Card Bio Nutrição</option></select></label>'+
   '<button type="button" class="btn primary full" data-eddu-referral-action="create">🎁 Criar Gift Card e compartilhar</button></div>'+
   '<h3>Minhas indicações</h3>'+
   (rows.length?rows.map(r=>'<div class="item"><div><b>'+esc(r.referred_name)+'</b><div class="muted">'+esc(r.gift_title)+' · '+esc(r.gift_code)+'</div><small>'+esc(r.status)+' · '+Number(r.points_awarded||0)+' pontos concedidos</small></div><button type="button" class="btn" data-eddu-referral-action="share" data-index="'+rows.indexOf(r)+'">Reenviar</button></div>').join(''):'<div class="card"><p class="sub">Você ainda não fez indicações.</p></div>')+
   '<button type="button" class="btn" data-eddu-referral-action="refresh-client">Atualizar</button><button type="button" class="btn full" onclick="closeSheet()">Fechar</button></div>';
 }
 function adminView(){
  const pending=admin.rows.filter(r=>r.status==='Pendente'&&Number(r.points_awarded||0)===0),validated=admin.rows.filter(r=>r.status==='Validado'||Number(r.points_awarded||0)>0);
  return '<div class="masterFinance"><h2>Indicações & Gift Cards</h2><p class="sub">A validação exige Gift Card disponível, comanda paga, cliente indicado correspondente e serviço do benefício. O servidor então marca o cartão como utilizado e lança +100 pontos no Neon.</p>'+
   '<div class="metric-grid"><div class="metric"><b>'+admin.rows.length+'</b><small>Total de indicações</small></div><div class="metric warn"><b>'+pending.length+'</b><small>Pendentes</small></div><div class="metric good"><b>'+validated.length+'</b><small>Validadas</small></div></div>'+
   (admin.error?'<div class="card" role="alert">'+esc(admin.error)+'</div>':'')+
   '<h3>Indicações pendentes</h3>'+
   (pending.length?pending.map(r=>{
    const options=admin.paidCommands.filter(c=>matches(r,c));
    return '<div class="card"><b>'+esc(r.referrer_name||'Cliente indicador')+' → '+esc(r.referred_name)+'</b>'+
     '<div class="muted">'+esc(r.gift_title)+' · Código '+esc(r.gift_code)+' · '+esc(r.referred_phone||'Sem telefone')+'</div>'+
     '<small>Serviço exigido: '+esc(r.service_name||r.gift_metadata?.service_name||'—')+' · Gift Card: '+esc(r.gift_status||'—')+'</small>'+
     (options.length?'<label>Comanda paga confirmada<select id="edduReferralCommand_'+esc(r.id)+'"><option value="">Selecione a comanda</option>'+options.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.client_name)+' · '+brl(c.total)+' · '+new Date(c.closed_at||c.created_at).toLocaleDateString('pt-BR')+'</option>').join('')+'</select></label><button type="button" class="btn primary full" data-eddu-referral-action="validate" data-id="'+esc(r.id)+'">✓ Validar uso e liberar 100 pontos</button>':'<div class="sub">Ainda não existe comanda paga correspondente ao cliente e serviço indicados. O Gift Card permanece disponível.</div>')+
     '</div>';
   }).join(''):'<div class="card"><p class="sub">Nenhuma indicação pendente.</p></div>')+
   '<h3>Histórico validado</h3>'+
   (validated.length?validated.map(r=>'<div class="item"><div><b>'+esc(r.referrer_name||'Indicador')+' → '+esc(r.referred_name)+'</b><small>'+esc(r.gift_code)+' · +'+Number(r.points_awarded||100)+' pontos · '+esc(r.status)+'</small></div><span class="pill ok">Concluído</span></div>').join(''):'<div class="card"><p class="sub">Nenhuma indicação validada.</p></div>')+
   '<button type="button" class="btn" data-eddu-referral-action="refresh-admin">Atualizar</button><button type="button" class="btn full" onclick="openSheet(\'more\')">← Voltar aos módulos</button></div>';
 }
 window.views=window.views||{};
 window.views.clientReferral=function(){if(!client.loaded&&!client.loading)queueMicrotask(()=>loadClient().then(()=>window.render?.('clientReferral')));return clientView();};
 window.views.referralsPro=function(){if(!admin.loaded&&!admin.loading)queueMicrotask(()=>loadAdmin().then(()=>window.render?.('referralsPro')));return adminView();};
 window.b12OpenIndividual=function(){window.openSheet?.('clientReferral');};
 window.validateReferral=async function(referralId,commandId){
  const result=await request('/api/referrals','POST',{action:'validate',referral_id:referralId,command_id:commandId});
  admin.loaded=false;await loadAdmin(true);return result;
 };
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-referral-action]');if(!button)return;
  event.preventDefault();if(button.dataset.busy==='1')return;button.dataset.busy='1';button.disabled=true;
  try{
   const action=button.dataset.edduReferralAction;
   if(action==='refresh-admin'){admin.loaded=false;await loadAdmin(true);window.render?.('referralsPro');return;}
   if(action==='refresh-client'){client.loaded=false;await loadClient(true);window.render?.('clientReferral');return;}
   if(action==='share'){
    const referral=client.rows[Number(button.dataset.index)];if(referral)whatsApp(referral);else toast('Indicação não encontrada.');
    return;
   }
   if(action==='create'){
    const referred_name=$('edduReferralName')?.value.trim(),referred_phone=$('edduReferralPhone')?.value.trim(),benefit=$('edduReferralBenefit')?.value;
    if(!referred_name||digits(referred_phone).length<10)throw new Error('Informe nome e WhatsApp válidos.');
    const result=await request('/api/client/referrals','POST',{referred_name,referred_phone,benefit});
    if(!result.referral?.gift_code)throw new Error('O Neon não confirmou o Gift Card.');
    client.loaded=false;await loadClient(true);window.render?.('clientReferral');
    whatsApp(result.referral);toast('Gift Card criado no Neon. O bônus só será concedido após validação da comanda paga.');
    return;
   }
   if(action==='validate'){
    const id=button.dataset.id,commandId=$('edduReferralCommand_'+id)?.value;
    if(!commandId)throw new Error('Selecione a comanda paga correspondente.');
    if(!window.confirm('Confirmar que o Gift Card foi utilizado na comanda paga e liberar +100 pontos para o indicador?'))return;
    await window.validateReferral(id,commandId);
    window.render?.('referralsPro');toast('Gift Card marcado como utilizado. +100 pontos registrados no Neon.');
   }
  }catch(error){toast('Indicações: '+String(error?.message||error));}
  finally{button.dataset.busy='0';button.disabled=false;}
 });
 window.EDDU_NEON_REFERRALS_RUNTIME_READY=true;
})();