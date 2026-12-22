// Smoke — área da cliente gerada na ficha, pendente de ativação (22/12/2026).
// Sem convite: envio no app fica guardado e aparece quando ela vincular.
import { readFile } from 'node:fs/promises';
import { clientAppStatus, clientAppStatusLabel, claimPendingClientNotifications } from '../functions/api/_lib/client-app-area.js';

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log('ok -', name); } else { fail++; console.error('FALHOU -', name); } };
const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');

check('sem login = pending_activation', clientAppStatus(null) === 'pending_activation');
check('com login = active', clientAppStatus('u1') === 'active');
check('rótulo pendente claro', /pendente de ativação/.test(clientAppStatusLabel(null)));

// claim: SQL só entrega pendente daquela ficha
let captured = null;
const fakeSql = (strings, ...values) => { captured = { text: strings.join('?'), values }; return Promise.resolve([{ id: 'n1' }, { id: 'n2' }]); };
const claimed = await claimPendingClientNotifications(fakeSql, 'client-1', 'auth-1');
check('claim entrega guardados', claimed.claimed === 2);
check('claim só pendente da ficha', /user_id IS NULL/.test(captured.text) &&
  /pending_activation/.test(captured.text) && captured.values.includes('client-1') && captured.values.includes('auth-1'));
check('claim sem ids não grava', (await claimPendingClientNotifications(fakeSql, null, 'a')).claimed === 0);

const manual = await read('functions/api/manual-payments.js');
check('cobrança app grava pendente sem login', manual.includes("'pending_activation'") &&
  manual.includes('appDelivery') && !manual.includes('nada é entregue'));
check('cobrança não exige user_id para notificar', !/channels\.includes\('app'\)&&command\.client_user_id/.test(manual) &&
  !manual.includes("$14::boolean AND cl.user_id IS NOT NULL"));
const chains = await read('functions/api/_lib/automation-chains.js');
check('avisos automáticos guardam pendente', chains.includes('pending_activation') &&
  !chains.includes('cl.user_id IS NOT NULL\n      AND NOT EXISTS'));
const link = await read('functions/api/client/link.js');
const session = await read('functions/api/client/session.js');
const dashboard = await read('functions/api/client/dashboard.js');
check('ativação entrega guardados (link/session/dashboard)',
  [link, session, dashboard].every(s => s.includes('claimPendingClientNotifications')));
const pdv = await read('master/runtime-pdv-manual.js');
check('tela cobrança: guardado pendente, sem erro de não entregue',
  pdv.includes('pendente de ativação') && !pdv.includes('não foi entregue no app'));
const entity = await read('functions/api/data/[entity].js');
check('ficha expõe app_status', entity.includes('app_status') && entity.includes('decorateClient'));

console.log(`\nsmoke-area-cliente-pendente: ${pass}/${pass + fail} passaram`);
if (fail) process.exit(1);
