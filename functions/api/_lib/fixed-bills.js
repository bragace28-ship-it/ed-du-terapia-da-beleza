/* Contas fixas recorrentes (pedido Carlos 21/12/2026): aluguel Suely
   (R$1.850, meses com desconto por benfeitorias), Vivo casa+salão conta
   única, luz/água casa+salão, condomínio e faculdade. Detecção pura a
   partir das movimentações reais; nada é gravado sem confirmação dele,
   rateio salão×casa nunca é inventado. */
import { normalizeDescription } from './bank-reconciliation.js';
const round2=v=>Math.round(Number(v||0)*100)/100;
const RULES=[
 {key:'aluguel-suely',name:'Aluguel — Suely',category:'Aluguel',shared:false,test:d=>d.includes('suely')},
 {key:'internet-vivo',name:'Internet Vivo (casa + salão)',category:'Internet',shared:true,test:d=>/(^| )vivo( |$)|telefonica|fibra vivo/.test(d)},
 {key:'luz-enel',name:'Luz — Enel (casa + salão)',category:'Luz',shared:true,test:d=>d.includes('enel')},
 {key:'agua-sabesp',name:'Água — Sabesp (casa + salão)',category:'Água',shared:true,test:d=>d.includes('sabesp')},
 {key:'condominio',name:'Condomínio',category:'Condomínio',shared:true,test:d=>d.includes('condominio')},
 {key:'faculdade',name:'Faculdade',category:'Faculdade',shared:false,test:d=>/faculdade|universidade|anhanguera|unip|estacio|cruzeiro do sul|uninove|mackenzie|puc |fmu|unicsul|sumare/.test(d)},
 {key:'terapia-william',name:'Terapia — William Panfigli',category:'Terapia (pessoal)',shared:false,test:d=>/william panf/.test(d)},
 {key:'academia',name:'Academia',category:'Academia (pessoal)',shared:false,test:d=>/academia|totalpass|smart fit|smartfit|bluefit|gympass|wellhub/.test(d)},
 {key:'petlove-seguro',name:'Seguro saúde pet — Petlove',category:'Seguro pet (pessoal)',shared:false,test:d=>/petlove/.test(d)&&/(seguro|saude|plano)/.test(d)},
 {key:'pet-racao',name:'Ração e medicamentos pet',category:'Pet (pessoal)',shared:false,test:d=>/petlove|petz|cobasi|pet shop|petshop|casa de racao|racao/.test(d)},
 {key:'das-simples',name:'DAS — Simples Nacional',category:'Imposto',shared:false,test:d=>d.includes('das simples')||d.includes('simples nacional')},
 {key:'seguro-carteira',name:'Seguro carteira',category:'Seguro',shared:false,test:d=>d.includes('segurocarteir')||d.includes('seguro carteira')},
];
function median(a){const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;}
function mode(a){const c=new Map();a.forEach(v=>c.set(v,(c.get(v)||0)+1));return [...c.entries()].sort((x,y)=>y[1]-x[1]||y[0]-x[0])[0]?.[0]||0;}
export function detectFixedBills(entries=[]){
 const groups=new Map();
 for(const e of entries){
  if(!(Number(e.amount)<0)||!/^\d{4}-\d{2}-\d{2}$/.test(String(e.date||'')))continue;
  const d=normalizeDescription(e.description);
  const rule=RULES.find(r=>r.test(d));
  let key,name,category,shared;
  if(rule){({key,name,category,shared}=rule);}
  else{
   /* Recorrente genérica: mesmo recebedor em 3+ meses distintos. */
   const base=d.replace(/^(pagamento de boleto efetuado|transferencia enviada pelo pix|pix enviado|pagamento|boleto) /,'')
     .split(' ').filter(w=>w.length>2&&!/^\d+$/.test(w)).slice(0,4).join(' ');
   if(base.length<6)continue;
   key='rec-'+base.replace(/ /g,'-');name=base.replace(/\b\w/g,c=>c.toUpperCase());category='Conta fixa';shared=false;
  }
  if(!groups.has(key))groups.set(key,{key,name,category,shared:!!shared,known:!!rule,payments:[]});
  groups.get(key).payments.push({date:e.date,month:e.date.slice(0,7),amount:round2(Math.abs(e.amount)),description:String(e.description||'').slice(0,160)});
 }
 const out=[];
 for(const g of groups.values()){
  const months=[...new Set(g.payments.map(p=>p.month))];
  /* Conhecida com 1 mês só não vira candidata: foi assim que o lote
     de 22/12 criou conta falsa com valor estimado (23/12/2026). */
  if(months.length<(g.known?2:3))continue;
  g.payments.sort((a,b)=>a.date.localeCompare(b.date));
  const amounts=g.payments.map(p=>p.amount);
  /* Aluguel: esperado é o valor cheio mais alto recorrente (1.850);
     mês abaixo dele = desconto/benfeitoria ou parcial, sinalizado. */
  const expected=g.key==='aluguel-suely'?Math.max(...amounts):(mode(amounts)||median(amounts));
  const byMonth={};
  for(const p of g.payments)byMonth[p.month]=round2((byMonth[p.month]||0)+p.amount);
  const history=Object.entries(byMonth).sort().map(([month,total])=>({
    month,total,
    note:g.key==='aluguel-suely'&&total<expected-0.01?'abaixo do aluguel cheio — desconto/benfeitoria ou parcial, confirmar':''
  }));
  out.push({key:g.key,name:g.name,category:g.category,shared:g.shared,
    expected_amount:round2(expected),due_day:median(g.payments.map(p=>Number(p.date.slice(8,10))))||null,
    months_seen:months.length,payments:g.payments,history,
    variation:round2(Math.max(...amounts)-Math.min(...amounts)),
    needs_split_confirmation:g.shared});
 }
 return out.sort((a,b)=>b.expected_amount-a.expected_amount);
}
export function validateFixedBillConfirm(body){
 if(body?.confirm!==true)throw new Error('Contas fixas só são cadastradas com a sua confirmação.');
 const bills=(Array.isArray(body.bills)?body.bills:[]).slice(0,40).map(b=>{
  const expected=round2(b.expected_amount),dueDay=Math.min(28,Math.max(1,Number(b.due_day)||10));
  const share=b.salon_share_pct==null||b.salon_share_pct==='' ? null : Number(b.salon_share_pct);
  if(!String(b.key||'').trim()||!(expected>0))throw new Error('Conta fixa sem nome/valor esperado válido.');
  const history=Array.isArray(b.history)?b.history:[];
  const known=!String(b.key).startsWith('rec-');
  if(history.length<(known?2:3))
    throw new Error('Conta fixa sem evidência suficiente: '+(b.name||b.key)+' precisa de '+(known?2:3)+' meses no extrato para ser cadastrada.');
  if(share!=null&&!(share>=0&&share<=100))throw new Error('Rateio do salão precisa estar entre 0% e 100%.');
  return {key:String(b.key).slice(0,80),name:String(b.name||b.key).slice(0,120),shared:b.shared===true,
    category:String(b.category||'Conta fixa').slice(0,60),expected_amount:expected,due_day:dueDay,
    salon_share_pct:share,history:history.slice(0,24)};
 });
 if(!bills.length)throw new Error('Nenhuma conta fixa selecionada para cadastrar.');
 return bills;
}
export function nextDueDate(dueDay,from=new Date()){
 const y=from.getFullYear(),m=from.getMonth();
 let d=new Date(Date.UTC(y,m,Math.min(28,dueDay)));
 if(d.getTime()<=Date.UTC(y,m,from.getDate()))d=new Date(Date.UTC(y,m+1,Math.min(28,dueDay)));
 return d.toISOString().slice(0,10);
}

/* payables.classification no Neon só aceita Salão/Casa/Híbrida
   (check real em produção 21/12/2026: inserir 'despesa' falhava e
   nenhuma conta fixa persistia). */
export function payableClassification(bill){
 if(bill?.shared)return 'Híbrida';
 return /pessoal|faculdade|terapia|academia|pet/i.test(String(bill?.category||''))?'Casa':'Salão';
}
