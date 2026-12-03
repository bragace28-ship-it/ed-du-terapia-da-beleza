/* ED & DU — command workspace. All business records are persisted in Neon. */
(function () {
  'use strict';
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);
  const data=()=>window.data||(window.data={});
  const rows=k=>Array.isArray(data()[k])?data()[k]:[];
  const inactivePaymentStatuses=new Set(['cancelled','canceled','failed','refunded','expired','rejected']);
  const settledPaymentStatuses=new Set(['paid','approved','succeeded','captured','settled','confirmed','completed','pago','aprovado','concluido']);
  const paymentStateForCommand=id=>{
    const payments=rows('payments').filter(payment=>payment.command_id===id);
    if(payments.some(payment=>settledPaymentStatuses.has(String(payment.status||'').trim().toLowerCase())))return 'settled';
    if(payments.some(payment=>!inactivePaymentStatuses.has(String(payment.status||'').trim().toLowerCase())))return 'pending';
    return 'none';
  };
  const blockingPayment=id=>paymentStateForCommand(id)!=='none';
  const hasAnyPayment=id=>rows('payments').some(payment=>payment.command_id===id);
  const terminal=['paid','closed','cancelled','refunded'];
  const openStatuses=['open','in_service'];
  const awaitingStatuses=['awaiting_payment','payment_pending'];
  const api=async()=>{
    if(window.__EDDU_NEON_READY!==true)throw new Error(window.__EDDU_NEON_LAST_ERROR||'O serviço Neon ainda está inicializando.');
    if(typeof window.EDDU_NEON_REFRESH_SESSION!=='function')throw new Error('O serviço de sessão do Neon não foi inicializado.');
    const session=await window.EDDU_NEON_REFRESH_SESSION();
    window.__EDDU_NEON_SESSION=!!session;
    window.__EDDU_NEON_SESSION_DATA=session||null;
    if(!session){window.__EDDU_NEON_AUTH_REQUIRED?.();throw new Error('AUTH_REQUIRED');}
    if(!window.EDDU_NEON_API)throw new Error('A conexão de dados do Neon não foi inicializada.');
    if(window.__EDDU_NEON_CONNECTED!==true&&typeof window.EDDU_NEON_SYNC==='function')await window.EDDU_NEON_SYNC();
    if(window.__EDDU_NEON_CONNECTED!==true)throw new Error('Não foi possível sincronizar clientes, profissionais, serviços e comandas com o Neon.');
    return window.EDDU_NEON_API;
  };
  const refresh=()=>{if(typeof window.render==='function')window.render('command');else window.openSheet?.('command');};
  const statusLabel=s=>({open:'Aberta',awaiting_payment:'Pronta para pagamento',payment_pending:'Aguardando pagamento',paid:'Paga',closed:'Finalizada',cancelled:'Cancelada',refunded:'Estornada'})[String(s||'open').toLowerCase()]||s||'Aberta';
  const activeCommands=()=> (Array.isArray(data().commands)?data().commands:(Array.isArray(window.state?.commands)?window.state.commands:[])).map(c=>({...c,items:rows('commandItems').filter(i=>i.command_id===c.id),client:rows('clients').find(x=>x.id===c.client_id)||c.client,professional:rows('professionals').find(x=>x.id===c.professional_id)||c.professional}));
  const itemTotal=x=>Math.round((Number(x.quantity||1)*Number(x.unit_price||0)+Number.EPSILON)*100)/100;
  const totals=d=>{const subtotal=d.items.reduce((n,x)=>n+itemTotal(x),0);let discount=Number(d.existingDiscount||0);if(d.coupon){const v=Number(d.coupon.value||0),type=String(d.coupon.type||'').toLowerCase();discount=['percent','percentage','percentual','porcentagem'].includes(type)?subtotal*v/100:v;}discount=Math.min(subtotal,Math.max(0,discount));return {subtotal,discount,total:Math.max(0,subtotal-discount)};};
  function draftNew(){window.__EDDU_COMMAND_DRAFT={id:null,clientId:'',professionalId:'',appointmentId:'',items:[],coupon:null,couponCode:'',couponId:null};window.__EDDU_COMMAND_MODE='form';refresh();}
  function draftFromCommand(c){const savedCoupon=rows('coupons').find(x=>String(x.code||'').trim().toUpperCase()===String(c.discount_reason||'').trim().toUpperCase());window.__EDDU_COMMAND_DRAFT={id:c.id,clientId:c.client_id||'',professionalId:c.professional_id||'',appointmentId:c.appointment_id||'',items:c.items.map(i=>({id:i.id,item_type:i.item_type,service_id:i.service_id,product_id:i.product_id,description:i.description,quantity:Number(i.quantity||1),unit_price:Number(i.unit_price||0),total:Number(i.total??Number(i.quantity||1)*Number(i.unit_price||0)),professional_id:i.professional_id||c.professional_id,unit_cost:Number(i.unit_cost||0),commission_percent:Number(i.commission_percent||0)})),coupon:savedCoupon?{id:savedCoupon.id,code:savedCoupon.code,type:savedCoupon.type,value:Number(savedCoupon.value)}:null,couponCode:c.discount_reason||'',couponId:null,existingDiscount:Number(c.discount||0)};window.__EDDU_COMMAND_MODE='form';window.state.activeCommandId=c.id;refresh();}
  function options(list,placeholder,selected){return '<option value="">'+esc(placeholder)+'</option>'+list.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===selected?'selected':'')+'>'+esc(x.name)+'</option>').join('');}
  function itemOptions(){return rows('services').filter(x=>x.active!==false).map(x=>'<option value="service:'+esc(x.id)+'">Serviço · '+esc(x.name)+' — '+money(x.price_base??x.price??0)+'</option>').join('')+rows('products').filter(x=>x.active!==false).map(x=>'<option value="product:'+esc(x.id)+'">Produto · '+esc(x.name)+' — '+money(x.sale_price??x.price??0)+'</option>').join('');}
  function itemPrice(kind,item){return Number(kind==='product'?(item.sale_price??item.price??0):(item.price_base??item.price??0));}
  function commandCard(c){
    const items=c.items||[],total=Number(c.total??c.subtotal??0),status=String(c.status||'open').toLowerCase();
    const isEditable=['open','in_service'].includes(status),isAwaitingPayment=status==='awaiting_payment';
    const isPaid=terminal.includes(status);
    const client=typeof c.client==='string'?c.client:c.client?.name||'Cliente';
    const professional=typeof c.professional==='string'?c.professional:c.professional?.name||'Profissional';
    const paymentState=paymentStateForCommand(c.id),hasPendingPayment=paymentState==='pending',hasSettledPayment=paymentState==='settled',hasBlockingPayment=paymentState!=='none',hasAnyPaymentRecord=hasAnyPayment(c.id);
    const hasInProgressAppointment=rows('appointments').some(a=>a.id===c.appointment_id&&String(a.status||'').toLowerCase()==='in_progress');
    const actions=isEditable&&!hasBlockingPayment
      ? '<button type="button" class="btn" data-eddu-command-action="edit" data-command-id="'+esc(c.id)+'">Editar comanda</button>'+'<button type="button" class="btn" data-eddu-command-action="close" data-command-id="'+esc(c.id)+'">Fechar comanda</button>'+'<button type="button" class="btn primary" data-eddu-command-action="payment" data-command-id="'+esc(c.id)+'">Enviar para pagamento</button>'+'<button type="button" class="btn" data-eddu-command-action="cancel" data-command-id="'+esc(c.id)+'">Cancelar comanda</button>' +
        (status==='open'&&!hasAnyPaymentRecord&&!hasInProgressAppointment ? '<button type="button" class="btn" data-eddu-command-action="delete" data-command-id="'+esc(c.id)+'">Excluir comanda</button>' : '')
      : isEditable&&hasBlockingPayment
        ? (hasSettledPayment?'<p class="sub">Pagamento confirmado pelo gateway. Esta comanda não pode mais ser alterada.</p>':'<p class="sub">Já existe cobrança ativa para esta comanda. Aguarde a confirmação do gateway antes de editar, enviar novamente ou cancelar.</p>')
      : isAwaitingPayment&&!hasPendingPayment
        ? '<button type="button" class="btn primary" data-eddu-command-action="payment" data-command-id="'+esc(c.id)+'">Enviar para pagamento</button>'+'<button type="button" class="btn" data-eddu-command-action="cancel" data-command-id="'+esc(c.id)+'">Cancelar comanda</button>'
        : hasSettledPayment
          ? '<p class="sub">Pagamento confirmado pelo gateway. Comanda quitada.</p>'
        : isAwaitingPayment||status==='payment_pending'||hasPendingPayment
          ? '<p class="sub">Pagamento enviado. Aguardando confirmação do gateway.</p>'
          : isPaid ? '<span class="sub">Registro encerrado</span>' : '';
    return '<article class="card eddu-command-card" style="margin:10px 0"><div class="row"><b>Comanda '+esc(String(c.id).slice(0,8))+'</b><b>'+esc(statusLabel(c.status))+'</b></div>'+
      '<div class="row"><span>Cliente</span><b>'+esc(client)+'</b></div><div class="row"><span>Profissional</span><b>'+esc(professional)+'</b></div>'+
      '<div style="margin:8px 0">'+(items.length?items.map(i=>'<div class="row"><span>'+esc(i.description)+' × '+esc(i.quantity||1)+'</span><b>'+money(i.total??Number(i.quantity||1)*Number(i.unit_price||0))+'</b></div>').join(''):'<span class="sub">Sem itens</span>')+'</div>'+
      (Number(c.discount||0)>0?'<div class="row"><span>Desconto '+esc(c.discount_reason||'')+'</span><b>− '+money(c.discount)+'</b></div>':'')+
      '<div class="row"><span>Total</span><b>'+money(total)+'</b></div>'+
      '<div class="eddu-command-actions" style="display:grid;grid-template-columns:minmax(0,1fr);gap:9px;margin-top:12px">'+actions+'</div></article>';
  }
  function renderList(){
    const commands=activeCommands();
    const sortRecent=(a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''));
    const opened=commands.filter(c=>openStatuses.includes(String(c.status||'open').toLowerCase())).sort(sortRecent);
    const awaiting=commands.filter(c=>awaitingStatuses.includes(String(c.status||'').toLowerCase())).sort(sortRecent);
    const history=commands.filter(c=>!openStatuses.includes(String(c.status||'open').toLowerCase())&&!awaitingStatuses.includes(String(c.status||'').toLowerCase())).sort(sortRecent);
    const view=window.__EDDU_COMMAND_LIST_VIEW||'hub';
    if(view==='ongoing'){
      return '<h2>Comandas em aberto</h2><p class="sub">Comandas abertas e atendimentos em execução. Edite os itens ou feche a comanda quando concluir.</p>'+
        '<div class="grid2"><button type="button" class="btn" data-eddu-command-action="hub">← Voltar à central</button><button type="button" class="btn" data-eddu-command-action="reload">Atualizar comandas</button></div>'+
        '<h3>Comandas em aberto ('+opened.length+')</h3>'+
        (opened.length?opened.map(commandCard).join(''):'<div class="card"><b>Nenhuma comanda em aberto.</b><p class="sub">As novas comandas aparecerão aqui depois de serem salvas no Neon.</p></div>')+
        '<h3>Histórico ('+history.length+')</h3>'+(history.length?history.map(commandCard).join(''):'<p class="sub">Nenhuma comanda finalizada ou cancelada.</p>')+
        '<button type="button" class="btn primary full" data-eddu-command-action="new">＋ Lançar comanda</button>';
    }
    if(view==='awaiting'){
      return '<h2>Comandas aguardando pagamento</h2><p class="sub">Comandas fechadas e cobranças enviadas ao cliente. Confira o status antes de iniciar uma nova cobrança.</p>'+
        '<div class="grid2"><button type="button" class="btn" data-eddu-command-action="hub">← Voltar à central</button><button type="button" class="btn" data-eddu-command-action="reload">Atualizar comandas</button></div>'+
        '<h3>Comandas aguardando pagamento ('+awaiting.length+')</h3>'+
        (awaiting.length?awaiting.map(commandCard).join(''):'<div class="card"><b>Nenhuma comanda aguardando pagamento.</b><p class="sub">As comandas aparecerão aqui depois de fechadas ou enviadas ao cliente.</p></div>');
    }
    return '<h2>Central de Comandas</h2><p class="sub">Escolha uma ação para trabalhar com as comandas. Os registros e pagamentos são sincronizados com o Neon.</p>'+
      '<div class="command-hub">'+
      '<button class="command-tile" type="button" data-eddu-command-action="new"><b>＋ Lançar comanda</b><small>Abra a ficha completa com cliente, profissional, serviços e produtos.</small></button>'+
      '<button class="command-tile" type="button" data-eddu-command-action="ongoing"><b>▣ Comandas em aberto</b><small>'+opened.length+' em aberto · Retome, edite ou feche o atendimento.</small></button>'+
      '<button class="command-tile" type="button" data-eddu-command-action="awaiting"><b>◷ Comandas aguardando pagamento</b><small>'+awaiting.length+' aguardando pagamento ou confirmação do gateway.</small></button>'+
      '</div>'+
      '<div class="grid2"><div class="card"><b>'+opened.length+'</b><small style="display:block;color:var(--muted,#706777)">Em andamento</small></div><div class="card"><b>'+awaiting.length+'</b><small style="display:block;color:var(--muted,#706777)">Aguardando pagamento</small></div></div>'+
      '<button type="button" class="btn full" data-eddu-command-action="reload">↻ Atualizar dados do Neon</button>';
  }
  function renderForm(){
    const d=window.__EDDU_COMMAND_DRAFT||{id:null,clientId:'',professionalId:'',appointmentId:'',items:[],coupon:null,couponCode:''};
    const clients=rows('clients').filter(x=>x.active!==false),professionals=rows('professionals').filter(x=>x.active!==false),appointments=rows('appointments').filter(x=>!['cancelled','canceled','cancelado','no_show'].includes(String(x.status||'').toLowerCase()));
    const sum=totals(d);
    const appointmentOptions=appointments.map(a=>{const c=clients.find(x=>x.id===a.client_id),p=professionals.find(x=>x.id===a.professional_id);return '<option value="'+esc(a.id)+'" data-client="'+esc(a.client_id||'')+'" data-professional="'+esc(a.professional_id||'')+'" '+(d.appointmentId===a.id?'selected':'')+'>'+esc((c?.name||'Cliente')+' · '+(p?.name||'Profissional')+' · '+new Date(a.starts_at).toLocaleString('pt-BR'))+'</option>';}).join('');
    const itemRows=d.items.map((i,n)=>'<div class="row" style="padding:8px 0;border-bottom:1px solid #eee"><span>'+esc(i.description)+'<small style="display:block">'+esc(i.quantity)+' × '+money(i.unit_price)+'</small></span><b>'+money(itemTotal(i))+'</b><button type="button" class="btn" data-eddu-command-action="remove-item" data-item-index="'+n+'">Remover</button></div>').join('');
    return '<h2>'+(d.id?'Editar comanda':'Lançar nova comanda')+'</h2><p class="sub">Selecione o cliente e profissional e adicione quantos serviços e produtos forem necessários.</p><div id="edduCommandError" role="alert" style="display:none;color:#b42318;margin:10px 0"></div>'+
      '<label>Vincular agendamento (opcional)</label><select id="edduCommandAppointment"><option value="">Sem agendamento</option>'+appointmentOptions+'</select>'+
      '<label>Cliente *</label><select id="edduCommandClient">'+options(clients,'Selecione o cliente',d.clientId)+'</select>'+
      '<label>Profissional *</label><select id="edduCommandProfessional">'+options(professionals,'Selecione o profissional',d.professionalId)+'</select>'+
      '<div class="card"><b>Serviços e produtos</b><label>Adicionar item</label><select id="edduCommandItem"><option value="">Selecione serviço ou produto</option>'+itemOptions()+'</select><div class="row"><div style="flex:1"><label>Quantidade</label><input id="edduCommandQty" type="number" min="1" step="1" value="1"></div><div style="flex:1;align-self:end"><button type="button" class="btn primary full" data-eddu-command-action="add-draft-item">＋ Adicionar item</button></div></div>'+
      (itemRows||'<p class="sub">Nenhum serviço ou produto adicionado.</p>')+'</div>'+
      '<div class="card"><b>Cupom de desconto</b><div class="row"><div style="flex:1"><input id="edduCommandCoupon" value="'+esc(d.couponCode||'')+'" placeholder="Digite o código do cupom"></div><button type="button" class="btn" data-eddu-command-action="coupon">Aplicar</button></div>'+
      (d.coupon?'<p>Aplicado: <b>'+esc(d.coupon.code)+'</b> · − '+money(sum.discount)+' <button type="button" class="btn" data-eddu-command-action="remove-coupon">Remover cupom</button></p>':'<p class="sub">O desconto será validado com os cupons ativos cadastrados no Neon.</p>')+'</div>'+
      '<div class="card"><div class="row"><span>Subtotal</span><b>'+money(sum.subtotal)+'</b></div><div class="row"><span>Desconto</span><b>− '+money(sum.discount)+'</b></div><div class="row"><b>Total da comanda</b><b>'+money(sum.total)+'</b></div></div>'+
      '<div class="grid2"><button type="button" class="btn primary" data-eddu-command-action="save-and-pay">Salvar e enviar para pagamento</button><button type="button" class="btn" data-eddu-command-action="save">Salvar comanda</button><button type="button" class="btn" data-eddu-command-action="back">Cancelar</button></div>';
  }
  window.views=window.views||{};
  window.views.command=function(){return window.__EDDU_COMMAND_MODE==='form'?renderForm():renderList();};
  window.edduPrefillCommandFromAppointment=function(sel){const o=sel?.selectedOptions?.[0],d=window.__EDDU_COMMAND_DRAFT;if(!o?.value||!d)return;d.appointmentId=o.value;d.clientId=o.dataset.client||d.clientId;d.professionalId=o.dataset.professional||d.professionalId;refresh();};
  window.edduCreateCommandFromAppointment=function(appointment,items){
    window.__EDDU_COMMAND_DRAFT={id:null,clientId:appointment.client_id||'',professionalId:appointment.professional_id||'',appointmentId:appointment.id||'',items:Array.isArray(items)?items:[],coupon:null,couponCode:'',couponId:null};
    window.__EDDU_COMMAND_MODE='form';
    window.state=window.state||{};window.state.activeAppointmentId=appointment.id||null;
    if(typeof window.render==='function')window.render('command');else window.openSheet?.('command');
    window.toast?.('Atendimento iniciado. Confira os serviços e salve a comanda para abrir o lançamento.');
  };
  async function commandRequest(method,payload){
    const session=await window.EDDU_NEON_REFRESH_SESSION?.();
    const cached=window.__EDDU_NEON_SESSION_DATA||{};
    const token=session?.session?.token||session?.session?.access_token||session?.token||session?.accessToken||session?.session?.accessToken||cached?.session?.token||cached?.session?.access_token||cached?.data?.session?.access_token||cached?.access_token||cached?.accessToken||cached?.token;
    if(!token)throw new Error('Sessão autenticada do Neon indisponível. Entre novamente.');
    const response=await fetch('/api/commands',{method,credentials:'include',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(payload)});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)throw new Error(result.message||result.error||'O Neon não confirmou a ação da comanda ('+response.status+').');
    return result;
  }
  async function saveCommandTransaction(payload,draftId){
    const session=await window.EDDU_NEON_REFRESH_SESSION?.();
    const cached=window.__EDDU_NEON_SESSION_DATA||{};
    const token=session?.session?.token||session?.session?.access_token||session?.token||session?.accessToken||session?.session?.accessToken||cached?.session?.token||cached?.session?.access_token||cached?.data?.session?.access_token||cached?.access_token||cached?.accessToken||cached?.token;
    if(!token)throw new Error('Sessão autenticada do Neon indisponível. Entre novamente.');
    const response=await fetch('/api/commands',{method:draftId?'PATCH':'POST',credentials:'include',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({...payload,...(draftId?{id:draftId}:{})})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)throw new Error(result.message||result.error||('Falha ao salvar comanda ('+response.status+').'));
    if(!result.command?.id||!Array.isArray(result.items)||result.items.length!==payload.items.length)throw new Error('O Neon não confirmou a gravação de todos os itens da comanda.');
    return result;
  }
  async function saveDraft(){
    const d=window.__EDDU_COMMAND_DRAFT;if(!d)throw new Error('Rascunho da comanda não encontrado.');
    d.clientId=$('edduCommandClient')?.value||d.clientId;d.professionalId=$('edduCommandProfessional')?.value||d.professionalId;d.appointmentId=$('edduCommandAppointment')?.value||null;
    if(!UUID.test(d.clientId)||!UUID.test(d.professionalId))throw new Error('Selecione cliente e profissional cadastrados no Neon.');
    if(!d.items.length)throw new Error('Adicione pelo menos um serviço ou produto.');
    const db=await api(),sum=totals(d),professional=rows('professionals').find(x=>x.id===d.professionalId);
    if(!d.id&&d.appointmentId){
      const linked=rows('commands').find(c=>c.appointment_id===d.appointmentId&&!['cancelled','canceled','refunded'].includes(String(c.status||'').toLowerCase()));
      if(linked){
        const linkedStatus=String(linked.status||'').toLowerCase();
        if(!openStatuses.includes(linkedStatus))throw new Error('Este agendamento já possui uma comanda fechada ou enviada ao pagamento. Abra a comanda existente em vez de criar outra.');
        d.id=linked.id;
      }
    }
    if(!(sum.total>=0)||sum.subtotal<=0)throw new Error('O total da comanda precisa ser maior que zero.');
    const payload={client_id:d.clientId,professional_id:d.professionalId,appointment_id:d.appointmentId||null,subtotal:sum.subtotal,total:sum.total,discount:sum.discount,discount_reason:d.coupon?.code||(sum.discount>0?d.couponCode||null:null),items:d.items.map(item=>({item_type:item.item_type,service_id:item.service_id||null,product_id:item.product_id||null,description:item.description,quantity:Number(item.quantity||1),unit_price:Number(item.unit_price||0),total:itemTotal(item),unit_cost:Number(item.unit_cost||0),commission_percent:Number(item.commission_percent??professional?.commission_rate??0)}))};
    const result=await saveCommandTransaction(payload,d.id),command=result.command,saved=result.items;
    data().commandItems=[...rows('commandItems').filter(x=>x.command_id!==command.id),...saved];
    data().commands=[command,...rows('commands').filter(x=>x.id!==command.id)];
    window.state=window.state||{};window.state.commands=data().commands;window.state.activeCommandId=command.id;
    if(d.coupon?.id&&!d.id){try{const coupon=rows('coupons').find(x=>x.id===d.coupon.id);if(coupon)await db.update('coupons',coupon.id,{usage_count:Number(coupon.usage_count||0)+1});}catch(e){console.error('[EDDU] coupon usage counter update failed',e);}}
    window.__EDDU_COMMAND_DRAFT=null;window.__EDDU_COMMAND_MODE='list';window.__EDDU_COMMAND_LIST_VIEW='ongoing';
    window.toast?.(d.id?'Comanda atualizada no Neon com todos os itens.':'Comanda e todos os itens gravados no Neon.');
    try{await window.EDDU_NEON_SYNC?.();}catch(e){console.error('[EDDU] command post-save sync failed',e);}
    refresh();
  }
  window.edduSaveCommandDraft=saveDraft;
  window.edduOpenCommandForEdit=function(id){const command=activeCommands().find(c=>c.id===id);if(!command)throw new Error('Comanda salva não encontrada no Neon.');draftFromCommand(command);};
  async function applyCoupon(){
    const d=window.__EDDU_COMMAND_DRAFT,code=String($('edduCommandCoupon')?.value||'').trim().toUpperCase();
    if(!d||!code)throw new Error('Digite o código do cupom.');
    const c=rows('coupons').find(x=>String(x.code||'').trim().toUpperCase()===code);
    if(!c||c.active!==true)throw new Error('Cupom inexistente ou inativo.');
    const now=Date.now();if(c.starts_at&&new Date(c.starts_at).getTime()>now)throw new Error('Este cupom ainda não está vigente.');
    if(c.expires_at&&new Date(c.expires_at).getTime()<now)throw new Error('Este cupom está expirado.');
    if(c.usage_limit!=null&&Number(c.usage_count||0)>=Number(c.usage_limit))throw new Error('Este cupom atingiu o limite de utilizações.');
    if(c.service_id&&!d.items.some(i=>i.service_id===c.service_id))throw new Error('Este cupom só pode ser usado no serviço correspondente.');
    const type=String(c.type||'').toLowerCase();if(!['percent','percentage','percentual','porcentagem','fixed','amount','valor','fixed_amount'].includes(type))throw new Error('Tipo de desconto do cupom não reconhecido: '+c.type);
    d.coupon={id:c.id,code:c.code,type:c.type,value:Number(c.value)};d.couponCode=c.code;d.existingDiscount=0;refresh();
  }
  async function closeCommand(id){
    const c=activeCommands().find(x=>x.id===id);
    if(!c)throw new Error('Comanda não encontrada.');
    if(!['open','in_service'].includes(String(c.status||'open').toLowerCase()))throw new Error('Somente comandas em atendimento podem ser fechadas.');
    if(!rows('commandItems').some(item=>item.command_id===id)||!Number.isFinite(Number(c.total??0))||Number(c.total??0)<0)throw new Error('A comanda precisa ter ao menos um item e total válido antes de fechar.');
    if(blockingPayment(id))throw new Error('Esta comanda já possui uma cobrança ativa ou quitada. Consulte o pagamento antes de fechar.');
    await api();
    const result=await commandRequest('PATCH',{id,action:'close'}),saved=result.command;
    if(!saved?.id||!['awaiting_payment','paid'].includes(String(saved.status||'').toLowerCase()))throw new Error('O Neon não confirmou o fechamento da comanda.');
    if(result.appointment?.id){
      window.data.appointments=[result.appointment,...rows('appointments').filter(item=>item.id!==result.appointment.id)];
      window.dispatchEvent(new CustomEvent('eddu-neon-data-changed',{detail:{operation:'update',entity:'appointments',row:result.appointment}}));
      try{if(typeof window.edduGoogleCalendarSync==='function')void window.edduGoogleCalendarSync(result.appointment,'update');}catch(calendarError){console.error('[EDDU] appointment completion calendar sync failed',calendarError);}
    }
    data().commands=[saved,...rows('commands').filter(x=>x.id!==id)];
    window.state=window.state||{};window.state.commands=data().commands;
    try{await window.EDDU_NEON_SYNC?.();}catch(syncError){console.error('[EDDU] command close refresh failed',syncError);}
    window.toast?.(String(saved.status||'').toLowerCase()==='paid'?'Comanda encerrada sem saldo a pagar.':'Comanda fechada. Pronta para enviar ao pagamento.');
    window.__EDDU_COMMAND_MODE='list';refresh();
  }
  async function cancelCommand(id){
    if(blockingPayment(id))throw new Error('Esta comanda já possui uma cobrança ativa ou quitada. Cancele ou estorne a cobrança no gateway antes de cancelar a comanda.');
    await api();
    const result=await commandRequest('PATCH',{id,action:'cancel'}),saved=result.command;
    if(!saved?.id||String(saved.status||'').toLowerCase()!=='cancelled')throw new Error('O Neon não confirmou o cancelamento da comanda.');
    if(result.appointment?.id){
      window.data.appointments=[result.appointment,...rows('appointments').filter(item=>item.id!==result.appointment.id)];
      window.dispatchEvent(new CustomEvent('eddu-neon-data-changed',{detail:{operation:'update',entity:'appointments',row:result.appointment}}));
      try{if(typeof window.edduGoogleCalendarSync==='function')void window.edduGoogleCalendarSync({...result.appointment,status:'Cancelado'},'cancel');}catch(calendarError){console.error('[EDDU] appointment cancellation calendar sync failed',calendarError);}
    }
    data().commands=[saved,...rows('commands').filter(x=>x.id!==id)];window.state=window.state||{};window.state.commands=data().commands;
    try{await window.EDDU_NEON_SYNC?.();}catch(syncError){console.error('[EDDU] command cancellation refresh failed',syncError);}
    window.toast?.('Comanda cancelada e confirmada no Neon.');refresh();
  }
  window.edduCancelCommand=cancelCommand;
  window.edduCreateCommand=async()=>{window.__EDDU_COMMAND_MODE='form';await saveDraft();};
  window.edduSendCommandToPayment=sendPayment;
  async function removeCommand(id){
    const c=activeCommands().find(x=>x.id===id);if(!c)throw new Error('Comanda não encontrada.');
    if(String(c.status||'open').toLowerCase()!=='open')throw new Error('Só é possível excluir definitivamente comandas ainda não enviadas para pagamento. Para pagamentos pendentes, use o cancelamento.');
    if(c.appointment_id&&rows('appointments').some(a=>a.id===c.appointment_id&&String(a.status||'').toLowerCase()==='in_progress'))throw new Error('Esta comanda está vinculada a um atendimento em andamento. Use Cancelar comanda para encerrar os dois registros com segurança.');
    const result=await commandRequest('DELETE',{id});
    data().commandItems=rows('commandItems').filter(x=>x.command_id!==id);data().commands=rows('commands').filter(x=>x.id!==id);window.state.commands=data().commands;
    if(window.state.activeCommandId===id)window.state.activeCommandId=null;
    window.toast?.('Comanda excluída do Neon.');refresh();
  }
  async function sendPayment(id){
    let c=activeCommands().find(x=>x.id===id);if(!c)throw new Error('Comanda não encontrada.');
    let status=String(c.status||'open').toLowerCase();
    if(terminal.includes(status))throw new Error(status==='paid'?'Esta comanda já está paga e não possui saldo para nova cobrança.':'Esta comanda já foi encerrada.');
    if(status==='payment_pending')throw new Error('Esta comanda já foi enviada ao aplicativo do cliente e aguarda pagamento.');
    if(blockingPayment(id))throw new Error('Esta comanda já possui cobrança ativa ou quitada. Consulte o pagamento antes de gerar outra cobrança.');
    if(['open','in_service'].includes(status)){
      if(!c.client_id||!c.items.length||!Number.isFinite(Number(c.total))||Number(c.total)<0)throw new Error('A comanda precisa ter cliente, itens e total válido.');
      await closeCommand(id);
      c=activeCommands().find(x=>x.id===id);status=String(c?.status||'').toLowerCase();
      if(status==='paid')return;
      if(status!=='awaiting_payment')throw new Error('A comanda não foi confirmada como fechada no Neon.');
    }
    if(!c.client_id||!c.items.length||!(Number(c.total)>0))throw new Error('A comanda precisa ter cliente, itens e saldo maior que zero para gerar uma cobrança.');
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
        await api();
        await window.EDDU_NEON_SYNC?.();
        const catalogStatus=window.__EDDU_NEON_ENTITY_STATUS||{};
        if(catalogStatus.professionals?.ok===false)throw new Error('Não foi possível carregar os profissionais do Neon: '+catalogStatus.professionals.error);
        if(!rows('professionals').some(x=>x.active!==false))throw new Error('Nenhum profissional ativo foi carregado do Neon.');
        if(!rows('clients').some(x=>x.active!==false))throw new Error('Nenhum cliente ativo foi carregado do Neon.');
        if(!rows('services').some(x=>x.active!==false))throw new Error('Nenhum serviço ativo foi carregado do Neon.');
        window.__EDDU_COMMAND_LIST_VIEW='hub';draftNew();
      }
      else if(action==='ongoing'){window.__EDDU_COMMAND_LIST_VIEW='ongoing';window.__EDDU_COMMAND_MODE='list';refresh();}
      else if(action==='awaiting'){window.__EDDU_COMMAND_LIST_VIEW='awaiting';window.__EDDU_COMMAND_MODE='list';refresh();}
      else if(action==='hub'){window.__EDDU_COMMAND_LIST_VIEW='hub';window.__EDDU_COMMAND_MODE='list';refresh();}
      else if(action==='reload'){await api();await window.EDDU_NEON_SYNC?.();window.__EDDU_COMMAND_MODE='list';refresh();}
      else if(action==='back'){window.__EDDU_COMMAND_DRAFT=null;window.__EDDU_COMMAND_MODE='list';window.toast?.('Operação cancelada. Nenhuma comanda foi gravada.');refresh();}
      else if(action==='edit'){const c=activeCommands().find(x=>x.id===id);if(!c)throw new Error('Comanda não encontrada.');draftFromCommand(c);}
      else if(action==='close')await closeCommand(id);
      else if(action==='add-draft-item'){
        const d=window.__EDDU_COMMAND_DRAFT,raw=$('edduCommandItem')?.value,qty=Number($('edduCommandQty')?.value||1);if(!raw)throw new Error('Selecione um serviço ou produto.');if(!Number.isInteger(qty)||qty<1)throw new Error('Quantidade inválida.');
        const [kind,itemId]=raw.split(':'),item=(kind==='product'?rows('products'):rows('services')).find(x=>x.id===itemId);if(!item)throw new Error('Item não encontrado no Neon.');
        const unit=itemPrice(kind,item);if(!Number.isFinite(unit)||unit<0)throw new Error('Preço inválido.');
        d.items.push({item_type:kind,service_id:kind==='service'?itemId:null,product_id:kind==='product'?itemId:null,description:item.name,quantity:qty,unit_price:unit,total:unit*qty,unit_cost:Number(item.service_cost??item.cost_price??0)});
        refresh();
      }else if(action==='remove-item'){const d=window.__EDDU_COMMAND_DRAFT;d.items.splice(Number(b.dataset.itemIndex),1);refresh();}
      else if(action==='coupon')await applyCoupon();
      else if(action==='remove-coupon'){const d=window.__EDDU_COMMAND_DRAFT;d.coupon=null;d.couponCode='';d.existingDiscount=0;refresh();}
      else if(action==='save-and-pay'){
        await saveDraft();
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
})();