// Smoke auditoria de módulos (21/12/2026): indicações e cupons reais no
// Neon, sem mock/seed/armazenamento local; comanda valida cupom no
// servidor com consumo/estorno; estoque baixa na venda; backup
// paginado; PWA com cache versionado; OCR com CDN fixada; órfãos
// registrados. Fixtures marcadas de teste; nenhuma escrita no Neon.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const read = rel => readFile(new URL('../' + rel, import.meta.url), 'utf8');
let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };

const auditoria = await read('master/runtime-auditoria-modulos.js');
const commandOps = await read('master/runtime-command-operations.js');
const estoque = await read('master/runtime-estoque-pwa-backup.js');
const persistence = await read('master/runtime-neon-persistence.js');
const bridge = await read('master/neon-live-bridge.js');
const build = await read('scripts/build.mjs');
const masterCheck = await read('scripts/master-check.mjs');
const qa = await read('scripts/qa.mjs');
const sw = await read('master/pwa/sw.js');

/* --- Indicações/cupons: sem mock, sem local, sem seed, sem 340 --- */
ok(!auditoria.includes('localStorage') && !auditoria.includes('sessionStorage'),
  'runtime de indicações/cupons não usa armazenamento local');
ok(!/Mariana|Juliana Souza|REF-DEMO|Cliente elegível/.test(auditoria),
  'sem indicação de exemplo (Mariana/Juliana/demo)');
ok(!/points\s*[:=]\s*340|points\s*\|\|\s*340/.test(auditoria),
  'sem saldo fixo de pontos inventado (340 só na linha que o anula)');
ok(auditoria.includes("window.state.points === 340") && auditoria.includes('window.state.points = null'),
  'saldo fixo do master travado é anulado, nunca exibido');
ok(auditoria.includes("db.insert('gift_cards'") && auditoria.includes("db.insert('referrals'") &&
   auditoria.includes("db.get('referrals'") && auditoria.includes("db.update('referrals'"),
  'indicação grava/lê gift_cards + referrals pela API genérica do Neon');
ok(auditoria.includes("db.insert('loyalty_transactions'") &&
   auditoria.includes("db.insert('loyalty_accounts'") &&
   auditoria.includes('referral_id: referral.id'),
  'validação credita pontos em loyalty_accounts/transactions com trava por referral_id');
ok(auditoria.includes("db.insert('coupons'") && auditoria.includes("db.get('coupons'") &&
   auditoria.includes("db.update('coupons'"),
  'cupom grava/lê/inativa em coupons pela API genérica do Neon');
ok(auditoria.includes('role="alert"') && auditoria.includes('Não deu certo'),
  'erro de indicações/cupons é visível na tela');
ok(auditoria.includes('Nenhuma indicação pendente') && auditoria.includes('vazia de verdade no Neon') &&
   auditoria.includes('Nenhum cupom cadastrado ainda'),
  'estado vazio honesto em indicações e cupons');
ok(auditoria.includes('window.b12SendMass') && auditoria.includes('base estimada não existe mais'),
  'envio em massa para base estimada foi aposentado');
ok(persistence.includes('eddu_block12_referrals_v1') && persistence.includes("startsWith('eddu_block12_')"),
  'chaves locais do bloco legado de indicações são apagadas e escritas descartadas');
ok(build.includes("'master/runtime-auditoria-modulos.js'"),
  'runtime de auditoria entra no build (validação + injeção)');

/* --- Núcleo puro em VM --- */
const sandbox = { console, setTimeout, clearTimeout, crypto: globalThis.crypto };
sandbox.window = sandbox;
sandbox.navigator = { userAgent: 'Mozilla/5.0' };
sandbox.location = { protocol: 'https:', hostname: 'exemplo.test' };
sandbox.document = {
  getElementById: () => null,
  querySelector: () => null,
  addEventListener() {}
};
sandbox.window.views = {};
sandbox.window.data = { referrals: [], giftCards: [], coupons: [], clients: [], services: [] };
sandbox.window.state = { points: 340 };
sandbox.addEventListener = () => {};
vm.createContext(sandbox);
vm.runInContext(auditoria, sandbox);
const R = sandbox.EDDU_AUDITORIA_MODULOS;
ok(R && sandbox.EDDU_AUDITORIA_MODULOS_RUNTIME_READY === true, 'runtime expõe núcleo puro');
ok(sandbox.window.state.points === null, 'state.points 340 vira null na instalação');
ok(typeof sandbox.window.views.referralsPro === 'function' &&
   typeof sandbox.window.views.clientReferral === 'function' &&
   typeof sandbox.window.views.coupons === 'function',
  'views referralsPro/clientReferral/coupons substituídas');

const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
const SERVICE_ID = '22222222-2222-4222-8222-222222222222';
const referral = R.buildReferralPayload({
  referrer_client_id: CLIENT_ID, referred_name: ' Pessoa Teste ',
  referred_phone: '(11) 99999-1234', gift_card_id: SERVICE_ID
});
ok(referral.referrer_client_id === CLIENT_ID && referral.referred_name === 'Pessoa Teste' &&
   referral.status === 'Pendente' && referral.points_awarded === 0,
  'payload de indicação só com colunas de referrals');
assert.throws(() => R.buildReferralPayload({ referred_name: '', referred_phone: '11999991234' }), /nome da pessoa indicada/); n++;
assert.throws(() => R.buildReferralPayload({ referred_name: 'X', referred_phone: '123' }), /WhatsApp/); n++;
const gift = R.buildGiftCardPayload({ code: 'eddu-corte-ind-abc123', gift: 'corte', referred_name: 'Pessoa Teste' });
ok(gift.code === 'EDDU-CORTE-IND-ABC123' && gift.status === 'Disponível' && gift.metadata.source === 'referral',
  'payload de gift card com código e origem referral');

const coupon = R.buildCouponPayload({ code: 'eddu-abc123', type: 'percent', value: '20', usage_limit: '1' });
ok(coupon.code === 'EDDU-ABC123' && coupon.value === 20 && coupon.active === true &&
   coupon.usage_count === 0 && Array.isArray(coupon.metadata.consumptions),
  'payload de cupom percentual com ledger de consumo vazio');
assert.throws(() => R.buildCouponPayload({ code: 'X', type: 'percent', value: '0' }), /entre 1% e 100%/); n++;
assert.throws(() => R.buildCouponPayload({ code: 'X', type: 'service', value: '' }), /serviço do benefício/); n++;
const serviceCoupon = R.buildCouponPayload({ code: 'EDDU-SVC123', type: 'service', value: '', service_id: SERVICE_ID, service_name: 'Corte Teste' });
ok(serviceCoupon.service_id === SERVICE_ID && serviceCoupon.value === 0, 'cupom de serviço vinculado ao cadastro real');

const now = new Date('2026-12-21T12:00:00Z');
ok(R.couponStatus({ active: true, usage_count: 0, usage_limit: 1 }, now) === 'disponível', 'cupom ativo disponível');
ok(R.couponStatus({ active: false }, now) === 'inativo', 'cupom inativo');
ok(R.couponStatus({ active: true, expires_at: '2026-12-20T00:00:00Z' }, now) === 'expirado', 'cupom expirado');
ok(R.couponStatus({ active: true, usage_count: 1, usage_limit: 1 }, now) === 'esgotado', 'cupom esgotado');
const items = [{ service_id: SERVICE_ID, quantity: 1, unit_price: 150, total: 150 }];
ok(R.discountForCoupon({ type: 'percent', value: 10 }, items) === 15, 'desconto percentual');
ok(R.discountForCoupon({ type: 'fixed', value: 200 }, items) === 150, 'desconto fixo limitado ao subtotal');
ok(R.discountForCoupon(serviceCoupon, items) === 150, 'cupom de serviço desconta o serviço da comanda');
ok(R.discountForCoupon(serviceCoupon, [{ service_id: CLIENT_ID, total: 150 }]) === 0,
  'cupom de serviço não desconta outro serviço');
assert.throws(() => R.validateCouponRow(null, items, now), /inexistente no Neon/); n++;
assert.throws(() => R.validateCouponRow({ active: true, usage_count: 1, usage_limit: 1 }, items, now), /esgotado/); n++;

const emptyReferrals = R.referralsHtml();
ok(emptyReferrals.includes('Nenhuma indicação pendente') && !emptyReferrals.includes('Mariana'),
  'tela de indicações vazia e honesta');
const emptyCoupons = R.couponsHtml();
ok(emptyCoupons.includes('Nenhum cupom cadastrado ainda') && emptyCoupons.includes('Gerar cupom no Neon'),
  'tela de cupons vazia e honesta');
const clientHtml = R.clientReferralHtml();
ok(clientHtml.includes('Enviar indicação ao salão pelo WhatsApp') &&
   clientHtml.includes('Nada é gravado automaticamente'),
  'cliente indica via WhatsApp ao salão, sem fingir gravação');

/* --- Comanda: validação no servidor, consumo/estorno, estoque --- */
ok(commandOps.includes('freshCoupon') && commandOps.includes("db.get('coupons'"),
  'aplicar cupom relê coupons do Neon (validação no servidor, não no cache)');
ok(commandOps.includes('assertCouponUsable') && commandOps.includes('vinculado a outra cliente') &&
   commandOps.includes("'service'"),
  'validação cobre ativo/vigência/limite/serviço/cliente vinculada');
ok(commandOps.includes('consumeCoupon') && commandOps.includes('refundCoupon') &&
   commandOps.includes('consumptions:'),
  'consumo e estorno de cupom com ledger por comanda');
ok(!commandOps.includes('coupon usage counter update failed'),
  'falha de consumo de cupom não é mais engolida em silêncio');
ok(commandOps.includes('postErrors') && commandOps.includes('Comanda gravada no Neon, mas:'),
  'erro pós-gravação (cupom/estoque) é visível na tela');
ok(commandOps.includes('adjustStockForSale') && commandOps.includes('Estoque insuficiente') &&
   commandOps.includes("db.update('products'"),
  'baixa de estoque na venda com trava de estoque insuficiente');
ok(commandOps.includes('já está cancelada/estornada'),
  'cancelar de novo não estorna cupom/estoque duas vezes');

/* --- Backup paginado + módulos --- */
ok(estoque.includes('fetchAllPages') && estoque.includes('offset: offset') &&
   estoque.includes('truncated'),
  'backup pagina (limit+offset) e marca módulo truncado');
ok(bridge.includes("url.searchParams.set('offset'"),
  'bridge repassa offset para a API genérica');
for (const entity of ['appointment_services', 'receivable_installments', 'notifications', 'account_actions']) {
  ok(estoque.includes("entity: '" + entity + "'"), 'backup inclui módulo ' + entity);
}

/* --- PWA cache versionado --- */
ok(sw.includes('__EDDU_CACHE_VERSION__') && !sw.includes("'eddu-pwa-v1'"),
  'SW sem cache genérico fixo: marcador de versão presente');
ok(build.includes('pwaCacheVersion') && build.includes("replaceAll('__EDDU_CACHE_VERSION__'") &&
   build.includes('pwaCache'),
  'build carimba o cache do PWA com o hash do artefato e registra em version.json');
ok(estoque.includes("updateViaCache: 'none'"), 'registro do SW força checagem de atualização');

/* --- OCR CDN fixada --- */
for (const rel of ['master/runtime-invoice-ocr.js', 'master/runtime-bank-reconciliation.js', 'master/runtime-ia-voz-acoes.js']) {
  const src = await read(rel);
  ok(src.includes('pdfjs-dist@4.10.38/') && src.includes('tesseract.js@6.0.1/') &&
     !src.includes('pdfjs-dist@4/') && !src.includes('tesseract.js@6/'),
    'CDN OCR com versão exata em ' + rel);
}

/* --- Gates + órfãos --- */
ok(masterCheck.includes('smoke-conceito-completo.mjs') && masterCheck.includes('smoke-auditoria-modulos.mjs'),
  'master-check roda smoke do conceito e da auditoria');
ok(qa.includes('smoke-conceito-completo.mjs') && qa.includes('smoke-auditoria-modulos.mjs'),
  'qa roda smoke do conceito e da auditoria');
ok(masterCheck.includes('ORPHAN_RUNTIMES.json') && masterCheck.includes('ORPHAN CHECK'),
  'master-check falha com runtime órfão sem registro');
const registry = JSON.parse(await read('master/ORPHAN_RUNTIMES.json'));
ok(Array.isArray(registry.orphans) && registry.orphans.length >= 7 &&
   registry.orphans.every(o => o.file && o.reason),
  'órfãos registrados com motivo');
for (const orphan of registry.orphans) {
  const runtimeBlock = build.match(/const runtimeFiles=\[([\s\S]*?)\];/)[1];
  ok(!runtimeBlock.includes("'" + orphan.file + "'"), 'órfão fora do build: ' + orphan.file);
}

console.log('SMOKE AUDITORIA MÓDULOS: PASS (' + n + ')');
