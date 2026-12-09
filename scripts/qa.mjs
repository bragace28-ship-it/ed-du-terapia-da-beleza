import {readFile} from 'node:fs/promises';
import {gatewayReference} from '../functions/api/_lib/gateway-reference.js';

const html = await readFile('dist/index.html','utf8');
const release = JSON.parse(await readFile('dist/version.json','utf8'));
const legacyFree=html.replace(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/gi,'');
const commandApiSource = await readFile('functions/api/commands.js','utf8');
const neonJwtHelperSource = await readFile('functions/api/_lib/neon-jwt.js','utf8');
const clientCommandApiSource = await readFile('functions/api/client/commands.js','utf8');
const agendaWorkflowSource = await readFile('master/runtime-agenda-workflow.js','utf8');
const agendaSyncSource = await readFile('master/runtime-agenda-sync.js','utf8');
const commandRuntimeSource = await readFile('master/runtime-command-operations.js','utf8');
const authRuntimeSource = await readFile('master/neon-auth-client.js','utf8');
const neonBridgeSource = await readFile('master/neon-live-bridge.js','utf8');
const dataApiSource = await readFile('functions/api/data/[entity].js','utf8');
const wranglerSource = await readFile('wrangler.toml','utf8');
const paymentApiSource = await readFile('functions/api/payments.js','utf8');
const commandCheckoutSource = await readFile('master/runtime-real-checkout.js','utf8');
const payablesRuntimeSource = await readFile('master/runtime-payables-dashboard.js','utf8');
const clientPortalRuntimeSource = await readFile('master/runtime-client-portal.js','utf8');
const payablesApiSource = await readFile('functions/api/payables.js','utf8');
const clientSessionApiSource = await readFile('functions/api/client/session.js','utf8');
const clientLinkApiSource = await readFile('functions/api/client/link.js','utf8');
const clientDashboardApiSource = await readFile('functions/api/client/dashboard.js','utf8');
const picpayGatewayMigrationSource = await readFile('db/006_picpay_gateway_config.sql','utf8');

const commandApiSourceForQA = await readFile('functions/api/commands.js','utf8');


if (!authRuntimeSource.includes('window.EDDU_PUBLIC_DEV_MODE = false;') || authRuntimeSource.includes('PUBLIC_DEV_MODE = true') || authRuntimeSource.includes('publicDevelopment:true'))
  throw new Error('Production Neon Auth must use a real signed-in session, never a fabricated development administrator.');
if (neonBridgeSource.includes('EDDU_PUBLIC_DEV_MODE') || !neonBridgeSource.includes("if (!authToken) throw new Error('NEON_SESSION_TOKEN_UNAVAILABLE')"))
  throw new Error('Neon bridge must require a real bearer token for every API request.');
if (dataApiSource.includes('EDDU_PUBLIC_DEV_MODE') || commandApiSource.includes('EDDU_PUBLIC_DEV_MODE') || wranglerSource.includes('EDDU_PUBLIC_DEV_MODE ='))
  throw new Error('Unauthenticated public development bypass must not exist in production APIs or configuration.');
if (commandRuntimeSource.includes('EDDU_PUBLIC_DEV_MODE') || !commandRuntimeSource.includes('if(!token)throw new Error('))
  throw new Error('Command writes must require a verified Neon Auth session.');

if (!agendaSyncSource.includes('async function requireSession()') || !agendaSyncSource.includes('await requireSession();'))
  throw new Error('Agenda writes must refresh the Neon session instead of trusting a stale session flag.');
if (!authRuntimeSource.includes('client.auth.signIn.email') || !authRuntimeSource.includes('showLogin();'))
  throw new Error('Neon Auth login must remain enabled for staff access.');
if (!paymentApiSource.includes("import { getNeonAuthUser } from './_lib/neon-jwt.js';") || !paymentApiSource.includes('return getNeonAuthUser(request,env);') || !neonJwtHelperSource.includes('catch(error)') || !neonJwtHelperSource.includes('return null;'))
  throw new Error('Payment auth validation must use the shared Neon JWT verifier and fail closed when token validation fails.');
if (!authRuntimeSource.includes('client.auth.signIn.email') || !authRuntimeSource.includes('showLogin();'))
  throw new Error('Neon Auth login must remain enabled for staff access.');
if (!paymentApiSource.includes("import { getNeonAuthUser } from './_lib/neon-jwt.js';") || !paymentApiSource.includes('return getNeonAuthUser(request,env);') || !neonJwtHelperSource.includes('catch(error)') || !neonJwtHelperSource.includes('return null;'))
  throw new Error('Payment auth validation must use the shared Neon JWT verifier and fail closed when token validation fails.');
if (!commandRuntimeSource.includes('await window.EDDU_NEON_REFRESH_SESSION()'))
  throw new Error('Command operations must refresh the Neon session before checking sync state.');

if (!payablesRuntimeSource.includes('EDDU_PAYABLES_RUNTIME_READY') || !payablesRuntimeSource.includes("'/api/payables'"))
  throw new Error('Payables dashboard must use the authenticated Neon API.');
if (!html.includes('EDDU_PAYABLES_RUNTIME_READY'))
  throw new Error('Payables dashboard runtime is missing from the built MASTER artifact.');
if (!payablesApiSource.includes('public.payable_payments') || !payablesApiSource.includes('PAYMENT_EXCEEDS_BALANCE_OR_ACCOUNT_CLOSED') || !payablesApiSource.includes("status='Cancelada'"))
  throw new Error('Payables API must persist partial payments, cancellation and protected hard delete.');
if (!payablesApiSource.includes('public.financial_transactions'))
  throw new Error('Payables must update the consolidated financial ledger.');
if (!dataApiSource.includes("'classification','paid_amount','cancelled_at','cancelled_reason','attachment_ref'"))
  throw new Error('Generic Neon persistence must accept all new payables columns.');
if (!clientDashboardApiSource.includes('CLIENT_ROLE_REQUIRED') || !clientDashboardApiSource.includes('isLinkedClient(sql,user)'))
  throw new Error('Client dashboard and notice mutations must require an active linked client role.');
if (!clientCommandApiSource.includes('CLIENT_ROLE_REQUIRED') || !clientCommandApiSource.includes("lower(role) IN ('client','cliente')"))
  throw new Error('Client checkout inbox must require the active client application role.');
if (!neonBridgeSource.includes("['client','client_unlinked','client_unverified'].includes"))
  throw new Error('All client account states must be excluded from the professional data synchronization.');
if (!paymentApiSource.includes("INSERT INTO public.notifications") || !paymentApiSource.includes("'payment_request'"))
  throw new Error('Checkout creation must notify an already-linked customer.');

if (!authRuntimeSource.includes('EDDU_NEON_SIGNUP') || !authRuntimeSource.includes('EDDU_NEON_VERIFY_EMAIL'))
  throw new Error('Client account creation must verify the customer email.');
if (!clientSessionApiSource.includes('emailVerified') || !clientSessionApiSource.includes('clientLinked'))
  throw new Error('Client session must verify and classify the authenticated account.');
if (!clientLinkApiSource.includes('CLIENT_ALREADY_LINKED_TO_ANOTHER_LOGIN') || !clientLinkApiSource.includes('user_id'))
  throw new Error('Client link must prevent account takeover and bind the authenticated user.');
if (!clientDashboardApiSource.includes('WHERE a.client_id=') || !clientDashboardApiSource.includes('WHERE user_id='))
  throw new Error('Client dashboard must scope appointments and notices to the signed-in client.');
if (!clientCommandApiSource.includes('cl.user_id::text=') || clientCommandApiSource.includes('lower(COALESCE(cl.email'))
  throw new Error('Client checkout inbox must require a verified linked client record.');
if (!clientPortalRuntimeSource.includes('EDDU_CLIENT_PORTAL_RUNTIME_READY') || !neonBridgeSource.includes('CLIENT_PROFILE_REQUIRES_SCOPED_API'))
  throw new Error('Client app must use the scoped API instead of the professional data bridge.');

if (/(?:V33|v33|fin33|eddu_v33)/i.test(legacyFree))
  throw new Error('Legacy version reference found in built Master artifact.');

for (const token of ['ED & DU','Terapia da Beleza']) {
  if (!html.includes(token)) throw new Error('Required Master marker missing: '+token);
}
if (release.runtimeAuthority !== 'MASTER_ONLY' || release.artifact !== 'MASTER')
  throw new Error('Release identity is not canonical Master.');
const pageTitle=(html.match(new RegExp('<title>([^<]*)</title>','i'))||[])[1]||'';
if (/Teste Local/i.test(pageTitle)) throw new Error('Production title still says Teste Local.');
if (/sk_(?:live|test)_[A-Za-z0-9_-]{12,}/i.test(html))
  throw new Error('Stripe secret-like credential found in executable frontend code.');
if (/\$aact_(?:prod|hmlg)_[A-Za-z0-9_-]{12,}/i.test(html))
  throw new Error('Asaas secret-like credential found in executable frontend code.');
if (Buffer.byteLength(html) < 1900000) // Limite ajustado em dez/2026 (redesign dourado): as duas artes base64 das telas iniciais (~2 MB) foram substituídas por DOM real; o artefato legítimo passou de ~2,76 MB para ~2,05 MB (build) / ~1,81 MB (fonte). O piso continua pegando artefato truncado.
  throw new Error('Canonical Master build is unexpectedly small.');

console.log('ED&DU Master static QA: PASS');
console.log('Canonical artifact:', release.artifact);
console.log('Runtime authority:', release.runtimeAuthority);

if (!html.includes("Authorization: 'Bearer ' + authToken"))
  throw new Error('Neon API bridge is missing authenticated Bearer forwarding.');
if (!html.includes('EDDU_NEON_PERSIST_SNAPSHOT') || !html.includes('NEON_ONLY_INVALID_JSON'))
  throw new Error('Neon write-through persistence guard is missing from production artifact.');
console.log('Neon authenticated write-through QA: PASS');

if (!html.includes('window.__edduOpenGatewayRanking') || !html.includes('v52Checkout'))
  throw new Error('MASTER V46 real gateway ranking/checkout bridge is missing from production artifact.');
if (!html.includes('EDDU_NEON_API') || !html.includes('appointments'))
  throw new Error('MASTER V46 Neon data bridge is missing from production artifact.');
if (html.includes('Seção temporariamente indisponível'))
  throw new Error('Legacy render fallback is present in the production artifact.');
if (html.includes('v46AddTestPayment') || html.includes('eddu_master_clients_v1'))
  throw new Error('Legacy test-payment or demo-client runtime is present in the production artifact.');
console.log('MASTER V46 isolated runtime and real checkout QA: PASS');
if (!html.includes('const views=window.views={') || !html.includes('const state=window.state={')) throw new Error('Master view/state registries are not shared with functional runtimes.');
if (!html.includes('window.__EDDU_MASTER_LOCAL_DATA=window.data=') || html.includes('APT-DEMO-1')) throw new Error('Master agenda still contains local demo business data.');
if (!html.includes('EDDU_NEON_DELETE') || !html.includes('eddu_masterFinance') || !html.includes('commandItems')) throw new Error('Neon DELETE, command item or finance bridge is missing.');
console.log('Master shared state, command items, Neon delete and finance QA: PASS');
if (!html.includes('const views=window.views={'))
  throw new Error('Master view registry is not shared with the checkout runtime.');
if (!html.includes('window.__EDDU_MASTER_LOCAL_DATA=window.data=') || html.includes('APT-DEMO-1') || html.includes('APT-DEMO-2'))
  throw new Error('Master agenda still contains local/demo business data.');
if (!html.includes('eddu_master_data_v1') || !html.includes('EDDU_NEON_DELETE'))
  throw new Error('Neon write-through or DELETE synchronization is missing.');
if (html.includes("if (!currentIds.has(oldId))"))
  throw new Error('Destructive sync-delete loop is present in the production artifact.');
console.log('Master shared state, demo-data removal and Neon DELETE QA: PASS');
const agendaOpenFormStart = agendaSyncSource.indexOf('async function openAdd(day)');
const agendaOpenFormEnd = agendaSyncSource.indexOf('window.openAgendaProfessionalCreateM', agendaOpenFormStart);
const agendaOpenFormSource = agendaSyncSource.slice(agendaOpenFormStart, agendaOpenFormEnd);
if (agendaOpenFormSource.indexOf("window.openSheet('agendaAdd')") < 0 ||
    agendaOpenFormSource.indexOf("window.openSheet('agendaAdd')") > agendaOpenFormSource.indexOf('await requireSession()') ||
    !agendaOpenFormSource.includes('catalogLoadError = String(error?.message || error)'))
  throw new Error('Agenda form must open before Neon catalog loading and remain visible on catalog failure.');
const commandNewStart = commandRuntimeSource.indexOf("if(action==='new')");
const commandNewEnd = commandRuntimeSource.indexOf("else if(action==='filter-open'", commandNewStart);
const commandNewSource = commandRuntimeSource.slice(commandNewStart, commandNewEnd);
if (commandNewStart < 0 || commandNewSource.indexOf('draftNew()') < 0 ||
    commandNewSource.indexOf('draftNew()') > commandNewSource.indexOf('await api()') ||
    !commandNewSource.includes('finally { window.__EDDU_COMMAND_LOADING=false; refresh(); }'))
  throw new Error('Command form must open before Neon catalog loading and remain visible on catalog failure.');
console.log('Agenda and Command form visibility independent of Neon catalog latency/failure QA: PASS');
if (!html.includes('EDDU_AGENDA_RUNTIME_READY') || !html.includes('clientAppointmentsView') || !html.includes('edduSaveAppointment')) throw new Error('Agenda create/close/client visibility runtime is missing.');
console.log('Master Agenda save, modal controls and client view QA: PASS');
if (!html.includes('openAgendaProfessionalCreateM') || !html.includes('saveAgendaProfessionalM') || !html.includes('openAgendaServiceCreateM') || !html.includes('saveAgendaServiceM'))
  throw new Error('Agenda professional/service registration flow is missing from production artifact.');
if (html.includes('Vincule o mesmo e-mail usado no acesso do cliente antes de agendar.'))
  throw new Error('Client email must not block professional-side appointment creation.');
console.log('Agenda professional/service registration and optional client email QA: PASS');
if (!html.includes('EDDU_COMMANDS_RUNTIME_READY') || !html.includes('edduCreateCommand') || !html.includes('edduCancelCommand') || !html.includes('edduSendCommandToPayment'))
  throw new Error('Real Neon command create/cancel/payment actions are missing from production artifact.');
if (!html.includes('Lançar comanda') || !html.includes('Cancelar comanda') || !html.includes('Enviar para pagamento'))
  throw new Error('Command lifecycle UI controls are missing from production artifact.');
console.log('Neon command lifecycle create, cancel and checkout QA: PASS');
for (const token of ['Comandas em aberto','Adicionar item','Cupom de desconto','Editar comanda','Fechar comanda','Cancelar comanda','add-draft-item','edduClientPendingCommands','/api/client/commands','Pagar agora'])
  if (!html.includes(token)) throw new Error('Command multi-item, coupon, edit/delete or client checkout flow is missing: '+token);
console.log('Command workspace multi-item, coupons, CRUD and client-app payment QA: PASS');
for (const token of ['/api/commands','saveCommandTransaction','edduCreateCommandFromAppointment','edduCommandError'])
  if (!html.includes(token)) throw new Error('Atomic command save integration is missing: '+token);
for (const token of ['Iniciar atendimento','Cancelar atendimento','Reagendar atendimento','eddu-agenda-save-reschedule','in_progress','rescheduled'])
  if (!html.includes(token)) throw new Error('Agenda lifecycle controls are missing: '+token);
console.log('Atomic Neon command transaction and agenda lifecycle QA: PASS');
if (!neonJwtHelperSource.includes("match(/^Bearer\\s+(.+)$/i)") || !commandApiSource.includes("getNeonAuthUser")) throw new Error('Atomic command API must use the shared Neon JWT bearer verifier.');
if (!commandApiSource.includes('${auth.id})') || commandApiSource.includes('${user.id})')) throw new Error('Command creator must use Neon Auth user ID to satisfy commands.created_by foreign key.');
if (!clientCommandApiSource.includes('getNeonAuthUser') || !neonJwtHelperSource.includes("match(/^Bearer\\s+(.+)$/i)")) throw new Error('Client command API must use the shared Neon JWT bearer verifier.');
if (!agendaWorkflowSource.includes("button.closest('.option,.card,article")) throw new Error('Agenda lifecycle controls are not attached to each appointment card.');
if (!agendaWorkflowSource.includes('window.__EDDU_SELECTED_DAY')) throw new Error('Agenda lifecycle does not track the selected calendar day.');
console.log('Persistent command authentication and per-appointment lifecycle regression QA: PASS');
const clientAgendaSource = agendaSyncSource.slice(agendaSyncSource.indexOf('function clientAppointmentsView'),agendaSyncSource.indexOf("window.addEventListener('eddu-neon-data-loaded'"));
for (const token of ['aptServiceSelect','edduAddAppointmentService','data-eddu-apt-service-remove','aptServicesSummary','for (const selected of selectedServices)','appointment_services','price_base','service_names'])
  if (!agendaSyncSource.includes(token)) throw new Error('Professional multi-service booking or pricing is missing: '+token);
if (/money\(|unit_price|price_base|R\$/i.test(clientAgendaSource))
  throw new Error('Professional service prices leaked into the client appointment view.');
if (!agendaWorkflowSource.includes('await window.edduCreateCommandFromAppointment') || !agendaWorkflowSource.includes('await window.edduSaveCommandDraft()') || !agendaWorkflowSource.includes('window.edduOpenCommandForEdit') || !agendaWorkflowSource.includes('const existing=rows(\'commands\')'))
  throw new Error('Starting an appointment must persist, open and reuse its linked command.');
if (!commandRuntimeSource.includes('window.edduSaveCommandDraft=saveDraft') || !commandRuntimeSource.includes('window.edduOpenCommandForEdit=function(id)'))
  throw new Error('Appointment command save/reopen actions are not exposed.');
if (!commandRuntimeSource.includes("credentials:'include'") || !commandRuntimeSource.includes("saved.status||'').toLowerCase()!=='cancelled'"))
  throw new Error('Command save authentication or cancellation confirmation is missing.');
if (!commandApiSource.includes('unit_price,total,professional_id'))
  throw new Error('Command item totals are not persisted in Neon.');
console.log('Professional multi-service pricing, client price privacy, appointment command launch and command lifecycle QA: PASS');
if (!commandRuntimeSource.includes('save-and-pay') || !commandRuntimeSource.includes('Salvar e enviar para pagamento'))
  throw new Error('Comanda must expose Save and Send to Payment as one explicit action.');
if (!commandCheckoutSource.includes("fetch('/api/commands'") || !commandCheckoutSource.includes("appointment_id:c.appointment_id||c.appointmentId||null"))
  throw new Error('Gateway checkout must preserve command appointment relationship through the atomic command API.');
if (!commandCheckoutSource.includes('O gateway criou a cobrança, mas a comanda não confirmou o status de pagamento pendente no Neon.'))
  throw new Error('Gateway checkout must verify the persisted payment_pending status.');
if (!commandApiSourceForQA.includes('jsonb_to_recordset') || !commandApiSourceForQA.includes('INSERT INTO public.command_items'))
  throw new Error('Command save must persist command and items in one transaction.');
if (!agendaWorkflowSource.includes('A comanda não foi localizada após a sincronização confirmada com o Neon.'))
  throw new Error('Agenda start flow must synchronize Neon before opening the linked command.');
if (!agendaSyncSource.includes('aptServiceSelect') || !agendaSyncSource.includes('edduAddAppointmentService') || !agendaSyncSource.includes('data-eddu-apt-service-remove'))
  throw new Error('Agenda must use a service dropdown with multi-item add/remove controls.');
if (!commandRuntimeSource.includes('eddu-command-card') || !commandRuntimeSource.includes('eddu-command-buttons') || !commandRuntimeSource.includes('Fechar comanda') || !commandRuntimeSource.includes("action==='close'"))
  throw new Error('Command workspace must show stacked action buttons and an explicit close-to-payment transition.');
// Preview-only visual bypass is intentionally absent; production keeps the real Neon login.
if (authRuntimeSource.includes('QA_VISUAL_ONLY') || authRuntimeSource.includes('eddu-neon-qa-visual-only') || !authRuntimeSource.includes('window.EDDU_PUBLIC_DEV_MODE = false;') || !authRuntimeSource.includes('showLogin();'))
  throw new Error('Production access must use authenticated login; unauthenticated preview-only access is disabled.');
console.log('Agenda and Command atomic save, checkout handoff and responsive QA: PASS');


// Adequações dez/2026 (frentes 1–6): OCR da fatura, anamnese por atendimento,
// cores do ranking, P0 (valor pago × cobrado), ver-como-cliente e VIP colorido.
const invoiceOcrSource = await readFile('master/runtime-invoice-ocr.js','utf8');
const settlementSource = await readFile('functions/api/_lib/payment-settlement.js','utf8');
const photoUploadSource = await readFile('functions/api/drive/photo-upload.js','utf8');
const photoDownloadSource = await readFile('functions/api/drive/photo-download.js','utf8');
const asaasWebhookSource = await readFile('functions/api/webhooks/asaas.js','utf8');
const pagbankWebhookSource = await readFile('functions/api/webhooks/pagbank.js','utf8');
const stripeWebhookSource = await readFile('functions/api/webhooks/stripe.js','utf8');
const picpayWebhookSource = await readFile('functions/api/webhooks/picpay.js','utf8');

// Frente 1 — OCR: runtime presente no artefato, sem o toast morto, sem inventar compras.
if (!html.includes('EDDU_INVOICE_OCR_RUNTIME_READY') || !html.includes('edduInvoiceOcrStart') || !html.includes('edduInvoiceOcrConfirm') || !html.includes('edduInvoiceOcrParse'))
  throw new Error('Invoice OCR runtime is missing from the built MASTER artifact.');
if (html.includes('Fatura recebida para análise no modo de teste'))
  throw new Error('Dead invoice-upload toast is still present in the production artifact.');
if (!invoiceOcrSource.includes("'/api/payables'") || !invoiceOcrSource.includes('card_invoices') || !invoiceOcrSource.includes('ocr_documents') || !invoiceOcrSource.includes('A conferir'))
  throw new Error('Invoice OCR must create real payables in Neon and never invent a merchant.');
if (!invoiceOcrSource.includes('tesseract.js') || !invoiceOcrSource.includes('pdfjs-dist'))
  throw new Error('Invoice OCR must use the free local engines (Tesseract.js / pdf.js).');
console.log('Invoice OCR runtime and Neon payables QA: PASS');

// Frente 4 — P0: comparação pago × cobrado em todos os webhooks.
if (!settlementSource.includes('edduAmountDiverges') || !settlementSource.includes('amountDivergence') || !settlementSource.includes("'divergence','payment_divergence'") || !settlementSource.includes('payment_divergence'))
  throw new Error('Payment settlement must compare paid vs charged amounts and record divergence.');
for (const [name, src] of [['Asaas', asaasWebhookSource], ['PagBank', pagbankWebhookSource], ['Stripe', stripeWebhookSource], ['PicPay', picpayWebhookSource]])
  if (!src.includes('paidAmount'))
    throw new Error(name + ' webhook must pass the gateway-paid amount to settlePayment.');
console.log('P0 settlement amount check QA: PASS');

// Frente 2 — anamnese por atendimento: campos, mídias no Drive, galeria real no Neon.
for (const token of ['anamAppointment','anamHairCondition','anamBeforePhoto','anamAfterPhoto','anamVideo','drive-before:','drive-after:','drive-video:','appointment:','data-eddu-photo','edduFillPhotoImgs'])
  if (!html.includes(token)) throw new Error('Anamnesis per-appointment field or media reference is missing: '+token);
if (html.includes("localStorage.setItem('eddu_before_after_gallery'"))
  throw new Error('Before/after gallery must not write new collages to localStorage.');
const clientAnamStart = html.indexOf('views.clientAnamnesis');
const clientAnamEnd = html.indexOf('views.photoViewer', clientAnamStart);
const clientAnamView = clientAnamStart >= 0 ? html.slice(clientAnamStart, clientAnamEnd) : '';
if (!clientAnamView || clientAnamView.includes('private_formula') || clientAnamView.includes('private_notes'))
  throw new Error('Client anamnesis view must never render professional-only fields.');
if (!photoUploadSource.includes('resumable') || !photoUploadSource.includes('VIDEO_TOO_LARGE'))
  throw new Error('Drive upload must support the resumable video path (32 MB).');
if (!photoDownloadSource.includes('INVALID_SIGNATURE') || !photoDownloadSource.includes('LINK_EXPIRED') || !photoDownloadSource.includes('files @>'))
  throw new Error('Drive photo download must use signed URLs and only serve Neon-referenced files.');
console.log('Anamnesis per-appointment, Drive media and client privacy QA: PASS');

// Frente 3 — cores do ranking: verde → laranja → amarelo → vermelho, sem mudar taxas.
if (!commandCheckoutSource.includes('eddu-rank-1') || !commandCheckoutSource.includes('eddu-rank-4') || !commandCheckoutSource.includes('Maior líquido'))
  throw new Error('Gateway ranking must carry the net-value color scale (green to red).');
// Correção dez/2026 — a Simulação usa a mesma escala (antes as linhas eram brancas).
if (!html.includes('eddu-rank-${pos}') || !html.includes('Maior líquido') || !commandCheckoutSource.includes('__edduEnsureGatewayRankStyles'))
  throw new Error('Simulation ranking must use the same net-value color scale as checkout.');
console.log('Gateway ranking colors QA: PASS');

// Frente 5 — ver-como-cliente: seletor, botão de volta só na prévia da equipe.
if (!html.includes('eddu-view-as-client') || !html.includes('edduSyncViewAsClient') || !html.includes('clientPreviewPicker') || !html.includes('previewClientApp'))
  throw new Error('View-as-client picker and staff-only back-button gate are missing.');
if (!html.includes("body.eddu-view-as-client #client.eddu-gold-home .eddu-gold-back{display:block}"))
  throw new Error('Back-to-professional button must only appear in staff view-as-client mode.');
if (!html.includes('Nenhum cliente cadastrado ainda'))
  throw new Error('Client picker must show an honest empty state when Neon has no clients.');
console.log('View-as-client picker and staff-only back button QA: PASS');

// Frente 6 — VIP colorido: cores da lótus, claro, sem o canto roxo-escuro antigo.
if (!clientPortalRuntimeSource.includes('eddu-ip-rule-value') || !clientPortalRuntimeSource.includes('#f9a8d4') || !clientPortalRuntimeSource.includes('#818cf8') || !clientPortalRuntimeSource.includes('#ec4899'))
  throw new Error('VIP card must use the colorful lotus palette (pink, purple, blue, gold).');
if (clientPortalRuntimeSource.includes('rgba(74,30,110,.9)'))
  throw new Error('VIP card must not keep the dark purple corner gradient.');
console.log('Colorful VIP card QA: PASS');

// Correção dez/2026 — rodada de correção (Asaas ≤48, PagBank trim, agenda re-sync, erro visível).
const fixRefCases=[['c29e9757-8082-4dc5-836c-15445914ba9a','Asaas','pix',1],['c29e9757-8082-4dc5-836c-15445914ba9a','Asaas','card',12],['c29e9757-8082-4dc5-836c-15445914ba9a','PagBank','card',1],['c29e9757-8082-4dc5-836c-15445914ba9a','Stripe','card',1]].map(([c,g,m,i])=>gatewayReference(c,g,m,i));
if (fixRefCases.some(r=>r.length>48)) throw new Error('Gateway reference must fit the 48-character Asaas Idempotency-Key limit.');
if (new Set(fixRefCases).size!==fixRefCases.length) throw new Error('Gateway references must be distinct per (command, gateway, method, installments).');
if (!paymentApiSource.includes('gatewayReference(commandId,gatewayName,method,installments)') || paymentApiSource.includes(').slice(0,64)'))
  throw new Error('Payments API must use the hashed gateway reference instead of the 64-char slice.');
if (!paymentApiSource.includes("String(env.PAGBANK_TOKEN||'').trim()") || !paymentApiSource.includes("String(env.ASAAS_API_KEY||'').trim()") || !paymentApiSource.includes("String(env.STRIPE_SECRET_KEY||'').trim()"))
  throw new Error('Gateway credentials must be trimmed before use.');
if (!agendaWorkflowSource.includes('resolveAppointment') || !agendaWorkflowSource.includes('fetchAppointmentFromNeon') || !agendaWorkflowSource.includes('showLifecycleError') || !agendaWorkflowSource.includes('edduAttendanceError'))
  throw new Error('Agenda lifecycle must resolve appointments from Neon and show errors visibly.');
if (!agendaSyncSource.includes('post-appointment verify failed'))
  throw new Error('Appointment creation must verify the saved appointment in Neon after re-sync.');
if (!html.includes('edduAgendaError'))
  throw new Error('Agenda screen must carry the visible lifecycle error element.');
console.log('Fix round (Asaas reference, PagBank trim, agenda re-sync, visible errors) QA: PASS');


// Payment recovery: current Stripe Checkout contract, trustworthy customer data,
// provider credential probes without creating charges, and truthful UI state.
if (paymentApiSource.includes("payment_method_types[0]") || paymentApiSource.includes("'Stripe-Version'"))
  throw new Error('Stripe Checkout must use Dashboard-managed dynamic payment methods and must not pin the legacy API version.');
if (!paymentApiSource.includes("if(validEmail(customer.email))payload.customerData=") ||
    !paymentApiSource.includes("LEFT JOIN public.clients cl ON cl.id=c.client_id"))
  throw new Error('Asaas Checkout must use persisted client data and omit customerData when there is no valid email.');
if (!paymentApiSource.includes("u.searchParams.get('mode')==='diagnose'") ||
    !paymentApiSource.includes("chargesCreated:0") ||
    !paymentApiSource.includes("https://api.stripe.com/v1/account") ||
    !paymentApiSource.includes("/myAccount/status/") ||
    !paymentApiSource.includes("/public-keys/webhook"))
  throw new Error('Payment diagnostics must authenticate each provider without creating charges.');
if (!paymentApiSource.includes("const checkoutAccess=checkoutResponse.status===400&&checkoutData?.error?.type==='invalid_request_error'") ||
    !paymentApiSource.includes("const apiAuthenticated=accountResponse.ok||checkoutAccess") ||
    !paymentApiSource.includes("authenticated:apiAuthenticated"))
  throw new Error('Stripe diagnostic must validate restricted keys with the Checkout endpoint when account-read scope is unavailable.');
if (!paymentApiSource.includes(".replace(/^Bearer\\s+/i,'')"))
  throw new Error('PagBank token normalization must remove an accidentally copied Bearer prefix.');
if (!paymentApiSource.includes("base+'/checkouts'") ||
    !paymentApiSource.includes("body:'{}'") ||
    !paymentApiSource.includes("body:''") ||
    !paymentApiSource.includes("checkoutProbe") ||
    !paymentApiSource.includes("chargesCreated:0"))
  throw new Error('Gateway diagnostics must probe authenticated checkout API access with invalid non-creating payloads only.');
if (!commandCheckoutSource.includes('v52Diagnose') ||
    !commandCheckoutSource.includes('Gerando cobrança') ||
    !commandCheckoutSource.includes('Falha ao criar cobrança') ||
    !commandCheckoutSource.includes('Resposta do gateway não confirmada'))
  throw new Error('Checkout UI must offer no-charge provider diagnostics and must never announce success before confirmation.');
if (!commandCheckoutSource.includes("__edduRunGatewayDiagnostics") ||
    !commandCheckoutSource.includes("window.views.gatewaySettings=function()") ||
    !commandCheckoutSource.includes("Verificar credenciais sem gerar cobrança"))
  throw new Error('Smart Gateway settings must expose no-charge provider diagnostics without requiring a command.');
if (!paymentApiSource.includes("EDDU_PAYMENT_PERSISTENCE_ERROR") ||
    !paymentApiSource.includes("CHECKOUT_PERSISTENCE_FAILED") ||
    !paymentApiSource.includes("checkoutCreated:true"))
  throw new Error('A gateway session created before a Neon failure must be reported explicitly, never as a generic checkout failure.');
if (!pagbankWebhookSource.includes("env.PAGBANK_API_BASE||'https://api.pagseguro.com'") ||
    !pagbankWebhookSource.includes("function pagbankToken(env)") ||
    !pagbankWebhookSource.includes("base+'/public-keys/webhook'"))
  throw new Error('PagBank webhook must retrieve its verification key from the same live/sandbox API environment as checkout creation.');
console.log('Payment recovery, credential diagnostics, PagBank webhook environment and checkout state QA: PASS');


// PicPay Checkout Padrão — OAuth, endpoint /v1/checkout, id de conciliação e webhook.
if (!paymentApiSource.includes("base+'/v1/checkout'") ||
    !paymentApiSource.includes('merchantChargeId') ||
    !paymentApiSource.includes('maxInstallmentNumber') ||
    !paymentApiSource.includes('billingUrlAddress:origin') ||
    !paymentApiSource.includes('checkoutUrl,externalId:merchantChargeId'))
  throw new Error('PicPay must create a hosted Standard Checkout and return the checkout URL with a webhook correlation ID.');
if (paymentApiSource.includes("'/v1/charge/authorization'") ||
    paymentApiSource.includes("'/v1/charge/pix'") ||
    paymentApiSource.includes("PicPay permanece desabilitado"))
  throw new Error('ED & DU PicPay flow must use Checkout Standard, not direct charge/tokenization endpoints or the old disabled state.');
if (!paymentApiSource.includes("g==='PicPay'") ||
    !paymentApiSource.includes("PICPAY_WEBHOOK_TOKEN||env.PICPAY_NOTIFICATION_TOKEN") ||
    !paymentApiSource.includes("readyForRealCheckout") ||
    !paymentApiSource.includes("Checkout PicPay ainda não liberado") ||
    !paymentApiSource.includes("['PagBank','Asaas','PicPay']") ||
    !paymentApiSource.includes("['PagBank','Asaas','Stripe','PicPay']"))
  throw new Error('PicPay must appear in the Pix and card gateway ranking when its OAuth credentials exist.');
if (!paymentApiSource.includes('results.PicPay={configured:true,authenticated:auth.response.ok') ||
    !paymentApiSource.includes('chargesCreated:0'))
  throw new Error('PicPay diagnostics must test OAuth without creating a charge or exposing the access token.');
if (!picpayWebhookSource.includes('event_type') ||
    !picpayWebhookSource.includes("['PAID','PAYED','CAPTURED']") ||
    !picpayWebhookSource.includes('paidAmount') ||
    !picpayWebhookSource.includes('merchantChargeId'))
  throw new Error('PicPay webhook must authenticate Checkout notifications, handle captured/paid status and validate the paid amount.');
if (!commandCheckoutSource.includes("g==='PicPay'") ||
    !commandCheckoutSource.includes('PicPay Checkout'))
  throw new Error('Gateway checkout UI must show the PicPay hosted Checkout option.');
console.log('PicPay Checkout Standard + Neon settlement QA: PASS');


if (!picpayGatewayMigrationSource.includes("gateway IN ('stripe', 'pagbank', 'asaas', 'picpay')") ||
    !picpayGatewayMigrationSource.includes("('picpay', true, true, true, false, '{}'::jsonb)") ||
    !picpayGatewayMigrationSource.includes('ON CONFLICT (gateway) DO NOTHING'))
  throw new Error('Neon gateway configuration migration must allow PicPay and register its verified checkout methods without inventing fee rates.');
console.log('PicPay Neon gateway catalog migration QA: PASS');


// Nubank manual settlement — never pretend to integrate with NuTap APIs.
const manualPaymentApiSource = await readFile('functions/api/payments/manual.js','utf8');
if (!manualPaymentApiSource.includes("action==='create_link'") ||
    !manualPaymentApiSource.includes("action==='create_tap'") ||
    !manualPaymentApiSource.includes("action==='confirm_receipt'") ||
    !manualPaymentApiSource.includes("AWAITING_MANUAL_CONFIRMATION") ||
    !manualPaymentApiSource.includes("PAID_MANUAL") ||
    !manualPaymentApiSource.includes("manualLink") ||
    !manualPaymentApiSource.includes(",$7\n    FROM pay p WHERE $6>0"))
  throw new Error('Nubank manual Link/Tap flow must persist pending receipts and require an audited manual confirmation against the Neon command amount.');
if (!manualPaymentApiSource.includes('GROSS_AMOUNT_MISMATCH') ||
    !manualPaymentApiSource.includes("'fee','out'") ||
    !manualPaymentApiSource.includes('confirmedBy') ||
    !manualPaymentApiSource.includes('netAmount'))
  throw new Error('Nubank manual settlement must validate gross value, record the effective fee and audit the operator.');
if (!clientCommandApiSource.includes("COALESCE(p.metadata->>'checkoutUrl',p.metadata->>'manualLink')") ||
    !clientCommandApiSource.includes('AWAITING_MANUAL_CONFIRMATION') ||
    !clientCommandApiSource.includes("pay.method='TAP_TO_PAY'"))
  throw new Error('Client payment inbox must show Nubank payment links but not in-person Tap requests.');
if (!commandCheckoutSource.includes("gateway==='Nubank'") ||
    !commandCheckoutSource.includes('Tap to Pay') ||
    !commandCheckoutSource.includes('Nu Empresas') ||
    !commandCheckoutSource.includes('/api/payments/manual') ||
    !commandCheckoutSource.includes('https://wa.me/') ||
    !commandCheckoutSource.includes('confirm_receipt'))
  throw new Error('Nubank checkout UI must offer manual link sharing, in-person Tap recording and audited receipt confirmation.');
console.log('Nubank manual Link/Tap, customer inbox and Neon receipt QA: PASS');

// No automatic provider may create a charge if its webhook receiver is not configured.
if (!paymentApiSource.includes("String(env.STRIPE_WEBHOOK_SECRET||'').trim()") ||
    !paymentApiSource.includes("String(env.STRIPE_WEBHOOK_ENDPOINT_ID||'').trim()") ||
    !paymentApiSource.includes("String(env.STRIPE_WEBHOOK_SECRET_ENDPOINT_ID||'').trim()") ||
    !paymentApiSource.includes("String(env.ASAAS_WEBHOOK_TOKEN||'').trim()") ||
    !paymentApiSource.includes("String(env.ASAAS_WEBHOOK_ID||'').trim()") ||
    !paymentApiSource.includes("provider+' não está liberado"))
  throw new Error('Stripe and Asaas checkout creation must fail closed when webhook secrets are missing.');
if (!paymentApiSource.includes("base+'/webhooks?offset=0&limit=100'") ||
    !paymentApiSource.includes("'/api/webhooks/asaas'") ||
    !paymentApiSource.includes("'/api/webhooks/stripe'") ||
    !paymentApiSource.includes('readyForRealCheckout'))
  throw new Error('Gateway diagnostics must check provider-side webhook registrations and the Cloudflare callback configuration.');
if (!paymentApiSource.includes("const url=String(data?.link||'').trim()") ||
    paymentApiSource.includes("'/checkoutSession/show?id='"))
  throw new Error('Asaas Checkout must use the URL returned by Asaas rather than synthesize a checkout URL.');
console.log('PagBank/Asaas/Stripe webhook readiness and hosted Checkout QA: PASS');


// Stripe endpoint receives all configured Checkout state transitions without false settlement.
if (!stripeWebhookSource.includes("checkout.session.async_payment_failed") ||
    !stripeWebhookSource.includes("checkout.session.expired") ||
    !stripeWebhookSource.includes("status=paid?'PAID':eventType==='checkout.session.expired'?'EXPIRED':'FAILED'") ||
    !stripeWebhookSource.includes("session.payment_status!=='paid'"))
  throw new Error('Stripe webhook must settle only paid Checkout Sessions and close failed/expired sessions as unpaid states.');
if (!paymentApiSource.includes("STRIPE_WEBHOOK_SECRET_ENDPOINT_ID") ||
    !paymentApiSource.includes("ASAAS_WEBHOOK_ID") ||
    !paymentApiSource.includes("webhookIdMatches"))
  throw new Error('Stripe and Asaas readiness must be tied to the current provider-side webhook endpoint IDs.');
console.log('Stripe completed/failed/expired Checkout webhook QA: PASS');


// Approved gateway policy: Asaas PIX stays disabled; only PagBank and PicPay rank for online PIX.
if (!paymentApiSource.includes("method==='pix'?['PagBank','PicPay']") ||
    !paymentApiSource.includes("method==='pix'&&!['PagBank','PicPay'].includes(provider)") ||
    paymentApiSource.includes("method==='pix'?['PagBank','Asaas','PicPay']"))
  throw new Error('Asaas PIX must remain disabled under the approved payment-gateway policy.');
console.log('Approved PIX provider allow-list QA: PASS');
