/* ED & DU — terms issuance and verified client acceptance on Neon. */
(function(){
 'use strict';
 const admin={rows:[],clients:[],loaded:false,loading:false,error:'',saving:false};
 const client={rows:[],loaded:false,loading:false,error:'',busy:false};
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const toast=m=>window.toast?.(m);
 function tokenOf(s){return s?.session?.token||s?.session?.access_token||s?.token||s?.accessToken||s?.session?.accessToken;}
 async function request(path,method='GET',body){
  if(window.__EDDU_NEON_READY!==true)throw new Error('A autenticação do Neon ainda não está pronta.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();if(!session)throw new Error('Sua sessão expirou. Entre novamente.');
  const token=tokenOf(session)||tokenOf(window.__EDDU_NEON_SESSION_DATA);if(!token)throw new Error('Token de sessão não disponível.');
  const response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok)throw new Error(result.message||result.error||('Falha nos termos ('+response.status+').'));
  return result;
 }
 async function loadAdmin(force=false){
  if(admin.loading||admin.loaded&&!force)return;
  admin.loading=true;admin.error='';
  try{
   const [terms]=await Promise.all([request('/api/terms')]);
   admin.rows=terms.terms||[];
   if(window.__EDDU_NEON_READY===true&&window.EDDU_NEON_API){
    const clients=await window.EDDU_NEON_API.get('clients',{limit:500});
    admin.clients=Array.isArray(clients)?clients.filter(c=>c.active!==false):[];
   }else admin.clients=Array.isArray(window.data?.clients)?window.data.clients.filter(c=>c.active!==false):[];
   admin.loaded=true;
  }catch(e){admin.error=String(e?.message||e);admin.loaded=false;}
  finally{admin.loading=false;}
 }
 async function loadClient(force=false){
  if(client.loading||client.loaded&&!force)return;
  client.loading=true;client.error='';
  try{const result=await request('/api/client/terms');client.rows=result.terms||[];client.loaded=true;}
  catch(e){client.error=String(e?.message||e);client.loaded=false;}
  finally{client.loading=false;}
 }
 function adminView(){
  return '<div class="masterFinance"><h2>Termos de responsabilidade e consentimento</h2><p class="sub">Crie o documento com o texto aprovado, envie a notificação ao cliente vinculado e acompanhe o aceite na Área do Cliente.</p>'+
   (admin.error?'<div class="card" role="alert">'+esc(admin.error)+'</div>':'')+
   '<div class="card"><h3>Novo termo</h3><label>Cliente<select id="edduTermClient"><option value="">Selecione um cliente</option>'+admin.clients.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+' · '+esc(c.email||c.phone||'')+'</option>').join('')+'</select></label>'+
   '<label>Título<input id="edduTermTitle" maxlength="180" placeholder="Ex.: Termo de responsabilidade para procedimento"></label>'+
   '<label>Versão<input id="edduTermVersion" maxlength="30" value="1"></label>'+
   '<label>Conteúdo do termo<textarea id="edduTermContent" rows="9" maxlength="16000" placeholder="Cole aqui o texto integral do termo previamente aprovado. O texto será armazenado para revisão e aceite."></textarea></label>'+
   '<button type="button" class="btn primary full" data-eddu-term-action="create">📄 Emitir termo e notificar cliente</button></div>'+
   '<h3>Histórico de termos</h3>'+
   (admin.rows.length?admin.rows.map(t=>'<div class="item"><div><b>'+esc(t.client_name||'Cliente')+'</b><div class="muted">'+esc(t.payload?.title||'Termo de responsabilidade')+' · v'+esc(t.payload?.version||'1')+'</div><small>'+new Date(t.sent_at||t.created_at).toLocaleString('pt-BR')+' · '+esc(t.status)+'</small>'+(t.signed_at?'<small>Aceite: '+new Date(t.signed_at).toLocaleString('pt-BR')+'</small>':'')+'</div><button type="button" class="btn" data-eddu-term-action="details" data-id="'+esc(t.id)+'">Ver</button></div>').join(''):'<div class="card"><p class="sub">Nenhum termo emitido no Neon.</p></div>')+
   '<button type="button" class="btn" data-eddu-term-action="refresh">Atualizar</button><button type="button" class="btn full" onclick="openSheet(\'more\')">← Voltar aos módulos</button></div>';
 }
 function clientView(){
  const list=client.rows||[];
  return '<div class="masterFinance"><h2>Meus termos</h2><p class="sub">Revise o conteúdo integral antes de aceitar. O registro de aceite ficará vinculado à sua conta verificada.</p>'+
   (client.error?'<div class="card" role="alert">'+esc(client.error)+'</div>':'')+
   (list.length?list.map(t=>{
    const payload=t.payload||{};
    const signed=t.status==='Assinado';
    return '<article class="card"><div class="row"><b>'+esc(payload.title||'Termo de responsabilidade')+'</b><span class="pill '+(signed?'ok':'due')+'">'+(signed?'Assinado':'Pendente')+'</span></div>'+
     '<small>Versão '+esc(payload.version||'1')+' · Enviado '+new Date(t.sent_at||t.created_at).toLocaleString('pt-BR')+'</small>'+
     '<div style="white-space:pre-wrap;margin-top:12px;padding:12px;border:1px solid #e5dce9;border-radius:12px;max-height:340px;overflow:auto">'+esc(payload.content||'Conteúdo não disponível.')+'</div>'+
     (signed?'<p class="sub">Aceite registrado em '+new Date(t.signed_at).toLocaleString('pt-BR')+'.</p>':'<p class="sub">Ao aceitar, você confirma que leu o documento e que está de acordo com o conteúdo apresentado.</p><button type="button" class="btn primary full" data-eddu-term-action="accept" data-id="'+esc(t.id)+'">Li e aceito este termo</button>')+
     '</article>';
   }).join(''):'<div class="card"><p class="sub">Você não possui termos pendentes ou emitidos.</p></div>')+
   '<div class="card"><small>O aceite registrado neste aplicativo é uma confirmação eletrônica vinculada à conta autenticada. Não representa assinatura ICP-Brasil nem certificação digital por terceiro.</small></div>'+
   '<button type="button" class="btn" data-eddu-term-action="refresh-client">Atualizar</button><button type="button" class="btn full" onclick="closeSheet()">Fechar</button></div>';
 }
 window.views=window.views||{};
 window.views.termsManager=function(){if(!admin.loaded&&!admin.loading)queueMicrotask(()=>loadAdmin().then(()=>window.render?.('termsManager')));return adminView();};
 window.views.termClient=function(){if(!client.loaded&&!client.loading)queueMicrotask(()=>loadClient().then(()=>window.render?.('termClient')));return clientView();};
 window.sendResponsibilityTerm=async function(){
  const clientId=$('edduTermClient')?.value,title=$('edduTermTitle')?.value.trim(),content=$('edduTermContent')?.value.trim(),version=$('edduTermVersion')?.value.trim()||'1';
  if(!clientId||!title||!content)return toast('Preencha cliente, título e conteúdo integral do termo.');
  try{
   const result=await request('/api/terms','POST',{client_id:clientId,title,content,version});
   if(!result.term?.id)throw new Error('O Neon não confirmou a emissão.');
   admin.loaded=false;await loadAdmin(true);window.render?.('termsManager');
   toast(result.notificationCreated?'Termo emitido e notificação enviada à Área do Cliente.':'Termo emitido. Cliente ainda não possui conta vinculada para receber notificação.');
   return result.term;
  }catch(error){toast('Não foi possível emitir o termo: '+String(error?.message||error));return null;}
 };
 window.signTermV30=function(){toast('O cliente precisa aceitar o termo com sua própria conta verificada na Área do Cliente.');};
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-term-action]');if(!button)return;
  event.preventDefault();if(button.dataset.busy==='1')return;button.dataset.busy='1';button.disabled=true;
  try{
   const action=button.dataset.edduTermAction,id=button.dataset.id;
   if(action==='create'){await window.sendResponsibilityTerm();return;}
   if(action==='refresh'){admin.loaded=false;await loadAdmin(true);window.render?.('termsManager');return;}
   if(action==='refresh-client'){client.loaded=false;await loadClient(true);window.render?.('termClient');return;}
   if(action==='details'){const t=admin.rows.find(x=>x.id===id);if(!t)throw new Error('Termo não encontrado.');window.alert((t.payload?.title||'Termo')+'\n\n'+(t.payload?.content||'')+'\n\nStatus: '+t.status);return;}
   if(action==='accept'){
    if(!window.confirm('Você leu o conteúdo integral e deseja registrar seu aceite?'))return;
    const result=await request('/api/client/terms','POST',{id});
    if(!result.term?.id||result.term.status!=='Assinado')throw new Error('O Neon não confirmou o aceite.');
    client.loaded=false;await loadClient(true);window.render?.('termClient');toast('Aceite registrado no Neon.');
   }
  }catch(error){toast('Termos: '+String(error?.message||error));}
  finally{button.dataset.busy='0';button.disabled=false;}
 });
 window.EDDU_NEON_TERMS_RUNTIME_READY=true;
})();