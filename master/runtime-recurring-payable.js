/* ED & DU — recurring payable first occurrence, persisted honestly in Neon. */
(function(){
 'use strict';
 window.saveRecurringPayable33=async function(){
  const desc=document.getElementById('rpdesc')?.value.trim();
  const amount=Number(document.getElementById('rpamount')?.value);
  const due_at=document.getElementById('rpdate')?.value;
  const category=document.getElementById('rpcat')?.value||'Outros';
  const cycle=document.getElementById('rpcycle')?.value||'Mensal';
  if(!desc||!(amount>0)||!due_at){window.toast?.('Preencha descrição, valor e vencimento.');return false;}
  const session=await window.EDDU_NEON_REFRESH_SESSION?.();
  if(!session){window.toast?.('Entre novamente para continuar.');return false;}
  const token=session?.session?.token||session?.token||session?.accessToken||session?.session?.accessToken;
  if(!token){window.toast?.('Token da sessão Neon não disponível.');return false;}
  const button=[...document.querySelectorAll('#shade button')].find(x=>(x.getAttribute('onclick')||'').includes('saveRecurringPayable33'));
  if(button?.dataset.busy==='1')return false;
  if(button){button.dataset.busy='1';button.disabled=true;}
  try{
   const response=await fetch('/api/payables',{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({
     description:desc,supplier:'Recorrente',amount,due_at,category,classification:'Salão',
     metadata:{recurrence:{requested:true,cycle,automation_status:'awaiting_scheduler',first_occurrence_only:true}}
    })
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok||!result.payable?.id)throw new Error(result.error||'O Neon não confirmou a primeira ocorrência.');
   await window.edduPayablesReload?.();
   window.toast?.('Primeira conta recorrente gravada no Neon. As próximas ocorrências ainda não estão agendadas automaticamente.');
   window.openSheet?.('payables');
   return true;
  }catch(error){
   window.toast?.('Falha ao salvar a conta recorrente: '+String(error?.message||error));
   return false;
  }finally{if(button){button.dataset.busy='0';button.disabled=false;}}
 };
 window.EDDU_RECURRING_PAYABLE_RUNTIME_READY=true;
})();