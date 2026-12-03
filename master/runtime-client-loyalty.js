/* ED & DU — customer loyalty points and redemption backed by Neon. */
(function(){
 'use strict';
 const state=window.__EDDU_CLIENT_LOYALTY=window.__EDDU_CLIENT_LOYALTY||{loaded:false,loading:false,busy:false,error:'',data:null};
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const brl=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const $=id=>document.getElementById(id);
 function tokenOf(s){return s?.session?.token||s?.session?.access_token||s?.token||s?.accessToken||s?.session?.accessToken;}
 async function request(method='GET',body){
  if(window.__EDDU_NEON_READY!==true)throw new Error(window.__EDDU_NEON_LAST_ERROR||'A autenticação do Neon ainda não foi inicializada.');
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();if(!session)throw new Error('Sua sessão expirou. Entre novamente.');
  const token=tokenOf(session)||tokenOf(window.__EDDU_NEON_SESSION_DATA);if(!token)throw new Error('Token de sessão não disponível.');
  const response=await fetch('/api/client/loyalty',{method,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok)throw Object.assign(new Error(result.message||result.error||('Falha na fidelidade ('+response.status+').')),{status:response.status,code:result.error});
  return result;
 }
 async function load(force=false){
  if(state.loading)return;
  if(state.loaded&&!force)return;
  state.loading=true;state.error='';
  try{state.data=await request('GET');state.loaded=true;}
  catch(error){state.error=String(error?.message||error);state.loaded=false;}
  finally{state.loading=false;if(typeof window.render==='function')window.render('loyalty');}
 }
 function balance(){return Number(state.data?.account?.points_balance||0);}
 function couponCode(){
  const pool=Array.isArray(window.EDDU_COUPON_POOL)?window.EDDU_COUPON_POOL:[];
  const used=new Set((state.data?.coupons||[]).map(x=>String(x.code||'').toUpperCase()));
  const allUsed=new Set((window.data?.coupons||[]).map(x=>String(x.code||'').toUpperCase()));
  return pool.find(x=>!used.has(String(x).toUpperCase())&&!allUsed.has(String(x).toUpperCase()))||null;
 }
 function statusOf(c){
  if(c.active!==true)return 'Inativo';
  if(c.expires_at&&new Date(c.expires_at).getTime()<Date.now())return 'Expirado';
  if(c.usage_limit!=null&&Number(c.usage_count||0)>=Number(c.usage_limit))return 'Utilizado';
  return 'Disponível';
 }
 function view(){
  const points=balance(),value=points/10,needed=Math.max(0,1000-points),transactions=state.data?.transactions||[],coupons=state.data?.coupons||[];
  const canRedeem=points>=1000;
  return '<div class="masterFinance"><h2>Fidelidade</h2><p class="sub">Seu saldo vem do Neon. Pontos só entram após uma compra/indicação elegível ser confirmada.</p>'+
   '<div class="hero"><h3>'+points.toLocaleString('pt-BR')+' pontos</h3><p>Saldo disponível para troca</p><b style="font-size:26px">'+brl(value)+'</b><small>Valor equivalente · 10 pontos = R$ 1,00</small></div>'+
   (canRedeem?'<div class="card"><b>Seu resgate está disponível</b><p class="sub">A partir de 1.000 pontos, você pode trocar todo o saldo por um cupom único, válido por 60 dias.</p><div class="row"><span>Pontos a utilizar</span><b>'+points.toLocaleString('pt-BR')+'</b></div><div class="row"><span>Desconto</span><b>'+brl(value)+'</b></div><button type="button" class="btn primary full" data-eddu-loyalty-action="redeem">✓ Trocar pontos por desconto</button></div>':'<div class="card"><b>Meta de resgate</b><p class="sub">Faltam <b>'+needed.toLocaleString('pt-BR')+' pontos</b> para liberar a troca de pontos.</p><div class="row"><span>Meta</span><b>1.000 pontos = R$ 100,00</b></div></div>')+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<h3>Meus cupons de fidelidade</h3>'+
   (coupons.length?coupons.map(c=>'<div class="item"><div><b>'+esc(c.code)+'</b><div class="muted">'+brl(c.value)+' de desconto · '+esc(statusOf(c))+'</div><small>Validade: '+(c.expires_at?new Date(c.expires_at).toLocaleDateString('pt-BR'):'—')+'</small></div><button type="button" class="btn" data-eddu-loyalty-action="copy" data-code="'+esc(c.code)+'">Copiar</button></div>').join(''):'<div class="card"><p class="sub">Nenhum cupom de fidelidade emitido.</p></div>')+
   '<h3>Extrato de pontos</h3>'+
   (transactions.length?transactions.map(t=>'<div class="item"><div><b>'+esc(t.reason)+'</b><small>'+new Date(t.created_at).toLocaleString('pt-BR')+'</small></div><b class="'+(Number(t.points)>=0?'money-good':'money-discount')+'">'+(Number(t.points)>0?'+':'')+Number(t.points).toLocaleString('pt-BR')+'</b></div>').join(''):'<div class="card"><p class="sub">Seu extrato aparecerá aqui.</p></div>')+
   '<button type="button" class="btn full" data-eddu-loyalty-action="refresh">Atualizar saldo</button><button type="button" class="btn full" onclick="closeSheet()">Fechar</button></div>';
 }
 window.views=window.views||{};
 window.views.loyalty=function(){if(!state.loaded&&!state.loading)queueMicrotask(()=>load());return view();};
 window.confirmLoyaltyRedeem=async function(){
  if(state.busy)return false;
  if(balance()<1000){window.toast?.('É necessário ter pelo menos 1.000 pontos.');return false;}
  state.busy=true;
  const button=document.querySelector('[data-eddu-loyalty-action="redeem"]');if(button)button.disabled=true;
  try{
   let result=null,lastError=null;
   for(let attempt=0;attempt<5;attempt++){
    const code=couponCode();if(!code)throw new Error('A base aprovada de 5.000 códigos está esgotada.');
    try{result=await request('POST',{action:'redeem',code:String(code).toUpperCase()});break;}
    catch(error){lastError=error;if(error.status!==409||error.code!=='COUPON_CODE_ALREADY_EXISTS')throw error;}
   }
   if(!result?.coupon?.id)throw lastError||new Error('O Neon não confirmou o resgate.');
   window.__EDDU_LAST_REDEEMED_COUPON={id:result.coupon.id,code:result.coupon.code,discount:Number(result.discount||result.coupon.value||0),pointsRedeemed:Number(result.pointsRedeemed||0),expires_at:result.coupon.expires_at};
   await load(true);
   window.toast?.('Cupom '+result.coupon.code+' gerado. '+Number(result.pointsRedeemed||0)+' pontos debitados no Neon.');
   window.openSheet?.('loyaltyCoupon');
   return true;
  }catch(error){window.toast?.('Não foi possível trocar pontos: '+String(error?.message||error));return false;}
  finally{state.busy=false;if(button)button.disabled=false;}
 };
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-loyalty-action]');if(!button)return;
  event.preventDefault();
  const action=button.dataset.edduLoyaltyAction;
  if(action==='redeem'){await window.confirmLoyaltyRedeem();return;}
  if(action==='refresh'){state.loaded=false;await load(true);return;}
  if(action==='copy'){try{await navigator.clipboard.writeText(button.dataset.code||'');window.toast?.('Cupom copiado.');}catch{window.toast?.('Cupom: '+(button.dataset.code||''));}}
 });
 window.EDDU_CLIENT_LOYALTY_RUNTIME_READY=true;
})();