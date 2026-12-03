import {readFile} from 'node:fs/promises';

const html = await readFile('dist/index.html','utf8');
const release = JSON.parse(await readFile('dist/version.json','utf8'));
const legacyFree=html.replace(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/gi,'');
const commandApiSource = await readFile('functions/api/commands.js','utf8');
const clientCommandApiSource = await readFile('functions/api/client/commands.js','utf8');
const agendaWorkflowSource = await readFile('master/runtime-agenda-workflow.js','utf8');
const agendaSyncSource = await readFile('master/runtime-agenda-sync.js','utf8');
const agendaRebuildSource = await readFile('master/runtime-agenda-rebuild.js','utf8');
const appointmentApiSource = await readFile('functions/api/appointments.js','utf8');
const agendaDataGuardSource = await readFile('master/runtime-agenda-data-guard.js','utf8');
const commandRuntimeSource = await readFile('master/runtime-command-operations.js','utf8');
const authRuntimeSource = await readFile('master/neon-auth-client.js','utf8');
const appConfigSource = await readFile('functions/api/app-config.js','utf8');
const neonBridgeSource = await readFile('master/neon-live-bridge.js','utf8');
const dataApiSource = await readFile('functions/api/data/[entity].js','utf8');
const payablesRlsMigrationSource = await readFile('db/006_car5_payable_payments_rls.sql','utf8');
const wranglerSource = await readFile('wrangler.toml','utf8');
const paymentApiSource = await readFile('functions/api/payments.js','utf8');
const commandCheckoutSource = await readFile('master/runtime-real-checkout.js','utf8');
const payablesRuntimeSource = await readFile('master/runtime-payables-dashboard.js','utf8');
const clientPortalRuntimeSource = await readFile('master/runtime-client-portal.js','utf8');
const payablesApiSource = await readFile('functions/api/payables.js','utf8');
const receivablesApiSource = await readFile('functions/api/receivables.js','utf8');
const receivablesRuntimeSource = await readFile('master/runtime-receivables.js','utf8');
const cardInvoiceRuntimeSource = await readFile('master/runtime-card-invoices.js','utf8');
const recurringPayableRuntimeSource = await readFile('master/runtime-recurring-payable.js','utf8');
const legacyCheckoutGuardSource = await readFile('master/runtime-legacy-checkout-guard.js','utf8');
const clientSessionApiSource = await readFile('functions/api/client/session.js','utf8');
const authRoutingSource = await readFile('functions/api/_lib/auth.js','utf8');
const clientLinkApiSource = await readFile('functions/api/client/link.js','utf8');
const clientDashboardApiSource = await readFile('functions/api/client/dashboard.js','utf8');
const clientAppointmentApiSource = await readFile('functions/api/client/appointments.js','utf8');
const googleCalendarApiSource = await readFile('functions/api/google-calendar.js','utf8');
const googleCalendarCallbackSource = await readFile('functions/api/google-calendar/callback.js','utf8');
const e2eReleaseGateSource = await readFile('scripts/e2e-release-gate.mjs','utf8');

const commandApiSourceForQA = await readFile('functions/api/commands.js','utf8');
const commandItemInsertStatements = commandApiSourceForQA.split('\n').filter(line=>line.includes('INSERT INTO public.command_items('));
if (commandItemInsertStatements.length!==2 || commandItemInsertStatements.some(line=>!line.includes(',total,')) || commandApiSourceForQA.split('x.total,x.professional_id').length!==3)
  throw new Error('Command item writes must persist total for both create and update.');
const safeModalSource = await readFile('master/runtime-safe-modal.js','utf8');
const navigationHardeningSource = await readFile('master/runtime-navigation-hardening.js','utf8');

if (!e2eReleaseGateSource.includes("manifest?.suite !== 'EDDU_86_E2E'") ||
    !e2eReleaseGateSource.includes("manifest?.tested_commit") ||
    !e2eReleaseGateSource.includes("cases.length!==86") ||
    !e2eReleaseGateSource.includes("manifest?.environment_url") ||
    !e2eReleaseGateSource.includes("PRODUCTION BLOCKED"))
  throw new Error('Production deploy workflow must require commit-bound evidence for all 86 E2E cases.');
if (!safeModalSource.includes('EDDU_SAFE_MODAL_RUNTIME_READY') || !safeModalSource.includes("event.key === 'Escape'") || !safeModalSource.includes("querySelectorAll('button:not([type])')"))
  throw new Error('Safe modal runtime must normalize button types and close with Escape.');
if (/panel\.addEventListener\(['"]click['"][^\n]*stopPropagation/.test(safeModalSource) ||
    /sheet\.addEventListener\(['"]click['"][^\n]*stopPropagation/.test(safeModalSource))
  throw new Error('Modal content must preserve bubbling to document-level save/cancel/delete handlers.');
if (!safeModalSource.includes("event.stopImmediatePropagation()") ||
    !safeModalSource.includes("window.closeSheet?.()") ||
    !safeModalSource.includes("event.key === 'Escape'") ||
    !safeModalSource.includes("normalizeButtons"))
  throw new Error('Modal close and Escape actions must work without blocking internal save handlers.');
if (/stopPropagation/.test(navigationHardeningSource) ||
    !navigationHardeningSource.includes('shade.onclick=null') ||
    !navigationHardeningSource.includes('close.onclick=null'))
  throw new Error('Navigation hardening must not install competing modal-close handlers.');
if (!html.includes('EDDU_SAFE_MODAL_RUNTIME_READY'))
  throw new Error('Safe modal runtime is missing from the built Master artifact.');
if (/<form\\b/i.test(html) || /\\bonsubmit\\s*=/i.test(html))
  throw new Error('Unexpected native form/onsubmit found; review submit semantics before release.');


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
if (!agendaSyncSource.includes('async function ensureAgendaCatalogReady()') ||
    !agendaSyncSource.includes('await ensureAgendaCatalogReady();') ||
    !agendaSyncSource.includes('O Neon não confirmou o carregamento do catálogo.'))
  throw new Error('Agenda must not display an empty service catalogue when Neon synchronization fails.');
if (!agendaSyncSource.includes('function timeOptions(') ||
    !agendaSyncSource.includes('id="aptStart"') ||
    !agendaSyncSource.includes('id="aptEnd"'))
  throw new Error('Agenda start/end times must remain selectable time dropdowns.');
if (!agendaSyncSource.includes('services:selectedServices.map(selected=>({service_id:selected.id,price:Number(selected.appointment_price),duration_minutes:Number(selected.appointment_duration)}))') ||
    !appointmentApiSource.includes('INSERT INTO public.appointment_services'))
  throw new Error('Agenda must persist each selected service in the atomic Neon appointment transaction.');
if (!agendaRebuildSource.includes('data-eddu-agenda-service') ||
    !agendaRebuildSource.includes('apt-service-checkbox') ||
    !agendaRebuildSource.includes('edduAgendaServiceSummary') ||
    !agendaRebuildSource.includes('edduAddServiceFromAgenda') ||
    !agendaRebuildSource.includes('edduAgendaServiceToggle') ||
    !agendaRebuildSource.includes('edduAgendaServiceDropdown') ||
    !agendaRebuildSource.includes('data-eddu-service-price'))
  throw new Error('Multi-service checklist must preserve selected service inputs, show totals, and retain Add Service action.');
if (!agendaDataGuardSource.includes('window.EDDU_AGENDA_DATA_GUARD_READY=true') || !agendaDataGuardSource.includes('if(Array.isArray(value))') || !html.includes('EDDU_AGENDA_DATA_GUARD_READY'))
  throw new Error('Agenda collection guard must normalize arrays before navigation and rendering.');
if (!dataApiSource.includes('function cleanPayload(table, body, partial = false)') ||
    !dataApiSource.includes("if (!partial) for (const field of required[table] || [])") ||
    !dataApiSource.includes('cleanPayload(table, body, true)') ||
    !dataApiSource.includes('if (!partial || hasStart || hasEnd)') ||
    !dataApiSource.includes("if (table === 'commands' && !partial && row.total == null)"))
  throw new Error('Agenda and command status-only PATCH operations must preserve existing fields and totals.');
const serverAuthSources = [appointmentApiSource,dataApiSource,paymentApiSource,commandApiSourceForQA,payablesApiSource,receivablesApiSource,clientSessionApiSource,clientLinkApiSource,clientDashboardApiSource,clientAppointmentApiSource,clientCommandApiSource,googleCalendarApiSource];
if (!authRoutingSource.includes('QA_PREVIEW_HOST') || !authRoutingSource.includes('QA_AUTH_URL') || !authRoutingSource.includes('DEFAULT_AUTH_URL') || serverAuthSources.some(source=>!source.includes('authUrlForRequest')))
  throw new Error('Every server API must validate Neon sessions against the active deployment auth issuer (isolated QA or production).');
const healthApiSource = await readFile('functions/api/health.js','utf8');
if (!healthApiSource.includes("current_setting('neon.branch_id',true)") || !healthApiSource.includes("QA_BRANCH_ID='br-square-term-b4stibgs'") || !healthApiSource.includes("PRODUCTION_BRANCH_ID='br-late-darkness-b4d18yt1'") || !healthApiSource.includes("databaseTarget:'mismatch'"))
  throw new Error('Health check must fail closed when Preview and production connect to the wrong Neon branch.');
if (!authRuntimeSource.includes("fetch('/api/app-config'") || !authRuntimeSource.includes('AUTH_URL=String(config.authUrl)') || !authRuntimeSource.includes('DATA_API_URL=String(config.dataApiUrl)'))
  throw new Error('Browser Neon Auth must load the active deployment URLs instead of hardcoding the QA branch.');
if (!appConfigSource.includes('env?.NEON_AUTH_URL') || !appConfigSource.includes('env?.NEON_DATA_API_URL') || !appConfigSource.includes('ep-sweet-meadow-b43jne0i'))
  throw new Error('Public Neon app config must support environment overrides and default to production.');
if (!payablesRuntimeSource.includes("viewsRef.performance=function()") ||
    !payablesRuntimeSource.includes("viewsRef.reports=function()") ||
    !payablesRuntimeSource.includes("window.data?.financialTransactions") ||
    !payablesRuntimeSource.includes("updateCommercialOverlay") ||
    !payablesRuntimeSource.includes("data-source','neon-financial-transactions"))
  throw new Error('Commercial dashboard and reports must use Neon transactions, never the static sales demo.');
if (!googleCalendarApiSource.includes("GOOGLE_TOKEN_ENCRYPTION_KEY") ||
    !googleCalendarApiSource.includes("AES-GCM") ||
    !googleCalendarApiSource.includes("https://www.googleapis.com/calendar/v3/calendars/primary/events") ||
    !googleCalendarApiSource.includes("handleGoogleCalendarCallback") ||
    !googleCalendarCallbackSource.includes("handleGoogleCalendarCallback") ||
    !clientPortalRuntimeSource.includes("fetch('/api/google-calendar'") || !clientPortalRuntimeSource.includes("Authorization:'Bearer '+token") || !clientPortalRuntimeSource.includes('window.edduGoogleCalendarSync=async function') ||
    !agendaSyncSource.includes("window.edduGoogleCalendarSync(hydrated,'create')") ||
    !agendaWorkflowSource.includes("window.edduGoogleCalendarSync({...apt,...saved,date,start,end},'update')") ||
    !agendaWorkflowSource.includes("window.edduGoogleCalendarSync({...apt,...saved,status:'Cancelado'},'cancel')"))
  throw new Error('Google Calendar must use authenticated OAuth, encrypted server-side tokens, and sync create/update/cancel events.');
if (!clientAppointmentApiSource.includes("lower(role) IN ('client','cliente')") ||
    !clientAppointmentApiSource.includes("INSERT INTO public.appointments") ||
    !clientAppointmentApiSource.includes("INSERT INTO public.appointment_services") ||
    !clientAppointmentApiSource.includes("TIME_CONFLICT") ||
    !clientPortalRuntimeSource.includes("window.views.booking=bookingView") ||
    !clientPortalRuntimeSource.includes("data-eddu-client-booking=\"submit\"") ||
    !clientPortalRuntimeSource.includes("'/api/client/appointments'"))
  throw new Error('Client booking must use an authenticated Neon workflow with server-side availability and persisted service links.');
if (/Limpeza de Pele.*R\$ 180,00|Spa Capilar.*R\$ 220,00/.test(clientPortalRuntimeSource))
  throw new Error('Hard-coded demo service prices must not remain in the client booking flow.');
if (!authRuntimeSource.includes('client.auth.signIn.email') || !authRuntimeSource.includes('showLogin();'))
  throw new Error('Neon Auth login must remain enabled for staff access.');
if (!authRuntimeSource.includes('/request-password-reset') ||
    !authRuntimeSource.includes('/reset-password') ||
    !authRuntimeSource.includes('EDDU_NEON_REQUEST_PASSWORD_RESET') ||
    !authRuntimeSource.includes('EDDU_NEON_RESET_PASSWORD') ||
    !authRuntimeSource.includes('id="eddu-neon-forgot"') ||
    !authRuntimeSource.includes('id="eddu-neon-confirm"') ||
    !authRuntimeSource.includes("next==='forgot'") ||
    !authRuntimeSource.includes("next==='reset'"))
  throw new Error('Neon Auth must expose a complete password reset request and completion flow.');
if (!paymentApiSource.includes('EDDU_PAYMENT_AUTH_VALIDATION_FAILED'))
  throw new Error('Payment auth validation must fail closed without causing an unhandled runtime exception.');
if (!receivablesApiSource.includes('EDDU_RECEIVABLES_AUTH_UNAVAILABLE'))
  throw new Error('Receivables auth must fail closed when its auth provider cannot be reached.');
if (!authRuntimeSource.includes('client.auth.signIn.email') || !authRuntimeSource.includes('showLogin();'))
  throw new Error('Neon Auth login must remain enabled for staff access.');
if (!paymentApiSource.includes('EDDU_PAYMENT_AUTH_VALIDATION_FAILED'))
  throw new Error('Payment auth validation must fail closed without causing an unhandled runtime exception.');
if (!commandRuntimeSource.includes('await window.EDDU_NEON_REFRESH_SESSION()'))
  throw new Error('Command operations must refresh the Neon session before checking sync state.');

if (!payablesRuntimeSource.includes('EDDU_PAYABLES_RUNTIME_READY') || !payablesRuntimeSource.includes("'/api/payables'"))
  throw new Error('Payables dashboard must use the authenticated Neon API.');
if (!payablesApiSource.includes('public.payable_payments') || !payablesApiSource.includes('PAYMENT_EXCEEDS_BALANCE_OR_ACCOUNT_CLOSED') || !payablesApiSource.includes("status='Cancelada'"))
  throw new Error('Payables API must persist partial payments, cancellation and protected hard delete.');
if (!payablesApiSource.includes('public.financial_transactions'))
  throw new Error('Payables must update the consolidated financial ledger.');
if (!dataApiSource.includes("'classification','paid_amount','cancelled_at','cancelled_reason','attachment_ref'"))
  throw new Error('Generic Neon persistence must accept all new payables columns.');
const gatewayRuntimeSource = await readFile('master/runtime-gateway-settings.js','utf8');
if (!payablesRlsMigrationSource.includes("eddu_two_admins_only_card_invoices") ||
    !payablesRlsMigrationSource.includes("AS RESTRICTIVE") ||
    !payablesRlsMigrationSource.includes("eddu_restrict_payable_ledger_to_two_admins"))
  throw new Error('RLS migration must restrict card invoices and payable ledger rows to the two admins.');
if (!recurringPayableRuntimeSource.includes("window.saveRecurringPayable33") ||
    !recurringPayableRuntimeSource.includes("fetch('/api/payables'") ||
    !recurringPayableRuntimeSource.includes("automation_status:'awaiting_scheduler'") ||
    !recurringPayableRuntimeSource.includes("first_occurrence_only:true"))
  throw new Error('Recurring payable must persist its first occurrence and must not claim an unavailable automatic scheduler.');
if (!cardInvoiceRuntimeSource.includes("action:'card_invoice'") ||
    !cardInvoiceRuntimeSource.includes("payload.invoice?.payable?.id") ||
    !dataApiSource.includes("table === 'payables' || table === 'card_invoices'") ||
    !payablesApiSource.includes("body.action==='card_invoice'") ||
    !payablesApiSource.includes("INSERT INTO public.card_invoices") ||
    !payablesApiSource.includes("INSERT INTO public.payables"))
  throw new Error('Card invoice save must create the invoice, linked payable and ledger in Neon, restricted to the two administrators.');
if (!legacyCheckoutGuardSource.includes('window.views.clientCheckout') ||
    !legacyCheckoutGuardSource.includes('window.views.commandClientCheckout') ||
    !legacyCheckoutGuardSource.includes('window.__edduOpenGatewayRanking') ||
    !legacyCheckoutGuardSource.includes('window.payCommandTestV30'))
  throw new Error('Legacy checkout screens must route to the real gateway and disable test-only payment buttons.');
if (!receivablesApiSource.includes('jsonb_to_recordset') ||
    !receivablesApiSource.includes("INSERT INTO public.receivable_installments") ||
    !receivablesApiSource.includes("INSERT INTO public.financial_transactions") ||
    !receivablesApiSource.includes("FOR UPDATE") ||
    !receivablesApiSource.includes("THEN 'Parcial'"))
  throw new Error('Receivables API must atomically create installments and record partial receipts in the financial ledger.');
if (!receivablesRuntimeSource.includes("window.views.receivables") ||
    !receivablesRuntimeSource.includes('data-eddu-recv-action="save"') ||
    !receivablesRuntimeSource.includes('data-eddu-recv-action="save-payment"') ||
    !receivablesRuntimeSource.includes("request('POST',{action:'payment'"))
  throw new Error('Receivables module must use real Neon CRUD and payment actions.');

if (!paymentApiSource.includes("createRemoteJWKSet, jwtVerify") ||
    !paymentApiSource.includes("paymentJwks(authUrlForRequest(request,env))") ||
    !agendaRebuildSource.includes("edduAgendaServiceOptions") ||
    !agendaRebuildSource.includes("edduAgendaServiceSummary") ||
    !commandRuntimeSource.includes("Nenhum profissional ativo foi carregado do Neon.") ||
    !legacyCheckoutGuardSource.includes('#inst option[value="12"]'))
  throw new Error('Runtime regression: payment JWT auth, readable multi-service agenda picker, command catalog pre-sync, and legacy 12x removal must be present.');
if (!paymentApiSource.includes("method==='debit_card'?['PagBank']") ||
    !paymentApiSource.includes("config.debit_enabled===true") ||
    !paymentApiSource.includes("SELECT gateway,active,pix_enabled,debit_enabled,credit_card_enabled,fee_config FROM public.payment_gateway_configs") ||
    !paymentApiSource.includes("Number(b.net_amount)-Number(a.net_amount)") ||
    !commandCheckoutSource.includes('<option value="debit_card">') ||
    !commandCheckoutSource.includes('<option value="6">6x</option>') ||
    !gatewayRuntimeSource.includes('data-eddu-gateway-toggle="debit_enabled"'))
  throw new Error('Checkout must support PagBank debit, credit installments 1x–6x, and rank known net liquidity highest-first.');
if (!gatewayRuntimeSource.includes("client.update('payment_gateway_configs'") ||
    !gatewayRuntimeSource.includes("client.insert('payment_gateway_configs'") ||
    !gatewayRuntimeSource.includes('data-eddu-gateway-action="save"'))
  throw new Error('Smart Gateway settings must persist through the authenticated Neon API.');
if (!paymentApiSource.includes("gatewayConfigAllows(config,method)") ||
    !paymentApiSource.includes("gatewayConfigAllows(gatewayConfig,method)") ||
    !paymentApiSource.includes("neon_gateway_config"))
  throw new Error('Checkout ranking and payment creation must enforce persisted gateway rules and rates.');
if (!dataApiSource.includes("payment_gateway_configs: ['gateway','active','pix_enabled','debit_enabled','credit_card_enabled','fee_config']"))
  throw new Error('Generic Neon API must support persisted gateway settings.');
if (!payablesApiSource.includes("const FINANCE_ADMIN_EMAILS = new Set") ||
    !payablesApiSource.includes("canManageFinance(user, auth)") ||
    !payablesApiSource.includes("String(user?.auth_user_id || '') === String(auth.id)"))
  throw new Error('Dedicated payables API must require one of the two linked admin identities.');
if (!dataApiSource.includes("const EXCLUSIVE_PAYABLE_ADMIN_EMAILS = new Set") ||
    !dataApiSource.includes("if (table === 'payables' || table === 'card_invoices')") ||
    !dataApiSource.includes("allowed(user, table, method, authUser)") ||
    !dataApiSource.includes("isExclusivePayableAdmin(user,authUser)") ||
    !dataApiSource.includes("type <> 'payable'"))
  throw new Error('Generic data API must restrict payables, card invoices and payable ledger rows to the two linked administrators.');
for (const email of ['bragace28@gmail.com','fedgard67@gmail.com']) {
  if (!payablesApiSource.includes(email) || !dataApiSource.includes(email))
    throw new Error('Both authorized payables administrators must remain in both API allowlists.');
}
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
if (Buffer.byteLength(html) < 3000000)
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
if (!html.includes("operation:'delete'") || !html.includes('eddu_masterFinance') || !html.includes('commandItems')) throw new Error('Neon DELETE, command item or finance bridge is missing.');
console.log('Master shared state, command items, Neon delete and finance QA: PASS');
if (!html.includes('const views=window.views={'))
  throw new Error('Master view registry is not shared with the checkout runtime.');
if (!html.includes('window.__EDDU_MASTER_LOCAL_DATA=window.data=') || html.includes('APT-DEMO-1') || html.includes('APT-DEMO-2'))
  throw new Error('Master agenda still contains local/demo business data.');
if (!html.includes('eddu_master_data_v1') || !html.includes("operation:'delete'"))
  throw new Error('Neon write-through or DELETE synchronization is missing.');
console.log('Master shared state, demo-data removal and Neon DELETE QA: PASS');
if (!html.includes('EDDU_AGENDA_RUNTIME_READY') || !html.includes('clientAppointmentsView') || !html.includes('edduSaveAppointment')) throw new Error('Agenda create/close/client visibility runtime is missing.');
console.log('Master Agenda save, modal controls and client view QA: PASS');
if (!html.includes('openAgendaProfessionalCreateM') || !html.includes('saveAgendaProfessionalM') || !html.includes('openAgendaServiceCreateM') || !html.includes('saveAgendaServiceM'))
  throw new Error('Agenda professional/service registration flow is missing from production artifact.');
if (html.includes('Vincule o mesmo e-mail usado no acesso do cliente antes de agendar.'))
  throw new Error('Client email must not block professional-side appointment creation.');
console.log('Agenda professional/service registration and optional client email QA: PASS');
if (!html.includes('EDDU_COMMANDS_RUNTIME_READY') || !html.includes('edduCreateCommand') || !html.includes('edduCancelCommand') || !html.includes('edduSendCommandToPayment'))
  throw new Error('Real Neon command create/cancel/payment actions are missing from production artifact.');
if (!html.includes('Central de Comandas') || !html.includes('command-hub') || !html.includes('command-tile') ||
    !html.includes('data-eddu-command-action="new"') || !html.includes('data-eddu-command-action="ongoing"') ||
    !html.includes('Comandas em aberto') || !html.includes('Comandas aguardando pagamento') || !html.includes('Cancelar comanda') || !html.includes('Enviar para pagamento'))
  throw new Error('Approved Command Center hub, open-command list or lifecycle actions are missing from production artifact.');
if (!commandRuntimeSource.includes("const awaitingStatuses=['awaiting_payment','payment_pending']") ||
    !commandRuntimeSource.includes("view==='awaiting'") ||
    !commandRuntimeSource.includes('data-eddu-command-action="awaiting"'))
  throw new Error('Command Center must separate open commands from commands awaiting payment.');
console.log('Neon command lifecycle create, cancel and checkout QA: PASS');
for (const token of ['Comandas em aberto','Adicionar item','Cupom de desconto','Editar comanda','Excluir comanda','add-draft-item','edduClientPendingCommands','/api/client/commands','Pagar agora'])
  if (!html.includes(token)) throw new Error('Command multi-item, coupon, edit/delete or client checkout flow is missing: '+token);
console.log('Command workspace multi-item, coupons, CRUD and client-app payment QA: PASS');
for (const token of ['/api/commands','saveCommandTransaction','edduCreateCommandFromAppointment','edduCommandError'])
  if (!html.includes(token)) throw new Error('Atomic command save integration is missing: '+token);
for (const token of ['Iniciar atendimento','Cancelar atendimento','Reagendar atendimento','eddu-agenda-save-reschedule','in_progress','rescheduled'])
  if (!html.includes(token)) throw new Error('Agenda lifecycle controls are missing: '+token);
console.log('Atomic Neon command transaction and agenda lifecycle QA: PASS');
if (!commandApiSource.includes("match(/^Bearer\\s+(.+)$/i)")) throw new Error('Atomic command API bearer token parser is invalid.');
if (!commandApiSource.includes('${auth.id})') || commandApiSource.includes('${user.id})')) throw new Error('Command creator must use Neon Auth user ID to satisfy commands.created_by foreign key.');
if (!clientCommandApiSource.includes('!/^Bearer\\s+\\S+/i.test(authorization)')) throw new Error('Client command API bearer token parser is invalid.');
if (!agendaWorkflowSource.includes("button.closest('.option,.card,article")) throw new Error('Agenda lifecycle controls are not attached to each appointment card.');
if (!agendaWorkflowSource.includes('window.__EDDU_SELECTED_DAY')) throw new Error('Agenda lifecycle does not track the selected calendar day.');
console.log('Persistent command authentication and per-appointment lifecycle regression QA: PASS');
const clientAgendaSource = agendaSyncSource.slice(agendaSyncSource.indexOf('function clientAppointmentsView'),agendaSyncSource.indexOf("window.addEventListener('eddu-neon-data-loaded'"));
for (const token of ['apt-service-checkbox','aptServicesSummary','appointment_price','appointment_duration'])
  if (!agendaSyncSource.includes(token)) throw new Error('Professional multi-service booking or pricing is missing: '+token);
if (!appointmentApiSource.includes('INSERT INTO public.appointment_services') || !appointmentApiSource.includes('jsonb_to_recordset') || !appointmentApiSource.includes('INSERT INTO public.appointments'))
  throw new Error('Multi-service appointments must be saved atomically with every appointment_services row in Neon.');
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
if (commandCheckoutSource.includes("fetch('/api/commands'") || !commandCheckoutSource.includes('await window.EDDU_NEON_SYNC?.()') || !commandCheckoutSource.includes('data.commandItems') || !commandCheckoutSource.includes("'awaiting_payment'") || !commandCheckoutSource.includes('itemTotal-discount'))
  throw new Error('Gateway checkout must read and validate the saved command and items without rewriting a closed command.');
if (!commandCheckoutSource.includes('O gateway criou a cobrança, mas a comanda não confirmou o status de pagamento pendente no Neon.'))
  throw new Error('Gateway checkout must verify the persisted payment_pending status.');
if (!commandCheckoutSource.includes("el.matches?.('[data-eddu-command-action]')") || commandCheckoutSource.includes('Registrar pagamento no PDV'))
  throw new Error('Legacy click interception must not hijack command actions or expose an inert PDV placeholder.');
if (!agendaWorkflowSource.includes('findCardAppointment(card,editButton,used)') || !agendaWorkflowSource.includes('if(!terminal&&!inProgress)') || !agendaWorkflowSource.includes('comanda fechada ou enviada ao pagamento'))
  throw new Error('Agenda cards must bind lifecycle actions to the exact appointment and block invalid state transitions.');
if (!agendaWorkflowSource.includes("const existing=rows('commands').find(c=>c.appointment_id===id&&['open','in_service'].includes(String(c.status||'').toLowerCase()))") || !agendaWorkflowSource.includes('comanda fechada ou enviada ao pagamento'))
  throw new Error('Starting an appointment must not reopen a command already sent to payment.');
if (!commandRuntimeSource.includes('Comandas em aberto</b>') || !commandRuntimeSource.includes('＋ Lançar comanda'))
  throw new Error('Command hub must retain the approved three-action layout labels.');
if (!commandApiSourceForQA.includes('jsonb_to_recordset') || !commandApiSourceForQA.includes('INSERT INTO public.command_items'))
  throw new Error('Command save must persist command and items in one transaction.');
if (!agendaWorkflowSource.includes('A comanda não foi localizada após a sincronização confirmada com o Neon.'))
  throw new Error('Agenda start flow must synchronize Neon before opening the linked command.');
if (!agendaSyncSource.includes('.eddu-agenda-service-dropdown[hidden]') || !agendaSyncSource.includes('.eddu-agenda-service-option') || !agendaSyncSource.includes('grid-template-columns:minmax(0,1fr)'))
  throw new Error('Agenda mobile service rows must render checkbox and description in separate responsive columns.');
console.log('Agenda and Command atomic save, checkout handoff and responsive QA: PASS');

if (!appointmentApiSource.includes("b.professional_id=${body.professional_id} OR b.professional_id IS NULL") ||
    !agendaSyncSource.includes('function blockOverlaps(block, professionalId, startDate, endDate)') ||
    !agendaSyncSource.includes('block?.starts_at || block?.startsAt') ||
    !agendaSyncSource.includes("rows('blocks').some(block => blockOverlaps(block, professionalId, startDate, endDate))"))
  throw new Error('Agenda must block time intervals for both a specific professional and global Neon blocks.'); 
console.log('Agenda global and professional-specific time-block regression QA: PASS');

if (!appointmentApiSource.includes("if(!['POST','PATCH'].includes(request.method))") ||
    !appointmentApiSource.includes('pg_advisory_xact_lock') ||
    (appointmentApiSource.match(/professional_id IS NULL/g)||[]).length < 2)
  throw new Error('Agenda create, reschedule and status actions must use the authenticated, serialized server API with global block checks.');
if (!commandApiSourceForQA.includes("method==='DELETE'?['commands.delete']") ||
    !commandApiSourceForQA.includes('COMMAND_HAS_ACTIVE_PAYMENT_OR_NOT_CANCELLABLE') ||
    !commandApiSourceForQA.includes("request.method==='DELETE'") ||
    !commandApiSourceForQA.includes("body.action||''") ||
    !commandApiSourceForQA.includes("status='awaiting_payment'") ||
    !commandApiSourceForQA.includes("status='cancelled'"))
  throw new Error('Command close, cancel and delete actions must be enforced by atomic server operations.');
if (!commandRuntimeSource.includes("return !['cancelled','canceled','failed','refunded','expired','rejected'].includes(status)") ||
    !commandRuntimeSource.includes("commandRequest('PATCH',{id,action:'close'})") ||
    !commandRuntimeSource.includes("commandRequest('PATCH',{id,action:'cancel'})") ||
    !commandRuntimeSource.includes("commandRequest('DELETE',{id})"))
  throw new Error('Command action buttons must call the authenticated lifecycle API instead of independent row writes.');
console.log('Agenda PATCH lifecycle and atomic Command action QA: PASS');
if (!agendaSyncSource.includes('window.openAgendaEditM = async function (id)') ||
    !agendaSyncSource.includes('window.saveAgendaEditM = async function (id)') ||
    !agendaSyncSource.includes('aptEditClientId') || !agendaSyncSource.includes('aptEditProfessionalId') ||
    !agendaSyncSource.includes('apt-edit-service-checkbox') || !agendaSyncSource.includes('aptEditServicesSummary') ||
    !agendaSyncSource.includes('window.saveAgendaEditServiceM'))
  throw new Error('Agenda edit must persist client, professional, multiple services, custom service, prices and duration.');
if (!appointmentApiSource.includes("const fullEdit=['client_id','professional_id','services']") ||
    !appointmentApiSource.includes('removed_services') || !appointmentApiSource.includes('jsonb_to_recordset') ||
    !appointmentApiSource.includes("b.professional_id=${body.professional_id} OR b.professional_id IS NULL"))
  throw new Error('Agenda edit must atomically update appointment fields, service links and global schedule conflicts.');
if (!dataApiSource.includes("['appointments','appointment_services'].includes(table)") || !dataApiSource.includes('USE_APPOINTMENTS_API'))
  throw new Error('Generic data API must not bypass the conflict-safe appointment transaction.');
if (!commandCheckoutSource.includes('id="v52RankInstallments" style="display:none;margin-top:10px"') ||
    !commandCheckoutSource.includes('<option value="6">6x</option>'))
  throw new Error('Credit-card checkout must expose a valid 1–6 installment selector.');
console.log('Agenda edit persistence, generic write guard and installment checkout QA: PASS');
if (!commandRuntimeSource.includes('Array.isArray(data().commands)?data().commands') ||
    !commandRuntimeSource.includes('A comanda precisa ter ao menos um item e valor total maior que zero antes de fechar.'))
  throw new Error('Command list must use Neon as the source of truth and reject empty command closure.');
if (!commandApiSourceForQA.includes('!Number.isFinite(discount)') ||
    !commandApiSourceForQA.includes('AND c.total>0') ||
    !commandApiSourceForQA.includes('COMMAND_EMPTY_OR_HAS_ACTIVE_PAYMENT_OR_NOT_OPEN'))
  throw new Error('Command API must validate financial totals and refuse invalid close operations.');
console.log('Neon source-of-truth and command financial guard QA: PASS');
if (!commandApiSourceForQA.includes("status IN ('open','in_service')") || !commandApiSourceForQA.includes('NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.command_id=${body.id}')))
  throw new Error('In-service commands remain editable only while no active or settled payment exists.');
if (!commandRuntimeSource.includes('const hasPendingPayment=blockingPayment(c.id);'))
  throw new Error('Command cards must hide edit/payment actions when a charge is active or settled.');
if (!agendaSyncSource.includes("!['requested','pending','solicitado'].includes(String(hydrated.status||'').toLowerCase())"))
  throw new Error('Google Calendar must not receive pending appointment requests as confirmed events.');
if (!agendaWorkflowSource.includes('Google Calendar start sync failed'))
  throw new Error('Starting an appointment must synchronize its calendar event.');



