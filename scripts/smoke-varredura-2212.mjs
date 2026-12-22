import assert from 'node:assert';
import fs from 'node:fs';
import { extractClientData, looksLikeSalonBooking, planImport, matchByName } from '../functions/api/_lib/calendar-import.js';
import { simulationOptions } from '../functions/api/_lib/gateway-rates.js';
import { computePayablesAnalysis } from '../functions/api/_lib/payables-analysis.js';
import { formatContext } from '../functions/api/_lib/assistant-core.js';
let n=0; const ok=(c,m)=>{assert(c,m);n++;console.log('PASS',m);};
//1 manual agenda
const titles=[['Coloração Raiz + Corte Zulmira','Zulmira'],['Liz selagem','Liz'],['Progressiva franja yve','Yve'],['Escova progressiva Renata advogada','Renata Advogada'],['Selagem liz','Liz'],['Progressiva Talita','Talita'],['Beatriz Imbimbo | Agendamento de Tratamento Capilar','Beatriz Imbimbo']];
for(const [t,name] of titles){const e=extractClientData({summary:t});ok(e.name===name&&e.service&&looksLikeSalonBooking({summary:t},e),t+' -> '+e.name+'/'+e.service);}
for(const t of ['Aniversário mãe','Dentista','Faculdade','Terapia com William']){const e=extractClientData({summary:t});ok(!looksLikeSalonBooking({summary:t},e),'pessoal fora: '+t);}
const now=Date.parse('2026-12-22T09:00:00-03:00');
const ev=titles.map(([summary],i)=>({uid:'u'+i,summary,description:'',status:'CONFIRMED',startMs:now+i*3600e3,endMs:now+(i+1)*3600e3,durationMs:3600e3,allDay:false}));
const plan=planImport(ev,[],{nowMs:now});ok(plan.filter(a=>a.type==='create').length===7,'7 eventos criam na fila');
ok(planImport(ev,plan.map(a=>({key:a.key,state:'aguardando',hash:a.hash,startMs:a.event.startMs})),{nowMs:now}).every(a=>a.type==='skip'),'reimportar não duplica');
//2 IA context
const ctx=formatContext({label:'22/12/2026',todayISO:'2026-12-22',appointments:[{starts_at:'2026-12-22T17:00:00Z',client_name:'Beatriz Imbimbo',services:'Tratamento Capilar',professional_name:'a definir',status:'requested'}],tomorrow:[],payables:[],receivables:[],month:[],clients:[],inactiveClients:[],services:[],risk:{needed:false,rows:[]}});
ok(ctx.includes('Beatriz')&&ctx.includes('AGUARDANDO APROVAÇÃO'),'IA vê Beatriz aguardando aprovação');
//3 simulação só 3 bancos
for(const method of ['credit','pix','debit']){const o=simulationOptions(500,method,3);const all=[...o.ranked,...o.pending];ok(all.every(r=>['PagBank','Nubank','PicPay'].includes(r.gateway)),'simulação '+method+' sem Stripe/Asaas: '+[...new Set(all.map(r=>r.gateway))].join(','));}
//4/5/6/7/8 marcadores de código
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
ok(read('master/runtime-gestao-alertas.js').includes('historical_consolidated')&&read('master/runtime-gestao-alertas.js').includes('Histórico consolidado (fora do mês)'),'histórico fora do mês gestão');
ok(read('master/runtime-varredura-financeiro.js').includes('historicoTotal'),'histórico fora do mês financeiro');
const an=computePayablesAnalysis([{description:'PicPay',supplier:'PicPay',amount:1206.75,paid_amount:0,due_at:new Date('2026-12-24T03:00:00Z'),status:'Aberta',category:'Fatura',metadata:{kind:'fixed_bill'}},{description:'Fixa jan',supplier:'X',amount:100,paid_amount:0,due_at:new Date('2027-01-10T03:00:00Z'),status:'Aberta',category:'Fixa',metadata:{kind:'fixed_bill'}}],'2026-12-22');
ok(an.month_total===1206.75&&an.month_count===1,'análise dezembro com Date do Neon: '+an.month_total);
ok(read('master/runtime-payables-dashboard.js').includes('Contas fixas cadastradas'),'fixas visíveis contas');
ok(read('master/runtime-varredura-financeiro.js').includes('min-width:96px'),'catálogo editar/preço sem quebrar');
ok(read('master/runtime-command-operations.js').includes("agenda:'+a.id")&&read('master/runtime-command-operations.js').includes("startsWith('agenda:')"),'nova comanda clientes da agenda');
ok(read('master/runtime-conceito-completo.js').includes("st === 'in_progress') return end >= now"),'próxima consulta não é ontem');
// Ressalvas 22/12: nomes reais home/agenda, Yve serviço, sync 500
const catalog=[{id:'1',name:'Escova progressiva'},{id:'2',name:'Selagem 3d'},{id:'3',name:'Coloração Avulso'},{id:'4',name:'Bio Nutrição'}];
ok(matchByName(catalog,'Progressiva Franja')?.name==='Escova progressiva','Yve Progressiva Franja casa Escova progressiva');
const repairPlan=planImport([ev[2]], [{key:plan[2].key,state:'aguardando',hash:plan[2].hash,startMs:ev[2].startMs,needsRepair:true}], {nowMs:now});
ok(repairPlan[0].type==='update'&&repairPlan[0].repair,'pedido sem vínculo repara no sync');
ok(read('master/runtime-agenda-sync.js').includes("markerField(row.notes, 'nome')"),'agenda hidrata nome do marcador');
ok(read('master/runtime-conceito-completo.js').includes('displayName'),'home usa nome real, não Cliente genérico');
ok(read('functions/api/agenda-approvals.js').includes('service_linked'),'aprovações serviço em texto conta como veio');
ok(read('functions/api/_lib/calendar-import.js').includes('importInFlight'),'importação concorrente deduplicada');
console.log('smoke-varredura-2212',n+' PASS');
