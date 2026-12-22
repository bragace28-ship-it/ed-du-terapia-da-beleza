/* ED & DU — command workspace. All business records are persisted in Neon. */
(function () {
  'use strict';
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
  const data=()=>window.data||(window.data={});
  const rows=k=>Array.isArray(data()[k])?data()[k]:[];
  const terminal=['paid','closed','cancelled','refunded'];
  const openStatuses=['open','awaiting_payment','payment_pending'];
  const api=async()=>{
    if(window.__EDDU_NEON_READY!==true)throw new Error(window.__EDDU_NEON_LAST_ERROR||'O serviço Neon ainda está inicializando.');
    if(typeof window.EDDU_NEON_REFRESH_SESSION!=='function')throw new Error('O serviço de sessão do Neon não foi inicializado.');
    const session=await window.EDDU_NEON_REFRESH_SESSION();
    window.__EDDU_NEON_SESSION=!!session;
    window.__EDDU_NEON_SESSION_DATA=session||null;
    if(!session){window.__EDDU_NEON_AUTH_REQUIRED?.();throw new Error('AUTH_REQUIRED');}
    const db=window.EDDU_NEON_API;
    if(!db)throw new Error('A conexão de dados do Neon não foi inicializada.');
    // Always hydrate the command workspace from Neon before it renders or saves.
    // Do not trust an old in-memory snapshot or the background sync timing.
    const required=['clients','professionals','services','products','appointments','commands','command_items','coupons','payments'];
    const results=await Promise.all(required.map(entity=>db.get(entity,{limit:500})));
    const failed=required.filter((entity,index)=>!Array.isArray(results[index]));
    if(failed.length)throw new Error('Falha ao carregar do Neon: '+failed.join(', '));
    window.__EDDU_COMMAND_DATA_READY=true;
    return db;
  };
  const refresh=()=>{if(typeof window.render==='function')window.render('command');else window.openSheet?.('command');};
  const statusLabel=s=>({open:'Aberta',awaiting_payment:'Aguardando gateway',payment_pending:'Aguardando pagamento',paid:'Paga',closed:'Finalizada',cancelled:'Cancelada',refunded:'Estornada'})[String(s||'open').toLowerCase()]||s||'Aberta';
  const activeCommands=()=> (Array.isArray(window.state?.commands)?window.state.commands:rows('commands')).map(c=>({...c,items:rows('commandItems').filter(i=>i.command_id===c.id),client:rows('clients').find(x=>x.id===c.client_id)||c.client,professional:rows('professionals').find(x=>x.id===c.professional_id)||c.professional}));
  const parseManualDiscount=r=>{const m=/^manual\|(percent|fixed)\|([0-9]+(?:\.[0-9]+)?)\|(.*)$/.exec(String(r||''));return m?{type:m[1],value:Number(m[2]),reason:m[3]||''}:null;};
  const discountLabel=c=>{const m=parseManualDiscount(c.discount_reason);if(m)return (m.type==='percent'?String(m.value).replace('.',',')+'%':'personalizado')+(m.reason?' · '+m.reason:'');return c.discount_reason||'';};
  const friendlyCommand=c=>{const d=c.created_at?new Date(c.created_at):null;const when=d&&!isNaN(d)?d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'}):'';return 'Comanda '+(when?when+' · ':'')+'#'+String(c.id||'').replace(/-/g,'').slice(-4).toUpperCase();};
  const totals=d=>{const subtotal=d.items.reduce((n,x)=>n+Number(x.total||0),0);let discount=Number(d.existingDiscount||0);if(d.manualDiscount){const v=Number(d.manualDiscount.value||0);discount=d.manualDiscount.type==='percent'?subtotal*Math.min(100,Math.max(0,v))/100:v;}else if(d.coupon){const v=Number(d.coupon.value||0),type=String(d.coupon.type||'').toLowerCase();if(['percent','percentage','percentual','porcentagem'].includes(type))discount=subtotal*v/100;else if(type==='service'){const match=d.items.find(i=>i.service_id&&d.coupon.service_id&&i.service_id===d.coupon.service_id);const itemTotal=match?Number(match.total||0):0;discount=v>0?Math.min(v,itemTotal):itemTotal;}else discount=v;}discount=Math.min(subtotal,Math.max(0,discount));return {subtotal,discount,total:Math.max(0,subtotal-discount)};};
  /* Auditoria 21/12: cupom e estoque com livro-razão no Neon.
     Consumo/estorno do cupom fica em coupons.metadata.consumptions
     (um lançamento por comanda: consumed/refunded), então salvar de
     novo, cancelar ou excluir nunca consome nem estorna duas vezes.
     Estoque: baixa na venda = diferença entre itens-produto antigos e
     novos da comanda; cancelar/excluir devolve. Falha aqui NÃO é
     engolida: vira erro visível na tela da comanda. */
  const couponLedger=c=>Array.isArray(c?.metadata?.consumptions)?c.metadata.consumptions:[];
  async function freshCoupon(db,code){await db.get('coupons',{limit:500});return rows('coupons').find(x=>String(x.code||'').trim().toUpperCase()===String(code||'').trim().toUpperCase())||null;}
  function assertCouponUsable(c,items,clientId){
    if(!c)throw new Error('Cupom inexistente no Neon. Confira o código.');
    if(c.active!==true)throw new Error('Este cupom está inativo e não pode ser aplicado.');
    const now=Date.now();
    if(c.starts_at&&new Date(c.starts_at).getTime()>now)throw new Error('Este cupom ainda não está vigente.');
    if(c.expires_at&&new Date(c.expires_at).getTime()<now)throw new Error('Este cupom está expirado.');
    if(c.usage_limit!=null&&Number(c.usage_count||0)>=Number(c.usage_limit))throw new Error('Este cupom atingiu o limite de utilizações.');
    if(c.service_id&&!items.some(i=>i.service_id===c.service_id))throw new Error('Este cupom só pode ser usado no serviço correspondente, que não está na comanda.');
    const linked=c.metadata?.client_id;
    if(linked&&clientId&&linked!==clientId)throw new Error('Este cupom está vinculado a outra cliente.');
    const type=String(c.type||'').toLowerCase();
    if(!['percent','fixed','service'].includes(type))throw new Error('Tipo de desconto do cupom não reconhecido: '+c.type);
    return c;
  }
  async function consumeCoupon(db,code,commandId){
    if(!code||!commandId)return;
    const c=await freshCoupon(db,code);
    if(!c)throw new Error('Comanda gravada, mas o cupom '+code+' não foi encontrado no Neon para registrar o consumo. Avise o suporte antes de cobrar.');
    const ledger=couponLedger(c);
    if(ledger.some(x=>x.command_id===commandId&&x.status==='consumed'))return;
    const usage=Number(c.usage_count||0)+1;
    const metadata={...(c.metadata||{}),consumptions:[...ledger.filter(x=>x.command_id!==commandId),{command_id:commandId,status:'consumed',at:new Date().toISOString()}]};
    const saved=await db.update('coupons',c.id,{usage_count:usage,metadata,active:c.usage_limit!=null&&usage>=Number(c.usage_limit)?false:c.active});
    if(!saved?.id||Number(saved.usage_count)!==usage)throw new Error('Comanda gravada, mas o Neon não confirmou o consumo do cupom '+code+'. Confira o cupom antes de cobrar.');
  }
  async function refundCoupon(db,code,commandId){
    if(!code||!commandId)return;
    const c=await freshCoupon(db,code);
    if(!c)return; /* cupom apagado do cadastro: nada a estornar */
    const ledger=couponLedger(c);
    const entry=ledger.find(x=>x.command_id===commandId);
    if(entry?.status==='refunded')return;
    if(!entry&&Number(c.usage_count||0)<=0)return;
    const usage=Math.max(0,Number(c.usage_count||0)-1);
    const metadata={...(c.metadata||{}),consumptions:[...ledger.filter(x=>x.command_id!==commandId),{command_id:commandId,status:'refunded',at:new Date().toISOString(),legacy:!entry}]};
    const saved=await db.update('coupons',c.id,{usage_count:usage,metadata,active:true});
    if(!saved?.id||Number(saved.usage_count)!==usage)throw new Error('O Neon não confirmou o estorno do cupom '+code+'. Confira o cupom na tela de Cupons.');
  }
  const productQuantities=items=>{const map=new Map();for(const i of items||[]){if(i.product_id)map.set(i.product_id,(map.get(i.product_id)||0)+Number(i.quantity||1));}return map;};
  async function adjustStockForSale(db,oldItems,newItems){
    const before=productQuantities(oldItems),after=productQuantities(newItems);
    const ids=new Set([...before.keys(),...after.keys()]);
    if(!ids.size)return;
    await db.get('products',{limit:500});
    const changes=[];
    for(const id of ids){
      const delta=(after.get(id)||0)-(before.get(id)||0); /* >0 vendeu, <0 devolveu */
      if(!delta)continue;
      const product=rows('products').find(x=>x.id===id);
      if(!product)throw new Error('Produto da comanda não encontrado no Neon para baixar o estoque. Confira Produtos & Estoque.');
      const next=Number(product.stock||0)-delta;
      if(next<0)throw new Error('Estoque insuficiente de "'+product.name+'": há '+Number(product.stock||0)+' un. e a comanda pede '+(after.get(id)||0)+' un. Ajuste o estoque ou a quantidade antes de salvar.');
      changes.push({product,next});
    }
    for(const {product,next} of changes){
      const saved=await db.update('products',product.id,{stock:next});
      if(!saved?.id||Number(saved.stock)!==next)throw new Error('O Neon não confirmou a baixa de estoque de "'+product.name+'". Confira Produtos & Estoque.');
    }
  }
  function draftNew(){window.__EDDU_COMMAND_DRAFT={id:null,clientId:'',professionalId:'',appointmentId:'',items:[],coupon:null,couponCode:'',couponId:null,manualDiscount:null};window.__EDDU_COMMAND_MODE='form';refresh();}
  function draftFromCommand(c){const savedCoupon=rows('coupons').find(x=>String(x.code||'').trim().toUpperCase()===String(c.discount_reason||'').trim().toUpperCase());window.__EDDU_COMMAND_DRAFT={id:c.id,clientId:c.client_id||'',professionalId:c.professional_id||'',appointmentId:c.appointment_id||'',items:c.items.map(i=>({id:i.id,item_type:i.item_type,service_id:i.service_id,product_id:i.product_id,size:i.size||null,description:i.description,quantity:Number(i.quantity||1),unit_price:Number(i.unit_price||0),total:Number(i.total??Number(i.quantity||1)*Number(i.unit_price||0)),professional_id:i.professional_id||c.professional_id,unit_cost:Number(i.unit_cost||0),commission_percent:Number(i.commission_percent||0)})),coupon:savedCoupon?{id:savedCoupon.id,code:savedCoupon.code,type:savedCoupon.type,value:Number(savedCoupon.value),service_id:savedCoupon.service_id||null}:null,couponCode:savedCoupon?c.discount_reason:'',couponId:null,manualDiscount:parseManualDiscount(c.discount_reason),existingDiscount:parseManualDiscount(c.discount_reason)?0:Number(c.discount||0)};window.__EDDU_COMMAND_MODE='form';window.state.activeCommandId=c.id;refresh();}
  function options(list,placeholder,selected){return '<option value="">'+esc(placeholder)+'</option>'+list.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===selected?'selected':'')+'>'+esc(x.name)+'</option>').join('');}
  function servicePrices(x){const base=Number(x.price_base??x.price??0),long=Number(x.price_long??0);return {base,long:long>0?long:base,hasLong:long>0&&long!==base};}
  function itemOptions(){return rows('services').filter(x=>x.active!==false).map(x=>{const pr=servicePrices(x);return '<option value="service:'+esc(x.id)+'" data-base="'+pr.base+'" data-long="'+pr.long+'" data-has-long="'+(pr.hasLong?'1':'')+'">Serviço · '+esc(x.name)+' — '+money(pr.base)+(pr.hasLong?' · longo '+money(pr.long):'')+'</option>';}).join('')+rows('products').filter(x=>x.active!==false).map(x=>'<option value="product:'+esc(x.id)+'">Produto · '+esc(x.name)+' — '+money(x.sale_price??x.price??0)+'</option>').join('');}
  function itemPrice(kind,item,size){if(kind==='product')return Number(item.sale_price??item.price??0);const pr=servicePrices(item);return size==='longo'?pr.long:pr.base;}
  function syncForm(){const d=window.__EDDU_COMMAND_DRAFT;if(!d)return d;const c=$('edduCommandClient'),pr=$('edduCommandProfessional'),a=$('edduCommandAppointment');if(c)d.clientId=c.value;if(pr)d.professionalId=pr.value;if(a)d.appointmentId=a.value||null;return d;}
  function ensureCommandStyles(){
    if(document.getElementById('eddu-command-layout-v2'))return;
    const style=document.createElement('style');style.id='eddu-command-layout-v2';
    style.textContent=`
      .eddu-command-shell{width:100%;max-width:100%;min-width:0}
      .eddu-command-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0 20px}
      .eddu-command-actions .btn{min-height:48px;white-space:normal;line-height:1.2}
      .eddu-command-actions .is-active{outline:2px solid var(--primary,#7620b7);outline-offset:1px}
      .eddu-command-list{display:flex;flex-direction:column;gap:12px;width:100%}
      .eddu-command-card{display:flex;flex-direction:column;gap:10px;width:100%;box-sizing:border-box;padding:16px;border:1px solid rgba(201,162,39,.55);border-radius:18px;background:linear-gradient(160deg,#fffdf4,#faf3e3 55%,#f3edf8);box-shadow:0 4px 14px rgba(59,26,99,.10)}
      .eddu-command-avatar{width:48px;height:48px;flex:0 0 48px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 32% 28%,#ffe9a8,#d4af37 55%,#9a7b1e);color:#3b1a63;font-weight:900;border:2px solid #fff3c4;overflow:hidden}
      .eddu-command-avatar img{width:100%;height:100%;object-fit:cover}
      .eddu-command-new{width:100%;min-height:54px;font-size:16px;font-weight:900;border-radius:16px;background:linear-gradient(135deg,#ffe9a8,#d4af37 55%,#b8912a);color:#3b1a63;border:1px solid #9a7b1e}
      .eddu-command-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
      .eddu-command-client{font-size:16px;font-weight:800;line-height:1.3}
      .eddu-command-total{font-size:20px;font-weight:850;white-space:nowrap}
      .eddu-command-meta{display:flex;flex-direction:column;gap:5px;color:var(--muted,#6d6573);font-size:13px}
      .eddu-command-items{display:flex;flex-direction:column;gap:5px;padding:9px 0;border-top:1px solid var(--border,#eee);border-bottom:1px solid var(--border,#eee)}
      .eddu-command-item{display:flex;justify-content:space-between;gap:12px;font-size:13px}
      .eddu-command-buttons{display:flex;flex-direction:column;gap:8px;width:100%}
      .eddu-command-buttons .btn{width:100%;min-height:42px;box-sizing:border-box}
      .eddu-command-section{margin:2px 0 0;font-size:12px;font-weight:850;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#6d6573)}
      .eddu-command-paybox{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid #c9a227;border-radius:14px;background:rgba(201,162,39,.08)}
      .eddu-command-paybox .btn{width:100%;min-height:46px}
      .eddu-command-status{display:inline-flex;align-self:flex-start;padding:5px 10px;border-radius:999px;background:#f3edf8;color:#5b1b86;font-size:12px;font-weight:750}
      .eddu-command-form{display:flex;flex-direction:column;gap:12px}
      .eddu-command-form>label{display:flex;flex-direction:column;gap:6px;font-weight:700}
      .eddu-command-form input,.eddu-command-form select{width:100%;max-width:100%;min-width:0;min-height:46px;box-sizing:border-box}
      .eddu-command-form .card{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:14px}
      .eddu-command-form .row{align-items:flex-end;gap:10px;min-width:0}
      .eddu-command-form .grid2{display:flex;flex-direction:column;gap:8px}
      .eddu-command-form .grid2 .btn{width:100%;min-height:46px}

      @media(max-width:640px){.eddu-command-actions{grid-template-columns:1fr}.eddu-command-card{padding:13px}.eddu-command-total{font-size:18px}}
    `;
    document.head.appendChild(style);
  }
  function commandCard(c){
    const items=c.items||[],total=Number(c.total??c.subtotal??0),status=String(c.status||'open').toLowerCase();
    const isOpen=status==='open';
    const client=typeof c.client==='string'?c.client:c.client?.name||'Cliente não identificado';
    const professional=typeof c.professional==='string'?c.professional:c.professional?.name||'Profissional não identificado';
    const pendingPayment=rows('payments').find(p=>p.command_id===c.id&&['CHECKOUT_PENDING','PENDING','AWAITING_PAYMENT','MANUAL_PENDING'].includes(String(p.status||'').toUpperCase()));
    const payActions=[],otherActions=[];
    if(isOpen||status==='awaiting_payment'){
      payActions.push('<button type="button" class="btn primary" data-eddu-command-action="payment" data-command-id="'+esc(c.id)+'">Enviar para pagamento — link ou cobrança</button>');
      payActions.push('<p class="sub">PagBank maquininha · Nubank link/Tap · PicPay link/Tap · dinheiro. Link vai por WhatsApp e/ou área do cliente.</p>');
    }else if(status==='payment_pending'||pendingPayment){
      payActions.push('<p class="sub">Cobrança registrada'+(pendingPayment?.gateway?' ('+esc(pendingPayment.gateway)+')':'')+' — aguardando confirmação manual.</p>');
      if(c.payment_link)payActions.push('<p class="sub" style="word-break:break-all">Link enviado: '+esc(c.payment_link)+'</p>');
      payActions.push('<button type="button" class="btn primary" data-eddu-command-action="payment" data-command-id="'+esc(c.id)+'">Abrir cobrança — reenviar link ou confirmar</button>');
    }else{
      payActions.push('<span class="sub">Registro encerrado.</span>');
    }
    if(isOpen){
      otherActions.push('<button type="button" class="btn" data-eddu-command-action="edit" data-command-id="'+esc(c.id)+'">Editar comanda</button>');
      otherActions.push('<button type="button" class="btn" data-eddu-command-action="close" data-command-id="'+esc(c.id)+'">Fechar comanda</button>');
      otherActions.push('<button type="button" class="btn" data-eddu-command-action="cancel" data-command-id="'+esc(c.id)+'">Cancelar comanda</button>');
    }else if(status==='awaiting_payment'){
      otherActions.push('<button type="button" class="btn" data-eddu-command-action="cancel" data-command-id="'+esc(c.id)+'">Cancelar comanda</button>');
    }
    const initials=String(client).trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase()||'C';
    const photo=c.client&&typeof c.client==='object'?(c.client.photo_url||c.client.avatar_url||c.client.photo||''):''; 
    return '<article class="eddu-command-card">'+
      '<p class="eddu-command-section">Cliente</p>'+
      '<div class="eddu-command-head"><div style="display:flex;gap:12px;align-items:center;min-width:0"><span class="eddu-command-avatar">'+(photo?'<img src="'+esc(photo)+'" alt="">':esc(initials))+'</span><div><div class="eddu-command-client">'+esc(client)+'</div><div class="eddu-command-meta"><span>'+esc(friendlyCommand(c))+'</span><span>Profissional: '+esc(professional)+'</span></div></div></div>'+
      '<span class="eddu-command-status">'+esc(statusLabel(c.status))+'</span></div>'+
      '<p class="eddu-command-section">Itens</p>'+
      '<div class="eddu-command-items">'+(items.length?items.map(i=>'<div class="eddu-command-item"><span>'+esc(i.description)+' × '+esc(i.quantity||1)+'</span><b>'+money(i.total??Number(i.quantity||1)*Number(i.unit_price||0))+'</b></div>').join(''):'<span class="sub">Nenhum item lançado.</span>')+'</div>'+
      '<p class="eddu-command-section">Total</p>'+
      (Number(c.subtotal||0)>0&&Number(c.discount||0)>0?'<div class="eddu-command-item"><span>Subtotal</span><b>'+money(c.subtotal)+'</b></div>':'')+
      (Number(c.discount||0)>0?'<div class="eddu-command-item"><span>Desconto '+esc(discountLabel(c))+'</span><b>− '+money(c.discount)+'</b></div>':'')+
      '<div class="eddu-command-head"><span><b>Total da comanda</b></span><span class="eddu-command-total">'+money(total)+'</span></div>'+
      '<p class="eddu-command-section">Pagamento</p>'+
      '<div class="eddu-command-paybox">'+payActions.join('')+'</div>'+
      (otherActions.length?'<div class="eddu-command-buttons">'+otherActions.join('')+'</div>':'')+
      '</article>';
  }
  function renderList(){
    ensureCommandStyles();
    const commands=activeCommands();
    const opened=commands.filter(c=>String(c.status||'open').toLowerCase()==='open');
    const awaiting=commands.filter(c=>['awaiting_payment','payment_pending'].includes(String(c.status||'').toLowerCase()));
    const history=commands.filter(c=>!openStatuses.includes(String(c.status||'open').toLowerCase()));
    const filter=['open','awaiting','history'].includes(window.__EDDU_COMMAND_FILTER)?window.__EDDU_COMMAND_FILTER:'open';
    const list=filter==='awaiting'?awaiting:filter==='history'?history:opened;
    const title=filter==='awaiting'?'Comandas aguardando pagamento':filter==='history'?'Histórico de comandas':'Comandas em aberto';
    const sorted=list.slice().sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
    const tab=(key,label,count)=>'<button type="button" class="btn '+(filter===key?'primary is-active':'')+'" data-eddu-command-action="filter-'+key+'" aria-pressed="'+String(filter===key)+'">'+label+' ('+count+')</button>';
    return '<div class="eddu-command-shell"><h2>Comandas</h2><p class="sub">Lançamento, acompanhamento e encaminhamento dos atendimentos para pagamento.</p>'+
      '<div class="eddu-command-actions">'+
      '<button type="button" class="btn primary eddu-command-new" data-eddu-command-action="new">＋ Nova Comanda</button>'+
      tab('open','Comandas em aberto',opened.length)+
      tab('awaiting','Comandas aguardando pagamento',awaiting.length)+
      '</div>'+
      (filter==='history'?'<div style="margin:0 0 14px">'+tab('history','Histórico de comandas',history.length)+'</div>':'')+
      '<h3>'+title+'</h3><div class="eddu-command-list">'+(sorted.length?sorted.map(commandCard).join(''):'<p class="sub">'+(filter==='awaiting'?'Nenhuma comanda aguardando pagamento.':filter==='history'?'Nenhuma comanda no histórico.':'Nenhuma comanda em aberto.')+'</p>')+'</div>'+
      (filter!=='history'?'<button type="button" class="btn full" style="margin-top:16px" data-eddu-command-action="filter-history">Ver histórico de comandas ('+history.length+')</button>':'')+
      '<button type="button" class="btn full" style="margin-top:8px" data-eddu-command-action="reload">↻ Atualizar comandas</button></div>';
  }
  function renderForm(){
    const d=window.__EDDU_COMMAND_DRAFT||{id:null,clientId:'',professionalId:'',appointmentId:'',items:[],coupon:null,couponCode:''};
    const clients=rows('clients').filter(x=>x.active!==false),professionals=rows('professionals').filter(x=>x.active!==false),appointments=rows('appointments').filter(x=>!['cancelled','canceled','cancelado','no_show'].includes(String(x.status||'').toLowerCase()));
    const agendaName=a=>{const m=/nome=([^\s\]]+)/.exec(String(a.notes||''));try{return m?decodeURIComponent(m[1]):null;}catch(_){return m?m[1]:null;}};
    const agendaClients=appointments.filter(a=>!a.client_id&&agendaName(a)).map(a=>({id:'agenda:'+a.id,name:agendaName(a)+' (agenda '+new Date(a.starts_at).toLocaleDateString('pt-BR')+')'}));
    const allClients=[...clients,...agendaClients.filter((x,i,arr)=>arr.findIndex(y=>y.name===x.name)===i)];
    const sum=totals(d);
    const appointmentOptions=appointments.map(a=>{const c=clients.find(x=>x.id===a.client_id),p=professionals.find(x=>x.id===a.professional_id);return '<option value="'+esc(a.id)+'" data-client="'+esc(a.client_id||('agenda:'+a.id))+'" data-professional="'+esc(a.professional_id||'')+'" '+(d.appointmentId===a.id?'selected':'')+'>'+esc((c?.name||agendaName(a)||'Cliente')+' · '+(p?.name||'Profissional a definir')+' · '+new Date(a.starts_at).toLocaleString('pt-BR'))+'</option>';}).join('');
    const itemRows=d.items.map((i,n)=>'<div class="row" style="padding:8px 0;border-bottom:1px solid #eee"><span>'+esc(i.description)+(i.size?' <small>('+esc(i.size)+')</small>':'')+'<small style="display:block">'+esc(i.quantity)+' × <input type="number" min="0" step="0.01" inputmode="decimal" value="'+Number(i.unit_price||0).toFixed(2)+'" aria-label="Valor do item (toque para ajustar)" title="Toque para ajustar o valor praticado" style="width:110px;display:inline-block" onchange="window.edduCommandItemPrice('+n+',this.value)"> <small>toque no valor p/ ajustar</small></small></span><b>'+money(i.total)+'</b><button type="button" class="btn" data-eddu-command-action="remove-item" data-item-index="'+n+'">Remover</button></div>').join('');
    return '<div class="eddu-command-shell eddu-command-form"'+(window.__EDDU_COMMAND_LOADING?' aria-busy="true" style="pointer-events:none;opacity:.65"':'')+'><h2>'+(d.id?'Editar comanda':'Lançar nova comanda')+'</h2><p class="sub">Selecione o cliente e profissional e adicione quantos serviços e produtos forem necessários.</p>'+(window.__EDDU_COMMAND_LOADING?'<p role="status" class="sub">Carregando cadastros do Neon...</p>':'')+'<div id="edduCommandError" role="alert" style="display:none;color:#b42318;margin:10px 0"></div>'+
       '<p class="eddu-command-section">1 · Cliente</p><label>Vincular agendamento (opcional)</label><select id="edduCommandAppointment" onchange="window.edduPrefillCommandFromAppointment(this)"><option value="">Sem agendamento</option>'+appointmentOptions+'</select>'+
      '<label>Cliente *</label><select id="edduCommandClient">'+options(allClients,'Selecione o cliente',d.clientId)+'</select>'+
      '<label>Profissional *</label><select id="edduCommandProfessional">'+options(professionals,'Selecione o profissional',d.professionalId)+'</select>'+
       '<p class="eddu-command-section">2 · Itens</p><div class="card"><b>Serviços e produtos</b><label>Adicionar item</label><select id="edduCommandItem" onchange="window.edduCommandItemChanged(this)"><option value="">Selecione serviço ou produto</option>'+itemOptions()+'</select><label>Tamanho do cabelo</label><select id="edduCommandSize"><option value="base">Base</option><option value="longo">Longo</option></select><div class="row"><div style="flex:1"><label>Quantidade</label><input id="edduCommandQty" type="number" min="1" step="1" value="1"></div><div style="flex:1;align-self:end"><button type="button" class="btn primary full" data-eddu-command-action="add-draft-item">＋ Adicionar item</button></div></div>'+
      (itemRows||'<p class="sub">Nenhum serviço ou produto adicionado.</p>')+
      '<div style="border-top:1px solid #eee;padding-top:10px"><b>Serviço personalizado</b><label>Nome do serviço</label><input id="edduCustomName" placeholder="Ex.: Tratamento especial"><div class="row"><div style="flex:1"><label>Preço (R$)</label><input id="edduCustomPrice" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0,00"></div><div style="flex:1;align-self:end"><button type="button" class="btn full" data-eddu-command-action="add-custom-item">＋ Adicionar personalizado</button></div></div></div></div>'+
      '<div class="card"><b>Desconto personalizado</b>'+(d.manualDiscount?'<p>Aplicado: <b>'+esc(d.manualDiscount.type==='percent'?String(d.manualDiscount.value).replace('.',',')+'%':money(d.manualDiscount.value))+'</b>'+(d.manualDiscount.reason?' · '+esc(d.manualDiscount.reason):'')+' · − '+money(sum.discount)+' <button type="button" class="btn" data-eddu-command-action="remove-manual-discount">Remover desconto</button></p>':'<div class="row"><div style="flex:1"><label>Tipo</label><select id="edduDiscountType"><option value="percent">Percentual (%)</option><option value="fixed">Valor (R$)</option></select></div><div style="flex:1"><label>Desconto</label><input id="edduDiscountValue" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Ex.: 10"></div></div><label>Motivo</label><input id="edduDiscountReason" placeholder="Ex.: cliente fiel"><button type="button" class="btn" data-eddu-command-action="manual-discount">Aplicar desconto</button>')+'</div>'+
      '<div class="card"><b>Cupom de desconto</b><div class="row"><div style="flex:1"><input id="edduCommandCoupon" value="'+esc(d.couponCode||'')+'" placeholder="Digite o código do cupom"></div><button type="button" class="btn" data-eddu-command-action="coupon">Aplicar</button></div>'+
      (d.coupon?'<p>Aplicado: <b>'+esc(d.coupon.code)+'</b> · − '+money(sum.discount)+' <button type="button" class="btn" data-eddu-command-action="remove-coupon">Remover cupom</button></p>':'<p class="sub">O desconto será validado com os cupons ativos cadastrados no Neon.</p>')+'</div>'+
       '<p class="eddu-command-section">3 · Total</p><div class="card"><div class="row"><span>Subtotal</span><b>'+money(sum.subtotal)+'</b></div><div class="row"><span>Desconto</span><b>− '+money(sum.discount)+'</b></div><div class="row"><b>Total da comanda</b><b>'+money(sum.total)+'</b></div></div>'+
       '<p class="eddu-command-section">4 · Pagamento</p><div class="eddu-command-paybox"><p class="sub">Ao enviar, você escolhe: PagBank maquininha, Nubank link/Tap, PicPay link/Tap ou dinheiro. O link vai por WhatsApp e/ou área do cliente.</p><button type="button" class="btn primary" data-eddu-command-action="save-and-pay">Salvar e enviar para pagamento</button></div><div class="grid2"><button type="button" class="btn" data-eddu-command-action="save">Salvar comanda</button><button type="button" class="btn" data-eddu-command-action="back">Cancelar</button></div></div>';
  }
  window.views=window.views||{};
  window.views.command=function(){return window.__EDDU_COMMAND_MODE==='form'?renderForm():renderList();};
  window.edduCommandItemChanged=function(sel){const o=sel?.selectedOptions?.[0],size=$('edduCommandSize');if(!size)return;const isService=String(sel.value||'').startsWith('service:'),hasLong=!!o?.dataset?.hasLong;size.disabled=!isService;const longOpt=size.querySelector('option[value="longo"]'),baseOpt=size.querySelector('option[value="base"]');if(baseOpt)baseOpt.textContent='Base'+(isService&&o?.dataset?.base?' — '+money(Number(o.dataset.base)):'');if(longOpt){longOpt.disabled=!hasLong;longOpt.textContent='Longo'+(hasLong?' — '+money(Number(o.dataset.long)):' (sem preço longo no cadastro)');}if(!hasLong)size.value='base';};
  window.edduCommandItemPrice=function(index,value){const d=syncForm();if(!d||!d.items[index])return;const price=Number(String(value||'').replace(',','.'));if(!Number.isFinite(price)||price<0){refresh();return;}d.items[index].unit_price=Math.round(price*100)/100;d.items[index].total=Math.round(d.items[index].unit_price*Number(d.items[index].quantity||1)*100)/100;refresh();};
  window.edduPrefillCommandFromAppointment=function(sel){const o=sel?.selectedOptions?.[0],d=window.__EDDU_COMMAND_DRAFT;if(!o?.value||!d)return;d.appointmentId=o.value;d.clientId=o.dataset.client||d.clientId;d.professionalId=o.dataset.professional||'';refresh();};
  window.edduCreateCommandFromAppointment=function(appointment,items){
    window.__EDDU_COMMAND_DRAFT={id:null,clientId:appointment.client_id||'',professionalId:appointment.professional_id||'',appointmentId:appointment.id||'',items:Array.isArray(items)?items:[],coupon:null,couponCode:'',couponId:null};
    window.__EDDU_COMMAND_MODE='form';
    window.state=window.state||{};window.state.activeAppointmentId=appointment.id||null;
    if(typeof window.render==='function')window.render('command');else window.openSheet?.('command');
    window.toast?.('Atendimento iniciado. Confira os serviços e salve a comanda para abrir o lançamento.');
  };
  async function saveCommandTransaction(payload,draftId){
    const session=await window.EDDU_NEON_REFRESH_SESSION?.();
    const cached=window.__EDDU_NEON_SESSION_DATA||{};
    const token=await window.EDDU_NEON_GET_ACCESS_TOKEN?.()||session?.session?.token||session?.session?.access_token||session?.token||session?.accessToken||session?.access_token||session?.session?.accessToken||cached?.session?.token||cached?.session?.access_token||cached?.data?.session?.access_token||cached?.access_token||cached?.accessToken||cached?.token;
    if(!token)throw new Error('Sessão autenticada do Neon indisponível. Entre novamente.');
    const response=await fetch('/api/commands',{method:draftId?'PATCH':'POST',credentials:'include',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({...payload,...(draftId?{id:draftId}:{})})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)throw new Error(result.message||result.error||('Falha ao salvar comanda ('+response.status+').'));
    if(!result.command?.id||!Array.isArray(result.items)||result.items.length!==payload.items.length)throw new Error('O Neon não confirmou a gravação de todos os itens da comanda.');
    return result;
  }
  async function saveDraft(){
    const d=window.__EDDU_COMMAND_DRAFT;if(!d)throw new Error('Rascunho da comanda não encontrado.');
    syncForm();
    if(!UUID.test(d.professionalId))throw new Error('Selecione o profissional cadastrado no Neon.');
    if(!d.items.length)throw new Error('Adicione pelo menos um serviço ou produto.');
    const db=await api(),professional=rows('professionals').find(x=>x.id===d.professionalId);
    if(String(d.clientId||'').startsWith('agenda:')){
      const apptId=d.clientId.slice(7);const appt=rows('appointments').find(x=>x.id===apptId);
      const m=/nome=([^\s\]]+)/.exec(String(appt?.notes||''));let name='';try{name=m?decodeURIComponent(m[1]):'';}catch(_){name=m?m[1]:'';}
      if(!name)throw new Error('Cliente da agenda sem nome no evento. Complete na fila de aprovações.');
      let client=rows('clients').find(x=>String(x.name||'').toLowerCase()===name.toLowerCase());
      if(!client){client=await db.insert('clients',{name,active:true});}
      if(!client?.id)throw new Error('Neon não confirmou o cadastro da cliente da agenda.');
      d.clientId=client.id;if(!d.appointmentId)d.appointmentId=apptId;
      try{await db.update('appointments',apptId,{client_id:client.id});}catch(_){}
    }
    if(!UUID.test(d.clientId))throw new Error('Selecione cliente cadastrado ou da agenda.');
    if(!d.id&&d.appointmentId){const linked=rows('commands').find(c=>c.appointment_id===d.appointmentId&&!terminal.includes(String(c.status||'').toLowerCase()));if(linked)d.id=linked.id;}
    const previousCommand=d.id?rows('commands').find(c=>c.id===d.id):null;
    const previousItems=d.id?rows('commandItems').filter(i=>i.command_id===d.id):[];
    const previousCouponCode=previousCommand&&!parseManualDiscount(previousCommand.discount_reason)?previousCommand.discount_reason||null:null;
    if(d.coupon?.code){
      /* Valida no servidor (leitura fresca), não no cache da tela.
         Editando a mesma comanda com o mesmo cupom, o consumo já é
         dela: não barra pelo limite que ela mesma atingiu. */
      const fresh=await freshCoupon(db,d.coupon.code);
      const sameAsBefore=previousCouponCode&&String(previousCouponCode).trim().toUpperCase()===String(d.coupon.code).trim().toUpperCase();
      if(sameAsBefore&&fresh){if(fresh.service_id&&!d.items.some(i=>i.service_id===fresh.service_id))throw new Error('Este cupom só pode ser usado no serviço correspondente, que não está na comanda.');if(fresh.active!==true&&!(fresh.usage_limit!=null&&Number(fresh.usage_count||0)>=Number(fresh.usage_limit)))throw new Error('Este cupom está inativo e não pode ser aplicado.');}
      else assertCouponUsable(fresh,d.items,d.clientId);
      d.coupon={id:fresh.id,code:fresh.code,type:fresh.type,value:Number(fresh.value),service_id:fresh.service_id||null};
    }
    /* Pré-checagem de estoque antes de gravar: vender sem estoque
       barra aqui, com o nome do produto, em vez de baixar negativo. */
    await adjustStockForSale(db,previousItems,previousItems); /* aquece leitura fresca de produtos */
    {const before=productQuantities(previousItems),after=productQuantities(d.items);
     for(const [pid,qty] of after){const product=rows('products').find(x=>x.id===pid);
       if(product&&Number(product.stock||0)+(before.get(pid)||0)<qty)
         throw new Error('Estoque insuficiente de "'+product.name+'": há '+(Number(product.stock||0)+(before.get(pid)||0))+' un. disponíveis para esta comanda e ela pede '+qty+' un.');}}
    const sum=totals(d);
    if(!(sum.total>=0)||sum.subtotal<=0)throw new Error('O total da comanda precisa ser maior que zero.');
    const payload={client_id:d.clientId,professional_id:d.professionalId,appointment_id:d.appointmentId||null,subtotal:sum.subtotal,total:sum.total,discount:sum.discount,discount_reason:d.manualDiscount&&sum.discount>0?('manual|'+d.manualDiscount.type+'|'+Number(d.manualDiscount.value)+'|'+String(d.manualDiscount.reason||'').replace(/\|/g,' ').slice(0,100)):(d.coupon?.code||null),items:d.items.map(item=>({item_type:item.item_type,service_id:item.service_id||null,product_id:item.product_id||null,size:item.size||null,description:item.description,quantity:Number(item.quantity||1),unit_price:Number(item.unit_price||0),total:Number(item.total??Number(item.quantity||1)*Number(item.unit_price||0)),unit_cost:Number(item.unit_cost||0),commission_percent:Number(item.commission_percent??professional?.commission_rate??0)}))};
    const result=await saveCommandTransaction(payload,d.id),command=result.command,saved=result.items;
    data().commandItems=[...rows('commandItems').filter(x=>x.command_id!==command.id),...saved];
    data().commands=[command,...rows('commands').filter(x=>x.id!==command.id)];
    window.state=window.state||{};window.state.commands=data().commands;window.state.activeCommandId=command.id;
    /* Consumo/estorno + baixa/devolução de estoque, com erro visível
       (nada de catch silencioso): se falhar, a tela mostra o que a
       comanda gravou e o que falta conferir. */
    const postErrors=[];
    try{
      if(previousCouponCode&&(!d.coupon||String(previousCouponCode).trim().toUpperCase()!==String(d.coupon.code).trim().toUpperCase()))
        await refundCoupon(db,previousCouponCode,command.id);
      if(d.coupon?.code)await consumeCoupon(db,d.coupon.code,command.id);
    }catch(e){postErrors.push(String(e?.message||e));}
    try{await adjustStockForSale(db,previousItems,d.items);}
    catch(e){postErrors.push(String(e?.message||e));}
    if(postErrors.length)throw new Error('Comanda gravada no Neon, mas: '+postErrors.join(' '));
    window.__EDDU_COMMAND_DRAFT=null;window.__EDDU_COMMAND_MODE='list';
    window.toast?.(d.id?'Comanda atualizada no Neon com todos os itens.':'Comanda e todos os itens gravados no Neon.');window.__EDDU_LAST_COMMAND_SAVE={commandId:command.id,total:sum.total};
    try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] command post-save sync failed',e);}
    refresh();return command;
  }
  window.edduSaveCommandDraft=saveDraft;
  window.edduOpenCommandForEdit=function(id){const command=activeCommands().find(c=>c.id===id);if(!command)throw new Error('Comanda salva não encontrada no Neon.');draftFromCommand(command);};
  async function applyCoupon(){
    const d=window.__EDDU_COMMAND_DRAFT,code=String($('edduCommandCoupon')?.value||'').trim().toUpperCase();
    if(!d||!code)throw new Error('Digite o código do cupom.');
    d.clientId=$('edduCommandClient')?.value||d.clientId;
    const db=await api();
    const c=assertCouponUsable(await freshCoupon(db,code),d.items,d.clientId);
    syncForm();d.coupon={id:c.id,code:c.code,type:c.type,value:Number(c.value),service_id:c.service_id||null};d.couponCode=c.code;d.existingDiscount=0;d.manualDiscount=null;refresh();
  }
  async function closeCommand(id){
    const c=activeCommands().find(x=>x.id===id);
    if(!c)throw new Error('Comanda não encontrada.');
    if(String(c.status||'open').toLowerCase()!=='open')throw new Error('Somente comandas abertas podem ser fechadas.');
    if(!c.client_id||!c.items.length||!(Number(c.total)>0))throw new Error('A comanda precisa ter cliente, itens e total válido antes de fechar.');
    const db=await api();
    const saved=await db.update('commands',id,{status:'awaiting_payment'});
    if(!saved?.id||String(saved.status||'').toLowerCase()!=='awaiting_payment')throw new Error('O Neon não confirmou o fechamento da comanda.');
    data().commands=[saved,...rows('commands').filter(x=>x.id!==id)];
    window.state=window.state||{};window.state.commands=data().commands;
    try{await window.EDDU_NEON_SYNC?.();}catch(syncError){console.error('[EDDU] command close refresh failed',syncError);}
    window.toast?.('Atendimento fechado. Comanda movida para aguardando pagamento.');
    window.__EDDU_COMMAND_FILTER='awaiting';refresh();
  }
  window.edduCloseCommand=closeCommand;
  async function cancelCommand(id){
    const existing=activeCommands().find(x=>x.id===id);
    if(existing&&['cancelled','refunded'].includes(String(existing.status||'').toLowerCase()))throw new Error('Esta comanda já está cancelada/estornada; cupom e estoque já foram devolvidos.');
    if(rows('payments').some(p=>p.command_id===id&&['CHECKOUT_PENDING','PENDING','AWAITING_PAYMENT'].includes(String(p.status||'').toUpperCase())))throw new Error('Esta comanda já possui cobrança pendente. Cancele a cobrança no gateway antes de cancelar a comanda.');
    const db=await api(),saved=await db.update('commands',id,{status:'cancelled'});
    if(!saved?.id||String(saved.status||'').toLowerCase()!=='cancelled')throw new Error('O Neon não confirmou o cancelamento da comanda.');
    data().commands=[saved,...rows('commands').filter(x=>x.id!==id)];window.state=window.state||{};window.state.commands=data().commands;
    const postErrors=[];
    try{if(saved.discount_reason&&!parseManualDiscount(saved.discount_reason))await refundCoupon(db,saved.discount_reason,id);}catch(e){postErrors.push(String(e?.message||e));}
    try{await adjustStockForSale(db,rows('commandItems').filter(i=>i.command_id===id),[]);}catch(e){postErrors.push(String(e?.message||e));}
    try{await window.EDDU_NEON_SYNC?.();}catch(syncError){console.error('[EDDU] command cancellation refresh failed',syncError);}
    if(postErrors.length)throw new Error('Comanda cancelada no Neon, mas: '+postErrors.join(' '));
    window.toast?.('Comanda cancelada e confirmada no Neon.');refresh();
  }
  window.edduCancelCommand=cancelCommand;
  window.edduCreateCommand=async()=>{await api();window.__EDDU_COMMAND_MODE='form';await saveDraft();};
  window.edduSendCommandToPayment=sendPayment;
  async function removeCommand(id){
    const c=activeCommands().find(x=>x.id===id);if(!c)throw new Error('Comanda não encontrada.');
    if(String(c.status||'open').toLowerCase()!=='open')throw new Error('Só é possível excluir definitivamente comandas ainda não enviadas para pagamento. Para pagamentos pendentes, use o cancelamento.');
    const db=await api(),items=rows('commandItems').filter(x=>x.command_id===id);
    const commandRow=rows('commands').find(x=>x.id===id);
    if(commandRow?.discount_reason&&!parseManualDiscount(commandRow.discount_reason))await refundCoupon(db,commandRow.discount_reason,id);
    await adjustStockForSale(db,items,[]);
    for(const item of items)await db.delete('command_items',item.id);
    await db.delete('commands',id);
    data().commandItems=rows('commandItems').filter(x=>x.command_id!==id);data().commands=rows('commands').filter(x=>x.id!==id);window.state.commands=data().commands;
    if(window.state.activeCommandId===id)window.state.activeCommandId=null;
    window.toast?.('Comanda excluída do Neon.');refresh();
  }
  async function sendPayment(id){
    const c=activeCommands().find(x=>x.id===id);if(!c)throw new Error('Comanda não encontrada.');
    if(terminal.includes(String(c.status||'').toLowerCase()))throw new Error('Esta comanda já foi encerrada.');
    /* payment_pending/cobrança pendente NÃO bloqueia: reabre a cobrança
       para reenviar/corrigir o link ou confirmar o recebimento. O
       servidor reaproveita a cobrança pendente (não duplica). */
    if(!c.client_id||!c.items.length||!(Number(c.total)>0))throw new Error('A comanda precisa ter cliente, itens e total válido.');
    window.state=window.state||{};window.state.activeCommandId=id;
    if(typeof window.__edduOpenGatewayRanking!=='function')throw new Error('O ranking de gateways não foi carregado.');
    await window.__edduOpenGatewayRanking(c);
  }
  document.addEventListener('click',async event=>{
    const b=event.target?.closest?.('[data-eddu-command-action]');if(!b)return;
    event.preventDefault();event.stopPropagation();if(b.dataset.busy==='1')return;b.dataset.busy='1';
    const action=b.dataset.edduCommandAction,id=b.dataset.commandId;
    try{
      if(action==='new'){
        // Show the command form first. A failed optional catalog request must not swallow the form.
        window.__EDDU_COMMAND_LOADING=true;
        draftNew();
        try { await api(); }
        finally { window.__EDDU_COMMAND_LOADING=false; refresh(); }
      }
      else if(action==='filter-open'||action==='filter-awaiting'||action==='filter-history'){
        window.__EDDU_COMMAND_FILTER=action==='filter-awaiting'?'awaiting':action==='filter-history'?'history':'open';
        window.__EDDU_COMMAND_MODE='list';refresh();
      }
      else if(action==='reload'){await api();await window.EDDU_NEON_SYNC?.();window.__EDDU_COMMAND_MODE='list';refresh();}
      else if(action==='back'){window.__EDDU_COMMAND_DRAFT=null;window.__EDDU_COMMAND_MODE='list';window.toast?.('Operação cancelada. Nenhuma comanda foi gravada.');refresh();}
      else if(action==='edit'){const c=activeCommands().find(x=>x.id===id);if(!c)throw new Error('Comanda não encontrada.');draftFromCommand(c);}
      else if(action==='close'){if(!confirm('Fechar o atendimento e mover a comanda para aguardando pagamento?'))return;await closeCommand(id);}
      else if(action==='add-draft-item'){
        const d=syncForm(),raw=$('edduCommandItem')?.value,qty=Number($('edduCommandQty')?.value||1);if(!raw)throw new Error('Selecione um serviço ou produto.');if(!Number.isInteger(qty)||qty<1)throw new Error('Quantidade inválida.');
        const [kind,itemId]=raw.split(':'),item=(kind==='product'?rows('products'):rows('services')).find(x=>x.id===itemId);if(!item)throw new Error('Item não encontrado no Neon.');
        const size=kind==='service'?($('edduCommandSize')?.value==='longo'?'longo':'base'):null;
        const unit=itemPrice(kind,item,size);if(!Number.isFinite(unit)||unit<0)throw new Error('Preço inválido.');
        d.items.push({item_type:kind,service_id:kind==='service'?itemId:null,product_id:kind==='product'?itemId:null,size,description:item.name,quantity:qty,unit_price:unit,total:unit*qty,unit_cost:Number(item.service_cost??item.cost_price??0)});
        refresh();
      }else if(action==='add-custom-item'){const d=syncForm(),name=String($('edduCustomName')?.value||'').trim(),price=Number(String($('edduCustomPrice')?.value||'').replace(',','.'));if(!name)throw new Error('Escreva o nome do serviço personalizado.');if(!Number.isFinite(price)||price<0)throw new Error('Informe um preço válido para o serviço personalizado.');d.items.push({item_type:'service',service_id:null,product_id:null,description:name,quantity:1,unit_price:price,total:price,unit_cost:0});refresh();}
      else if(action==='manual-discount'){const d=syncForm(),type=$('edduDiscountType')?.value||'percent',value=Number(String($('edduDiscountValue')?.value||'').replace(',','.')),reason=String($('edduDiscountReason')?.value||'').trim();if(!Number.isFinite(value)||value<=0)throw new Error('Informe o desconto maior que zero.');if(type==='percent'&&value>100)throw new Error('Desconto percentual máximo: 100%.');if(!reason)throw new Error('Escreva o motivo do desconto.');d.manualDiscount={type,value,reason};d.coupon=null;d.couponCode='';d.existingDiscount=0;refresh();}
      else if(action==='remove-manual-discount'){const d=syncForm();d.manualDiscount=null;refresh();}
      else if(action==='remove-item'){const d=syncForm();d.items.splice(Number(b.dataset.itemIndex),1);refresh();}
      else if(action==='coupon')await applyCoupon();
      else if(action==='remove-coupon'){const d=syncForm();d.coupon=null;d.couponCode='';d.existingDiscount=0;refresh();}
      else if(action==='save-and-pay'){
        const savedCommand=await saveDraft();if(Number(window.__EDDU_LAST_COMMAND_SAVE?.total||0)<=0){const db=await api();await db.update('commands',savedCommand.id,{status:'closed'});window.toast?.('Comanda com desconto total finalizada — sem cobrança.');refresh();return;}
        const savedId=window.state?.activeCommandId||window.__EDDU_LAST_COMMAND_SAVE?.commandId;
        if(!savedId)throw new Error('A comanda foi salva, mas o Neon não confirmou o identificador para pagamento.');
        await window.EDDU_NEON_SYNC?.();
        const saved=activeCommands().find(c=>c.id===savedId);
        if(!saved?.id)throw new Error('A comanda não foi localizada após a sincronização com o Neon.');
        await sendPayment(savedId);
      }
      else if(action==='save')await saveDraft();
      else if(action==='delete'){if(!confirm('Excluir definitivamente esta comanda aberta e seus itens?'))return;await removeCommand(id);}
      else if(action==='cancel'){if(!confirm('Cancelar esta comanda?'))return;await cancelCommand(id);}
      else if(action==='payment')await sendPayment(id);
    }catch(error){console.error('[EDDU] command action failed',error);const n=$('edduCommandError');if(n){n.textContent=String(error?.message||error);n.style.display='block';}window.toast?.(String(error?.message||error));}
    finally{b.dataset.busy='0';}
  },true);
  window.addEventListener('eddu-neon-sync-complete',()=>{const shade=$('shade'),view=$('view');if(shade?.classList.contains('show')&&view?.querySelector('h2')?.textContent?.includes('Central de Comandas'))refresh();});
  window.addEventListener('eddu-neon-data-changed',e=>{if(!['clients','professionals','services','products','commands','command_items','coupons'].includes(e.detail?.entity))return;const shade=$('shade'),view=$('view');if(shade?.classList.contains('show')&&view?.querySelector('h2')?.textContent?.includes('Central de Comandas')&&window.__EDDU_COMMAND_MODE!=='form')refresh();});
  window.EDDU_COMMANDS_RUNTIME_READY=true;
  window.EDDU_COMMAND_COUPON_STOCK={assertCouponUsable,productQuantities,couponLedger,totals,parseManualDiscount,discountLabel,friendlyCommand};
})();