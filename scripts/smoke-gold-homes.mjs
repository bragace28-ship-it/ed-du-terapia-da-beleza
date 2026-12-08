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
// ---------- lote dez/2026: hub removido, cliente no formato do profissional ----------
check('lote: hub removido do build (sem eddu-hub)', !built.includes('eddu-hub'));
check('lote: sem "O que você quer fazer hoje?" no build', !built.includes('O que você quer fazer hoje?'));
check('lote: sem roteador do hub (edduShowProHome)', !built.includes('edduShowProHome'));
check('lote: home dourada é a padrão (sem hidden)', built.includes('<div id="eddu-old-home">'));
check('lote: botão Entrar vive na home dourada', pro.includes('id="eddu-gold-signin"'));
check('lote: "Ver app do cliente" preservado em Meus clientes', built.includes("openSheet('clientPreviewPicker')"));
check('lote item 4: sem WhatsApp no menu do profissional', !pro.includes('WhatsApp') && !built.includes('eddu-hub-wa'));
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
check('portal JS: cartão VIP tem lótus + regra 1.000 = R$ 100', portal.includes('eddu-ip-lotus') && portal.includes('1.000 pontos =') && portal.includes('R$ 100,00 de desconto') && portal.includes('eddu-ip-rule-value'));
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
check('rodada 2: botão agenda com texto dourado sobre roxo', /\.eddu-gold-agenda\{[^}]*color:#f6d47b/.test(built));
check('rodada 2: meta inicial honesta (—), sem R$ 7.000 impresso', pro.includes('id="edduGoldPerfMeta">—</b>'));
check('rodada 2: sem números da referência no markup da home profissional', !/R\$ 7\.000|R\$ 1\.280|4,9|18%/.test(pro));
check('rodada 2: ícones 3D em SVG na home profissional (16+ SVGs, sem emoji chapado)', (pro.match(/<svg/g) || []).length >= 16 && !/[📅👥💲⭐🧾📊⚙️🔔]/.test(pro));
check('rodada 2: pílulas em uma linha (nowrap)', /\.eddu-gold-pill\{[^}]*white-space:nowrap/.test(built));
check('espec ChatGPT: título "Acesso rápido" Arial 29px 900 #35102f', /\.eddu-gold-quick\{[^}]*font-family:Arial,sans-serif;font-size:29px;font-weight:900;color:#35102f/.test(built));
check('espec ChatGPT: saudação do profissional centrada, #96712e, clamp 25–43px (nome vivo, nunca fixo)', portal.includes(".eddu-identity-greeting--old{font-size:clamp(25px,6vw,43px)") && portal.includes(".eddu-identity-greeting--old .eddu-identity-name{color:#96712e}") && !built.includes('Carlos Eduardo'));
check('rodada 2: sino 3D dourado (medalhão radial ouro)', /\.eddu-gold-bell\{[^}]*radial-gradient\(circle at 32% 28%,#fffbe8/.test(built));
check('espec ChatGPT: barra de progresso 43px, borda 3px #d9b45e, fill ouro→roxo', /\.eddu-gold-perf-bar\{height:43px;border:3px solid #d9b45e/.test(built) && /\.eddu-gold-perf-bar i\{[^}]*background:linear-gradient\(180deg,#fff1a6,#edb83f 45%,#a72b91 100%\)/.test(built));
check('rodada 2: Início ativo em dourado na barra', /\.eddu-gold-pro-nav button\.active\{[^}]*color:#8a6d1b/.test(built));
check('defeito (c): etapa V21 vira coluna fixa na home dourada do cliente', /#client\.eddu-gold-home > \.v21-stage\{position:fixed[^}]*height:100dvh/.test(built));
check('lote item 1: cliente rola internamente (scroll + nav fora do fluxo)', cli.includes('<div class="eddu-gold-scroll">') && /<\/div>\s*<nav class="client-bottom-nav-v20"/.test(cli));
check('lote item 1: tiles com ícones SVG (sem glifos ＋▣▤)', cli.includes('cliTileCal') && cli.includes('cliTileDoc') && !/[＋▣▤]/.test(cli));
check('lote item 1: saudação do cliente em dourado serifado (gradiente na linha)', portal.includes(".eddu-identity-greeting .eddu-identity-line{background:linear-gradient(180deg,#8a6d1b"));
check('lote item 1: grade de tiles preenche a tela do cliente', built.includes('#client.eddu-gold-home .shortcuts-v11{flex:1 0 auto'));
check('defeito (c): faixa branca :after da arte antiga some na home dourada', built.includes('#client.eddu-gold-home > .v21-stage:after{display:none'));
check('defeito (b): cartão VIP colorido (lótus rosa/roxo/azul/dourado, claro, sem canto roxo-escuro)', portal.includes("linear-gradient(135deg,#fbcfe8 0%,#f9a8d4 20%,#c084fc 45%,#818cf8 70%,#fde68a 100%)") && !portal.includes('rgba(74,30,110,.9)'));
check('espec ChatGPT: cartão desempenho roxo profundo #771a80→#36083e, borda 3px #c5a04c, raio 27px', /\.eddu-gold-perf\{[^}]*border:3px solid #c5a04c;border-radius:27px;background:linear-gradient\(145deg,#771a80 0%,#52105e 52%,#36083e 100%\)/.test(built));
check('espec ChatGPT: KPIs em creme (não amarelo saturado), 218px, borda #c9a75e', /\.eddu-gold-stat\{min-height:218px;border:2px solid #c9a75e;border-radius:23px;background:linear-gradient\(145deg,#fffdf4,#f7e8c9 100%\)/.test(built));
check('espec ChatGPT: pílulas em creme, borda #c6a052, 78px', /\.eddu-gold-pill\{[^}]*min-height:78px;[^}]*border:2px solid #c6a052;[^}]*background:linear-gradient\(180deg,#fffdf5,#f2e3c5\)/.test(built));
check('espec ChatGPT: botão agenda 100px, borda 4px #c7a14e, roxo #871b91→#570b66', /\.eddu-gold-agenda\{[^}]*min-height:100px;[^}]*border:4px solid #c7a14e;[^}]*background:linear-gradient\(180deg,#871b91,#570b66 100%\)/.test(built));
check('espec ChatGPT: barra inferior 140px, creme, raio 25px no topo', /\.eddu-gold-pro-nav\{[^}]*min-height:140px;[^}]*background:linear-gradient\(180deg,#fffaf0,#e8d7b8\);border:2px solid #c7a452;border-radius:25px 25px 0 0/.test(built));
check('espec ChatGPT: fundo marfim radial no profissional', /#eddu-old-home:not\(\[hidden\]\)\{[^}]*background:radial-gradient\(ellipse at 50% 30%,#fff9e9 0%,#f8edda 65%,#ead8b9 100%\)/.test(built));
check('espec ChatGPT: conteúdo com margens 5,3% e saudação centralizada com sino ao lado', built.includes('#eddu-old-home .eddu-gold-scroll{gap:0;padding:0 5.3% 6px}') && /\.eddu-gold-greet-row\{[^}]*justify-content:center/.test(built));
check('fidelidade: conteúdo preenche a tela (marca e pílulas absorvem o espaço)', /\.eddu-gold-brand\{flex:1 0 auto/.test(built) && /\.eddu-gold-pills\{flex:1 0 auto/.test(built));
check('fidelidade: etapa do profissional neutralizada (sem rolagem na página)', built.includes('#professional > .v21-stage{position:static'));
check('lote: ativo único da lótus (sem duplicar a data URI)', built.includes('id="eddu-lotus-asset"') && built.includes("getElementById('eddu-lotus-asset')"));

// ---------- lote dez/2026: anamnese real, guia home care, foto ----------
check('lote item 2: ficha usa dados vivos (resolve por id ou nome)', built.includes('function edduResolveClient'));
check('lote item 2: anamnese salva no Neon (insert anamneses)', built.includes("EDDU_NEON_API.insert('anamneses'"));
check('lote item 2: sem save em localStorage na anamnese', !built.includes("localStorage.setItem('eddu_last_anamnesis'"));
check('lote item 2: foto compactada + upload Drive', built.includes('/api/drive/photo-upload') && built.includes('edduCompressPhoto'));
check('lote item 2: novo cliente grava no Neon', built.includes("EDDU_NEON_API.insert('clients'"));
check('lote item 2: histórico de visitas vem do Neon (agendamentos + comandas + anamneses)', built.includes('function edduClientVisits'));
check('lote item 3: guia home care na ficha', built.includes('openHomeCareGuide') && built.includes('Guia home care'));
check('lote item 3: guia envia para o app (notificação) ou WhatsApp', built.includes("EDDU_NEON_API.insert('notifications'") && built.includes("edduSendHomeCareGuide('whatsapp')"));
check('lote item 3: sem produtos inventados (estado vazio honesto)', built.includes('Nenhum produto cadastrado no Neon ainda'));

// ---------- CSS dourado ----------
check('CSS dourado presente', built.includes('id="eddu-gold-homes"'));
check('JS dourado presente', built.includes('id="eddu-gold-homes-js"'));
check('fundo bege/dourado do profissional', built.includes('#f8f0dc'));
check('cartão roxo com borda dourada (3px #c5a04c, espec ChatGPT)', built.includes('border:3px solid #c5a04c'));

// ---------- rodada 3 (dez/2026): patch visual ChatGPT + cliente no layout da referência escura em dourado ----------
// Correção do Carlos (12:49): o cliente NÃO é escuro — é a "irmã gêmea dourada"
// do profissional; a referência escura (469309_13_fldb.jpg) serve SÓ para a
// arrumação dos elementos. Nada de fundo/cartão escuro no cliente.
check('rodada 3: bloco do patch ChatGPT presente (eddu-professional-home-master-v1)', built.includes('id="eddu-professional-home-master-v1"'));
check('rodada 3: patch NÃO esconde a troca de área/Entrar (navegação preservada)', !/\.eddu-gold-top\s*\{\s*display:\s*none/.test(built) && pro.includes('eddu-gold-roles') && pro.includes('id="eddu-gold-signin"'));
check('rodada 3: título do cartão em 1 linha a 390px (16px + nowrap ≤480px)', /#eddu-old-home \.eddu-gold-perf-title \{ font-size: 16px !important; white-space: nowrap !important; \}/.test(built));
check('rodada 3: patch compacta a 390px (lótus 265px, cartão 190px, nav 92px)', built.includes('#eddu-old-home .eddu-gold-lotus { width: min(265px, 55vw) !important; }') && built.includes('#eddu-old-home .eddu-gold-perf { min-height: 190px !important;') && built.includes('#eddu-old-home .eddu-gold-pro-nav { flex-basis: 92px !important;'));
check('rodada 3: patch traz o relevo 3D do ChatGPT (perf com sombras internas)', built.includes('0 8px 16px rgba(65, 25, 55, .28)') && built.includes('#eddu-old-home .eddu-gold-stat {') && built.includes('min-height: 218px !important;'));
check('rodada 3: cliente tem caminho de volta visível (‹ Área do profissional)', cli.includes('eddu-gold-back') && cli.includes("switchRole('professional')") && cli.includes('Área do profissional'));
check('rodada 3: cliente com fundo marfim radial (nada de azul-escuro)', /#client\.eddu-gold-home > \.v21-stage\{[^}]*background:radial-gradient\(ellipse at 50% 22%,#fff9ec/.test(built));
check('rodada 3: cabeçalho do cliente com respiro (stage 18px)', built.includes('#client.eddu-gold-home > .v21-stage{padding:18px 14px 0 !important;'));
check('rodada 3: saudação do cliente maior (clamp 26–34px)', portal.includes('font-size:clamp(26px,6.5vw,34px)'));
check('rodada 3: cartão VIP com presença (lótus 96px, valor 32px, barra 12px)', portal.includes('.eddu-ip-lotus{display:block;width:96px;') && portal.includes('.eddu-ip-value{font-size:32px;') && portal.includes('.eddu-ip-bar{height:12px;border:2px solid #d4af37;'));
check('rodada 3: próximo atendimento centrado, texto completo, CTA dourado 52px', portal.includes('Você não tem agendamentos futuros.') && portal.includes('.eddu-next-appt.eddu-next-appt--empty{flex-direction:column;align-items:stretch;text-align:center}') && portal.includes('min-height:52px;'));
check('rodada 3: CTA "Agendar atendimento" 3D dourado (76px, borda #b8912a)', built.includes('#client.eddu-gold-home .book-v11{min-height:76px !important;border:2px solid #b8912a !important;'));
check('rodada 3: faixa de indicação em creme/dourado (não roxa)', built.includes('#client.eddu-gold-home .referral-v11{background:linear-gradient(180deg,#fffdf5,#f2e3c5) !important;'));
check('rodada 3: tiles verticais com ícones grandes (48px) e rótulo 16px', built.includes('#client.eddu-gold-home .shortcut-v11{flex-direction:column !important;') && built.includes('#client.eddu-gold-home .shortcut-v11 .sicon{width:48px !important;') && built.includes('#client.eddu-gold-home .shortcut-v11 b{font-size:16px !important;'));
check('rodada 3: sino do cliente dourado (WhatsApp continua verde)', built.includes('.v44-header-action:not(.v44-header-wa):not(.v44-header-profile){background:radial-gradient(circle at 32% 28%,#fffbe8') && built.includes('v44-header-wa')); // o botão WA é gerado pelo mount() em JS, por isso vive em built e não no HTML estático da seção
check('rodada 3: sem emoji de presente na indicação (SVG dourado)', cli.includes('cliRefGift') && !cli.includes('🎁'));
check('rodada 3: barra do cliente em creme com borda dourada e raio 25px', built.includes('#client.eddu-gold-home .client-bottom-nav-v20{background:linear-gradient(180deg,#fffaf0,#e8d7b8) !important;border-top:2px solid #c7a452 !important;border-radius:25px 25px 0 0 !important;'));
check('rodada 3: sem "Carlos Eduardo" fixo no build', !built.includes('Carlos Eduardo'));
check('rodada 3: sem números da referência no cliente', !/R\$ 7\.000|R\$ 1\.280/.test(cli));

console.log(`\nSmoke gold homes: ${pass} ok, ${fail} falhou`);
if (fail) process.exit(1);
