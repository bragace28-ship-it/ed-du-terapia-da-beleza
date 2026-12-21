// Smoke estoque/PWA/backup/horários (varredura 15/12/2026).
// Fixtures marcadas de teste; nenhum dado de produção, sem escrita no Neon.
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import vm from 'node:vm';
import { AGENDA_DEFAULTS } from '../functions/api/_lib/agenda-availability.js';

const source = await readFile(new URL('../master/runtime-estoque-pwa-backup.js', import.meta.url), 'utf8');
const sandbox = { console, setTimeout, clearTimeout };
sandbox.window = sandbox;
sandbox.navigator = { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile' };
sandbox.location = { protocol: 'https:', hostname: 'exemplo.test' };
sandbox.matchMedia = () => ({ matches: false });
sandbox.document = {
  readyState: 'complete',
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
  head: { appendChild() {} }, body: { appendChild() {} },
  addEventListener() {}
};
sandbox.window.views = {
  more: () => '<h2>Mais</h2>',
  settings: () => '<h2>Configurações</h2><div class="option" onclick="toast(\'Horários de atendimento\')"><span><b>Horários</b><small>Seg–Sáb · 09:00–18:00</small></span>›</div>',
  scheduleSettingsV9: () => '<h2>antigo 09:00–18:00</h2>'
};
sandbox.window.data = { products: [] };
sandbox.addEventListener = () => {};
vm.createContext(sandbox);
vm.runInContext(source, sandbox);

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };
const R = sandbox.EDDU_ESTOQUE_PWA_BACKUP;
ok(R, 'runtime expõe núcleo puro');
ok(sandbox.EDDU_ESTOQUE_PWA_BACKUP_RUNTIME_READY === true, 'marcador ready');

// --- Estoque: payload/contrato CRUD ---
const payload = R.buildProductPayload({
  name: ' Produto Teste ', sku: 'TST-1', description: 'fixture',
  sale_price: '49,90', cost_price: '20', stock: '3', minimum_stock: '2'
});
ok(payload.name === 'Produto Teste' && payload.sale_price === 49.9 && payload.stock === 3 && payload.minimum_stock === 2 && payload.active === true,
  'payload do produto normaliza vírgula e campos da entidade products');
ok(Object.keys(payload).every(k => ['name', 'sku', 'description', 'sale_price', 'cost_price', 'stock', 'minimum_stock', 'active'].includes(k)),
  'payload só usa colunas do allowlist products');
assert.throws(() => R.buildProductPayload({ name: ' ' }), /nome do produto/); n++;
assert.throws(() => R.buildProductPayload({ name: 'X', stock: '-1' }), /maior ou igual a zero/); n++;
assert.throws(() => R.buildProductPayload({ name: 'X', sale_price: 'abc' }), /maior ou igual a zero/); n++;
ok(source.includes("EDDU_NEON_API.insert('products'") && source.includes("EDDU_NEON_API.update('products'") &&
   source.includes("EDDU_NEON_API.get('products'"), 'CRUD usa a API Neon existente (insert/update/get products)');
ok(!source.includes("EDDU_NEON_API.delete('products'"), 'nunca apaga produto real: inativa (active=false)');
ok(source.includes('active: active') && source.includes('Inativar'), 'inativar/reativar presente');

// --- Estoque: alerta + vazio honesto + lista ---
ok(R.productAlert({ stock: 0, minimum_stock: 2, active: true }) === 'sem-estoque', 'alerta sem estoque');
ok(R.productAlert({ stock: 2, minimum_stock: 2, active: true }) === 'estoque-baixo', 'alerta no mínimo');
ok(R.productAlert({ stock: 5, minimum_stock: 2, active: true }) === null, 'sem alerta acima do mínimo');
ok(R.productAlert({ stock: 0, minimum_stock: 2, active: false }) === null, 'inativo não alerta');
const emptyHtml = R.productsStockHtml();
ok(emptyHtml.includes('Nenhum produto cadastrado ainda') && emptyHtml.includes('nenhum produto de exemplo'),
  'vazio honesto, sem produto fictício');
sandbox.window.data.products = [
  { id: 'teste-1', name: 'Produto Teste A', sale_price: 10, cost_price: 4, stock: 1, minimum_stock: 3, active: true },
  { id: 'teste-2', name: 'Produto Teste B', sale_price: 20, cost_price: 8, stock: 9, minimum_stock: 2, active: true }
];
const listHtml = R.productsStockHtml();
ok(listHtml.includes('Produto Teste A') && listHtml.includes('estoque baixo') && listHtml.includes('precisa de reposição'),
  'lista mostra produto e alerta de reposição');
ok(listHtml.includes('+1 entrada') && listHtml.includes('−1 saída') && listHtml.includes('Editar') && listHtml.includes('Inativar'),
  'ajuste rápido, editar e inativar na tela');

// --- Entradas no menu Mais/Configurações ---
const moreHtml = sandbox.window.views.more();
ok(moreHtml.includes("openSheet('productsStock')") && moreHtml.includes("openSheet('backupData')") && moreHtml.includes('Instalar app'),
  'Mais tem Produtos & Estoque, Backup e Instalar app');
ok(moreHtml.includes('em alerta de reposição'), 'Mais mostra contagem de alerta');
const settingsHtml = sandbox.window.views.settings();
ok(settingsHtml.includes('09:00–19:00') && !settingsHtml.includes('09:00–18:00'), 'Configurações corrige 09–18 para 09–19');
ok(settingsHtml.includes("openSheet('scheduleSettingsV9')"), 'Horários abre a tela real (não só toast)');
ok(settingsHtml.includes("openSheet('productsStock')") && settingsHtml.includes("openSheet('backupData')"),
  'Configurações tem estoque e backup');

// --- Horários: expediente real, sem divergir da agenda ---
ok(JSON.stringify(R.EXPEDIENTE.workingHours) === JSON.stringify(AGENDA_DEFAULTS.workingHours),
  'expediente da tela = AGENDA_DEFAULTS da agenda');
ok(R.EXPEDIENTE.restMinutes === AGENDA_DEFAULTS.restMinutes, 'descanso igual ao da agenda');
const scheduleHtml = sandbox.window.views.scheduleSettingsV9();
ok(scheduleHtml.includes('09:00–19:00') && scheduleHtml.includes('Domingo') && scheduleHtml.includes('Fechado') &&
   !scheduleHtml.includes('09:00–18:00'), 'tela de horários: seg–sáb 09–19, domingo fechado');
ok(scheduleHtml.includes('AGENDA_EXPEDIENTE_JSON') && scheduleHtml.includes('não é editável nesta tela'),
  'honesto sobre onde altera, sem fingir edição');

// --- PWA: manifest, ícones, SW seguro, botão ---
const manifest = JSON.parse(await readFile(new URL('../master/pwa/manifest.webmanifest', import.meta.url), 'utf8'));
ok(manifest.name === 'ED & DU | Terapia da Beleza' && manifest.short_name === 'ED & DU' &&
   manifest.display === 'standalone' && manifest.start_url === '/' && manifest.lang === 'pt-BR',
  'manifest identidade ED & DU standalone');
ok(manifest.icons.some(i => i.sizes === '192x192') && manifest.icons.some(i => i.sizes === '512x512') &&
   manifest.icons.some(i => i.purpose === 'maskable'), 'manifest ícones 192/512/maskable');
// Ícones em base64 texto (icons.json): snapshot-push só aceita UTF-8.
const iconsDoc = JSON.parse(await readFile(new URL('../master/pwa/icons.json', import.meta.url), 'utf8'));
for (const icon of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) {
  const bytes = Buffer.from(iconsDoc.icons[icon] || '', 'base64');
  ok(bytes.length > 1000, 'ícone existe: ' + icon);
  ok(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47, 'ícone é PNG: ' + icon);
}
const sw = await readFile(new URL('../master/pwa/sw.js', import.meta.url), 'utf8');
ok(sw.includes("indexOf('/api/')") && sw.includes("request.method !== 'GET'") && sw.includes('url.origin !== self.location.origin'),
  'SW nunca cacheia API, não-GET ou outra origem');
ok(sw.includes("request.mode === 'navigate'") && sw.includes('sem conexão') && sw.includes('nada foi perdido'),
  'SW navegação rede-primeiro + offline honesto');
ok(!/cache\.addAll\([^)]*index/.test(sw), 'SW não pré-cacheia a casca como se fosse dado');
ok(source.includes('beforeinstallprompt') && source.includes('deferredInstallPrompt') &&
   source.includes("navigator.serviceWorker.register('/sw.js'"), 'botão usa beforeinstallprompt e registra SW');
ok(R.installInstructions().includes('menu ⋮ do Chrome'), 'instrução manual Android quando sem prompt');
sandbox.navigator.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari';
ok(R.installInstructions().includes('Adicionar à Tela de Início'), 'instrução manual iPhone/Safari');
ok(R.installCardHtml().includes('data-eddu-install'), 'cartão Instalar app com botão');

// --- Backup: export + conferência, restauração honesta ---
ok(R.BACKUP_MODULES.some(m => m.entity === 'products') && R.BACKUP_MODULES.some(m => m.entity === 'clients') &&
   R.BACKUP_MODULES.some(m => m.entity === 'commands') && R.BACKUP_MODULES.length >= 20,
  'backup cobre módulos reais (clientes, comandas, produtos...)');
const backup = R.buildBackup({ clients: [{ id: 'teste' }], products: [] }, '2026-12-15T12:00:00.000Z');
ok(backup.kind === 'eddu-backup' && backup.counts.clients === 1 && backup.counts.products === 0 &&
   backup.exported_at === '2026-12-15T12:00:00.000Z', 'backup JSON com contagens e data');
const big = R.buildBackup({ clients: Array.from({ length: R.BACKUP_LIMIT }, () => ({})) });
ok(big.possibly_truncated.includes('clients'), 'backup avisa módulo no limite de registros');
const info = R.validateBackupFile(backup);
ok(info.counts.clients === 1, 'conferência de arquivo conta sem gravar');
assert.throws(() => R.validateBackupFile({ kind: 'outro', entities: {} }), /não é um backup/); n++;
assert.throws(() => R.validateBackupFile({ kind: 'eddu-backup', entities: { clients: 'x' } }), /módulo inválido/); n++;
const backupHtml = R.backupHtml();
ok(backupHtml.includes('Exportar backup (JSON)') && backupHtml.includes('A restauração não é feita por esta tela') &&
   backupHtml.includes('Neon') && backupHtml.includes('não grava nada'),
  'tela de backup: exporta, restauração via Neon/suporte, conferir não grava');
ok(source.includes('fetchAllPages') && source.includes('offset: offset'),
  'export busca dado real na hora, paginado (limit+offset), módulo a módulo');
ok(R.BACKUP_MODULES.length >= 30 &&
   ['appointment_services','receivable_installments','notifications','account_actions'].every(e => R.BACKUP_MODULES.some(m => m.entity === e)),
  'backup cobre todos os módulos da API genérica');
// Paginação: servidor com offset entrega tudo; sem offset, detecta e marca truncado
{
  const all = Array.from({ length: 7 }, (_, i) => ({ id: 'r' + i }));
  const paged = await R.fetchAllPages(async (limit, offset) => {
    const page = all.slice(offset, offset + limit);
    page.truncated = offset + limit < all.length;
    return page;
  }, 3);
  ok(paged.rows.length === 7 && paged.pages === 3 && paged.truncated === false,
    'paginação com offset traz todos os registros');
  const noOffset = await R.fetchAllPages(async (limit) => {
    const page = all.slice(0, limit);
    page.truncated = true;
    return page;
  }, 3);
  ok(noOffset.rows.length === 3 && noOffset.truncated === true,
    'servidor sem offset: sem duplicar, módulo marcado truncado');
  const backup2 = R.buildBackup({ clients: paged.rows }, null, { clients: { pages: 3, fetched: 7, truncated: false } });
  ok(backup2.version === 2 && backup2.possibly_truncated.length === 0 && backup2.pagination.clients.pages === 3,
    'backup v2 registra paginação por módulo');
}
ok(sw.includes('__EDDU_CACHE_VERSION__') && !sw.includes("'eddu-pwa-v1'"),
  'SW com marcador de versão de cache carimbado pelo build');
ok(source.includes("updateViaCache: 'none'"), 'registro do SW sem cache HTTP da casca');

console.log('SMOKE ESTOQUE/PWA/BACKUP/HORÁRIOS: PASS (' + n + ')');
