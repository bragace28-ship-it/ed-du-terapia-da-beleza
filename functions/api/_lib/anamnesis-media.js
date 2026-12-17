// ED & DU — referências de mídia da anamnese (antes/depois, vídeo, fotos).
// Regra dura: no Neon só entra REFERÊNCIA (ID do arquivo no Drive do salão,
// vínculo com o atendimento ou marcador de pendência) — nunca base64/data URL
// da foto. A foto em si vive no Google Drive da conta dedicada do salão.
// Área exclusiva do profissional (relato/análise em `analysis`, fórmula e
// anotações privadas) NUNCA vai para o cliente: clientSafeAnamnesis é a única
// forma de anamnese que pode sair para o app do cliente.

export const DRIVE_REF_RE = /^drive(-before|-after|-video)?:[A-Za-z0-9_-]{10,}$/;
export const APPOINTMENT_REF_RE = /^appointment:[A-Za-z0-9-]{1,64}$/;
// pending:<tipo>:<nome do arquivo codificado> — a mídia foi escolhida mas não
// subiu (Drive não configurado ou falha). Fica visível na ficha do
// profissional com caminho para tentar de novo; nunca some em silêncio.
export const PENDING_REF_RE = /^pending:(before|after|video|photo):(.{1,160})$/;

export function isValidAnamnesisRef(ref) {
  return typeof ref === 'string' && ref.length <= 220 &&
    (DRIVE_REF_RE.test(ref) || APPOINTMENT_REF_RE.test(ref) || PENDING_REF_RE.test(ref));
}

export function validateAnamnesisFiles(files) {
  if (!Array.isArray(files) || files.length > 40) return false;
  return files.every(isValidAnamnesisRef);
}

export function isValidGalleryRef(ref) {
  return ref == null || ref === '' ||
    (typeof ref === 'string' && /^drive:[A-Za-z0-9_-]{10,}$/.test(ref));
}

export function pendingRef(kind, filename) {
  const name = encodeURIComponent(String(filename || 'arquivo').slice(0, 100));
  return 'pending:' + kind + ':' + name;
}

export function parsePendingRef(ref) {
  const m = PENDING_REF_RE.exec(String(ref || ''));
  if (!m) return null;
  let filename = m[2];
  try { filename = decodeURIComponent(m[2]); } catch { /* mantém cru */ }
  return { kind: m[1], filename };
}

const PENDING_LABELS = {
  before: 'Foto antes',
  after: 'Foto depois',
  video: 'Vídeo do atendimento',
  photo: 'Foto'
};
export function pendingLabel(kind) {
  return PENDING_LABELS[kind] || 'Arquivo';
}

// Visão do cliente: só a nota feita para ele (objective), a data, o vínculo
// com o atendimento e as mídias já enviadas ao Drive. Sem analysis (relato
// do dia + análise profissional), sem fórmula, sem anotações, sem pendências
// internas do salão.
export function clientSafeAnamnesis(row) {
  if (!row || typeof row !== 'object') return null;
  const files = (Array.isArray(row.files) ? row.files : [])
    .filter(ref => typeof ref === 'string' &&
      (DRIVE_REF_RE.test(ref) || APPOINTMENT_REF_RE.test(ref)));
  return {
    id: row.id,
    client_id: row.client_id,
    objective: row.objective || '',
    files,
    created_at: row.created_at || null
  };
}

export function clientSafeGalleryRow(row) {
  if (!row || typeof row !== 'object') return null;
  return {
    id: row.id,
    client_id: row.client_id,
    title: row.title || '',
    caption: row.caption || '',
    before_ref: isValidGalleryRef(row.before_ref) ? (row.before_ref || null) : null,
    after_ref: isValidGalleryRef(row.after_ref) ? (row.after_ref || null) : null,
    collage_ref: isValidGalleryRef(row.collage_ref) ? (row.collage_ref || null) : null,
    created_at: row.created_at || null
  };
}
