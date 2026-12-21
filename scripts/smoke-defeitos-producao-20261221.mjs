// Regressão defeitos produção 21/12/2026 (prints do Carlos).
import { readFileSync } from 'node:fs';
let n = 0;
const ok = (c, l) => { if (!c) { console.error('FAIL -', l); process.exit(1); } n++; console.log('ok -', l); };
const cal = readFileSync('functions/api/_lib/calendar-import.js', 'utf8');
ok(!/appointments\s*\([^)]*service_id/.test(cal) && !/appointments SET[\s\S]{0,300}?service_id\s*=/.test(cal),
  'importador não grava appointments.service_id (coluna inexistente no Neon real)');
ok(!/appointments\s*\([^)]*\bsource\b/.test(cal), 'importador não grava appointments.source');
ok(cal.includes('INSERT INTO public.appointment_services'), 'serviço continua em appointment_services');
const pdf = readFileSync('master/runtime-functional-hotfix.js', 'utf8');
ok(!pdf.includes("window.open(url,'_blank'"), 'PDF orçamento não abre about:blank');
const anam = readFileSync('master/runtime-anamnese-drive.js', 'utf8');
ok(anam.includes("in_progress:'Em andamento'") && !anam.includes("' · ' + a.status"), 'anamnese traduz status');
const ficha = readFileSync('master/runtime-client-registration.js', 'utf8');
ok(ficha.includes("in_progress:'Em andamento'") && ficha.includes("confirmed:'Confirmado'"), 'ficha traduz status');
const conc = readFileSync('master/runtime-conceito-completo.js', 'utf8');
ok(conc.includes('pontos de recuperação (terapia e cuidados)') && !conc.includes('de evolução registrada'), 'evolução Aura só terapia/cuidados');
ok(conc.includes('font-size:17px!important'), 'saudação cliente em escala contida');
ok(conc.includes('meta.full_name'), 'saudação usa nome da sessão');
const enq = readFileSync('master/runtime-enquadramento-global.js', 'utf8');
ok(enq.includes('.sheet h2{font-size:24px'), 'título de folha enquadrado (Indicações & Gift Cards)');
const fab = readFileSync('master/runtime-ajustes-teste.js', 'utf8');
ok(fab.includes('bottom:calc(168px'), 'FAB Assistente não sobrepõe Lotus Points');
console.log(`smoke-defeitos-producao: ${n}/${n} PASS`);
