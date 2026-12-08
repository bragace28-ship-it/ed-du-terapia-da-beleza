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
  /* Portal cósmico: o login nunca aparece antes nem durante a vinheta.
     Espera o sinal eddu-portal-done (ou 10s, se o portal falhar) para
     criar o diálogo — a espiral é sempre a primeira coisa visível.
     showLogin é chamado também pelos runtimes (401/sessão ausente). */
  let loginPending=false;
  function waitPortalDone(){
    if(window.__EDDU_PORTAL_DONE)return Promise.resolve();
    return new Promise(function(resolve){
      let done=false;
      const ok=function(){if(done)return;done=true;resolve();};
      window.addEventListener('eddu-portal-done',ok,{once:true});
      setTimeout(ok,10000);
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
    style.textContent='#eddu-neon-auth-overlay{position:fixed;inset:0;z-index:2147483000;background:rgba(20,15,24,.72);display:flex;align-items:center;justify-content:center;padding:18px}#eddu-neon-auth-card{position:relative;width:min(440px,100%);max-height:92vh;overflow:auto;background:#fff;color:#242027;border-radius:20px;padding:24px;box-shadow:0 20px 70px rgba(0,0,0,.3);font-family:inherit}#eddu-neon-auth-card h2{margin:0 0 8px;color:#64229c}#eddu-neon-auth-card p{margin:0 0 16px;color:#6d6870;font-size:13px}.eddu-auth-field{display:grid;gap:6px;margin:10px 0}.eddu-auth-field label{font-size:12px;font-weight:700}.eddu-auth-field input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #d9d4dc;border-radius:10px;min-height:44px}.eddu-auth-actions{display:grid;gap:9px;margin-top:16px}.eddu-auth-actions button{padding:13px;border:0;border-radius:10px;background:#6d3a86;color:white;font-weight:700;cursor:pointer;min-height:44px}.eddu-auth-actions button.secondary{background:#f2ebf6;color:#64229c;border:1px solid #dfd2e8}.eddu-auth-actions button:disabled{opacity:.6;cursor:wait}.eddu-auth-error{min-height:20px;color:#b42318;font-size:13px}.eddu-auth-hidden{display:none!important}#eddu-neon-auth-close{position:absolute;top:8px;right:10px;border:0;background:transparent;font-size:26px;line-height:1;color:#6d6870;cursor:pointer;padding:8px}';
    document.head.appendChild(style);
    const overlay=document.createElement('div');overlay.id='eddu-neon-auth-overlay';
    overlay.innerHTML='<section id="eddu-neon-auth-card" role="dialog" aria-modal="true" aria-labelledby="eddu-neon-auth-title">'+
      '<h2 id="eddu-neon-auth-title">Entrar no ED & DU</h2><button id="eddu-neon-close" type="button" aria-label="Fechar">×</button><p id="eddu-neon-auth-description">Entre com sua conta profissional ou cliente. Os dados de cada perfil são separados.</p>'+
      '<form id="eddu-neon-auth-form">'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-name-wrap"><label for="eddu-neon-name">Nome completo</label><input id="eddu-neon-name" autocomplete="name" maxlength="160"></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-phone-wrap"><label for="eddu-neon-phone">WhatsApp</label><input id="eddu-neon-phone" autocomplete="tel" maxlength="40"></div>'+
      '<div class="eddu-auth-field" id="eddu-neon-email-wrap"><label for="eddu-neon-email">E-mail</label><input id="eddu-neon-email" type="email" autocomplete="username" required></div>'+
      '<div class="eddu-auth-field" id="eddu-neon-password-wrap"><label id="eddu-neon-password-label" for="eddu-neon-password">Senha</label><input id="eddu-neon-password" type="password" autocomplete="current-password" minlength="8" required></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-confirm-wrap"><label for="eddu-neon-confirm">Confirmar nova senha</label><input id="eddu-neon-confirm" type="password" autocomplete="new-password" minlength="8"></div>'+
      '<div class="eddu-auth-field eddu-auth-hidden" id="eddu-neon-otp-wrap"><label for="eddu-neon-otp">Código enviado por e-mail</label><input id="eddu-neon-otp" inputmode="numeric" autocomplete="one-time-code" maxlength="10"></div>'+
      '<div id="eddu-neon-auth-error" class="eddu-auth-error" role="alert"></div>'+
      '<div class="eddu-auth-actions"><button id="eddu-neon-login" type="submit">Entrar e sincronizar</button>'+
      '<button id="eddu-neon-signup-mode" class="secondary" type="button">Criar acesso de cliente</button>'+
      '<button id="eddu-neon-forgot" class="secondary" type="button">Esqueci minha senha</button>'+
      '<button id="eddu-neon-verify" class="secondary eddu-auth-hidden" type="button">Confirmar e-mail</button>'+
      '<button id="eddu-neon-back" class="secondary eddu-auth-hidden" type="button">Voltar ao login</button>'+
      '<button id="eddu-neon-dismiss" class="secondary" type="button">Continuar sem entrar</button></div></form></section>';
    document.body.appendChild(overlay);
    if(errorMessage){const errorNode=overlay.querySelector('#eddu-neon-auth-error');if(errorNode)errorNode.textContent=String(errorMessage);}
    const $=id=>overlay.querySelector('#'+id);
    const toggle=(id,on)=>$(id).classList.toggle('eddu-auth-hidden',!on);
    let mode='login',pendingEmail='',pendingPassword='';
    function showMode(next){
      mode=next;
      const titles={login:'Entrar no ED & DU',signup:'Criar acesso de cliente',verify:'Confirmar e-mail',forgot:'Recuperar senha',reset:'Definir nova senha'};
      const descriptions={
        login:'Entre com sua conta profissional ou cliente.',
        signup:'Informe seus dados para criar uma conta de cliente. O e-mail será confirmado por código.',
        verify:'Digite o código recebido no e-mail para vincular o cadastro do salão.',
        forgot:'Informe seu e-mail. Caso exista uma conta, enviaremos um link seguro para redefinir a senha.',
        reset:'Escolha uma nova senha com pelo menos 8 caracteres.'
      };
      $('eddu-neon-auth-title').textContent=titles[next]||titles.login;
      $('eddu-neon-auth-description').textContent=descriptions[next]||descriptions.login;
      toggle('eddu-neon-name-wrap',next==='signup'||next==='verify');
      toggle('eddu-neon-phone-wrap',next==='signup'||next==='verify');
      toggle('eddu-neon-email-wrap',next!=='reset');
      toggle('eddu-neon-password-wrap',['login','signup','reset'].includes(next));
      toggle('eddu-neon-confirm-wrap',next==='reset');
      toggle('eddu-neon-otp-wrap',next==='verify');
      toggle('eddu-neon-signup-mode',next==='login');
      toggle('eddu-neon-forgot',next==='login');
      toggle('eddu-neon-verify',next==='verify');
      toggle('eddu-neon-back',next!=='login');
      $('eddu-neon-email').required=next!=='reset';
      $('eddu-neon-name').required=next==='signup'||next==='verify';
      $('eddu-neon-otp').required=next==='verify';
      $('eddu-neon-password').required=['login','signup','reset'].includes(next);
      $('eddu-neon-confirm').required=next==='reset';
      $('eddu-neon-password').autocomplete=next==='login'?'current-password':'new-password';
      $('eddu-neon-password-label').textContent=next==='reset'?'Nova senha':'Senha';
      $('eddu-neon-login').textContent=next==='signup'?'Criar conta e enviar código':next==='forgot'?'Enviar link de redefinição':next==='reset'?'Salvar nova senha':'Entrar e sincronizar';
      $('eddu-neon-email').value=pendingEmail||$('eddu-neon-email').value;
      $('eddu-neon-password').value='';
      $('eddu-neon-confirm').value='';
    }
    async function linkClient(){
      const session=await window.EDDU_NEON_REFRESH_SESSION();
      if(!session)throw new Error('Sessão não encontrada após confirmação.');
      const token=await getJwtToken();
      const response=await fetch('/api/client/link',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({name:$('eddu-neon-name').value.trim(),phone:$('eddu-neon-phone').value.trim()})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||!payload.ok)throw new Error(payload.error||'Não foi possível vincular o cadastro do cliente.');
      window.__EDDU_USER_ROLE='client';window.__EDDU_CLIENT_LINKED=true;window.__EDDU_CLIENT_PROFILE=payload.client;
      overlay.remove();dispatch('eddu-neon-client-authenticated',{clientId:payload.client?.id});
      await window.EDDU_CLIENT_REFRESH?.();
    }
    let resetToken=null;
    try {
      const authUrl=new URL(window.location.href);
      resetToken=authUrl.searchParams.get('token');
      if(resetToken){
        authUrl.searchParams.delete('token');
        authUrl.searchParams.delete('auth-reset');
        window.history.replaceState(null,'',authUrl.pathname+authUrl.search+authUrl.hash);
      }
    } catch (_) {}
    $('eddu-neon-signup-mode').addEventListener('click',()=>{pendingEmail=$('eddu-neon-email').value;pendingPassword=$('eddu-neon-password').value;showMode('signup');});
    $('eddu-neon-forgot').addEventListener('click',()=>{pendingEmail=$('eddu-neon-email').value;showMode('forgot');});
    $('eddu-neon-back').addEventListener('click',()=>{showMode('login');});
    $('eddu-neon-verify').addEventListener('click',async()=>{
      const button=$('eddu-neon-verify'),errorNode=$('eddu-neon-auth-error');button.disabled=true;errorNode.textContent='';
      try{
        await window.EDDU_NEON_VERIFY_EMAIL(pendingEmail||$('eddu-neon-email').value,$('eddu-neon-otp').value);
        try{await window.EDDU_NEON_SIGNIN(pendingEmail||$('eddu-neon-email').value,pendingPassword||$('eddu-neon-password').value)}catch(_){}
        const session=await window.EDDU_NEON_REFRESH_SESSION();
        if(window.__EDDU_USER_ROLE==='client'){overlay.remove();dispatch('eddu-neon-client-authenticated',{clientId:window.__EDDU_CLIENT_PROFILE?.id});return;}
        await linkClient();
      }catch(error){errorNode.textContent=String(error?.message||error);}
      finally{button.disabled=false;}
    });
    $('eddu-neon-auth-form').addEventListener('submit',async event=>{
      event.preventDefault();
      const button=$('eddu-neon-login'),errorNode=$('eddu-neon-auth-error');
      const email=$('eddu-neon-email').value.trim(),password=$('eddu-neon-password').value;
      pendingEmail=email;pendingPassword=password;button.disabled=true;errorNode.textContent='';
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
          overlay.remove();dispatch('eddu-neon-client-authenticated',{clientId:window.__EDDU_CLIENT_PROFILE?.id});
          await window.EDDU_CLIENT_REFRESH?.();return;
        }
        if(role==='client_unverified'){
          await window.EDDU_NEON_SEND_VERIFY(email);showMode('verify');return;
        }
        if(role==='client_unlinked'){
          await linkClient();return;
        }
        throw new Error('Este acesso não possui perfil ativo no ED & DU.');
      }catch(error){errorNode.textContent=String(error?.message||error);}
      finally{button.disabled=false;}
    });
    /* Dispensar o login: fecha o diálogo para a tela inicial poder ser
       vista sem entrar (×, "Continuar sem entrar", Escape ou toque fora
       do cartão). Entrar continua obrigatório para ações que exigem
       sessão — os runtimes reabrem o diálogo quando preciso. */
    function dismissLogin(){
      window.__EDDU_NEON_LOGIN_DISMISSED=true;
      document.removeEventListener('keydown',onLoginKeyDown);
      overlay.remove();
      dispatch('eddu-neon-login-dismissed',{});
    }
    function onLoginKeyDown(event){
      if(event.key!=='Escape')return;
      if(!document.getElementById('eddu-neon-auth-overlay')){document.removeEventListener('keydown',onLoginKeyDown);return;}
      dismissLogin();
    }
    $('eddu-neon-close').addEventListener('click',dismissLogin);
    $('eddu-neon-dismiss').addEventListener('click',dismissLogin);
    overlay.addEventListener('click',function(event){if(event.target===overlay)dismissLogin();});
    document.addEventListener('keydown',onLoginKeyDown);
    showMode(resetToken?'reset':'login');
  }
  window.__EDDU_NEON_AUTH_REQUIRED=showLogin;
  start();
})();