/* ED & DU MASTER 46.0.0 — Neon Auth with isolated professional/client profiles. */
(function () {
  'use strict';
  const AUTH_URL = 'https://ep-sweet-meadow-b43jne0i.neonauth.c-6.us-east-2.aws.neon.tech/neondb/auth';
  const DATA_API_URL = 'https://ep-sweet-meadow-b43jne0i.apirest.c-6.us-east-2.aws.neon.tech/neondb/rest/v1';
  window.EDDU_PUBLIC_DEV_MODE = false;
  const dispatch = (name, detail) => window.dispatchEvent(new CustomEvent(name,{detail}));
  const waitForBody = () => document.body ? Promise.resolve() : new Promise(resolve => document.addEventListener('DOMContentLoaded',resolve,{once:true}));
  const isJwt = token => typeof token==='string' && token.split('.').length===3;
  async function getJwtToken(){
    // O SDK (@neondatabase/neon-js) não expõe o JWT: client.auth.getJWTToken() devolve o token opaco da sessão (32 caracteres), que o servidor rejeita com 401. O JWT do plugin Better Auth só vem de GET {AUTH_URL}/token, com o cookie da sessão.
    const response=await fetch(AUTH_URL.replace(/\/+$/,'')+'/token',{credentials:'include',cache:'no-store',headers:{Accept:'application/json'}});
    const payload=await response.json().catch(()=>({}));
    const token=payload?.token||payload?.data?.token||null;
    if(!response.ok||!isJwt(token))throw new Error('Não foi possível obter o token de acesso. Entre novamente.');
    return token;
  }
  async function start() {
    try {
      const mod=await import('/neon-auth-sdk.bundle.js');
      const client=mod.createClient({auth:{url:AUTH_URL},dataApi:{url:DATA_API_URL}});
      window.__EDDU_NEON_CLIENT=client;
      window.__EDDU_NEON_AUTH_URL=AUTH_URL;
      window.__EDDU_NEON_DATA_API_URL=DATA_API_URL;
      window.__EDDU_NEON_READY=true;
      window.EDDU_NEON_GET_SESSION=()=>client.auth.getSession();
      window.EDDU_NEON_GET_ACCESS_TOKEN=async()=>{
        const result=await client.auth.getSession();
        if(result?.error)throw new Error(result.error.message||'Não foi possível recuperar o token Neon.');
        if(!result?.data?.session&&!result?.session)throw new Error('A sessão Neon não disponibilizou um token de acesso válido.');
        return getJwtToken();
      };
      window.EDDU_NEON_SIGNIN=async(email,password)=>{
        const result=await client.auth.signIn.email({email:String(email).trim(),password});
        if(result?.error)throw new Error(result.error.message||'Falha na autenticação.');
        return result;
      };
      window.EDDU_NEON_SIGNUP=async(name,email,password)=>{
        const result=await client.auth.signUp.email({email:String(email).trim(),password,name:String(name).trim()});
        if(result?.error)throw new Error(result.error.message||'Não foi possível criar o acesso.');
        const sent=await client.auth.emailOtp.sendVerificationOtp({email:String(email).trim(),type:'email-verification'});
        if(sent?.error)throw new Error(sent.error.message||'A conta foi criada, mas o envio do código de confirmação falhou.');
        return result;
      };
      window.EDDU_NEON_SEND_VERIFY=async(email)=>{
        const result=await client.auth.emailOtp.sendVerificationOtp({email:String(email).trim(),type:'email-verification'});
        if(result?.error)throw new Error(result.error.message||'Não foi possível enviar o código.');
        return result;
      };
      window.EDDU_NEON_VERIFY_EMAIL=async(email,otp)=>{
        const result=await client.auth.emailOtp.verifyEmail({email:String(email).trim(),otp:String(otp).trim()});
        if(result?.error)throw new Error(result.error.message||'Código de confirmação inválido.');
        return result;
      };
      window.EDDU_NEON_REQUEST_PASSWORD_RESET=async(email,redirectTo)=>{
        const response=await fetch(AUTH_URL.replace(/\/+$/,'')+'/request-password-reset',{
          method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},
          body:JSON.stringify({email:String(email).trim(),redirectTo:String(redirectTo)})
        });
        const payload=await response.json().catch(()=>({}));
        if(!response.ok||payload?.error)throw new Error(payload?.message||payload?.error?.message||'Não foi possível solicitar a redefinição de senha.');
        return payload;
      };
      window.EDDU_NEON_RESET_PASSWORD=async(token,newPassword)=>{
        const response=await fetch(AUTH_URL.replace(/\/+$/,'')+'/reset-password',{
          method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},
          body:JSON.stringify({token:String(token),newPassword:String(newPassword)})
        });
        const payload=await response.json().catch(()=>({}));
        if(!response.ok||payload?.error)throw new Error(payload?.message||payload?.error?.message||'O link expirou ou não é válido. Solicite outro link.');
        return payload;
      };
      window.EDDU_NEON_CHANGE_PASSWORD=async(currentPassword,newPassword)=>{
        const response=await fetch(AUTH_URL.replace(/\/+$/,'')+'/change-password',{
          method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},
          credentials:'include',
          body:JSON.stringify({currentPassword:String(currentPassword),newPassword:String(newPassword),revokeOtherSessions:true})
        });
        const payload=await response.json().catch(()=>({}));
        if(!response.ok||payload?.error)throw new Error(payload?.message||payload?.error?.message||'Não foi possível trocar a senha. Confira a senha atual.');
        return payload;
      };
      window.EDDU_NEON_SIGNOUT=async()=>{
        const result=await client.auth.signOut();
        if(result?.error)throw new Error(result.error.message||'Falha ao sair.');
        window.__EDDU_NEON_SESSION=false;
        window.__EDDU_USER_ROLE=null;
        lastSessionKey=null;
        dispatch('eddu-neon-session-changed',{authenticated:false});
        return result;
      };
      async function classifySession(session){
        if(!session){window.__EDDU_USER_ROLE=null;window.__EDDU_CLIENT_LINKED=false;return null;}
        const token=await getJwtToken();
        const response=await fetch('/api/client/session',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token}});
        const payload=await response.json().catch(()=>({}));
        if(!response.ok||payload.ok===false)throw new Error(payload.error||'Não foi possível identificar o perfil de acesso.');
        window.__EDDU_USER_ROLE=payload.role||'client_unlinked';
        window.__EDDU_CLIENT_LINKED=payload.clientLinked===true;
        window.__EDDU_CLIENT_PROFILE=payload.clientId?{id:payload.clientId}:null;
        return payload;
      }
      let lastSessionKey=null;
      async function sessionState(){
        const result=await client.auth.getSession();
        if(result?.error)throw new Error(result.error.message||'Não foi possível validar a sessão.');
        const session=result?.data?.session||null;
        const user=session?.user||{};
        /* Portal cósmico: grava o último usuário conhecido neste aparelho
           (localStorage) para a mensagem por pessoa por dia — o portal toca
           antes do login e lê esta chave. Só grava com sessão real. */
        try{if(session&&user&&(user.email||user.name||user.id)&&window.localStorage)localStorage.setItem('eddu_portal_last_user_v1',JSON.stringify({email:String(user.email||''),name:String(user.name||''),id:String(user.id||'')}));}catch(e){}
        const nextKey=session?String(user.id||'')+':'+String(user.emailVerified===true):null;
        const previousRole=window.__EDDU_USER_ROLE||null;
        window.__EDDU_NEON_SESSION=!!session;
        window.__EDDU_NEON_SESSION_DATA=session;
        let profile=null;
        if(nextKey&&nextKey===lastSessionKey&&window.__EDDU_USER_ROLE) {
          profile={role:window.__EDDU_USER_ROLE,clientId:window.__EDDU_CLIENT_PROFILE?.id||null};
        } else {
          profile=await classifySession(session);
        }
        const role=profile?.role||null;
        const changed=nextKey!==lastSessionKey||role!==previousRole;
        lastSessionKey=nextKey;
        if(changed) {
          dispatch('eddu-neon-session-changed',{authenticated:!!session,role});
          if(role==='client')dispatch('eddu-neon-client-authenticated',{clientId:profile?.clientId||window.__EDDU_CLIENT_PROFILE?.id||null});
          else if(profile&&['admin','owner','super_admin','administrator','professional','manager','receptionist','finance'].includes(String(role).toLowerCase()))dispatch('eddu-neon-authenticated',{authenticated:true,role});
        }
        return session;
      }
      window.EDDU_NEON_REFRESH_SESSION=sessionState;
      const session=await sessionState();
      dispatch('eddu-neon-ready',{authenticated:!!session,role:window.__EDDU_USER_ROLE||null});
      if(!session||!['client','admin','owner','super_admin','administrator','professional','manager','receptionist','finance'].includes(String(window.__EDDU_USER_ROLE||'' ).toLowerCase())){
        await waitForBody();showLogin();
      }
    } catch(error){
      window.__EDDU_NEON_READY=false;
      window.__EDDU_NEON_LAST_ERROR=String(error?.message||error);
      dispatch('eddu-neon-ready',{authenticated:false,error:window.__EDDU_NEON_LAST_ERROR});
      console.error('[EDDU] Neon Auth initialization failed:',error);
      try{
        await waitForBody();showLogin(window.__EDDU_NEON_LAST_ERROR);
      }catch(_){}
    }
  }
  let loginPending=false;
  function waitPortalDone(){
    if(window.__EDDU_PORTAL_DONE)return Promise.resolve();
    return new Promise(function(resolve){
      let done=false;
      const finish=function(){if(done)return;done=true;resolve();};
      window.addEventListener('eddu-portal-done',finish,{once:true});
      setTimeout(finish,10000);
    });
  }
  function showLogin(errorMessage){
    if(document.getElementById('eddu-neon-auth-overlay')||loginPending)return;
    loginPending=true;
    waitPortalDone().then(function(){
      loginPending=false;
      if(document.getElementById('eddu-neon-auth-overlay'))return;
      showLoginNow(errorMessage);
    });
  }
  function showLoginNow(errorMessage){
    if(document.getElementById('eddu-neon-auth-overlay'))return;
    const style=document.createElement('style');style.id='eddu-neon-auth-style';
    style.textContent='#eddu-neon-auth-overlay{position:fixed;inset:0;z-index:2147483000;background:rgba(20,15,24,.72);display:flex;align-items:center;justify-content:center;padding:18px}#eddu-neon-auth-card{width:min(440px,100%);max-height:92vh;overflow:auto;background:#fff;color:#242027;border-radius:20px;padding:24px;box-shadow:0 20px 70px rgba(0,0,0,.3);font-family:inherit}#eddu-neon-auth-card h2{margin:0 0 8px;color:#64229c}#eddu-neon-auth-card p{margin:0 0 16px;color:#6d6870;font-size:13px}.eddu-auth-field{display:grid;gap:6px;margin:10px 0}.eddu-auth-field label{font-size:12px;font-weight:700}.eddu-auth-field input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #d9d4dc;border-radius:10px;min-height:44px}.eddu-auth-actions{display:grid;gap:9px;margin-top:16px}.eddu-auth-actions button{padding:13px;border:0;border-radius:10px;background:#6d3a86;color:white;font-weight:700;cursor:pointer;min-height:44px}.eddu-auth-actions button.secondary{background:#f2ebf6;color:#64229c;border:1px solid #dfd2e8}.eddu-auth-actions button:disabled{opacity:.6;cursor:wait}.eddu-auth-error{min-height:20px;color:#b42318;font-size:13px}.eddu-auth-hidden{display:none!important}';
    document.head.appendChild(style);
    const overlay=document.createElement('div');overlay.id='eddu-neon-auth-overlay';
    overlay.innerHTML='<section id="eddu-neon-auth-card" role="dialog" aria-modal="true" aria-labelledby="eddu-neon-auth-title">'+
      '<h2 id="eddu-neon-auth-title">Entrar no ED & DU</h2><p id="eddu-neon-auth-description">Entre com sua conta profissional ou cliente. Os dados de cada perfil são separados.</p>'+
      '<form id="eddu-neon-auth-form">'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-name-wrap"><label for="eddu-neon-name">Nome completo</label><input id="eddu-neon-name" autocomplete="name" maxlength="160"></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-phone-wrap"><label for="eddu-neon-phone">WhatsApp</label><input id="eddu-neon-phone" autocomplete="tel" maxlength="40"></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-consent-wrap"><label style="display:flex;gap:8px;align-items:flex-start;font-weight:400"><input id="eddu-neon-consent" type="checkbox" style="width:auto;min-height:0;margin-top:3px"> Autorizo o salão a usar meu e-mail e WhatsApp para confirmar meus agendamentos e me avisar sobre meus horários.</label></div>'+
      '<div class="eddu-auth-field" id="eddu-neon-email-wrap"><label for="eddu-neon-email">E-mail</label><input id="eddu-neon-email" type="email" autocomplete="username" required></div>'+
      '<div class="eddu-auth-field" id="eddu-neon-password-wrap"><label id="eddu-neon-password-label" for="eddu-neon-password">Senha</label><input id="eddu-neon-password" type="password" autocomplete="current-password" minlength="8" required></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-current-wrap"><label for="eddu-neon-current">Senha atual (a senha inicial)</label><input id="eddu-neon-current" type="password" autocomplete="current-password" minlength="8"></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-confirm-wrap"><label for="eddu-neon-confirm">Confirmar nova senha</label><input id="eddu-neon-confirm" type="password" autocomplete="new-password" minlength="8"></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-otp-wrap"><label for="eddu-neon-otp">Código enviado por e-mail</label><input id="eddu-neon-otp" inputmode="numeric" autocomplete="one-time-code" maxlength="10"></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-cpf-wrap"><label for="eddu-neon-cpf">CPF</label><input id="eddu-neon-cpf" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="000.000.000-00"></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-birth-wrap"><label for="eddu-neon-birth">Data de nascimento</label><input id="eddu-neon-birth" type="date" autocomplete="bday"></div>'+
      '<div id="eddu-neon-auth-error" class="eddu-auth-error" role="alert"></div>'+
      '<div class="eddu-auth-actions"><button id="eddu-neon-login" type="submit">Entrar e sincronizar</button>'+
      '<button id="eddu-neon-choice-login" class="eddu-auth-hidden" type="button">Fazer login</button>'+
      '<button id="eddu-neon-choice-visitor" class="secondary eddu-auth-hidden" type="button">Entrar como visitante</button>'+
      '<button id="eddu-neon-signup-mode" class="secondary" type="button">Criar acesso de cliente</button>'+
      '<button id="eddu-neon-visitor-mode" class="secondary" type="button">Entrar como visitante</button>'+
      '<button id="eddu-neon-forgot" class="secondary" type="button">Esqueci minha senha</button>'+
      '<button id="eddu-neon-verify" class="secondary eddu-auth-hidden" type="button">Confirmar e-mail</button>'+
      '<button id="eddu-neon-resend" class="secondary eddu-auth-hidden" type="button">Reenviar código</button>'+
      '<button id="eddu-neon-back" class="secondary eddu-auth-hidden" type="button">Voltar ao login</button>'+
      '<button id="eddu-neon-dismiss" class="secondary" type="button">Ver a tela inicial sem entrar</button></div></form></section>';
    document.body.appendChild(overlay);
    if(errorMessage){const errorNode=overlay.querySelector('#eddu-neon-auth-error');if(errorNode)errorNode.textContent=String(errorMessage);}
    const $=id=>overlay.querySelector('#'+id);
    const toggle=(id,on)=>$(id).classList.toggle('eddu-auth-hidden',!on);
    let mode='login',pendingEmail='',pendingPassword='';
    /* Fluxo de visitante (dez/2026): emailMode diz como o acesso chegou —
       'combined' (um e-mail só: senha + código), 'separate' (dois e-mails) ou
       'unknown' (ainda sem confirmação). prefillCode vem do link do e-mail. */
    let emailMode='unknown',prefillCode='';
    function showMode(next){
      mode=next;
      const titles={login:'Entrar no ED & DU',signup:'Criar acesso de cliente',verify:'Confirmar e-mail',forgot:'Recuperar senha',reset:'Definir nova senha',choice:'Agendar um horário',visitor:'Entrar como visitante','complete-profile':'Concluir cadastro','change-password':'Trocar a senha inicial',expired:'Senha inicial expirada'};
      const verifyDescription=emailMode==='combined'
        ?'Enviamos UM e-mail para '+(pendingEmail||'você')+' com sua senha inicial e o código de confirmação. Toque em "Confirmar meu e-mail" no e-mail — o código já vem preenchido aqui. Depois é só tocar em Confirmar e-mail.'
        :emailMode==='separate'
        ?'Enviamos DOIS e-mails para '+(pendingEmail||'você')+': um com sua senha inicial e outro com o código de confirmação. Digite o código de 6 dígitos abaixo.'
        :'Enviamos o acesso para '+(pendingEmail||'você')+'. Digite o código de confirmação de 6 dígitos que chegou por e-mail.';
      const descriptions={
        login:'Entre com sua conta profissional ou cliente.',
        signup:'Informe seus dados para criar uma conta de cliente. O e-mail será confirmado por código.',
        verify:verifyDescription,
        forgot:'Informe seu e-mail. Caso exista uma conta, enviaremos um link seguro para redefinir a senha.',
        reset:'Escolha uma nova senha com pelo menos 8 caracteres.',
        choice:'Você veio agendar um horário. Entre com sua conta ou continue como visitante — a gente cria seu acesso na hora.',
        visitor:'Informe seus dados para criar sua conta de cliente. Você vai receber UM e-mail com sua senha inicial e o código de confirmação.',
        'complete-profile':'Só falta concluir seu cadastro: informe seu CPF e sua data de nascimento.',
        'change-password':'Você entrou com a senha inicial. Troque a senha antes de continuar — é só desta vez.',
        expired:'Sua senha inicial expirou. Fale com o salão no WhatsApp para receber uma nova senha.'
      };
      $('eddu-neon-auth-title').textContent=titles[next]||titles.login;
      const descNode=$('eddu-neon-auth-description');
      if(next==='expired'){
        descNode.innerHTML='Sua senha inicial expirou. Fale com o salão no WhatsApp para receber uma nova senha. <a href="https://wa.me/5511992102905" target="_blank" rel="noopener">Chamar no WhatsApp</a>';
      }else{
        descNode.textContent=descriptions[next]||descriptions.login;
      }
      toggle('eddu-neon-name-wrap',next==='signup'||next==='verify'||next==='visitor');
      toggle('eddu-neon-phone-wrap',next==='signup'||next==='verify'||next==='visitor');
      toggle('eddu-neon-consent-wrap',next==='visitor');
      toggle('eddu-neon-email-wrap',!['reset','choice','expired'].includes(next));
      toggle('eddu-neon-password-wrap',['login','signup','reset'].includes(next));
      toggle('eddu-neon-current-wrap',next==='change-password');
      toggle('eddu-neon-confirm-wrap',next==='reset'||next==='change-password');
      toggle('eddu-neon-otp-wrap',next==='verify');
      toggle('eddu-neon-cpf-wrap',next==='complete-profile');
      toggle('eddu-neon-birth-wrap',next==='complete-profile');
      toggle('eddu-neon-login',!['choice','expired'].includes(next));
      toggle('eddu-neon-choice-login',next==='choice');
      toggle('eddu-neon-choice-visitor',next==='choice');
      toggle('eddu-neon-signup-mode',next==='login');
      toggle('eddu-neon-visitor-mode',next==='login');
      toggle('eddu-neon-forgot',next==='login');
      toggle('eddu-neon-verify',next==='verify');
      toggle('eddu-neon-resend',next==='verify');
      toggle('eddu-neon-back',!['login','choice'].includes(next));
      toggle('eddu-neon-dismiss',next!=='expired');
      $('eddu-neon-email').required=!['reset','choice','expired'].includes(next);
      $('eddu-neon-name').required=next==='signup'||next==='verify'||next==='visitor';
      $('eddu-neon-otp').required=next==='verify';
      $('eddu-neon-password').required=['login','signup','reset'].includes(next);
      $('eddu-neon-current').required=next==='change-password';
      $('eddu-neon-confirm').required=next==='reset'||next==='change-password';
      $('eddu-neon-cpf').required=next==='complete-profile';
      $('eddu-neon-birth').required=next==='complete-profile';
      $('eddu-neon-password').autocomplete=next==='login'?'current-password':'new-password';
      $('eddu-neon-password-label').textContent=next==='reset'||next==='change-password'?'Nova senha':'Senha';
      $('eddu-neon-login').textContent=next==='signup'?'Criar conta e enviar código':next==='forgot'?'Enviar link de redefinição':next==='reset'?'Salvar nova senha':next==='visitor'?'Criar meu acesso':next==='complete-profile'?'Salvar e continuar':next==='change-password'?'Salvar nova senha':'Entrar e sincronizar';
      $('eddu-neon-email').value=pendingEmail||$('eddu-neon-email').value;
      if(next==='verify'&&prefillCode&&!$('eddu-neon-otp').value)$('eddu-neon-otp').value=prefillCode;
      $('eddu-neon-password').value='';
      $('eddu-neon-confirm').value='';
      if(next!=='change-password')$('eddu-neon-current').value='';
    }
    async function linkClient(){
      const session=await window.EDDU_NEON_REFRESH_SESSION();
      if(!session)throw new Error('Sessão não encontrada após confirmação.');
      const token=await getJwtToken();
      const response=await fetch('/api/client/link',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({name:$('eddu-neon-name').value.trim(),phone:$('eddu-neon-phone').value.trim()})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||!payload.ok)throw new Error(payload.error||'Não foi possível vincular o cadastro do cliente.');
      window.__EDDU_USER_ROLE='client';window.__EDDU_CLIENT_LINKED=true;window.__EDDU_CLIENT_PROFILE=payload.client;
      return payload;
    }
    /* Fluxo de visitante (dez/2026): depois do login, o cliente passa pelos portões
       na ordem — senha inicial expirada (bloqueia) -> troca obrigatória da senha
       inicial -> concluir cadastro (CPF + nascimento). Só então entra no app. Se a
       consulta de estado falhar, não bloqueia o cliente (falha aberta, com registro). */
    async function afterClientAuth(){
      let state=null;
      try{
        const token=await getJwtToken();
        const response=await fetch('/api/client/complete-profile',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token}});
        const payload=await response.json().catch(()=>({}));
        if(response.ok&&payload.ok)state=payload;
      }catch(error){console.warn('[EDDU] complete-profile indisponível:',error);}
      if(!state)return 'done';
      if(state.passwordExpired){showMode('expired');return 'expired';}
      if(state.mustChangePassword){showMode('change-password');return 'needs-change-password';}
      if(!state.profileComplete){showMode('complete-profile');return 'needs-profile';}
      return 'done';
    }
    async function finishClientLogin(){
      const outcome=await afterClientAuth();
      if(outcome!=='done')return;
      overlay.remove();dispatch('eddu-neon-client-authenticated',{clientId:window.__EDDU_CLIENT_PROFILE?.id});
      await window.EDDU_CLIENT_REFRESH?.();
    }
    /* Descobre como o e-mail de acesso chegou (um e-mail só via webhook, ou dois
       e-mails no modo degradado) e atualiza o texto da tela de confirmação. */
    async function discoverEmailMode(){
      try{
        const token=await getJwtToken();
        const statusResponse=await fetch('/api/client/visitor-send-access',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token}});
        const statusData=await statusResponse.json().catch(()=>({}));
        if(statusResponse.ok&&statusData.combined===true){emailMode='combined';showMode('verify');return;}
        if(statusResponse.ok&&statusData.sent===true){emailMode='separate';showMode('verify');return;}
        await new Promise(resolve=>setTimeout(resolve,5000));
        const sendResponse=await fetch('/api/client/visitor-send-access',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:'{}'});
        const sendData=await sendResponse.json().catch(()=>({}));
        emailMode=sendData?.combined===true?'combined':'separate';
        showMode('verify');
      }catch(_){/* mantém o texto neutro da tela de confirmação */}
    }
    let resetToken=null;
    let entryParam='';
    try {
      const authUrl=new URL(window.location.href);
      resetToken=authUrl.searchParams.get('token');
      entryParam=String(authUrl.searchParams.get('entry')||'').trim();
      /* Link do e-mail único: abre a confirmação com o código já preenchido.
         O código é retirado da barra de endereço logo após a leitura (não fica
         no histórico nem no link compartilhado). */
      if(entryParam==='confirmar-email'){
        pendingEmail=String(authUrl.searchParams.get('email')||'').trim();
        prefillCode=String(authUrl.searchParams.get('code')||'').trim();
        authUrl.searchParams.delete('entry');
        authUrl.searchParams.delete('email');
        authUrl.searchParams.delete('code');
        window.history.replaceState(null,'',authUrl.pathname+authUrl.search+authUrl.hash);
      }else if(entryParam==='agendar'){
        authUrl.searchParams.delete('entry');
        window.history.replaceState(null,'',authUrl.pathname+authUrl.search+authUrl.hash);
      }
      if(resetToken){
        authUrl.searchParams.delete('token');
        authUrl.searchParams.delete('auth-reset');
        window.history.replaceState(null,'',authUrl.pathname+authUrl.search+authUrl.hash);
      }
    } catch (_) {}
    $('eddu-neon-signup-mode').addEventListener('click',()=>{pendingEmail=$('eddu-neon-email').value;pendingPassword=$('eddu-neon-password').value;showMode('signup');});
    $('eddu-neon-visitor-mode').addEventListener('click',()=>{pendingEmail=$('eddu-neon-email').value;showMode('visitor');});
    $('eddu-neon-choice-login').addEventListener('click',()=>{showMode('login');});
    $('eddu-neon-choice-visitor').addEventListener('click',()=>{showMode('visitor');});
    $('eddu-neon-forgot').addEventListener('click',()=>{pendingEmail=$('eddu-neon-email').value;showMode('forgot');});
    $('eddu-neon-back').addEventListener('click',()=>{showMode(entryParam==='agendar'?'choice':'login');});
    $('eddu-neon-resend').addEventListener('click',async()=>{
      const button=$('eddu-neon-resend'),errorNode=$('eddu-neon-auth-error');button.disabled=true;errorNode.textContent='';
      try{
        await window.EDDU_NEON_SEND_VERIFY(pendingEmail||$('eddu-neon-email').value);
        errorNode.textContent='Código reenviado. Confira a caixa de entrada e o spam.';
      }catch(error){errorNode.textContent=String(error?.message||error);}
      finally{button.disabled=false;}
    });
    /* Defeito 22:05 (a) — o diálogo abria sozinho sobre a tela inicial e não
       tinha como fechar (nem Escape, nem toque fora): a tela inicial não
       podia ser vista sem entrar. Dispensar só fecha o diálogo: o login
       continua obrigatório para qualquer dado — a próxima ação que precisa
       de sessão reabre o diálogo. O botão "Entrar" da tela inicial reabre. */
    const dismiss=()=>{overlay.remove();};
    $('eddu-neon-dismiss').addEventListener('click',dismiss);
    overlay.addEventListener('click',event=>{if(event.target===overlay)dismiss();});
    document.addEventListener('keydown',function onAuthEscape(event){
      if(event.key!=='Escape')return;
      if(!document.getElementById('eddu-neon-auth-overlay')){document.removeEventListener('keydown',onAuthEscape);return;}
      dismiss();document.removeEventListener('keydown',onAuthEscape);
    });
    $('eddu-neon-verify').addEventListener('click',async()=>{
      const button=$('eddu-neon-verify'),errorNode=$('eddu-neon-auth-error');button.disabled=true;errorNode.textContent='';
      try{
        await window.EDDU_NEON_VERIFY_EMAIL(pendingEmail||$('eddu-neon-email').value,$('eddu-neon-otp').value);
        try{await window.EDDU_NEON_SIGNIN(pendingEmail||$('eddu-neon-email').value,pendingPassword||$('eddu-neon-password').value)}catch(_){}
        const session=await window.EDDU_NEON_REFRESH_SESSION();
        if(!session)throw new Error('Sessão não encontrada após confirmação.');
        if(window.__EDDU_USER_ROLE==='client_unlinked')await linkClient();
        await finishClientLogin();
      }catch(error){errorNode.textContent=String(error?.message||error);}
      finally{button.disabled=false;}
    });
    $('eddu-neon-auth-form').addEventListener('submit',async event=>{
      event.preventDefault();
      if(mode==='choice'||mode==='expired')return;
      const button=$('eddu-neon-login'),errorNode=$('eddu-neon-auth-error');
      const email=$('eddu-neon-email').value.trim(),password=$('eddu-neon-password').value;
      if(email)pendingEmail=email;
      if(password)pendingPassword=password;
      button.disabled=true;errorNode.textContent='';
      try{
        if(mode==='forgot'){
          if(!email)throw new Error('Informe seu e-mail.');
          const redirectTo=new URL(window.location.pathname,window.location.origin);
          redirectTo.searchParams.set('auth-reset','1');
          await window.EDDU_NEON_REQUEST_PASSWORD_RESET(email,redirectTo.toString());
          errorNode.textContent='Se este e-mail estiver cadastrado, o link de redefinição será enviado. Verifique também a caixa de spam.';
          return;
        }
        if(mode==='reset'){
          if(!resetToken)throw new Error('Link de redefinição inválido ou expirado. Solicite um novo link.');
          const newPassword=$('eddu-neon-password').value;
          const confirmPassword=$('eddu-neon-confirm').value;
          if(newPassword.length<8)throw new Error('A nova senha deve ter pelo menos 8 caracteres.');
          if(newPassword!==confirmPassword)throw new Error('As senhas não conferem.');
          await window.EDDU_NEON_RESET_PASSWORD(resetToken,newPassword);
          resetToken=null;
          pendingEmail='';
          pendingPassword='';
          showMode('login');
          errorNode.textContent='Senha atualizada. Entre com seu e-mail e a nova senha.';
          return;
        }
        if(mode==='signup'){
          const name=$('eddu-neon-name').value.trim();if(!name)throw new Error('Informe seu nome completo.');
          await window.EDDU_NEON_SIGNUP(name,email,password);
          showMode('verify');return;
        }
        if(mode==='visitor'){
          const name=$('eddu-neon-name').value.trim();
          const phone=$('eddu-neon-phone').value.trim();
          const consent=$('eddu-neon-consent').checked;
          if(!name||name.split(' ').filter(p=>p.length>=2).length<2)throw new Error('Informe seu nome completo.');
          if(!consent)throw new Error('Autorize o uso do seu e-mail e WhatsApp para continuar.');
          const startResponse=await fetch('/api/client/visitor-start',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,email,phone,consent})});
          const startData=await startResponse.json().catch(()=>({}));
          if(!startResponse.ok||!startData.ok){
            if(startData.error==='EMAIL_ALREADY_HAS_ACCESS')throw new Error(startData.message||'Você já tem acesso — entre com seu e-mail e senha ou toque em Esqueci minha senha.');
            if(startData.error==='TOO_MANY_ATTEMPTS')throw new Error('Muitas tentativas. Aguarde um pouco e tente de novo.');
            throw new Error('Não foi possível criar o acesso de visitante. Confira os dados e tente de novo.');
          }
          pendingPassword=startData.initialPassword;
          await window.EDDU_NEON_SIGNUP(name,email,startData.initialPassword);
          showMode('verify');
          discoverEmailMode();
          return;
        }
        if(mode==='complete-profile'){
          const cpf=$('eddu-neon-cpf').value;
          const birthDate=$('eddu-neon-birth').value;
          const token=await getJwtToken();
          const response=await fetch('/api/client/complete-profile',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({cpf,birthDate})});
          const payload=await response.json().catch(()=>({}));
          if(!response.ok||!payload.ok){
            if(payload.error==='INVALID_CPF')throw new Error('CPF inválido. Confira os números.');
            if(payload.error==='INVALID_BIRTH_DATE')throw new Error('Data de nascimento inválida.');
            if(payload.error==='CPF_ALREADY_IN_USE')throw new Error('Este CPF já está em outro cadastro. Fale com o salão.');
            throw new Error('Não foi possível salvar. Tente de novo.');
          }
          overlay.remove();dispatch('eddu-neon-client-authenticated',{clientId:window.__EDDU_CLIENT_PROFILE?.id});
          await window.EDDU_CLIENT_REFRESH?.();return;
        }
        if(mode==='change-password'){
          const current=$('eddu-neon-current').value;
          const newPassword=$('eddu-neon-password').value;
          const confirm=$('eddu-neon-confirm').value;
          if(newPassword.length<8)throw new Error('A nova senha deve ter pelo menos 8 caracteres.');
          if(newPassword!==confirm)throw new Error('As senhas não conferem.');
          if(newPassword===current)throw new Error('A nova senha precisa ser diferente da inicial.');
          await window.EDDU_NEON_CHANGE_PASSWORD(current,newPassword);
          const token=await getJwtToken();
          await fetch('/api/client/complete-profile',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({passwordChanged:true})});
          pendingPassword=newPassword;
          await finishClientLogin();
          return;
        }
        await window.EDDU_NEON_SIGNIN(email,password);
        const session=await window.EDDU_NEON_REFRESH_SESSION();
        if(!session)throw new Error('A autenticação não retornou uma sessão válida.');
        const role=window.__EDDU_USER_ROLE;
        if(['admin','owner','super_admin','administrator','professional','manager','receptionist','finance'].includes(String(role||'').toLowerCase())){
          overlay.remove();dispatch('eddu-neon-authenticated',{authenticated:true,role});
          if(typeof window.EDDU_NEON_SYNC==='function')await window.EDDU_NEON_SYNC();
          return;
        }
        if(role==='client'){
          await finishClientLogin();return;
        }
        if(role==='client_unverified'){
          await window.EDDU_NEON_SEND_VERIFY(email);showMode('verify');return;
        }
        if(role==='client_unlinked'){
          await linkClient();await finishClientLogin();return;
        }
        throw new Error('Este acesso não possui perfil ativo no ED & DU.');
      }catch(error){errorNode.textContent=String(error?.message||error);}
      finally{button.disabled=false;}
    });
    showMode(resetToken?'reset':entryParam==='confirmar-email'?'verify':entryParam==='agendar'?'choice':'login');
  }
  window.__EDDU_NEON_AUTH_REQUIRED=showLogin;
  start();
})();