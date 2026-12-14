// Smoke da IA assistente — só lógica pura (fixtures marcadas de teste,
// nenhum dado de produção, nenhuma chamada ao modelo ou ao Neon).
import assert from 'node:assert/strict';
import {
  MODELS, routeDepartment, departmentPrompt, formatContext,
  classifyAiError, sanitizeDetail, finalAnswer, dayBounds, money
} from '../functions/api/_lib/assistant-core.js';

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };

// Roteamento automático transparente
assert.equal(routeDepartment('O que está atrasado para pagar?'), 'financeiro'); n++;
assert.equal(routeDepartment('Escreve uma legenda de Reels para o loiro'), 'influencer'); n++;
assert.equal(routeDepartment('Ideia de promoção para atrair cliente nova'), 'marketing'); n++;
assert.equal(routeDepartment('A Maria tem alergia? O termo está assinado?'), 'juridico'); n++;
assert.equal(routeDepartment('Quem vem na agenda amanhã?'), 'comercial'); n++;
assert.equal(routeDepartment('Oi, tudo bem?'), 'financeiro'); n++;

// Prompts: jurídico com aviso e regra de risco desconhecido
const jur = departmentPrompt('juridico');
ok(jur.includes('NÃO é advogado'), 'jurídico avisa que não é advogado');
ok(jur.includes('DESCONHECIDO'), 'jurídico trata risco desconhecido');
ok(departmentPrompt('financeiro').includes('nunca invente'), 'base proíbe inventar');

// Modelos: principal da main + reserva gratuita medida
assert.equal(MODELS[0], '@cf/google/gemma-4-26b-a4b-it'); n++;
assert.equal(MODELS[1], '@cf/meta/llama-3.1-8b-instruct-fp8-fast'); n++;

// Contexto com fixture: vencida marcada, sumida com dias, risco só da citada
const ctx = formatContext({
  label: '13/12/2026', todayISO: '2026-12-13',
  appointments: [{ starts_at: '2026-12-13T13:00:00Z', client_name: 'Cliente Teste', services: 'Corte', professional_name: 'Ed', status: 'confirmed', has_anamnesis: true, term_status: null, term_signed_at: '2026-11-01T00:00:00Z' }],
  tomorrow: [], weekCount: 5,
  payables: [{ description: 'Aluguel teste', supplier: 'Imobiliária', amount: 1000, due_at: '2026-12-10T00:00:00Z', category: 'fixo' }],
  payableTotal: { n: 1, total: 1000 }, overdue: { n: 1, total: 1000 },
  receivables: [], receivableTotal: { n: 0, total: 0 },
  month: [{ direction: 'in', status: 'paid', total: 500, n: 2 }],
  byCategory: [], openCommands: { n: 1, total: 385 },
  clients: [{ name: 'Cliente Teste', last_visit: '2026-12-13T13:00:00Z' }],
  inactiveClients: [{ name: 'Sumida Teste', last_visit: '2026-09-13T13:00:00Z' }],
  services: [{ name: 'Corte', price: 90 }],
  risk: { needed: true, rows: [] }
});
ok(ctx.includes('VENCIDA'), 'conta vencida marcada');
ok(ctx.includes('Sumida Teste (91 dias)'), 'cliente sumida com dias');
ok(ctx.includes('nenhuma cliente foi citada pelo nome'), 'sem nome, sem anamnese no contexto');
ok(!ctx.includes('Anamnese (objetivo)'), 'nenhum objetivo vazado sem citação');
ok(ctx.includes('R$ 1000,00') && ctx.includes('AGENDAMENTOS DE AMANHÃ: nenhum'), 'totais e amanhã no contexto');

const ctxRisk = formatContext({
  label: '13/12/2026', todayISO: '2026-12-13', appointments: [], tomorrow: [],
  payables: [], payableTotal: { n: 0, total: 0 }, overdue: { n: 0, total: 0 },
  receivables: [], receivableTotal: { n: 0, total: 0 }, month: [], byCategory: [],
  openCommands: { n: 0, total: 0 }, clients: [], inactiveClients: [], services: [],
  risk: { needed: true, rows: [{ name: 'Cliente Teste', anamnesis_at: null, term_signed_at: null, term_sent_at: null, objective: null, analysis: null }] }
});
ok(ctxRisk.includes('anamnese NÃO EXISTE') && ctxRisk.includes('FALTANDO'), 'risco desconhecido e termo faltando explícitos');

// Erros honestos
assert.equal(classifyAiError('Error 3036: daily neuron limit exceeded').code, 'LIMIT_DAILY'); n++;
assert.equal(classifyAiError('model not found').code, 'AI_FAILED'); n++;
ok(classifyAiError('model not found').detail.includes('model not found'), 'erro real no detalhe');
ok(!sanitizeDetail('falha em https://exemplo.com/x?token=abc').includes('token=abc'), 'URL removida do detalhe');

// Aviso jurídico sempre no servidor
ok(finalAnswer('juridico', 'Rascunho.').includes('não é parecer jurídico'), 'aviso jurídico anexado');
ok(!finalAnswer('financeiro', 'Ok.').includes('parecer'), 'sem aviso fora do jurídico');

// Datas e dinheiro
const b = dayBounds(new Date('2026-12-13T15:00:00Z'));
assert.equal(b.todayISO, '2026-12-13'); n++;
assert.equal(b.label, '13/12/2026'); n++;
assert.equal(money(1234.5), 'R$ 1234,50'); n++;

console.log(`smoke-assistant: PASS (${n}/${n})`);
