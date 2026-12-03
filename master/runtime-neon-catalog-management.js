/* ED & DU — admin catalog CRUD for professionals, services and products, Neon is the source of truth. */
(function(){
 'use strict';
 const state=window.__EDDU_CATALOG_ADMIN=window.__EDDU_CATALOG_ADMIN||{
  loaded:{professionals:false,services:false,products:false},
  loading:false,saving:false,error:'',formId:null,formEntity:null
 };
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const brl=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const rows=key=>Array.isArray(window.data?.[key])?window.data[key]:[];
 const toast=message=>{try{window.toast?.(message);}catch(_){}};
 function api(){if(window.__EDDU_NEON_READY!==true||!window.EDDU_NEON_API)throw new Error(window.__EDDU_NEON_LAST_ERROR||'A conexão autenticada com o Neon não está pronta.');return window.EDDU_NEON_API;}
 async function ensureSession(){
  if(window.__EDDU_NEON_READY!==true){
   await new Promise((resolve,reject)=>{
    let done=false;
    const finish=()=>{if(done)return;done=true;clearTimeout(timer);window.removeEventListener('eddu-neon-ready',finish);window.__EDDU_NEON_READY===true?resolve():reject(new Error(window.__EDDU_NEON_LAST_ERROR||'Neon Auth indisponível.'));};
    const timer=setTimeout(()=>{if(done)return;done=true;window.removeEventListener('eddu-neon-ready',finish);reject(new Error('Tempo esgotado aguardando Neon Auth.'));},15000);
    window.addEventListener('eddu-neon-ready',finish,{once:true});
    if(window.__EDDU_NEON_READY!==undefined)finish();
   });
  }
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();
  if(!session){window.__EDDU_NEON_AUTH_REQUIRED?.();throw new Error('Sua sessão expirou. Entre novamente.');}
  api();
 }
 async function load(entity,force=false){
  const map={professionals:'professionals',services:'services',products:'products'};
  const key=map[entity];if(!key)throw new Error('Catálogo desconhecido.');
  if(state.loading)return rows(key);
  if(state.loaded[entity]&&!force)return rows(key);
  state.loading=true;state.error='';
  try{
   await ensureSession();
   const result=await api().get(entity,{limit:500});
   if(!Array.isArray(result))throw new Error('O Neon não retornou a lista de '+entity+'.');
   state.loaded[entity]=true;
   return result;
  }catch(error){
   state.error=String(error?.message||error);state.loaded[entity]=false;
   throw error;
  }finally{state.loading=false;}
 }
 async function refresh(entity,route){
  state.loaded[entity]=false;
  try{await load(entity,true);state.error='';}
  catch(error){state.error=String(error?.message||error);}
  if(route&&typeof window.openSheet==='function')window.openSheet(route);
  else if(typeof window.render==='function')window.render(entity==='products'?'productsCatalog':entity);
 }
 const actionButton=(label,action,id,variant='btn')=>'<button type="button" class="'+variant+'" data-eddu-catalog-action="'+action+'" data-id="'+esc(id||'')+'">'+label+'</button>';
 const statusTag=active=>'<span class="pill '+(active===false?'due':'ok')+'">'+(active===false?'Inativo':'Ativo')+'</span>';
 function navBack(route){return '<button type="button" class="btn full" onclick="openSheet(\'more\')">← Voltar aos módulos</button>';}
 function serviceList(){
  const all=rows('services').slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'pt-BR'));
  const active=all.filter(x=>x.active!==false),inactive=all.filter(x=>x.active===false);
  return '<div class="masterFinance"><h2>Catálogo de serviços</h2><p class="sub">Serviços oficiais do salão. Preços e duração alimentam o formulário de Agenda e as Comandas. Custo permanece restrito à gestão profissional.</p>'+
   '<div class="metric-grid"><div class="metric"><b>'+active.length+'</b><small>Serviços ativos</small></div><div class="metric"><b>'+inactive.length+'</b><small>Inativos</small></div></div>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<button type="button" class="btn primary full" data-eddu-catalog-action="new-service">＋ Novo serviço</button>'+
   (active.length?active.map(s=>'<div class="item"><div><b>'+esc(s.name)+'</b><div class="muted">'+esc(s.description||'Sem descrição')+'</div><small>Base/curto e médio: '+brl(s.price_base??s.price)+' · Longo: '+brl(s.price_long??s.price_base??s.price)+' · '+Number(s.duration_minutes||60)+' min</small><small>Custo interno: '+brl(s.service_cost)+'</small></div><div style="text-align:right">'+statusTag(s.active)+'<br>'+actionButton('Editar','edit-service',s.id,'btn')+' '+actionButton('Inativar','toggle-service',s.id,'btn')+'</div></div>').join(''):'<div class="card"><b>Nenhum serviço ativo.</b><p class="sub">Cadastre serviços para disponibilizá-los na Agenda e nas Comandas.</p></div>')+
   (inactive.length?'<details><summary>Serviços inativos ('+inactive.length+')</summary>'+inactive.map(s=>'<div class="item"><div><b>'+esc(s.name)+'</b><small>'+brl(s.price_base??s.price)+' · '+Number(s.duration_minutes||60)+' min</small></div><div>'+statusTag(false)+' '+actionButton('Reativar','toggle-service',s.id,'btn')+'</div></div>').join('')+'</details>':'')+
   navBack('more')+'</div>';
 }
 function serviceForm(id){
  const item=id?rows('services').find(x=>x.id===id):null;
  if(id&&!item)return '<div class="masterFinance"><h2>Serviço não encontrado</h2>'+actionButton('Voltar','back-services')+'</div>';
  state.formEntity='services';state.formId=id||null;
  const base=Number(item?.price_base??item?.price??0),long=Number(item?.price_long??base);
  return '<div class="masterFinance"><h2>'+(item?'Editar serviço':'Novo serviço')+'</h2>'+
   '<p class="sub">Os dados salvos aqui serão carregados na Agenda e usados nas Comandas.</p>'+
   '<label>Nome do serviço *<input id="edduCatalogName" maxlength="160" value="'+esc(item?.name||'')+'" placeholder="Ex.: Spa Capilar"></label>'+
   '<label>Descrição<textarea id="edduCatalogDescription" rows="2" maxlength="1200">'+esc(item?.description||'')+'</textarea></label>'+
   '<div class="formgrid"><div><label>Preço base (curto/médio) · R$<input id="edduCatalogPriceBase" type="number" min="0" step="0.01" value="'+base.toFixed(2)+'"></label></div>'+
   '<div><label>Preço longo · R$<input id="edduCatalogPriceLong" type="number" min="0" step="0.01" value="'+long.toFixed(2)+'"></label></div>'+
   '<div><label>Duração (minutos)<input id="edduCatalogDuration" type="number" min="1" step="1" value="'+Number(item?.duration_minutes||60)+'"></label></div>'+
   '<div><label>Custo interno · R$<input id="edduCatalogCost" type="number" min="0" step="0.01" value="'+Number(item?.service_cost||0).toFixed(2)+'"></label></div></div>'+
   '<div id="edduCatalogError" class="sub" role="alert"></div>'+
   '<button type="button" class="btn primary full" data-eddu-catalog-action="save-service">✓ Salvar serviço no Neon</button>'+
   '<button type="button" class="btn full" data-eddu-catalog-action="back-services">Cancelar</button></div>';
 }
 function professionalsList(){
  const all=rows('professionals').slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'pt-BR'));
  const active=all.filter(x=>x.active!==false),inactive=all.filter(x=>x.active===false);
  return '<div class="masterFinance"><h2>Profissionais</h2><p class="sub">Cadastro da equipe, especialidades, contato e percentual de comissão utilizado na gestão.</p>'+
   '<div class="metric-grid"><div class="metric"><b>'+active.length+'</b><small>Ativos</small></div><div class="metric"><b>'+inactive.length+'</b><small>Inativos</small></div></div>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<button type="button" class="btn primary full" data-eddu-catalog-action="new-professional">＋ Novo profissional</button>'+
   (active.length?active.map(p=>'<div class="item"><div><b>'+esc(p.name)+'</b><div class="muted">'+esc(p.specialty||'Especialidade não informada')+'</div><small>'+esc(p.email||'Sem e-mail')+' · '+esc(p.phone||'Sem telefone')+'</small><small>Comissão: '+Number(p.commission_rate||0).toFixed(2)+'%</small></div><div style="text-align:right">'+statusTag(p.active)+'<br>'+actionButton('Editar','edit-professional',p.id,'btn')+' '+actionButton('Inativar','toggle-professional',p.id,'btn')+'</div></div>').join(''):'<div class="card"><b>Nenhum profissional ativo.</b><p class="sub">Cadastre a equipe para habilitar a seleção na Agenda.</p></div>')+
   (inactive.length?'<details><summary>Profissionais inativos ('+inactive.length+')</summary>'+inactive.map(p=>'<div class="item"><div><b>'+esc(p.name)+'</b><small>'+esc(p.specialty||'')+'</small></div><div>'+statusTag(false)+' '+actionButton('Reativar','toggle-professional',p.id,'btn')+'</div></div>').join('')+'</details>':'')+
   navBack('more')+'</div>';
 }
 function professionalForm(id){
  const item=id?rows('professionals').find(x=>x.id===id):null;
  if(id&&!item)return '<div class="masterFinance"><h2>Profissional não encontrado</h2>'+actionButton('Voltar','back-professionals')+'</div>';
  state.formEntity='professionals';state.formId=id||null;
  return '<div class="masterFinance"><h2>'+(item?'Editar profissional':'Novo profissional')+'</h2>'+
   '<label>Nome completo *<input id="edduCatalogName" maxlength="160" value="'+esc(item?.name||'')+'" placeholder="Nome do profissional"></label>'+
   '<div class="formgrid"><div><label>Especialidade<input id="edduCatalogSpecialty" maxlength="160" value="'+esc(item?.specialty||'')+'" placeholder="Ex.: Terapeuta capilar"></label></div>'+
   '<div><label>Telefone<input id="edduCatalogPhone" maxlength="30" value="'+esc(item?.phone||'')+'" placeholder="WhatsApp"></label></div>'+
   '<div class="wide"><label>E-mail<input id="edduCatalogEmail" type="email" maxlength="254" value="'+esc(item?.email||'')+'" placeholder="profissional@email.com"></label></div>'+
   '<div><label>Comissão (%)<input id="edduCatalogCommission" type="number" min="0" max="100" step="0.01" value="'+Number(item?.commission_rate||0).toFixed(2)+'"></label></div></div>'+
   '<div id="edduCatalogError" class="sub" role="alert"></div>'+
   '<button type="button" class="btn primary full" data-eddu-catalog-action="save-professional">✓ Salvar profissional no Neon</button>'+
   '<button type="button" class="btn full" data-eddu-catalog-action="back-professionals">Cancelar</button></div>';
 }
 function productsList(){
  const all=rows('products').slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'pt-BR'));
  const active=all.filter(x=>x.active!==false),inactive=all.filter(x=>x.active===false);
  const stockValue=active.reduce((sum,p)=>sum+Number(p.stock||0)*Number(p.cost_price||0),0);
  const low=active.filter(p=>Number(p.stock||0)<=Number(p.minimum_stock||0));
  return '<div class="masterFinance"><h2>Produtos e estoque</h2><p class="sub">Catálogo de produtos, preços, custo interno e saldo de estoque. Os itens ativos podem ser lançados nas Comandas.</p>'+
   '<div class="metric-grid"><div class="metric"><b>'+active.length+'</b><small>Produtos ativos</small></div><div class="metric '+(low.length?'warn':'good')+'"><b>'+low.length+'</b><small>Estoque baixo</small></div><div class="metric"><b>'+brl(stockValue)+'</b><small>Valor interno em estoque</small></div></div>'+
   (state.error?'<div class="card" role="alert">'+esc(state.error)+'</div>':'')+
   '<button type="button" class="btn primary full" data-eddu-catalog-action="new-product">＋ Novo produto</button>'+
   (active.length?active.map(p=>'<div class="item"><div><b>'+esc(p.name)+'</b><div class="muted">'+esc(p.sku||'Sem SKU')+' · Venda: '+brl(p.sale_price)+'</div><small>Estoque: '+Number(p.stock||0)+' · mínimo: '+Number(p.minimum_stock||0)+' · custo: '+brl(p.cost_price)+'</small></div><div style="text-align:right">'+statusTag(p.active)+'<br>'+actionButton('Editar','edit-product',p.id,'btn')+' '+actionButton('Inativar','toggle-product',p.id,'btn')+'</div></div>').join(''):'<div class="card"><b>Nenhum produto cadastrado.</b><p class="sub">Cadastre produtos para lançar nas Comandas.</p></div>')+
   (inactive.length?'<details><summary>Produtos inativos ('+inactive.length+')</summary>'+inactive.map(p=>'<div class="item"><div><b>'+esc(p.name)+'</b><small>'+esc(p.sku||'')+'</small></div><div>'+statusTag(false)+' '+actionButton('Reativar','toggle-product',p.id,'btn')+'</div></div>').join('')+'</details>':'')+
   navBack('more')+'</div>';
 }
 function productForm(id){
  const item=id?rows('products').find(x=>x.id===id):null;
  if(id&&!item)return '<div class="masterFinance"><h2>Produto não encontrado</h2>'+actionButton('Voltar','back-products')+'</div>';
  state.formEntity='products';state.formId=id||null;
  return '<div class="masterFinance"><h2>'+(item?'Editar produto':'Novo produto')+'</h2>'+
   '<label>Nome do produto *<input id="edduCatalogName" maxlength="160" value="'+esc(item?.name||'')+'" placeholder="Nome do produto"></label>'+
   '<label>Descrição<textarea id="edduCatalogDescription" rows="2" maxlength="1200">'+esc(item?.description||'')+'</textarea></label>'+
   '<div class="formgrid"><div><label>SKU / código<input id="edduCatalogSku" maxlength="80" value="'+esc(item?.sku||'')+'" placeholder="Código interno (opcional)"></label></div>'+
   '<div><label>Preço de venda · R$<input id="edduCatalogSalePrice" type="number" min="0" step="0.01" value="'+Number(item?.sale_price||0).toFixed(2)+'"></label></div>'+
   '<div><label>Custo interno · R$<input id="edduCatalogCost" type="number" min="0" step="0.01" value="'+Number(item?.cost_price||0).toFixed(2)+'"></label></div>'+
   '<div><label>Estoque atual<input id="edduCatalogStock" type="number" min="0" step="0.001" value="'+Number(item?.stock||0)+'"></label></div>'+
   '<div><label>Estoque mínimo<input id="edduCatalogMinimum" type="number" min="0" step="0.001" value="'+Number(item?.minimum_stock||0)+'"></label></div></div>'+
   '<div id="edduCatalogError" class="sub" role="alert"></div>'+
   '<button type="button" class="btn primary full" data-eddu-catalog-action="save-product">✓ Salvar produto no Neon</button>'+
   '<button type="button" class="btn full" data-eddu-catalog-action="back-products">Cancelar</button></div>';
 }
 async function saveForm(entity){
  if(state.saving)return;
  state.saving=true;
  const btn=document.querySelector('[data-eddu-catalog-action="save-'+(entity==='professionals'?'professional':entity==='services'?'service':'product')+'"]');
  const err=$('edduCatalogError');
  if(err){err.textContent='';}
  if(btn){btn.disabled=true;btn.textContent='Salvando no Neon…';}
  try{
   await ensureSession();
   const name=String($('edduCatalogName')?.value||'').trim().replace(/\s+/g,' ');
   if(name.length<2)throw new Error('Informe um nome válido.');
   let payload={name,active:true};
   if(entity==='services'){
    const base=Number($('edduCatalogPriceBase')?.value),long=Number($('edduCatalogPriceLong')?.value),duration=Number($('edduCatalogDuration')?.value),cost=Number($('edduCatalogCost')?.value);
    if(!Number.isFinite(base)||base<0||!Number.isFinite(long)||long<0||!Number.isInteger(duration)||duration<1||!Number.isFinite(cost)||cost<0)throw new Error('Confira preços, custo e duração do serviço.');
    payload={...payload,description:String($('edduCatalogDescription')?.value||'').trim()||null,price:base,price_base:base,price_long:long,duration_minutes:duration,service_cost:cost};
   }else if(entity==='professionals'){
    const commission=Number($('edduCatalogCommission')?.value);
    const email=String($('edduCatalogEmail')?.value||'').trim().toLowerCase();
    if(!Number.isFinite(commission)||commission<0||commission>100)throw new Error('A comissão deve ficar entre 0% e 100%.');
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Informe um e-mail válido.');
    payload={...payload,specialty:String($('edduCatalogSpecialty')?.value||'').trim()||null,phone:String($('edduCatalogPhone')?.value||'').trim()||null,email:email||null,commission_rate:commission};
   }else{
    const sale=Number($('edduCatalogSalePrice')?.value),cost=Number($('edduCatalogCost')?.value),stock=Number($('edduCatalogStock')?.value),minimum=Number($('edduCatalogMinimum')?.value),sku=String($('edduCatalogSku')?.value||'').trim()||null;
    if(!Number.isFinite(sale)||sale<0||!Number.isFinite(cost)||cost<0||!Number.isFinite(stock)||stock<0||!Number.isFinite(minimum)||minimum<0)throw new Error('Confira preço, custo e quantidades do estoque.');
    if(sku&&rows('products').some(p=>p.id!==state.formId&&String(p.sku||'').toLowerCase()===sku.toLowerCase()))throw new Error('Já existe um produto cadastrado com este SKU.');
    payload={...payload,description:String($('edduCatalogDescription')?.value||'').trim()||null,sku,sale_price:sale,cost_price:cost,stock,minimum_stock:minimum};
   }
   const row=state.formId?await api().update(entity,state.formId,payload):await api().insert(entity,payload);
   if(!row?.id)throw new Error('O Neon não confirmou o salvamento.');
   state.loaded[entity]=true;
   state.formId=null;state.formEntity=null;
   const route=entity==='services'?'serviceCatalog':entity==='professionals'?'professionals':'productsCatalog';
   toast((entity==='services'?'Serviço':entity==='professionals'?'Profissional':'Produto')+' salvo no Neon.');
   await refresh(entity,route);
  }catch(error){
   const message=String(error?.message||error);
   if(err)err.textContent=message;
   toast('Não foi possível salvar: '+message);
  }finally{
   state.saving=false;
   if(btn){btn.disabled=false;btn.textContent='✓ Salvar no Neon';}
  }
 }
 async function toggle(entity,id){
  const list=rows(entity),item=list.find(x=>x.id===id);
  if(!item)return toast('Registro não encontrado. Atualize a lista.');
  const next=item.active===false;
  const label=entity==='services'?'serviço':entity==='professionals'?'profissional':'produto';
  if(!window.confirm((next?'Reativar ':'Inativar ')+label+' '+item.name+'? O histórico será preservado.'))return;
  try{
   await ensureSession();
   const saved=await api().update(entity,id,{active:next});
   if(!saved?.id)throw new Error('O Neon não confirmou a alteração de status.');
   toast(label.charAt(0).toUpperCase()+label.slice(1)+(next?' reativado.':' inativado.'));
   const route=entity==='services'?'serviceCatalog':entity==='professionals'?'professionals':'productsCatalog';
   await refresh(entity,route);
  }catch(error){toast('Não foi possível alterar o status: '+String(error?.message||error));}
 }
 window.views=window.views||{};
 window.views.serviceCatalog=function(){if(!state.loaded.services&&!state.loading)queueMicrotask(()=>load('services').then(()=>window.render?.('serviceCatalog')).catch(e=>{state.error=String(e?.message||e);window.render?.('serviceCatalog');}));return serviceList();};
 window.views.serviceCatalogForm=()=>serviceForm(state.formId);
 window.views.professionals=function(){if(!state.loaded.professionals&&!state.loading)queueMicrotask(()=>load('professionals').then(()=>window.render?.('professionals')).catch(e=>{state.error=String(e?.message||e);window.render?.('professionals');}));return professionalsList();};
 window.views.professionalForm=()=>professionalForm(state.formId);
 window.views.productsCatalog=function(){if(!state.loaded.products&&!state.loading)queueMicrotask(()=>load('products').then(()=>window.render?.('productsCatalog')).catch(e=>{state.error=String(e?.message||e);window.render?.('productsCatalog');}));return productsList();};
 window.views.productForm=()=>productForm(state.formId);
 // Keep all approved More cards and add only the two missing master-data destinations.
 const originalMore=window.views.more;
 if(typeof originalMore==='function'){
  window.views.more=function(){
   let html=originalMore();
   const additions='<button class="card" onclick="openSheet(\'professionals\')"><b>Equipe / Profissionais</b><p>Cadastro, especialidade e comissão</p></button>'+
    '<button class="card" onclick="openSheet(\'productsCatalog\')"><b>Produtos e Estoque</b><p>Catálogo, preços e saldo</p></button>';
   return html.replace(/<\/div>\s*`?$/,match=>additions+match);
  };
 }
 document.addEventListener('click',async event=>{
  const button=event.target?.closest?.('[data-eddu-catalog-action]');if(!button)return;
  event.preventDefault();
  if(button.dataset.busy==='1')return;
  const action=button.dataset.edduCatalogAction,id=button.dataset.id||'';
  const map={
   'new-service':()=>{state.formId=null;window.openSheet('serviceCatalogForm');},
   'edit-service':()=>{state.formId=id;window.openSheet('serviceCatalogForm');},
   'save-service':()=>saveForm('services'),
   'toggle-service':()=>toggle('services',id),
   'back-services':()=>{state.formId=null;window.openSheet('serviceCatalog');},
   'new-professional':()=>{state.formId=null;window.openSheet('professionalForm');},
   'edit-professional':()=>{state.formId=id;window.openSheet('professionalForm');},
   'save-professional':()=>saveForm('professionals'),
   'toggle-professional':()=>toggle('professionals',id),
   'back-professionals':()=>{state.formId=null;window.openSheet('professionals');},
   'new-product':()=>{state.formId=null;window.openSheet('productForm');},
   'edit-product':()=>{state.formId=id;window.openSheet('productForm');},
   'save-product':()=>saveForm('products'),
   'toggle-product':()=>toggle('products',id),
   'back-products':()=>{state.formId=null;window.openSheet('productsCatalog');}
  };
  const run=map[action];if(!run)return;
  button.dataset.busy='1';
  try{await run();}finally{button.dataset.busy='0';}
 });
 window.EDDU_CATALOG_ADMIN_RUNTIME_READY=true;
})();