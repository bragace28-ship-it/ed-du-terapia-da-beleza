/* ED & DU — Integração Portal Cósmico -> Acesso rápido (V46).
   Preserva o artefato visual aprovado: executa após a autenticação profissional,
   sem contornar login e sem interferir na área do cliente. */
(function(){
 'use strict';
 var KEY='eddu_portal_open_quick_access_pending_v1';
 var attempted=false;
 function pending(){try{return sessionStorage.getItem(KEY)==='1';}catch(e){return false;}}
 function hasSession(){return !!window.__EDDU_NEON_SESSION;}
 function isProfessionalArea(){
  var client=document.getElementById('client');
  var professional=document.getElementById('professional');
  return !!professional && professional.classList.contains('active') &&
    !(client && client.classList.contains('active'));
 }
 function reveal(){
  if(!pending() || attempted || !hasSession() || !isProfessionalArea())return;
  var quick=document.querySelector('#eddu-old-home .eddu-gold-quick');
  if(!quick)return;
  attempted=true;
  requestAnimationFrame(function(){requestAnimationFrame(function(){
   if(!isProfessionalArea())return;
   quick.scrollIntoView({behavior:'smooth',block:'center'});
   try{sessionStorage.removeItem(KEY);}catch(e){}
  });});
 }
 function onPortalFinished(){try{sessionStorage.setItem(KEY,'1');}catch(e){} reveal();}
 window.addEventListener('eddu:portal-finished',onPortalFinished);
 window.addEventListener('eddu-neon-session-changed',reveal);
 window.addEventListener('eddu-neon-ready',reveal);
 var observer=new MutationObserver(reveal);
 observer.observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['class']});
 window.addEventListener('pagehide',function(){observer.disconnect();},{once:true});
})();
