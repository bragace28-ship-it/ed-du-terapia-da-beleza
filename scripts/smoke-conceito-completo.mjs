import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../master/runtime-conceito-completo.js', import.meta.url), 'utf8');
const window = { views: {}, data: {}, addEventListener() {} };
const document = { createElement: () => ({ style: {} }), head: { appendChild() {} }, addEventListener() {} };
new Function('window', 'document', 'setTimeout', 'setInterval', src)(window, document, () => {}, () => {});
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
let diag = C.computeAuraDiagnostic({ questionnaire: { shampooBrand: 'Seda', sulfate: true, acidifier: true, homeStraightening: true, homeStraighteningName: 'Progressiva X' } });
ok(!diag.forming && diag.percent < 75 && diag.factors.some(f => /Progressiva em casa/.test(f.label)), 'aura diagnóstica cai com dano acumulado');
let diag2 = C.computeAuraDiagnostic({ questionnaire: { shampooBrand: 'Low-poo / sem sulfato (qualquer marca)', followsGuide: true },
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
for(const r of ['command','payables','receivables','reports','documents','serviceCatalog','cardInvoices','saleSimulation','referralsPro','coupons','backupData','settings','agenda','clients','productsStock','agendaAprovacoes','more','finance'])
  ok(cockpitHtml.includes("openSheet('"+r+"')"),'cockpit tem entrada: '+r);
ok(cockpitHtml.includes('Contas a Pagar')&&cockpitHtml.includes('Configurações'),'Contas a Pagar + Configurações visíveis no cockpit');
const clientHtml=window.views.conceitoCliente();
for(const r of ['booking','appointments','documents','payments','clientReferral','clientAssistant'])
  ok(clientHtml.includes("openSheet('"+r+"')"),'cliente tem entrada: '+r);
console.log(`smoke-conceito-completo: ${n}/${n} PASS`); process.exit(0);
