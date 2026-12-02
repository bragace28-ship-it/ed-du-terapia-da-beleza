/* ED & DU QA — normalize collection state before Agenda rendering/navigation. */
(function(){
  'use strict';
  const COLLECTIONS=['appointments','clients','professionals','services','appointmentServices','blocks'];
  function asRows(value){
    if(Array.isArray(value)) return value;
    if(value && typeof value==='object'){
      if(Array.isArray(value.data)) return value.data;
      if(Array.isArray(value.rows)) return value.rows;
      if(Array.isArray(value.items)) return value.items;
      if(value.id || value.starts_at) return [value];
    }
    return [];
  }
  function normalize(){
    const data=window.data && typeof window.data==='object' ? window.data : (window.data={});
    for(const key of COLLECTIONS) data[key]=asRows(data[key]);
    return data;
  }
  window.__EDDU_NORMALIZE_AGENDA_DATA=normalize;
  normalize();
  window.addEventListener('eddu-neon-data-loaded',event=>{
    const entity=String(event.detail?.entity||'');
    const key=({appointments:'appointments',appointment_services:'appointmentServices',agenda_blocks:'blocks'})[entity];
    if(key && Array.isArray(event.detail?.rows)) normalize()[key]=event.detail.rows;
    normalize();
  });
  window.addEventListener('eddu-neon-sync-complete',normalize);
  function guardMethod(name){
    const original=window[name];
    if(typeof original!=='function' || original.__edduAgendaArrayGuard) return;
    const wrapped=function(...args){
      normalize();
      return original.apply(this,args);
    };
    wrapped.__edduAgendaArrayGuard=true;
    window[name]=wrapped;
  }
  guardMethod('render');
  guardMethod('openSheet');
  document.addEventListener('click',normalize,true);
  window.EDDU_AGENDA_DATA_GUARD_READY=true;
})();