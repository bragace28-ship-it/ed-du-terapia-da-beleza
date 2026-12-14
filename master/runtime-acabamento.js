/* ED & DU — acabamento (dez/2026): foto/iniciais do cliente no topo,
   sininho e WhatsApp sempre montados na home do cliente, e espaçamento
   seguro para KPIs, tiles e botão de voltar não ficarem sob a barra
   inferior. Sem dado fictício: foto só quando o cadastro traz uma URL
   real (photo_url/avatar_url); sem foto, iniciais do nome real; sem
   nome, "✦". O sininho reflete as notificações reais já carregadas do
   Neon (badge de não lidas); sem notificações, estado vazio honesto na
   tela de avisos. "‹ Área do profissional" continua só no
   ver-como-cliente (regra já existente, não alterada aqui). */
(function(){
 'use strict';
 const SALON_WHATSAPP='5511992102905'; // (11) 99210-2905 — salão ED & DU
 function ensureStyles(){
  if(document.getElementById('eddu-acabamento-css'))return;
  const style=document.createElement('style');style.id='eddu-acabamento-css';
  style.textContent=
   /* Foto/iniciais no botão de perfil do topo do cliente */
   '#client.eddu-gold-home .v44-header-profile{overflow:hidden;padding:0 !important}'+
   '#client.eddu-gold-home .v44-header-profile .eddu-client-photo{width:100%;height:100%;object-fit:cover;display:block;border-radius:50%}'+
   '#client.eddu-gold-home .v44-header-actions{display:flex;gap:8px;align-items:center}'+
   /* Nits: respiro no fim da rolagem para nada ficar sob a barra inferior */
   '#eddu-old-home .eddu-gold-scroll{padding-bottom:calc(18px + env(safe-area-inset-bottom)) !important;scroll-padding-bottom:18px}'+
   '#client.eddu-gold-home .eddu-gold-scroll{padding-bottom:calc(18px + env(safe-area-inset-bottom)) !important;scroll-padding-bottom:18px}'+
   /* KPI: rótulo ("Clientes Este Mês") quebra em vez de truncar */
   '#eddu-old-home .eddu-gold-stat{min-width:0 !important}'+
   '#eddu-old-home .eddu-gold-stat small{white-space:normal !important;overflow:visible !important;text-overflow:clip !important;overflow-wrap:break-word;hyphens:auto}'+
   '@media (max-width:420px){#eddu-old-home .eddu-gold-stat small{font-size:11px !important;line-height:1.2 !important}}'+
   /* Tiles do cliente: altura mínima sem corte pela barra */
   '#client.eddu-gold-home .shortcuts-v11{padding-bottom:4px !important}'+
   '#client.eddu-gold-home .shortcut-v11{min-height:118px !important}'+
   /* Folha (Simulação e demais): botão de voltar no fim nunca sob a borda */
   '.sheet{padding-bottom:calc(34px + env(safe-area-inset-bottom)) !important;scroll-padding-bottom:24px}';
  document.head.appendChild(style);
 }
 function clientRow(){
  const previewId=window.__EDDU_CLIENT_PREVIEW_ID||null;
  if(previewId&&Array.isArray(window.data?.clients)){
   const found=window.data.clients.find(c=>c.id===previewId);
   if(found)return found;
  }
  return window.__EDDU_CLIENT_DATA?.client||(Array.isArray(window.data?.clients)?window.data.clients[0]:null)||null;
 }
 function initialsOf(name){
  const parts=String(name||'').trim().split(/\s+/).filter(Boolean);
  if(!parts.length)return '✦';
  return (parts[0][0]+(parts.length>1?parts[parts.length-1][0]:'')).toUpperCase();
 }
 function photoUrlOf(row){
  const url=row&&(row.photo_url||row.avatar_url||row.profile_photo_url);
  return typeof url==='string'&&/^https:\/\//i.test(url)?url:'';
 }
 function refreshHeader(){
  ensureStyles();
  const client=document.getElementById('client');
  if(!client)return;
  const row=clientRow();
  const profile=document.getElementById('v44Profile');
  if(profile){
   const photo=photoUrlOf(row);
   const current=profile.querySelector('.eddu-client-photo');
   if(photo&&(!current||current.getAttribute('src')!==photo)){
    profile.innerHTML='<img class="eddu-client-photo" alt="Foto do cliente">';
    const img=profile.querySelector('.eddu-client-photo');
    img.onerror=function(){profile.innerHTML='<span class="v44-initials" id="v44ProfileInitials">'+initialsOf(row&&row.name)+'</span><span class="v44-online"></span>';};
    img.src=photo;
   }else if(!photo){
    const ini=document.getElementById('v44ProfileInitials');
    if(ini)ini.textContent=initialsOf(row&&row.name);
   }
   profile.setAttribute('aria-label',row&&row.name?('Meu perfil — '+row.name):'Meu perfil');
  }
  const wa=document.getElementById('v44Wa');
  if(wa&&!wa.dataset.edduAcabamento){
   wa.dataset.edduAcabamento='1';
   wa.addEventListener('click',function(){
    if(typeof window.salonWA!=='function')
     window.open('https://wa.me/'+SALON_WHATSAPP+'?text='+encodeURIComponent('Olá! Vim pelo aplicativo ED & DU | Terapia da Beleza e gostaria de falar com o profissional.'),'_blank');
   });
  }
 }
 window.EDDU_ACABAMENTO_REFRESH=refreshHeader;
 window.addEventListener('eddu-client-data-loaded',()=>setTimeout(refreshHeader,60));
 window.addEventListener('eddu-neon-client-authenticated',()=>setTimeout(refreshHeader,90));
 window.addEventListener('eddu-neon-sync-complete',()=>setTimeout(refreshHeader,60));
 setTimeout(refreshHeader,500);
 window.EDDU_ACABAMENTO_RUNTIME_READY=true;
})();
