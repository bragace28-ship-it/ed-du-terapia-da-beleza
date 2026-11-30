// Regression check for the ED & DU data API against the Neon TEST branch. Usage: node api-regression.mjs <base_url>
const base = process.argv[2] || 'http://localhost:8788';
const H = { 'Content-Type':'application/json', Origin: base };
const results = [];
const call = async (method, entity, body, query = '') => {
  const r = await fetch(base + '/api/data/' + entity + query, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const check = (name, ok, evidence) => { results.push({ name, ok, evidence }); console.log((ok ? 'PASS ' : 'FAIL ') + name + ' :: ' + evidence); };
const created = [];
async function crud(entity, payload, patch) {
  const c = await call('POST', entity, payload);
  const id = c.body?.data?.id;
  check(entity + ' POST', c.status === 201 && !!id, c.status + ' id=' + id + (c.body.error ? ' err=' + c.body.error : ''));
  if (!id) return null;
  created.push([entity, id]);
  const g = await call('GET', entity, null, '?id=' + id);
  check(entity + ' GET persisted', g.body?.data?.[0]?.id === id, 'rows=' + (g.body?.data?.length || 0));
  if (patch) {
    const p = await call('PATCH', entity, { id, ...patch });
    const k = Object.keys(patch)[0];
    check(entity + ' PATCH partial', p.status === 200 && (typeof patch[k] === 'number' ? Number(p.body?.data?.[k]) === patch[k] : String(p.body?.data?.[k]) === String(patch[k])), p.status + ' ' + k + '=' + p.body?.data?.[k] + (p.body.error ? ' err=' + p.body.error : ''));
  }
  return id;
}
const clientId = await crud('clients', { name:'TEST_API Cliente', email:'test_api@example.com', active:true }, { active:false });
await crud('professionals', { name:'TEST_API Profissional', commission_rate:25, active:true }, { specialty:'Teste' });
await crud('financial_transactions', { type:'revenue', direction:'in', description:'TEST_API Entrada', amount:100, status:'paid' }, { status:'pending' });
await crud('financial_transactions', { type:'variable_cost', direction:'out', description:'TEST_API Saída', amount:40, status:'pending' }, { status:'paid' });
await crud('payables', { description:'TEST_API Conta a pagar', supplier:'TEST_Fornecedor', amount:55.5, status:'pending', due_at:'2026-12-20' }, { status:'paid' });
await crud('receivables', { description:'TEST_API Conta a receber', client_id:clientId, total_amount:200, paid_amount:0, status:'pending' }, { paid_amount:50 });
await crud('coupons', { code:'TEST_API10', type:'percent', value:10, active:true }, { active:false });
await crud('ocr_documents', { filename:'TEST_API_nota.pdf', mime_type:'application/pdf', storage_ref:'test://nota', status:'stored' }, { status:'archived' });
const bad = await call('POST', 'clients', { email:'x@example.com' });
check('validation: missing name returns readable error', bad.status === 400 && bad.body.error === 'name_required', bad.status + ' ' + bad.body.error);
const badPeriod = await call('POST', 'appointments', { starts_at:'2026-12-15T11:00:00Z', ends_at:'2026-12-15T10:00:00Z' });
check('validation: invalid appointment period', badPeriod.status === 400 && badPeriod.body.error === 'INVALID_APPOINTMENT_PERIOD', badPeriod.status + ' ' + badPeriod.body.error);
const badCol = await call('POST', 'financial_transactions', { type:'x', direction:'in', description:'TEST_API bad', amount:'abc' });
check('db error returns category, not [object Object]', badCol.status === 400 && typeof badCol.body.error === 'string', badCol.status + ' ' + badCol.body.error + ' ' + (badCol.body.detail || ''));
if (process.argv.includes('--cleanup')) for (const [entity, id] of created.reverse()) { const d = await call('DELETE', entity, null, '?id=' + id); console.log('cleanup', entity, id, d.status); }
const failed = results.filter(r => !r.ok).length;
console.log(`\nRESULT: ${results.length - failed} PASS / ${failed} FAIL`);
process.exit(failed ? 1 : 0);
