/* ED & DU — ajustes do teste real (14/12/2026, prints do Carlos).
   1) Cartão fidelidade: lótus (logo) de um lado, nome do salão organizado
      do outro, sem sobreposição; cores e regra de pontos mantidas.
   2) IA: o Assistente da equipe NÃO aparece na área do cliente. No lugar,
      uma assistente só do cliente (agendamento e dúvidas, contexto
      restrito via /api/client-assistant).
   3) Home do profissional: IA no centro e os 6 atalhos ao redor, em
      círculo (ideia do Carlos) — nada coberto, barra inferior livre.
      Fora da home, o botão dourado flutuante continua acima da barra.
   4) Botões de fechar (×) sempre dentro do enquadramento em 390px. */
(function(){
 'use strict';
 var SALON_WHATSAPP='5511992102905';
 function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

 function ensureStyles(){
  if(document.getElementById('eddu-ajustes-css'))return;
  var s=document.createElement('style');s.id='eddu-ajustes-css';
  s.textContent=[
   /* 1) Cartão fidelidade: logo à esquerda, nome do salão à direita. */
   '.eddu-identity-points{display:grid !important;grid-template-columns:88px 1fr;column-gap:12px;align-items:center}',
   '.eddu-identity-points .eddu-ip-lotus{grid-column:1;grid-row:1;width:88px !important;margin:0 !important;justify-self:center}',
   '.eddu-identity-points .eddu-ip-viphead{grid-column:2;grid-row:1;flex-direction:column;align-items:flex-end !important;text-align:right;gap:6px !important}',
   '.eddu-identity-points .eddu-ip-brand{text-align:right}',
   '.eddu-identity-points .eddu-ip-head,.eddu-identity-points .eddu-ip-bar,.eddu-identity-points .eddu-ip-rule,.eddu-identity-points .eddu-ip-caption{grid-column:1/-1}',
   /* 3) Órbita de atalhos com a IA no centro (home do profissional). */
   '#eddu-old-home .eddu-gold-pills.eddu-orbit{position:relative;display:block !important;height:352px;margin:4px auto 8px;max-width:372px}',
   '#eddu-old-home .eddu-orbit .eddu-gold-pill{position:absolute;left:50%;top:50%;width:106px;min-height:78px;flex-direction:column;justify-content:center;text-align:center;white-space:normal !important;font-size:13px !important;line-height:1.15;padding:8px 6px !important;gap:5px !important}',
   '#eddu-old-home .eddu-orbit .eddu-gold-pill:nth-child(1){transform:translate(-50%,-50%) translate(0,-122px)}',
   '#eddu-old-home .eddu-orbit .eddu-gold-pill:nth-child(2){transform:translate(-50%,-50%) translate(116px,-62px)}',
   '#eddu-old-home .eddu-orbit .eddu-gold-pill:nth-child(3){transform:translate(-50%,-50%) translate(116px,62px)}',
   '#eddu-old-home .eddu-orbit .eddu-gold-pill:nth-child(4){transform:translate(-50%,-50%) translate(0,122px)}',
   '#eddu-old-home .eddu-orbit .eddu-gold-pill:nth-child(5){transform:translate(-50%,-50%) translate(-116px,62px)}',
   '#eddu-old-home .eddu-orbit .eddu-gold-pill:nth-child(6){transform:translate(-50%,-50%) translate(-116px,-62px)}',
   '#eddu-orbit-ai{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:108px;height:108px;border-radius:50%;border:2px solid #f7e08a;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 35%,#d4af37 65%,#b8912a 100%);color:#2a1245;font:inherit;font-weight:900;font-size:15px;line-height:1.2;cursor:pointer;box-shadow:0 12px 24px rgba(90,65,20,.45),0 5px 0 #7a5f12,inset 0 2px 4px rgba(255,255,255,.8);z-index:2}',
   '#eddu-orbit-ai small{display:block;font-size:11px;font-weight:800}',
   '#eddu-orbit-ai:active{transform:translate(-50%,-48%)}',
   /* 2) Botão da assistente do cliente (só na área do cliente). */
   '#eddu-client-assistant-fab{position:fixed;right:14px;left:auto;bottom:calc(168px + env(safe-area-inset-bottom));z-index:1002;display:flex;align-items:center;gap:6px;padding:10px 14px;border:1px solid #f7e08a;border-radius:999px;background:linear-gradient(165deg,#fbeea9 0%,#f3d97a 35%,#d4af37 65%,#b8912a 100%);color:#2a1245;font:inherit;font-size:14px;font-weight:800;cursor:pointer;box-shadow:0 10px 22px rgba(0,0,0,.35),0 4px 0 #7a5f12}',
   '#eddu-client-assistant-fab[hidden]{display:none}',
   /* 4) Fechar (×) sempre dentro da tela: folha nunca passa da largura
      do aparelho e o × fica fixo no topo da folha ao rolar. */
   '#shade .sheet{box-sizing:border-box;max-width:100vw !important}',
   '#shade .sheet>.close,#shade .sheet>.master-sheet-close{position:sticky !important;top:6px !important;float:right !important;right:auto !important;margin:0 0 8px 10px !important;width:44px;height:44px;z-index:20;flex:0 0 auto}'
  ].join('\n');
  document.head.appendChild(s);
 }

 /* ---------- Órbita na home do profissional ---------- */
 function mountOrbit(){
  var pills=document.querySelector('#eddu-old-home .eddu-gold-pills');
  if(!pills||pills.classList.contains('eddu-orbit'))return;
  if(pills.querySelectorAll('.eddu-gold-pill').length!==6)return;
  pills.classList.add('eddu-orbit');
  var ai=document.createElement('button');
  ai.id='eddu-orbit-ai';ai.type='button';
  ai.setAttribute('aria-label','Abrir o assistente do salão');
  ai.innerHTML='✨ IA<small>Assistente</small>';
  ai.addEventListener('click',function(){if(typeof window.openSheet==='function')window.openSheet('assistant');});
  pills.appendChild(ai);
 }

 /* ---------- Assistente do cliente ---------- */
 var cState={messages:[],history:[],sending:false,draft:'',retry:''};
 function clientView(){
  var msgs=cState.messages.length?cState.messages.map(function(m,i){
   var cls=m.kind==='user'?'user':(m.kind==='err'?'err':(m.kind==='thinking'?'ai thinking':'ai'));
   var retry=m.retry&&i===cState.messages.length-1&&!cState.sending
    ?'<div><button type="button" class="eddu-assistant-retry" onclick="window.edduClientAssistantRetry()">Tentar de novo</button></div>':'';
   return '<div class="eddu-assistant-msg '+cls+'"'+(m.kind==='thinking'?' role="status" aria-live="polite"':'')+'>'+esc(m.text)+retry+'</div>';
  }).join(''):'<p class="sub">Oi! Posso ajudar você a escolher um serviço, ver preços e durações, entender seus pontos e agendar seu atendimento.</p>';
  return '<h2>✨ Assistente ED &amp; DU</h2>'
   +'<p class="sub">Sua assistente para agendar e tirar dúvidas. Para falar com a equipe: <a href="https://wa.me/'+SALON_WHATSAPP+'" target="_blank" rel="noopener">WhatsApp do salão</a>.</p>'
   +'<div class="eddu-assistant-msgs" id="eddu-client-assistant-msgs">'+msgs+'</div>'
   +'<div class="eddu-assistant-row"><textarea id="eddu-client-assistant-input" placeholder="Ex.: quanto custa a terapia capilar? como agendo?" oninput="window.edduClientAssistantDraft(this.value)" onkeydown="window.edduClientAssistantKey(event)">'+esc(cState.draft)+'</textarea>'
   +'<button class="btn primary" type="button" onclick="window.edduClientAssistantSend()"'+(cState.sending?' disabled':'')+'>Enviar</button></div>'
   +'<p class="eddu-assistant-note">A assistente pode errar — confira preços e horários no agendamento. Ela não agenda sozinha: o agendamento é pelo botão Agendar atendimento.</p>';
 }
 function rerenderClient(){
  var view=document.getElementById('view');if(!view)return;
  view.innerHTML=clientView();
  var box=document.getElementById('eddu-client-assistant-msgs');
  if(box)box.scrollTop=box.scrollHeight;
 }
 async function sessionHeaders(){
  var result=await window.EDDU_NEON_REFRESH_SESSION?.();
  var session=result?.session||result?.data?.session||result;
  var token=await window.EDDU_NEON_GET_ACCESS_TOKEN?.()||session?.token||session?.accessToken||session?.access_token;
  if(!token)throw new Error('Sessão não disponível. Entre novamente.');
  return {Authorization:'Bearer '+token};
 }
 async function sendClient(retryQuestion){
  if(cState.sending)return;
  var input=document.getElementById('eddu-client-assistant-input');
  var question=(typeof retryQuestion==='string'&&retryQuestion?retryQuestion:(input?input.value:cState.draft)).trim();
  if(!question){try{window.toast?.('Escreva sua pergunta primeiro.');}catch(_){}return;}
  if(question.length>1000){try{window.toast?.('Pergunta muito longa (máximo 1000 caracteres).');}catch(_){}return;}
  cState.draft='';cState.sending=true;cState.retry=question;
  if(!retryQuestion)cState.messages.push({kind:'user',text:question});
  cState.messages.push({kind:'thinking',text:'Pensando…'});
  rerenderClient();
  var data=null,status=0,failed=null;
  var ctl=new AbortController();var timer=setTimeout(function(){ctl.abort();},150000);
  try{
   var headers=await sessionHeaders();
   var r=await fetch('/api/client-assistant',{method:'POST',credentials:'include',signal:ctl.signal,
    headers:Object.assign({'Content-Type':'application/json'},headers),
    body:JSON.stringify({question:question,history:cState.history})});
   status=r.status;data=await r.json().catch(function(){return null;});
   if(!r.ok||!data||!data.ok)failed=new Error((data&&data.detail)||('HTTP_'+status));
  }catch(e){failed=e;}finally{clearTimeout(timer);}
  cState.messages=cState.messages.filter(function(m){return m.kind!=='thinking';});
  if(failed){
   cState.messages.push({kind:'err',retry:true,text:failed.name==='AbortError'
    ?'A assistente demorou demais e a espera foi cancelada. Tente de novo ou fale no WhatsApp do salão (11) 99210-2905.'
    :'Não consegui responder agora: '+String(failed.message||failed).replace(/https?:\/\/\S+/g,'[endereço removido]').slice(0,240)+' Se preferir, fale no WhatsApp do salão (11) 99210-2905.'});
  }else{
   var answer=String(data.answer||'').trim();
   if(!answer){
    cState.messages.push({kind:'err',retry:true,text:'A assistente respondeu vazio desta vez. Não vou inventar uma resposta — toque em “Tentar de novo” ou fale no WhatsApp do salão (11) 99210-2905.'});
   }else{
    cState.messages.push({kind:'ai',text:answer});
    cState.history.push({role:'user',content:question},{role:'assistant',content:answer});
    if(cState.history.length>6)cState.history=cState.history.slice(-6);
    cState.retry='';
   }
  }
  if(cState.messages.length>40)cState.messages=cState.messages.slice(-40);
  cState.sending=false;rerenderClient();
 }
 window.edduClientAssistantDraft=function(v){cState.draft=v;};
 window.edduClientAssistantKey=function(e){if(e&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendClient();}};
 window.edduClientAssistantSend=function(){sendClient();};
 window.edduClientAssistantRetry=function(){if(!cState.sending&&cState.retry)sendClient(cState.retry);};
 window.views=window.views||{};
 window.views.clientAssistant=clientView;

 function injectClientFab(){
  if(document.getElementById('eddu-client-assistant-fab'))return;
  var b=document.createElement('button');
  b.id='eddu-client-assistant-fab';b.type='button';b.hidden=true;
  b.setAttribute('aria-label','Abrir a assistente do cliente');
  b.innerHTML='✨ Assistente';
  b.addEventListener('click',function(){if(typeof window.openSheet==='function')window.openSheet('clientAssistant');});
  document.body.appendChild(b);
 }

 /* Visibilidade: área do cliente nunca mostra o Assistente da equipe;
    home do profissional usa a IA no centro da órbita, sem botão por cima. */
 function refreshVisibility(){
  ensureStyles();mountOrbit();injectClientFab();
  var client=document.getElementById('client');
  var clientActive=!!(client&&client.classList.contains('active'));
  var oldHome=document.getElementById('eddu-old-home');
  var pro=document.getElementById('professional');
  var homeVisible=!!(oldHome&&!oldHome.hidden&&pro&&pro.classList.contains('active')&&!clientActive);
  var staffFab=document.getElementById('eddu-assistant-fab');
  if(staffFab&&(clientActive||homeVisible))staffFab.hidden=true;
  else if(staffFab&&typeof window.edduAssistantRefreshFab==='function')window.edduAssistantRefreshFab();
  var clientFab=document.getElementById('eddu-client-assistant-fab');
  if(clientFab)clientFab.hidden=!clientActive;
 }
 function boot(){
  ensureStyles();mountOrbit();injectClientFab();refreshVisibility();
  setInterval(refreshVisibility,500);
  ['eddu-neon-authenticated','eddu-neon-client-authenticated','eddu-neon-session-changed','eddu-neon-ready','eddu-client-data-loaded']
   .forEach(function(ev){window.addEventListener(ev,function(){setTimeout(refreshVisibility,60);});});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);
 else boot();
 window.EDDU_AJUSTES_TESTE_RUNTIME_READY=true;
})();
