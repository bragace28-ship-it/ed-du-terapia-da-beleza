/* ED & DU — Gestão de Contas a Pagar, backed by Neon. */
(function () {
  'use strict';
  let viewsRef = window.views;
  if (!viewsRef) { try { viewsRef = views; window.views = viewsRef; } catch (_) {} }
  if (!viewsRef) { console.error('[EDDU] Payables runtime: Master view registry unavailable.'); return; }

  const state = window.__EDDU_PAYABLES_UI = window.__EDDU_PAYABLES_UI || {
    rows:[], loaded:false, loading:false, error:'', period:'Mês', reference:new Date().toISOString().slice(0,10),
    status:'Todas', display:'Compacta', editId:null, attachment:null, paymentId:null
  };
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));
  const money = value => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)||0);
  const today = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
  const datePt = value => value ? new Date(String(value).slice(0,10)+'T12:00:00').toLocaleDateString('pt-BR') : 'Sem data';
  const toast = message => { try { window.toast?.(message); } catch (_) {} };
  const sessionHeaders = async () => {
    const result = await window.EDDU_NEON_REFRESH_SESSION?.();
    const session = result?.session || result?.data?.session || result;
    const token = session?.token || session?.accessToken || session?.access_token;
    if (!token) throw new Error('Sessão Neon não disponível. Entre novamente.');
    return { Authorization:'Bearer '+token };
  };
  async function api(path, method='GET', body) {
    const headers = await sessionHeaders();
    const response = await fetch(path, {
      method, credentials:'same-origin', cache:'no-store',
      headers:{ Accept:'application/json', ...headers, ...(body!==undefined?{'Content-Type':'application/json'}:{}) },
      ...(body!==undefined?{body:JSON.stringify(body)}:{})
    });
    const result = await response.json().catch(()=>({}));
    if (!response.ok || result.ok===false) throw new Error(result.error || 'Falha ao comunicar com o Neon ('+response.status+').');
    return result;
  }
  const activeRows = () => state.rows.filter(x=>x.status!=='Cancelada');
  const paidOf = row => Number(row.paid_amount ?? row.total_paid ?? 0);
  const remaining = row => Math.max(0,Number(row.amount||0)-paidOf(row));
  function dueStatus(row) {
    if (row.status==='Cancelada') return 'Cancelada';
    if (remaining(row)<=0.005) return 'Paga';
    if (paidOf(row)>0) return 'Parcial';
    if (row.due_at && row.due_at<today()) return 'Vencida';
    return 'Aberta';
  }
  function daysLabel(row) {
    const status=dueStatus(row);
    if (status==='Paga') return '<span class="eddu-pay-tag paid">✓ Pago</span>';
    if (status==='Cancelada') return '<span class="eddu-pay-tag cancelled">Cancelada</span>';
    const due=new Date(String(row.due_at||'')+'T12:00:00');
    if (!Number.isFinite(due.getTime())) return '';
    const diff=Math.round((due-new Date(today()+'T12:00:00'))/86400000);
    if (diff<0) return '<span class="eddu-pay-tag overdue">Vencida · '+Math.abs(diff)+' '+(Math.abs(diff)===1?'dia':'dias')+'</span>';
    if (diff===0) return '<span class="eddu-pay-tag today">Vence hoje</span>';
    return '<span class="eddu-pay-tag soon">Vence em '+diff+' '+(diff===1?'dia':'dias')+'</span>';
  }
  function classification(row) {
    const value=String(row.classification||row.metadata?.classification||'Salão');
    return '<span class="eddu-pay-class '+(value==='Casa'?'home':value==='Híbrida'?'hybrid':'salon')+'">'+esc(value)+'</span>';
  }
  function dateRange() {
    const ref=new Date(state.reference+'T12:00:00');
    if (state.period==='Dia') return [state.reference,state.reference];
    if (state.period==='Semana') {
      const start=new Date(ref); start.setDate(start.getDate()-((start.getDay()+6)%7));
      const end=new Date(start); end.setDate(start.getDate()+6);
      return [start.toISOString().slice(0,10),end.toISOString().slice(0,10)];
    }
    const start=new Date(ref.getFullYear(),ref.getMonth(),1), end=new Date(ref.getFullYear(),ref.getMonth()+1,0);
    return [start.toISOString().slice(0,10),end.toISOString().slice(0,10)];
  }
  function summary() {
    const ref=new Date(state.reference+'T12:00:00');
    const start=new Date(ref.getFullYear(),ref.getMonth(),1).toISOString().slice(0,10);
    const end=new Date(ref.getFullYear(),ref.getMonth()+1,0).toISOString().slice(0,10);
    const month=state.rows.filter(x=>x.due_at>=start&&x.due_at<=end&&x.status!=='Cancelada');
    const due=month.filter(x=>!['Paga','Cancelada'].includes(dueStatus(x))&&dueStatus(x)!=='Vencida').reduce((n,x)=>n+remaining(x),0);
    const overdue=state.rows.filter(x=>x.status!=='Cancelada'&&dueStatus(x)==='Vencida').reduce((n,x)=>n+remaining(x),0);
    const paid=state.rows.filter(x=>x.status!=='Cancelada'&&dueStatus(x)==='Paga'&&x.due_at>=start&&x.due_at<=end).reduce((n,x)=>n+paidOf(x),0);
    const pending=state.rows.filter(x=>x.status!=='Cancelada').reduce((n,x)=>n+remaining(x),0);
    return {due,overdue,paid,pending};
  }
  function filteredRows() {
    let rows=state.rows.slice();
    const [from,to]=dateRange();
    if (state.status==='Canceladas') rows=rows.filter(x=>x.status==='Cancelada');
    else {
      rows=rows.filter(x=>x.due_at>=from&&x.due_at<=to);
      if (state.status==='A vencer') rows=rows.filter(x=>x.status!=='Cancelada'&&['Aberta','Parcial'].includes(dueStatus(x)));
      if (state.status==='Vencidas') rows=rows.filter(x=>x.status!=='Cancelada'&&dueStatus(x)==='Vencida');
      if (state.status==='Parciais') rows=rows.filter(x=>x.status!=='Cancelada'&&dueStatus(x)==='Parcial');
      if (state.status==='Quitadas') rows=rows.filter(x=>x.status!=='Cancelada'&&dueStatus(x)==='Paga');
    }
    return rows.sort((a,b)=>{
      if (a.status==='Cancelada'&&b.status!=='Cancelada') return 1;
      if (b.status==='Cancelada'&&a.status!=='Cancelada') return -1;
      return String(a.due_at||'9999-12-31').localeCompare(String(b.due_at||'9999-12-31')) || String(a.description||'').localeCompare(String(b.description||''));
    });
  }
  async function load(refreshView=true) {
    if (state.loading) return;
    state.loading=true; state.error='';
    try {
      const result=await api('/api/payables');
      state.rows=Array.isArray(result.payables)?result.payables:[];
      state.loaded=true;
    } catch(error) {
      state.error=String(error?.message||error);
      toast('Contas a pagar: '+state.error);
    } finally {
      state.loading=false;
      if (refreshView && document.getElementById('shade')?.classList.contains('show') && typeof window.render==='function') window.render(window.__EDDU_PAYABLES_RETURN_VIEW==='finance'?'finance':'payables');
    }
  }
  const metric = (label,value,kind,caption) => '<div class="eddu-pay-metric '+kind+'"><small>'+label+'</small><b>'+money(value)+'</b><span>'+caption+'</span></div>';
  function controls() {
    return '<section class="eddu-pay-controls"><b>Consultar por período</b>'+
      '<div class="eddu-pay-segments">'+['Dia','Semana','Mês'].map(x=>'<button type="button" class="'+(state.period===x?'active':'')+'" data-eddu-pay-period="'+x+'">'+x+'</button>').join('')+'</div>'+
      '<label>Data de referência<input type="date" id="edduPayReference" value="'+esc(state.reference)+'"></label>'+
      '<label>Tipo de visualização<select id="edduPayDisplay"><option value="Normal" '+(state.display==='Normal'?'selected':'')+'>Normal</option><option value="Compacta" '+(state.display==='Compacta'?'selected':'')+'>Lista compacta</option></select></label>'+
      '<label>Resumo da lista<select id="edduPayStatus">'+[['Todas','Todas as contas'],['A vencer','A vencer'],['Vencidas','Vencidas'],['Parciais','Parcialmente pagas'],['Quitadas','Quitadas'],['Canceladas','Canceladas']].map(([v,l])=>'<option value="'+v+'" '+(state.status===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label></section>';
  }
  function actions(row) {
    const id=esc(row.id),status=dueStatus(row);
    if (status==='Cancelada') return '<div class="eddu-pay-actions"><button title="Excluir definitivamente" data-eddu-pay-action="delete" data-id="'+id+'">⌫</button></div>';
    if (status==='Paga') return '<div class="eddu-pay-actions"><button title="Ver pagamentos" data-eddu-pay-action="details" data-id="'+id+'">◉</button><button title="Editar registro" data-eddu-pay-action="edit" data-id="'+id+'">✎</button></div>';
    return '<div class="eddu-pay-actions"><button class="pay" title="Registrar pagamento" data-eddu-pay-action="pay" data-id="'+id+'">✓</button><button title="Editar conta" data-eddu-pay-action="edit" data-id="'+id+'">✎</button><button class="cancel" title="Cancelar conta" data-eddu-pay-action="cancel" data-id="'+id+'">×</button></div>';
  }
  function rowHtml(row) {
    const status=dueStatus(row), tag=daysLabel(row);
    if (state.display==='Compacta') {
      const balanceInfo=status==='Parcial'?'<span class="eddu-pay-partial-balance">Parcial · pago '+money(paidOf(row))+' · falta '+money(remaining(row))+'</span>':'';
      return '<article class="eddu-pay-compact '+(status==='Vencida'?'is-overdue':'')+'"><div class="eddu-pay-compact-main"><div class="eddu-pay-compact-top"><b>'+esc(row.description)+'</b><strong>'+money(row.amount)+'</strong></div><div class="eddu-pay-compact-bottom"><span>'+datePt(row.due_at)+' · '+esc(row.supplier||'Sem origem')+' · '+classification(row)+'</span>'+tag+balanceInfo+'</div></div>'+actions(row)+'</article>';
    }
    return '<article class="eddu-pay-card"><div class="eddu-pay-card-head"><div><b>'+esc(row.description)+'</b><small>'+esc(row.supplier||'Sem origem')+' · '+datePt(row.due_at)+'</small></div><strong>'+money(row.amount)+'</strong></div><div class="eddu-pay-meta">'+classification(row)+' '+tag+'</div>'+
      '<div class="eddu-pay-card-balance"><span>Pago '+money(paidOf(row))+'</span><b>Restante '+money(remaining(row))+'</b></div>'+
      '<div class="eddu-pay-card-actions">'+(status==='Cancelada'?actions(row):status==='Paga'?actions(row):'<button class="primary" data-eddu-pay-action="pay" data-id="'+esc(row.id)+'">Registrar pagamento</button><button data-eddu-pay-action="edit" data-id="'+esc(row.id)+'">Editar</button><button class="danger" data-eddu-pay-action="cancel" data-id="'+esc(row.id)+'">Cancelar</button>')+'</div></article>';
  }
  function dashboard() {
    const sums=summary(), rows=filteredRows();
    const [from,to]=dateRange();
    const canceled=state.status==='Canceladas';
    return '<div class="eddu-pay-dashboard"><header><h2>Gestão de Contas a Pagar</h2><p>Resumo e acompanhamento dos compromissos financeiros.</p></header>'+
      '<div class="eddu-pay-metrics">'+metric('A vencer em '+new Date(state.reference+'T12:00:00').toLocaleDateString('pt-BR',{month:'long'}),sums.due,'due','Contas ativas no mês')+
      metric('Vencidas',sums.overdue,'over','Saldo em atraso')+metric('Quitadas no mês',sums.paid,'paid','Pagamentos concluídos')+metric('Saldo pendente total',sums.pending,'pending','Saldo ainda não pago')+'</div>'+
      '<button class="eddu-pay-add" type="button" data-eddu-pay-action="new">＋ ADICIONAR NOVA CONTA</button>'+
      controls()+
      '<div class="eddu-pay-list-head"><b>'+ (canceled?'Contas canceladas':'Contas por vencimento') +'</b><small>'+datePt(from)+' a '+datePt(to)+'</small></div>'+
      (state.error?'<div class="eddu-pay-error">'+esc(state.error)+'</div>':'')+
      (rows.length?rows.map(rowHtml).join(''):'<div class="eddu-pay-empty">Nenhuma conta encontrada para este filtro.</div>')+
      '<div class="eddu-pay-note">Contas canceladas ficam no fim da listagem e não entram nos totais. Exclusão definitiva só é oferecida para contas canceladas.</div></div>';
  }
  function formView() {
    const row=state.editId?state.rows.find(x=>x.id===state.editId):null;
    const v=row||{};
    return '<div class="eddu-pay-form"><h2>'+(row?'Editar conta a pagar':'Nova conta a pagar')+'</h2><p>Dados básicos e documento anexo.</p>'+
      '<label>Descrição da conta<input id="edduPayDesc" required maxlength="180" value="'+esc(v.description||'')+'" placeholder="Ex.: Fatura cartão Nubank"></label>'+
      '<div class="eddu-pay-form-grid"><label>Valor total<input id="edduPayAmount" type="number" min="0.01" step="0.01" required value="'+(v.amount??'')+'" placeholder="0,00"></label><label>Vencimento<input id="edduPayDue" type="date" required value="'+esc(String(v.due_at||'').slice(0,10))+'"></label></div>'+
      '<label>Origem<input id="edduPaySupplier" value="'+esc(v.supplier||'')+'" placeholder="Ex.: Cartão Nubank, fornecedor, operadora"></label>'+
      '<div class="eddu-pay-form-grid"><label>Categoria<input id="edduPayCategory" value="'+esc(v.category||'')+'" placeholder="Ex.: Energia, produtos, aluguel"></label><label>Classificação<select id="edduPayClass">'+['Salão','Casa','Híbrida'].map(x=>'<option '+((v.classification||'Salão')===x?'selected':'')+'>'+x+'</option>').join('')+'</select></label></div>'+
      '<label>Observações<textarea id="edduPayNotes" rows="3">'+esc(v.metadata?.notes||'')+'</textarea></label>'+
      '<label class="eddu-pay-upload">Fotografar ou anexar conta<input id="edduPayAttachment" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" capture="environment"><small id="edduPayAttachmentName">'+(v.documents?.[0]?.filename||'Foto ou PDF · até 1,4 MB')+'</small></label>'+
      '<div class="eddu-pay-form-actions"><button type="button" class="btn" data-eddu-pay-action="back">Cancelar</button><button type="button" class="btn primary" data-eddu-pay-action="save">Salvar conta</button></div>'+
      (row?'<p class="eddu-pay-note">Saldo já pago: '+money(paidOf(row))+' · o valor total não pode ficar abaixo do que já foi pago.</p>':'')+'</div>';
  }
  function paymentView() {
    const row=state.rows.find(x=>x.id===state.paymentId);
    if(!row) return '<h2>Conta não encontrada</h2>';
    return '<div class="eddu-pay-form"><h2>Registrar pagamento</h2><p>'+esc(row.description)+' · Total '+money(row.amount)+'</p>'+
      '<div class="eddu-pay-payment-balance"><span>Já pago</span><b>'+money(paidOf(row))+'</b><span>Restante</span><b>'+money(remaining(row))+'</b></div>'+
      '<label>Valor pago agora<input id="edduPayPaymentAmount" type="number" min="0.01" max="'+remaining(row).toFixed(2)+'" step="0.01" placeholder="0,00"></label>'+
      '<label>Data do pagamento<input id="edduPayPaidAt" type="date" value="'+today()+'"></label>'+
      '<label>Forma de pagamento<select id="edduPayMethod"><option>PIX</option><option>Dinheiro</option><option>Cartão</option><option>Transferência</option><option>Boleto</option><option>Débito automático</option><option>Outro</option></select></label>'+
      '<label>Observação<input id="edduPayPaymentNotes" placeholder="Opcional"></label>'+
      '<div class="eddu-pay-form-actions"><button class="btn" data-eddu-pay-action="back">Cancelar</button><button class="btn primary" data-eddu-pay-action="save-payment">Confirmar pagamento</button></div></div>';
  }
  function detailView() {
    const row=state.rows.find(x=>x.id===state.paymentId);
    if(!row) return '<h2>Conta não encontrada</h2>';
    const payments=Array.isArray(row.payments)?row.payments:[];
    return '<div class="eddu-pay-form"><h2>Histórico da conta</h2><p>'+esc(row.description)+' · Vencimento '+datePt(row.due_at)+'</p>'+
      '<div class="eddu-pay-payment-balance"><span>Valor original</span><b>'+money(row.amount)+'</b><span>Total pago</span><b>'+money(paidOf(row))+'</b><span>Saldo restante</span><b>'+money(remaining(row))+'</b></div>'+
      (payments.length?payments.map(p=>'<article class="eddu-pay-compact"><div class="eddu-pay-compact-main"><div class="eddu-pay-compact-top"><b>'+datePt(p.paid_at)+'</b><strong>'+money(p.amount)+'</strong></div><div class="eddu-pay-compact-bottom"><span>'+esc(p.method||'Forma não informada')+' · '+esc(p.notes||'')+'</span></div></div></article>').join(''):'<p class="eddu-pay-empty">Nenhum pagamento registrado.</p>')+
      '<div class="eddu-pay-form-actions"><button class="btn" data-eddu-pay-action="back">Voltar</button>'+(remaining(row)>0?'<button class="btn primary" data-eddu-pay-action="pay" data-id="'+esc(row.id)+'">Registrar pagamento</button>':'')+'</div></div>';
  }
  viewsRef.payables = function () { window.__EDDU_PAYABLES_RETURN_VIEW='payables'; if(!state.loaded&&!state.loading) setTimeout(()=>load(true),0); return dashboard(); };
  viewsRef.payableNew = function () { window.__EDDU_PAYABLES_RETURN_VIEW='payables'; if(!state.editId)state.editId=null; state.attachment=null; return formView(); };
  viewsRef.payablePayment = paymentView;
  viewsRef.payableDetails = detailView;

  const financeFilter=window.__EDDU_FINANCE_FILTER=window.__EDDU_FINANCE_FILTER||{period:'Mês',reference:today()};
  function financeRange(){
    const ref=new Date((financeFilter.reference||today())+'T12:00:00');
    if(financeFilter.period==='Dia')return [financeFilter.reference,financeFilter.reference];
    if(financeFilter.period==='Semana'){const a=new Date(ref);a.setDate(a.getDate()-((a.getDay()+6)%7));const b=new Date(a);b.setDate(b.getDate()+6);return [a.toISOString().slice(0,10),b.toISOString().slice(0,10)];}
    return [new Date(ref.getFullYear(),ref.getMonth(),1).toISOString().slice(0,10),new Date(ref.getFullYear(),ref.getMonth()+1,0).toISOString().slice(0,10)];
  }
  function financePeriodMarkup(){
    const [from,to]=financeRange();
    const tx=Array.isArray(window.data?.financialTransactions)?window.data.financialTransactions:[];
    const dateOf=x=>String(x.paid_at||x.due_date||x.created_at||'').slice(0,10);
    const inRows=tx.filter(x=>x.direction==='in'&&['paid','paga','recebido'].includes(String(x.status||'').toLowerCase())&&dateOf(x)>=from&&dateOf(x)<=to);
    let entries=inRows.reduce((n,x)=>n+Number(x.amount||0),0);
    if(!inRows.length){
      const receipts=Array.isArray(window.data?.receivables)?window.data.receivables:[];
      entries=receipts.filter(x=>String(x.due_at||x.due||'').slice(0,10)>=from&&String(x.due_at||x.due||'').slice(0,10)<=to)
        .reduce((n,x)=>n+Number(x.paid_amount??x.paid??0),0);
    }
    const otherPaid=tx.filter(x=>x.direction==='out'&&x.type!=='payable'&&['paid','paga','pago'].includes(String(x.status||'').toLowerCase())&&dateOf(x)>=from&&dateOf(x)<=to)
      .reduce((n,x)=>n+Number(x.amount||0),0);
    const payablePaid=state.rows.reduce((n,x)=>n+(x.payments||[]).filter(p=>String(p.paid_at||'').slice(0,10)>=from&&String(p.paid_at||'').slice(0,10)<=to).reduce((s,p)=>s+Number(p.amount||0),0),0);
    const pending=state.rows.filter(x=>x.status!=='Cancelada'&&x.due_at>=from&&x.due_at<=to).reduce((n,x)=>n+remaining(x),0);
    const out=otherPaid+payablePaid, result=entries-out, projected=result-pending;
    return '<section class="eddu-finance-period"><b>Consultar resultado por período</b><div class="eddu-finance-segments">'+['Dia','Semana','Mês'].map(x=>'<button type="button" data-eddu-fin-period="'+x+'" class="'+(financeFilter.period===x?'active':'')+'">'+x+'</button>').join('')+'</div>'+
      '<label>Data de referência<input id="edduFinanceReference" type="date" value="'+esc(financeFilter.reference||today())+'"></label>'+
      '<div class="eddu-finance-results"><div><small>Entradas</small><b>'+money(entries)+'</b></div><div><small>Saídas pagas</small><b>'+money(out)+'</b></div><div><small>Saídas pendentes</small><b>'+money(pending)+'</b></div><div><small>Restante realizado</small><b>'+money(result)+'</b></div></div>'+
      '<div class="eddu-finance-projected">Saldo projetado após pendências <b>'+money(projected)+'</b></div></section>';
  }
  const originalFinance=viewsRef.finance;
  if(typeof originalFinance==='function'){
    viewsRef.finance=function(){
      window.__EDDU_PAYABLES_RETURN_VIEW='finance'; if(!state.loaded&&!state.loading)setTimeout(()=>load(true),0);
      let base=originalFinance();
      const oldFinanceRoot='<div class="'+['fi','n33'].join('')+' v8-finance">';
      const newFinanceRoot='<div class="'+['fi','n33'].join('')+' v8-finance eddu-finance-extended">';
      base=base.replace(oldFinanceRoot,newFinanceRoot);
      base=base.replace('<div class="metric-grid">',financePeriodMarkup()+'<div class="metric-grid">');
      return base;
    };
  }
  document.addEventListener('click',event=>{
    const button=event.target?.closest?.('[data-eddu-fin-period]');if(!button)return;
    financeFilter.period=button.getAttribute('data-eddu-fin-period')||'Mês';
    if(typeof window.render==='function')window.render('finance');
  });
  document.addEventListener('change',event=>{
    if(event.target?.id==='edduFinanceReference'){
      financeFilter.reference=event.target.value||today();
      if(typeof window.render==='function')window.render('finance');
    }
  });

  window.edduPayablesReload=load;
  window.edduFinancePeriodChange=function(){
    const date=$('edduFinanceReference')?.value;
    const period=$('edduFinancePeriod')?.value;
    if(date) window.__EDDU_FINANCE_FILTER.reference=date;
    if(period) window.__EDDU_FINANCE_FILTER.period=period;
    if(typeof window.render==='function') window.render('finance');
  };
  window.edduPayablesSetPeriod = function(value) { state.period=value; if(typeof window.render==='function') window.render('payables'); };
  document.addEventListener('change',event=>{
    const target=event.target;
    if(target?.id==='edduPayReference'){state.reference=target.value||today();if(typeof window.render==='function')window.render('payables');}
    if(target?.id==='edduPayStatus'){state.status=target.value;if(typeof window.render==='function')window.render('payables');}
    if(target?.id==='edduPayDisplay'){state.display=target.value;if(typeof window.render==='function')window.render('payables');}
    if(target?.id==='edduPayAttachment'){
      const file=target.files?.[0]; state.attachment=null;
      if(file){
        if(file.size>1400000){toast('Anexo acima de 1,4 MB. Reduza o arquivo e tente novamente.');target.value='';return;}
        const reader=new FileReader(); reader.onload=()=>{state.attachment={filename:file.name,mime_type:file.type,data:String(reader.result||'')};const name=$('edduPayAttachmentName');if(name)name.textContent=file.name;};reader.onerror=()=>toast('Não foi possível ler o arquivo.');reader.readAsDataURL(file);
      }
    }
  });
  document.addEventListener('click',async event=>{
    const period=event.target?.closest?.('[data-eddu-pay-period]');
    if(period){state.period=period.getAttribute('data-eddu-pay-period');if(typeof window.render==='function')window.render('payables');return;}
    const button=event.target?.closest?.('[data-eddu-pay-action]');
    if(!button)return;
    const action=button.getAttribute('data-eddu-pay-action'),id=button.getAttribute('data-id');
    try {
      if(action==='new'){state.editId=null;state.attachment=null;window.openSheet('payableNew');return;}
      if(action==='back'){window.openSheet('payables');return;}
      if(action==='edit'){state.editId=id;state.attachment=null;window.openSheet('payableNew');return;}
      if(action==='pay'){state.paymentId=id;window.openSheet('payablePayment');return;}
      if(action==='details'){state.paymentId=id;window.openSheet('payableDetails');return;}
      if(action==='save'){
        const description=$('edduPayDesc')?.value.trim(),amount=Number($('edduPayAmount')?.value),due_at=$('edduPayDue')?.value;
        if(!description||!(amount>0)||!due_at)throw new Error('Preencha descrição, valor e vencimento.');
        const row=state.editId;
        if(row&&amount<paidOf(state.rows.find(x=>x.id===row)))throw new Error('O valor não pode ser menor que o total já pago.');
        const payload={description,amount,due_at,supplier:$('edduPaySupplier')?.value,category:$('edduPayCategory')?.value,classification:$('edduPayClass')?.value,metadata:{notes:$('edduPayNotes')?.value||''},...(state.attachment?{attachment:state.attachment}:{})};
        const result=row?await api('/api/payables','PATCH',{id:row,...payload}):await api('/api/payables','POST',payload);
        toast('Conta salva no Neon.');
        state.loaded=false;await load();state.editId=null;state.attachment=null;window.openSheet('payables');return;
      }
      if(action==='save-payment'){
        const amount=Number($('edduPayPaymentAmount')?.value);
        if(!(amount>0)||amount>remaining(state.rows.find(x=>x.id===state.paymentId)))throw new Error('Informe um valor válido, até o saldo restante.');
        await api('/api/payables','POST',{action:'payment',id:state.paymentId,payment_amount:amount,paid_at:$('edduPayPaidAt')?.value,method:$('edduPayMethod')?.value,notes:$('edduPayPaymentNotes')?.value});
        toast('Pagamento registrado e saldo recalculado no Neon.');
        state.loaded=false;await load();window.openSheet('payables');return;
      }
      if(action==='cancel'){
        if(!window.confirm('Cancelar esta conta? Ela ficará no histórico de canceladas.'))return;
        await api('/api/payables','POST',{action:'cancel',id,reason:'Cancelada pelo usuário'});
        toast('Conta cancelada e mantida no histórico.');
        state.loaded=false;await load();return;
      }
      if(action==='delete'){
        if(!window.confirm('Excluir definitivamente esta conta cancelada, seus anexos e histórico de pagamentos? Esta ação não pode ser desfeita.'))return;
        await api('/api/payables','DELETE',{id});
        toast('Conta cancelada excluída definitivamente.');
        state.loaded=false;await load();return;
      }
    } catch(error) { toast('Não foi possível concluir: '+String(error?.message||error)); }
  });

  const style=document.createElement('style');style.id='eddu-payables-runtime-style';style.textContent=
    '.eddu-pay-dashboard,.eddu-pay-form{display:grid;gap:13px;padding:2px 0 18px;color:var(--text,#29202f)}'+
    '.eddu-pay-dashboard header h2,.eddu-pay-form h2{margin:2px 0 4px;color:#64229c;font-size:25px}.eddu-pay-dashboard header p,.eddu-pay-form>p{margin:0;color:#766d7c;font-size:13px}'+
    '.eddu-pay-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}'+
    '.eddu-pay-metric{border-radius:14px;padding:13px;background:#f4eafa;display:grid;gap:5px;min-width:0}.eddu-pay-metric b{font-size:21px;color:#63239a}.eddu-pay-metric small{font-weight:700;color:#64586d}.eddu-pay-metric span{font-size:10px;color:#7b7180}.eddu-pay-metric.over{background:#fff0ed}.eddu-pay-metric.over b{color:#b94332}.eddu-pay-metric.paid{background:#edf7ed}.eddu-pay-metric.paid b{color:#28743c}.eddu-pay-metric.pending{background:#f1f1f5}.eddu-pay-add{width:100%;min-height:52px;border:0;border-radius:13px;background:linear-gradient(90deg,#7622ad,#a632d8);color:#fff;font-weight:800;font-size:15px;cursor:pointer}'+
    '.eddu-pay-controls{border:1px solid #e6dce9;border-radius:15px;padding:13px;display:grid;gap:9px}.eddu-pay-controls>b{color:#63239a}.eddu-pay-segments{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.eddu-pay-segments button{border:1px solid #e0d5e5;background:#f7f4f8;border-radius:9px;padding:10px;font-weight:700}.eddu-pay-segments button.active{background:#7622ad;color:#fff;border-color:#7622ad}.eddu-pay-controls label,.eddu-pay-form label{display:grid;gap:5px;font-size:12px;font-weight:700;color:#625969}.eddu-pay-controls input,.eddu-pay-controls select,.eddu-pay-form input,.eddu-pay-form select,.eddu-pay-form textarea{width:100%;min-width:0;border:1px solid #dcd5df;border-radius:10px;padding:11px;background:#fff;color:#26202a}.eddu-pay-list-head{display:flex;align-items:center;justify-content:space-between;color:#63239a;margin-top:2px}.eddu-pay-list-head small{color:#7a7180;font-size:10px}.eddu-pay-card,.eddu-pay-compact{border:1px solid #e4dce8;border-radius:12px;padding:11px;background:#fff}.eddu-pay-card{display:grid;gap:9px}.eddu-pay-card-head,.eddu-pay-compact-top,.eddu-pay-compact-bottom{display:flex;align-items:center;justify-content:space-between;gap:8px}.eddu-pay-card-head b,.eddu-pay-compact b{font-size:13px}.eddu-pay-card-head small{display:block;color:#746b7a;font-size:11px;margin-top:4px}.eddu-pay-meta{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.eddu-pay-card-balance{display:flex;justify-content:space-between;font-size:11px;color:#716779}.eddu-pay-card-balance b{color:#b13b32}.eddu-pay-tag,.eddu-pay-class{display:inline-flex;align-items:center;gap:4px;padding:4px 7px;border-radius:999px;font-size:10px;font-weight:800;white-space:nowrap}.eddu-pay-tag.overdue{background:#ffe2dd;color:#ad3326}.eddu-pay-tag.soon{background:#fff2cf;color:#8b5b00}.eddu-pay-tag.today{background:#ffdfbc;color:#8b4400}.eddu-pay-tag.paid{background:#dff2e3;color:#236c39}.eddu-pay-tag.cancelled{background:#eee9f0;color:#716778}.eddu-pay-class.salon{background:#f0e6fa;color:#64229c}.eddu-pay-class.home{background:#e8f0ff;color:#2d548e}.eddu-pay-class.hybrid{background:#fff0da;color:#93601a}.eddu-pay-actions,.eddu-pay-card-actions{display:flex;gap:7px;justify-content:flex-end;align-items:center}.eddu-pay-actions button{border:1px solid #e4dce8;background:#f8f6f9;border-radius:8px;width:30px;height:29px;cursor:pointer}.eddu-pay-actions button.pay{color:#27743b}.eddu-pay-actions button.cancel,.eddu-pay-card-actions button.danger{color:#a32f2f}.eddu-pay-card-actions button{border:1px solid #e3dbe8;border-radius:8px;background:#fff;padding:8px 10px;font-size:11px}.eddu-pay-compact{display:flex;align-items:center;gap:5px;padding:8px 7px;border-radius:9px}.eddu-pay-compact.is-overdue{border-left:3px solid #c83b31}.eddu-pay-compact-main{flex:1;min-width:0;display:grid;gap:4px}.eddu-pay-compact-top strong{white-space:nowrap;font-size:12px}.eddu-pay-compact-bottom{justify-content:flex-start;flex-wrap:wrap}.eddu-pay-compact-bottom>span:first-child{font-size:10px;color:#766d7c}.eddu-pay-partial-balance{font-size:10px;color:#8b5b00;font-weight:800}.eddu-pay-compact .eddu-pay-actions{gap:3px}.eddu-pay-compact .eddu-pay-actions button{width:27px;height:27px}.eddu-pay-empty,.eddu-pay-note{border-radius:10px;background:#f7f4f8;padding:12px;color:#786f7d;font-size:11px}.eddu-pay-error{background:#fff0ed;color:#a32f2f;padding:10px;border-radius:10px}.eddu-pay-form{border:1px solid #e7ddea;border-radius:16px;padding:14px}.eddu-pay-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.eddu-pay-form-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px}.eddu-pay-upload{border:1px dashed #b88bd8;border-radius:12px;padding:13px;background:#faf6fd}.eddu-pay-upload input{padding:7px;border:0}.eddu-pay-payment-balance{display:grid;grid-template-columns:1fr auto;gap:7px;background:#f4eafa;border-radius:12px;padding:12px}.eddu-pay-payment-balance b{color:#63239a}.eddu-pay-note{margin:0}.eddu-pay-dashboard button:focus-visible,.eddu-pay-form button:focus-visible{outline:2px solid #7622ad;outline-offset:2px}'+
    '.eddu-finance-period{border:1px solid #e6dce9;border-radius:15px;padding:13px;display:grid;gap:10px;margin:12px 0}.eddu-finance-period>b{color:#63239a}.eddu-finance-segments{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.eddu-finance-segments button{border:1px solid #e0d5e5;background:#f7f4f8;border-radius:9px;padding:10px;font-weight:700}.eddu-finance-segments button.active{background:#7622ad;color:#fff;border-color:#7622ad}.eddu-finance-period label{display:grid;gap:5px;font-size:12px;font-weight:700;color:#625969}.eddu-finance-period input{width:100%;border:1px solid #dcd5df;border-radius:10px;padding:11px;background:#fff}.eddu-finance-results{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.eddu-finance-results>div{background:#f4eafa;border-radius:11px;padding:11px;display:grid;gap:5px}.eddu-finance-results small{font-size:11px;color:#6d6274}.eddu-finance-results b{font-size:17px;color:#63239a}.eddu-finance-projected{display:flex;justify-content:space-between;gap:8px;border-top:1px solid #e6dce9;padding-top:10px;font-size:12px}.eddu-finance-projected b{color:#28743c}.eddu-finance-extended>.v8-monthbar{display:none!important}.eddu-finance-extended>.metric-grid{display:none!important}'+
    '.eddu-pay-hotspot{color:#64229a!important;font-size:12px!important;font-weight:900!important;background:rgba(255,255,255,.92)!important;border:1px solid #e4d6ee!important;border-radius:11px!important;box-shadow:0 4px 12px #4b1e6b30!important;padding:5px!important;white-space:normal!important;line-height:1.15!important}'+
    '@media(max-width:430px){.eddu-pay-form-grid{grid-template-columns:1fr}.eddu-pay-compact{align-items:flex-start}.eddu-pay-compact-bottom{align-items:flex-start}.eddu-pay-compact .eddu-pay-actions{padding-top:2px}}';
  if(!document.getElementById(style.id))document.head.appendChild(style);

  function replaceProShortcut() {
    const pro=document.getElementById('professional');
    if(!pro)return;
    const hotspot=[...pro.querySelectorAll('button.hot')].find(button=>{
      const s=button.getAttribute('style')||'';
      return /left\s*:\s*35%/i.test(s)&&/top\s*:\s*75%/i.test(s);
    });
    if(!hotspot)return;
    hotspot.setAttribute('onclick',"openSheet('payables')");
    hotspot.setAttribute('aria-label','Abrir Gestão de Contas a Pagar');
    hotspot.classList.add('eddu-pay-hotspot');
    hotspot.textContent='Gestão de Contas a Pagar';
  }
  replaceProShortcut();
  document.addEventListener('DOMContentLoaded',replaceProShortcut);

  /* Replace static dashboard/report demo figures with confirmed Neon transactions. */
  const commercialTarget=7000;
  const brlCommercial=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)||0);
  function commercialMetrics(){
    const now=new Date(),monthStart=new Date(now.getFullYear(),now.getMonth(),1),monthEnd=new Date(now.getFullYear(),now.getMonth()+1,1);
    const tx=Array.isArray(window.data?.financialTransactions)?window.data.financialTransactions:[];
    const dateOf=row=>{const value=row.paid_at||row.due_date||row.created_at||row.transaction_date||'';const date=new Date(String(value).slice(0,10)+'T12:00:00');return Number.isNaN(date.getTime())?null:date;};
    const paid=tx.filter(row=>row.direction==='in'&&['paid','paga','recebido','received','settled'].includes(String(row.status||'').toLowerCase()));
    const monthPaid=paid.filter(row=>{const d=dateOf(row);return d&&d>=monthStart&&d<monthEnd;});
    const revenue=monthPaid.reduce((sum,row)=>sum+Number(row.amount||0),0);
    const appointments=Array.isArray(window.data?.appointments)?window.data.appointments:[];
    const activeAppointments=appointments.filter(row=>!['cancelled','canceled','cancelado','no_show'].includes(String(row.status||'').toLowerCase()));
    const today=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
    const todayCount=activeAppointments.filter(row=>String(row.starts_at||row.date||'').slice(0,10)===today).length;
    const weekStart=new Date(now);weekStart.setDate(now.getDate()-6);weekStart.setHours(0,0,0,0);
    const weekClients=new Set(activeAppointments.filter(row=>{const d=new Date(row.starts_at||((row.date||'')+'T12:00:00'));return Number.isFinite(d.getTime())&&d>=weekStart&&d<=now;}).map(row=>row.client_id).filter(Boolean)).size;
    return {revenue,target:commercialTarget,remaining:Math.max(0,commercialTarget-revenue),progress:Math.min(100,Math.round(revenue/commercialTarget*100)),todayCount,weekClients,transactions:monthPaid.length};
  }
  function updateCommercialOverlay(){
    const node=document.querySelector('.performance-card-overlay');if(!node)return;
    const m=commercialMetrics(),values=node.querySelectorAll('.pc-k b');
    if(values[0])values[0].textContent=brlCommercial(m.revenue);
    if(values[1])values[1].textContent=m.progress+'%';
    if(values[2])values[2].textContent=brlCommercial(m.target);
    const bar=node.querySelector('.pc-bar i');if(bar)bar.style.width=m.progress+'%';
    const goal=node.querySelector('.pc-goal');if(goal)goal.textContent=m.remaining>0?brlCommercial(m.remaining)+' para atingir a meta do salão.':'Meta mensal atingida.';
    node.setAttribute('data-source','neon-financial-transactions');
  }
  viewsRef.performance=function(){
    const m=commercialMetrics();
    return '<div class="masterFinance"><h2>Desempenho Comercial</h2><p class="sub">Indicadores calculados a partir dos lançamentos confirmados no Neon.</p>'+
      '<div class="metric-grid"><div class="metric"><b>'+m.todayCount+'</b><small>Atendimentos hoje</small></div>'+
      '<div class="metric"><b>'+m.weekClients+'</b><small>Clientes atendidos nos últimos 7 dias</small></div>'+
      '<div class="metric good"><b>'+brlCommercial(m.revenue)+'</b><small>Recebido no mês · '+m.transactions+' lançamento(s)</small></div>'+
      '<div class="metric"><b>'+m.progress+'%</b><small>Da meta de '+brlCommercial(m.target)+'</small></div></div>'+
      '<div class="card"><div class="row"><span>Saldo para a meta</span><b>'+brlCommercial(m.remaining)+'</b></div></div>'+
      '<button class="btn primary full" onclick="openSheet(\'saleSimulation\')">Simulação Smart Gateway / Orçamento</button>'+
      '<button class="btn full" onclick="openSheet(\'more\')">← Voltar</button></div>';
  };
  viewsRef.reports=function(){
    const m=commercialMetrics();
    return '<div class="masterFinance"><h2>Relatórios e performance</h2><p class="sub">Resumo baseado nos lançamentos financeiros confirmados no Neon.</p>'+
      '<div class="metric-grid"><div class="metric good"><b>'+brlCommercial(m.revenue)+'</b><small>Recebido no mês</small></div>'+
      '<div class="metric"><b>'+m.todayCount+'</b><small>Atendimentos hoje</small></div>'+
      '<div class="metric"><b>'+m.weekClients+'</b><small>Clientes nos últimos 7 dias</small></div>'+
      '<div class="metric"><b>'+m.transactions+'</b><small>Lançamentos recebidos</small></div></div>'+
      '<div class="card"><div class="row"><span>Meta mensal</span><b>'+brlCommercial(m.target)+'</b></div><div class="row"><span>Falta para a meta</span><b>'+brlCommercial(m.remaining)+'</b></div><div class="row"><span>Progresso</span><b>'+m.progress+'%</b></div></div>'+
      '<button class="btn primary full" onclick="openSheet(\'reconciliation33\')">Abrir conciliação financeira</button></div>';
  };
  window.addEventListener('eddu-neon-sync-complete',updateCommercialOverlay);
  window.addEventListener('eddu-neon-data-loaded',event=>{if(event.detail?.entity==='financial_transactions'||event.detail?.entity==='appointments')updateCommercialOverlay();});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',updateCommercialOverlay,{once:true});else updateCommercialOverlay();

  // Legacy finance shortcuts must use the same authenticated Neon workflow as the V46 payables dashboard.
  const legacyNewPayable33View=viewsRef.newPayable33;
  viewsRef.newPayable33=function(){
    state.editId=null;state.attachment=null;
    return typeof legacyNewPayable33View==='function'?legacyNewPayable33View():formView();
  };
  window.preparePayableOCR33=async function(){
    const description=$('fpdesc')?.value.trim();
    const amount=Number($('fpamount')?.value);
    const due_at=$('fpdue')?.value;
    if(!description||!(amount>0)||!due_at){toast('Preencha descrição, valor e vencimento.');return false;}
    const file=$('fpfile')?.files?.[0]||null;
    let attachment=null;
    if(file){
      if(file.size>1400000){toast('Anexo acima de 1,4 MB. Reduza o arquivo e tente novamente.');return false;}
      if(!['image/png','image/jpeg','image/webp','application/pdf'].includes(file.type)){toast('Anexe uma imagem PNG/JPEG/WEBP ou PDF.');return false;}
      attachment=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve({filename:file.name,mime_type:file.type,data:String(reader.result||'')});
        reader.onerror=()=>reject(new Error('Não foi possível ler o documento.'));
        reader.readAsDataURL(file);
      }).catch(error=>{toast(error.message);return null;});
      if(!attachment)return false;
    }
    window._ocrDraft33={
      desc:description,amount,due:due_at,
      cat:$('fpcat')?.value||'Outros',
      origin:$('fporigin')?.value||'Outros',
      note:$('fpnote')?.value||'',
      doc:file?file.name:'Nenhum documento anexado',
      attachment
    };
    window.openSheet?.('ocrConfirm33');
    return true;
  };
  viewsRef.ocrConfirm33=function(){
    const x=window._ocrDraft33||{};
    const date=x.due?new Date(x.due+'T12:00:00').toLocaleDateString('pt-BR'):'—';
    return '<div class="masterFinance"><h2>Conferência do documento</h2>'+
      '<p class="sub">Revise os dados antes de lançar a conta. O arquivo será associado ao registro no Neon.</p>'+
      '<div class="card"><div class="row"><span>Documento</span><b>'+esc(x.doc||'Nenhum documento')+'</b></div>'+
      '<div class="row"><span>Descrição informada</span><b>'+esc(x.desc||'—')+'</b></div>'+
      '<div class="row"><span>Valor</span><b>'+money(x.amount||0)+'</b></div>'+
      '<div class="row"><span>Vencimento</span><b>'+esc(date)+'</b></div>'+
      '<div class="row"><span>Categoria</span><b>'+esc(x.cat||'Outros')+'</b></div>'+
      '<div class="row"><span>Origem</span><b>'+esc(x.origin||'—')+'</b></div></div>'+
      '<p class="note">A leitura automática por OCR ainda não está conectada. Os campos acima foram preenchidos manualmente e precisam ser conferidos antes da gravação.</p>'+
      '<div class="actions"><button class="btn primary" type="button" onclick="confirmPayableOCR33()">✓ Confirmar e gravar no Neon</button>'+
      '<button class="btn" type="button" onclick="openSheet(\'newPayable33\')">✎ Corrigir dados</button></div>'+
      '<button class="btn full" type="button" onclick="openSheet(\'payables\')">Cancelar</button></div>';
  };
  window.confirmPayableOCR33=async function(){
    const x=window._ocrDraft33;
    if(!x){toast('Nenhuma conta está em conferência.');return false;}
    try{
      const result=await api('/api/payables','POST',{
        description:x.desc,amount:x.amount,due_at:x.due,supplier:x.origin,
        category:x.cat,classification:'Salão',
        metadata:{notes:x.note||'',document_review:'human_confirmed'},
        ...(x.attachment?{attachment:x.attachment}:{})
      });
      if(!result.payable?.id)throw new Error('O Neon não confirmou o lançamento.');
      window._ocrDraft33=null;state.loaded=false;await load(true);
      toast('Conta e documento gravados no Neon.');
      window.openSheet?.('payables');
      return true;
    }catch(error){toast('Falha ao gravar: '+String(error?.message||error));return false;}
  };
  window.savePayable33=window.confirmPayableOCR33;

  window.EDDU_PAYABLES_RUNTIME_READY=true;
})();