// Smoke — comanda com serviço personalizado sem vínculo (22/12/2026, Yve).
// Causa: command_items_check exigia service_id NOT NULL; item personalizado
// (nome+preço) violava e a comanda inteira não salvava.
import { readFile } from 'node:fs/promises';

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log('ok -', name); } else { fail++; console.error('FALHOU -', name); } };
const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');

const commands = await read('functions/api/commands.js');
check('ensure da constraint existe e é idempotente', commands.includes('ensureCustomServiceItem') &&
  commands.includes("conname='command_items_check'") &&
  /service_id IS NOT NULL/.test(commands));
check('nova constraint: serviço personalizado sem vínculo passa',
  commands.includes("item_type = 'service' AND product_id IS NULL"));
check('nova constraint: produto continua exigindo product_id',
  commands.includes("item_type = 'product' AND product_id IS NOT NULL AND service_id IS NULL"));
check('ensure cria coluna size se faltar', commands.includes('ADD COLUMN IF NOT EXISTS size text'));
check('ensure roda antes de gravar a comanda', commands.indexOf('await ensureCustomServiceItem(sql)') >
  commands.indexOf('const body=await request.json()') &&
  commands.indexOf('await ensureCustomServiceItem(sql)') < commands.indexOf("request.method==='POST'"));
check('validação: produto sem cadastro vira erro amigável',
  commands.includes('Produto da comanda precisa ser do cadastro'));
check('validação: serviço personalizado (sem service_id) não é barrado',
  !/item_type==='service'&&!x\.service_id/.test(commands));
check('item de catálogo continua gravando service_id',
  commands.includes('service_id:x.service_id||null'));

const migration = await read('db/006_command_items_custom_service.sql');
check('migração registrada com a mesma constraint',
  migration.includes('command_items_check') && migration.includes("item_type = 'service' AND product_id IS NULL"));

const front = await read('master/runtime-command-operations.js');
check('tamanho base/longo com preços do cadastro', front.includes('edduCommandSize') &&
  front.includes('price_long') && front.includes('Tamanho do cabelo'));
check('longo sem preço no cadastro fica desabilitado', front.includes('sem preço longo no cadastro'));
check('valor do item editável recalcula total', front.includes('edduCommandItemPrice') &&
  front.includes('toque no valor p/ ajustar'));
check('preço praticado vai no payload sem tocar cadastro', front.includes('size:item.size||null') &&
  commands.includes("size:['base','longo'].includes(x.size)?x.size:null"));
check('API grava size nos itens (POST e PATCH)', (commands.match(/x\.size,x\.description/g) || []).length === 2);

console.log(`smoke-comanda-item-personalizado: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
