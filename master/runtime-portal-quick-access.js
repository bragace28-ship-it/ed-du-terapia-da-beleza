/* ED & DU — integração da espiral com o menu Acesso rápido.
   Aguarda o fim da abertura e a sessão profissional antes de rolar; nunca
   altera a autenticação e nunca executa na área do cliente. */
(function(){
 'use strict';
 var KEY='eddu_portal_open_quick_access_pending_v1';
 var attempted=false;
 function pending(){try{return sessionStorage.getItem(KEY)==='1';}catch(e){return false;}}
 function hasStaffSession(){
  var role=String(window.__EDDU_USER_ROLE||'').toLowerCase();
  return !!window.__EDDU_NEON_SESSION && ['admin','owner','super_admin','administrator','professional','manager','receptionist','finance'].includes(role);
 }
 function isProfessionalArea(){
  var client=document.getElementById('client');
  var professional=document.getElementById('professional');
  return !!professional && professional.classList.contains('active') &&
    !(client && client.classList.contains('active'));
 }
 function reveal(){
  if(!pending()||attempted||!hasStaffSession()||!isProfessionalArea())return;
  var quick=document.querySelector('#eddu-old-home .eddu-gold-quick');
  if(!quick)return;
  attempted=true;
  requestAnimationFrame(function(){requestAnimationFrame(function(){
   if(!isProfessionalArea())return;
   quick.scrollIntoView({behavior:'smooth',block:'center'});
   try{sessionStorage.removeItem(KEY);}catch(e){}
  });});
 }
 function onPortalFinished(){try{sessionStorage.setItem(KEY,'1');}catch(e){}reveal();}
 window.addEventListener('eddu:portal-finished',onPortalFinished);
 window.addEventListener('eddu-neon-authenticated',reveal);
 window.addEventListener('eddu-neon-session-changed',reveal);
 window.addEventListener('eddu-neon-ready',reveal);
 var observer=new MutationObserver(reveal);
 observer.observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['class']});
 if(window.__EDDU_PORTAL_DONE)onPortalFinished();
 window.EDDU_PORTAL_QUICK_ACCESS_READY=true;
 window.addEventListener('pagehide',function(){observer.disconnect();},{once:true});
})();
