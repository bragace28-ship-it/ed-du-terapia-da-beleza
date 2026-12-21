import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../master/runtime-conceito-completo.js', import.meta.url), 'utf8');
const window = { views: {}, data: {}, addEventListener() {} };
const document = { createElement: () => ({ style: {} }), head: { appendChild() {} }, addEventListener() {} };
new Function('window', 'document', 'setTimeout', src)(window, document, () => {});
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
console.log(`smoke-conceito-completo: ${n}/${n} PASS`);
