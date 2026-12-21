// Smoke gestão financeira + IA tratadora + alertas (21/12/2026).
// Só lógica pura com fixtures marcadas de teste — nenhum dado de
// produção, nenhuma chamada ao Neon/modelo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timeOf, formatContext } from '../functions/api/_lib/assistant-core.js';

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };

// Carrega o runtime com window mínimo (sem DOM de verdade).
const src = readFileSync(new URL('../master/runtime-gestao-alertas.js', import.meta.url), 'utf8');
const store = {};
globalThis.window = {
  views: { finance: () => 'antigo', conceitoCockpit: () => '<button onclick="openSheet(\'v44Notifications\')" aria-label="Notificações — 9 não lidas"><span class="cc-badge">9</span></button>', more: () => '<div>mais</div>' },
  data: {},
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  },
  addEventListener: () => {},
  __EDDU_USER_ROLE: 'admin',
  __EDDU_NEON_CONNECTED: true
};
globalThis.document = { addEventListener: () => {}, visibilityState: 'visible' };
eval(src);
const G = globalThis.window.__EDDU_GESTAO__;
ok(G && globalThis.window.EDDU_GESTAO_ALERTAS_READY, 'runtime registra núcleo puro');
ok(typeof globalThis.window.views.gestaoFinanceira === 'function', 'view gestão existe');
ok(typeof globalThis.window.views.alertasCentral === 'function', 'view central de alertas existe');

const NOW = new Date(2026, 11, 21, 10, 0, 0); // 21/12/2026 10h local
const uuid = s => '00000000-0000-4000-8000-' + String(s).padStart(12, '0');
const data = {
  clients: [
    { id: uuid(1), name: 'Cliente Recente', active: true },
    { id: uuid(2), name: 'Cliente Sumida', active: true }
  ],
  appointments: [
    { id: uuid(10), client_id: uuid(1), starts_at: '2026-12-20T13:00:00', status: 'confirmed' },
    { id: uuid(11), client_id: uuid(2), starts_at: '2026-09-01T13:00:00', status: 'confirmed' },
    { id: uuid(12), client_id: uuid(1), starts_at: '2026-12-22T13:00:00', status: 'requested' }
  ],
  commands: [
    { id: uuid(20), client_id: uuid(1), status: 'paid', total: 1000, discount: 100, closed_at: '2026-12-10T15:00:00' },
    { id: uuid(21), client_id: uuid(1), status: 'paid', total: 2000, discount: 0, closed_at: '2026-11-15T15:00:00' },
    { id: uuid(22), client_id: uuid(2), status: 'awaiting_payment', total: 500, created_at: '2026-12-19T15:00:00', updated_at: '2026-12-19T16:00:00' },
    { id: uuid(23), client_id: uuid(1), status: 'open', total: 300, created_at: '2026-12-18T15:00:00' }
  ],
  commandItems: [{ command_id: uuid(20), unit_cost: 50, quantity: 2 }],
  payments: [
    { id: uuid(30), status: 'paid', amount: 1000, fee_amount: 40, paid_at: '2026-12-10T15:05:00' },
    { id: uuid(31), status: 'paid', amount: 500, fee_amount: 0, paid_at: '2026-12-11T15:05:00', metadata: { manualConfirmation: { settledAmount: 480 } } }
  ],
  financialTransactions: [
    { direction: 'out', type: 'payable', status: 'paid', amount: 600, paid_at: '2026-12-12T10:00:00' },
    { direction: 'out', type: 'bank_statement', status: 'paid', amount: 9999, paid_at: '2026-12-12T10:00:00' }
  ],
  payables: [
    { id: uuid(40), description: 'Aluguel', amount: 1200, paid_amount: 0, due_at: '2026-12-18', status: 'Em aberto' },
    { id: uuid(41), description: 'Energia', amount: 300, paid_amount: 100, due_at: '2026-12-23', status: 'Parcial' },
    { id: uuid(42), description: 'Paga', amount: 100, paid_amount: 100, due_at: '2026-12-01', status: 'Paga' }
  ],
  receivables: [
    { id: uuid(50), client_id: uuid(2), total_amount: 800, paid_amount: 300, due_at: '2026-12-28', status: 'Parcial' }
  ],
  commissions: [{ id: uuid(60), created_at: '2026-12-10T15:00:00', commission_amount: 200, paid_amount: 150 }],
  products: [
    { id: uuid(70), name: 'Máscara', stock: 1, minimum_stock: 3, active: true },
    { id: uuid(71), name: 'Shampoo', stock: 10, minimum_stock: 2, active: true }
  ],
  cardInvoices: [{ id: uuid(80), card_name: 'PicPay', amount: 100, due_at: '2026-12-25', status: 'Em aberto', metadata: { divergence: -12.5 } }],
  terms: [{ id: uuid(90), client_id: uuid(1), status: 'sent', signed_at: null, payload: { kind: 'chemical_term' } }],
  anamneses: [{ id: uuid(95), client_id: uuid(1), analysis: '', created_at: '2026-12-20T14:00:00' }]
};

// Cálculo financeiro
const g = G.computeGestao(data, NOW);
ok(g.entrou === 1480, 'entrou usa valor confirmado (1000+480)');
ok(g.saiu === 600, 'saiu ignora extrato bancário');
ok(g.sobra === 880, 'sobra = entrou - saiu');
ok(g.vendas === 1000 && g.descontos === 100, 'vendas/descontos do mês');
ok(g.custoProdutos === 100 && g.comissoesPagas === 150 && g.custoAtendimento === 250, 'custo do atendimento = produtos + comissões pagas');
ok(g.taxas === 40 && g.taxasConhecidas, 'taxas reais dos pagamentos');
ok(g.vencidasTotal === 1200 && g.vencendo7Total === 200, 'vencidas e vencendo em 7 dias');
ok(g.aReceberCobrado === 500, 'quem deve = cobrança em aberto');
ok(g.aReceberAndamento === 300, 'comanda aberta = andamento, sem duplicar cobrança');
ok(g.meta.meta === 2200 && g.meta.pct === 45, 'meta única = mês anterior real +10%');
ok(g.reserva.valor === 176 && g.reserva.pct === 20, 'reserva = 20% da sobra real');

// Meta sem mês anterior: nada inventado (fim do conflito 7.000 × sem meta)
ok(G.metaUnica(0, 500).meta === null, 'sem mês anterior, meta null');
const gSem = G.computeGestao({ commands: [], payments: [], financialTransactions: [] }, NOW);
ok(gSem.meta.meta === null && gSem.reserva.valor === 0, 'mês vazio: sem meta e sem reserva inventadas');
ok(gSem.sobra === 0, 'mês vazio honesto');

// Vazamentos e próximos passos só com dado real
const leaks = G.vazamentos(data, g, NOW);
ok(leaks.some(l => l.titulo.includes('Taxas') && l.valor === 40), 'vazamento taxas');
ok(leaks.some(l => l.titulo.includes('Descontos')), 'vazamento descontos');
ok(leaks.some(l => l.titulo.includes('Comandas paradas')), 'vazamento comandas paradas');
ok(leaks.some(l => l.titulo.includes('vencidas')), 'vazamento contas vencidas');
ok(G.vazamentos({}, gSem, NOW).length === 0, 'sem dado, sem vazamento inventado');
const steps = G.proximosPassos(data, g, NOW);
ok(steps.some(s => s.titulo.includes('Ticket médio')), 'passo ticket médio real');
ok(steps.some(s => s.titulo.includes('sem voltar')), 'passo cliente sem retorno');
ok(!JSON.stringify(steps).match(/garant|promet.*ganho/i), 'sem promessa de ganho');

// Pendências priorizadas de todas as frentes
const pend = G.pendencias(data, NOW);
const tipos = new Set(pend.map(p => p.tipo));
for (const t of ['agenda', 'conta', 'comanda', 'fatura', 'estoque', 'termo', 'aura', 'retorno']) {
  ok(tipos.has(t), 'pendência tipo ' + t);
}
ok(pend[0].prioridade === 1, 'prioriza o que é para hoje');
ok(pend.every(p => p.rota && p.acao && p.id), 'toda pendência tem um toque para a tela certa');
ok(G.pendencias({}, NOW).length === 0, 'sem dado real, sem pendência inventada');

// Alertas: horário, sem repetir visto/resolvido, badge só acionável
const dia = G.alertDecision(pend, {}, new Date(2026, 11, 21, 10, 0));
ok(dia.badge === pend.length && dia.toNotify.length > 0 && !dia.quiet, 'de dia notifica prioridade 1-2');
ok(dia.toNotify.every(p => p.prioridade <= 2), 'prioridade 3 não vira notificação (sem spam)');
const madrugada = G.alertDecision(pend, {}, new Date(2026, 11, 21, 3, 0));
ok(madrugada.quiet && madrugada.toNotify.length === 0 && madrugada.badge === pend.length, 'madrugada: silêncio, badge continua');
const noite = G.alertDecision(pend, {}, new Date(2026, 11, 21, 21, 30));
ok(noite.quiet && noite.toNotify.length === 0, 'depois das 21h não alerta');
const visto = {}; pend.forEach(p => { visto[p.id] = 1; });
ok(G.alertDecision(pend, { seen: visto }, NOW).toNotify.length === 0, 'já visto não repete');
const resolvido = {}; pend.forEach(p => { resolvido[p.id] = 1; });
const decRes = G.alertDecision(pend, { resolved: resolvido }, NOW);
ok(decRes.badge === 0 && decRes.toNotify.length === 0, 'resolvido sai do badge e não notifica');
const notificado = {}; pend.forEach(p => { notificado[p.id] = 1; });
ok(G.alertDecision(pend, { notified: notificado }, NOW).toNotify.length === 0, 'já notificado não repete');

// Telas em linguagem simples, sem jargão solto
globalThis.window.data = data;
const gestaoHtml = globalThis.window.views.finance();
for (const trecho of ['Entrou de verdade', 'Sobrou até agora', 'Quem deve para o salão', 'Onde está vazando dinheiro', 'Próximos passos para enriquecer', 'Ativar alertas no celular']) {
  ok(gestaoHtml.includes(trecho), 'gestão mostra: ' + trecho);
}
ok(!/\bDRE\b|\bCPV\b|recebíveis/i.test(gestaoHtml.replace(/Antes chamavam[^<]*/g, '')), 'sem jargão solto na gestão');
const centralHtml = globalThis.window.views.alertasCentral();
ok(centralHtml.includes('O que depende de você') && centralHtml.includes('Para hoje'), 'central priorizada');
ok(centralHtml.includes('Já resolvi'), 'central permite marcar resolvido');
// Sino do cockpit conta pendências, não notificações genéricas
const cockpitHtml = globalThis.window.views.conceitoCockpit();
ok(cockpitHtml.includes("openSheet('alertasCentral')"), 'sino abre a central');
ok(cockpitHtml.includes('cc-badge">' + pend.length + '<'), 'badge = pendências acionáveis');

// IA: horário igual ao da agenda (São Paulo), nunca UTC cru
ok(timeOf('2026-12-21T13:00:00Z') === '10:00', 'IA lê 13:00Z como 10:00 em São Paulo');
const ctx = formatContext({
  label: '21/12/2026', todayISO: '2026-12-21',
  appointments: [{ starts_at: '2026-12-21T13:00:00Z', client_name: 'Cliente Teste', services: 'Corte', professional_name: 'Ed', status: 'confirmed', has_anamnesis: true, term_signed_at: null, term_status: 'faltando' }],
  tomorrow: [], payables: [], payableTotal: { n: 0, total: 0 }, overdue: { n: 0, total: 0 },
  receivables: [], receivableTotal: { n: 0, total: 0 }, month: [], byCategory: [],
  openCommands: { n: 0, total: 0 }, clients: [], inactiveClients: [], services: [], risk: { needed: false, rows: [] }
});
ok(ctx.includes('- 10:00 · Cliente Teste'), 'contexto da IA com horário da agenda');
ok(!ctx.includes('13:00'), 'nenhum horário UTC vazado para a IA');

console.log('SMOKE GESTAO ALERTAS: PASS (' + n + ')');
