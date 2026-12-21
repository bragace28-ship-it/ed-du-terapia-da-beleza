// Smoke — automação máxima em cadeia A→B→C (21/12/2026).
// Lógica pura + SQL capturado com sql falso (sem banco/rede) + contrato de
// fonte dos ganchos. Prova idempotência pelas guardas no SQL gerado.
// Uso: node scripts/smoke-automacao-cadeia.mjs
import { readFile } from 'node:fs/promises';
import {
  pointsForAmount, pointsRate, isLowStock, draftCommandItems, runChainSafely,
  ensureDraftCommand, onAppointmentApproved, onAppointmentRejected,
  onAppointmentCompleted, creditLoyaltyForPaidCommand, onCommandPaid,
  lowStockAlerts, onDocumentSaved
} from '../functions/api/_lib/automation-chains.js';

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log('ok -', name); } else { fail++; console.error('FALHOU -', name); } };

/* sql falso: registra o texto da consulta e devolve filas enfileiradas. */
function fakeSql(queue = []) {
  const calls = [];
  const sql = (strings, ...values) => {
    calls.push({ text: strings.join('?'), values });
    return Promise.resolve(queue.length ? queue.shift() : []);
  };
  sql.calls = calls;
  return sql;
}
const allText = sql => sql.calls.map(c => c.text).join('\n');

/* ---------- lógica pura ---------- */
check('pontos: 1/R$ inteiro, sem fracionário', pointsForAmount(199.9) === 199 && pointsForAmount(0.99) === 0 && pointsForAmount(-5) === 0 && pointsForAmount('x') === 0);
check('pontos: taxa configurável, inválida cai no padrão', pointsForAmount(100, 2) === 200 && pointsRate({ LOYALTY_POINTS_PER_BRL: '0.5' }) === 0.5 && pointsRate({ LOYALTY_POINTS_PER_BRL: 'abc' }) === 1 && pointsRate({}) === 1);
check('estoque baixo só com mínimo definido', isLowStock({ stock: 2, minimum_stock: 3 }) && isLowStock({ stock: 3, minimum_stock: 3 }) && !isLowStock({ stock: 4, minimum_stock: 3 }) && !isLowStock({ stock: 0, minimum_stock: 0 }));
const draft = draftCommandItems([
  { service_id: 's1', name: 'Mechas', price: 499.9 },
  { service_id: 's2', name: 'Sem preço', price: 0 },
  { service_id: 's3', name: 'Corte', price_base: 120 }
]);
check('rascunho: serviço sem preço fora, total só do real', draft.items.length === 2 && draft.total === 619.9);

/* ---------- cadeia 1: aprovação → comanda rascunho + aviso ---------- */
{
  const sql = fakeSql([
    [{ client_id: 'c1' }],
    [{ command_id: 'cmd1', total: '619.90', items: 2, has_command: true }],
    [{ id: 'n1' }]
  ]);
  const out = await onAppointmentApproved(sql, 'a1');
  const text = allText(sql);
  check('aprovação cria rascunho com itens dos serviços', out.draft_command.created && out.draft_command.items === 2 && /INSERT INTO public\.commands/.test(text) && /INSERT INTO public\.command_items/.test(text) && /appointment_services/.test(text));
  check('rascunho idempotente: trava + NOT EXISTS comanda do agendamento', /pg_advisory_xact_lock/.test(text) && /NOT EXISTS \(SELECT 1 FROM public\.commands c WHERE c\.appointment_id/.test(text));
  check('rascunho nasce open (Carlos confere antes de cobrar)', /'open'/.test(text));
  check('cliente avisada uma vez (dedupe_key)', out.client_notified === 1 && /dedupe_key/.test(text) && sql.calls.some(c => c.values.some(v => String(v).includes('appointment_confirmed:a1'))));
}
{
  const sql = fakeSql([[{ client_id: 'c1' }], [{ id: 'n1' }]]);
  const out = await onAppointmentRejected(sql, 'a1');
  check('recusa avisa a cliente uma vez', out.client_notified === 1 && sql.calls.some(c => c.values.some(v => String(v).includes('appointment_rejected:a1'))));
}

/* ---------- cadeia 2: conclusão → rascunho garantido + equipe ---------- */
{
  const sql = fakeSql([
    [{ command_id: null, total: null, items: 0, has_command: true }],
    [{ id: 'n1' }, { id: 'n2' }]
  ]);
  const out = await onAppointmentCompleted(sql, 'a1');
  check('conclusão não duplica comanda existente e avisa equipe', !out.draft_command.created && out.draft_command.already_existed && out.admins_notified === 2);
}

/* ---------- cadeia 3: comanda paga → pontos/conclusão/estoque/aviso ---------- */
{
  const sql = fakeSql([[{ points: 619, credited: 1, balance: 819 }]]);
  const out = await creditLoyaltyForPaidCommand(sql, 'cmd1', {});
  const text = allText(sql);
  check('pontos creditados com saldo e espelho na cliente', out.credited && out.points === 619 && out.balance === 819 && /loyalty_transactions/.test(text) && /loyalty_points/.test(text));
  check('pontos idempotentes: marcador command_paid + só comanda paid', /command_paid:/.test(text) && /NOT EXISTS \(SELECT 1 FROM public\.loyalty_transactions/.test(text) && /status = 'paid'/.test(text));
}
{
  const sql = fakeSql([
    [{ points: 619, credited: 1, balance: 819 }],   // pontos
    [{ id: 'a1' }],                                 // conclui atendimento
    [{ id: 'p1', name: 'Máscara', stock: 1, minimum_stock: 3 }], // estoque baixo
    [{ id: 'n1' }],                                 // alerta equipe
    [{ client_id: 'c1' }],                          // lê cliente
    [{ id: 'n2' }]                                  // aviso cliente
  ]);
  const out = await onCommandPaid(sql, 'cmd1', {});
  const text = allText(sql);
  check('pago → pontos + atendimento concluído + alerta estoque + aviso cliente',
    out.loyalty.credited && out.appointment.completed === 1 &&
    out.stock.low_stock_products === 1 && out.stock.admins_notified === 1 &&
    out.client_notified === 1);
  check('conclusão só de confirmado/em andamento (não ressuscita cancelado)',
    /status IN \('confirmed', 'rescheduled', 'in_progress'\)/.test(text));
  check('alerta estoque não repete sem leitura (unreadOnly)', /read_at IS NULL/.test(text));
}
{
  const sql = fakeSql([[{ id: 'p1', name: 'Óleo', stock: 0, minimum_stock: 2 }], [{ id: 'n1' }]]);
  const out = await lowStockAlerts(sql, { productId: 'p1' });
  check('ajuste manual de estoque no mínimo alerta equipe', out.low_stock_products === 1 && out.admins_notified === 1);
}

/* ---------- cadeia 4: guia/análise salvos → aviso sem conteúdo privado ---------- */
{
  const sql = fakeSql([[{ id: 'n1' }]]);
  const out = await onDocumentSaved(sql, { clientId: 'c1', kind: 'home_care_guide', documentId: 'd1' });
  check('guia salvo avisa cliente uma vez', out.client_notified === 1 &&
    sql.calls.some(c => c.values.some(v => String(v).includes('document_saved:home_care_guide:d1'))));
  check('aviso sem conteúdo clínico/privado', !/private|fórmula|formula/i.test(allText(sql) + JSON.stringify(sql.calls.map(c => c.values))));
}

/* ---------- cadeia nunca derruba o fluxo confirmado ---------- */
{
  const out = await runChainSafely('teste', async () => { throw new Error('banco fora'); });
  check('falha de cadeia vira resultado visível, não exceção', out.ok === false && /banco fora/.test(out.error));
}

/* ---------- contrato de fonte: ganchos nos fluxos reais ---------- */
const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');
const [reservations, approvals, manual, settlement, entity, bridge] = await Promise.all([
  read('functions/api/_lib/agenda-reservations.js'),
  read('functions/api/agenda-approvals.js'),
  read('functions/api/manual-payments.js'),
  read('functions/api/_lib/payment-settlement.js'),
  read('functions/api/data/[entity].js'),
  read('master/neon-live-bridge.js')
]);
check('aprovação/recusa chamam a cadeia depois da decisão do Carlos',
  /onAppointmentApproved\(sql, appointmentId\)/.test(reservations) &&
  /onAppointmentRejected\(sql, appointmentId\)/.test(reservations));
check('fila mostra comanda rascunho criada na mensagem', /Comanda rascunho criada/.test(approvals));
check('pagamento manual confirmado dispara cadeia da comanda paga',
  /commands_paid\)>0&&payment\.command_id/.test(manual) && /onCommandPaid\(sql,payment\.command_id,env\)/.test(manual));
check('gateway liquidado dispara cadeia; divergência NÃO credita (effectivePaid)',
  /effectivePaid&&Number\(summary\.commands_paid\)>0/.test(settlement) && /onCommandPaid\(sql,row\.id,env\)/.test(settlement));
check('dedupe da divergência corrigido ($8/$9 = paymentId/valor)',
  /metadata->>'paymentId'=\$8 AND f\.metadata->>'paidAmount'=\$9/.test(settlement));
check('documento/análise salvos e conclusão/estoque via PATCH disparam cadeia',
  /onDocumentSaved/.test(entity) && /onAppointmentCompleted/.test(entity) && /lowStockAlerts/.test(entity));
check('confirmações preservadas: PATCH não baixa comanda/pagamento',
  /USE_PAYMENT_FLOW/.test(entity));
check('sync entre telas: 3 min, visível, sem atropelar digitação',
  /AUTO_SYNC_MS = 3 \* 60 \* 1000/.test(bridge) && /document\.hidden/.test(bridge) &&
  /INPUT\|TEXTAREA\|SELECT/.test(bridge) && /visibilitychange/.test(bridge));

console.log(`\n${pass} ok, ${fail} falhou`);
process.exit(fail ? 1 : 0);
