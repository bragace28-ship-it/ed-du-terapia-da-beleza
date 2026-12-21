import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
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
const assistantApiSource = await readFile('functions/api/assistant.js','utf8');
const assistantRuntimeSource = await readFile('master/runtime-assistant.js','utf8');
const portalQuickAccessSource = await readFile('master/runtime-portal-quick-access.js','utf8');
const clientSessionApiSource = await readFile('functions/api/client/session.js','utf8');
const clientLinkApiSource = await readFile('functions/api/client/link.js','utf8');
const clientDashboardApiSource = await readFile('functions/api/client/dashboard.js','utf8');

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

// Frente fatura de outros bancos dez/2026: layout detectado aparece na
// revisão e layout desconhecido é avisado com honestidade.
if (!html.includes('Banco/layout detectado') || !html.includes('Layout não reconhecido — confira com atenção'))
  throw new Error('Invoice OCR must show the detected bank/layout or warn when the layout is not recognized.');
if (!invoiceOcrSource.includes('detectBankLayout') || !invoiceOcrSource.includes('layout_recognized'))
  throw new Error('Invoice OCR must detect the bank layout (Nubank, Itaú, Bradesco, Santander, Banco do Brasil, C6, PagBank, Inter).');
console.log('Invoice OCR bank layout detection QA: PASS');

// Frente fatura+análise dez/2026: importação única com dedupe e projeção de
// parcelas + análise no Contas a Pagar calculada da API.
const invoiceImportSource = await readFile('functions/api/_lib/invoice-import.js','utf8');
const payablesAnalysisSource = await readFile('functions/api/_lib/payables-analysis.js','utf8');
if (!payablesApiSource.includes("action==='invoice-import'") || !payablesApiSource.includes('invoice_key') || !payablesApiSource.includes('existing_invoice'))
  throw new Error('Invoice import must deduplicate by invoice_key in the payables API.');
if (!invoiceImportSource.includes('installment_projection') || !invoiceImportSource.includes('addMonthsClamped'))
  throw new Error('Invoice import must project future installments month by month.');
if (!payablesApiSource.includes("searchParams.get('analysis')") || !payablesAnalysisSource.includes('future_installments') || !payablesAnalysisSource.includes('by_card'))
  throw new Error('Payables analysis endpoint must exist with future installments and per-card totals.');
if (!payablesRuntimeSource.includes('eddu-pay-analysis') || !html.includes('Parcelas futuras projetadas'))
  throw new Error('Payables dashboard must render the analysis section.');
console.log('Invoice import, installment projection and payables analysis QA: PASS');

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

// Taxas dez/2026 — registro único oficial (tabela consolidada do Carlos):
// front e backend leem o mesmo cadastro; PIX Asaas fora; manual identificado.
const gatewayRatesSource = await readFile('functions/api/_lib/gateway-rates.js','utf8');
if (!html.includes('EDDU_GATEWAY_RATES_READY') || !html.includes('nubank-nutap-credit-10') || !html.includes('asaas-checkout-pix-nao-utilizar'))
  throw new Error('Official gateway rates registry is missing from the built MASTER artifact.');
if (!paymentApiSource.includes("from './_lib/gateway-rates.js'") || paymentApiSource.includes('VERIFIED_GATEWAY_RATES'))
  throw new Error('Payments API must read rates from the single registry, not a local table.');
if (!gatewayRatesSource.includes('PIX Asaas NÃO será utilizado') || !gatewayRatesSource.includes('manual_alternatives') && !paymentApiSource.includes('manual_alternatives'))
  throw new Error('Rates registry must record the Asaas Pix decision and manual alternatives.');
if (html.includes('defaultRules') || html.includes('gatewayRules'))
  throw new Error('Invented simulator rate progressions must not remain in the artifact.');
console.log('Official gateway rates registry QA: PASS');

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

// Portal, quick access and assistant release checks.
if (!html.includes('eddu-booting') ||
    !html.includes('eddu-portal-done') ||
    !html.includes('eddu:portal-finished') ||
    !authRuntimeSource.includes('waitPortalDone')) {
  throw new Error('Portal must cover the first paint and release login only after the spiral ends.');
}
if (!portalQuickAccessSource.includes('EDDU_PORTAL_QUICK_ACCESS_READY') ||
    !portalQuickAccessSource.includes('#eddu-old-home .eddu-gold-quick') ||
    !portalQuickAccessSource.includes('hasStaffSession') ||
    !html.includes('EDDU_PORTAL_QUICK_ACCESS_READY')) {
  throw new Error('Portal completion must restore the authenticated professional quick-access menu.');
}
const assistantCoreSource = await readFile('functions/api/_lib/assistant-core.js','utf8');
if (!assistantCoreSource.includes("@cf/google/gemma-4-26b-a4b-it") ||
    !assistantCoreSource.includes("@cf/meta/llama-3.1-8b-instruct-fp8-fast") ||
    !assistantApiSource.includes('env.AI.run(model') ||
    !assistantApiSource.includes('if (!env.AI)') ||
    !assistantApiSource.includes('routeDepartment') ||
    !assistantRuntimeSource.includes('/api/assistant') ||
    !assistantRuntimeSource.includes('EDDU_ASSISTANT_RUNTIME_READY') ||
    !html.includes('EDDU_ASSISTANT_RUNTIME_READY')) {
  throw new Error('Assistant API, model fallback, auto routing, staff UI and deployed runtime must be present.');
}
if (assistantApiSource.includes('knownNames.slice(0, 3)') ||
    !assistantApiSource.includes('SOMENTE cliente citada pelo nome')) {
  throw new Error('Assistant anamnesis context must be limited to clients named in the question.');
}
if (!assistantRuntimeSource.includes('isStaffSession') ||
    !assistantRuntimeSource.includes('b.hidden = !isStaffSession()')) {
  throw new Error('Assistant entry point must stay hidden until a valid staff session exists.');
}
if (assistantRuntimeSource.includes('limite diário gratuito') || assistantRuntimeSource.includes('faixa gratuita do Workers AI') || assistantApiSource.includes('10.000 Neurons/dia')) {
  throw new Error('Assistant cannot claim an obsolete free usage tier or cost behavior.');
}
console.log('Portal first paint, quick-access restoration and Workers AI wiring QA: PASS');

// Varredura restante (dez/2026): botões 3D dourados + limpeza de dados
// fictícios. O runtime aditivo precisa estar no artefato, antes do wrapper
// de checkout, sem dado inventado nas telas tratadas.
const varreduraSource = await readFile('master/runtime-varredura-86.js','utf8');
if (!html.includes('EDDU_VARREDURA_86_READY') || !html.includes('eddu-varredura-botoes-css'))
  throw new Error('Varredura runtime (gold 3D buttons + real-data views) is missing from the built MASTER artifact.');
if (html.indexOf('EDDU_VARREDURA_86_READY') > html.indexOf('edduClientPendingCommands'))
  throw new Error('Varredura runtime must load before the checkout wrapper so Payments history is the real base.');
for (const token of ['Histórico de comandas','Nenhuma comanda registrada','Nenhum termo registrado','Nenhuma notificação registrada','Faturamento pago no mês','Nenhum cliente cadastrado no Neon','body.sheet-open #eddu-home-fab{top:14px'])
  if (!varreduraSource.includes(token)) throw new Error('Varredura honest-state or gold-button marker missing: '+token);
for (const fake of ['TESTE-EDDU-001','simular 1.850','Mariana','Juliana','Camila','Fernanda','Paula','state.points'])
  if (varreduraSource.includes(fake)) throw new Error('Varredura runtime must not carry fictitious data: '+fake);
if (!varreduraSource.includes('.btn.green{border:1px solid #1da851') || varreduraSource.includes('.btn.green{border:1px solid #f7e08a'))
  throw new Error('WhatsApp/share buttons must stay green until Carlos decides otherwise.');
console.log('Varredura gold buttons and fictitious-data cleanup QA: PASS');
/* PDV manual (Nubank link + dinheiro): sem integração fingida, confirmação
   manual registrada, divergência nunca baixa sozinha. */
const manualPaymentApiSource = await readFile('functions/api/manual-payments.js','utf8');
const manualPaymentLibSource = await readFile('functions/api/_lib/manual-payment.js','utf8');
const pdvManualRuntimeSource = await readFile('master/runtime-pdv-manual.js','utf8');
if (!manualPaymentApiSource.includes("import { getNeonAuthUser } from './_lib/neon-jwt.js';") ||
    !manualPaymentApiSource.includes('canCharge(user)') ||
    !manualPaymentApiSource.includes("'payment_request'") ||
    !manualPaymentApiSource.includes('amountDivergence') ||
    !manualPaymentApiSource.includes('manualConfirmation') ||
    !manualPaymentApiSource.includes("'divergence'") ||
    manualPaymentApiSource.includes('fetch(checkoutUrl') ||
    manualPaymentApiSource.includes('fetch(link')) {
  throw new Error('Manual PDV API must require staff auth, notify the client app, record divergence/confirmation and never fetch the pasted link.');
}
if (!manualPaymentLibSource.includes('validateManualLink') ||
    !manualPaymentLibSource.includes('manualConfirmOutcome') ||
    !manualPaymentLibSource.includes("url.protocol !== 'https:'")) {
  throw new Error('Manual PDV logic must validate the pasted link format and the charged-vs-received outcome.');
}
if (!pdvManualRuntimeSource.includes('EDDU_PDV_MANUAL_READY') ||
    !pdvManualRuntimeSource.includes('/api/manual-payments') ||
    !pdvManualRuntimeSource.includes('Aguardando confirmação manual') ||
    !pdvManualRuntimeSource.includes('Troco') ||
    !html.includes('EDDU_PDV_MANUAL_READY')) {
  throw new Error('Manual PDV runtime must be built into the MASTER artifact with manual-confirmation and change UI.');
}
if (!commandCheckoutSource.includes('data-manual-bank') ||
    !commandCheckoutSource.includes("['PagBank','Nubank','PicPay']") ||
    !commandCheckoutSource.includes('data-pdv-manual="cash"') ||
    !commandCheckoutSource.includes('confirmação na mão') ||
    !commandCheckoutSource.includes('Pix 0% — sem taxa') ||
    commandCheckoutSource.includes("toast('Fluxo PDV selecionado.")) {
  throw new Error('Ranking must offer PagBank/Nubank/PicPay manual banks and PDV dinheiro, without the old PDV stub.');
}
console.log('PDV manual (Nubank link + dinheiro) QA: PASS');
/* Bancos manuais (15/12/2026): só PagBank/Nubank/PicPay na cobrança, link
   colado, confirmação na mão; Asaas/Stripe fora da tela e da criação
   automática, sem apagar o código/histórico deles. */
const paymentsApiBancosSource = await readFile('functions/api/payments.js','utf8');
const gatewayRatesBancosSource = await readFile('functions/api/_lib/gateway-rates.js','utf8');
if (!gatewayRatesBancosSource.includes('manualBankRanking') ||
    !paymentsApiBancosSource.includes('manualBankRanking(amount,method,installments)') ||
    !paymentsApiBancosSource.includes('está fora da cobrança por enquanto') ||
    !paymentsApiBancosSource.includes('createAsaas') ||
    !manualPaymentLibSource.includes('MANUAL_BANKS') ||
    !manualPaymentLibSource.includes('bankAppOpenUrl') ||
    !manualPaymentApiSource.includes('isManualLinkKind(kind)') ||
    !pdvManualRuntimeSource.includes('Abrir o app do') ||
    !pdvManualRuntimeSource.includes('Pix Nubank 0% de taxa') ||
    !html.includes('data-manual-bank')) {
  throw new Error('Manual banks (PagBank/Nubank/PicPay) must be the only charge options, with pasted link and manual confirmation.');
}
console.log('Bancos manuais PagBank/Nubank/PicPay QA: PASS');
// Frente 7 (dez/2026): foto de referência no agendamento do visitante.
const visitorRefSource = await readFile('master/runtime-visitor-reference.js','utf8');
// (photoUploadSource / photoDownloadSource já declarados no bloco das frentes 1–6 acima.)
if (!html.includes('EDDU_VISITOR_REFERENCE_RUNTIME_READY') || !html.includes('edduCompressVisitorPhoto') || !html.includes('edduUploadVisitorPhoto') || !html.includes('edduParseAppointmentReference'))
  throw new Error('Visitor reference-photo runtime is missing from the built MASTER artifact.');
if (!html.includes('bookingRefPhoto') || !html.includes('bookingRefDesc') || !html.includes('bookingDate') || !html.includes('bookingTime'))
  throw new Error('Visitor booking must offer a reference photo, a description, and a real date/time.');
if (!html.includes("insert('appointments'") || !html.includes("status:'requested'"))
  throw new Error('Visitor booking must create a real Neon appointment (requested, pending confirmation).');
const activeBookingStart = html.lastIndexOf('views.booking=');
const activeBookingView = activeBookingStart >= 0 ? html.slice(activeBookingStart, activeBookingStart + 5000) : '';
if (!activeBookingView || activeBookingView.includes("Amanhã · 10:00"))
  throw new Error('Visitor booking must not keep the fake fixed "tomorrow 10:00" slot.');
// Correção dez/2026 — a seção de foto estava só na definição sombreada; tem que estar na ativa.
const activeBookingEnd = html.indexOf('views.bookingConfirmed=', activeBookingStart);
const activeBookingFull = activeBookingStart >= 0 && activeBookingEnd > activeBookingStart ? html.slice(activeBookingStart, activeBookingEnd) : '';
if (!activeBookingFull || !activeBookingFull.includes('bookingRefPhoto') || !activeBookingFull.includes('Foto de referência') || !activeBookingFull.includes('bookingRefDesc') || !activeBookingFull.includes('Descreva o que você quer') || !activeBookingFull.includes('confirmBooking()'))
  throw new Error('Reference-photo section must live in the ACTIVE booking view and confirm through confirmBooking.');
if (!activeBookingFull.includes('min="${minDate}"') || !html.includes('Escolha uma data a partir de hoje.'))
  throw new Error('Active booking date must start today and reject past dates with a clear message.');
if (!html.includes('edduAgendaReferenceHtml') || !html.includes('📷 referência'))
  throw new Error('Professional appointment view must show the client reference photo and description.');
if (!photoDownloadSource.includes('[foto-ref:drive:') || !photoDownloadSource.includes('appointments WHERE notes LIKE'))
  throw new Error('Drive photo download must also serve appointment reference photos.');
if (!photoUploadSource.includes('DRIVE_NOT_CONFIGURED'))
  throw new Error('Drive photo upload must report the unconfigured state honestly.');
console.log('Visitor booking reference photo QA: PASS');

// Correções do teste real de 14/12/2026: senha do PDF da fatura, resposta
// visível da IA com tentar de novo e aviso de parcela em linguagem humana.
const correcoesRuntimeSource = await readFile('master/runtime-correcoes.js','utf8');
if (!html.includes('EDDU_CORRECOES_RUNTIME_READY') || !html.includes('edduHumanCronToast') ||
    !correcoesRuntimeSource.includes('Nenhuma parcela para avisar hoje.') ||
    !correcoesRuntimeSource.includes('Aviso de parcela criado:')) {
  throw new Error('Installment notice must be human: silent when automatic with nothing due, clear when actionable.');
}
if (!invoiceOcrSource.includes('edduOcrPdfPassword') ||
    !invoiceOcrSource.includes('options.password=pdfPassword') ||
    !invoiceOcrSource.includes("passwordEl.value=''") ||
    !invoiceOcrSource.includes('Este PDF está protegido por senha') ||
    !invoiceOcrSource.includes('A senha do PDF não foi aceita') ||
    invoiceOcrSource.includes("setStatus('Não foi possível ler a fatura: '+String((e&&e.message)")) {
  throw new Error('Invoice PDF password must be a local-only field with human Portuguese errors, never raw pdf.js English.');
}
if (!assistantRuntimeSource.includes("background:#fff8e1;color:#2a1245") ||
    assistantRuntimeSource.includes(".eddu-assistant-msg.ai{align-self:flex-start;max-width:94%;background:rgba(255,255,255,.08);color:#fff") ||
    !assistantRuntimeSource.includes('Pensando… consultando os dados do salão.') ||
    !assistantRuntimeSource.includes('O assistente respondeu vazio desta vez') ||
    !assistantRuntimeSource.includes('window.edduAssistantRetry') ||
    !assistantRuntimeSource.includes('Tentar de novo')) {
  throw new Error('Assistant answer must be readable on the light sheet, show thinking state, and offer retry on empty/error.');
}
console.log('Real-test fixes (invoice PDF password, assistant visibility/retry, human installment notice) QA: PASS');
// Acabamento (dez/2026): foto/iniciais + sininho/WhatsApp do cliente,
// espaçamento seguro e P0 CHECK da divergência.
const acabamentoSource = await readFile('master/runtime-acabamento.js','utf8');
const acabamentoSettlementSource = await readFile('functions/api/_lib/payment-settlement.js','utf8');
if (!html.includes('EDDU_ACABAMENTO_RUNTIME_READY') || !acabamentoSource.includes('5511992102905'))
  throw new Error('Acabamento runtime (client header + salon WhatsApp) is missing from the built artifact.');
if (!acabamentoSource.includes('safe-area-inset-bottom') || !acabamentoSource.includes('eddu-gold-stat small'))
  throw new Error('Acabamento safe-spacing rules for KPIs/tiles/sheet are missing.');
if (!acabamentoSettlementSource.includes('edduDivergenceRecord') || acabamentoSettlementSource.includes('Math.round((divergence.paidAmount-divergence.expectedAmount)*100)/100,JSON.stringify(divergence)'))
  throw new Error('Gateway divergence must record the absolute amount with direction in metadata (CHECK >= 0).');
console.log('Acabamento (client header, safe spacing, divergence CHECK) QA: PASS');
// Agenda inteligente (dez/2026): disponibilidade com descanso + aprovação do Carlos.
const agendaAvailabilitySource = await readFile('functions/api/_lib/agenda-availability.js','utf8');
const agendaReservationsSource = await readFile('functions/api/_lib/agenda-reservations.js','utf8');
const googleCalendarSource = await readFile('functions/api/_lib/google-calendar.js','utf8');
const whatsappAvailabilitySource = await readFile('functions/api/whatsapp/availability.js','utf8');
const agendaApprovalsSource = await readFile('functions/api/agenda-approvals.js','utf8');
if (!html.includes('EDDU_AGENDA_APROVACOES_READY') || !html.includes('edduOpenAgendaAprovacoes') || !html.includes('Aprovações da IA do WhatsApp'))
  throw new Error('Agenda approvals runtime is missing from the built MASTER artifact.');
const whatsappContractGateSource = await readFile('functions/api/_lib/whatsapp-contract.js','utf8');
if (!whatsappAvailabilitySource.includes('WHATSAPP_IA_TOKEN') || !whatsappContractGateSource.includes('constantTimeEqual') ||
    !whatsappContractGateSource.includes('WHATSAPP_IA_NOT_CONFIGURED') || !whatsappAvailabilitySource.includes('aguardando_aprovacao'))
  throw new Error('WhatsApp availability endpoint must require its token and reserve pending approval, never confirm alone.');
if (!agendaAvailabilitySource.includes('restMinutes') || !agendaAvailabilitySource.includes('aguardando-aprovacao') ||
    !agendaReservationsSource.includes('pg_advisory_xact_lock') || !agendaReservationsSource.includes('decideReservation'))
  throw new Error('Availability engine must account for rest between clients and recheck conflicts atomically.');
if (!googleCalendarSource.includes('GOOGLE_CALENDAR_NOT_CONFIGURED') || !googleCalendarSource.includes('fedgard67@gmail.com') ||
    !agendaApprovalsSource.includes('integrations'))
  throw new Error('Google Calendar mirror must stay honest when unconfigured and include Edgard as guest.');
console.log('Agenda inteligente (descanso, aprovação e Google espelho) QA: PASS');
// Correção da leitura da fatura + botão da IA (14/12/2026): texto legal,
// resumo e oferta de parcelamento não viram compra; sem duplicar; seção de
// lançamentos respeitada; divergência trava a confirmação; botão Assistente
// acima da barra inferior de 142px.
if (!invoiceOcrSource.includes('SECTION_START') || !invoiceOcrSource.includes('merchantPlausible') ||
    !invoiceOcrSource.includes('ignored_lines') || !invoiceOcrSource.includes('A soma NÃO fecha com o total da fatura') ||
    !invoiceOcrSource.includes('forceDivergence'))
  throw new Error('Invoice parser must ignore legal/summary/installment-offer lines, dedupe, respect the transactions section and block confirm on divergence.');
if (!assistantRuntimeSource.includes('bottom:calc(154px + env(safe-area-inset-bottom))') ||
    assistantRuntimeSource.includes('#eddu-assistant-fab{position:fixed;left:14px;bottom:18px'))
  throw new Error('Assistant FAB must float above the 142px bottom nav, never covering Início/Agenda.');
console.log('Invoice reading fix + assistant FAB above bottom nav QA: PASS');
// Conciliação bancária + histórico (dez/2026): extrato OFX/CSV/PDF/foto
// lido no aparelho, revisão antes de confirmar, histórico acumulado no
// Neon sem duplicar e divergência visível dos dois lados.
const bankRuntimeSource = await readFile('master/runtime-bank-reconciliation.js','utf8');
const bankApiSource = await readFile('functions/api/bank-reconciliation.js','utf8');
const bankLibSource = await readFile('functions/api/_lib/bank-reconciliation.js','utf8');
const navigationHardeningSource = await readFile('master/runtime-navigation-hardening.js','utf8');
if (!html.includes('EDDU_BANK_RECONCILIATION_RUNTIME_READY') || !html.includes('bankReconciliation') ||
    !bankRuntimeSource.includes('CONCILIAÇÃO BANCÁRIA E HISTÓRICO') ||
    !navigationHardeningSource.includes("'bankReconciliation'")) {
  throw new Error('Bank reconciliation runtime must be in the artifact, reachable from Financeiro and behind the finance PIN routes.');
}
if (!bankLibSource.includes('parseOFX') || !bankLibSource.includes('parseCSV') ||
    !bankLibSource.includes('dedupeKey') || !bankLibSource.includes('matchEntries') ||
    !bankApiSource.includes("type='bank_statement'") ||
    !bankApiSource.includes("metadata->>'dedupe_key'")) {
  throw new Error('Statement import must parse OFX/CSV, dedupe re-uploads and store history in Neon.');
}
if (!bankRuntimeSource.includes('Sem correspondente no app') ||
    !bankRuntimeSource.includes('No app, sem correspondente no extrato') ||
    !bankRuntimeSource.includes('Transferência entre contas') ||
    !bankRuntimeSource.includes('nada vira histórico sem a sua confirmação')) {
  throw new Error('Reconciliation states must be honest: matched, statement-only, app-only divergence, own-account transfers.');
}
console.log('Bank reconciliation + history (statement upload, dedupe, matching) QA: PASS');
// Ajustes do teste real (14/12/2026): fatura Inter com traço separador não
// vira negativo; assistente do cliente separada e restrita; IA no centro da
// órbita de atalhos; cartão fidelidade logo/nome; fechar dentro da tela.
const ajustesSource = await readFile('master/runtime-ajustes-teste.js','utf8');
const clientAssistantApiSource = await readFile('functions/api/client-assistant.js','utf8');
const clientAssistantCoreSource = await readFile('functions/api/_lib/client-assistant-core.js','utf8');
if (!html.includes('EDDU_AJUSTES_TESTE_RUNTIME_READY') || !html.includes('eddu-orbit-ai') ||
    !ajustesSource.includes('clientAssistant') || !ajustesSource.includes('/api/client-assistant')) {
  throw new Error('Ajustes runtime (orbit AI + client assistant) must be in the built artifact.');
}
if (!invoiceOcrSource.includes('explicitCredit') ||
    invoiceOcrSource.includes('/-\\s*\\d{1,3}(?:\\.\\d{3})*,\\d{2}/')) {
  throw new Error('Invoice parser must not treat the Inter dash separator as a negative sign.');
}
if (!clientAssistantApiSource.includes('CLIENT_ROLE_REQUIRED') ||
    clientAssistantApiSource.includes('payables') || clientAssistantApiSource.includes('anamneses') ||
    !clientAssistantCoreSource.includes('99210-2905') ||
    !clientAssistantCoreSource.includes('nunca invente')) {
  throw new Error('Client assistant must be client-only, restricted-context and never invent prices/times.');
}
console.log('Ajustes do teste (fatura sinal, IA cliente, órbita, cartão, fechar) QA: PASS');
// UX Dribbble e Behance (14/12/2026): barra flutuante com pílula dourada,
// respiro, número-herói com gráfico de dados reais e chips de período,
// agenda em faixa de dias, CTA em pílula e listas com ícone circular.
const uxSource = await readFile('master/runtime-ux-dribbble-behance.js','utf8');
if (!html.includes('EDDU_UX_DRIBBLE_BEHANCE_RUNTIME_READY') || !html.includes('eddu-ux-daystrip') ||
    !uxSource.includes('eddu-ux-hero') || !uxSource.includes('dailySeries')) {
  throw new Error('UX runtime (floating nav, hero, day strip) must be in the built artifact.');
}
if (!uxSource.includes('body #eddu-old-home .eddu-gold-pro-nav') ||
    !uxSource.includes('button.active') || !uxSource.includes('border-radius:28px') ||
    !uxSource.includes('.btn.primary.full') || !uxSource.includes('border-radius:999px')) {
  throw new Error('UX floating nav with gold pill and pill CTA rules are missing.');
}
if (!uxSource.includes("classification==='transferencia'") ||
    !uxSource.includes('window.__EDDU_BANK_UI') || !uxSource.includes('window.__EDDU_PAYABLES_UI') ||
    !uxSource.includes('masterAgendaSelectDay')) {
  throw new Error('UX hero must use real Neon-backed state, exclude own-account transfers and reuse agenda selection.');
}
console.log('UX Dribbble e Behance (barra flutuante, herói, faixa de dias, pílula) QA: PASS');

// Etapa 3 (15/12/2026) — anamnese com antes/depois + fotos no Drive:
// separação profissional × cliente, pendência visível com retry, estado
// sem credencial honesto e referência sem base64 no Neon.
const anamneseRuntimeSource = await readFile('master/runtime-anamnese-drive.js','utf8');
const anamnesisMediaSource = await readFile('functions/api/_lib/anamnesis-media.js','utf8');
if (!html.includes('EDDU_ANAMNESE_DRIVE_RUNTIME_READY') || !html.includes('edduRetryPendingMedia') ||
    !html.includes('Relato do dia — como está o cabelo hoje'))
  throw new Error('Anamnesis/Drive runtime (etapa 3) is missing from the built MASTER artifact.');
const etapa3ClientView = anamneseRuntimeSource.slice(
  anamneseRuntimeSource.indexOf('window.views.clientAnamnesis'),
  anamneseRuntimeSource.indexOf('var originalGallery'));
if (!etapa3ClientView || etapa3ClientView.includes('.analysis') ||
    etapa3ClientView.includes('private_formula') || etapa3ClientView.includes('private_notes'))
  throw new Error('Client anamnesis view must never render relato/analysis, formula or private notes.');
if (!clientDashboardApiSource.includes('clientSafeAnamnesis') ||
    /SELECT[^;]*\b(analysis|private_formula|private_notes)\b[^;]*FROM public\.anamneses/.test(clientDashboardApiSource))
  throw new Error('Client dashboard must only return the client-safe anamnesis part.');
if (!anamnesisMediaSource.includes('clientSafeAnamnesis') || !dataApiSource.includes('INVALID_MEDIA_REFERENCE'))
  throw new Error('Media references must be validated server-side (never base64 in Neon).');
if (!photoUploadSource.includes('configured: false') || !photoUploadSource.includes('DRIVE_NOT_CONFIGURED_MESSAGE'))
  throw new Error('Drive upload must report the unconfigured state honestly before the photo is chosen.');
console.log('Anamnesis etapa 3 (client privacy, pending media, Drive state): PASS');

// Agenda + IA do WhatsApp, contrato rota A (15/12/2026): catálogo real,
// frases prontas ("já confirmo", nunca "agendado" antes da aprovação),
// idempotência de reserva repetida, expiração visível, estado honesto
// das ligações e webhook da rota B só com verificação (503 honesto).
const whatsappContractSource = await readFile('functions/api/_lib/whatsapp-contract.js','utf8');
const whatsappWebhookSource = await readFile('functions/api/whatsapp/webhook.js','utf8');
const agendaAprovacoesSource = await readFile('master/runtime-agenda-aprovacoes.js','utf8');
if (!whatsappAvailabilitySource.includes("action === 'catalog'") ||
    !whatsappAvailabilitySource.includes('say_to_client') ||
    !whatsappAvailabilitySource.includes('whatsappGate') ||
    !whatsappAvailabilitySource.includes('idempotency_key') ||
    !whatsappAvailabilitySource.includes('expires_at_local'))
  throw new Error('WhatsApp endpoint must expose catalog, say_to_client, honest gate, idempotency and visible expiry.');
if (!whatsappContractSource.includes('WHATSAPP_IA_NOT_CONFIGURED') ||
    !whatsappContractSource.includes('findReusableReservation') ||
    !whatsappContractSource.includes('Segurei o horário') ||
    !whatsappContractSource.includes('já te retorno'))
  throw new Error('WhatsApp contract must keep honest errors, idempotent reuse and never promise a booking before approval.');
if (!agendaReservationsSource.includes('loadReusableCandidates') ||
    !agendaReservationsSource.includes('idempotent: true') ||
    !agendaReservationsSource.includes('loadCatalog'))
  throw new Error('Reservation creation must be idempotent and serve the real catalog.');
if (!whatsappWebhookSource.includes('hub.challenge') ||
    !whatsappWebhookSource.includes('WHATSAPP_CLOUD_NOT_CONFIGURED'))
  throw new Error('Cloud API webhook must verify honestly and never fake processing.');
if (!agendaAprovacoesSource.includes('pronto no painel') ||
    agendaAprovacoesSource.includes("'<b style=\"color:#1c7c3c\">ligado</b>'") ||
    !agendaApprovalsSource.includes('whatsapp_ia_detail'))
  throw new Error('Connection state must say what the app knows (panel-ready), never claim linked.');
console.log('Agenda WhatsApp contrato (catálogo, say_to_client, idempotência, estado honesto) QA: PASS');

// IA com voz, ações e anexos + × pequeno (15/12/2026): segurar o botão da
// IA fala com bolinha animada; ação só grava após confirmação; anexo lido
// no aparelho com revisão; × caixa só da bolinha, sem arrastar o layout.
const iaVozSource = await readFile('master/runtime-ia-voz-acoes.js','utf8');
if (!html.includes('EDDU_IA_VOZ_ACOES_RUNTIME_READY') || !html.includes('eddu-voice-ball') ||
    !iaVozSource.includes('SpeechRecognition') || !iaVozSource.includes('requiresConfirmation:true')) {
  throw new Error('IA voice/actions runtime must be in the built artifact with confirmation-gated actions.');
}
if (!iaVozSource.includes('width:36px !important') || !iaVozSource.includes('float:none !important') ||
    !iaVozSource.includes('overflow-x:hidden') || iaVozSource.includes('width:44px')) {
  throw new Error('Close button must be a small 36px ball that never drags the layout sideways.');
}
if (!iaVozSource.includes("apiPost('/api/commands'") || !iaVozSource.includes("apiPost('/api/payables'") ||
    !iaVozSource.includes('capture="environment"') || !iaVozSource.includes('eddu-ia-pdf-password') ||
    iaVozSource.includes('clientAssistant')) {
  throw new Error('IA actions must reuse commands/payables APIs, support photo/PDF attach and stay staff-only.');
}
console.log('IA voz/ações/anexos + × pequeno QA: PASS');

const homeCareRuntimeSource = await readFile('master/runtime-home-care.js','utf8');
const homeCareLibSource = await readFile('functions/api/_lib/home-care.js','utf8');
if (!html.includes('EDDU_HOME_CARE_RUNTIME_READY') || !homeCareRuntimeSource.includes('Gerar guia home care') || !homeCareRuntimeSource.includes('home_care_guide'))
  throw new Error('Home care guide runtime is missing from the built MASTER artifact.');
if (!homeCareRuntimeSource.includes('shampoo só infantil') && !homeCareRuntimeSource.includes('Shampoo só infantil'))
  throw new Error('Home care catalog must keep the infant-shampoo-only rule.');
if (!homeCareRuntimeSource.includes('advogado') || !homeCareRuntimeSource.includes('responsibility_term'))
  throw new Error('Responsibility term must carry the lawyer-review notice.');
if (!clientDashboardApiSource.includes('sign_term') || !clientDashboardApiSource.includes('clientSafeDocument'))
  throw new Error('Client dashboard must expose own documents and term signing.');
if (!homeCareLibSource.includes('validateDocumentPayload') || !dataApiSource.includes('validateDocumentPayload'))
  throw new Error('Document payload validation must guard terms writes.');
console.log('Home care guide + responsibility term QA: PASS');

// Estoque/PWA/backup/horários (varredura 15/12/2026): tela de produtos na
// entidade products existente, PWA sem cachear dado, backup export-only
// honesto e expediente real 09–19 (não o texto fixo 09–18).
const estoqueRuntimeSource = await readFile('master/runtime-estoque-pwa-backup.js','utf8');
const swSource = await readFile('master/pwa/sw.js','utf8');
const manifestSource = await readFile('master/pwa/manifest.webmanifest','utf8');
if (!html.includes('EDDU_ESTOQUE_PWA_BACKUP_RUNTIME_READY') || !estoqueRuntimeSource.includes('productsStock') ||
    !estoqueRuntimeSource.includes("EDDU_NEON_API.insert('products'") ||
    !estoqueRuntimeSource.includes("EDDU_NEON_API.update('products'") ||
    estoqueRuntimeSource.includes("EDDU_NEON_API.delete('products'")) {
  throw new Error('Stock screen must CRUD via products entity and inactivate instead of deleting real records.');
}
if (!estoqueRuntimeSource.includes('Nenhum produto cadastrado ainda') || !estoqueRuntimeSource.includes('estoque baixo')) {
  throw new Error('Stock screen must keep the honest empty state and low-stock alert.');
}
if (!html.includes('rel="manifest"') || !html.includes('theme-color') || !html.includes('apple-touch-icon') ||
    !estoqueRuntimeSource.includes('beforeinstallprompt') || !estoqueRuntimeSource.includes('Instalar app') ||
    !estoqueRuntimeSource.includes('Adicionar à Tela de Início')) {
  throw new Error('PWA install (manifest tags + button + manual fallback) must be in the built artifact.');
}
const manifest = JSON.parse(manifestSource);
if (manifest.display !== 'standalone' || manifest.icons.length < 3 || !manifest.icons.some(i => i.purpose === 'maskable')) {
  throw new Error('PWA manifest must be standalone with maskable icon.');
}
if (!swSource.includes("indexOf('/api/')") || !swSource.includes("request.method !== 'GET'") ||
    !swSource.includes('sem conexão') || swSource.includes("cache.put(request") && !swSource.includes('STATIC_ASSETS')) {
  throw new Error('Service worker must never cache /api/ or non-GET and must keep the honest offline page.');
}
if (!estoqueRuntimeSource.includes('eddu-backup') || !estoqueRuntimeSource.includes('A restauração não é feita por esta tela') ||
    !estoqueRuntimeSource.includes('possibly_truncated')) {
  throw new Error('Backup must export real JSON and state honestly that restore is via Neon/support.');
}
if (!estoqueRuntimeSource.includes("['09:00', '19:00']") || !estoqueRuntimeSource.includes('AGENDA_EXPEDIENTE_JSON') ||
    !estoqueRuntimeSource.includes('09:00–19:00')) {
  throw new Error('Schedule screen must show the real 09-19 working hours and where they change.');
}
console.log('Estoque/PWA/backup/horários QA: PASS');
// Varredura financeiro/comandas/catálogo (15/12/2026): telas reais do
// Neon (sem window.F/meta/CPV inventados), Open Finance seed fora,
// comissões/fiado/catálogo sobre Neon, PIN fonte única sem exibir o
// padrão, PagBank automático bloqueado e recorte de 500 avisado.
const varreduraFinSource = await readFile('master/runtime-varredura-financeiro.js','utf8');
const manualPaymentsApiSource = await readFile('functions/api/manual-payments.js','utf8');
const paymentsApiSource = await readFile('functions/api/payments.js','utf8');
if (!html.includes('EDDU_VARREDURA_FINANCEIRO_READY') ||
    !varreduraFinSource.includes('computeMonth') ||
    varreduraFinSource.includes('window.F') ||
    varreduraFinSource.includes('grossSales||1280') ||
    varreduraFinSource.includes('Receita líquida teste') ||
    !varreduraFinSource.includes('Open Finance não está conectado')) {
  throw new Error('Varredura financeiro runtime must serve real Neon finance screens without legacy seed values.');
}
if (!navigationHardeningSource.includes("'payableNew'") ||
    !navigationHardeningSource.includes("'commissionPaymentV14'") ||
    !navigationHardeningSource.includes("'performance'") ||
    !navigationHardeningSource.includes('__EDDU_FINANCE_ROUTES') ||
    varreduraFinSource.includes("PIN inicial local: <b>1234</b>")) {
  throw new Error('Finance PIN routes must be the single complete list and never display the default PIN.');
}
if (!paymentsApiSource.includes("provider==='PagBank'") ||
    !paymentsApiSource.includes('PagBank automático está fora da cobrança') ||
    !manualPaymentsApiSource.includes('notifiedApp') ||
    !manualPaymentsApiSource.includes('settledAmount') ||
    !manualPaymentsApiSource.includes('Comissão por item')) {
  throw new Error('Manual banks: PagBank automatic blocked, replay renotifies, settled amount and per-item commission required.');
}
console.log('Varredura financeiro/comandas/catálogo QA: PASS');
// Varredura área A (15/12/2026): Documentos visível, bloqueio hidratado/
// desbloqueável, agendamento manual com descanso/expediente/reserva IA,
// sino marcando lida, meta honesta e dashboard da cliente sem notes.
const varreduraASource = await readFile('master/runtime-varredura-a.js','utf8');
if (!html.includes('EDDU_VARREDURA_A_RUNTIME_READY') || !varreduraASource.includes('Documentos — guia home care e termos') ||
    !varreduraASource.includes("openSheet('documents')") || !varreduraASource.includes('edduOpenResponsibilityTerm()')) {
  throw new Error('Varredura A runtime must be in the built artifact with a visible Documentos entry.');
}
if (varreduraASource.includes("openSheet('termsManager')") || !varreduraASource.includes('views.termsManager')) {
  throw new Error('Legacy termsManager path must be retired in favor of real documents.');
}
if (!varreduraASource.includes('hydrateBlock') || !varreduraASource.includes("insert('agenda_blocks'") ||
    !varreduraASource.includes("delete('agenda_blocks'") || !varreduraASource.includes('todos os profissionais')) {
  throw new Error('Agenda block must hydrate, persist awaiting Neon, warn on all-professionals scope and be removable.');
}
if (!varreduraASource.includes('checkManualSlot') || !varreduraASource.includes('REST_MINUTES = 15') ||
    !varreduraASource.includes('reserva da IA do WhatsApp aguardando aprovação') || !varreduraASource.includes('Fora do expediente')) {
  throw new Error('Manual booking must enforce rest, working hours, blocks and IA reservations with a reason.');
}
if (!varreduraASource.includes('markNotificationsRead') || !varreduraASource.includes("update('notifications'") ||
    !varreduraASource.includes("method: 'PATCH'")) {
  throw new Error('Bell must PATCH read_at when the list opens (staff and client routes).');
}
if (!varreduraASource.includes('defina sua meta') || varreduraASource.includes('7000') ||
    !varreduraASource.includes('paidMonthTotal')) {
  throw new Error('Goal must not be invented and home/performance must share the paid criterion.');
}
if (clientDashboardApiSource.includes('a.notes')) {
  throw new Error('Client dashboard must never select appointments.notes (internal staff notes).');
}
console.log('Varredura A navegação/documentos/agenda QA: PASS');

// Importador do Google Agenda -> fila de aprovações (15/12/2026): IA do
// WhatsApp agenda no calendário do Carlos, app importa pelo endereço
// secreto iCal (segredo GOOGLE_CALENDAR_ICS_URL, nunca logado/devolvido),
// dedupe por UID, pendente até aprovar, recusar não apaga o Google.
const calendarImportSource = await readFile('functions/api/_lib/calendar-import.js','utf8');
if (!calendarImportSource.includes('GOOGLE_CALENDAR_ICS_URL') ||
    !calendarImportSource.includes('parseICS') ||
    !calendarImportSource.includes('planImport') ||
    !calendarImportSource.includes('validCpf') ||
    !calendarImportSource.includes('Calendário não ligado') ||
    !calendarImportSource.includes('WHATSAPP_IA_INSTRUCTION') ||
    !calendarImportSource.includes("'whatsapp-calendario'")) {
  throw new Error('Calendar importer must parse ICS, dedupe by UID, validate CPF and stay honest without the secret.');
}
if (!agendaApprovalsSource.includes('import_calendar') ||
    !agendaApprovalsSource.includes('completeClientForApproval') ||
    !agendaApprovalsSource.includes('calendar_import_detail') ||
    !agendaAprovacoesSource.includes('Importar do calendário agora') ||
    !agendaAprovacoesSource.includes('calendário não ligado') ||
    !agendaAprovacoesSource.includes('Instrução pronta para a IA do WhatsApp') ||
    !html.includes('Importar do calendário agora')) {
  throw new Error('Approvals queue must expose calendar import, honest connection state and the copyable WhatsApp instruction.');
}
if (!agendaReservationsSource.includes('[calendario-ia:') ||
    !agendaReservationsSource.includes('OUTSIDE_WORKING_HOURS') ||
    !agendaReservationsSource.includes('não aprovei por cima')) {
  throw new Error('Calendar approval must respect working hours/rest/conflict and never duplicate the Google event.');
}
console.log('Importador calendário Google -> aprovações QA: PASS');

/* Smokes no gate de QA (auditoria 21/12/2026): conceito + módulos.
   São puros (sem Neon, sem esbuild); ausência ou falha reprova o QA. */
for (const smoke of ['scripts/smoke-conceito-completo.mjs', 'scripts/smoke-auditoria-modulos.mjs', 'scripts/smoke-auditoria-backend.mjs', 'scripts/smoke-defeitos-producao-20261221.mjs']) {
  if (!existsSync(smoke)) throw new Error('SMOKE GATE: missing ' + smoke);
  const run = spawnSync(process.execPath, [smoke], { encoding: 'utf8' });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.status !== 0) {
    if (run.stderr) process.stderr.write(run.stderr);
    throw new Error('SMOKE GATE FAILED: ' + smoke);
  }
}
console.log('Smokes conceito + auditoria de módulos QA: PASS');
