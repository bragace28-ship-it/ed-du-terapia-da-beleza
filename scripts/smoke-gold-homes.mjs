// Smoke test do redesign dourado das telas iniciais (profissional + cliente).
// Uso: node scripts/smoke-gold-homes.mjs  (lê dist/index.html + master/runtime-client-portal.js)
// Regras verificadas: DOM real (sem arte base64 nas homes), destinos preservados,
// números honestos ("—" até vir dado real), sem texto cortado por construção
// (pílula de próximo atendimento em largura total + botão abaixo), sem sobreposição
// (sem hotspots absolutos nem overlays de cobertura).
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const root = process.cwd();
const built = await readFile(resolve(root, 'dist/index.html'), 'utf8');
const portal = await readFile(resolve(root, 'master/runtime-client-portal.js'), 'utf8');
let pass = 0, fail = 0;
const check = (label, ok) => {
  if (ok) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('  FALHOU  ' + label); }
};

// ---------- recorte das seções ----------
const proStart = built.indexOf('<div id="eddu-old-home"');
const proEnd = built.indexOf('<script id="eddu-gold-homes-js">', proStart);
const pro = built.slice(proStart, proEnd);
const cliStart = built.indexOf('<section id="client"');
const cliEnd = built.indexOf('</section>', cliStart);
const cli = built.slice(cliStart, cliEnd);
check('seção profissional encontrada', proStart > 0 && proEnd > proStart);
check('seção cliente encontrada', cliStart > 0 && cliEnd > cliStart);

// ---------- arte base64 removida das homes ----------
check('profissional: nenhuma imagem data: embutida', !/data:image\//.test(pro));
check('cliente: nenhuma imagem data: embutida', !/data:image\//.test(cli));
check('sem hotspots transparentes (.hot)', !built.includes('class="hot"'));
check('sem overlay do cartão de desempenho', !built.includes('performance-card-overlay" aria-hidden'));
check('sem nav-overlay/role-overlay de cobertura', !built.includes('nav-overlay" aria-label') && !built.includes('role-overlay" aria-label'));
check('sem "Olá, Mariana" no build', !built.includes('Olá, Mariana'));
check('sem "340 pontos" fictícios no build', !/340 pontos/.test(built));
check('sem rótulo fantasma "Documentos" na home profissional', !/Gestão de Contas a Pagar/.test(pro) || !/Documentos/.test(pro));

// ---------- profissional: destinos e honestidade ----------
for (const [label, dest] of [
  ['pílula Nova Comanda → command', "openSheet('command')"],
  ['pílula Minha Agenda → agenda', "openSheet('agenda')"],
  ['pílula Meus Clientes → clients', "openSheet('clients')"],
  ['pílula Relatórios → reports', "openSheet('reports')"],
  ['pílula Contas a Pagar → payables (não documentsPro)', "openSheet('payables')"],
  ['pílula Configurações → settings', "openSheet('settings')"],
]) check(label, pro.includes(dest));
check('fantasma corrigido: nenhum documentsPro na home profissional', !pro.includes("documentsPro"));
check('botão "Ver minha agenda de hoje" → agenda', pro.includes("openSheet('agenda')") && pro.includes('Ver minha agenda de hoje'));
check('cartão desempenho tem ids vivos', ['edduGoldPerfMeta', 'edduGoldPerfBar', 'edduGoldPerfFoot'].every(id => pro.includes('id="' + id + '"')));
check('valor vendido vai no rodapé do cartão (sem id separado)', pro.includes('id="edduGoldPerfFoot"') && built.includes("setText('edduGoldPerfFoot'"));
check('4 cartões de estatística têm ids vivos', ['edduGoldStatAppt', 'edduGoldStatClients', 'edduGoldStatRevenue', 'edduGoldStatRating'].every(id => pro.includes('id="' + id + '"')));
check('estatísticas nascem como "—" (honestidade)', pro.includes('>—</b>') || pro.includes('>—<'));
check('barra inferior profissional: 5 botões', ['Início', 'Agenda', 'Clientes', 'Financeiro', 'Mais'].every(t => pro.includes('>' + t + '<')));
check('barra inferior: Financeiro → finance', pro.includes("openSheet('finance')"));
check('barra inferior: Mais → more', pro.includes("openSheet('more')"));
check('troca de papel preservada (hub)', pro.includes("edduShowProHome('hub')"));
check('sino profissional vivo com id', pro.includes('id="edduGoldProBell"'));
check('slot de saudação profissional', pro.includes('id="edduGoldProGreetingSlot"'));
check('JS dourado: renderProStats existe e é exposto para refresh', built.includes('function renderProStats') && built.includes('EDDU_GOLD_PRO_REFRESH=renderProStats'));
check('JS dourado: nota média é "—" sem dado do Places', built.includes("setText('edduGoldStatRating'") && built.includes(":'—')"));

// ---------- cliente: slots, destinos, anti-corte ----------
for (const id of ['edduGoldGreetingSlot', 'edduGoldHeadActions', 'edduGoldNextApptSlot', 'edduGoldPointsSlot'])
  check('slot cliente ' + id, cli.includes('id="' + id + '"'));
check('pílula "Próximo atendimento" existe como slot (anti-corte vem do CSS do portal)', cli.includes('eddu-gold-nextappt') && cli.includes('id="edduGoldNextApptSlot"')); 
check('botão "Agendar atendimento" aparece 1 vez na seção cliente', (cli.match(/Agendar atendimento/g) || []).length === 1);
for (const [label, dest] of [
  ['tile Agendar → booking', "openSheet('booking')"],
  ['tile Agendamentos → appointments', "openSheet('appointments')"],
  ['tile Meus documentos → documents', "openSheet('documents')"],
  ['tile Pagamentos → payments', "openSheet('payments')"],
]) check(label, cli.includes(dest));
check('faixa de indicação presente', cli.includes('Programa de Indicação') && cli.includes('+100 pontos'));
check('barra inferior cliente: 4 botões', ['Início', 'Agendar', 'Docs', 'Pagamentos'].every(t => new RegExp(t + '\\s*<').test(cli)));
check('sino cliente vivo (ações v44 vão para o slot dourado no index)', built.includes("document.getElementById('edduGoldHeadActions')")); 
check('portal JS: pontos vão para o slot dourado', portal.includes("document.getElementById('edduGoldPointsSlot')"));
check('portal JS: próximo atendimento vai para o slot dourado', portal.includes("document.getElementById('edduGoldNextApptSlot')"));
check('portal JS: selo VIP só com dado (isVipClient)', portal.includes('function isVipClient'));
check('portal JS: cartão VIP tem lótus + regra 1.000 = R$ 100', portal.includes('eddu-ip-lotus') && portal.includes('1.000 pontos = R$ 100,00 de desconto'));
check('portal JS: próximo atendimento vazio sem ellipsis (linha com quebra)', portal.includes('.eddu-na-line{display:block') && portal.includes('white-space:normal'));
check('portal JS: saudação sem ponto final após o nome', !portal.includes("esc(name)+'.</span>'"));
check('portal JS: CSS de identidade sem position:absolute', !/\.eddu-identity-greeting\{[^}]*position:absolute/.test(portal) && !/\.eddu-identity-points\{[^}]*position:absolute/.test(portal) && !/\.eddu-next-appt\{[^}]*position:absolute/.test(portal));

// ---------- correção dez/2026: os 3 defeitos da verificação da prévia 40021354 ----------
// ---------- correção rodada 2 (dez/2026): os defeitos da verificação da prévia 790977f4 ----------
// A rodada 1 só conferia a presença da regra sticky — e a regra não funcionou na tela.
// Agora a prova é estrutural: home fixa de 100dvh, conteúdo rolando DENTRO de
// .eddu-gold-scroll e barra como último filho flex fora do fluxo de rolagem.
check('rodada 2: home profissional é coluna fixa 100dvh (não sticky)', /#eddu-old-home:not\(\[hidden\]\)\{position:fixed;[^}]*height:100dvh/.test(built) && !/\.eddu-gold-pro-nav\{position:sticky/.test(built));
check('rodada 2: conteúdo rola internamente (.eddu-gold-scroll overflow-y:auto)', built.includes('<div class="eddu-gold-scroll">') && /\.eddu-gold-scroll\{[^}]*overflow-y:auto/.test(built));
check('rodada 2: barra é o último filho da home, fora do fluxo de rolagem', /<\/div>\s*<nav class="eddu-gold-pro-nav"/.test(pro));
check('rodada 2: botão agenda com texto dourado sobre roxo', /\.eddu-gold-agenda\{[^}]*color:#f3d97a/.test(built));
check('rodada 2: meta inicial honesta (—), sem R$ 7.000 impresso', pro.includes('id="edduGoldPerfMeta">—</b>'));
check('rodada 2: sem números da referência no markup da home profissional', !/R\$ 7\.000|R\$ 1\.280|4,9|18%/.test(pro));
check('rodada 2: ícones 3D em SVG na home profissional (16+ SVGs, sem emoji chapado)', (pro.match(/<svg/g) || []).length >= 16 && !/[📅👥💲⭐🧾📊⚙️🔔]/.test(pro));
check('rodada 2: pílulas em uma linha (nowrap)', /\.eddu-gold-pill\{[^}]*white-space:nowrap/.test(built));
check('rodada 2: título "Acesso rápido" serifado', /\.eddu-gold-quick\{[^}]*font-family:Georgia/.test(built));
check('rodada 2: saudação dourada serifada (gradiente) no portal JS', portal.includes('.eddu-identity-greeting--old{font-size:27px') && portal.includes('.eddu-identity-greeting--old .eddu-identity-name{color:transparent}'));
check('rodada 2: sino 3D dourado (medalhão radial ouro)', /\.eddu-gold-bell\{[^}]*radial-gradient\(circle at 32% 28%,#fffbe8/.test(built));
check('rodada 2: barra de progresso com borda dourada e altura 16px', /\.eddu-gold-perf-bar\{[^}]*border:2px solid #d4af37/.test(built) && /\.eddu-gold-perf-bar\{height:16px/.test(built));
check('rodada 2: Início ativo em dourado na barra', /\.eddu-gold-pro-nav button\.active\{[^}]*color:#8a6d1b/.test(built));
check('defeito (c): etapa V21 neutralizada na home dourada do cliente', built.includes('#client.eddu-gold-home > .v21-stage{position:static'));
check('defeito (c): faixa branca :after da arte antiga some na home dourada', built.includes('#client.eddu-gold-home > .v21-stage:after{display:none'));
check('defeito (b): cartão VIP dourado (gradiente ouro, não roxo-escuro)', portal.includes("linear-gradient(135deg,#fdf3c4 0%,#f3d97a 30%,#d4af37 58%") && !/\.eddu-identity-points\{background:linear-gradient\(160deg,#4a1e6e/.test(portal));
check('fidelidade: lótus do profissional maior (150px)', built.includes('.eddu-gold-lotus{width:150px'));

// ---------- CSS dourado ----------
check('CSS dourado presente', built.includes('id="eddu-gold-homes"'));
check('JS dourado presente', built.includes('id="eddu-gold-homes-js"'));
check('fundo bege/dourado do profissional', built.includes('#f8f0dc'));
check('cartão roxo com borda dourada', built.includes('border:2px solid #d4af37'));

console.log(`\nSmoke gold homes: ${pass} ok, ${fail} falhou`);
if (fail) process.exit(1);
