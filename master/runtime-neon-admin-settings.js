/* ED & DU — settings, operating hours, user access and honest Open Finance status. */
(function(){
 'use strict';
 const state={users:[],usersLoaded:false,usersLoading:false,userId:null,schedule:null,scheduleLoaded:false,scheduleSaving:false,openFinance:[],openFinanceLoaded:false,error:''};
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const toast=m=>window.toast?.(m);
 const DAYS=[['mon','Segunda'],['tue','Terça'],['wed','Quarta'],['thu','Quinta'],['fri','Sexta'],['sat','Sábado'],['sun','Domingo']];
 const PERMISSIONS=[
  ['agenda','Agenda'],['clients','Clientes'],['commands','Comandas'],['professionals','Profissionais'],
  ['products','Produtos'],['services','Serviços'],['finance.read','Financeiro — consultar'],
  ['finance.create','Financeiro — lançar'],['finance.update','Financeiro — atualizar'],
  ['marketing','Marketing e cupons'],['loyalty','Fidelidade e indicações'],
  ['quotes','Orçamentos'],['clinical','Anamnese e histórico'],['notifications','Notificações']
 ];
 function tokenOf(s){return s?.session?.token||s?.session?.access_token||s?.token||s?.accessToken||s?.session?.accessToken;}
 async function request(path,method='GET',body){
  if(window.__EDDU_NEON_READY!==true)throw new Error('A autenticação Neon ainda não está pronta.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();if(!session)throw new Error('Sua sessão expirou. Entre novamente.');
  const token=tokenOf(session)||tokenOf(window.__EDDU_NEON_SESSION_DATA);if(!token)throw new Error('Token de sessão não disponível.');
  const response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw new Error(result.message||result.error||('Falha de configuração ('+response.status+').'));
  return result;
 }
 async function loadUsers(force=false){
  if(state.usersLoading||state.usersLoaded&&!force)return;state.usersLoading=true;state.error='';
  try{const r=await request('/api/users');state.users=r.users||[];state.usersLoaded=true;}
  catch(e){state.error=String(e?.message||e);state.usersLoaded=false;}
  finally{state.usersLoading=false;}
 }
 async function loadSchedule(force=false){
  if(state.scheduleSaving||state.scheduleLoaded&&!force)return;state.scheduleSaving=true;
  try{const r=await request('/api/settings');state.schedule=r.schedule;state.scheduleLoaded=true;}
  catch(e){state.error=String(e?.message||e);state.scheduleLoaded=false;}
  finally{state.scheduleSaving=false;}
 }
 async function loadOpenFinance(force=false){
  if(state.openFinanceLoaded&&!force)return;
  try{
   if(window.__EDDU_NEON_READY!==true||!window.EDDU_NEON_API)throw new Error('Conexão Neon indisponível.');
   await window.EDDU_NEON_REFRESH_SESSION?.();
   const rows=await window.EDDU_NEON_API.get('open_finance_connections',{limit:100});
   state.openFinance=Array.isArray(rows)?rows:[];
   state.openFinanceLoaded=true;
  }catch(e){state.error=String(e?.message||e);state.openFinanceLoaded=false;}
 }
 function userManagementView(){
  const admins=state.users.filter(u=>String(u.role).toLowerCase()==='admin');
  const others=state.users.filter(u=>String(u.role).toLowerCase()!=='admin');
  const card=u=>'<div class="item"><div><b>'+esc(u.name)+'</b><div class="muted">'+esc(u.email)+'</div><small>'+esc(u.role)+' · '+esc(u.status)+' · '+(u.linked?'Login vinculado':'Aguardando primeiro login')+'</small></div>'+
    (u.role==='admin'?'<span class="pill ok">Protegido</span>':'<button type="button" class="btn" data-eddu-user-action="edit" data-id="'+esc(u.id)+'">Editar acesso</button>')+'</div>';
  return '<div class="masterFinance"><h2>Gestão de usuários e permissões</h2><p class="sub">Funções, status e permissões são gravados no Neon. A autenticação continua no Neon Auth.</p>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<div class="metric-grid"><div class="metric"><b>'+state.users.length+'</b><small>Usuários cadastrados</small></div><div class="metric good"><b>'+state.users.filter(x=>String(x.status).toLowerCase()==='ativo'||String(x.status).toLowerCase()==='active').length+'</b><small>Ativos</small></div><div class="metric"><b>'+state.users.filter(x=>x.linked).length+'</b><small>Logins vinculados</small></div></div>'+
   '<h3>Administradores oficiais</h3>'+(admins.map(card).join('')||'<div class="card">Nenhum administrador retornado.</div>')+
   '<h3>Equipe e outros acessos</h3>'+(others.map(card).join('')||'<div class="card"><p class="sub">Nenhum colaborador cadastrado.</p></div>')+
   '<button type="button" class="btn primary full" onclick="openUserEditV20(\'NEW\')">＋ Cadastrar colaborador</button>'+
   '<button type="button" class="btn" data-eddu-user-action="refresh">Atualizar</button>'+
   '<div class="card"><small>Este cadastro não cria senha nem envia convite por e-mail. O colaborador precisa ter uma conta Neon Auth com o mesmo e-mail; no primeiro login a conta será vinculada automaticamente. Os dois administradores oficiais permanecem protegidos contra alteração de função.</small></div>'+
   '<button type="button" class="btn full" onclick="openSheet(\'settings\')">← Configurações</button></div>';
 }
 function userEditView(){
  const u=state.users.find(x=>x.id===state.userId)||null,role=u?.role||'professional',status=u?.status||'Ativo',saved=Array.isArray(u?.permissions)?u.permissions:[];
  return '<div class="masterFinance"><h2>'+(u?'Editar acesso':'Novo acesso de colaborador')+'</h2>'+
   '<p class="sub">'+(u?'Altere a função, o estado e as permissões.':'Cadastre o registro que será vinculado à conta Neon Auth do mesmo e-mail.')+'</p>'+
   '<label>Nome<input id="edduUserName" maxlength="160" value="'+esc(u?.name||'')+'" '+(u?'disabled':'')+'></label>'+
   '<label>E-mail<input id="edduUserEmail" type="email" maxlength="254" value="'+esc(u?.email||'')+'" '+(u?'disabled':'')+'></label>'+
   '<label>Função<select id="edduUserRole">'+['professional','manager','receptionist','finance'].map(r=>'<option value="'+r+'" '+(role===r?'selected':'')+'>'+({professional:'Profissional',manager:'Gerente',receptionist:'Recepção',finance:'Financeiro'}[r])+'</option>').join('')+'</select></label>'+
   '<label>Status<select id="edduUserStatus">'+['Ativo','Inativo','Bloqueado'].map(x=>'<option '+(status===x?'selected':'')+'>'+x+'</option>').join('')+'</select></label>'+
   '<div class="card"><b>Permissões por módulo</b><p class="sub">Marque apenas os recursos que esta pessoa precisa acessar.</p>'+
   '<div style="display:grid;gap:9px;margin-top:10px">'+PERMISSIONS.map(([value,label])=>'<label style="display:flex;align-items:center;gap:9px"><input style="width:auto" type="checkbox" data-eddu-user-permission="'+esc(value)+'" '+(saved.includes(value)?'checked':'')+'>'+esc(label)+'</label>').join('')+'</div></div>'+
   '<div class="card"><small>Não inclua dados de senha. A autenticação e recuperação de senha são realizadas pelo Neon Auth.</small></div>'+
   '<button type="button" class="btn primary full" data-eddu-user-action="save">✓ Salvar permissões no Neon</button>'+
   '<button type="button" class="btn full" onclick="openSheet(\'userManagement\')">Cancelar</button></div>';
 }
 function defaultSchedule(){
  const days={};DAYS.forEach(([k])=>days[k]={open:k!=='sun',start:'09:00',end:'18:00'});
  return {timezone:'America/Sao_Paulo',days};
 }
 function scheduleView(){
  const value=state.schedule||defaultSchedule();
  return '<div class="masterFinance"><h2>Horários de funcionamento</h2><p class="sub">Esses horários ficam no Neon e servem como referência oficial para a Agenda. Padrão inicial recuperado da tela aprovada: segunda a sábado, 09h–18h; domingo fechado.</p>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<div class="card"><div class="row"><span>Fuso horário</span><b>America/Sao_Paulo</b></div></div>'+
   DAYS.map(([k,label])=>{const d=value.days?.[k]||{open:false,start:'09:00',end:'18:00'};return '<div class="item" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;align-items:center"><label style="display:flex;align-items:center;gap:7px"><input style="width:auto" type="checkbox" data-eddu-schedule-open="'+k+'" '+(d.open?'checked':'')+'>'+label+'</label><label>Abre<input type="time" data-eddu-schedule-start="'+k+'" value="'+esc(d.start)+'" '+(!d.open?'disabled':'')+'></label><label>Fecha<input type="time" data-eddu-schedule-end="'+k+'" value="'+esc(d.end)+'" '+(!d.open?'disabled':'')+'></label></div>';}).join('')+
   '<button type="button" class="btn primary full" data-eddu-schedule-action="save">✓ Salvar horários no Neon</button>'+
   '<button type="button" class="btn" data-eddu-schedule-action="refresh">Recarregar do Neon</button>'+
   '<button type="button" class="btn full" onclick="openSheet(\'settings\')">← Configurações</button></div>';
 }
 function settingsView(){
  return '<div class="masterFinance"><h2>Configurações</h2><p class="sub">Preferências operacionais, acesso e integrações oficiais.</p>'+
   '<div class="option" onclick="openSheet(\'scheduleSettingsV9\')"><span><b>Horários de funcionamento</b><small>Salvar horários e dias abertos no Neon</small></span>›</div>'+
   '<div class="option" onclick="openSheet(\'userManagement\')"><span><b>Usuários e permissões</b><small>Equipe, funções e controle de acesso</small></span>›</div>'+
   '<div class="option" onclick="openSheet(\'professionals\')"><span><b>Profissionais</b><small>Cadastro e comissão</small></span>›</div>'+
   '<div class="option" onclick="openSheet(\'serviceCatalog\')"><span><b>Serviços e preços</b><small>Catálogo do salão</small></span>›</div>'+
   '<div class="option" onclick="openSheet(\'productsCatalog\')"><span><b>Produtos e estoque</b><small>Catálogo e saldo de estoque</small></span>›</div>'+
   '<div class="option" onclick="openSheet(\'gatewaySettings\')"><span><b>Smart Gateway</b><small>Credenciais e taxas configuradas</small></span>›</div>'+
   '<div class="option" onclick="openSheet(\'termsManager\')"><span><b>Termos e consentimentos</b><small>Emissão e aceite pelo cliente</small></span>›</div>'+
   '<button class="btn full" onclick="openSheet(\'more\')">← Voltar</button></div>';
 }
 function openFinanceView(){
  const connected=state.openFinance.filter(x=>String(x.status||'').toLowerCase()==='connected'||String(x.status||'').toLowerCase()==='ativo');
  return '<div class="masterFinance"><h2>Open Finance</h2><p class="sub">Nenhum provedor bancário foi configurado para conectar contas automaticamente neste ambiente.</p>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<div class="metric-grid"><div class="metric"><b>'+connected.length+'</b><small>Conexões marcadas como ativas</small></div><div class="metric"><b>'+state.openFinance.length+'</b><small>Conexões cadastradas</small></div></div>'+
   (state.openFinance.length?state.openFinance.map(x=>'<div class="item"><div><b>'+esc(x.provider)+'</b><small>'+esc(x.status)+' · '+esc(x.external_account_ref||'Sem conta vinculada')+'</small></div></div>').join(''):'<div class="card"><b>Sem conexões bancárias</b><p class="sub">Não existem conexões ou saldos importados. Nenhum saldo demonstrativo será exibido.</p></div>')+
   '<div class="card"><b>Conciliação manual disponível</b><p class="sub">Registre os movimentos do extrato e vincule-os a pagamentos confirmados no Neon.</p><button type="button" class="btn primary full" onclick="openSheet(\'reconciliation33\')">Abrir conciliação financeira</button></div>'+
   '<div class="card"><small>A integração automática com instituições financeiras depende de um provedor Open Finance e credenciais autorizadas, ainda não configurados.</small></div>'+
   '<button type="button" class="btn full" onclick="openSheet(\'finance\')">← Financeiro</button></div>';
 }
 window.views=window.views||{};
 window.views.settings=settingsView;
 window.views.userManagement=function(){if(!state.usersLoaded&&!state.usersLoading)queueMicrotask(()=>loadUsers().then(()=>window.render?.('userManagement')));return userManagementView();};
 window.views.userEdit=userEditView;
 window.views.scheduleSettingsV9=function(){if(!state.scheduleLoaded&&!state.scheduleSaving)queueMicrotask(()=>loadSchedule().then(()=>window.render?.('scheduleSettingsV9')));return scheduleView();};
 window.views.openFinance=function(){if(!state.openFinanceLoaded)queueMicrotask(()=>loadOpenFinance().then(()=>window.render?.('openFinance')));return openFinanceView();};
 window.openUserEditV20=function(id){state.userId=id==='NEW'?null:id;window.openSheet?.('userEdit');};
 window.saveUserV20=async function(){
  try{
   const role=$('edduUserRole')?.value,status=$('edduUserStatus')?.value,permissions=[...document.querySelectorAll('[data-eddu-user-permission]:checked')].map(x=>x.dataset.edduUserPermission);
   let result;
   if(state.userId){
    result=await request('/api/users','PATCH',{id:state.userId,role,status,permissions});
   }else{
    result=await request('/api/users','POST',{name:$('edduUserName')?.value,email:$('edduUserEmail')?.value,role,permissions});
   }
   if(!result.user?.id)throw new Error('O Neon não confirmou o cadastro.');
   toast(state.userId?'Permissões atualizadas no Neon.':'Registro de colaborador criado no Neon. O colaborador precisa entrar com o mesmo e-mail pelo Neon Auth.');
   state.usersLoaded=false;await loadUsers(true);window.openSheet?.('userManagement');
  }catch(e){toast('Não foi possível salvar usuário: '+String(e?.message||e));}
 };
 window.unlockUserV20=async function(){
  if(!state.userId)return toast('Selecione um colaborador na lista antes de desbloquear.');
  try{const user=state.users.find(x=>x.id===state.userId);if(!user||String(user.role).toLowerCase()==='admin')return toast('A conta administrativa protegida não pode ser alterada.');
   await request('/api/users','PATCH',{id:state.userId,role:user.role,status:'Ativo',permissions:user.permissions||[]});
   state.usersLoaded=false;await loadUsers(true);toast('Acesso reativado no Neon.');window.openSheet?.('userManagement');
  }catch(e){toast('Não foi possível reativar: '+String(e?.message||e));}
 };
 window.views.passwordResetV20=()=>'<div class="masterFinance"><h2>Recuperar senha</h2><div class="card"><p class="sub">A senha nunca é exibida nem alterada nesta tela. Use o botão <b>Esqueci minha senha</b> na tela de login do Neon Auth para receber o link seguro de redefinição.</p></div><button class="btn primary full" onclick="closeSheet()">Fechar</button></div>';
 window.generateResetV20=()=>toast('A recuperação deve ser iniciada em “Esqueci minha senha” na tela de login do Neon Auth.');
 window.syncOpenFinance33=()=>toast('Integração automática não configurada. Use a conciliação manual com movimentos bancários.');
 document.addEventListener('click',async event=>{
  const userButton=event.target?.closest?.('[data-eddu-user-action]');if(userButton){
   event.preventDefault();const action=userButton.dataset.edduUserAction;
   if(action==='refresh'){state.usersLoaded=false;await loadUsers(true);window.render?.('userManagement');return;}
   if(action==='edit'){window.openUserEditV20(userButton.dataset.id);return;}
   if(action==='save'){await window.saveUserV20();return;}
  }
  const sched=event.target?.closest?.('[data-eddu-schedule-action]');if(!sched)return;
  event.preventDefault();const action=sched.dataset.edduScheduleAction;
  if(action==='refresh'){state.scheduleLoaded=false;await loadSchedule(true);window.render?.('scheduleSettingsV9');return;}
  if(action==='save'){
   if(state.scheduleSaving)return;state.scheduleSaving=true;sched.disabled=true;
   try{
    const days={};
    for(const [key] of DAYS){
     const open=document.querySelector('[data-eddu-schedule-open="'+key+'"]')?.checked===true;
     const start=document.querySelector('[data-eddu-schedule-start="'+key+'"]')?.value||'09:00';
     const end=document.querySelector('[data-eddu-schedule-end="'+key+'"]')?.value||'18:00';
     days[key]={open,start,end};
    }
    const result=await request('/api/settings','POST',{key:'salon_schedule',value:{timezone:'America/Sao_Paulo',days}});
    state.schedule=result.setting.value;state.scheduleLoaded=true;toast('Horários salvos no Neon.');
   }catch(e){toast('Não foi possível salvar horários: '+String(e?.message||e));}
   finally{state.scheduleSaving=false;sched.disabled=false;}
  }
 });
 document.addEventListener('change',event=>{
  const target=event.target;
  if(target?.matches?.('[data-eddu-schedule-open]')){
   const key=target.dataset.edduScheduleOpen;
   ['start','end'].forEach(field=>{const node=document.querySelector('[data-eddu-schedule-'+field+'="'+key+'"]');if(node)node.disabled=!target.checked;});
  }
 });
 window.EDDU_NEON_ADMIN_SETTINGS_RUNTIME_READY=true;
})();