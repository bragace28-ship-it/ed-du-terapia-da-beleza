// Smoke varredura área A (navegação/documentos/agenda) — núcleo puro +
// fiação com stubs marcados de teste; nenhum dado de produção, sem Neon.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../master/runtime-varredura-a.js', import.meta.url), 'utf8');

const apiCalls = [];
const fetchCalls = [];
const sandbox = { console, setTimeout, clearTimeout };
sandbox.window = sandbox;
sandbox.document = {
  readyState: 'complete',
  getElementById: () => null,
  createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
  head: { appendChild() {} }, body: { appendChild() {} },
  addEventListener() {}
};
sandbox.addEventListener = () => {};
sandbox.dispatchEvent = () => true;
sandbox.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } };
sandbox.toast = () => {};
sandbox.data = {
  clients: [{ id: 'cli-teste', name: 'Cliente Teste' }],
  professionals: [{ id: 'prof-1', name: 'Profissional Teste Um' }, { id: 'prof-2', name: 'Profissional Teste Dois' }],
  appointments: [], blocks: [], notifications: [], commands: [], financialTransactions: [], terms: []
};
const documentsFixture =
  '<h2>Documentos antigos</h2><div class="option"><span><b>Lista antiga</b></span></div>' +
  '<div class="card"><h3>Guia home care e termo</h3><p class="sub">Monte o guia.</p>' +
  '<button type="button" class="btn primary full" onclick="edduOpenHomeCare()">Gerar guia home care</button>' +
  '<button type="button" class="btn full" onclick="edduOpenResponsibilityTerm()">Gerar termo</button></div>' +
  '<h3>Documentos gerados</h3><div class="option"><span><b>Guia home care — Teste</b></span></div>';
sandbox.views = {
  more: () => '<h2>Mais — Gestão profissional</h2><div class="grid2">' +
    '<button class="card" onclick="openSheet(\'finance\')"><b>Financeiro</b><p>x</p></button>' +
    '<button class="card" onclick="openSheet(\'termsManager\')"><b>📄 Termos de responsabilidade</b><p>Enviar e acompanhar assinaturas</p></button>' +
    '<button class="card" onclick="openSheet(\'settings\')"><b>Configurações</b><p>x</p></button></div>',
  settings: () => '<h2>Configurações</h2><div class="option" onclick="openSheet(\'termsManager\')"><span><b>Termos</b></span></div>',
  documents: () => documentsFixture,
  agenda: () => '<h2>Minha agenda</h2><div class="day-list"><h3>Hoje</h3></div>',
  performance: () => '<div class="masterFinance"><h2>Desempenho Comercial</h2>' +
    '<button class="btn primary full" onclick="openSheet(\'saleSimulation\')">Simulação</button></div>'
};
sandbox.clientFile = () => {};
sandbox.openSheet = () => {};
sandbox.saveAgendaEditM = () => {};
sandbox.EDDU_GOLD_PRO_REFRESH = () => {};
sandbox.EDDU_NEON_API = {
  insert: async (entity, payload) => {
    apiCalls.push(['insert', entity, payload]);
    return { id: 'blk-teste', ...payload };
  },
  update: async (entity, id, patch) => {
    apiCalls.push(['update', entity, id, patch]);
    return { id, ...patch };
  },
  delete: async (entity, id) => { apiCalls.push(['delete', entity, id]); return { ok: true }; }
};
sandbox.EDDU_NEON_GET_ACCESS_TOKEN = async () => 'token-teste';
sandbox.fetch = async (url, init) => {
  fetchCalls.push([url, init]);
  return { ok: true, status: 200, json: async () => ({ ok: true, notification: { id: 'n1', read_at: '2026-12-15T12:00:00.000Z' } }) };
};
vm.createContext(sandbox);
vm.runInContext(source, sandbox);

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };
const A = sandbox.EDDU_VARREDURA_A;
ok(A && sandbox.EDDU_VARREDURA_A_RUNTIME_READY, 'runtime exposto');

// 1. Navegação Documentos
const more = sandbox.views.more();
ok(more.includes('📄 Documentos — guia home care e termos') && more.includes("openSheet('documents')"), 'menu Mais tem card Documentos');
ok(!more.includes('termsManager') && more.includes('edduOpenResponsibilityTerm()'), 'card Termos aponta p/ termo novo, sem termsManager');
ok(!sandbox.views.settings().includes('termsManager') && sandbox.views.settings().includes("openSheet('documents')"), 'Configurações sem termsManager fictício');
const docs = sandbox.views.documents();
ok(docs.includes('<h2>Documentos</h2>'), 'título Documentos na equipe');
ok(docs.indexOf('Guia home care e termo') < docs.indexOf('Documentos gerados'), 'card guia/termo ANTES da lista');
ok(docs.includes('Mais → Documentos'), 'caminho descrito na tela');
ok(!docs.includes('Lista antiga') && !docs.includes('Documentos antigos'), 'base legada fora da tela da equipe');
ok(sandbox.views.termsManager().includes('<h2>Documentos</h2>'), 'entrada antiga termsManager cai em Documentos');
const ficha = A.fichaActionsHtml('cli-teste');
for (const label of ['Nova anamnese', 'Galeria antes/depois', 'Guia home care', 'Termo de responsabilidade', 'Documentos'])
  ok(ficha.includes(label), 'ficha tem botão ' + label);
ok(ficha.includes("newAnamnesis('cli-teste')") && ficha.includes("edduOpenHomeCare('cli-teste')") &&
   ficha.includes("edduOpenResponsibilityTerm('cli-teste')") && ficha.includes("edduOpenClientGallery('cli-teste')"),
   'ficha reusa funções existentes com o id da cliente');

// 2. Bloqueio hidratar / salvar / desbloquear
const starts = new Date(2026, 11, 16, 12, 0).toISOString();
const ends = new Date(2026, 11, 16, 13, 0).toISOString();
const hydrated = A.hydrateBlock({ id: 'b1', professional_id: 'prof-1', starts_at: starts, ends_at: ends, reason: 'Almoço' }, sandbox.data.professionals);
ok(hydrated.date === '2026-12-16' && hydrated.start === '12:00' && hydrated.end === '13:00', 'bloqueio hidrata date/start/end (não some ao recarregar)');
ok(hydrated.professional === 'Profissional Teste Um', 'bloqueio hidrata nome do profissional');
const saved = await A.saveBlock({ date: '2026-12-16', start: '12:00', end: '13:00', reason: 'Compromisso', professionalId: null });
ok(apiCalls.some(c => c[0] === 'insert' && c[1] === 'agenda_blocks' && c[2].professional_id === null && c[2].starts_at), 'salva aguardando insert no Neon (todos = professional_id null)');
ok(saved.date === '2026-12-16' && saved.start === '12:00' && sandbox.data.blocks[0].id === 'blk-teste', 'bloqueio salvo entra hidratado na agenda');
ok(A.blockLabel(saved).includes('todos os profissionais'), 'rótulo avisa escopo todos');
const agendaHtml = sandbox.views.agenda();
ok(agendaHtml.includes('Bloqueios ativos') && agendaHtml.includes("edduDeleteAgendaBlock('blk-teste')") && agendaHtml.includes('Desbloquear'), 'agenda lista bloqueio com Desbloquear');
await A.deleteBlock('blk-teste');
ok(apiCalls.some(c => c[0] === 'delete' && c[1] === 'agenda_blocks' && c[2] === 'blk-teste'), 'desbloquear exclui no Neon');
ok(!sandbox.data.blocks.some(b => b.id === 'blk-teste'), 'bloqueio sai da agenda após desbloquear');

// 3. Agendamento manual: descanso, expediente, bloqueio, reserva IA
const wed = '2026-12-16'; // quarta-feira
const base = {
  date: wed, professionalId: 'prof-1', professionals: sandbox.data.professionals,
  appointments: [{ id: 'a1', professional_id: 'prof-1', date: wed, start: '10:00', end: '11:00', status: 'confirmed', client: 'Teste' }],
  blocks: []
};
ok(A.checkManualSlot({ ...base, start: '11:15', end: '12:00' }).ok, 'começar 15 min depois do anterior: ok');
const rest = A.checkManualSlot({ ...base, start: '11:05', end: '12:00' });
ok(rest.ok && rest.warnings.join(' ').includes('Sugestão de descanso'), 'começar 5 min depois: descanso é só sugestão, salva');
ok(A.checkManualSlot({ ...base, start: '08:45', end: '09:50' }).ok, 'terminar 10 min antes do próximo: salva (descanso não bloqueia)');
const simult = A.checkManualSlot({ ...base, start: '10:30', end: '11:30' });
ok(simult.ok && simult.warnings.join(' ').includes('simultâneo'), 'mesmo profissional sobreposto: simultâneo permitido com aviso');
ok(A.checkManualSlot({ ...base, start: '09:00', end: '09:45' }).ok, 'terminar 15 min antes: ok');
const early = A.checkManualSlot({ ...base, start: '08:30', end: '09:30', appointments: [] });
ok(!early.ok && early.reasons.join(' ').includes('expediente'), 'antes das 09:00: fora do expediente');
ok(!A.checkManualSlot({ ...base, start: '18:30', end: '19:30', appointments: [] }).ok, 'terminar depois das 19:00: fora do expediente');
const sunday = A.checkManualSlot({ ...base, date: '2026-12-20', start: '10:00', end: '11:00', appointments: [] });
ok(!sunday.ok && sunday.reasons.join(' ').includes('fechado'), 'domingo fechado');
const blockedAll = A.checkManualSlot({ ...base, start: '13:30', end: '14:30', appointments: [],
  blocks: [{ id: 'b2', professional_id: null, starts_at: new Date(2026, 11, 16, 13, 0).toISOString(), ends_at: new Date(2026, 11, 16, 14, 0).toISOString(), reason: 'Reunião' }] });
ok(!blockedAll.ok && blockedAll.reasons.join(' ').includes('bloqueado'), 'bloqueio de todos barra o manual');
ok(A.checkManualSlot({ ...base, start: '13:30', end: '14:30', appointments: [],
  blocks: [{ id: 'b3', professional_id: 'prof-2', date: wed, start: '13:00', end: '14:00', reason: 'Outro' }] }).ok,
  'bloqueio de outro profissional não barra');
const future = new Date(Date.now() + 3600e3).toISOString();
const reserva = A.checkManualSlot({ ...base, start: '15:30', end: '16:30',
  appointments: [{ id: 'a2', professional_id: 'prof-1', date: wed, start: '15:00', end: '16:00', status: 'requested',
    notes: '[whatsapp-ia:aguardando-aprovacao expira=' + future + ' descanso=15]' }] });
ok(reserva.ok && reserva.warnings.join(' ').includes('reserva da IA do WhatsApp aguardando aprovação'), 'reserva IA vizinha vira aviso, manual salva (simultâneo)');
const past = new Date(Date.now() - 3600e3).toISOString();
ok(A.checkManualSlot({ ...base, start: '15:30', end: '16:30',
  appointments: [{ id: 'a3', professional_id: 'prof-1', date: wed, start: '15:00', end: '16:00', status: 'requested',
    notes: '[whatsapp-ia:aguardando-aprovacao expira=' + past + ']' }] }).ok, 'reserva expirada libera');
ok(A.checkManualSlot({ ...base, start: '10:30', end: '11:30', appointments: [
  { id: 'a4', professional_id: 'prof-2', date: wed, start: '10:00', end: '11:00', status: 'confirmed' }] }).ok,
  'atendimento de outro profissional não barra');

// 4. Sino marca lida ao abrir
sandbox.data.notifications = [
  { id: 'n1', title: 'Aviso teste 1', read_at: null },
  { id: 'n2', title: 'Aviso teste 2', read_at: null },
  { id: 'n3', title: 'Já lida', read_at: '2026-12-14T12:00:00.000Z' }
];
const marked = await A.markNotificationsRead();
ok(marked.marked === 2 && marked.failed === 0, 'equipe: marca as 2 não lidas');
ok(apiCalls.filter(c => c[0] === 'update' && c[1] === 'notifications' && c[3].read_at).length === 2, 'PATCH read_at via API de dados');
ok(sandbox.data.notifications.every(x => x.read_at), 'badge zera (todas com read_at)');
ok((await A.markNotificationsRead()).marked === 0, 'abrir de novo não remarca');
sandbox.__EDDU_USER_ROLE = 'client';
sandbox.data.notifications = [{ id: 'n9', title: 'Aviso cliente', read_at: null }];
const markedClient = await A.markNotificationsRead();
ok(markedClient.marked === 1 && fetchCalls.some(c => c[0] === '/api/client/dashboard' && c[1].method === 'PATCH'), 'cliente: PATCH na rota do dashboard');
sandbox.__EDDU_USER_ROLE = 'professional';
sandbox.__EDDU_CLIENT_PREVIEW_ID = 'cli-teste';
sandbox.data.notifications = [{ id: 'n10', title: 'Não consumir', read_at: null }];
ok((await A.markNotificationsRead()).skipped === true && !sandbox.data.notifications[0].read_at, 'prévia ver-como-cliente não consome notificação');
sandbox.__EDDU_CLIENT_PREVIEW_ID = null;

// 5. Meta honesta, critério pago
const now = new Date(2026, 11, 15, 12, 0);
const paid = A.paidMonthTotal({
  financialTransactions: [
    { direction: 'in', status: 'paid', amount: 1000, paid_at: '2026-12-10' },
    { direction: 'in', status: 'pending', amount: 5000, paid_at: '2026-12-10' },
    { direction: 'out', status: 'paid', amount: 700, paid_at: '2026-12-10' },
    { direction: 'in', status: 'paid', amount: 900, paid_at: '2026-11-10' }
  ],
  commands: [{ status: 'paid', total: 9999, created_at: '2026-12-01' }]
}, now);
ok(paid === 1000, 'critério pago: só entrada paga do mês (não-pago fora)');
ok(A.paidMonthTotal({ financialTransactions: [], commands: [
  { status: 'paid', total: 300, created_at: '2026-12-02' },
  { status: 'open', total: 800, created_at: '2026-12-02' }] }, now) === 300, 'fallback comandas pagas, igual ao Desempenho');
const meta = A.metaState({ financialTransactions: [], commands: [] }, now);
ok(meta.meta === null && meta.metaText.includes('defina sua meta') && meta.barPercent === 0, 'sem meta inventada');
const perf = sandbox.views.performance();
ok(perf.includes('defina sua meta') && perf.includes('Faturamento pago no mês'), 'meta também no Desempenho, mesmo critério');

// 6. Dashboard da cliente sem notes + registro nos gates
const dash = await readFile(new URL('../functions/api/client/dashboard.js', import.meta.url), 'utf8');
ok(!dash.includes('a.notes'), 'dashboard da cliente não seleciona appointments.notes');
const build = await readFile(new URL('../scripts/build.mjs', import.meta.url), 'utf8');
ok(build.split('runtime-varredura-a.js').length >= 3, 'runtime registrado no build (validação + injeção)');
ok(!/localStorage|sessionStorage/.test(source), 'sem persistência local como banco');


// Edição manual grava no Neon e carimba manual= (Google não sobrescreve)
ok(source.includes('manual=servico,profissional,horario,cliente') || source.includes("fields.manual = 'servico,profissional,horario,cliente'"), 'edição manual carimba marcador manual=');
ok(source.includes("update('appointments'") && source.includes('professional_id: professional ? professional.id : null'), 'edição grava professional_id real');
ok(source.includes("insert('appointment_services'"), 'edição troca vínculo de serviço no Neon');

console.log(`smoke-varredura-a: PASS (${n} checks)`);
