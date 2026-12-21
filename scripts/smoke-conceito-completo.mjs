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
  [{ starts_at: iso(9), ends_at: iso(10), status: 'confirmado' }, { starts_at: iso(12), ends_at: iso(13), status: 'confirmado' }],
  [{ name: 'Escova', price_base: 99, duration_minutes: 60 }], today);
ok(slots.length === 1 && slots[0].minutes === 105 && slots[0].value === 99, 'encaixe com descanso+valor real');
ok(C.suggestedSlots([], [], today).length === 0, 'sem agenda = sem encaixe inventado');
// Dinheiro do dia honesto
const m = C.dayMoney({ payments: [{ created_at: new Date().toISOString(), amount: 150 }],
  commands: [{ status: 'aberta', total: 200 }], goal: 300 });
ok(m.received === 150 && m.pending === 200 && m.goalPct === 50, 'dinheiro invisível real');
ok(C.dayMoney({}).goal === null, 'sem meta inventada');
// Legenda sem publicar sozinho / telas registradas
ok(C.shareCaption('', 'Mechas').includes('WhatsApp'), 'legenda pronta');
for (const v of ['conceitoCockpit', 'conceitoCliente', 'conceitoMemoria', 'conceitoMarketing'])
  ok(typeof window.views[v] === 'function', 'view ' + v);
ok(window.views.conceitoCockpit().includes('Cockpit'), 'cockpit renderiza vazio honesto');
ok(window.views.conceitoCliente().includes('Aura em'), 'cliente sem dados = aura em formação');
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
for(const r of ['command','payables','receivables','reports','documents','serviceCatalog','cardInvoices','saleSimulation','referralsPro','coupons','backupData','settings','agenda','clients','productsStock','more','finance'])
  ok(cockpitHtml.includes("openSheet('"+r+"')"),'cockpit tem entrada: '+r);
ok(cockpitHtml.includes('Contas a Pagar')&&cockpitHtml.includes('Configurações'),'Contas a Pagar + Configurações visíveis no cockpit');
const clientHtml=window.views.conceitoCliente();
for(const r of ['booking','appointments','documents','payments','clientReferral','clientAssistant'])
  ok(clientHtml.includes("openSheet('"+r+"')"),'cliente tem entrada: '+r);

// ===== auditoria 21/12: defeitos corrigidos =====
// Aura vazia/incompleta sem %
ok(C.computeAuraDiagnostic({questionnaire:{}}).forming && C.computeAuraDiagnostic({questionnaire:{}}).percent===null,'aura vazia sem %');
ok(C.computeAuraDiagnostic({questionnaire:{shampooBrand:'Seda'}}).forming,'aura sem lavagem = formação');
ok(C.auraStepMissing({},0).length===1 && C.auraMissingSteps({}).length===8,'mínimo por card: 8 cards pendentes');
const fullAnswers={shampooBrand:'Seda',washFrequency:'2',maskFrequency:'1',acidifierFrequency:'0',heatFrequency:'1',bleachSessions:'0',colorFrequency:'0',homeStraighteningFrequency:'0',seaPoolFrequency:'0'};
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
ok(clientHtml.includes("openSheet('notifications')")&&clientHtml.includes("openSheet('loyalty')")&&clientHtml.includes('Ver benefícios'),'busca/sino/benefícios funcionais');
ok(clientHtml.includes('Agendar meu ritual')&&clientHtml.includes("openSheet('booking')"),'sem agendamento -> booking');
for(const v of ['conceitoRituais','conceitoMeusProdutos','conceitoFavoritos'])
  ok(typeof window.views[v]==='function' && window.views[v]().length>50,'view '+v);
// cockpit: aprovações atualizadas, rótulos honestos, orbe hold
ok(cockpitHtml.includes('EDDU_CONCEITO_OPEN_APROVACOES()')&&src.includes('window.edduOpenAgendaAprovacoes()'),'Otimizar/Aprovações via edduOpenAgendaAprovacoes');
ok(cockpitHtml.includes("openSheet('agendaAdd')")&&cockpitHtml.includes('+ Nova Reserva'),'Nova Reserva abre formulário novo');
ok(cockpitHtml.includes("openSheet('reports')")&&cockpitHtml.includes('Relatórios'),'Relatórios abre reports');
ok(!cockpitHtml.includes('Meta do dia')&&cockpitHtml.includes('Recebido hoje'),'sem meta: sem rótulo Meta do dia');
ok(!cockpitHtml.includes('IA Otimizada'),'sem otimização: sem chip IA Otimizada');
ok(cockpitHtml.includes('EDDU_CONCEITO_ORB_DOWN')&&src.includes('window.edduIaVoiceToggle()'),'Orbe hold-to-talk na voz existente');
const nowIso=new Date().toISOString();
window.data.appointments=[{starts_at:nowIso,status:'requested',client_id:'c1',services:[{name:'Escova'}]}];
ok(window.views.conceitoCockpit().includes('Aguardando')&&!window.views.conceitoCockpit().includes('IA Otimizada'),'pendente não vira IA Otimizada');
window.data.appointments=[{starts_at:nowIso,status:'requested',ia_optimized:true,client_id:'c1',services:[{name:'Escova'}]}];
ok(window.views.conceitoCockpit().includes('IA Otimizada'),'chip IA Otimizada só quando otimizada');
window.data.appointments=[]; window.state={dailyGoal:500};
ok(window.views.conceitoCockpit().includes('Meta do dia'),'com meta: rótulo Meta do dia');
window.state=undefined;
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
ok(fetchCount===2,'auto-sync erro também espera 10 min');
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

console.log(`smoke-conceito-completo: ${n}/${n} PASS`); process.exit(0);
