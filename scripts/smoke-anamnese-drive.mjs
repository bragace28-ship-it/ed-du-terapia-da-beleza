// Smoke da Etapa 3 (15/12/2026): anamnese com antes/depois + fotos no Drive.
// Uso: node scripts/build.mjs && node scripts/smoke-anamnese-drive.mjs
// Cobre: separação profissional × cliente (servidor e tela), estado sem
// credencial honesto (503 + pendência visível com retry), compressão/limites
// e referência salva sem base64. Não toca em Neon, Drive ou gateway reais:
// as funções de API são exercitadas com env vazio / fakes locais.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import vm from 'node:vm';
import {
  clientSafeAnamnesis, clientSafeGalleryRow, validateAnamnesisFiles,
  isValidGalleryRef, pendingRef, parsePendingRef
} from '../functions/api/_lib/anamnesis-media.js';

const root = process.cwd();
const built = await readFile(resolve(root, 'dist/index.html'), 'utf8');
const runtime = await readFile(resolve(root, 'master/runtime-anamnese-drive.js'), 'utf8');
const dashboard = await readFile(resolve(root, 'functions/api/client/dashboard.js'), 'utf8');
const dataApi = await readFile(resolve(root, 'functions/api/data/[entity].js'), 'utf8');
const uploadApi = await readFile(resolve(root, 'functions/api/drive/photo-upload.js'), 'utf8');
const portal = await readFile(resolve(root, 'master/runtime-client-portal.js'), 'utf8');

let pass = 0, fail = 0;
const check = (label, ok) => {
  if (ok) { pass++; console.log('  ok  ' + label); }
  else { fail++; console.log('  FALHOU  ' + label); }
};

/* ---------- 1. separação profissional × cliente (servidor) ---------- */
const fullRow = {
  id: 'a1', client_id: 'c1', objective: 'Nota para a cliente',
  analysis: 'Relato do dia: quebra. Análise: risco químico.',
  private_formula: '7.3 + oxidante 20vol', private_notes: 'não mostrar',
  files: ['appointment:appt-1', 'drive-before:ABCDEFGHIJ1234567890',
    'drive-after:ABCDEFGHIJ1234567891', 'drive-video:ABCDEFGHIJ1234567892',
    'pending:after:depois.jpg'],
  created_at: '2026-12-15T10:00:00Z'
};
const safe = clientSafeAnamnesis(fullRow);
check('cliente: recebe a nota feita para ele', safe.objective === 'Nota para a cliente');
check('cliente: NÃO recebe relato/análise', !('analysis' in safe));
check('cliente: NÃO recebe fórmula', !('private_formula' in safe));
check('cliente: NÃO recebe anotações privadas', !('private_notes' in safe));
check('cliente: recebe antes/depois/vídeo já no Drive',
  safe.files.includes('drive-before:ABCDEFGHIJ1234567890') &&
  safe.files.includes('drive-after:ABCDEFGHIJ1234567891') &&
  safe.files.includes('drive-video:ABCDEFGHIJ1234567892'));
check('cliente: pendência interna não vaza', !safe.files.some(f => f.startsWith('pending:')));
check('dashboard: nem seleciona campos exclusivos',
  !/SELECT[^;]*\b(analysis|private_formula|private_notes)\b[^;]*FROM public\.anamneses/.test(dashboard) &&
  dashboard.includes('clientSafeAnamnesis') && dashboard.includes('clientSafeGalleryRow'));
check('dashboard: escopo é o próprio cliente',
  dashboard.includes('FROM public.anamneses WHERE client_id=${client.id}') &&
  dashboard.includes('FROM public.before_after_gallery WHERE client_id=${client.id}'));
const safeGallery = clientSafeGalleryRow({
  id: 'g1', client_id: 'c1', title: 'T', caption: 'C',
  before_ref: 'drive:ABCDEFGHIJ1234567890', after_ref: 'data:image/jpeg;base64,AAAA',
  collage_ref: null, created_at: null
});
check('galeria do cliente: ref base64 é anulada', safeGallery.after_ref === null && safeGallery.before_ref.startsWith('drive:'));

/* ---------- 2. referência sem base64 (servidor recusa) ---------- */
check('refs válidas aceitas', validateAnamnesisFiles(fullRow.files));
check('base64 recusado', !validateAnamnesisFiles(['data:image/jpeg;base64,/9j/4AAQSkZJRg==']));
check('texto livre recusado', !validateAnamnesisFiles(['foto da cliente.jpg']));
check('lista gigante recusada', !validateAnamnesisFiles(Array(41).fill('drive:ABCDEFGHIJ1234567890')));
check('galeria: null e drive: aceitos, base64 não',
  isValidGalleryRef(null) && isValidGalleryRef('drive:ABCDEFGHIJ1234567890') &&
  !isValidGalleryRef('data:image/png;base64,AAAA'));
check('API de dados valida mídia da anamnese e da galeria',
  dataApi.includes('validateAnamnesisFiles') && dataApi.includes('INVALID_MEDIA_REFERENCE'));
check('pendência: marcador vai e volta com nome do arquivo',
  parsePendingRef(pendingRef('after', 'depois da cliente.jpg')).filename === 'depois da cliente.jpg' &&
  parsePendingRef(pendingRef('video', 'v.mp4')).kind === 'video');

/* ---------- 3. estado sem credencial: honesto, sem fingir ---------- */
// A rota de upload importa @neondatabase/serverless; sem node_modules o
// import falha — nesse caso vale a conferência de fonte abaixo.
let uploadModule = null;
try { uploadModule = await import('../functions/api/drive/photo-upload.js'); } catch { /* sem deps locais */ }
if (uploadModule) {
  const post = await uploadModule.onRequestPost({
    request: new Request('https://app.exemplo/api/drive/photo-upload', { method: 'POST' }), env: {}
  });
  const postBody = await post.json();
  check('sem credencial: POST responde 503 DRIVE_NOT_CONFIGURED',
    post.status === 503 && postBody.error === 'DRIVE_NOT_CONFIGURED' && /pendente/.test(postBody.message || ''));
  const get = await uploadModule.onRequestGet({
    request: new Request('https://app.exemplo/api/drive/photo-upload'), env: {}
  });
  const getBody = await get.json();
  check('sem credencial: status diz configured:false sem expor segredo',
    get.status === 200 && getBody.configured === false && !JSON.stringify(getBody).match(/SECRET|TOKEN|CLIENT_ID/));
} else {
  check('sem credencial: 503 honesto na fonte (deps ausentes p/ executar)',
    uploadApi.includes('DRIVE_NOT_CONFIGURED') && uploadApi.includes('configured: false'));
}
check('tela avisa o estado do Drive antes da foto',
  runtime.includes('edduDriveStatus') && runtime.includes('Drive do salão ainda não está ligado'));
check('falha de envio vira pendência visível com retry',
  runtime.includes('pendingRef(') && runtime.includes('edduRetryPendingMedia') &&
  runtime.includes('Mídia pendente de envio ao Drive') && runtime.includes('edduRetryGalleryPhoto'));
check('runtime no artefato construído', built.includes('EDDU_ANAMNESE_DRIVE_RUNTIME_READY'));

/* ---------- 4. tela: separação e histórico completo ---------- */
const clientViewStart = runtime.indexOf('window.views.clientAnamnesis');
const clientView = runtime.slice(clientViewStart, runtime.indexOf('var originalGallery', clientViewStart));
check('visão do cliente: sem analysis/fórmula/anotações',
  clientView.length > 0 && !clientView.includes('row.analysis') && !clientView.includes('.analysis') &&
  !clientView.includes('private_formula') && !clientView.includes('private_notes'));
check('visão do cliente: nota + antes/depois + vídeo + outras fotos',
  clientView.includes('a.objective') && clientView.includes('drive-before:') &&
  clientView.includes('drive-video:') && clientView.includes('photosHtml'));
check('detalhe do profissional: nota, relato/análise, fórmula, anotações, mídia e pendência',
  runtime.includes('Área exclusiva do profissional') && runtime.includes('row.private_formula') &&
  runtime.includes('row.private_notes') && runtime.includes('pendingHtml(row)'));
check('formulário: relato do dia e área exclusiva rotulados',
  runtime.includes('Relato do dia — como está o cabelo hoje') &&
  runtime.includes('O que o cliente vê') && runtime.includes('Área exclusiva do profissional'));
check('portal do cliente recebe anamneses/galeria do dashboard',
  portal.includes('data.anamneses=') && portal.includes('data.beforeAfterGallery='));

/* ---------- 5. compressão e limites (runtime em sandbox) ---------- */
const sandbox = {
  console,
  document: { getElementById: () => null, createElement: () => ({}) },
  fetch: async () => { throw new Error('sem rede no smoke'); }
};
sandbox.window = sandbox;
sandbox.window.views = {};
vm.createContext(sandbox);
vm.runInContext(runtime, sandbox);
check('runtime carrega e expõe pendência', sandbox.window.EDDU_ANAMNESE_DRIVE_RUNTIME_READY === true &&
  typeof sandbox.window.edduAnamnesisPendingRef === 'function');
check('compressão: teto de 1280px e redução progressiva na fonte',
  runtime.includes('[1280, 0.82]') && runtime.includes('MAX_PHOTO_BYTES') && runtime.includes('MAX_ORIGINAL_BYTES'));
let rejectedNonImage = false;
try { await sandbox.window.edduCompressPhoto({ name: 'doc.pdf', type: 'application/pdf', size: 10 }); }
catch (e) { rejectedNonImage = /não é foto/.test(e.message); }
check('compressão: arquivo que não é foto é recusado em português', rejectedNonImage);
let rejectedHuge = false;
try { await sandbox.window.edduCompressPhoto({ name: 'gigante.jpg', type: 'image/jpeg', size: 26 * 1024 * 1024 }); }
catch (e) { rejectedHuge = /grande demais/.test(e.message); }
check('compressão: foto original acima de 25 MB é recusada', rejectedHuge);
check('vídeo: limite de 32 MB mantido no servidor',
  uploadApi.includes('32 * 1024 * 1024') && uploadApi.includes('VIDEO_TOO_LARGE'));
check('foto: limite de 8 MB mantido no servidor', uploadApi.includes('MAX_BYTES = 8 * 1024 * 1024'));


/* ---------- 6. ligações Drive: passo exato, sem fingir ligado (21/12) ---------- */
const steps = sandbox.window.edduDriveConnectionSteps || [];
check('Drive: passo a passo OAuth com 10 passos', steps.length === 10);
const stepsText = steps.join(' ');
for (const frag of ['drive.google.com','console.cloud.google.com','Google Drive API','Publicar app',
  'oauthplayground','Use your own OAuth credentials','https://www.googleapis.com/auth/drive',
  'Exchange authorization code for tokens','ed-du-terapia-da-beleza','GOOGLE_DRIVE_CLIENT_ID',
  'GOOGLE_DRIVE_CLIENT_SECRET','GOOGLE_DRIVE_REFRESH_TOKEN','GOOGLE_DRIVE_FOLDER_ID','Conferir agora'])
  check('Drive passo: ' + frag, stepsText.includes(frag));
const htmlOff = sandbox.window.edduDriveConnectionHtml({ configured: false, folderConfigured: false });
check('Drive desligado: diz NÃO ligado e mostra passo a passo',
  htmlOff.includes('ainda NÃO está ligado') && htmlOff.includes('Passo a passo') && !htmlOff.includes('Drive ligado.'));
const htmlOn = sandbox.window.edduDriveConnectionHtml({ configured: true, folderConfigured: true });
check('Drive ligado: só afirma com configured:true do servidor',
  htmlOn.includes('Drive ligado.') && htmlOn.includes('pasta das fotos está configurada'));
check('Drive: entrada em Configurações + banner da anamnese apontam p/ ligações',
  runtime.includes("openSheet(\\'driveConnection\\')") && runtime.includes('Ligações — Google Drive') &&
  runtime.includes('Ver o passo a passo para ligar o Drive'));
check('Drive: segredo nunca no chat está escrito na tela', htmlOff.includes('Segredo nunca vai no chat'));

console.log('\\nSmoke anamnese + Drive: ' + pass + ' ok, ' + fail + ' falha(s)');
if (fail) process.exit(1);
