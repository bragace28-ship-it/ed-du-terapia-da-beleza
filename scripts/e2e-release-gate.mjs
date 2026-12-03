import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const expected = Array.from({length:86},(_,i)=>String(i+1).padStart(3,'0'));
const file = resolve(process.cwd(), process.env.E2E_RESULTS_FILE || 'test-results/e2e/manifest.json');
const sha = String(process.env.GITHUB_SHA || '').trim();

let manifest;
try {
  manifest = JSON.parse(await readFile(file,'utf8'));
} catch (error) {
  throw new Error('PRODUCTION BLOCKED: missing or unreadable 86-case E2E evidence manifest at '+file+'. Run the browser suite against the Cloudflare preview and attach its results before promotion. '+String(error?.message||error));
}
if (!sha) throw new Error('PRODUCTION BLOCKED: GITHUB_SHA is unavailable.');
if (manifest?.suite !== 'EDDU_86_E2E') throw new Error('PRODUCTION BLOCKED: invalid E2E suite identifier.');
if (String(manifest?.tested_commit || '') !== sha) {
  throw new Error('PRODUCTION BLOCKED: E2E evidence is for '+String(manifest?.tested_commit||'(missing)')+' but this release is '+sha+'. Promote only the exact tested commit.');
}
if (!/^https:\/\//.test(String(manifest?.environment_url||'')) || !/\.pages\.dev$/i.test(new URL(manifest.environment_url).hostname)) {
  throw new Error('PRODUCTION BLOCKED: E2E manifest must identify the Cloudflare Pages preview URL.');
}
const cases = Array.isArray(manifest?.cases) ? manifest.cases : [];
const ids = cases.map(x=>String(x?.id||'').padStart(3,'0'));
const duplicates = ids.filter((id,index)=>ids.indexOf(id)!==index);
const missing = expected.filter(id=>!ids.includes(id));
const unexpected = ids.filter(id=>!expected.includes(id));
const failed = cases.filter(x=>String(x?.status||'').toLowerCase()!=='passed');
const noEvidence = cases.filter(x=>typeof x?.evidence!=='string' || x.evidence.trim().length<4);
if (cases.length!==86 || duplicates.length || missing.length || unexpected.length || failed.length || noEvidence.length) {
  throw new Error('PRODUCTION BLOCKED: E2E evidence is incomplete. '+JSON.stringify({
    case_count:cases.length,missing,duplicates:[...new Set(duplicates)],unexpected,
    failed:failed.map(x=>x.id),without_evidence:noEvidence.map(x=>x.id)
  }));
}
if (!manifest.executed_at || !Number.isFinite(Date.parse(manifest.executed_at))) {
  throw new Error('PRODUCTION BLOCKED: executed_at timestamp is missing or invalid.');
}
console.log('ED&DU 86-case E2E release gate: PASS');
console.log('tested_commit='+sha);
console.log('environment_url='+manifest.environment_url);
console.log('cases_passed=86/86');
