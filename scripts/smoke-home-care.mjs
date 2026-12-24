// Smoke guia home care + termo de responsabilidade — núcleo puro com
// fixtures marcadas de teste; nenhum dado de produção, sem Neon.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { validateDocumentPayload, clientSafeDocument, validateTermSignature } from '../functions/api/_lib/home-care.js';

const source = await readFile(new URL('../master/runtime-home-care.js', import.meta.url), 'utf8');
const sandbox = { console, setTimeout, clearTimeout, Blob, atob }; // Blob/atob: existem no navegador (PDF com foto)
sandbox.window = sandbox;
sandbox.document = {
  readyState: 'complete',
  getElementById: () => null,
  createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
  head: { appendChild() {} }, body: { appendChild() {} },
  addEventListener() {}
};
sandbox.window.views = {};
vm.createContext(sandbox);
vm.runInContext(source, sandbox);

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };
const HC = sandbox.EDDU_HOME_CARE;
ok(HC && Array.isArray(HC.CATALOG), 'catálogo exposto');

// Catálogo do Carlos
const names = HC.CATALOG.map(i => i.name).join(' | ');
for (const frag of ['amarelinho', 'azulzinho', 'rosinha', 'Elseve', 'Blindagem Novex', 'Liso Mágico', 'Óleo de argan Inoar', 'Touca de cetim', 'abacate', 'semente de uva', 'embalagem grande'])
  ok(names.includes(frag), 'catálogo tem ' + frag);
const shampoos = HC.CATALOG.filter(i => i.category.startsWith('Shampoo'));
ok(shampoos.length === 4 && shampoos.every(i => /só infantil/i.test(i.warning)), 'shampoo só infantil em todos');
ok(shampoos[0].warning.includes('ftalatos') && shampoos[0].warning.includes('petrolato'), 'ressalva tóxicos');
ok(shampoos[0].warning.includes('extremamente suave') && shampoos[0].warning.includes('adstringente'), 'bebê mais seguro que criança');
const novex = HC.CATALOG.find(i => i.id === 'leavein-novex-blindagem');
ok(novex.image.startsWith('https://embelleze.com/') && novex.link.startsWith('https://embelleze.com/'), 'Novex imagem+link oficiais');
ok(HC.CATALOG.find(i => i.id === 'mascara-lowell-liso-magico').image.includes('ikesaki'), 'máscara Lowell com imagem real');
ok(HC.CATALOG.find(i => i.id === 'oleo-argan-inoar').link.includes('inoar.com'), 'Inoar link oficial');
ok(HC.CATALOG.every(i => !i.link || i.link.startsWith('https://')), 'nenhum link inventado/sem https');
ok(HC.CATALOG.find(i => i.id === 'oleo-abacate-mar-piscina').warning.includes('colorido ou loiro'), 'abacate proibido p/ colorido/loiro');

// Regras/seções
const sectionText = HC.SECTIONS.map(s => s.title + s.body).join(' ');
for (const frag of ['próxima sessão', 'terça', '100%', 'nunca sem', 'dilata a cutícula', 'molhe o cabelo', 'hidratação', 'condicionador', 'enxágue', 'finalize'])
  ok(sectionText.includes(frag), 'regra: ' + frag);
ok(HC.THERAPY_NEEDS.length === 5, '5 necessidades da terapia');
const therapyText = HC.THERAPY_NEEDS.map(t => t.text).join(' ');
for (const frag of ['resistência', 'porosidade', 'corte químico', 'aminoácidos', '1 mês'])
  ok(therapyText.includes(frag), 'terapia: ' + frag);

// Guia montado (fixture)
const guide = HC.buildGuidePayload({
  clientName: 'Cliente Teste Silva',
  itemIds: ['shampoo-johnson-amarelinho', 'leavein-novex-blindagem', 'oleo-argan-puro-grande', 'inexistente'],
  customItems: [{ name: 'Item personalizado teste', detail: 'detalhe', how: 'usar assim' }, { name: '  ' }],
  sectionIds: HC.SECTIONS.map(s => s.id),
  therapyIds: ['resistencia', 'transformacao'],
  notes: 'Recado teste'
});
ok(guide.kind === 'home_care_guide' && guide.items.length === 4, 'guia snapshot ignora id inválido e custom vazio');
ok(guide.sections.some(s => s.id === 'seu-fio' && s.body.includes('resistência')), 'seção personalizada do fio');
const guideHtml = HC.guideDocHtml(guide);
ok(guideHtml.includes('ED &amp; DU') && guideHtml.includes('Home Care') && guideHtml.includes('da Cliente') && guideHtml.includes('embelleze.com'), 'documento bonito com identidade e imagem');
ok(!guideHtml.includes('<script'), 'documento sem script');
const wa = HC.guideWhatsAppText(guide);
ok(wa.includes('shampoo só infantil') && wa.includes('Documentos no seu app'), 'WhatsApp do guia com regras e app');

// Termo completo
const term = HC.buildTermPayload({
  clientName: 'Cliente Teste Silva', procedure: 'descoloração',
  risks: ['fio fraco nas pontas', ''], recommendation: 'recuperar 1 mês antes'
});
ok(term.kind === 'responsibility_term' && term.risks_identified.length === 1, 'termo com riscos');
for (const frag of ['TERMO DE RESPONSABILIDADE', 'RISCOS IDENTIFICADOS', 'quer realizar o procedimento assim mesmo', 'assume a responsabilidade', 'advogado', 'não é parecer jurídico', 'ASSINATURA'])
  ok(term.text.includes(frag), 'termo: ' + frag);
ok(HC.termWhatsAppText(term).includes('documentos do seu app'), 'WhatsApp do termo aponta p/ app');
ok(HC.termDocHtml({ payload: term }).includes('Aguardando assinatura'), 'termo aguardando assinatura');
ok(HC.termDocHtml({ payload: { ...term, signature: { typed_name: 'Cliente Teste Silva', signed_at: '2026-12-15T12:00:00Z' } }, signed_at: '2026-12-15T12:00:00Z' }).includes('Assinado'), 'termo assinado mostra registro');

// Validação servidor (terms sem DDL novo)
ok(validateDocumentPayload({ client_id: 'c1', payload: guide }) === null, 'guia válido no servidor');
ok(validateDocumentPayload({ payload: guide }) === 'DOCUMENT_CLIENT_REQUIRED', 'guia sem cliente recusa');
ok(validateDocumentPayload({ client_id: 'c1', payload: { ...guide, items: [] } }) === 'GUIDE_ITEMS_REQUIRED', 'guia sem itens recusa');
ok(validateDocumentPayload({ client_id: 'c1', payload: { ...guide, items: [{ name: 'x', link: 'http://inseguro' }] } }) === 'GUIDE_ITEM_LINK_INVALID', 'link não-https recusa');
ok(validateDocumentPayload({ client_id: 'c1', payload: term }) === null, 'termo válido no servidor');
ok(validateDocumentPayload({ client_id: 'c1', payload: { ...term, text: 'curto' } }) === 'TERM_TEXT_REQUIRED', 'termo curto recusa');
ok(validateDocumentPayload({ client_id: 'c1', payload: { ...term, text: 'x'.repeat(500) } }) === 'TERM_LAWYER_NOTICE_REQUIRED', 'termo sem aviso advogado recusa');
ok(validateDocumentPayload({ client_id: 'c1', payload: { kind: 'responsibility_term', procedure: 'x', template: 'responsibility_chemical_legacy' } }) === null, 'termo legado da agenda não quebra');
ok(validateDocumentPayload({ payload: {} }) === null, 'termo antigo sem kind segue');

// Saída segura p/ cliente + assinatura
const safe = clientSafeDocument({ id: 'd1', client_id: 'c1', status: 'sent', payload: { ...guide, internal_note: 'segredo equipe' } });
ok(safe.payload.kind === 'home_care_guide' && !('internal_note' in safe.payload), 'cliente não vê campo interno');
ok(clientSafeDocument({ id: 'd2', client_id: 'c1', payload: term }).payload.text.includes('advogado'), 'cliente vê texto completo do termo');
ok(validateTermSignature({ agree: true, typed_name: 'cliente teste silva' }, 'Cliente Teste Silva') === null, 'assinatura nome igual (caixa) ok');
ok(validateTermSignature({ agree: false, typed_name: 'Cliente Teste Silva' }, 'Cliente Teste Silva') === 'TERM_AGREE_REQUIRED', 'sem aceite não assina');
ok(validateTermSignature({ agree: true, typed_name: 'Outra Pessoa' }, 'Cliente Teste Silva') === 'TERM_TYPED_NAME_MISMATCH', 'nome diferente não assina');

// Fiação nas telas/APIs (texto-fonte)
const dash = await readFile(new URL('../functions/api/client/dashboard.js', import.meta.url), 'utf8');
ok(dash.includes('sign_term') && dash.includes('client_id=${clients[0].id}') && dash.includes('signed_at IS NULL'), 'assinatura escopada à cliente, uma vez só');
ok(dash.includes('documents:documentRows.map(clientSafeDocument)'), 'dashboard entrega documentos da cliente');
const portal = await readFile(new URL('../master/runtime-client-portal.js', import.meta.url), 'utf8');
ok(portal.includes('data.terms=Array.isArray(payload.documents)'), 'portal carrega documentos');
ok(source.includes("insert('terms'") && source.includes('edduOpenHomeCare') && source.includes('wa.me/55'), 'grava em terms + WhatsApp');
ok(!/localStorage|sessionStorage/.test(source), 'sem persistência local como banco');


// Termo processo químico v3 (21/12): consentimento informado completo
const term3 = HC.buildTermPayload({
  clientName: 'Cliente Teste Silva', procedure: 'descoloração + coloração',
  risks: ['fio fraco nas pontas'], recommendation: 'recuperar 1 mês antes',
  chemicalHistory: 'progressiva em casa há 6 meses', allergies: 'sem alergia conhecida',
  strandTest: 'Aprovado com ressalva — resistiu, mas exige cautela/etapas',
  sensitivityTest: 'Feito — sem reação no período observado', professionalName: 'Edgard'
});
ok(term3.version === 3 && term3.template === 'responsibility_chemical_v3', 'termo v3 processo químico');
for (const frag of ['PROCESSO QUÍMICO CAPILAR','CONSENTIMENTO INFORMADO','Código de Defesa do Consumidor','art. 6º','dever de informação',
  'TESTE DE MECHA','Aprovado com ressalva','HISTÓRICO QUÍMICO DECLARADO','progressiva em casa há 6 meses',
  'ALERGIA, SAÚDE','sem alergia conhecida','corte químico','RISCO COMPARTILHADO','quer realizar o procedimento assim mesmo',
  'assume a responsabilidade','NÃO é renúncia genérica','arts. 14, 20, 25 e 51','LGPD','não autoriza publicar imagem',
  'imprimir/salvar em PDF','foro do domicílio da consumidora','revisado por advogado','não é parecer jurídico','ASSINATURA'])
  ok(term3.text.includes(frag), 'termo v3: ' + frag);
ok(term3.text.length > 4000 && term3.text.length < 20000, 'termo v3 completo e dentro do limite do servidor (' + term3.text.length + ')');
ok(validateDocumentPayload({ client_id: 'c1', payload: term3 }) === null, 'termo v3 válido no servidor');
const safe3 = clientSafeDocument({ id: 'd3', client_id: 'c1', payload: term3 });
ok(safe3.payload.strand_test.includes('ressalva') && safe3.payload.chemical_history.includes('progressiva') &&
   safe3.payload.allergies_health.includes('alergia') && safe3.payload.professional_name === 'Edgard',
   'cliente recebe campos do consentimento estruturados');
ok(HC.termWhatsAppText(term3).includes('teste de mecha') && HC.termWhatsAppText(term3).includes('PDF'), 'WhatsApp termo v3: mecha + PDF');
for (const frag of ['edduTermChemicalHistory','edduTermAllergies','edduTermStrandTest','edduTermSensitivityTest','edduTermProfessional','data-eddu-print-doc'])
  ok(source.includes(frag), 'formulário termo: ' + frag);


// Fotos reais + plano de sessões (24/12/2026, padrão Vanessa)
for (const item of HC.CATALOG) {
  if (item.id === 'shampoo-infantil-outra-marca') { ok(!HC.photoFor(item), 'outra marca sem foto de propósito'); continue; }
  ok((HC.photoFor(item) || '').startsWith('data:image/jpeg;base64,'), 'foto real embutida: ' + item.id);
}
const guideFoto = HC.buildGuidePayload({
  clientName: 'Vanessa Teste', sessions: 4,
  itemIds: HC.CATALOG.map(i => i.id),
  sectionIds: HC.SECTIONS.map(x => x.id), therapyIds: ['resistencia']
});
ok(guideFoto.sessions === 4 && HC.guideSessions(guideFoto) === 4, 'plano de 4 sessões no payload');
ok(guideFoto.sections.some(x => x.id === 'plano-sessoes' && x.body.includes('4 sessões de terapia indicadas para você, Vanessa')), 'seção do plano com nome e nº de sessões');
ok(guideFoto.items.every(i => !i.image || i.image.startsWith('https://')), 'payload p/ Neon sem foto data: (só id/https)');
ok(validateDocumentPayload({ client_id: 'c1', payload: guideFoto }) === null, 'guia com fotos+sessões válido no servidor');
const safeFoto = clientSafeDocument({ id: 'd9', client_id: 'c1', payload: guideFoto });
ok(safeFoto.payload.sessions === 4, 'cliente recebe nº de sessões');
ok(safeFoto.payload.items.every(i => i.id), 'cliente recebe id de cada item (foto resolvida no app)');
const htmlFoto = HC.guideDocHtml(safeFoto.payload);
ok((htmlFoto.match(/data:image\/jpeg/g) || []).length >= 12, 'prévia/cliente: foto em cada produto do catálogo');
ok(htmlFoto.includes('4 sessões de terapia') && htmlFoto.includes('Home Care'), 'documento mostra plano de sessões');
ok(HC.guideWhatsAppText(guideFoto).includes('4 sessões de terapia'), 'WhatsApp mostra plano de sessões');
const pdfFoto = HC.buildGuidePdf(guideFoto);
ok(pdfFoto.pages >= 3 && pdfFoto.text.includes('/DCTDecode') && pdfFoto.text.includes('/XObject'), 'PDF com foto embutida (XObject JPEG)');
ok(pdfFoto.text.includes('SEU PLANO DE TERAPIA') && pdfFoto.text.includes('4 sess'), 'PDF mostra plano de sessões');
ok(HC.buildGuidePayload({ clientName: 'X', itemIds: ['oleo-argan-inoar'], sessions: 999 }).sessions === null, 'sessões fora da faixa não grava');

console.log(`smoke-home-care: PASS (${n} checks)`);
