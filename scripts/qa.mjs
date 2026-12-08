import {readFile} from 'node:fs/promises';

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
if (Buffer.byteLength(html) < 2500000) // Limite ajustado em dez/2026: a tela inicial em arte base64 (~920 KB) foi substituída pelo hub + lótus (~140 KB); o artefato legítimo passou de ~3,68 MB para ~2,76 MB.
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


// Frente 7 (dez/2026): foto de referência no agendamento do visitante.
const visitorRefSource = await readFile('master/runtime-visitor-reference.js','utf8');
const photoUploadSource = await readFile('functions/api/drive/photo-upload.js','utf8');
const photoDownloadSource = await readFile('functions/api/drive/photo-download.js','utf8');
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
