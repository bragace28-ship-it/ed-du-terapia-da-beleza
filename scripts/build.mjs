import {rm,mkdir,readFile,writeFile,readdir,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

const root=process.cwd();
const dist=resolve(root,'dist');
const masterSource=resolve(root,'master','index.html');
const lock=JSON.parse(await readFile(resolve(root,'MASTER_APPROVED_LOCK.json'),'utf8'));
const html=await readFile(masterSource,'utf8');
const sourceBytes=Buffer.from(html,'utf8');
const sourceBlob=createHash('sha1').update(Buffer.from('blob '+sourceBytes.length+'\0','utf8')).update(sourceBytes).digest('hex');
if(sourceBlob!==lock.master_index_git_blob_sha) throw new Error('MASTER APPROVED LOCK FAILED: master/index.html changed from the approved artifact.');
if(!html.includes('ED & DU')||!html.includes('Terapia da Beleza')) throw new Error('Required ED & DU branding missing.');
const stripEmbeddedDataImages=s=>s.replace(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/gi,'');
const legacyFree=stripEmbeddedDataImages(html);
if(/(?:V33|v33|fin33|eddu_v33)/i.test(legacyFree)) throw new Error('Legacy version reference found in Master source.');
if(/@supabase|VITE_SUPABASE|supabase\.co/i.test(legacyFree)) throw new Error('Legacy Supabase reference found in Master UI.');

const validationFiles=[
  'master/runtime-navigation-hardening.js',
  'master/runtime-gateway-rates.js',
  'functions/api/_lib/gateway-rates.js',
  'master/runtime-real-checkout.js',
  'master/runtime-pdv-manual.js',
  'functions/api/manual-payments.js',
  'functions/api/_lib/manual-payment.js',
  'master/runtime-production-guard.js',
  'master/neon-live-bridge.js',
  'master/runtime-neon-persistence.js',
  'master/runtime-varredura-86.js',
  'master/runtime-client-registration.js',
  'master/runtime-agenda-sync.js',
  'master/runtime-command-operations.js',
  'master/runtime-agenda-workflow.js',
  'master/neon-auth-sdk-entry.js',
  'functions/api/data/[entity].js',
  'functions/api/payments.js',
  'functions/api/commands.js',
  'functions/api/client/commands.js',
  'functions/api/client/session.js',
  'functions/api/client/link.js',
  'functions/api/client/dashboard.js',
  'functions/api/client/visitor-start.js',
  'functions/api/client/visitor-send-access.js',
  'functions/api/client/complete-profile.js',
  'functions/api/webhooks/neon-auth-email.js',
  'functions/api/_lib/visitor-crypto.js',
  'functions/api/_lib/visitor-store.js',
  'functions/api/_lib/gmail.js',
  'functions/api/_lib/neon-webhook.js',
  'functions/api/payables.js',
  'functions/api/bank-reconciliation.js',
  'functions/api/_lib/bank-reconciliation.js',
  'functions/api/_lib/historical-import.js',
  'functions/api/_lib/invoice-import.js',
  'functions/api/_lib/payables-analysis.js',
  'functions/api/_lib/payment-settlement.js',
  'functions/api/_lib/gateway-reference.js',
  'functions/api/drive/photo-upload.js',
  'functions/api/drive/photo-download.js',
  'master/runtime-invoice-ocr.js',
  'functions/api/assistant.js',
  'functions/api/client-assistant.js',
  'functions/api/_lib/client-assistant-core.js',
  'master/runtime-ajustes-teste.js',
  'master/runtime-ux-dribbble-behance.js',
  'master/runtime-anamnese-drive.js',
  'master/runtime-ia-voz-acoes.js',
  'master/runtime-home-care.js',
  'master/runtime-estoque-pwa-backup.js',
  'master/pwa/sw.js',
  'master/runtime-varredura-a.js',
  'functions/api/_lib/home-care.js',
  'functions/api/_lib/anamnesis-media.js',
  'master/runtime-visitor-reference.js',
  'master/runtime-acabamento.js',
  'master/runtime-correcoes.js',
  'master/runtime-varredura-financeiro.js',
  'functions/api/_lib/commission.js',
  'functions/api/_lib/assistant-core.js',
  'functions/api/_lib/agenda-availability.js',
  'functions/api/_lib/agenda-reservations.js',
  'functions/api/_lib/google-calendar.js',
  'functions/api/whatsapp/availability.js',
  'functions/api/whatsapp/webhook.js',
  'functions/api/_lib/whatsapp-contract.js',
  'functions/api/agenda-approvals.js',
  'master/runtime-agenda-aprovacoes.js',
  'master/runtime-enquadramento-global.js',
  'master/runtime-auditoria-modulos.js',
  'master/runtime-orcamento-pdf.js',
  'master/runtime-conceito-completo.js',
  'master/runtime-gestao-alertas.js',
  'master/runtime-financeiro-simples.js',
  'master/runtime-contas-pagar-real.js',
  'master/runtime-viva.js',
  'master/runtime-fluxo-fluido.js',
  'master/runtime-aura-v5.js',
  'master/runtime-lancamento-rapido.js',
  'functions/api/_lib/aura-cosmetic.js',
  'functions/api/webhooks/asaas.js',
  'functions/api/webhooks/pagbank.js',
  'functions/api/webhooks/picpay.js',
  'functions/api/webhooks/stripe.js'
];
for(const file of validationFiles){
  const source=await readFile(resolve(root,file),'utf8');
  if(!source.trim()) throw new Error('Required production module is empty: '+file);
  const check=spawnSync(process.execPath,['--check',resolve(root,file)],{encoding:'utf8'});
  if(check.status!==0) throw new Error('JavaScript syntax validation failed for '+file+': '+(check.stderr||check.stdout||'unknown syntax error'));
}
if(!html.toLowerCase().includes('</body>')) throw new Error('MASTER HTML injection point unavailable.');

if(process.argv.includes('--check')){
  console.log('MASTER APPROVED LOCK: PASS');
  process.exit(0);
}

let output=html;
const localTitle=new RegExp('<title>[^<]*Teste Local[^<]*</title>','i');
if(!localTitle.test(output)) throw new Error('Expected local-test title marker not found; refusing ambiguous production build.');
output=output.replace(localTitle,'<title>ED & DU | Terapia da Beleza — Master 46.0.0</title>');
const viewRegistryMarker='const views={';
if(output.split(viewRegistryMarker).length!==2) throw new Error('Expected exactly one canonical Master views registry.');
output=output.replace(viewRegistryMarker,'const views=window.views={');
const stateRegistryMarker='const state={';
if(output.split(stateRegistryMarker).length!==2) throw new Error('Expected exactly one canonical Master state registry.');
output=output.replace(stateRegistryMarker,'const state=window.state={');
const localDataMarker='let testState=load(KEY,{}), data=load(DATA,{payments:[],commands:[],receivables:[],payables:[],commissions:[],logs:[],blocks:[],accounts:[],quotes:[],notifications:[],users:[],referrals:[],giftCards:[],services:[]});';
if(output.split(localDataMarker).length!==2) throw new Error('Expected exactly one Master local data bootstrap.');
output=output.replace(localDataMarker,"let testState=load(KEY,{}), data=(window.__EDDU_MASTER_LOCAL_DATA=window.data={payments:[],commands:[],receivables:[],payables:[],commissions:[],logs:[],blocks:[],accounts:[],quotes:[],notifications:[],users:[],referrals:[],giftCards:[],services:[],appointments:[],clients:[],professionals:[],products:[],financialTransactions:[]});");
output=output.replace(/Pagamento\s+em\s+modo\s+de\s+teste\s*,?\s*sem\s+cobrança\s+real/gi,'Cobrança processada pelo gateway selecionado.');
output=output.replace(/Nenhuma cobrança real é criada nesta tela\.?/gi,'As cobranças são criadas no gateway real selecionado.');

const demoAppointmentSeed=/if\s*\(!data\.appointments\.length\)\s*\{[\s\S]*?persist\(\);\s*\}/;
if(!demoAppointmentSeed.test(output)) throw new Error('Master demo appointment seed not found; refusing local fixture production.');
output=output.replace(demoAppointmentSeed,'');
const demoCommandSeed=/state\.commands=Array\.isArray\(state\.commands\)\?state\.commands:\[\];\s*if\(!state\.commands\.length\)\s*\{\s*state\.commands=\[[\s\S]*?\];\s*\}\s*state\.activeCommandId=state\.activeCommandId\|\|'CMD-001';/;
if(!demoCommandSeed.test(output)) throw new Error('Master demo command seed not found; refusing local fixture production.');
output=output.replace(demoCommandSeed,'state.commands=[]; state.activeCommandId=state.activeCommandId||null;');
if(output.includes('APT-DEMO-1')||output.includes('APT-DEMO-2')) throw new Error('Demo appointments remain in production artifact.');
const injectBeforeClosingBody=(document,markup)=>{
  const index=document.toLowerCase().lastIndexOf('</body>');
  if(index<0) throw new Error('MASTER build has no closing body tag.');
  return document.slice(0,index)+markup+document.slice(index);
};
const runtimeFiles=[
  'master/neon-live-bridge.js',
  'master/runtime-neon-persistence.js',
  'master/runtime-gateway-rates.js',
  'master/runtime-varredura-86.js',
  'master/runtime-real-checkout.js',
  'master/runtime-pdv-manual.js',
  'master/runtime-production-guard.js',
  'master/runtime-navigation-hardening.js',
  'master/runtime-agenda-sync.js',
  'master/runtime-client-registration.js',
  'master/runtime-command-operations.js',
  'master/runtime-agenda-workflow.js',
  'master/runtime-client-portal.js',
  'master/runtime-payables-dashboard.js',
  'master/runtime-invoice-ocr.js',
  'master/runtime-portal-quick-access.js',
  'master/runtime-assistant.js',
  'master/runtime-visitor-reference.js',
  'master/runtime-agenda-aprovacoes.js',
  'master/runtime-acabamento.js',
  'master/runtime-correcoes.js',
  'master/runtime-bank-reconciliation.js',
  'master/runtime-ajustes-teste.js',
  'master/runtime-ux-dribbble-behance.js',
  'master/runtime-anamnese-drive.js',
  'master/runtime-home-care.js',
  'master/runtime-ia-voz-acoes.js',
  'master/runtime-estoque-pwa-backup.js',
  'master/runtime-varredura-financeiro.js',
  'master/runtime-varredura-a.js',
  'master/runtime-enquadramento-global.js',
  'master/runtime-auditoria-modulos.js',
  'master/runtime-orcamento-pdf.js',
  'master/runtime-conceito-completo.js',
  'master/runtime-gestao-alertas.js',
  'master/runtime-financeiro-simples.js',
  'master/runtime-contas-pagar-real.js',
  'master/runtime-fluxo-fluido.js',
  'master/runtime-aura-v5.js',
  'master/runtime-lancamento-rapido.js',
  'master/runtime-viva.js'
];
const runtimeBlocks=[];
for(const file of runtimeFiles){
  const code=await readFile(resolve(root,file),'utf8');
  if(/(?:V33|v33|fin33|eddu_v33)/i.test(stripEmbeddedDataImages(code))) throw new Error('Legacy version reference found in '+file);
  if(/@supabase|VITE_SUPABASE|supabase\.co/i.test(code)) throw new Error('Legacy Supabase reference found in '+file);
  runtimeBlocks.push('<script>\n'+code+'\n</script>');
}
output=injectBeforeClosingBody(output,runtimeBlocks.join('\n'));
const authClient=await readFile(resolve(root,'master','neon-auth-client.js'),'utf8');
output=injectBeforeClosingBody(output,'<script type="module">'+authClient+'\n</script>');

await rm(dist,{recursive:true,force:true});
await mkdir(dist,{recursive:true});
const sdkBuild=spawnSync('npx',['--no-install','esbuild','master/neon-auth-sdk-entry.js','--bundle','--format=esm','--platform=browser','--target=es2022','--outfile=dist/neon-auth-sdk.bundle.js'],{encoding:'utf8'});
if(sdkBuild.status!==0) throw new Error('Neon Auth SDK local bundle failed: '+(sdkBuild.stderr||sdkBuild.stdout||'unknown error'));
const sdkBundle=await readFile(resolve(dist,'neon-auth-sdk.bundle.js'),'utf8');
if(sdkBundle.length<10000 || !sdkBundle.includes('createClient')) throw new Error('Neon Auth SDK bundle is missing or incomplete.');
// PWA (15/12/2026): manifest/ícones/SW entram só no artefato; o master
// travado não muda. Ícones gerados do lótus dourado já existente no master.
const pwaHead=[
  '<link rel="manifest" href="/manifest.webmanifest">',
  '<meta name="theme-color" content="#22103d">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '<meta name="apple-mobile-web-app-title" content="ED & DU">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">'
].join('\n');
if(!output.includes('</head>')) throw new Error('MASTER build has no closing head tag for PWA tags.');
output=output.replace('</head>',pwaHead+'\n</head>');
await writeFile(resolve(dist,'index.html'),output,'utf8');
for(const file of ['manifest.webmanifest','sw.js']) await copyFile(resolve(root,'master','pwa',file),resolve(dist,file));
// Ícones guardados em base64 texto (master/pwa/icons.json): o snapshot-push
// do GitHub só aceita UTF-8, binário rejeitaria o push inteiro. Bytes idênticos.
const pwaIcons=JSON.parse(await readFile(resolve(root,'master','pwa','icons.json'),'utf8')).icons;
for(const file of ['icon-192.png','icon-512.png','icon-maskable-512.png','apple-touch-icon.png']){
  const bytes=Buffer.from(pwaIcons[file]||'','base64');
  if(bytes.length<1000||bytes[0]!==0x89||bytes[1]!==0x50||bytes[2]!==0x4e||bytes[3]!==0x47)
    throw new Error('PWA icon missing or not PNG: '+file);
  await writeFile(resolve(dist,file),bytes);
}
const manifest=JSON.parse(await readFile(resolve(dist,'manifest.webmanifest'),'utf8'));
if(manifest.name!=='ED & DU | Terapia da Beleza'||manifest.display!=='standalone'||!Array.isArray(manifest.icons)||manifest.icons.length<3)
  throw new Error('PWA manifest is incomplete.');
/* Cache do PWA versionado pelo hash do artefato: publicação nova =
   cache novo, e o activate do SW apaga o anterior. Sem carimbo, o
   build falha em vez de publicar cache genérico reutilizável. */
const pwaCacheVersion=createHash('sha256').update(Buffer.from(output,'utf8')).digest('hex').slice(0,12);
let swSource=await readFile(resolve(dist,'sw.js'),'utf8');
if(!swSource.includes('__EDDU_CACHE_VERSION__'))
  throw new Error('PWA service worker is missing the cache version marker.');
swSource=swSource.replaceAll('__EDDU_CACHE_VERSION__',pwaCacheVersion);
await writeFile(resolve(dist,'sw.js'),swSource,'utf8');
if(swSource.includes('__EDDU_CACHE_VERSION__')||!swSource.includes("eddu-pwa-"+pwaCacheVersion))
  throw new Error('PWA cache version stamp failed.');
if(!swSource.includes("indexOf('/api/')")||!swSource.includes('offlinePage'))
  throw new Error('PWA service worker must bypass /api/ and keep the honest offline page.');

const built=await readFile(resolve(dist,'index.html'),'utf8');
if(/Pagamento\s+em\s+modo\s+de\s+teste\s*,?\s*sem\s+cobrança\s+real/i.test(built)) throw new Error('Legacy test-payment screen remains in production artifact.');
if(!built.includes('EDDU_LIVE_PAYMENT_GUARD')) throw new Error('Production payment guard missing from built artifact.');

const inlineScripts=[...built.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
let checkedScripts=0;
for(const match of inlineScripts){
  const code=match[1];
  if(!code.trim()) continue;
  const isModule=/^<script\s+type=["']module/i.test(match[0]);
  const check=spawnSync(process.execPath,isModule?['--check','--input-type=module']:['--check'],{input:code,encoding:'utf8'});
  if(check.status!==0) throw new Error('Built inline script syntax failed (#'+(checkedScripts+1)+'): '+(check.stderr||check.stdout||'unknown syntax error'));
  checkedScripts++;
}
console.log('Built inline script syntax: PASS ('+checkedScripts+')');
const builtBytes=Buffer.from(built,'utf8');
const builtSha=createHash('sha256').update(builtBytes).digest('hex');
if(builtBytes.length<1900000) throw new Error('MASTER build output is unexpectedly small.'); // Limite ajustado em dez/2026 (redesign dourado): as duas artes base64 das telas iniciais (~2 MB) foram substituídas por DOM real; o artefato legítimo passou de ~2,76 MB para ~2,05 MB (build) / ~1,81 MB (fonte). O piso continua pegando artefato truncado.
await writeFile(resolve(dist,'_redirects'),'/* /index.html 200\n');
await writeFile(resolve(dist,'_headers'),[
  '/',
  '  Cache-Control: no-store, no-cache, must-revalidate, max-age=0',
  '  Pragma: no-cache',
  '/index.html',
  '  Cache-Control: no-store, no-cache, must-revalidate, max-age=0',
  '  Pragma: no-cache',
  '/version.json',
  '  Cache-Control: no-store, no-cache, must-revalidate, max-age=0',
  '  Pragma: no-cache',
  '/sw.js',
  '  Cache-Control: no-cache, must-revalidate, max-age=0',
  '  Service-Worker-Allowed: /',
  '/manifest.webmanifest',
  '  Content-Type: application/manifest+json',
  '  Cache-Control: no-cache, must-revalidate, max-age=0',
  '/icon-192.png',
  '  Cache-Control: public, max-age=604800',
  '/icon-512.png',
  '  Cache-Control: public, max-age=604800',
  '/icon-maskable-512.png',
  '  Cache-Control: public, max-age=604800',
  '/apple-touch-icon.png',
  '  Cache-Control: public, max-age=604800',
  ''
].join('\n'));
await writeFile(resolve(dist,'_routes.json'),JSON.stringify({version:1,include:['/api/*'],exclude:[]}));
await writeFile(resolve(dist,'version.json'),JSON.stringify({
  version:lock.canonical_release,
  name:'ED & DU | Terapia da Beleza',
  runtimeAuthority:'MASTER_ONLY',
  artifact:'MASTER',
  sourceGitBlobSha:sourceBlob,
  builtSha256:builtSha,
  legacyRuntime:'DISABLED',
  pwaCache:'eddu-pwa-'+pwaCacheVersion
},null,2));
const distFiles=await readdir(dist);
const allowed=new Set(['index.html','_redirects','_headers','_routes.json','version.json','neon-auth-sdk.bundle.js','manifest.webmanifest','sw.js','icon-192.png','icon-512.png','icon-maskable-512.png','apple-touch-icon.png']);
if(distFiles.length!==allowed.size||distFiles.some(x=>!allowed.has(x))) throw new Error('Unexpected dist files: '+distFiles.join(','));
console.log('Built canonical Master only.');
