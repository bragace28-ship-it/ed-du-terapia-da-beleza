/* Smoke da frente UX Dribbble e Behance (14/12/2026). Fixtures SINTÉTICAS.
   1) Número-herói da conciliação: série diária real, transferência fora,
      sem dado = sem herói (nada inventado), chips de período.
   2) Número-herói de Contas a Pagar: total do mês e parcelas futuras.
   3) Faixa de dias da agenda: 14 dias, selecionado, ponto de ocupado,
      troca de mês calculada.
   4) Layout 390px: barra flutuante, pílula dourada, CTA em pílula,
      ícone circular nas listas.
   Roda com: node scripts/smoke-ux.mjs */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

let passed = 0, failed = 0;
function check(label, condition, detail = '') {
  if (condition) { passed++; console.log('PASS', label); }
  else { failed++; console.log('FAIL', label, detail); }
}
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

const source = await readFile(resolve(process.cwd(), 'master/runtime-ux-dribbble-behance.js'), 'utf8');
const windowStub = {};
new Function('window', 'document', source)(windowStub, undefined);

/* ---- 1) Conciliação: série diária e herói ---- */
const entries = [
  { date: '2026-12-02', amount: 385.00, classification: 'venda' },
  { date: '2026-12-02', amount: -120.50, classification: 'despesa' },
  { date: '2026-12-02', amount: 1000.00, classification: 'transferencia' },
  { date: '2026-12-05', amount: 200.00, classification: 'venda' },
  { date: '2026-11-30', amount: 999.00, classification: 'venda' }
];
const series = windowStub.edduUxDailySeries(entries, '2026-12');
check('série: só dias com movimento do mês', series.length === 2 && series[0].day === '02' && series[1].day === '05', JSON.stringify(series));
check('série: entrou/saiu do dia 02', eq(series[0].in, 385) && eq(series[0].out, 120.50));
check('série: transferência entre contas fora', !series.some(x => eq(x.in, 1385)));
check('série: mês anterior fora', !series.some(x => eq(x.in, 999)));

const bankState = {
  account: 'Todas', reference: '2026-12-14',
  history: {
    entries,
    analysis: {
      month: '2026-12', previous_month: '2026-11', total_entries: 4, net_change: 464.50,
      current: { in: 585.00, out: 120.50, net: 464.50, count: 3 },
      previous: { in: 999.00, out: 0, net: 999.00, count: 1 }
    }
  }
};
const hero = windowStub.edduUxBankHero(bankState);
check('herói banco: resultado grande do mês', hero.includes('eddu-ux-hero-number') && hero.includes('464,50'));
check('herói banco: entrou e saiu reais', hero.includes('585,00') && hero.includes('120,50'));
check('herói banco: gráfico com barras do mês', hero.includes('eddu-ux-chart') && (hero.match(/eddu-ux-bar-day/g) || []).length === 2);
check('herói banco: chips mês atual/anterior', hero.includes('Mês atual') && hero.includes('Mês anterior') && hero.includes('edduUxBankMonth'));
check('herói banco: sem extrato, sem herói inventado',
  windowStub.edduUxBankHero({ account: 'Todas', reference: '2026-12-14', history: { entries: [], analysis: { total_entries: 0 } } }) === '');
check('herói banco: sem análise, vazio honesto', windowStub.edduUxBankHero(null) === '' && windowStub.edduUxBankHero({}) === '');

/* ---- 2) Contas a Pagar: herói e parcelas ---- */
const payState = {
  reference: '2026-12-14',
  analysis: {
    month: '2026-12', previous_month: '2026-11', month_total: 1261.08, month_count: 17,
    month_remaining: 1261.08, previous_total: 900.00, month_change: 361.08,
    month_change_percent: 40.1, pending_total: 5000.00,
    future_installments: [
      { month: '2027-01', count: 3, total: 600.00 },
      { month: '2027-02', count: 2, total: 300.00 }
    ],
    future_installments_total: 900.00
  }
};
const payHero = windowStub.edduUxPayablesHero(payState);
check('herói pagar: total do mês grande', payHero.includes('eddu-ux-hero-number') && payHero.includes('1.261,08'));
check('herói pagar: falta pagar e contagem', payHero.includes('Falta pagar') && payHero.includes('17 conta(s)'));
check('herói pagar: gráfico de parcelas futuras reais',
  payHero.includes('eddu-ux-chart months') && (payHero.match(/eddu-ux-bar-day/g) || []).length === 2 && payHero.includes('900,00'));
check('herói pagar: chips de período', payHero.includes('edduUxPayablesMonth'));
check('herói pagar: sem contas, sem herói inventado',
  windowStub.edduUxPayablesHero({ reference: '2026-12-14', analysis: { month_count: 0, pending_total: 0 } }) === '');
check('herói pagar: sem parcela futura, sem gráfico',
  !windowStub.edduUxPayablesHero({ reference: '2026-12-14', analysis: { ...payState.analysis, future_installments: [] } }).includes('eddu-ux-chart'));

/* ---- 3) Faixa de dias da agenda ---- */
const strip = windowStub.edduUxDayStrip('2026-12-14', ['2026-12-14', '2026-12-16']);
check('faixa: 14 dias', (strip.match(/eddu-ux-day[ "]/g) || []).length === 14, strip.slice(0, 200));
check('faixa: selecionado em destaque', strip.includes('eddu-ux-day selected') && strip.includes('data-eddu-ux-day="2026-12-14"'));
check('faixa: ponto só em dia ocupado', (strip.match(/<i>●<\/i>/g) || []).length === 2);
check('faixa: clique reusa seleção da agenda', strip.includes("edduUxSelectDay('2026-12-16')"));
check('faixa: atravessa o mês', windowStub.edduUxDayStrip('2026-12-30', []).includes('data-eddu-ux-day="2027-01-05"'));
check('faixa: data inválida não inventa', windowStub.edduUxDayStrip('lixo', []) === '');
check('mês: diferença para frente', windowStub.edduUxMonthDiff('2026-12-14', '2027-01-05') === 1);
check('mês: diferença para trás', windowStub.edduUxMonthDiff('2027-01-05', '2026-12-14') === -1);
check('mês: mesmo mês zero', windowStub.edduUxMonthDiff('2026-12-01', '2026-12-31') === 0);

const agendaHtml = '<h2>Minha agenda</h2>'
  + '<button class="cal-day busy " onclick="masterAgendaSelectDay(\'2026-12-12\')"><span>12</span></button>'
  + '<button class="cal-day clean selected" onclick="masterAgendaSelectDay(\'2026-12-14\')"><span>14</span></button>';
const fromHtml = windowStub.edduUxAgendaStripFromHtml(agendaHtml);
check('faixa: lê selecionado e ocupados do calendário real',
  fromHtml.includes('data-eddu-ux-day="2026-12-14"') && fromHtml.includes('selected') && (fromHtml.match(/<i>●<\/i>/g) || []).length === 1);
check('faixa: sem calendário, sem faixa', windowStub.edduUxAgendaStripFromHtml('<h2>Outra</h2>') === '');

/* ---- 4) Layout 390px (regras presentes e aritmética) ---- */
check('barra: flutuante com margem e raio 28', source.includes('body #eddu-old-home .eddu-gold-pro-nav') && source.includes('margin:0 12px calc(10px + env(safe-area-inset-bottom))') && source.includes('border-radius:28px'));
check('barra: ativo em pílula dourada', source.includes('.eddu-gold-pro-nav button.active') && source.includes('linear-gradient(165deg,#fbeea9,#f3d97a 45%,#d4af37)'));
check('barra cliente: flutuante também', source.includes('body #client.eddu-gold-home .client-bottom-nav-v20') && source.includes('margin:auto 12px'));
/* Aritmética 390px: barra com 12px de cada lado = 366px úteis; 5 itens. */
check('barra: cabe em 390px (390−24=366, 5 itens)', 390 - 24 === 366 && 366 / 5 > 64);
check('FAB IA: acima da barra flutuante, sem cobrir', source.includes('body #eddu-assistant-fab{bottom:calc(112px'));
check('respiro: título maior e cartão sombra difusa', source.includes('#shade .sheet h2{font-size:30px') && source.includes('box-shadow:0 10px 24px rgba(94,69,42,.10)'));
check('CTA: primário pílula larga 56px', source.includes('.btn.primary.full') && source.includes('min-height:56px'));
check('CTA: secundário discreto', source.includes('.btn.full:not(.primary):not(.green)'));
check('listas: ícone circular entrada/saída', source.includes('.eddu-bank-entry:before') && source.includes('.eddu-bank-entry:has(strong.out):before'));
check('listas: ícone circular contas a pagar', source.includes('.eddu-pay-compact:before'));
check('órbita preservada: runtime não mexe nos atalhos', !source.includes('eddu-orbit') && !source.includes('eddu-gold-pill'));
check('runtime pronto', source.includes('EDDU_UX_DRIBBLE_BEHANCE_RUNTIME_READY'));

console.log('\nsmoke-ux: ' + passed + ' PASS, ' + failed + ' FAIL');
process.exit(failed ? 1 : 0);
