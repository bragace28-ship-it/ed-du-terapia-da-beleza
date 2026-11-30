/* Agenda module, standalone adapter for existing authenticated Neon bridge.
 * Does not use localStorage as persistence. */
(function(){
'use strict';
const bridge=()=>window.EDDU_NEON_API;
const data=()=>window.data||{};
const errText=e=>typeof e==='string'?e:e?.message||JSON.stringify(e);
const emit=(type,detail)=>window.dispatchEvent(new CustomEvent('eddu-agenda:'+type,{detail}));
async function ready(){if(!bridge())throw new Error('Neon bridge unavailable'); if(window.__EDDU_NEON_CONNECTED!==true)await window.EDDU_NEON_SYNC?.(); if(window.__EDDU_NEON_CONNECTED!==true)throw new Error('Neon connection not ready');}
async function load(from,to,professionalId){
 await ready();
 const rows=(data().appointments||[]).filter(a=>{const s=new Date(a.starts_at);return s>=new Date(from)&&s<new Date(to)&&(!professionalId||a.professional_id===professionalId)});
 return rows.sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at));
}
async function create(input){
 await ready();
 if(!input?.client_id||!input?.professional_id||!input?.starts_at||!Array.isArray(input.service_ids)||!input.service_ids.length)throw new Error('Preencha cliente, profissional, horário e serviço.');
 const services=(data().services||[]).filter(s=>input.service_ids.includes(s.id)&&s.active!==false);
 if(services.length!==input.service_ids.length)throw new Error('Serviço inválido ou inativo.');
 const duration=services.reduce((sum,s)=>sum+Number(s.duration_minutes||0),0);
 if(duration<=0)throw new Error('Duração inválida dos serviços.');
 const start=new Date(input.starts_at);if(!Number.isFinite(start.getTime()))throw new Error('Data inválida.');
 const end=new Date(start.getTime()+duration*60000);\n const st=start.getTime(),en=end.getTime();\n const blocks=(data().blocks||data().agenda_blocks||[]).filter(b=>(!b.professional_id||b.professional_id===input.professional_id)&&new Date(b.starts_at)<end&&new Date(b.ends_at)>start);if(blocks.length)throw new Error('Horário bloqueado para este profissional.');\n const overlaps=(data().appointments||[]).filter(a=>a.professional_id===input.professional_id&&!['cancelled','no_show'].includes(a.status)&&new Date(a.starts_at)<end&&new Date(a.ends_at)>start);if(overlaps.length)throw new Error('Já existe atendimento neste horário.');
 const row=await bridge().insert('appointments',{client_id:input.client_id,professional_id:input.professional_id,starts_at:start.toISOString(),ends_at:end.toISOString(),status:input.status||'confirmed',notes:input.notes||''});
 if(!row?.id)throw new Error('API não confirmou o agendamento.');
 try{
  for(const s of services)await bridge().insert('appointment_services',{appointment_id:row.id,service_id:s.id,price:Number(s.price_base??s.price??0),duration_minutes:Number(s.duration_minutes)});
 }catch(e){try{await bridge().remove('appointments',row.id);}catch(_){} throw new Error('Falha ao gravar serviços; operação compensatória executada: '+errText(e));}
 emit('created',{appointment:row});return row;
}
async function update(id,patch){await ready();if(!id)throw new Error('ID obrigatório');const row=await bridge().update('appointments',id,patch);emit('updated',{appointment:row});return row;}
async function cancel(id){return update(id,{status:'cancelled'});}
async function block(input){await ready();if(!input?.professional_id||!input?.starts_at||!input?.ends_at||new Date(input.ends_at)<=new Date(input.starts_at))throw new Error('Dados de bloqueio inválidos');const row=await bridge().insert('agenda_blocks',{professional_id:input.professional_id,starts_at:new Date(input.starts_at).toISOString(),ends_at:new Date(input.ends_at).toISOString(),reason:input.reason||''});emit('block-created',{block:row});return row;}
window.EDDU_AGENDA={load,create,update,cancel,block};
})();