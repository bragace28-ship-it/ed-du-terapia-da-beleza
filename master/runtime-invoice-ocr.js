/* ED & DU — Leitor de fatura (OCR gratuito e local) — adequações dez/2026,
   frente fatura+análise dez/2026.
   O que faz: lê a fatura do cartão (PDF ou foto) NO APARELHO, extrai os
   lançamentos (compras, parcelas e estornos) e mostra tudo para o
   profissional conferir e corrigir ANTES de lançar, com a soma conferindo
   contra o total da fatura e a divergência visível. Ao confirmar, uma
   única chamada POST /api/payables (action=invoice-import) registra a
   fatura em card_invoices, o documento em ocr_documents, cria as contas
   a pagar do mês no vencimento da fatura e projeta as parcelas futuras
   mês a mês no Neon. Subir a mesma fatura duas vezes não duplica: o
   servidor detecta cartão+vencimento+total e avisa. Nada é inventado:
   lançamento sem estabelecimento legível aparece como "A conferir" e
   precisa ser preenchido. O motor de OCR (Tesseract.js / pdf.js) é
   carregado sob demanda de CDN pública gratuita, sem chave e sem enviar
   nenhum dado para servidor nenhum — o texto é extraído no navegador.
   Sem conexão, o leitor avisa e o profissional lança manualmente.
   Correção 14/12/2026: PDF protegido por senha tem campo próprio na
   tela. A senha é usada só pelo pdf.js neste aparelho, nunca é salva,
   nunca vai para API/log e o campo é limpo ao fim de cada tentativa. */
(function(){
'use strict';
window.EDDU_INVOICE_OCR_RUNTIME_READY=true;
var $=function(id){return document.getElementById(id);};
var esc=function(v){return String(v??'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
var money=function(v){return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);};
var toast=function(m){try{if(typeof window.toast==='function')window.toast(m);else alert(m);}catch(_){}};
var setStatus=function(t){var el=$('edduOcrStatus');if(el)el.textContent=t||'';};
var round2=function(v){return Math.round(Number(v||0)*100)/100;};

function isPdfFile(file){
  return !!file&&(file.type==='application/pdf'||/\.pdf$/i.test(file.name||''));
}
/* Erro de leitura sempre em português humano. O pdf.js devolve mensagens
   técnicas em inglês ("No password given", "Incorrect Password"); elas
   servem só para classificar aqui dentro e nunca aparecem na tela. */
function invoiceReadErrorMessage(error,hasPassword){
  var name=String((error&&error.name)||'');
  var code=error&&error.code;
  var message=String((error&&error.message)||error||'');
  if(name==='PasswordException'||/no password given|incorrect password|password required/i.test(message)){
    if(code===2||/incorrect password/i.test(message)||hasPassword){
      return 'A senha do PDF não foi aceita. Confira a senha da fatura e tente de novo. A senha fica só neste aparelho e não é salva nem enviada.';
    }
    return 'Este PDF está protegido por senha. Digite a senha da fatura no campo “Senha do PDF” e toque em “Ler fatura” de novo. A senha fica só neste aparelho e não é salva nem enviada.';
  }
  if(name==='InvalidPDFException'||/invalid pdf|missing pdf header|corrupt|pdf structure/i.test(message)){
    return 'Não consegui abrir este PDF: o arquivo parece danificado ou não é uma fatura em PDF. Tente baixar a fatura de novo ou envie uma foto/print dela aberta.';
  }
  if(/failed to fetch|network|import|worker|cdn|load.*script/i.test(message)){
    return 'Não consegui baixar o leitor de fatura neste aparelho. Verifique a internet e tente de novo, ou lance a fatura manualmente em Contas a pagar.';
  }
  if(/SEM_TEXTO_LEGIVEL|sem texto legível|no text/i.test(message)){
    return 'Não encontrei texto legível neste arquivo. Se for foto, tente uma imagem mais nítida e bem iluminada; se for PDF, confira se ele abre no aparelho ou envie um print da fatura aberta.';
  }
  return 'Não consegui ler esta fatura. Tente uma foto/print nítido da fatura aberta ou lance as compras manualmente em Contas a pagar.';
}
window.edduInvoiceOcrErrorMessage=invoiceReadErrorMessage;

/* A tela Faturas de Cartão vive no master travado; o campo de senha entra
   por este runtime, logo abaixo do seletor de arquivo. Ele aparece sempre
   (opcional) para a pessoa já saber onde digitar quando o banco protege o
   PDF — descobrir só depois do erro foi o defeito do teste real. */
function enhanceInvoiceView(){
  if(!window.views||typeof window.views.cardInvoices!=='function'||window.views.cardInvoices.__edduPdfPassword) return;
  var original=window.views.cardInvoices;
  var enhanced=function(){
    var html=String(original.apply(this,arguments));
    if(html.indexOf('edduOcrPdfPassword')>=0) return html;
    var field='<label for="edduOcrPdfPassword" style="display:block;margin-top:12px">Senha do PDF (só se a fatura pedir)</label>'
      +'<input id="edduOcrPdfPassword" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Digite a senha do PDF">'
      +'<p class="sub">Use apenas quando o PDF da fatura tiver senha. Ela fica só neste aparelho: não é salva nem enviada. Para foto ou print, deixe o campo vazio.</p>';
    return html
      .replace(/(<input id="edduOcrFile"[^>]*>)/,'$1'+field)
      .replace('onclick="edduInvoiceOcrStart()"','id="edduOcrStart" onclick="edduInvoiceOcrStart()"');
  };
  enhanced.__edduPdfPassword=true;
  window.views.cardInvoices=enhanced;
}
enhanceInvoiceView();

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
var SKIP_LINE=/\b(subtotal|pagamento m[ií]nimo|saldo anterior|juros|multa|\biof\b|anuidade|pagamento recebido|fatura anterior|encargos|limite de cr[eé]dito|dispon[ií]vel para saque|\bcet\b|fatura fechada|fechamento da fatura|melhor dia de compra|taxa de juros|valor m[ií]nimo)\b/i;
var TOTAL_LINE=/\b(total da fatura|valor total|total a pagar|saldo da fatura|valor da fatura|total desta fatura)\b/i;
var CREDIT_LINE=/\b(estorno|cr[eé]dito de|devolu[cç][aã]o|reembolso|ajuste a cr[eé]dito|cancelamento de compra)\b/i;
var CARD_NAMES=[['nubank','Nubank'],['picpay','PicPay'],['inter','Inter'],['bradesco','Bradesco'],['ita[uú]','Itaú'],['santander','Santander'],['caixa','Caixa'],['banco do brasil','Banco do Brasil'],['c6','C6 Bank'],['neon','Neon'],['pagbank','PagBank'],['mercado pago','Mercado Pago'],['original','Original'],['safra','Safra'],['bmg','BMG']];
function edduInvoiceOcrParse(text,fileName){
  var raw=String(text||'');
  var lines=raw.split(/\r?\n/).map(function(l){return l.replace(/\s+/g,' ').trim();}).filter(Boolean);
  var purchases=[],total=null,totalExplicit=false,due_at=null,card_name='',card_last4=null;
  var hay=raw.toLowerCase()+' '+String(fileName||'').toLowerCase();
  for(var ci=0;ci<CARD_NAMES.length;ci++){if(new RegExp(CARD_NAMES[ci][0],'i').test(hay)){card_name=CARD_NAMES[ci][1];break;}}
  var last4Match=raw.match(/(?:final|terminado em|cart[aã]o)[^\d]{0,12}(\d{4})\b/i)||raw.match(/(?:••••|\*\*\*\*|xxxx|••)\s*(\d{4})\b/i);
  if(last4Match)card_last4=last4Match[1];
  for(var li=0;li<lines.length;li++){
    var line=lines[li];
    var moneyMatches=line.match(/\d{1,3}(?:\.\d{3})*,\d{2}/g)||[];
    var moneyToken=moneyMatches.length?moneyMatches[moneyMatches.length-1]:null;
    var amount=moneyToken?parseBRL(moneyToken):null;
    var dateMatch=line.match(/(\d{2})\/(\d{2})(?:\/(\d{2,4}))?/);
    var date=dateMatch?toISODate(Number(dateMatch[1]),Number(dateMatch[2]),dateMatch[3]):null;
    if(/\b(vencimento|vence em|data de vencimento)\b/i.test(line)&&!due_at){
      if(date)due_at=date;
      else if(lines[li+1]){
        var nextDate=lines[li+1].match(/(\d{2})\/(\d{2})(?:\/(\d{2,4}))?/);
        if(nextDate)due_at=toISODate(Number(nextDate[1]),Number(nextDate[2]),nextDate[3]);
      }
      if(amount!==null&&TOTAL_LINE.test(line)&&total===null){total=amount;totalExplicit=true;}
      continue;
    }
    if(TOTAL_LINE.test(line)&&amount!==null&&!/parcela/i.test(line)){
      if(total===null||!totalExplicit){total=amount;totalExplicit=true;}
      continue;
    }
    if(/total/i.test(line)&&amount!==null&&total===null&&!/parcela/i.test(line)){total=amount;continue;}
    if(SKIP_LINE.test(line))continue;
    if(amount===null||amount===0)continue;
    var isCredit=CREDIT_LINE.test(line)||/-\s*\d{1,3}(?:\.\d{3})*,\d{2}/.test(line)||/\d{1,3}(?:\.\d{3})*,\d{2}\s*-/.test(line);
    if(isCredit)amount=-Math.abs(amount);
    var instMatch=line.match(/parc(?:ela)?\.?\s*(\d{1,2})\s*(?:de|\/)\s*(\d{1,2})/i);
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
      var xMatch=line.match(/\b(\d{1,2})\s*x\b/i);
      if(xMatch&&Number(xMatch[1])>=2&&Number(xMatch[1])<=48)instMatch=[xMatch[0],null,Number(xMatch[1])];
    }
    var installments=null,installmentNo=null;
    if(instMatch&&!isCredit){
      var a2=Number(instMatch[1]),b2=Number(instMatch[2]);
      if(Number.isFinite(a2)&&a2>=1&&a2<=b2&&b2>=2&&b2<=48){installments=b2;installmentNo=a2;}
      else if(instMatch[2]&&Number(instMatch[2])>=2&&!instMatch[1]){installments=Number(instMatch[2]);installmentNo=null;}
    }
    var merchant=line
      .replace(/R\$\s*/gi,' ')
      .replace(/-?\d{1,3}(?:\.\d{3})*,\d{2}-?/g,' ')
      .replace(/(\d{2})\/(\d{2})(?:\/(\d{2,4}))?/g,' ')
      .replace(/parc(?:ela)?\.?\s*\d{1,2}\s*(?:de|\/)\s*\d{1,2}/gi,' ')
      .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g,' ')
      .replace(/\b\d{1,2}x\b/gi,' ')
      .replace(/[^A-Za-zÀ-ÿ0-9 &.'\-]/g,' ')
      .replace(/\s+/g,' ').trim();
    if(merchant.length<3||/^[\d\s.,-]+$/.test(merchant))merchant='A conferir';
    var confidence=merchant!=='A conferir'&&date?'alta':(merchant!=='A conferir'?'média':'baixa');
    purchases.push({merchant:merchant,amount:amount,date:date,installments:installments,installment_no:installmentNo,kind:isCredit?'estorno':'compra',confidence:confidence,line:line.slice(0,140)});
  }
  var sum=purchases.reduce(function(s,p){return s+Number(p.amount||0);},0);
  if(total===null)total=Math.round(sum*100)/100;
  return {purchases:purchases,total:total,total_explicit:totalExplicit,due_at:due_at,card_name:card_name,card_last4:card_last4,raw_text:raw.slice(0,4000),lines:lines.length};
}
window.edduInvoiceOcrParse=edduInvoiceOcrParse;

/* ---------- Extração de texto (PDF via pdf.js; foto via Tesseract.js) ---------- */
function pdfPageLines(items){
  var rows=new Map();
  (items||[]).forEach(function(item){
    if(!item||!item.str)return;
    var y=item.transform?Math.round(item.transform[5]):0;
    var x=item.transform?item.transform[4]:0;
    var key=null;
    rows.forEach(function(_,k){if(key===null&&Math.abs(k-y)<=2)key=k;});
    if(key===null){key=y;rows.set(key,[]);}
    rows.get(key).push({x:x,str:item.str});
  });
  return Array.from(rows.entries())
    .sort(function(a,b){return b[0]-a[0];})
    .map(function(entry){return entry[1].sort(function(a,b){return a.x-b.x;}).map(function(i){return i.str;}).join(' ');})
    .join('\n');
}
async function extractText(file,pdfPassword){
  if(isPdfFile(file)){
    var pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/pdf.worker.min.mjs';
    var buf=await file.arrayBuffer();
    /* A senha vai somente para o pdf.js rodando neste aparelho. Ela não
       entra no estado da revisão, não é salva e não é enviada à API. */
    var options={data:buf};
    if(pdfPassword)options.password=pdfPassword;
    var pdf=await pdfjs.getDocument(options).promise;
    try{
      var out='';
      for(var p=1;p<=pdf.numPages;p++){
        var page=await pdf.getPage(p);
        var tc=await page.getTextContent();
        out+=pdfPageLines(tc.items)+'\n';
      }
      return out;
    }finally{
      try{await pdf.destroy();}catch(_){}
    }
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

/* ---------- Revisão editável com conferência do total ---------- */
function reviewSummary(){
  var cur=window.__EDDU_OCR_CURRENT;
  if(!cur)return null;
  var rows=cur.parsed.purchases;
  var sum=0,credits=0,futureCount=0,futureTotal=0,marked=0;
  for(var i=0;i<rows.length;i++){
    if(!($('edduOcrInc'+i)||{}).checked)continue;
    marked++;
    var amount=Number(($('edduOcrAmt'+i)||{}).value)||0;
    if(amount<0){credits=round2(credits+amount);continue;}
    sum=round2(sum+amount);
    var inst=String(($('edduOcrInst'+i)||{}).value||'').trim().match(/^(\d{1,2})\s*\/\s*(\d{1,2})$/);
    if(inst){
      var no=Number(inst[1]),of=Number(inst[2]);
      if(no>=1&&no<of){futureCount+=of-no;futureTotal=round2(futureTotal+amount*(of-no));}
    }
  }
  var total=Number(($('edduOcrTotal')||{}).value)||0;
  var checked=round2(sum+credits);
  return {marked:marked,sum:sum,credits:credits,checked:checked,total:total,divergence:round2(checked-total),futureCount:futureCount,futureTotal:futureTotal};
}
function paintSummary(){
  var box=$('edduOcrSummary');
  var s=reviewSummary();
  if(!box||!s)return;
  var ok=Math.abs(s.divergence)<=0.01;
  box.innerHTML='<div class="row"><span>Lançamentos marcados</span><b>'+s.marked+'</b></div>'
    +'<div class="row"><span>Soma das compras do mês</span><b>'+money(s.sum)+'</b></div>'
    +(s.credits?'<div class="row"><span>Estornos/créditos</span><b>'+money(s.credits)+'</b></div>':'')
    +'<div class="row"><span>Total da fatura</span><b>'+money(s.total)+'</b></div>'
    +'<div class="row"><span>'+(ok?'✓ Soma confere com o total':'⚠ Divergência (soma − total)')+'</span><b style="color:'+(ok?'#28743c':'#b94332')+'">'+money(s.divergence)+'</b></div>'
    +(s.futureCount?'<div class="row"><span>Parcelas futuras projetadas</span><b>'+s.futureCount+' conta(s) · '+money(s.futureTotal)+'</b></div>':'')
    +(ok?'':'<p class="sub">A divergência fica registrada na fatura. Confira se faltou algum lançamento ou se algum valor foi lido errado antes de lançar.</p>');
}
window.edduInvoiceOcrPaintSummary=paintSummary;

function renderReview(parsed){
  var box=$('edduOcrReview');
  if(!box)return;
  var rows=parsed.purchases;
  var dueDefault=parsed.due_at||'';
  var cats=['Cartão','Cosméticos','Produtos','Aluguel','Supermercado','Folha','Impostos','Marketing','Serviços','Outros'];
  var html='<h3>Conferência da fatura — nada é lançado sem a sua confirmação</h3>'
    +'<p class="sub">Corrija cartão, vencimento, total e cada lançamento. As compras do mês vencem no vencimento da fatura; as parcelas futuras são projetadas mês a mês no Contas a Pagar.</p>'
    +'<div class="card">'
    +'<label>Cartão<input id="edduOcrCard" value="'+esc(parsed.card_name||'')+'" placeholder="Ex.: Nubank" maxlength="120"></label>'
    +'<div class="grid2"><label>Final do cartão<input id="edduOcrLast4" value="'+esc(parsed.card_last4||'')+'" placeholder="1234" maxlength="4" inputmode="numeric"></label>'
    +'<label>Vencimento da fatura<input id="edduOcrDue" type="date" value="'+esc(dueDefault)+'"></label></div>'
    +'<div class="grid2"><label>Total da fatura (R$)<input id="edduOcrTotal" type="number" step="0.01" min="0.01" value="'+Number(parsed.total||0).toFixed(2)+'"></label>'
    +'<label>Categoria<select id="edduOcrCategory">'+cats.map(function(c){return '<option'+(c==='Cartão'?' selected':'')+'>'+c+'</option>';}).join('')+'</select></label></div>'
    +'<label>Classificação<select id="edduOcrClass"><option>Salão</option><option>Casa</option><option>Híbrida</option></select></label>'
    +'</div>';
  if(!rows.length){
    html+='<div class="card"><b>Nenhum lançamento encontrado nesta fatura.</b><p class="sub">A leitura pode ter falhado (foto escura, PDF sem texto). Você pode lançar as compras manualmente em Contas a pagar.</p></div>';
  }else{
    html+=rows.map(function(p,i){
      var isCredit=p.amount<0;
      return '<div class="card" style="margin:10px 0"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="edduOcrInc'+i+'" checked> <b>'+(isCredit?'Estorno/crédito':'Incluir esta compra')+'</b>'+(p.confidence!=='alta'?'<span class="status">Confiança '+esc(p.confidence)+' — conferir</span>':'')+'</label>'
      +'<label>Estabelecimento<input id="edduOcrMer'+i+'" value="'+esc(p.merchant)+'" maxlength="180"></label>'
      +'<div class="grid2"><label>Valor (R$)'+(isCredit?' — negativo':'')+'<input id="edduOcrAmt'+i+'" type="number" step="0.01" value="'+Number(p.amount).toFixed(2)+'"></label>'
      +'<label>Data da compra<input id="edduOcrDate'+i+'" type="date" value="'+esc(p.date||'')+'"></label></div>'
      +(isCredit?'':'<label>Parcelas (ex.: 3/12 — vazio = à vista)<input id="edduOcrInst'+i+'" value="'+esc(p.installments?((p.installment_no||1)+'/'+p.installments):'')+'" placeholder="ex.: 3/12" maxlength="12"></label>')
      +'<p class="sub">Lido: '+esc(p.line)+'</p></div>';
    }).join('');
    html+='<div class="card" id="edduOcrSummary"></div>'
      +'<div id="edduOcrError"></div>'
      +'<button class="btn primary full" onclick="edduInvoiceOcrConfirm(false)">✓ Lançar fatura e parcelas no Contas a Pagar</button>';
  }
  html+='<div class="action-row"><button class="btn" onclick="openSheet(\'payables\')">Lançar manualmente em Contas a pagar</button></div>';
  box.innerHTML=html;
  box.oninput=paintSummary;
  box.onchange=paintSummary;
  paintSummary();
}

window.edduInvoiceOcrStart=async function(){
  var input=$('edduOcrFile');
  var file=input&&input.files?input.files[0]:null;
  if(!file){toast('Selecione a fatura primeiro (PDF ou foto).');return;}
  var passwordEl=$('edduOcrPdfPassword');
  var pdfPassword=isPdfFile(file)&&passwordEl?String(passwordEl.value||''):'';
  var hasPassword=pdfPassword.length>0;
  var startBtn=$('edduOcrStart');
  if(startBtn)startBtn.disabled=true;
  setStatus('Lendo a fatura no aparelho… Na primeira vez o leitor é baixado (grátis) e pode demorar alguns segundos.');
  var box=$('edduOcrReview');if(box)box.innerHTML='';
  try{
    var text=await extractText(file,pdfPassword);
    if(!text||!text.trim())throw new Error('SEM_TEXTO_LEGIVEL');
    var parsed=edduInvoiceOcrParse(text,file.name);
    window.__EDDU_OCR_CURRENT={fileName:file.name,mimeType:file.type||'',parsed:parsed};
    renderReview(parsed);
    setStatus(parsed.purchases.length
      ?('Leitura concluída: '+parsed.purchases.length+' lançamento(s) encontrado(s). Confira cada um e o total antes de lançar.')
      :'Leitura concluída, mas nenhum lançamento foi encontrado. Confira o arquivo ou lance manualmente.');
  }catch(e){
    var message=invoiceReadErrorMessage(e,hasPassword);
    setStatus(message);
    toast(message);
    if(/senha do PDF/i.test(message)&&passwordEl)passwordEl.focus();
  }finally{
    /* A senha não fica no campo nem em variável depois da tentativa. */
    pdfPassword='';
    if(passwordEl)passwordEl.value='';
    if(startBtn)startBtn.disabled=false;
  }
};

window.edduInvoiceOcrConfirm=async function(force){
  var cur=window.__EDDU_OCR_CURRENT;
  var errBox=$('edduOcrError');
  var fail=function(msg){if(errBox)errBox.innerHTML='<div class="card" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">'+esc(msg)+'</div>';setStatus(msg);toast(msg);};
  if(!cur||!cur.parsed){fail('Leia a fatura primeiro.');return;}
  var parsed=cur.parsed;
  var cardName=String(($('edduOcrCard')||{}).value||'').trim();
  var dueAt=String(($('edduOcrDue')||{}).value||'').slice(0,10);
  var total=Number(($('edduOcrTotal')||{}).value);
  if(!cardName){fail('Informe o cartão da fatura.');return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dueAt)){fail('Informe o vencimento da fatura.');return;}
  if(!(total>0)){fail('Informe o total da fatura.');return;}
  var chosen=[];
  for(var i=0;i<parsed.purchases.length;i++){
    if(!($('edduOcrInc'+i)||{}).checked)continue;
    var merchant=String(($('edduOcrMer'+i)||{}).value||'').trim();
    var amount=Number(($('edduOcrAmt'+i)||{}).value);
    var date=String(($('edduOcrDate'+i)||{}).value||'').slice(0,10);
    var instText=String(($('edduOcrInst'+i)||{}).value||'').trim();
    if(!merchant||merchant==='A conferir'){fail('Preencha o estabelecimento do lançamento '+(i+1)+' (está como "A conferir").');return;}
    if(!amount||!Number.isFinite(amount)){fail('Confira o valor de "'+merchant+'".');return;}
    var installments=null,installmentNo=null;
    if(instText){
      var m=instText.match(/^(\d{1,2})\s*\/\s*(\d{1,2})$/);
      if(!m||Number(m[1])<1||Number(m[1])>Number(m[2])||Number(m[2])<2){fail('Confira as parcelas de "'+merchant+'" (formato 3/12).');return;}
      installmentNo=Number(m[1]);installments=Number(m[2]);
    }
    chosen.push({merchant:merchant,amount:round2(amount),date:/^\d{4}-\d{2}-\d{2}$/.test(date)?date:null,installments:installments,installment_no:installmentNo});
  }
  if(!chosen.length){fail('Marque ao menos um lançamento para importar.');return;}
  setStatus('Lançando a fatura no Neon…');
  if(errBox)errBox.innerHTML='';
  try{
    var res=await apiPost('/api/payables',{
      action:'invoice-import',
      force:force===true,
      invoice:{
        card_name:cardName,
        card_last4:String(($('edduOcrLast4')||{}).value||'').replace(/\D/g,'').slice(-4)||null,
        due_at:dueAt,total:round2(total),
        category:String(($('edduOcrCategory')||{}).value||'Cartão'),
        classification:String(($('edduOcrClass')||{}).value||'Salão'),
        filename:cur.fileName,mime_type:cur.mimeType||null
      },
      purchases:chosen,
      raw_text:String(parsed.raw_text||'').slice(0,4000)
    });
    var imp=res.import||{};
    if(imp.duplicate){
      var ex=imp.existing_invoice||{};
      var msg='Esta fatura já foi lançada ('+esc(ex.card_name||cardName)+' · '+money(ex.amount)+' · vencimento '+esc(String(ex.due_at||'').slice(0,10))+'). Nada foi duplicado.';
      if(errBox)errBox.innerHTML='<div class="card" style="border:1px solid #e8cf9a;background:#fff8e6;color:#7a5200">'+msg+'<div class="action-row"><button class="btn" onclick="edduInvoiceOcrConfirm(true)">Lançar mesmo assim</button><button class="btn" onclick="openSheet(\'payables\')">Ver Contas a Pagar</button></div></div>';
      setStatus(msg);
      return;
    }
    var s=imp.summary||{};
    var done='Fatura lançada: '+imp.created_count+' conta(s) a pagar criada(s) — '+money(s.current_total)+' vencendo em '+dueAt.split('-').reverse().join('/')
      +(imp.projected_count?(', mais '+imp.projected_count+' parcela(s) futura(s) projetada(s) ('+money(s.future_total)+')'):'')
      +(Math.abs(Number(s.divergence||0))>0.01?('. Divergência registrada: '+money(s.divergence)):'')+'.';
    setStatus(done);
    toast(done);
    window.__EDDU_OCR_CURRENT=null;
    var box=$('edduOcrReview');if(box)box.innerHTML='<div class="card"><b>✓ '+esc(done)+'</b></div>';
    try{await window.EDDU_NEON_SYNC?.();}catch(_){}
    try{if(typeof window.edduPayablesReload==='function')await window.edduPayablesReload(false);}catch(_){}
    setTimeout(function(){if(typeof openSheet==='function')openSheet('payables');},900);
  }catch(e){
    fail('Não foi possível lançar a fatura: '+String((e&&e.message)||e));
  }
};
})();
