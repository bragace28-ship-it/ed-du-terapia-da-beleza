import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../agenda-client.js',import.meta.url),'utf8');
function setup(){
 const events=[];
 const data={clients:[{id:'c1',name:'Cliente'}],professionals:[{id:'p1'}],services:[{id:'s1',active:true,duration_minutes:60,price:100}],appointments:[],blocks:[]};
 const api={insert:async(entity,row)=>({id:entity==='appointments'?'a1':'as1',...row}),update:async(e,id,p)=>({id,...p}),delete:async()=>({ok:true}),sync:async()=>true};
 const window={EDDU_NEON_API:api,__EDDU_NEON_CONNECTED:true,data,dispatchEvent:e=>events.push(e)};
 const ctx={window,Date,Array,Number,String,Error,Promise,CustomEvent:class{constructor(type,detail){this.type=type;this.detail=detail.detail}},};
 vm.runInNewContext(source,ctx);return {window,data,events};
}
test('Agenda exports public API',()=>{const {window}=setup();assert.ok(window.EDDU_AGENDA);assert.equal(typeof window.EDDU_AGENDA.create,'function');});
test('create derives service duration and persists appointment',async()=>{const {window}=setup();const row=await window.EDDU_AGENDA.create({client_id:'c1',professional_id:'p1',service_ids:['s1'],starts_at:'2026-12-01T13:00:00Z'});assert.equal(row.id,'a1');});
test('create rejects overlapping appointments',async()=>{const {window,data}=setup();data.appointments.push({professional_id:'p1',starts_at:'2026-12-01T13:00:00Z',ends_at:'2026-12-01T14:00:00Z',status:'confirmed'});await assert.rejects(()=>window.EDDU_AGENDA.create({client_id:'c1',professional_id:'p1',service_ids:['s1'],starts_at:'2026-12-01T13:30:00Z'}),/Já existe atendimento/);});
test('create rejects block overlap',async()=>{const {window,data}=setup();data.blocks.push({professional_id:'p1',starts_at:'2026-12-01T13:00:00Z',ends_at:'2026-12-01T14:00:00Z'});await assert.rejects(()=>window.EDDU_AGENDA.create({client_id:'c1',professional_id:'p1',service_ids:['s1'],starts_at:'2026-12-01T13:30:00Z'}),/Horário bloqueado/);});
