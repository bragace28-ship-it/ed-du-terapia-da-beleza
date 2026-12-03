/* ED & DU — private anamnesis history and formula records backed by Neon. */
(function(){
 'use strict';
 const state=window.__EDDU_ANAMNESIS=window.__EDDU_ANAMNESIS||{rows:[],loaded:false,loading:false,saving:false,error:'',clientId:null,clientName:'',editId:null};
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const toast=m=>window.toast?.(m);
 function tokenOf(s){return s?.session?.token||s?.session?.access_token||s?.token||s?.accessToken||s?.session?.accessToken;}
 async function request(method='GET',body){
  if(window.__EDDU_NEON_READY!==true)throw new Error(window.__EDDU_NEON_LAST_ERROR||'A autenticação do Neon não está pronta.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();if(!session)throw new Error('Sua sessão expirou. Entre novamente.');
  const token=tokenOf(session)||tokenOf(window.__EDDU_NEON_SESSION_DATA);if(!token)throw new Error('Token de sessão não disponível.');
  const response=await fetch('/api/anamneses',{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok)throw new Error(result.error||('Falha ao acessar a anamnese ('+response.status+').'));
  return result;
 }
 async function load(force=false){
  if(state.loading)return;
  if(state.loaded&&!force)return;
  state.loading=true;state.error='';
  try{const result=await request('GET');state.rows=Array.isArray(result.anamneses)?result.anamneses:[];state.loaded=true;}
  catch(error){state.error=String(error?.message||error);state.loaded=false;}
  finally{state.loading=false;}
 }
 function clients(){return Array.isArray(window.data?.clients)?window.data.clients.filter(c=>c.active!==false):[];}
 function view(){
  const list=state.rows.slice().sort((a,b)=>String(b.updated_at||b.created_at||'').localeCompare(String(a.updated_at||a.created_at||'')));
  const grouped=new Map();for(const row of list){const key=row.client_id;const arr=grouped.get(key)||[];arr.push(row);grouped.set(key,arr);}
  return '<div class="masterFinance"><h2>Anamnese e histórico profissional</h2><p class="sub">Registros vinculados ao cadastro real do cliente. Fórmula e anotações internas são privadas e não aparecem na Área do Cliente.</p>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<label>Cliente<select id="edduAnamClient"><option value="">Selecione um cliente</option>'+clients().map(c=>'<option value="'+esc(c.id)+'" '+(state.clientId===c.id?'selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select></label>'+
   '<button type="button" class="btn primary full" data-eddu-anam-action="new" '+(state.clientId?'':'disabled')+'>＋ Nova anamnese deste cliente</button>'+
   '<h3>Histórico</h3>'+
   (list.length?list.map(a=>'<div class="item"><div><b>'+esc(a.client_name||'Cliente')+'</b><small>'+new Date(a.created_at).toLocaleString('pt-BR')+' · '+(a.updated_at&&a.updated_at!==a.created_at?'Atualizada '+new Date(a.updated_at).toLocaleDateString('pt-BR'):'Registro')+'</small><div class="muted">'+esc(a.objective||'Sem objetivo informado')+'</div></div><button type="button" class="btn" data-eddu-anam-action="edit" data-id="'+esc(a.id)+'">Abrir</button></div>').join(''):'<div class="card"><p class="sub">Nenhum registro de anamnese no Neon.</p></div>')+
   '<button type="button" class="btn" data-eddu-anam-action="refresh">Atualizar</button><button type="button" class="btn full" onclick="closeSheet()">Fechar</button></div>';
 }
 function formView(row){
  const client=clients().find(x=>x.id===state.clientId);
  const files=Array.isArray(row?.files)?row.files:[];
  return '<div class="masterFinance"><h2>'+(row?'Editar anamnese':'Nova anamnese')+'</h2>'+
   '<p class="sub">Cliente: <b>'+esc(client?.name||row?.client_name||state.clientName||'—')+'</b></p>'+
   '<label>Objetivo / queixa<input id="edduAnamObjective" maxlength="2000" value="'+esc(row?.objective||'')+'" placeholder="Descreva o objetivo do cliente"></label>'+
   '<label>Análise profissional<textarea id="edduAnamAnalysis" rows="5" maxlength="12000" placeholder="Avaliação técnica, observações e conduta">'+esc(row?.analysis||'')+'</textarea></label>'+
   '<div class="private-note" style="border:1px solid #e3d2ee;border-radius:14px;padding:13px"><b>ÁREA PRIVADA DO PROFISSIONAL</b>'+
   '<label>Cor / fórmula utilizada<textarea id="edduAnamFormula" rows="4" maxlength="12000" placeholder="Cor, tonalidade, fórmula, proporção, oxidante e observações">'+esc(row?.private_formula||'')+'</textarea></label>'+
   '<label>Anotações internas<textarea id="edduAnamPrivate" rows="4" maxlength="12000" placeholder="Anotações internas do profissional">'+esc(row?.private_notes||'')+'</textarea></label></div>'+
   '<div class="card"><b>Fotos e documentos</b><p class="sub">O armazenamento seguro de arquivos ainda não está habilitado neste ambiente. Nenhum arquivo será anunciado como salvo. O histórico textual já é gravado no Neon.</p>'+(files.length?'<small>'+files.length+' referência(s) antiga(s) no histórico.</small>':'')+'</div>'+
   '<div id="edduAnamError" class="sub" role="alert"></div>'+
   '<button type="button" class="btn primary full" data-eddu-anam-action="save">✓ Salvar anamnese no Neon</button>'+
   '<button type="button" class="btn full" data-eddu-anam-action="back">Voltar ao histórico</button></div>';
 }
 function openNew(clientId){
  const client=clients().find(x=>x.id===clientId);if(!client)throw new Error('Selecione um cliente ativo carregado do Neon.');
  state.clientId=client.id;state.clientName=client.name;state.editId=null;
  window.__EDDU_ANAMNESIS_FORM_ROW=null;
  if(typeof window.render==='function')window.render('clientAnamnesisForm');else window.openSheet?.('clientAnamnesisForm');
 }
 window.newAnamnesis=async function(name){
  try{
   await load(true);
   const client=clients().find(x=>x.id===name||String(x.name||'').trim().toLocaleLowerCase('pt-BR')===String(name||'').trim().toLocaleLowerCase('pt-BR'));
   if(!client)throw new Error('Cliente não encontrado no cadastro do Neon.');
   openNew(client.id);
  }catch(error){toast('Não foi possível abrir a anamnese: '+String(error?.message||error));}
 };
 async function save(){
  if(state.saving)return;state.saving=true;
  const button=document.querySelector('[data-eddu-anam-action="save"]');if(button){button.disabled=true;button.textContent='Salvando…';}
  const payload={client_id:state.clientId,objective:$('edduAnamObjective')?.value||'',analysis:$('edduAnamAnalysis')?.value||'',private_formula:$('edduAnamFormula')?.value||'',private_notes:$('edduAnamPrivate')?.value||'',files:[]};
  try{
   if(!state.clientId)throw new Error('Selecione um cliente.');
   if(!payload.objective.trim()&&!payload.analysis.trim()&&!payload.private_formula.trim()&&!payload.private_notes.trim())throw new Error('Preencha pelo menos um campo antes de salvar.');
   const result=state.editId?await request('PATCH',{...payload,id:state.editId}):await request('POST',payload);
   if(!result.anamnesis?.id)throw new Error('O Neon não confirmou o registro.');
   state.loaded=false;await load(true);state.editId=null;toast('Anamnese salva no Neon.');
   if(typeof window.render==='function')window.render('clientAnamnesis');
  }catch(error){const node=$('edduAnamError');if(node)node.textContent=String(error?.message||error);toast('Não foi possível salvar: '+String(error?.message||error));}
  finally{state.saving=false;if(button){button.disabled=false;button.textContent='✓ Salvar anamnese no Neon';}}
 }
 window.views=window.views||{};
 window.views.clientAnamnesis=function(){if(!state.loaded&&!state.loading)queueMicrotask(()=>load().then(()=>window.render?.('clientAnamnesis')));return view();};
 window.views.clientAnamnesisForm=function(){return formView(window.__EDDU_ANAMNESIS_FORM_ROW||null);};
 document.addEventListener('change',event=>{
  if(event.target?.id==='edduAnamClient'){state.clientId=event.target.value||null;const client=clients().find(x=>x.id===state.clientId);state.clientName=client?.name||'';const b=document.querySelector('[data-eddu-anam-action="new"]');if(b)b.disabled=!state.clientId;}
 });
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-anam-action]');if(!button)return;
  event.preventDefault();const action=button.dataset.edduAnamAction,id=button.dataset.id;
  try{
   if(action==='refresh'){state.loaded=false;await load(true);window.render?.('clientAnamnesis');return;}
   if(action==='new'){openNew(state.clientId);return;}
   if(action==='edit'){const row=state.rows.find(x=>x.id===id);if(!row)throw new Error('Registro não encontrado.');state.clientId=row.client_id;state.clientName=row.client_name;state.editId=row.id;window.__EDDU_ANAMNESIS_FORM_ROW=row;window.openSheet?.('clientAnamnesisForm');return;}
   if(action==='back'){state.editId=null;window.__EDDU_ANAMNESIS_FORM_ROW=null;window.render?.('clientAnamnesis');return;}
   if(action==='save'){await save();return;}
  }catch(error){toast('Anamnese: '+String(error?.message||error));}
 });
 window.EDDU_NEON_ANAMNESIS_RUNTIME_READY=true;
})();