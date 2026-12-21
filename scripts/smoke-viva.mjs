/* Smoke da camada visual viva (21/12/2026): foto/avatar da cliente,
   arte 3D por categoria, FAB da assistente sem sobreposição e lótus
   metálica. Sem DOM real: builders puros + registro no build/check. */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../master/runtime-viva.js', import.meta.url), 'utf8');
const window = { data: {}, addEventListener() {} };
const document = { createElement: () => ({ style: {} }), head: null, addEventListener() {} };
new Function('window', 'document', 'setTimeout', 'setInterval', 'MutationObserver', src)(
  window, document, setTimeout, setInterval, undefined);
const V = window.EDDU_VIVA;
let n = 0;
const ok = (cond, msg) => { assert(cond, msg); n++; };

ok(window.EDDU_VIVA_READY === true && V, 'runtime viva registrado');

/* 1) foto real dos campos existentes; sem foto, iniciais 3D */
ok(V.photoRefOf({ photo_url: 'https://exemplo.com/a.jpg' }) === 'https://exemplo.com/a.jpg', 'photo_url https');
ok(V.photoRefOf({ avatar_url: 'drive:abc123' }) === 'drive:abc123', 'avatar_url drive');
ok(V.photoRefOf({ profile_photo_url: 'http://inseguro/a.jpg' }) === '', 'http não vira foto');
ok(V.photoRefOf({ photo: 'javascript:alert(1)' }) === '', 'ref perigosa recusada');
ok(V.photoRefOf(null) === '' && V.photoRefOf({}) === '', 'sem foto = vazio honesto');
const withPhoto = V.avatarHtml({ name: 'Ana Souza', photo_url: 'https://exemplo.com/a.jpg' });
ok(withPhoto.includes('<img src="https://exemplo.com/a.jpg"') && withPhoto.includes('data-viva-avatar'), 'avatar com foto real');
const drivePhoto = V.avatarHtml({ name: 'Ana Souza', avatar_url: 'drive:xyz' });
ok(drivePhoto.includes('data-eddu-photo="drive:xyz"'), 'foto do Drive usa o preenchimento existente');
const initials = V.avatarHtml({ name: 'Ana Maria Souza' });
ok(initials.includes('viva-avatar-ini') && initials.includes('>AS<'), 'sem foto: iniciais douradas');
ok(V.avatarHtml(null, '').includes('✦'), 'sem nome: ✦ honesto, nada inventado');
ok(V.initialsOf('Cármen') === 'C', 'inicial única');

/* 2) categorias e arte 3D coesa */
const cases = [
  ['Corte Bordado', 'corte'], ['Coloração Completa', 'coloracao'],
  ['Mechas / Descoloração', 'mechas'], ['Bio Reconstrução', 'terapia'],
  ['Terapia Capilar', 'terapia'], ['Escova Modelada', 'escova'],
  ['Selagem / Progressiva', 'selagem'], ['Óleo Finalizador', 'oleo'],
  ['Máscara de Hidratação', 'mascara'], ['Produto Home Care', 'mascara'],
  ['Serviço Avulso', 'generico']
];
for (const [name, cat] of cases) ok(V.categoryOf(name) === cat, `categoria ${name} -> ${cat}`);
for (const cat of ['corte', 'coloracao', 'mechas', 'terapia', 'escova', 'selagem', 'oleo', 'mascara', 'produto', 'generico']) {
  const svg = V.artSvg(cat);
  ok(svg.includes('<svg') && svg.includes('linearGradient') && svg.includes('#d4af37') &&
     svg.includes('#4a2078') && (svg.includes('stroke="#8a6d1f"') || svg.includes('stroke="#d4af37"')), `arte 3D dourado/roxo: ${cat}`);
}
ok(V.artHtml('Mechas').includes('data-viva-art="mechas"'), 'artHtml marca a categoria');
const ids = new Set([...V.artSvg('corte').matchAll(/id="([^"]+)"/g)].map(m => m[1]));
ok(![...V.artSvg('corte').matchAll(/id="([^"]+)"/g)].some(m => ids.has(m[1])), 'ids de gradiente únicos por desenho');

/* 4) lótus metálica colorida, contorno dourado */
const lotus = V.lotusSvg(66);
ok(lotus.includes('data-viva-lotus') && lotus.includes('width="66"'), 'lótus com tamanho pedido');
for (const stop of ['#2a1245', '#6d3bb0', '#c86dd7', '#f3c6e8', '#e8b93e', '#fff6d8'])
  ok(lotus.includes(stop), `lótus metálica tem ${stop} (roxo/rosa/dourado)`);
ok(lotus.includes('stroke="#d4af37"'), 'contorno dourado da lótus');

/* 3) FAB sem sobreposição + respiro + folha aberta + reduced motion */
ok(V.css.includes('#eddu-client-assistant-fab{bottom:calc(88px'), 'FAB acima da barra inferior');
ok(V.css.includes('body.sheet-open #eddu-client-assistant-fab{opacity:0'), 'FAB some com folha aberta');
ok(V.css.includes('padding-bottom:calc(176px'), 'respiro reservado no fim do conteúdo da cliente');
ok(V.css.includes('.cc-points,.cc-card{scroll-margin-bottom:176px}'), 'Lotus Points nunca sob o FAB');
ok(V.css.includes('prefers-reduced-motion: reduce') && V.css.includes('animation:none'), 'reduced-motion respeitado');
ok(V.css.includes('@keyframes vivaLotusBreath'), 'brilho da lótus respira');
ok(V.css.includes('.viva-avatar{') && V.css.includes('radial-gradient'), 'avatar 3D dourado no CSS');

/* enriquecimento idempotente e seguro (marcadores + observer) */
for (const marker of ['data-viva-avatar', 'vivaArtDone', 'vivaAvatarDone', 'MutationObserver',
                      'cc-agenda-row', 'data-eddu-aprovar', 'eddu-command-card', 'service-option',
                      'eddu-command-item', 'cc-points svg'])
  ok(src.includes(marker), `runtime cobre ${marker}`);
ok(!/innerHTML\s*=\s*['"][^'"]*\+[^'"]*textContent/.test(src), 'sem injeção de texto do DOM como HTML');

/* registro: build injeta por último; master-check conhece runtime+smoke */
const build = readFileSync(new URL('./build.mjs', import.meta.url), 'utf8');
const runtimeBlock = build.match(/const runtimeFiles=\[([\s\S]*?)\];/)[1];
const injected = [...runtimeBlock.matchAll(/'(master\/[^']+)'/g)].map(m => m[1]);
ok(injected[injected.length - 1] === 'master/runtime-viva.js', 'runtime-viva é o último injetado');
ok(build.split("'master/runtime-viva.js'").length - 1 === 2, 'registrado em validation + runtimeFiles');
const check = readFileSync(new URL('./master-check.mjs', import.meta.url), 'utf8');
ok(check.includes("'master/runtime-viva.js'") && check.includes("'scripts/smoke-viva.mjs'"),
  'master-check inclui runtime e smoke viva');

console.log(`SMOKE VIVA: PASS (${n} asserts)`);
