// Smoke test da varredura restante (botões 3D dourados + limpeza de dados
// fictícios). Executa master/runtime-varredura-86.js num sandbox com
// fixtures SINTÉTICAS marcadas como teste — nenhum dado de produção.
// Uso: node scripts/smoke-varredura.mjs
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import vm from 'node:vm';

const root = process.cwd();
const source = await readFile(resolve(root, 'master/runtime-varredura-86.js'), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok) => {
  if (ok) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('  FALHOU  ' + label); }
};

function makeSandbox() {
  const styles = [];
  const sandbox = {
    console, setTimeout, Intl, Date, JSON, Number, String, Array, Object, Math,
    localStorage: { getItem: () => null, setItem: () => {} },
    document: {
      head: { appendChild: el => styles.push(el) },
      createElement: () => ({ id: '', textContent: '' }),
      getElementById: id => styles.find(s => s.id === id) || null,
      addEventListener: () => {},
    },
  };
  sandbox.window = sandbox;
  sandbox.window.views = {
    // Fixture de teste: simula a view antiga da nova cobrança com nomes fixos.
    newReceivable33: () => '<select id="frclient"><option>Nome Fixo Teste</option></select><input id="frdue" type="date"><input id="frsaleDate" type="date">',
  };
  sandbox.window.data = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { sandbox, styles };
}

// ---------- CSS dos botões dourados ----------
{
  const { sandbox, styles } = makeSandbox();
  check('runtime marca READY', sandbox.window.EDDU_VARREDURA_86_READY === true);
  const css = styles.map(s => s.textContent).join('\n');
  check('CSS injetado uma vez', styles.length === 1 && styles[0].id === 'eddu-varredura-botoes-css');
  check('.btn dourado 3D', css.includes('.btn{border:1px solid #f7e08a') && css.includes('0 4px 0 #7a5f12'));
  check('.btn.primary dourado', css.includes('.btn.primary{border:1px solid #f7e08a'));
  check('.btn.green segue verde (WhatsApp)', css.includes('.btn.green{border:1px solid #1da851') && css.includes('#25d366'));
  check('fab vai ao topo com folha aberta', css.includes('body.sheet-open #eddu-home-fab{top:14px;bottom:auto}'));
  check('fab flutua acima da barra inferior', css.includes('#eddu-home-fab{bottom:max(18px'));
  check('× da folha dourado', css.includes('.close{border:1px solid #f7e08a'));
  check('setas do calendário douradas', css.includes('.cal-head button{border:1px solid #f7e08a'));
  check('Contas a Pagar: Adicionar dourado', css.includes('.eddu-pay-dashboard .eddu-pay-add{border:1px solid #f7e08a'));
  check('Contas a Pagar: cancelar/perigo segue vermelho', css.includes('button.danger{background:#fff0ed;color:#a32f2f'));
  check('atalhos do cliente com relevo e flutuação', css.includes('edduVarreduraFloat') && css.includes('.shortcut-v11{box-shadow:'));
  check('reduced-motion desliga a flutuação', css.includes('prefers-reduced-motion'));
  check('sem largura fixa que estoure 390px', !/width:\s*[4-9]\d\dpx/.test(css));
}

// ---------- Pagamentos / comprovante (fixtures de teste) ----------
{
  const { sandbox } = makeSandbox();
  const w = sandbox.window;
  w.__EDDU_CLIENT_DATA = {
    client: { id: 'cli-teste', name: 'Cliente Teste Smoke' },
    commands: [
      { id: 'cmd-teste-0001', status: 'paid', total: 200, discount: 20, created_at: '2026-12-01T10:00:00Z', items: [{ description: 'Serviço Teste', quantity: 2, total: 220 }] },
      { id: 'cmd-teste-0002', status: 'payment_pending', total: 90, discount: 0, created_at: '2026-12-10T10:00:00Z', items: [{ description: 'Outro Teste', quantity: 1, total: 90 }] },
    ],
    loyaltyPoints: 1250,
  };
  const pay = w.views.payments();
  check('Pagamentos lista histórico real (2 comandas)', pay.includes('Histórico de comandas') && pay.includes('Serviço Teste × 2') && pay.includes('Outro Teste × 1'));
  check('Pagamentos mostra status Paga/Aguardando', pay.includes('Paga') && pay.includes('Aguardando pagamento'));
  check('Pagamentos sem dado fictício', !/TESTE-EDDU|Mariana|Limpeza de Pele/.test(pay));
  w.__EDDU_CLIENT_RECEIPT_ID = 'cmd-teste-0001';
  const rec = w.views.receipt();
  check('Comprovante da comanda selecionada', rec.includes('cmd-test') && rec.includes('Cliente Teste Smoke') && rec.includes('Paga'));
  check('Comprovante sem TESTE-EDDU-001', !rec.includes('TESTE-EDDU-001'));

  w.__EDDU_CLIENT_DATA = { client: { id: 'cli-teste', name: 'Cliente Teste Smoke' }, commands: [], loyaltyPoints: 0 };
  check('Pagamentos vazio honesto', w.views.payments().includes('Nenhuma comanda registrada'));
  check('Comprovante vazio honesto', w.views.receipt().includes('Nenhuma comanda para exibir comprovante'));
  w.__EDDU_CLIENT_DATA = null;
  check('Pagamentos carregando (sem inventar)', w.views.payments().includes('Carregando suas comandas'));
}

// ---------- Termo ----------
{
  const { sandbox } = makeSandbox();
  const w = sandbox.window;
  w.__EDDU_CLIENT_DATA = { client: { id: 'cli-teste', name: 'Cliente Teste Smoke' }, commands: [] };
  w.data = { terms: [] };
  const empty = w.views.termClient();
  check('Termo vazio honesto', empty.includes('Nenhum termo registrado para Cliente Teste Smoke'));
  check('Termo sem Mariana/assinado fictício', !empty.includes('Mariana') && !empty.includes('ASSINADO'));
  w.data = { terms: [{ client_id: 'cli-teste', status: 'Assinado', signed_at: '2026-12-05T12:00:00Z', sent_at: '2026-12-05T11:00:00Z' }] };
  const signed = w.views.termClient();
  check('Termo real assinado aparece', signed.includes('✓ ASSINADO') && signed.includes('Assinado em'));
}

// ---------- Fidelidade ----------
{
  const { sandbox } = makeSandbox();
  const w = sandbox.window;
  w.__EDDU_CLIENT_DATA = { client: { id: 'cli-teste', name: 'Cliente Teste Smoke' }, commands: [], loyaltyPoints: 1250 };
  const loy = w.views.loyalty();
  check('Fidelidade pontos reais 1.250', loy.includes('1.250 pontos'));
  check('Fidelidade sem botão de teste', !loy.includes('simular') && !loy.includes('🧪'));
  check('Fidelidade meta 1.000 = R$ 100', loy.includes('1.000 pontos = R$ 100,00 de desconto'));
  check('Fidelidade resgate no salão acima de 1.000', loy.includes('Solicitar resgate no salão'));
  w.__EDDU_CLIENT_DATA = null;
  const loading = w.views.loyalty();
  check('Fidelidade sem dado mostra — (nunca 340)', loading.includes('<b>—</b>') && !loading.includes('340'));
}

// ---------- Notificações do profissional ----------
{
  const { sandbox } = makeSandbox();
  const w = sandbox.window;
  w.data = { notifications: [] };
  check('Notificações vazio honesto', w.views.notifications().includes('Nenhuma notificação registrada'));
  w.data = { notifications: [{ title: 'Aviso Teste Smoke', type: 'payment_divergence', message: 'Divergência de teste', created_at: '2026-12-13T10:00:00Z', read_at: null }] };
  const n = w.views.notifications();
  check('Notificações lista aviso real', n.includes('Aviso Teste Smoke') && n.includes('Divergência de teste'));
  check('Notificações nunca renderiza undefined', !n.includes('undefined'));
}

// ---------- Desempenho com faturamento do Neon ----------
{
  const { sandbox } = makeSandbox();
  const w = sandbox.window;
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const month = now.getFullYear() + '-' + pad(now.getMonth() + 1);
  w.data = {
    appointments: [{ starts_at: now.toISOString(), client_id: 'cli-teste' }],
    financialTransactions: [
      { direction: 'in', status: 'paid', amount: 1000, paid_at: month + '-05' },
      { direction: 'in', status: 'pending', amount: 500, paid_at: month + '-06' },
      { direction: 'out', status: 'paid', amount: 300, paid_at: month + '-07' },
      { direction: 'in', status: 'paid', amount: 9999, paid_at: '2020-01-05' },
    ],
    commands: [],
  };
  const perf = w.views.performance();
  check('Desempenho faturamento do mês = R$ 1.000,00', perf.includes('R$ 1.000,00') || perf.includes('R$\u00a01.000,00'));
  check('Desempenho atendimentos hoje = 1', perf.includes('<b>1</b><small>Atendimentos hoje</small>'));
  check('Desempenho avaliação honesta —', perf.includes('<b>—</b><small>Avaliação Google Places</small>'));
  w.data = { appointments: [], financialTransactions: [], commands: [{ status: 'paid', total: 250, created_at: month + '-10T10:00:00Z' }] };
  check('Desempenho fallback comandas pagas R$ 250,00', w.views.performance().includes('250,00'));
}

// ---------- Nova cobrança com clientes reais ----------
{
  const { sandbox } = makeSandbox();
  const w = sandbox.window;
  w.data = { clients: [{ name: 'Cliente Real Teste A' }, { name: 'Cliente Real Teste B' }] };
  const html = w.views.newReceivable33();
  check('Nova cobrança lista clientes reais', html.includes('Cliente Real Teste A') && html.includes('Cliente Real Teste B'));
  check('Nova cobrança sem nome fixo da fixture antiga', !html.includes('Nome Fixo Teste'));
  w.data = { clients: [] };
  check('Nova cobrança sem cliente: opção honesta', w.views.newReceivable33().includes('Nenhum cliente cadastrado no Neon'));
}

// ---------- Fonte sem dados fictícios ----------
for (const fake of ['TESTE-EDDU-001', 'Mariana', 'Juliana', 'Camila', 'Fernanda', 'Paula', 'simular 1.850', 'state.points'])
  check('fonte sem "' + fake + '"', !source.includes(fake));

console.log('\nSmoke varredura: ' + pass + '/' + (pass + fail) + (fail ? ' — FALHOU' : ' PASS'));
process.exit(fail ? 1 : 0);
