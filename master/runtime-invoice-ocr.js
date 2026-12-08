/* ED & DU — Leitor de fatura (OCR gratuito e local) — adequações dez/2026.
   O que faz: lê a fatura do cartão (PDF ou foto) NO APARELHO, extrai as
   compras e mostra tudo para o profissional conferir e corrigir ANTES de
   lançar. Nada vira conta a pagar sem confirmação humana; nada é inventado:
   compra sem estabelecimento legível aparece como "A conferir" e precisa
   ser preenchida. O motor de OCR (Tesseract.js / pdf.js) é carregado sob
   demanda de CDN pública gratuita, sem chave e sem enviar nenhum dado para
   servidor nenhum — o texto é extraído no navegador. Sem conexão, o leitor
   avisa e o profissional lança manualmente em Contas a pagar.
   Persistência: payables via POST /api/payables (card_invoice=true) +
   card_invoices + ocr_documents no Neon (EDDU_NEON_API). */
(function(){
'use strict';
window.EDDU_INVOICE_OCR_RUNTIME_READY=true;
var $=function(id){return document.getElementById(id);};
var esc=function(v){return String(v??'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
var money=function(v){return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);};
var toast=function(m){try{if(typeof window.toast==='function')window.toast(m);else alert(m);}catch(_){}};
var setStatus=function(t){var el=$('edduOcrStatus');if(el)el.textContent=t||'';};

async function sessionHeaders(){
  var result=await window.EDDU_NEON_REFRESH_SESSION?.();
  var session=result?.session||result?.data?.session||result;
  var token=await window.EDDU_NEON_GET_ACCESS_TOKEN?.()||session?.token||session?.accessToken||session?.access_token||session?.session?.access_token||session?.data?.session?.access_token;
  if(!token)throw new Error('Sessão Neon não disponível. Entre novamente.');
  return {Authorization:'Bearer '+token};
}
async function apiPost(path,body){
  var headers=await sessionHeaders();
  var res=await fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  var out=await res.json().catch(function(){return {};});
  if(!res.ok||out.ok===false)throw new Error(out.error||('Falha ao comunicar com o Neon ('+res.status+').'));
  return out;
}

/* ---------- Parser (puro; testável em Node via window.edduInvoiceOcrParse) ---------- */
function parseBRL(token){
  if(!token)return null;
  var n=Number(String(token).replace(/\./g,'').replace(',','.'));
  return Number.isFinite(n)?Math.round(n*100)/100:null;
}
function toISODate(d,m,y){
  var year=y?Number(y):new Date().getFullYear();
  if(y&&String(y).length===2)year=2000+Number(y);
  if(!(d>=1&&d<=31&&m>=1&&m<=12))return null;
  var iso=year+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
  if(!y){var dt=new Date(iso+'T12:00:00');var now=new Date();if(now-dt>90*86400000){iso=(year+1)+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');}}
  return iso;
}
var SKIP_LINE=/\b(total da fatura|subtotal|vencimento|pagamento m[ií]nimo|saldo anterior|juros|multa|\biof\b|anuidade|cr[eé]dito|pagamento recebido|fatura anterior|encargos|limite de cr[eé]dito|dispon[ií]vel para saque|\bcet\b|saldo da fatura|fatura fechada|valor da fatura)\b/i;
var CARD_NAMES=[['nubank','Nubank'],['picpay','PicPay'],['inter','Inter'],['bradesco','Bradesco'],['ita[uú]','Itaú'],['santander','Santander'],['caixa','Caixa'],['banco do brasil','Banco do Brasil'],['c6','C6 Bank'],['neon','Neon'],['pagbank','PagBank'],['mercado pago','Mercado Pago'],['original','Original'],['safra','Safra'],['bmg','BMG']];
function edduInvoiceOcrParse(text,fileName){
  var raw=String(text||'');
  var lines=raw.split(/\r?\n/).map(function(l){return l.replace(/\s+/g,' ').trim();}).filter(Boolean);
  var purchases=[],total=null,due_at=null,card_name='';
  var hay=raw.toLowerCase()+' '+String(fileName||'').toLowerCase();
  for(var ci=0;ci<CARD_NAMES.length;ci++){if(new RegExp(CARD_NAMES[ci][0],'i').test(hay)){card_name=CARD_NAMES[ci][1];break;}}
  for(var li=0;li<lines.length;li++){
    var line=lines[li];
    var moneyMatches=line.match(/\d{1,3}(?:\.\d{3})*,\d{2}/g)||[];
    var moneyToken=moneyMatches.length?moneyMatches[moneyMatches.length-1]:null;
    var amount=moneyToken?parseBRL(moneyToken):null;
    var dateMatch=line.match(/(\d{2})\/(\d{2})(?:\/(\d{2,4}))?/);
    var date=dateMatch?toISODate(Number(dateMatch[1]),Number(dateMatch[2]),dateMatch[3]):null;
    if(/vencimento/i.test(line)&&date&&!due_at)due_at=date;
    if(/total/i.test(line)&&amount!==null&&total===null&&!/parcela/i.test(line)){total=amount;continue;}
    if(SKIP_LINE.test(line))continue;
    if(amount===null||amount<=0)continue;
    var instMatch=line.match(/parcela\s*(\d{1,2})\s*(?:de|\/)\s*(\d{1,2})/i);
    if(!instMatch){
      var allSlash=Array.from(line.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})/g));
      for(var s=0;s<allSlash.length;s++){
        var m=allSlash[s];
        if(dateMatch&&m.index===dateMatch.index)continue; /* a data não é parcela */
        var a=Number(m[1]),b=Number(m[2]);
        if(a>=1&&a<=b&&b>=2&&b<=48){instMatch=m;break;}
      }
    }
    if(!instMatch){
      var xMatch=line.match(/(\d{1,2})\s*x\b/i);
      if(xMatch&&Number(xMatch[1])>=2)instMatch=[xMatch[0],null,Number(xMatch[1])];
    }
    var installments=null,installmentNo=null;
    if(instMatch){
      var a2=Number(instMatch[1]),b2=Number(instMatch[2]);
      if(Number.isFinite(a2)&&a2>=1&&a2<=b2&&b2>=2&&b2<=48){installments=b2;installmentNo=a2;}
      else if(instMatch[2]&&Number(instMatch[2])>=2&&!instMatch[1]){installments=Number(instMatch[2]);installmentNo=null;}
    }
    var merchant=line
      .replace(/R\$\s*/gi,' ')
      .replace(/\d{1,3}(?:\.\d{3})*,\d{2}/g,' ')
      .replace(/(\d{2})\/(\d{2})(?:\/(\d{2,4}))?/g,' ')
      .replace(/parcela\s*\d{1,2}\s*(?:de|\/)\s*\d{1,2}/gi,' ')
      .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g,' ')
      .replace(/\b\d{1,2}x\b/gi,' ')
      .replace(/[^A-Za-zÀ-ÿ0-9 &.'\-]/g,' ')
      .replace(/\s+/g,' ').trim();
    if(merchant.length<3||/^[\d\s.,-]+$/.test(merchant))merchant='A conferir';
    var confidence=merchant!=='A conferir'&&date?'alta':(merchant!=='A conferir'?'média':'baixa');
    purchases.push({merchant:merchant,amount:amount,date:date,installments:installments,installment_no:installmentNo,confidence:confidence,line:line.slice(0,120)});
  }
  var sum=purchases.reduce(function(s,p){return s+Number(p.amount||0);},0);
  if(total===null)total=Math.round(sum*100)/100;
  return {purchases:purchases,total:total,due_at:due_at,card_name:card_name,raw_text:raw.slice(0,4000),lines:lines.length};
}
window.edduInvoiceOcrParse=edduInvoiceOcrParse;

/* ---------- Extração de texto (PDF via pdf.js; foto via Tesseract.js) ---------- */
async function extractText(file){
  if(file.type==='application/pdf'||/\.pdf$/i.test(file.name||'')){
    var pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/pdf.worker.min.mjs';
    var buf=await file.arrayBuffer();
    var pdf=await pdfjs.getDocument({data:buf}).promise;
    var out='';
    for(var p=1;p<=pdf.numPages;p++){
      var page=await pdf.getPage(p);
      var tc=await page.getTextContent();
      out+=tc.items.map(function(i){return i.str;}).join(' ')+'\n';
    }
    return out;
  }
  var Tesseract=await import('https://cdn.jsdelivr.net/npm/tesseract.js@6/dist/tesseract.esm.min.mjs');
  var worker=await Tesseract.createWorker(['por','eng']);
  try{
    var result=await worker.recognize(file);
    return result&&result.data?result.data.text:'';
  }finally{
    try{await worker.terminate();}catch(_){}
  }
}

/* ---------- Fluxo na tela ---------- */
function renderReview(parsed){
  var box=$('edduOcrReview');
  if(!box)return;
  var rows=parsed.purchases;
  var dueDefault=parsed.due_at||new Date().toISOString().slice(0,10);
  var html='<h3>Compras encontradas — confira antes de lançar</h3>'
    +'<p class="sub">Marque só as compras que entram como conta a pagar. Corrija o estabelecimento, o valor e a data quando a leitura vier incompleta — nada é lançado sem a sua confirmação.</p>'
    +'<div class="card"><div class="row"><span>Cartão</span><b>'+esc(parsed.card_name||'Não identificado')+'</b></div>'
    +'<div class="row"><span>Vencimento da fatura</span><b>'+esc(parsed.due_at||'—')+'</b></div>'
    +'<div class="row"><span>Total da fatura</span><b>'+money(parsed.total)+'</b></div></div>';
  if(!rows.length){
    html+='<div class="card"><b>Nenhuma compra encontrada nesta fatura.</b><p class="sub">A leitura pode ter falhado (foto escura, PDF sem texto). Você pode lançar as compras manualmente em Contas a pagar.</p></div>';
  }else{
    html+=rows.map(function(p,i){
      return '<div class="card" style="margin:10px 0"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="edduOcrInc'+i+'" checked> <b>Incluir esta compra</b>'+(p.confidence!=='alta'?'<span class="status">Confiança '+esc(p.confidence)+' — conferir</span>':'')+'</label>'
      +'<label>Estabelecimento<input id="edduOcrMer'+i+'" value="'+esc(p.merchant)+'" maxlength="180"></label>'
      +'<div class="grid2"><label>Valor (R$)<input id="edduOcrAmt'+i+'" type="number" step="0.01" min="0.01" value="'+Number(p.amount).toFixed(2)+'"></label>'
      +'<label>Data<input id="edduOcrDate'+i+'" type="date" value="'+esc(p.date||dueDefault)+'"></label></div>'
      +'<label>Parcelas (ex.: 3/12 — vazio = à vista)<input id="edduOcrInst'+i+'" value="'+esc(p.installments?((p.installment_no||1)+'/'+p.installments):'')+'" placeholder="ex.: 3/12" maxlength="12"></label>'
      +'<p class="sub">Lido: '+esc(p.line)+'</p></div>';
    }).join('');
    html+='<button class="btn primary full" onclick="edduInvoiceOcrConfirm()">✓ Lançar compras marcadas como contas a pagar</button>';
  }
  html+='<div class="action-row"><button class="btn" onclick="openSheet(\'payables\')">Lançar manualmente em Contas a pagar</button></div>';
  box.innerHTML=html;
}

window.edduInvoiceOcrStart=async function(){
  var input=$('edduOcrFile');
  var file=input&&input.files?input.files[0]:null;
  if(!file){toast('Selecione a fatura primeiro (PDF ou foto).');return;}
  setStatus('Lendo a fatura no aparelho… Na primeira vez o leitor é baixado (grátis) e pode demorar alguns segundos.');
  var box=$('edduOcrReview');if(box)box.innerHTML='';
  try{
    var text=await extractText(file);
    if(!text||!text.trim())throw new Error('O arquivo não tem texto legível.');
    var parsed=edduInvoiceOcrParse(text,file.name);
    window.__EDDU_OCR_CURRENT={fileName:file.name,mimeType:file.type||'',parsed:parsed};
    renderReview(parsed);
    setStatus(parsed.purchases.length
      ?('Leitura concluída: '+parsed.purchases.length+' compra(s) encontrada(s). Confira cada uma antes de lançar.')
      :'Leitura concluída, mas nenhuma compra foi encontrada. Confira o texto ou lance manualmente.');
  }catch(e){
    setStatus('Não foi possível ler a fatura: '+String((e&&e.message)||e)+'. Verifique a conexão e tente de novo, ou lance manualmente em Contas a pagar.');
  }
};

window.edduInvoiceOcrConfirm=async function(){
  var cur=window.__EDDU_OCR_CURRENT;
  if(!cur||!cur.parsed){toast('Leia a fatura primeiro.');return;}
  var parsed=cur.parsed;
  var chosen=[];
  for(var i=0;i<parsed.purchases.length;i++){
    if(!($('edduOcrInc'+i)||{}).checked)continue;
    var merchant=String(($('edduOcrMer'+i)||{}).value||'').trim();
    var amount=Number(($('edduOcrAmt'+i)||{}).value);
    var date=String(($('edduOcrDate'+i)||{}).value||'').slice(0,10);
    var inst=String(($('edduOcrInst'+i)||{}).value||'').trim();
    if(!merchant||merchant==='A conferir'){toast('Preencha o estabelecimento da compra '+(i+1)+' (está como "A conferir").');return;}
    if(!(amount>0)||!Number.isFinite(amount)){toast('Confira o valor da compra "'+merchant+'".');return;}
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){toast('Confira a data da compra "'+merchant+'".');return;}
    chosen.push({merchant:merchant,amount:Math.round(amount*100)/100,date:date,installments:inst,index:i});
  }
  if(!chosen.length){toast('Marque ao menos uma compra para lançar.');return;}
  setStatus('Lançando '+chosen.length+' compra(s) como contas a pagar…');
  var created=[],failed=[];
  for(var k=0;k<chosen.length;k++){
    var c=chosen[k];
    try{
      var res=await apiPost('/api/payables',{
        description:c.merchant+(c.installments?' — parcela '+c.installments:''),
        supplier:c.merchant,amount:c.amount,due_at:c.date,category:'Cartão',classification:'Salão',
        card_invoice:true,
        metadata:{invoice_filename:cur.fileName,ocr:true,purchase_index:c.index,installments:c.installments||null}
      });
      created.push({merchant:c.merchant,amount:c.amount,payableId:res&&res.payable?res.payable.id:null});
    }catch(e){failed.push({merchant:c.merchant,error:String((e&&e.message)||e)});}
  }
  var totalCreated=created.reduce(function(s,x){return s+Number(x.amount||0);},0);
  try{
    if(window.EDDU_NEON_API){
      await window.EDDU_NEON_API.insert('card_invoices',{card_name:parsed.card_name||cur.fileName.replace(/\.[^.]+$/,''),amount:Math.round(totalCreated*100)/100||Math.round(Number(parsed.total||0)*100)/100,due_at:parsed.due_at||null,category:'Cartão',status:'Analisada',metadata:{filename:cur.fileName,purchases:created.length,ocr_engine:'tesseract/pdf.js',raw_text_excerpt:String(parsed.raw_text||'').slice(0,1500)}});
      await window.EDDU_NEON_API.insert('ocr_documents',{filename:cur.fileName,mime_type:cur.mimeType||'',storage_ref:null,extracted_data:{purchases:parsed.purchases,total:parsed.total,due_at:parsed.due_at,card_name:parsed.card_name,raw_text:String(parsed.raw_text||'').slice(0,4000)},status:'confirmed'});
    }
  }catch(e){failed.push({merchant:'registro da fatura',error:String((e&&e.message)||e)});}
  try{await window.EDDU_NEON_SYNC?.();}catch(_){}
  var msg='Fatura lançada: '+created.length+' conta(s) a pagar criada(s) (R$ '+totalCreated.toFixed(2).replace('.',',')+').'
    +(failed.length?(' Atenção — '+failed.length+' item(ns) não foram lançados: '+failed.map(function(f){return f.merchant+' ('+f.error+')';}).join('; ')):'');
  setStatus(msg);
  toast(msg);
  window.__EDDU_OCR_CURRENT=null;
  var box=$('edduOcrReview');if(box)box.innerHTML='';
  setTimeout(function(){if(typeof openSheet==='function')openSheet('cardInvoices');},600);
};
})();
