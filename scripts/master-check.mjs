import {readFile,writeFile,rm,mkdtemp,readdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';

const root=process.cwd();
const html=await readFile(resolve(root,'master','index.html'),'utf8');
const matrix=JSON.parse(await readFile(resolve(root,'master','FEATURE_MATRIX_86.json'),'utf8'));

if(matrix.count!==86 || matrix.items?.length!==86 || matrix.items.some((x,i)=>x.id!==String(i+1).padStart(3,'0')))
  throw new Error('MASTER-86 MATRIX FAILED: expected exactly IDs 001-086.');
if(Buffer.byteLength(html)<1700000) // Limite ajustado em dez/2026 (redesign dourado): as duas artes base64 das telas iniciais (~2 MB) foram substituídas por DOM real; o artefato legítimo passou de ~2,76 MB para ~2,05 MB (build) / ~1,81 MB (fonte). O piso continua pegando artefato truncado.
  throw new Error('MASTER artifact unexpectedly small.');
const stripEmbeddedDataImages=s=>s.replace(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/gi,'');
const legacyFree=stripEmbeddedDataImages(html);
if(/(?:V33|v33|fin33|eddu_v33)/i.test(legacyFree))
  throw new Error('Legacy version reference found in Master source.');
if(/@supabase|VITE_SUPABASE|supabase\.co/i.test(legacyFree))
  throw new Error('Legacy Supabase reference found in Master source.');
const agendaDecl=html.indexOf('const agendaDataM={};');
const agendaSync=html.indexOf('syncAgendaCalendarM();');
if(agendaDecl<0 || agendaSync<0 || agendaDecl>agendaSync)
  throw new Error('Agenda initialization order invalid: sync runs before agendaDataM exists.');

const required=['agendaAppointmentsM','saveAgendaAddM','saveAgendaEditM','saveAgendaBlockM','appointmentConflictM','blockConflictM','views.agenda'];
for(const marker of required)
  if(!html.includes(marker)) throw new Error('MASTER missing required Agenda marker: '+marker);

const runtimeFiles=[
  'master/runtime-navigation-hardening.js',
  'master/runtime-command-operations.js',
  'master/runtime-agenda-workflow.js',
  'master/runtime-gateway-rates.js',
  'master/runtime-real-checkout.js',
  'master/runtime-pdv-manual.js',
  'master/neon-live-bridge.js',
  'master/runtime-neon-persistence.js',
  'master/runtime-varredura-86.js',
  'master/neon-auth-client.js',
  'master/neon-auth-sdk-entry.js',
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
  'master/runtime-ia-voz-acoes.js',
  'master/runtime-estoque-pwa-backup.js',
  'master/pwa/sw.js',
  'master/runtime-home-care.js',
  'master/runtime-enquadramento-global.js',
  'master/runtime-auditoria-modulos.js',
  'master/runtime-orcamento-pdf.js',
  'master/runtime-conceito-completo.js',
  'master/runtime-varredura-a.js',
  'master/runtime-viva.js',
  'master/runtime-gestao-alertas.js',
  'master/runtime-financeiro-simples.js',
  'master/runtime-contas-pagar-real.js'
];

const apiFiles=[
  'functions/api/data/[entity].js',
  'functions/api/health.js',
  'functions/api/payments.js',
  'functions/api/manual-payments.js',
  'functions/api/_lib/manual-payment.js',
  'functions/api/commands.js',
  'functions/api/client/commands.js',
  'functions/api/client/session.js',
  'functions/api/client/link.js',
  'functions/api/client/dashboard.js',
  'functions/api/payables.js',
  'functions/api/bank-reconciliation.js',
  'functions/api/_lib/bank-reconciliation.js',
  'functions/api/_lib/invoice-import.js',
  'functions/api/_lib/payables-analysis.js',
  'functions/api/drive/photo-upload.js',
  'functions/api/drive/photo-download.js',
  'functions/api/_lib/gateway-reference.js',
  'functions/api/_lib/gateway-rates.js',
  'functions/api/assistant.js',
  'functions/api/client-assistant.js',
  'functions/api/_lib/client-assistant-core.js',
  'functions/api/_lib/assistant-core.js',
  'functions/api/_lib/agenda-availability.js',
  'functions/api/_lib/agenda-reservations.js',
  'functions/api/_lib/google-calendar.js',
  'functions/api/whatsapp/availability.js',
  'functions/api/agenda-approvals.js',
  'functions/api/webhooks/asaas.js',
  'functions/api/_lib/anamnesis-media.js'
];

const dir=await mkdtemp(resolve(tmpdir(),'eddu-master-v46-check-'));
let count=0;
async function check(label,code){
  const p=resolve(dir,'script-'+(++count)+'-'+label+'.js');
  await writeFile(p,code);
  const r=spawnSync(process.execPath,['--check',p],{encoding:'utf8'});
  if(r.status!==0) throw new Error('JS SYNTAX FAILED in '+label+': '+(r.stderr||r.stdout));
}

const blocks=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(x=>x.trim());
for(let i=0;i<blocks.length;i++) await check('html-'+(i+1),blocks[i]);

for(const file of [...runtimeFiles,...apiFiles]){
  const code=await readFile(resolve(root,file),'utf8');
  if(/(?:V33|v33|fin33|eddu_v33)/i.test(stripEmbeddedDataImages(code)))
    throw new Error('Legacy version reference found in '+file);
  if(/@supabase|VITE_SUPABASE|supabase\.co/i.test(code))
    throw new Error('Legacy Supabase reference found in '+file);
  await check(file.replace(/[^a-z0-9]+/gi,'-'),code);
}

/* Órfãos registrados (auditoria 21/12/2026): todo master/*.js ou é
   injetado pelo build, ou é o cliente/entry de auth, ou está em
   master/ORPHAN_RUNTIMES.json com motivo. Runtime novo sem registro
   e órfão de volta ao build sem sair do registro falham o gate. */
{
  const buildSource=await readFile(resolve(root,'scripts','build.mjs'),'utf8');
  const runtimeBlock=buildSource.match(/const runtimeFiles=\[([\s\S]*?)\];/);
  if(!runtimeBlock) throw new Error('ORPHAN CHECK: runtimeFiles not found in scripts/build.mjs.');
  const injected=new Set([...runtimeBlock[1].matchAll(/'(master\/[^']+)'/g)].map(m=>m[1]));
  const registry=JSON.parse(await readFile(resolve(root,'master','ORPHAN_RUNTIMES.json'),'utf8'));
  const orphans=new Set((registry.orphans||[]).map(o=>o.file));
  const authFiles=new Set(['master/neon-auth-client.js','master/neon-auth-sdk-entry.js']);
  const masterJs=(await readdir(resolve(root,'master'))).filter(f=>f.endsWith('.js')).map(f=>'master/'+f);
  for(const file of masterJs){
    if(injected.has(file)&&orphans.has(file))
      throw new Error('ORPHAN CHECK: '+file+' is both injected and registered as orphan.');
    if(!injected.has(file)&&!authFiles.has(file)&&!orphans.has(file))
      throw new Error('ORPHAN CHECK: '+file+' is not injected by the build nor registered in master/ORPHAN_RUNTIMES.json.');
  }
  for(const file of orphans)
    if(!masterJs.includes(file)) throw new Error('ORPHAN CHECK: registered orphan missing on disk: '+file);
  console.log('ORPHAN RUNTIMES: PASS | injected='+injected.size+' | registeredOrphans='+orphans.size);
}

/* Smokes no gate (auditoria 21/12/2026): conceito + módulos rodam no
   master:check, sem depender de esbuild/dist. Smoke ausente é erro,
   não silêncio. */
for(const smoke of ['scripts/smoke-conceito-completo.mjs','scripts/smoke-auditoria-modulos.mjs','scripts/smoke-auditoria-backend.mjs','scripts/smoke-defeitos-producao-20261221.mjs','scripts/smoke-viva.mjs','scripts/smoke-fluxo-fluido.mjs','scripts/smoke-gestao-alertas.mjs','scripts/smoke-assistant.mjs','scripts/smoke-historico.mjs','scripts/smoke-conciliacao.mjs','scripts/smoke-financeiro-simples.mjs','scripts/smoke-contas-pagar-real.mjs']){
  if(!existsSync(resolve(root,smoke))) throw new Error('SMOKE GATE: missing '+smoke);
  const run=spawnSync(process.execPath,[resolve(root,smoke)],{cwd:root,encoding:'utf8'});
  if(run.stdout) process.stdout.write(run.stdout);
  if(run.status!==0){
    if(run.stderr) process.stderr.write(run.stderr);
    throw new Error('SMOKE GATE FAILED: '+smoke);
  }
}

await rm(dir,{recursive:true,force:true});
console.log('MASTER CHECK: PASS | htmlScripts='+blocks.length+' | runtimeFiles='+runtimeFiles.length+' | apiFiles='+apiFiles.length+' | matrix=86 | bytes='+Buffer.byteLength(html));
