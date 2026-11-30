// Simulates a gateway confirmation on the Neon TEST branch (no real gateway call). Usage: node scripts/settlement-check.mjs <command_id> [--cleanup]
import { neon } from '@neondatabase/serverless';
import { settlePayment } from '../functions/api/_lib/payment-settlement.js';
const env = { NEON_DATABASE_URL: process.env.NEON_DATABASE_URL };
const sql = neon(env.NEON_DATABASE_URL);
const commandId = process.argv[2];
const [cmd] = await sql`select id, client_id, total, status from public.commands where id=${commandId}`;
if (!cmd) { console.log('FAIL command not found'); process.exit(1); }
const ext = 'TEST_ext_' + Date.now();
const [pay] = await sql`insert into public.payments(command_id,client_id,amount,method,gateway,installments,status,external_id,idempotency_key,metadata)
  values (${cmd.id},${cmd.client_id},${cmd.total},'PIX','Stripe',1,'PENDING',${ext},${ext},${JSON.stringify({ reference: ext, test: true })}::jsonb) returning id`;
let ok = true;
try {
  const r = await settlePayment({ env, provider:'Stripe', eventId:ext, eventType:'TEST.paid', payload:{ test:true }, externalIds:[ext], reference:ext, paid:true, status:'PAID' });
  console.log('settle result', r);
  const [p] = await sql`select status, paid_at from public.payments where id=${pay.id}`;
  const fin = await sql`select type, direction, amount, status from public.financial_transactions where metadata->>'payment_id'=${pay.id}`;
  const [c] = await sql`select status from public.commands where id=${cmd.id}`;
  const comm = await sql`select commission_amount, status from public.commissions where command_id=${cmd.id}`;
  const checks = [
    ['payment marked PAID', p.status === 'PAID' && !!p.paid_at],
    ['financial entry created as paid', fin.length === 1 && fin[0].status === 'paid'],
    ['command marked paid', c.status === 'paid'],
    ['commission generated', comm.length >= 1]
  ];
  for (const [n, v] of checks) { console.log((v ? 'PASS ' : 'FAIL ') + n); ok = ok && v; }
  console.log(JSON.stringify({ fin, comm }));
} catch (e) { ok = false; console.log('FAIL settlement threw:', e.message); }
if (process.argv.includes('--cleanup')) {
  await sql`delete from public.commissions where command_id=${cmd.id}`;
  await sql`delete from public.financial_transactions where metadata->>'payment_id'=${pay.id}`;
  await sql`delete from public.webhook_events where event_id=${ext}`;
  await sql`delete from public.payments where id=${pay.id}`;
  await sql`update public.commands set status=${cmd.status}, closed_at=null where id=${cmd.id}`;
  console.log('cleanup done');
}
process.exit(ok ? 0 : 1);
