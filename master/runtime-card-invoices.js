/* ED & DU — Card invoice write-through to Neon. */
(function(){
 'use strict';
 window.saveCardInvoice33=async function(){
  const card=document.getElementById('ciCard')?.value.trim();
  const amount=Number(document.getElementById('ciAmount')?.value);
  const due_at=document.getElementById('ciDue')?.value;
  const category=document.getElementById('ciCat')?.value||'Cartão';
  if(!card||!(amount>0)||!due_at){window.toast?.('Preencha cartão, valor e vencimento.');return false;}
  const button=[...document.querySelectorAll('#shade button')].find(x=>(x.getAttribute('onclick')||'').includes('saveCardInvoice33'));
  if(button?.dataset.busy==='1')return false;
  if(button){button.dataset.busy='1';button.disabled=true;}
  try{
   if(window.__EDDU_NEON_READY!==true||typeof window.EDDU_NEON_API==='undefined')throw new Error('A conexão autenticada com o Neon ainda não está pronta.');
   const session=await window.EDDU_NEON_REFRESH_SESSION?.();
   if(!session)throw new Error('Entre novamente para lançar a fatura.');
   const result=await fetch('/api/payables',{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+(session?.session?.token||session?.token||session?.accessToken||session?.session?.accessToken||'')},
    body:JSON.stringify({action:'card_invoice',card_name:card,amount,due_at,category,classification:'Salão'})
   });
   const payload=await result.json().catch(()=>({}));
   if(!result.ok||!payload.ok||!payload.invoice?.id||!payload.invoice?.payable?.id)throw new Error(payload.error||'O Neon não confirmou a fatura e sua conta a pagar vinculada.');
   if(window.data){
    window.data.cardInvoices=[payload.invoice,...(Array.isArray(window.data.cardInvoices)?window.data.cardInvoices.filter(x=>x.id!==payload.invoice.id):[])];
    window.data.payables=[payload.invoice.payable,...(Array.isArray(window.data.payables)?window.data.payables.filter(x=>x.id!==payload.invoice.payable.id):[])];
   }
   window.dispatchEvent(new CustomEvent('eddu-neon-data-changed',{detail:{operation:'insert',entity:'card_invoices',row:payload.invoice}}));
   window.dispatchEvent(new CustomEvent('eddu-neon-data-changed',{detail:{operation:'insert',entity:'payables',row:payload.invoice.payable}}));
   window.toast?.('Fatura, conta a pagar e lançamento financeiro gravados no Neon.');
   window.edduPayablesReload?.();
   window.openSheet?.('payables');
   return true;
  }catch(error){
   window.toast?.('Falha ao lançar fatura: '+String(error?.message||error));
   return false;
  }finally{if(button){button.dataset.busy='0';button.disabled=false;}}
 };
 window.EDDU_CARD_INVOICES_RUNTIME_READY=true;
})();