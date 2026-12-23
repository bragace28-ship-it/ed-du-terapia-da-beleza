/* ED & DU — Conciliação bancária + histórico financeiro (dez/2026).
   O extrato é lido NO APARELHO (OFX/CSV/PDF/foto) e só vira histórico
   depois da revisão e confirmação do Carlos. Cada movimentação fica
   guardada no Neon em financial_transactions (type='bank_statement',
   status='statement' para não misturar com o fluxo de caixa do app;
   valor com sinal, saldo, conta e chave de deduplicação no metadata).
   Subir o mesmo período de novo não duplica. A conciliação casa as
   movimentações com pagamentos de comandas/gateways e contas pagas;
   o que não casa aparece dos dois lados como divergência registrada.
   Sem DDL novo: usa a tabela financeira que já existe em produção. */
import { neon } from '@neondatabase/serverless';
import { getNeonAuthUser } from './_lib/neon-jwt.js';
import {
  BANK_ACCOUNTS, CLASSIFICATIONS, validateStatementImport,
  matchEntries, entryState, computeHistoryAnalysis
} from './_lib/bank-reconciliation.js';
import { consolidateHistory, validateHistoricalCommand } from './_lib/historical-import.js';
import { validateFixedBillConfirm, nextDueDate, payableClassification } from './_lib/fixed-bills.js';
import { categorizeExpense } from './_lib/expense-categories.js';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store, private', 'Vary': 'Cookie, Authorization', 'X-Content-Type-Options': 'nosniff' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean = value => String(value ?? '').trim();

async function applicationUser(sql, auth) {
  const rows = await sql`SELECT id,auth_user_id,name,email,role,status,permissions
    FROM public.app_users
    WHERE auth_user_id=${auth.id} OR lower(email)=${auth.email}
    ORDER BY CASE WHEN auth_user_id=${auth.id} THEN 0 ELSE 1 END LIMIT 2`;
  if (rows.length !== 1) return null;
  let user = rows[0];
  if (!['active', 'ativo'].includes(String(user.status || '').toLowerCase())) return null;
  if (user.auth_user_id && String(user.auth_user_id) !== auth.id) return null;
  if (!user.auth_user_id) { if(!auth.emailVerified||!auth.email)return null; /* vínculo por e-mail exige e-mail verificado */
    const linked = await sql`UPDATE public.app_users SET auth_user_id=${auth.id},updated_at=now()
      WHERE id=${user.id} AND auth_user_id IS NULL
      RETURNING id,auth_user_id,name,email,role,status,permissions`;
    if (linked.length !== 1) return null;
    user = linked[0];
  }
  return user;
}
function canManageFinance(user) {
  if (['admin', 'owner', 'super_admin', 'administrator'].includes(String(user?.role || '').toLowerCase())) return true;
  const p = user?.permissions;
  if (Array.isArray(p)) return p.includes('*') || p.includes('finance') || p.includes('finance.*') || p.includes('payables');
  return !!(p && typeof p === 'object' && (p['*'] === true || p.finance === true || p['finance.*'] === true || p.payables === true || p.finance?.create === true || p.finance?.read === true || p.finance?.update === true));
}
function validOrigin(request) {
  const origin = request.headers.get('Origin');
  try { return !!origin && new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}
async function context(request, env) {
  if (!env.NEON_DATABASE_URL) throw Object.assign(new Error('DATABASE_NOT_CONFIGURED'), { status: 503 });
  const auth = await getNeonAuthUser(request, env);
  if (!auth) throw Object.assign(new Error('UNAUTHORIZED'), { status: 401 });
  const sql = neon(env.NEON_DATABASE_URL);
  const user = await applicationUser(sql, auth);
  if (!user || !canManageFinance(user)) throw Object.assign(new Error('FORBIDDEN'), { status: 403 });
  return { sql, auth, user };
}

/* Neon devolve timestamptz/date como Date em alguns caminhos:
   String(Date) vira "Mon Dec 22..." e o mês nunca casa — histórico
   guardado aparecia R$ 0/nada em nov/dez (22/12/2026). Normaliza. */
function isoDate(value) {
  if (!value) return '';
  if (value instanceof Date) return isNaN(value) ? '' : value.toISOString().slice(0, 10);
  const s = String(value);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = new Date(s);
  return isNaN(d) ? '' : d.toISOString().slice(0, 10);
}
function rowToEntry(row) {
  const meta = row.metadata || {};
  return {
    id: row.id,
    account: meta.account || '',
    date: isoDate(row.paid_at || row.due_date),
    description: row.description,
    amount: Number(meta.signed_amount ?? (row.direction === 'out' ? -row.amount : row.amount)),
    balance: meta.balance === null || meta.balance === undefined ? null : Number(meta.balance),
    bank_id: meta.bank_id || null,
    classification: meta.classification || row.category || 'outro',
    /* Categoria/lado da leitura: guardado no registro quando existe;
       registro antigo é categorizado na leitura, sem gravar nada. */
    expense_category: meta.expense_category || (Number(meta.signed_amount ?? (row.direction === 'out' ? -row.amount : row.amount)) < 0
      ? categorizeExpense(row.description).category : null),
    expense_scope: meta.expense_scope || (Number(meta.signed_amount ?? (row.direction === 'out' ? -row.amount : row.amount)) < 0
      ? categorizeExpense(row.description).scope : null),
    invoice_payment: meta.invoice_payment === true,
    invoice_matched: meta.invoice_matched || null,
    dedupe_key: meta.dedupe_key || row.id,
    source_file: meta.source_file || null,
    imported_at: row.created_at
  };
}

async function loadEntries(sql, account) {
  const rows = account
    ? await sql`SELECT id,description,amount,direction,paid_at,due_date,category,metadata,created_at
        FROM public.financial_transactions
        WHERE type='bank_statement' AND metadata->>'account'=${account}
        ORDER BY paid_at DESC NULLS LAST, created_at DESC LIMIT 5001`
    : await sql`SELECT id,description,amount,direction,paid_at,due_date,category,metadata,created_at
        FROM public.financial_transactions
        WHERE type='bank_statement'
        ORDER BY paid_at DESC NULLS LAST, created_at DESC LIMIT 5001`;
  const entries = rows.slice(0, 5000).map(rowToEntry);
  entries.truncated = rows.length > 5000;
  return entries;
}

/* Registros do app para casar: pagamentos quitados (comandas/gateways/
   PDV manual) e contas a pagar pagas, nos últimos 13 meses. */
async function loadAppRecords(sql) {
  const payments = await sql`
    SELECT p.id, p.amount, p.paid_at, p.gateway, p.method,
      COALESCE(c.name,'') AS client_name
    FROM public.payments p
    LEFT JOIN public.clients c ON c.id=p.client_id
    WHERE upper(p.status) IN ('PAID','RECEIVED','CONFIRMED','PAYED','SETTLED','PAGO','PAGA')
      AND p.paid_at IS NOT NULL
      AND p.paid_at >= (now() - INTERVAL '13 months')
    ORDER BY p.paid_at ASC LIMIT 5000`;
  const payablePayments = await sql`
    SELECT pp.id, pp.amount, pp.paid_at, pp.method, pa.description AS payable_description
    FROM public.payable_payments pp
    JOIN public.payables pa ON pa.id=pp.payable_id
    WHERE pp.paid_at >= (now() - INTERVAL '13 months')
    ORDER BY pp.paid_at ASC LIMIT 5000`;
  return [
    ...payments.map(p => ({
      kind: 'payment', id: p.id, date: isoDate(p.paid_at),
      amount: Number(p.amount), gateway: p.gateway || null, method: p.method || null,
      description: ['Pagamento', p.gateway || p.method || '', p.client_name].filter(Boolean).join(' · ')
    })),
    ...payablePayments.map(p => ({
      kind: 'payable_payment', id: p.id, date: isoDate(p.paid_at),
      amount: Number(p.amount), method: p.method || null,
      description: 'Conta paga · ' + (p.payable_description || '')
    }))
  ];
}

function reconcile(entries, appRecords) {
  const { matchedByKey, unmatchedApp } = matchEntries(entries, appRecords);
  const decorated = entries.map(entry => {
    const matched = matchedByKey.get(entry.dedupe_key) || null;
    return { ...entry, state: entryState(entry, matched), matched };
  });
  const counts = { conciliado: 0, sem_correspondente: 0, transferencia: 0 };
  for (const e of decorated) counts[e.state] = (counts[e.state] || 0) + 1;
  return { entries: decorated, unmatched_app: unmatchedApp, counts };
}

async function history(sql, url) {
  const accountParam = clean(url.searchParams.get('account'));
  const account = BANK_ACCOUNTS.includes(accountParam) ? accountParam : null;
  const refParam = clean(url.searchParams.get('ref')).slice(0, 10);
  const reference = /^\d{4}-\d{2}-\d{2}$/.test(refParam) ? refParam : new Date().toISOString().slice(0, 10);
  const [entries, appRecords] = await Promise.all([loadEntries(sql, account), loadAppRecords(sql)]);
  const { entries: decorated, unmatched_app, counts } = reconcile(entries, appRecords);
  const month = reference.slice(0, 7);
  const counts_month = { conciliado: 0, sem_correspondente: 0, transferencia: 0 };
  for (const e of decorated) {
    if (String(e.date).slice(0, 7) === month) counts_month[e.state] = (counts_month[e.state] || 0) + 1;
  }
  return {
    account: account || 'Todas',
    accounts: BANK_ACCOUNTS,
    entries: decorated,
    truncated: entries.truncated === true,
    limit: 5000,
    unmatched_app,
    counts,
    counts_month,
    analysis: computeHistoryAnalysis(entries, reference)
  };
}

/* Causa real 21/12/2026 22:33: financial_transactions_type_check em
   produção não incluía 'bank_statement' — todo insert do histórico
   violava o check, erro só em toast e nada persistia. Correção
   idempotente da constraint (uma vez por isolate), sem apagar dado. */
let bankTypeReady=null;
async function ensureBankStatementType(sql){
  if(!bankTypeReady){
    bankTypeReady=(async()=>{
      const rows=await sql`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conname='financial_transactions_type_check'
          AND conrelid='public.financial_transactions'::regclass`;
      if(rows.length && !String(rows[0].def).includes('bank_statement')){
        await sql`ALTER TABLE public.financial_transactions DROP CONSTRAINT financial_transactions_type_check`;
        await sql`ALTER TABLE public.financial_transactions ADD CONSTRAINT financial_transactions_type_check
          CHECK (type = ANY (ARRAY['receivable','payable','fixed_cost','variable_cost','commission','revenue','fee','refund','bank_statement']))`;
      }
    })().catch(e=>{bankTypeReady=null;throw e;});
  }
  return bankTypeReady;
}
async function importStatement(sql, auth, body) {
  await ensureBankStatementType(sql);
  const { account, filename, entries } = validateStatementImport(body);
  const importId = crypto.randomUUID();
  const rows = entries.map(e => ({
    description: e.description,
    amount: Math.abs(e.amount),
    direction: e.amount >= 0 ? 'in' : 'out',
    date: e.date,
    category: e.classification,
    metadata: {
      kind: 'bank_statement', account, dedupe_key: e.dedupe_key,
      bank_id: e.bank_id, signed_amount: e.amount, balance: e.balance,
      classification: e.classification, source_file: filename,
      /* Categoria/lado e casamento de fatura ficam guardados para o
         Financeiro simples ler sem adivinhar: saída sem categoria
         conferida é categorizada aqui, na gravação. */
      expense_category: e.amount < 0 ? (e.expense_category || categorizeExpense(e.description).category) : null,
      expense_scope: e.amount < 0 ? (e.expense_scope || categorizeExpense(e.description).scope) : null,
      invoice_payment: e.invoice_payment === true,
      invoice_matched: e.invoice_matched || null,
      import_id: importId, created_by: auth.id
    }
  }));
  const result = await sql`
    WITH incoming AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        AS x(description text, amount numeric, direction text, date date, category text, metadata jsonb)
    ), inserted AS (
      INSERT INTO public.financial_transactions(type,direction,description,amount,due_date,paid_at,status,category,metadata,created_by)
      SELECT 'bank_statement', i.direction, i.description, i.amount, i.date, i.date, 'statement', i.category, i.metadata, ${auth.id}
      FROM incoming i
      WHERE NOT EXISTS (
        SELECT 1 FROM public.financial_transactions f
        WHERE f.type='bank_statement' AND f.metadata->>'dedupe_key' = i.metadata->>'dedupe_key'
      )
      RETURNING id
    )
    SELECT (SELECT count(*) FROM incoming)::int AS received,
           (SELECT count(*) FROM inserted)::int AS inserted`;
  const received = result[0]?.received ?? entries.length;
  const inserted = result[0]?.inserted ?? 0;
  return {
    account, filename, import_id: importId,
    received, inserted, duplicates: received - inserted
  };
}

async function classifyEntry(sql, auth, body) {
  const id = String(body.id || '');
  const classification = clean(body.classification);
  if (!UUID.test(id)) throw new Error('Movimentação inválida para classificar.');
  if (!CLASSIFICATIONS.includes(classification)) throw new Error('Classificação inválida.');
  const rows = await sql`
    UPDATE public.financial_transactions
    SET category=${classification},
        metadata=COALESCE(metadata,'{}'::jsonb) || jsonb_build_object(
          'classification', ${classification},
          'classified_by', ${auth.id},
          'classified_at', now()),
        updated_at=now()
    WHERE id=${id} AND type='bank_statement'
    RETURNING id,description,amount,direction,paid_at,due_date,category,metadata,created_at`;
  if (!rows.length) throw new Error('Movimentação não encontrada no histórico.');
  return rowToEntry(rows[0]);
}

/* ---------- Importação histórica (6 meses de extratos + faturas) ----------
   O sistema confere sozinho e apresenta o resultado com selo; Carlos
   só dá o sim final nos totais. Nada grava sem confirm=true. */
async function loadInvoices(sql) {
  try {
    const rows = await sql`SELECT id,card_name,amount,due_at FROM public.card_invoices
      WHERE status<>'Cancelada' ORDER BY due_at ASC LIMIT 200`;
    return rows.map(r => ({ id: r.id, card_name: r.card_name, total: Number(r.amount), due_at: isoDate(r.due_at) }));
  } catch { return []; }
}
async function historicalConsolidation(sql, body) {
  const files = Array.isArray(body?.files) ? body.files.slice(0, 40) : [];
  if (!files.length) throw new Error('Selecione os arquivos de extrato do período.');
  const dbInvoices = await loadInvoices(sql);
  const bodyInvoices = Array.isArray(body?.invoices) ? body.invoices.slice(0, 60) : [];
  const seen = new Set(dbInvoices.map(i => i.card_name + '|' + i.due_at + '|' + i.total));
  const invoices = [...dbInvoices, ...bodyInvoices.filter(i => !seen.has(String(i.card_name) + '|' + String(i.due_at).slice(0, 10) + '|' + Number(i.total)))];
  const result = consolidateHistory(files, invoices, Array.isArray(body?.unread) ? body.unread.slice(0, 40) : []);
  /* Quantas já existem no histórico guardado (período sobreposto). */
  const keys = result.entries.map(e => e.dedupe_key);
  let alreadyStored = 0;
  if (keys.length) {
    const rows = await sql`SELECT count(*)::int AS n FROM public.financial_transactions
      WHERE type='bank_statement' AND metadata->>'dedupe_key' = ANY(${keys}::text[])`;
    alreadyStored = rows[0]?.n || 0;
  }
  const { entries, ...summary } = result;
  return { result, summary: { ...summary, already_stored: alreadyStored, new_entries: result.unique - alreadyStored } };
}
async function historicalImport(sql, auth, body) {
  if (body?.confirm !== true) throw new Error('Importação histórica só grava com o seu sim final nos totais.');
  const { result, summary } = await historicalConsolidation(sql, body);
  const byAccount = new Map();
  for (const entry of result.entries) {
    if (!byAccount.has(entry.account)) byAccount.set(entry.account, []);
    byAccount.get(entry.account).push(entry);
  }
  let inserted = 0, duplicates = 0;
  for (const [account, entries] of byAccount) {
    /* Reusa a importação existente (dedupe no banco); em lotes. */
    for (let i = 0; i < entries.length; i += 1500) {
      const part = await importStatement(sql, auth, {
        account, filename: 'importacao-historica', entries: entries.slice(i, i + 1500)
      });
      inserted += part.inserted; duplicates += part.duplicates;
    }
  }
  return { ...summary, inserted, duplicates: duplicates + result.duplicates_in_files };
}
async function historicalCommand(sql, auth, body) {
  /* Gerar a comanda sem ter guardado o histórico antes falhava com
     total zero: agora importa (idempotente) os arquivos conferidos
     que a tela manda, depois gera — um clique, caixa batendo. */
  let imported=null;
  if(Array.isArray(body?.files)&&body.files.length){
    imported=await historicalImport(sql,auth,{...body,confirm:true});
  }
  const from = clean(body?.from).slice(0, 10);
  const to = clean(body?.to).slice(0, 10);
  const rows = await sql`SELECT COALESCE(sum(amount),0)::numeric AS total, count(*)::int AS n
    FROM public.financial_transactions
    WHERE type='bank_statement' AND direction='in'
      AND COALESCE(metadata->>'classification', category)='venda'
      AND paid_at::date >= ${from}::date AND paid_at::date <= ${to}::date`;
  const v = validateHistoricalCommand(body, { total: Number(rows[0]?.total || 0), count: rows[0]?.n || 0 });
  const marker = v.marker;
  const created = await sql`
    WITH lock AS (SELECT pg_advisory_xact_lock(hashtext(${'eddu-' + marker}))),
    existing AS (
      SELECT id,total,created_at FROM public.commands CROSS JOIN lock
      WHERE discount_reason=${marker} LIMIT 1
    ), cmd AS (
      INSERT INTO public.commands(client_id,professional_id,appointment_id,status,subtotal,discount,discount_reason,total,created_by)
      SELECT NULL,NULL,NULL,'closed',${v.total}::numeric,0,${marker}::text,${v.total}::numeric,${auth.id}
      WHERE NOT EXISTS (SELECT 1 FROM existing)
      RETURNING id,total,created_at
    ), payment AS (
      INSERT INTO public.payments(command_id,client_id,amount,method,gateway,status,paid_at,metadata,idempotency_key)
      SELECT id,NULL,${v.total}::numeric,'Histórico consolidado','historico','PAID',(${v.to}::date + INTERVAL '12 hours'),
        jsonb_build_object('kind','historical_consolidated','marker',${marker}::text,'from',${v.from}::text,'to',${v.to}::text,'sales_count',${v.count}::int),${'historical-command:'+marker}
      FROM cmd RETURNING id
    )
    SELECT (SELECT row_to_json(e) FROM existing e) AS existing,
           (SELECT row_to_json(c) FROM cmd c) AS created`;
  const result = created[0] || {};
  if (result.existing) return { duplicate: true, command: result.existing, imported, ...v };
  if (!result.created) throw new Error('Não foi possível gerar a comanda histórica.');
  return { duplicate: false, command: result.created, imported, ...v };
}


async function fixedBillsConfirm(sql, auth, body) {
  const bills = validateFixedBillConfirm(body);
  const created = [], existing = [];
  for (const b of bills) {
    const due = nextDueDate(b.due_day);
    const metadata = { kind:'fixed_bill', fixed_key:b.key, expected_amount:b.expected_amount,
      due_day:b.due_day, salon_share_pct:b.salon_share_pct, history:b.history, created_by:auth.id,
      confirmation_state:'confirmada', expected:true,
      source_note:'Fixa confirmada por Carlos na conciliação — valor previsto, fora da falta até o boleto chegar' };
    const rows = await sql`
      INSERT INTO public.payables(description,supplier,amount,due_at,status,category,card_invoice,metadata,classification,paid_amount)
      SELECT ${b.name},${b.name},${b.expected_amount},${due}::date,'Aberta',${b.category},false,
        ${JSON.stringify(metadata)}::jsonb,${payableClassification(b)},0
      WHERE NOT EXISTS (SELECT 1 FROM public.payables
        WHERE metadata->>'kind'='fixed_bill' AND metadata->>'fixed_key'=${b.key}
          AND status<>'Cancelada' AND status<>'Paga')
      RETURNING id,description,amount,due_at`;
    (rows.length ? created : existing).push({ key:b.key, name:b.name, due_at:due, amount:b.expected_amount });
  }
  return { created, existing };
}

export async function onRequest({ request, env }) {
  const method = request.method.toUpperCase();
  if (!['GET', 'POST'].includes(method)) return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  if (method !== 'GET' && !validOrigin(request)) return json({ ok: false, error: 'INVALID_ORIGIN' }, 403);
  try {
    const { sql, auth } = await context(request, env);
    if (method === 'GET') {
      return json({ ok: true, history: await history(sql, new URL(request.url)) });
    }
    let body = {};
    try { body = await request.json(); } catch { return json({ ok: false, error: 'INVALID_BODY' }, 400); }
    if (body.action === 'import') return json({ ok: true, import: await importStatement(sql, auth, body) }, 201);
    if (body.action === 'classify') return json({ ok: true, entry: await classifyEntry(sql, auth, body) });
    if (body.action === 'historical_preview') {
      const { summary } = await historicalConsolidation(sql, body);
      return json({ ok: true, historical: summary });
    }
    if (body.action === 'historical_import') return json({ ok: true, historical: await historicalImport(sql, auth, body) }, 201);
    if (body.action === 'fixed_bills_confirm') return json({ ok: true, fixed_bills: await fixedBillsConfirm(sql, auth, body) }, 201);
    if (body.action === 'historical_command') return json({ ok: true, historical_command: await historicalCommand(sql, auth, body) }, 201);
    return json({ ok: false, error: 'Ação desconhecida.' }, 400);
  } catch (error) {
    const message = String(error?.message || error);
    const status = error?.status || (['UNAUTHORIZED', 'FORBIDDEN'].includes(message) ? (message === 'UNAUTHORIZED' ? 401 : 403) : 400);
    console.error('EDDU_BANK_RECONCILIATION_API_ERROR', message);
    return json({ ok: false, error: message }, status);
  }
}
