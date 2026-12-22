import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../master/runtime-conceito-completo.js', import.meta.url), 'utf8');
const window = { views: {}, data: {}, addEventListener() {} };
const document = { createElement: () => ({ style: {} }), head: { appendChild() {} }, addEventListener() {} };
new Function('window', 'document', 'setTimeout', 'setInterval', src)(window, document, setTimeout, setInterval);
const C = window.EDDU_CONCEITO;
let n = 0; const ok = (cond, msg) => { assert(cond, msg); n++; };
// Aura honesta sem dados
let a = C.computeAura({});
ok(a.forming && a.percent === null && a.missing.length === 2, 'aura em formação sem % inventado');
// Aura com dados reais
const past = d => new Date(Date.now() - d * 864e5).toISOString();
a = C.computeAura({ anamneses: [{ objective: 'ok' }], appointments: [
  { starts_at: past(40), status: 'concluido', services: [{ name: 'Bio Reconstrução' }] },
  { starts_at: past(20), status: 'concluido', services: [{ name: 'Terapia' }] }], checklistDone: ['x'] });
ok(!a.forming && a.percent > 55 && a.factors.length >= 2, 'aura sobe com terapia+home care');
// Química recente + fragilidade derruba e alerta
a = C.computeAura({ anamneses: [{ analysis: 'fio quebrando, porosidade' }],
  appointments: [{ starts_at: past(5), status: 'concluido', services: [{ name: 'Mechas' }] }] });
ok(a.percent < 55, 'aura cai com química recente+fragilidade');
let alerts = C.predictiveAlerts({ anamneses: [{ x: 'corte químico' }], appointments: [] });
ok(alerts[0].level === 'alto', 'alerta alto fragilidade');
ok(C.predictiveAlerts({})[0].level === 'info', 'sem anamnese = info honesto');
// Memória ordenada
const mem = C.hairMemory({ anamneses: [{ created_at: past(10), objective: 'Avaliação' }],
  appointments: [{ starts_at: past(2), services: [{ name: 'Escova' }] }], gallery: [], commands: [] });
ok(mem.length === 2 && mem[0].kind === 'Atendimento', 'memória do fio ordenada');
// Checklist do guia salvo
const items = C.checklistFromGuide({ payload: { items: [{ id: 'a', name: 'Óleo' }] } });
ok(items.length === 1 && items[0].name === 'Óleo', 'checklist do guia');
ok(C.checklistFromGuide(null).length === 0, 'sem guia = vazio honesto');
// Encaixes reais com descanso e preço do cadastro
const today = new Date(); today.setHours(9, 0, 0, 0);
const iso = h => { const d = new Date(today); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const slots = C.suggestedSlots(
  [{ starts_at: iso(9), ends_at: iso(10), status: 'confirmado', professional_id: 'p1' }, { starts_at: iso(12), ends_at: iso(13), status: 'confirmado', professional_id: 'p1' }],
  [{ name: 'Escova', price_base: 99, duration_minutes: 60 }, { name: 'Terapia', price_base: 199, duration_minutes: 90 }],
  new Date(today.getTime() - 3600e3), { professionals: [{ id: 'p1', name: 'Ed' }] });
ok(slots.some(x => x.minutes === 90 && x.service === 'Terapia' && x.value === 199), 'encaixe descanso 2 lados + melhor serviço que cabe');
ok(C.suggestedSlots([{ starts_at: iso(9), ends_at: iso(10), status: 'confirmado' }], [{ name: 'Escova', price_base: 99, duration_minutes: 60 }], today).length === 0, 'encaixe sem profissional = sem número incerto');
ok(C.suggestedSlots([], [], today).length === 0, 'sem agenda = sem encaixe inventado');
// Dinheiro do dia honesto
const m = C.dayMoney({ payments: [{ status: 'PAID', paid_at: new Date().toISOString(), amount: 150 }],
  commands: [{ status: 'aberta', total: 200 }], goal: 300 });
ok(m.received === 150 && m.pending === 200 && m.goalPct === 50, 'dinheiro invisível real');
ok(C.dayMoney({}).goal === null, 'sem meta inventada');
// Legenda sem publicar sozinho / telas registradas
ok(C.shareCaption('', 'Mechas').includes('WhatsApp'), 'legenda pronta');
for (const v of ['conceitoCockpit', 'conceitoCliente', 'conceitoMemoria', 'conceitoMarketing'])
  ok(typeof window.views[v] === 'function', 'view ' + v);
ok(window.views.conceitoCockpit().includes('Cockpit'), 'cockpit renderiza vazio honesto');
ok(window.views.conceitoCliente().includes('Agendar como visitante'), 'deslogado = visitante honesto');
window.__EDDU_USER_ROLE='client'; window.__EDDU_CLIENT_DATA={client:{id:'cx',name:'Cliente X'},appointments:[],anamneses:[],beforeAfterGallery:[],commands:[],documents:[],loyaltyPoints:0,notifications:[]};
ok(window.views.conceitoCliente().includes('Aura em'), 'cliente sem dados = aura em formação');
window.__EDDU_USER_ROLE='admin'; window.data={clients:[{id:'c1',name:'Ana'}],appointments:[],terms:[],anamneses:[],beforeAfterGallery:[],commands:[],notifications:[],professionals:[],services:[],products:[],payments:[]}; window.__EDDU_CONCEITO_CLIENT='c1';
// Aura diagnóstica: dano derruba, terapia recupera, pesos transparentes
let diag = C.computeAuraDiagnostic({ questionnaire: { shampooBrand: 'Seda', washFrequency: 2, sulfate: true, acidifier: true, homeStraightening: true, homeStraighteningName: 'Progressiva X' } });
ok(!diag.forming && diag.percent < 75 && diag.factors.some(f => /Progressiva em casa/.test(f.label)), 'aura diagnóstica cai com dano acumulado');
let diag2 = C.computeAuraDiagnostic({ questionnaire: { shampooBrand: 'Low-poo / sem sulfato (qualquer marca)', washFrequency: 2, followsGuide: true },
  appointments: [1,2,3].map(d => ({ starts_at: past(d*10), status: 'concluido', services: [{ name: 'Terapia' }] })) });
ok(diag2.percent > diag.percent && diag2.factors.some(f => /terapia/.test(f.label)), 'aura sobe com sessões de terapia');
ok(C.AURA_SHAMPOOS.length === 3 && C.AURA_WEIGHTS.length >= 15, 'catálogo de marcas + tabela de pesos');
ok(C.computeAuraDiagnostic({}).forming, 'sem questionário = aura em formação');
ok(C.shouldAutoSync(0, 1000) && !C.shouldAutoSync(1000, 1000 + 9*60000) && C.shouldAutoSync(1000, 1000 + 10*60000), 'auto-sync a cada 10 min');
ok(typeof window.views.conceitoAuraForm === 'function' && window.views.conceitoAuraForm().includes('Qual shampoo'), 'questionário da Aura renderiza');
ok(window.views.conceitoCockpit().includes('productsStock'), 'sem folha undefined do Estoque');

// Cards em sequência + parcial/final + frequência pesa
ok(C.AURA_STEPS.length===8,'investigação por 8 cards em sequência');
let partial=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Seda',washFrequency:7,sulfate:true,heatFrequency:7}});
let partialLow=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Seda',washFrequency:1,sulfate:true,heatFrequency:1}});
ok(partial.stage==='parcial'&&partial.percent<partialLow.percent,'resultado parcial; frequência maior pesa mais');
ok(partial.topFactors.length>=1&&Math.abs(partial.topFactors[0].delta)>=Math.abs(partial.topFactors[partial.topFactors.length-1].delta),'fatores que mais pesaram ordenados');
let fin=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Seda',washFrequency:2},professional:{elasticity:'baixa',porosity:'alta',strandTest:'reprovado'}});
ok(fin.stage==='final'&&fin.percent<partialLow.percent,'análise físico-química gera resultado final menor');
let finOk=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Low-poo / sem sulfato (qualquer marca)',washFrequency:2,maskFrequency:2,leaveIn:true},professional:{elasticity:'alta',strandTest:'aprovado'}});
ok(finOk.stage==='final'&&finOk.percent>fin.percent,'final sobe com rotina boa + testes aprovados');
ok(window.views.conceitoAuraForm().includes('Card 1 de 8'),'fluxo abre no card 1 com progresso');
ok(typeof window.views.conceitoAuraPro==='function'&&window.views.conceitoAuraPro().includes('físico-química'),'análise profissional renderiza');
// Acesso rápido restaurado: nada da home antiga sem entrada
const cockpitHtml=window.views.conceitoCockpit();
for(const r of ['payables','receivables','reports','documents','serviceCatalog','cardInvoices','saleSimulation','referralsPro','coupons','backupData','settings','agenda','clients','productsStock','more','finance'])
  ok(cockpitHtml.includes("openSheet('"+r+"')"),'cockpit tem entrada: '+r);
ok(cockpitHtml.includes('Contas a Pagar')&&cockpitHtml.includes('Configurações'),'Contas a Pagar + Configurações visíveis no cockpit');
window.__EDDU_USER_ROLE='client'; const clientHtml=window.views.conceitoCliente(); window.__EDDU_USER_ROLE='admin';
for(const r of ['booking','appointments','documents','payments','clientReferral','clientAssistant'])
  ok(clientHtml.includes("openSheet('"+r+"')"),'cliente tem entrada: '+r);

// ===== auditoria 21/12: defeitos corrigidos =====
// Aura vazia/incompleta sem %
ok(C.computeAuraDiagnostic({questionnaire:{}}).forming && C.computeAuraDiagnostic({questionnaire:{}}).percent===null,'aura vazia sem %');
ok(C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Seda'}}).forming,'aura sem lavagem = formação');
ok(C.auraStepMissing({},0).length===1 && C.auraMissingSteps({}).length===8,'mínimo por card: 8 cards pendentes');
const fullAnswers={shampooBrand:'Seda',washFrequency:'2',maskFrequency:'1',reconstructionFrequency:'0',heatFrequency:'1',bleachSessions:'0',colorFrequency:'0',homeStraighteningFrequency:'0',seaPoolFrequency:'0'};
ok(C.auraMissingSteps(fullAnswers).length===0,'questionário completo sem pendência');
// Continuar valida + draft por cliente
document.querySelectorAll=()=>[]; document.getElementById=()=>null;
let opened=[]; window.openSheet=v=>opened.push(v);
window.data={clients:[{id:'c1',name:'Ana'},{id:'c2',name:'Bia'}],appointments:[],terms:[],anamneses:[],beforeAfterGallery:[],commands:[]};
window.__EDDU_CONCEITO_CLIENT='c1'; window.__EDDU_AURA_DRAFTS={}; window.__EDDU_AURA_STEP_BY_CLIENT={};
window.EDDU_AURA_GO(1);
ok((window.__EDDU_AURA_STEP||0)===0,'Continuar sem responder não avança');
window.__EDDU_AURA_DRAFTS.c1.shampooBrand='Seda'; window.EDDU_AURA_GO(1);
ok(window.__EDDU_AURA_STEP===1,'Continuar com card respondido avança');
window.__EDDU_CONCEITO_CLIENT='c2'; window.EDDU_AURA_GO(0);
ok(!window.__EDDU_AURA_DRAFTS.c2.shampooBrand,'draft da outra cliente não mistura');
window.__EDDU_CONCEITO_CLIENT='c1'; window.EDDU_AURA_GO(0);
ok(window.__EDDU_AURA_DRAFTS.c1.shampooBrand==='Seda','draft preservado por cliente');
// resultado incompleto sem %
window.__EDDU_AURA_DRAFTS.c1={}; window.__EDDU_AURA_STEP_BY_CLIENT.c1=8;
const incompleteResult=window.views.conceitoAuraForm();
ok(incompleteResult.includes('Aura em formação') && !incompleteResult.includes('Integridade parcial'),'resultado incompleto sem %');
// rolebar guarda
window.__EDDU_USER_ROLE='client';
ok(!C.rolebarHtml('client').includes('Profissional') && !C.rolebarHtml('client').includes('Entrar'),'cliente real sem profissional/entrar');
ok(!window.views.conceitoCockpit().includes('Cockpit Profissional'),'cliente real sem cockpit');
window.__EDDU_USER_ROLE='admin';
ok(C.rolebarHtml('professional').includes('Ver como cliente') && !C.rolebarHtml('professional').includes('Entrar'),'staff ver-como-cliente, sem Entrar logado');
window.__EDDU_USER_ROLE=null; window.__EDDU_NEON_SESSION=false;
ok(C.rolebarHtml('professional').includes('Entrar'),'Entrar só deslogado');
// atalhos/links da cliente + próxima consulta sem agendamento
ok(clientHtml.includes("openSheet('conceitoRituais')")&&clientHtml.includes("openSheet('conceitoMeusProdutos')")&&clientHtml.includes("openSheet('conceitoFavoritos')"),'atalhos destinos certos');
ok(clientHtml.includes("openSheet('v44Notifications')")&&clientHtml.includes("openSheet('loyalty')")&&clientHtml.includes('Ver benefícios')&&clientHtml.includes('salonWA'),'whatsapp/sino/benefícios funcionais');
ok(clientHtml.includes('Agendar meu ritual')&&clientHtml.includes("openSheet('booking')"),'sem agendamento -> booking');
for(const v of ['conceitoRituais','conceitoMeusProdutos','conceitoFavoritos'])
  ok(typeof window.views[v]==='function' && window.views[v]().length>50,'view '+v);
// cockpit: aprovações atualizadas, rótulos honestos, orbe hold
ok(cockpitHtml.includes('EDDU_CONCEITO_OPEN_APROVACOES()')&&src.includes('window.edduOpenAgendaAprovacoes()'),'Otimizar/Aprovações via edduOpenAgendaAprovacoes');
ok(cockpitHtml.includes("openSheet('agendaAdd')")&&cockpitHtml.includes('+ Nova Reserva'),'Nova Reserva abre formulário novo');
ok(cockpitHtml.includes("openSheet('reports')")&&cockpitHtml.includes('Relatórios'),'Relatórios abre reports');
ok(cockpitHtml.includes('Desempenho Comercial')&&cockpitHtml.includes('Meta do mês')&&cockpitHtml.includes('Recebido hoje (pago)'),'desempenho mensal + recebido pago');
ok(!cockpitHtml.includes('IA Otimizada'),'sem otimização: sem chip IA Otimizada');
ok(cockpitHtml.includes('EDDU_CONCEITO_ORB_DOWN')&&src.includes('window.edduIaVoiceToggle()'),'Orbe hold-to-talk na voz existente');
const nowIso=new Date().toISOString();
window.data.appointments=[{starts_at:nowIso,status:'requested',client_id:'c1',services:[{name:'Escova'}]}];
ok(window.views.conceitoCockpit().includes('Aguardando')&&!window.views.conceitoCockpit().includes('IA Otimizada'),'pendente não vira IA Otimizada');
window.data.appointments=[{starts_at:nowIso,status:'requested',ia_optimized:true,client_id:'c1',services:[{name:'Escova'}]}];
ok(window.views.conceitoCockpit().includes('IA Otimizada'),'chip IA Otimizada só quando otimizada');
window.data.appointments=[]; window.state=undefined;
// Memória/AuraPro/Marketing mantêm cliente selecionada
window.__EDDU_CONCEITO_CLIENT='c2';
ok(window.views.conceitoMemoria().includes('value="c2" selected'),'memória mantém cliente selecionada');
ok(window.views.conceitoAuraPro().includes('value="c2" selected')&&window.views.conceitoAuraPro().includes('data-cc-weight='),'AuraPro mantém cliente + pesos editáveis');
window.data.beforeAfterGallery=[{client_id:'c2',title:'Mechas da Bia',before_ref:'a.jpg',after_ref:'b.jpg'}];
window.__EDDU_CONCEITO_CLIENT='c1';
ok(!window.views.conceitoMarketing().includes('Mechas da Bia'),'marketing não pega foto de outra cliente');
window.__EDDU_CONCEITO_CLIENT='c2';
ok(window.views.conceitoMarketing().includes('Mechas da Bia'),'marketing da cliente selecionada');
// slider sem id duplicado + funcional por contexto
ok(src.includes('data-cc-ba-before')&&!src.includes('id="cc-ba-before"'),'slider sem id duplicado');
let baBefore={style:{}}, baAfter={style:{}};
window.EDDU_CONCEITO_BA_SLIDE({value:'100',closest:()=>({querySelector:sel=>sel.includes('before')?baBefore:baAfter})});
ok(baBefore.style.opacity==='0'&&baAfter.style.opacity==='1','slider revela depois');
// Aura doc fora dos Documentos do profissional (guarda na injeção)
ok(src.includes("!isRealClient() && !window.__EDDU_CLIENT_PREVIEW_ID"),'Aura não injeta em Documentos profissional');
// cliente salva via action escopada + checklist sem remontar
ok(src.includes("action: 'save_aura_questionnaire'")&&src.includes("action: 'home_care_checklist'")&&src.includes("'/api/client/dashboard'"),'cliente salva via /api/client/dashboard escopado');
ok(!src.includes("openSheet(window.__EDDU_USER_ROLE === 'client' ? 'conceitoCliente' : 'conceitoMemoria')"),'checklist não remonta tela');
// AuraPro vazio não salva final
let proErr={textContent:''};
document.getElementById=id=>id==='cc-pro-error'?proErr:{value:'',textContent:''};
await window.EDDU_CONCEITO_SAVE_AURA_PRO();
ok(proErr.textContent.includes('Análise vazia'),'AuraPro vazio não salva final');
// copiar legenda honesto (falha mostra erro, não finge cópia)
let capErr={textContent:''};
document.getElementById=id=>id==='cc-caption'?{value:'legenda',focus(){},select(){}}:(id==='cc-caption-error'?capErr:null);
await window.EDDU_CONCEITO_COPY_CAPTION();
ok(capErr.textContent.includes('Não consegui copiar'),'clipboard falhou: erro real na tela');
// auto-sync: só admin + retry 10min + status
let fetchCount=0;
globalThis.fetch=async()=>{fetchCount++;return {ok:true,json:async()=>({ok:true,pending:[{id:1}],calendar_import:{}})};};
window.EDDU_NEON_GET_ACCESS_TOKEN=async()=>'tok';
window.__EDDU_USER_ROLE='client';
await window.EDDU_AUTO_SYNC_CALENDAR(true);
ok(fetchCount===0,'auto-sync não chama para cliente');
window.__EDDU_USER_ROLE='admin';
await window.EDDU_AUTO_SYNC_CALENDAR(true);
ok(fetchCount===1&&String(window.__EDDU_SYNC_STATUS).includes('sincronizada'),'auto-sync admin sincroniza');
await window.EDDU_AUTO_SYNC_CALENDAR(false);
ok(fetchCount===1,'auto-sync respeita janela de 10 min');
globalThis.fetch=async()=>{fetchCount++;return {ok:false,status:500,json:async()=>({ok:false,error:'boom'})};};
await window.EDDU_AUTO_SYNC_CALENDAR(true);
ok(String(window.__EDDU_SYNC_STATUS).includes('Erro real'),'auto-sync erro real no status');
await window.EDDU_AUTO_SYNC_CALENDAR(false);
ok(fetchCount===3,'auto-sync erro (com 1 retry) também espera 10 min');
// Orbe: segurar fala, toque abre
let voice=0; window.edduIaVoiceToggle=()=>voice++; opened=[];
let orbEl={}; window.EDDU_CONCEITO_ORB_DOWN({currentTarget:orbEl});
await new Promise(r=>setTimeout(r,520));
ok(voice===1,'segurar Orbe liga a voz');
window.EDDU_CONCEITO_ORB_CLICK({currentTarget:orbEl,preventDefault(){}});
ok(opened.length===0,'clique após segurar não abre assistente');
let orbEl2={}; window.EDDU_CONCEITO_ORB_DOWN({currentTarget:orbEl2}); window.EDDU_CONCEITO_ORB_UP({currentTarget:orbEl2});
window.EDDU_CONCEITO_ORB_CLICK({currentTarget:orbEl2,preventDefault(){}});
ok(opened.includes('assistant'),'toque no Orbe abre assistente');
window.__EDDU_USER_ROLE=null; window.data={};


// ===== restaurações 21/12 (P0/P1) =====
// P0-1 ver como cliente: picker, selo, sem clients[0]
window.__EDDU_USER_ROLE='admin'; window.__EDDU_NEON_SESSION=true;
window.data={clients:[{id:'c1',name:'Ana Souza'},{id:'c2',name:'Bia Lima',vip:true}],appointments:[],terms:[],anamneses:[],beforeAfterGallery:[],commands:[],notifications:[],loyaltyAccounts:[{client_id:'c2',points_balance:1200}],professionals:[],services:[],products:[],payments:[]};
window.__EDDU_CONCEITO_CLIENT=null; window.__EDDU_CURRENT_CLIENT=null; window.__EDDU_CLIENT_PREVIEW_ID=null; window.__EDDU_CLIENT_PREVIEW_NAME=null;
ok(C.selectedClientId()===null,'sem seleção não cai na primeira cliente');
ok(window.views.conceitoCliente().includes('clientPreviewPicker')&&window.views.conceitoCliente().includes('Escolher cliente'),'staff sem escolha: estado honesto + picker');
ok(window.views.conceitoMemoria().includes('Escolha a cliente'),'memória sem seleção pede escolha');
let switched=[]; window.switchRole=r=>switched.push(r); window.closeSheet=()=>{}; opened=[];
window.openSheet=v=>opened.push(v);
window.EDDU_CONCEITO_SWITCH('client');
ok(opened.includes('clientPreviewPicker'),'Ver como cliente abre clientPreviewPicker existente');
window.__EDDU_CLIENT_PREVIEW_ID='c2'; window.__EDDU_CLIENT_PREVIEW_NAME='Bia Lima'; window.__EDDU_CONCEITO_CLIENT='c2';
const previewHtml=window.views.conceitoCliente();
ok(previewHtml.includes('Vendo como')&&previewHtml.includes('Bia Lima')&&previewHtml.includes('Área do profissional'),'selo Vendo como Nome + Área do profissional');
ok(previewHtml.includes('VIP')&&previewHtml.includes('/ 1.000 pontos')&&previewHtml.includes('R$ 100,00'),'VIP + Lotus /1000 resgate R$100');
ok(!previewHtml.includes('Nível Ouro')&&!previewHtml.includes('Nível Platina'),'sem níveis inventados');
window.EDDU_CONCEITO_SWITCH('professional');
ok(window.__EDDU_CLIENT_PREVIEW_ID===null&&switched.includes('professional'),'Área do profissional limpa preview');
// P0-2 barra: Pagamentos volta, aria-current, Início fecha+topo, lótus Aura
const bar=C.bottomBarHtml(false,'home');
ok(bar.includes("openSheet('payments')")&&bar.includes('Pagamentos')&&bar.includes('aria-current="page"'),'barra cliente Pagamentos + aria-current');
ok(bar.includes('EDDU_CONCEITO_GO_HOME')&&bar.includes('EDDU_CONCEITO_GO_AURA'),'Início fecha+topo, lótus Aura');
ok(!src.includes('removeChild(b)')&&src.includes("classList.toggle('cc-hidden'"),'dedupe esconde, nunca remove do DOM');
ok(src.includes('min-height:48px')&&src.includes('min-height:44px'),'alvos >=44px');
// P0-3 remontagem eventos reais + assinatura + scroll + adia com folha
for(const ev of ['eddu-client-data-loaded','eddu-neon-session-changed','eddu-neon-sync-complete'])
  ok(src.includes("'"+ev+"'"),'escuta evento real '+ev);
ok(src.includes('homeDataSignature')&&src.includes('savedScroll')&&src.includes('mountPending'),'assinatura rica + scroll preservado + adia com folha');
// P0-4 ficha ações + seletor pelo ativo + foto drive
ok(src.includes('data-cc-ficha-aura')&&src.includes('Memória do fio')&&src.includes('análise físico-química')&&src.includes('Marketing da transformação'),'ficha ganha Memória/Aura/Marketing');
ok(src.includes('data-eddu-photo')&&src.includes('edduFillPhotoImgs'),'fotos via data-eddu-photo + edduFillPhotoImgs');
window.__EDDU_CURRENT_CLIENT={id:'c2',name:'Bia Lima'}; window.__EDDU_CONCEITO_CLIENT=null;
ok(C.selectedClientId()==='c2','seletor inicializa pelo cliente ativo da ficha');
// P0-5 visitante/unlinked
window.__EDDU_USER_ROLE=null; window.__EDDU_NEON_SESSION=false; window.__EDDU_CLIENT_PREVIEW_ID=null;
const visitorHtml=window.views.conceitoCliente();
ok(visitorHtml.includes('Agendar como visitante')&&visitorHtml.includes('Entrar na minha conta')&&visitorHtml.includes('WhatsApp'),'visitante marfim agendar/entrar/whatsapp');
ok(!visitorHtml.includes('/ 1.000 pontos')&&visitorHtml.includes('Nada fingido'),'visitante sem pontos/Aura fingidos');
window.__EDDU_USER_ROLE='client_unlinked';
ok(window.views.conceitoCliente().includes('concluir seu cadastro'),'client_unlinked volta ao concluir cadastro');
// P1 profissional: saudação nome, sino badge, desempenho, órbita 6, nova comanda separada
window.__EDDU_USER_ROLE='admin'; window.__EDDU_NEON_SESSION=true;
window.__EDDU_NEON_SESSION_DATA={user:{name:'Carlos Eduardo'}};
window.data.notifications=[{id:'n1',read_at:null},{id:'n2',read_at:'2026-12-20T00:00:00Z'}];
window.data.products=[{id:'pr1',name:'Óleo',stock:1,minimum_stock:3,active:true}];
const cock2=window.views.conceitoCockpit();
ok(cock2.includes('Carlos')&&cock2.includes('v44Notifications')&&cock2.includes('cc-badge'),'saudação com nome da sessão + sino badge');
for(const label of ['Nova Comanda','Agenda','Clientes','Relatórios','Contas a Pagar','Configurações'])
  ok(cock2.includes(label),'órbita tem '+label);
ok((cock2.match(/cc-orbit/g)||[]).length>=1&&cock2.includes('EDDU_CONCEITO_NEW_COMMAND')&&cock2.includes('EDDU_CONCEITO_OPEN_COMMANDS'),'Nova Comanda formulário novo + abertas separado');
ok(cock2.split('Relatórios').length-1===1,'Relatórios rótulo único sem duplicar');
ok(cock2.includes('Estoque')&&cock2.includes('baixo'),'estoque badge baixo');
ok(cock2.includes('Visão Geral')&&src.includes("item('home', 'Visão Geral', 'home'"),'Visão Geral ícone casa');
ok(!src.includes("views.more = function")||!src.includes('Cockpit ED &amp; DU — conceito completo'),'sem card Cockpit redundante no Mais');
ok(src.includes('pinSettingsV9')&&src.includes('Trocar o PIN'),'PIN trocar entrada em Configurações');
ok(src.includes('safe-area-inset-top')&&src.includes('max-width:681px'),'safe-area-top + largura máx centrada');
ok(cock2.includes('<button type="button" class="cc-orb"'),'Orbe button teclado');
// desempenho puro: meta única mês anterior+10; sem mês anterior, sem meta inventada
const nowD=new Date(); const ym=(off)=>{const d=new Date(nowD.getFullYear(),nowD.getMonth()+off,15);return d.toISOString();};
let perf=C.performanceStats({commands:[{status:'paid',total:10000,created_at:ym(-1)},{status:'paid',total:5500,created_at:ym(0)},{status:'open',total:99999,created_at:ym(0)}],appointments:[],financialTransactions:[]},nowD,null);
ok(perf.meta===11000&&perf.pct===50&&perf.monthSales===5500,'meta mês anterior+10% critério pago');
perf=C.performanceStats({commands:[],appointments:[],financialTransactions:[]},nowD,null);
ok(perf.meta===null&&perf.pct===null&&perf.rating===null,'sem mês anterior: meta null (critério único), avaliação honesta');
// recebido hoje só pagos por data pagamento + comandas abertas status
const todayIso=new Date().toISOString(); const yIso=new Date(Date.now()-864e5).toISOString();
const dm=C.dayMoney({payments:[{status:'PAID',amount:100,paid_at:todayIso},{status:'PENDING',amount:500,paid_at:todayIso},{status:'PAID',amount:700,paid_at:yIso}],commands:[{status:'awaiting_payment',total:200},{status:'paid',total:900}]});
ok(dm.received===100&&dm.openCommands===1&&dm.pending===200,'recebido hoje só pagos; abertas status corretos');
// aprovações sem expiradas
const future=new Date(Date.now()+864e5).toISOString();
ok(C.approvalsPending([{status:'requested',starts_at:future,notes:'[whatsapp-ia:aguardando-aprovacao expira='+new Date(Date.now()-1000).toISOString()+']'},{status:'requested',starts_at:future}])===1,'contador aprovações sem expiradas');
// agenda hoje clicável com profissional/duração/fim
const t0=new Date(); t0.setHours(10,0,0,0);
window.data.appointments=[{id:'a1',client_id:'c1',professional_id:'p1',starts_at:t0.toISOString(),ends_at:new Date(t0.getTime()+90*60000).toISOString(),status:'confirmed',services:[{name:'Terapia'}]}];
window.data.professionals=[{id:'p1',name:'Edgard'}];
const cock3=window.views.conceitoCockpit();
ok(cock3.includes('data-eddu-agenda-action="file"')&&cock3.includes('Edgard')&&cock3.includes('90 min'),'agenda hoje clicável profissional/duração/fim');
ok(cock3.includes('Abrir agenda completa'),'card agenda botão abrir agenda');
// P1 cliente: próxima pendente rotulada, termo pendente, guia CTA, produtos só produtos
window.__EDDU_USER_ROLE='client'; window.__EDDU_CLIENT_PREVIEW_ID=null;
window.__EDDU_CLIENT_DATA={client:{id:'c1',name:'Ana Souza',vip:true,avatar_url:'https://example.com/a.jpg'},loyaltyPoints:250,
 appointments:[{id:'a9',starts_at:future,status:'requested',services:[{name:'Mechas'}],professional:'Edgard'}],
 anamneses:[],beforeAfterGallery:[{id:'g1',created_at:todayIso,title:'Nova',before_ref:'drive:before1',after_ref:'drive:after1'}],
 commands:[{id:'cmd1',status:'paid',total:300,items:[{description:'Terapia',item_type:'service'},{description:'Óleo Argan',product_id:'pr1',item_type:'product'}]}],
 documents:[{id:'t1',status:'sent',payload:{kind:'responsibility_term'}}],notifications:[{id:'n9',read_at:null}]};
window.data={clients:[window.__EDDU_CLIENT_DATA.client],appointments:window.__EDDU_CLIENT_DATA.appointments,terms:window.__EDDU_CLIENT_DATA.documents,anamneses:[],beforeAfterGallery:window.__EDDU_CLIENT_DATA.beforeAfterGallery,commands:window.__EDDU_CLIENT_DATA.commands,notifications:window.__EDDU_CLIENT_DATA.notifications,professionals:[],services:[],products:[],payments:[]};
const cliHtml=window.views.conceitoCliente();
ok(cliHtml.includes('Aguardando aprovação do salão'),'próxima pendente rotulada aguardando aprovação');
ok(cliHtml.includes('Termo aguardando sua assinatura'),'termo pendente aviso home');
ok(cliHtml.includes('data-eddu-photo="drive:before1"'),'antes/depois refs assinadas drive');
ok(cliHtml.includes('v44Profile')&&cliHtml.includes('avatar')===false||cliHtml.includes('example.com/a.jpg'),'avatar perfil foto https');
ok(cliHtml.includes('Indicação')&&cliHtml.includes('+100 pts')&&cliHtml.includes('Documentos'),'atalhos Documentos + Indicação +100pts');
const prodHtml=window.views.conceitoMeusProdutos();
ok(prodHtml.includes('Óleo Argan')&&!prodHtml.includes('>Terapia<'),'Meus Produtos só produtos');
// checklist preview leitura / equipe marcando por ela
window.__EDDU_USER_ROLE='admin'; window.__EDDU_CLIENT_PREVIEW_ID='c1'; window.__EDDU_CLIENT_PREVIEW_NAME='Ana Souza'; window.__EDDU_CONCEITO_CLIENT='c1';
window.data.terms=[{id:'gd1',client_id:'c1',status:'sent',payload:{kind:'home_care_guide',items:[{id:'i1',name:'Óleo',how:'diário'}]}}];
window.data.clients=[{id:'c1',name:'Ana Souza'}]; window.data.commands=[]; window.data.appointments=[]; window.data.beforeAfterGallery=[]; window.data.anamneses=[];
const prevCheck=window.views.conceitoCliente();
ok(prevCheck.includes('leitura apenas')&&prevCheck.includes('disabled'),'checklist preview leitura');
window.__EDDU_CLIENT_PREVIEW_ID=null;
ok(window.views.conceitoCliente().includes('marcando pela cliente'),'checklist equipe aviso marcando por ela');
window.__EDDU_USER_ROLE=null; window.data={}; window.__EDDU_CLIENT_DATA=null;


// ===== Frente C (21/12): Aura por produto, sem pergunta técnica =====
// perfil automático por marca/linha
ok(C.auraProductProfile('Seda','','shampoo').sulfate==='comum','mercado = sulfato comum típico');
ok(C.auraProductProfile('Seda','Detox antirresíduos','shampoo').sulfate==='forte','linha detox = limpeza forte típica');
ok(C.auraProductProfile('Salon Line','Low Poo liberado','shampoo').sulfate==='sem','linha low-poo = sem sulfato');
ok(C.auraProductProfile('Wella Professionals','','shampoo').sulfate==='suave','profissional = suave');
ok(C.auraProductProfile('Elseve','Reconstrução','mask').acid===true,'linha reconstrução = ácido típico');
// pontuação só pelo produto escolhido (sem sulfate/petrolatum/silicone respondidos)
let byProduct=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Seda',shampooLine:'Detox',washFrequency:4,maskBrand:'Novex',maskFrequency:2,finishProduct:'Óleo reparador de pontas',reconstructionProduct:'Acidificante',reconstructionFrequency:2}});
ok(byProduct.stage==='parcial'&&byProduct.factors.some(f=>/Seda/.test(f.label))&&byProduct.factors.some(f=>/Petrolato/.test(f.label))&&byProduct.factors.some(f=>/Acidificante/.test(f.label)),'parcial pontua por produto/linha automaticamente');
let gentle=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Low-poo / sem sulfato (qualquer marca)',washFrequency:2,maskBrand:'Wella Professionals',maskFrequency:1}});
ok(gentle.percent>byProduct.percent,'produto suave pontua melhor que detox+acúmulo');
// parcial antigo (56% salvo) continua calculando com respostas técnicas legadas
let legacy=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Seda',washFrequency:2,sulfate:true,petrolatum:true,silicone:true,acidifierFrequency:1}});
ok(!legacy.forming&&legacy.percent<100,'parcial antigo com campos legados continua válido');
ok(C.auraMissingSteps({shampooBrand:'Seda',washFrequency:'2',maskFrequency:'1',acidifierFrequency:'0',heatFrequency:'1',bleachSessions:'0',colorFrequency:'0',homeStraighteningFrequency:'0',seaPoolFrequency:'0'}).length===0,'resposta antiga acidifierFrequency conta como card respondido');
// nenhum card pergunta técnica
window.__EDDU_USER_ROLE='admin'; window.data={clients:[{id:'c1',name:'Ana'}],appointments:[],terms:[],anamneses:[],beforeAfterGallery:[],commands:[],notifications:[],professionals:[],services:[],products:[],payments:[]};
window.__EDDU_CONCEITO_CLIENT='c1'; window.__EDDU_CLIENT_PREVIEW_ID=null;
window.__EDDU_AURA_DRAFTS={c1:{}}; window.__EDDU_AURA_STEP_BY_CLIENT={c1:0};
let allCards='';
for(let step=0;step<8;step++){window.__EDDU_AURA_STEP_BY_CLIENT.c1=step;allCards+=window.views.conceitoAuraForm();}
for(const bad of ['tem sulfato forte','produtos com petrolato','silicone insolúvel com frequência','Produto com formol/derivados','Esse óleo é mais'])
  ok(!allCards.includes(bad),'card sem pergunta técnica: '+bad);
ok(allCards.includes('Qual shampoo você usa')&&allCards.includes('máscara/condicionador')&&allCards.includes('Produto de reconstrução'),'cards pedem produto/linha que ela conhece');
// coloração: catálogo completo 1.0–12.x + reflexos + corretores
ok(C.COLOR_NUMBERS.length===12*18&&C.COLOR_NUMBERS.includes('1.0')&&C.COLOR_NUMBERS.includes('12.8')&&C.COLOR_NUMBERS.includes('7.3')&&C.COLOR_NUMBERS.includes('9.11'),'numeração completa 1.0 a 12.x com reflexos duplos');
ok(C.COLOR_CORRECTORS.length>=10&&C.parseColorNumber('12.11').height===12&&C.parseColorNumber('13.0')===null,'corretores + parse de numeração');
ok(C.colorNumberOptionsHtml('7.3').includes('value="7.3" selected')&&C.colorNumberOptionsHtml('').includes('12.x'),'select de numeração agrupado por altura');
// análise profunda + ficha alimenta o final
let deep=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Wella Professionals',washFrequency:2},
  professional:{elasticity:'baixa',breakage:'alta',massLoss:'alta',colorNumber:'10.1',colorCorrector:'0.2 corretor irisado/violeta',oxidant:'30 vol (9%)'},
  anamneses:[{created_at:new Date().toISOString(),analysis:'fio quebrando, porosidade',private_formula:'Numeração: 9.3'}]});
ok(deep.stage==='final'&&deep.factors.some(f=>/quebra alta/.test(f.label))&&deep.factors.some(f=>/Coloração do dia: numeração 10\.1/.test(f.label))&&deep.factors.some(f=>/Ficha do salão/.test(f.label)),'final = cards + tricologia/estrutura + numeração + ficha');
let partialOnly=C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Wella Professionals',washFrequency:2},anamneses:[{created_at:new Date().toISOString(),analysis:'fio quebrando'}]});
ok(partialOnly.stage==='parcial'&&!partialOnly.factors.some(f=>/Ficha do salão/.test(f.label)),'parcial continua só os cards da cliente');
// AuraPro: entrada óbvia, seções profundas, numeração, ficha
window.data.anamneses=[{id:'an1',client_id:'c1',created_at:new Date().toISOString(),objective:'Cuidar em casa',analysis:'porosidade média',private_formula:'Numeração: 7.3 + oxidante 20 vol (6%)'}];
window.data.appointments=[{id:'a1',client_id:'c1',starts_at:new Date().toISOString(),status:'concluido',services:[{name:'Coloração'}]}];
const proHtml=window.views.conceitoAuraPro();
for(const t of ['Análise físico-química da Aura','Tricologia','Estrutura do fio','Química do dia','Numeração feita hoje','Diagnóstico e conduta','Da ficha do salão','Numeração: 7.3','Salvar análise e gerar resultado final'])
  ok(proHtml.includes(t),'AuraPro tem: '+t);
ok(proHtml.includes('value="12.8"')&&proHtml.includes('cc-pro-colorNumber'),'AuraPro select numeração completo');
ok(src.includes('data-cc-attendance-aura')&&src.includes('EDDU_CONCEITO_SAVE_COLOR_NUMBER')&&src.includes('Salvar numeração no atendimento'),'atendimento: botão Aura + numeração salvável');
// ficha reorganizada: interno × compartilhado, botão grande, sem duplicar ações
window.data.terms=[{id:'aq1',client_id:'c1',status:'sent',payload:{kind:'aura_questionnaire',answers:{shampooBrand:'Seda',washFrequency:2},professional:{}}}];
const ficha=C.fichaHtml({id:'c1',name:'Ana Souza',phone:'119999',email:'a@a.com'});
for(const t of ['Análise físico-química da Aura','Compartilhado com a cliente','Interno da equipe','Saúde do fio','Histórico de atendimentos','Anamneses (interno)','Numeração: 7.3'])
  ok(ficha.includes(t),'ficha tem: '+t);
ok((ficha.match(/Guia home care/g)||[]).length===2,'ficha sem guia duplicado (rótulo+botão)');
ok((ficha.match(/Nova anamnese/g)||[]).length===1&&(ficha.match(/conceitoAuraPro/g)||[]).length===1,'ficha ações uma vez cada');
ok(ficha.indexOf('Compartilhado com a cliente')<ficha.indexOf('Interno da equipe'),'compartilhado antes do interno, separados');
ok(!ficha.includes('private_notes')&&!ficha.includes('Comanda'),'ficha sem vazar campo interno cru/comanda');
window.__EDDU_USER_ROLE=null; window.data={};

console.log(`smoke-conceito-completo: ${n}/${n} PASS`); process.exit(0);
