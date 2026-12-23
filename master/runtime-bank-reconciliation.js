/* ED & DU — Conciliação bancária + histórico financeiro (dez/2026).
   O Carlos exporta o extrato no app do banco (OFX ou CSV; PDF/foto
   como contorno) e sobe aqui. A leitura é feita NO APARELHO, ele
   revisa e corrige cada movimentação e só confirma depois — nada
   vira histórico sem a confirmação dele. O histórico fica acumulado
   no Neon (subir o mesmo período de novo não duplica) e a tela mostra
   entradas/saídas/saldo por conta e consolidado, análise do mês e a
   conciliação com comandas/contas pagas: conciliado, no extrato sem
   correspondente (para classificar) e no app sem correspondente no
   extrato (divergência visível, nunca some em silêncio). Transferência
   entre contas próprias não conta como venda nem despesa.
   A tela vive no Financeiro (PIN só ali). */
(function(){
'use strict';
window.EDDU_BANK_RECONCILIATION_RUNTIME_READY=true;
var $=function(id){return document.getElementById(id);};
var esc=function(v){return String(v??'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
var money=function(v){return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v)||0);};
var signedMoney=function(v){var n=Number(v)||0;return (n>0?'+ ':'')+money(n);};
var toast=function(m){try{if(typeof window.toast==='function')window.toast(m);else alert(m);}catch(_){}};
var round2=function(v){return Math.round(Number(v||0)*100)/100;};
var datePt=function(v){return v?new Date(String(v).slice(0,10)+'T12:00:00').toLocaleDateString('pt-BR'):'Sem data';};
var ACCOUNTS=['Nubank','PagBank','PicPay'];
var CLASSIFICATIONS=[['venda','Venda/recebimento'],['despesa','Despesa'],['transferencia','Transferência entre contas'],['taxa','Taxa/tarifa'],['rendimento','Rendimento'],['outro','Outro']];
var state=window.__EDDU_BANK_UI=window.__EDDU_BANK_UI||{
  account:'Todas',reference:new Date().toISOString().slice(0,10),
  loaded:false,loading:false,error:'',history:null,review:null,historical:null,historicalFiles:null,histResult:'',histError:'',fixedResult:'',fixedError:''
};

/* ---------- Parser do extrato (puro; espelho de
   functions/api/_lib/bank-reconciliation.js, testado em paridade) ---------- */
function normalizeDescription(value){
  return String(value??'').replace(/\s+/g,' ').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
}
function parseAmountToken(token){
  if(token===null||token===undefined)return null;
  var s=String(token).trim().replace(/R\$/gi,'').trim();
  if(!s)return null;
  var sign=1;
  var dc=s.match(/([DC])\s*$/i);
  if(dc&&/\d/.test(s)){sign=dc[1].toUpperCase()==='D'?-1:1;s=s.slice(0,dc.index).trim();}
  if(/^-/.test(s)||/^\(.*\)$/.test(s))sign=-1;
  s=s.replace(/[()+\-\s]/g,'');
  if(!/^[\d.,]+$/.test(s))return null;
  var n=s.includes(',')?Number(s.replace(/\./g,'').replace(',','.')):Number(s);
  return Number.isFinite(n)?round2(sign*n):null;
}
function isoDate(y,m,d){
  y=Number(y);m=Number(m);d=Number(d);
  if(!(y>=2000&&y<=2100&&m>=1&&m<=12&&d>=1&&d<=31))return null;
  var iso=y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
  var dt=new Date(iso+'T12:00:00Z');
  return dt.getUTCDate()===d&&dt.getUTCMonth()===m-1?iso:null;
}
function parseDateToken(token,fallbackYear){
  var s=String(token??'').replace(/\s+/g,' ').trim();
  var m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m)return isoDate(m[1],m[2],m[3]);
  m=s.match(/^(\d{4})(\d{2})(\d{2})/);
  if(m)return isoDate(m[1],m[2],m[3]);
  m=s.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if(m){
    var y=m[3]?Number(m[3]):Number(fallbackYear||new Date().getFullYear());
    if(y<100)y+=2000;
    return isoDate(y,m[2],m[1]);
  }
  return null;
}
function parseOFX(text){
  var raw=String(text||''),entries=[];
  var blocks=raw.split(/<STMTTRN>/i).slice(1);
  blocks.forEach(function(block){
    var field=function(name){
      var m=block.match(new RegExp('<'+name+'>([^<\\r\\n]+)','i'));
      return m?m[1].replace(/\s+/g,' ').trim():'';
    };
    var date=parseDateToken(field('DTPOSTED'));
    var amount=parseAmountToken(field('TRNAMT'));
    var description=(field('MEMO')||field('NAME')||field('PAYEE')).slice(0,240);
    if(!date||amount===null||amount===0||!description)return;
    entries.push({date:date,description:description,amount:amount,balance:null,bank_id:field('FITID')||null});
  });
  var finalBalance=null;
  var bal=raw.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i);
  if(bal)finalBalance=parseAmountToken(bal[1]);
  return {entries:entries,final_balance:finalBalance,format:'ofx'};
}
function splitCsvLine(line,delimiter){
  var out=[],cur='',quoted=false;
  for(var i=0;i<line.length;i++){
    var c=line[i];
    if(quoted){
      if(c==='"'&&line[i+1]==='"'){cur+='"';i++;}
      else if(c==='"')quoted=false;
      else cur+=c;
    }else if(c==='"')quoted=true;
    else if(c===delimiter){out.push(cur);cur='';}
    else cur+=c;
  }
  out.push(cur);
  return out.map(function(v){return v.trim();});
}
function parseCSV(text){
  var lines=String(text||'').split(/\r?\n/).filter(function(l){return l.trim();});
  if(!lines.length)return {entries:[],final_balance:null,format:'csv'};
  var delimiter=(lines[0].match(/;/g)||[]).length>(lines[0].match(/,/g)||[]).length?';':',';
  var header=splitCsvLine(lines[0],delimiter).map(normalizeDescription);
  var col=function(names){return header.findIndex(function(h){return names.some(function(n){return h===n||h.includes(n);});});};
  var dateCol=col(['data','date']),amountCol=col(['valor','amount','quantia']),
      descCol=col(['descricao','description','historico','detalhe','memo']),
      balanceCol=col(['saldo','balance']),idCol=col(['identificador','id','fitid','documento']),
      typeCol=col(['tipo','type','natureza']);
  var hasHeader=dateCol>=0&&amountCol>=0;
  var entries=[];
  for(var i=hasHeader?1:0;i<lines.length;i++){
    var cells=splitCsvLine(lines[i],delimiter);
    if(cells.length<2)continue;
    var date=parseDateToken(hasHeader?cells[dateCol]:cells[0]);
    var amount=parseAmountToken(hasHeader?cells[amountCol]:cells[1]);
    if(!date||amount===null||amount===0)continue;
    if(hasHeader&&typeCol>=0&&amount>0){
      var t=normalizeDescription(cells[typeCol]);
      if(/^(d|debito|saida|pagamento)$/.test(t))amount=-amount;
    }
    var description=(hasHeader&&descCol>=0?cells[descCol]:cells.slice(2).join(' ')).replace(/\s+/g,' ').trim().slice(0,240);
    if(!description)continue;
    entries.push({date:date,description:description,amount:amount,
      balance:hasHeader&&balanceCol>=0?parseAmountToken(cells[balanceCol]):null,
      bank_id:hasHeader&&idCol>=0?(cells[idCol]||'').trim()||null:null});
  }
  var withBalance=entries.filter(function(e){return e.balance!==null;});
  return {entries:entries,final_balance:withBalance.length?withBalance[withBalance.length-1].balance:null,format:'csv'};
}
var STATEMENT_SKIP=/\b(saldo anterior|saldo final|saldo do dia|saldo disponivel|saldo bloqueado|extrato|periodo|agencia|conta corrente|limite|total de entradas|total de saidas)\b/i;
function parseStatementText(text,fallbackYear){
  var lines=String(text||'').split(/\r?\n/).map(function(l){return l.replace(/\s+/g,' ').trim();}).filter(Boolean);
  var entries=[],finalBalance=null;
  lines.forEach(function(line){
    var moneyTokens=line.match(/-?\d{1,3}(?:\.\d{3})*,\d{2}\s*[DC]?|-?\d+\.\d{2}\s*[DC]?/g)||[];
    if(!moneyTokens.length)return;
    if(/\bsaldo (final|atual|disponivel)\b/i.test(line)){
      finalBalance=parseAmountToken(moneyTokens[moneyTokens.length-1]);
      return;
    }
    if(STATEMENT_SKIP.test(line))return;
    var dateMatch=line.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if(!dateMatch)return;
    var date=parseDateToken(dateMatch[0],fallbackYear);
    if(!date)return;
    var amount,balance=null;
    if(moneyTokens.length>=2){
      amount=parseAmountToken(moneyTokens[moneyTokens.length-2]);
      balance=parseAmountToken(moneyTokens[moneyTokens.length-1]);
    }else amount=parseAmountToken(moneyTokens[0]);
    if(amount===null||amount===0)return;
    var description=line.replace(/R\$\s*/gi,' ')
      .replace(/-?\d{1,3}(?:\.\d{3})*,\d{2}\s*[DC]?/g,' ')
      .replace(/-?\d+\.\d{2}\s*[DC]?/g,' ')
      .replace(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g,' ')
      .replace(/\s+/g,' ').trim().slice(0,240);
    if(description.length<3)return;
    entries.push({date:date,description:description,amount:amount,balance:balance,bank_id:null});
  });
  if(finalBalance===null){
    var withBalance=entries.filter(function(e){return e.balance!==null;});
    if(withBalance.length)finalBalance=withBalance[withBalance.length-1].balance;
  }
  return {entries:entries,final_balance:finalBalance,format:'texto'};
}

var PT_MONTHS={JAN:1,FEV:2,MAR:3,ABR:4,MAI:5,JUN:6,JUL:7,AGO:8,SET:9,OUT:10,NOV:11,DEZ:12};
function parseNubankStatementText(text){
  var lines=String(text||'').split(/\r?\n/).map(function(l){return l.replace(/\s+/g,' ').trim();}).filter(Boolean);
  var entries=[],currentDate=null,finalBalance=null;
  lines.forEach(function(line){
    var day=line.match(/^(\d{1,2})\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\s+(\d{4})\b/i);
    if(day){currentDate=parseDateToken(day[1]+'/'+PT_MONTHS[day[2].toUpperCase()]+'/'+day[3]);return;}
    if(/^saldo final do per[ií]odo\s+[\d.,]+$/i.test(line)){finalBalance=parseAmountToken(line.match(/[\d.]+,\d{2}/)[0]);return;}
    if(!currentDate)return;
    if(/^(total de (entradas|sa[ií]das)|saldo do dia|saldo inicial|rendimento l[ií]quido)\b/i.test(line))return;
    var m=line.match(/^(.+?)\s+([\d.]+,\d{2})$/);
    if(!m)return;
    var description=m[1].replace(/\s+/g,' ').trim(),value=parseAmountToken(m[2]);
    if(!value||description.length<3)return;
    var d=normalizeDescription(description),sign=null;
    if(/(recebid|credito em conta|deposito|rendimento)/.test(d))sign=1;
    else if(/(enviad|pagamento|debito|compra|saque|tarifa)/.test(d))sign=-1;
    if(sign===null)return;
    entries.push({date:currentDate,description:description.slice(0,240),amount:Math.round(sign*value*100)/100,balance:null,bank_id:null});
  });
  return {entries:entries,final_balance:finalBalance,format:'nubank-pdf'};
}
function isNubankStatementText(text){
  var raw=String(text||'');
  return /movimenta[cç][oõ]es/i.test(raw)&&/total de entradas/i.test(raw)
    &&/\d{1,2}\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\s+\d{4}/i.test(raw);
}

function parsePagBankStatementText(text){
  var lines=String(text||'').split(/\r?\n/).map(function(l){return l.replace(/\s+/g,' ').trim();}).filter(Boolean);
  var entries=[];
  lines.forEach(function(line){
    var m=line.match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s+(.+?)\s+(-?)R\$\s*([\d.]+,\d{2})$/);
    if(!m||/^saldo do dia$/i.test(m[2].trim()))return;
    var date=parseDateToken(m[1]),value=parseAmountToken(m[4]);
    if(!date||!value)return;
    entries.push({date:date,description:m[2].replace(/\s+/g,' ').trim().slice(0,240),amount:Math.round((m[3]?-1:1)*value*100)/100,balance:null,bank_id:null});
  });
  return {entries:entries,final_balance:null,format:'pagbank-pdf'};
}
function isPagBankStatementText(text){
  var raw=String(text||'');
  return /extrato da conta/i.test(raw)&&/vendas - disponivel/i.test(raw)
    &&/\d{1,2}\/\d{1,2}\/\d{4}\s+.+\s+-?R\$\s*[\d.]+,\d{2}/.test(raw);
}
function edduStatementParse(text,filename){
  var raw=String(text||''),name=String(filename||'').toLowerCase();
  if(/\.ofx$/i.test(name)||/<OFX>|<STMTTRN>/i.test(raw))return parseOFX(raw);
  if(/\.csv$/i.test(name)||/^[^<\n]*(data|date)[^<\n]*(valor|amount)/i.test(raw.split(/\r?\n/)[0]||''))return parseCSV(raw);
  if(isNubankStatementText(raw))return parseNubankStatementText(raw);
  if(isPagBankStatementText(raw))return parsePagBankStatementText(raw);
  return parseStatementText(raw);
}
window.edduStatementParse=edduStatementParse;
function suggestClassification(account,entry){
  var d=normalizeDescription(entry.description);
  var others=ACCOUNTS.filter(function(a){return normalizeDescription(a)!==normalizeDescription(account);})
    .map(normalizeDescription);
  var mentionsOther=others.some(function(a){return d.includes(a);});
  if(/carlos eduardo braga|58 902 726|58902726|ed du terapia/.test(d)&&/(transferencia|pix|ted|doc|enviado|recebido|deposito)/.test(d))return 'transferencia';
  if(entry.amount<0&&/(picpay|nubank|pagbank) instituicao/.test(d))return 'despesa';
  if(mentionsOther&&/(transferencia|pix|ted|doc|enviado|recebido)/.test(d))return 'transferencia';
  if(/^vendas - disponivel/.test(d))return 'venda';
  if(normalizeDescription(account)==='pagbank'&&/^pix enviado/.test(d))return 'transferencia';
  if(/(tarifa|taxa|anuidade|iof|juros cobrados)/.test(d))return 'taxa';
  if(/(rendimento|juros recebidos|resgate|aplicacao)/.test(d)&&entry.amount>0)return 'rendimento';
  if(entry.amount>0)return 'venda';
  return 'despesa';
}
window.edduStatementSuggestClassification=suggestClassification;

/* ---------- API ---------- */
async function sessionHeaders(){
  var result=await window.EDDU_NEON_REFRESH_SESSION?.();
  var session=result?.session||result?.data?.session||result;
  var token=await window.EDDU_NEON_GET_ACCESS_TOKEN?.()||session?.token||session?.accessToken||session?.access_token||session?.session?.access_token||session?.data?.session?.access_token;
  if(!token)throw new Error('Sessão Neon não disponível. Entre novamente.');
  return {Authorization:'Bearer '+token};
}
async function api(path,method,body){
  var headers=await sessionHeaders();
  var res=await fetch(path,{method:method||'GET',credentials:'same-origin',cache:'no-store',
    headers:Object.assign({Accept:'application/json'},headers,body!==undefined?{'Content-Type':'application/json'}:{}),
    body:body!==undefined?JSON.stringify(body):undefined});
  var out=await res.json().catch(function(){return {};});
  if(!res.ok||out.ok===false)throw new Error(out.error||('Falha ao comunicar com o Neon ('+res.status+').'));
  return out;
}
async function load(refreshView){
  if(state.loading)return;
  state.loading=true;state.error='';
  try{
    var q='/api/bank-reconciliation?ref='+encodeURIComponent(state.reference)
      +(state.account!=='Todas'?'&account='+encodeURIComponent(state.account):'');
    var result=await api(q);
    state.history=result.history||null;
    state.loaded=true;
  }catch(error){
    state.error=String(error?.message||error);
  }finally{
    state.loading=false;
    if(refreshView!==false&&document.getElementById('shade')?.classList.contains('show')&&typeof window.render==='function')
      window.render('bankReconciliation');
  }
}
window.edduBankReload=load;

/* ---------- Leitura do arquivo no aparelho ---------- */
function isPdfFile(file){return !!file&&(file.type==='application/pdf'||/\.pdf$/i.test(file.name||''));}
function isTextFile(file){return !!file&&(/\.(ofx|csv|txt)$/i.test(file.name||'')||/^text\//.test(file.type||''));}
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
  if(isTextFile(file))return await file.text();
  if(isPdfFile(file)){
    var pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    var buf=await file.arrayBuffer();
    var options={data:buf};
    if(pdfPassword)options.password=pdfPassword; /* senha só neste aparelho, nunca salva/enviada */
    var pdf=await pdfjs.getDocument(options).promise;
    try{
      var out='';
      for(var p=1;p<=pdf.numPages;p++){
        var page=await pdf.getPage(p);
        var tc=await page.getTextContent();
        out+=pdfPageLines(tc.items)+'\n';
      }
      return out;
    }finally{try{await pdf.destroy();}catch(_){}}
  }
  var Tesseract=await import('https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.esm.min.mjs');
  var worker=await Tesseract.createWorker(['por','eng']);
  try{
    var result=await worker.recognize(file);
    return result&&result.data?result.data.text:'';
  }finally{try{await worker.terminate();}catch(_){}}
}
function readErrorMessage(error,hasPassword){
  var name=String((error&&error.name)||'');
  var message=String((error&&error.message)||error||'');
  if(name==='PasswordException'||/no password given|incorrect password|password required/i.test(message)){
    return hasPassword
      ?'A senha do PDF não foi aceita. Confira a senha do extrato e tente de novo. A senha fica só neste aparelho.'
      :'Este PDF está protegido por senha. Digite a senha no campo “Senha do PDF” e toque em “Ler extrato” de novo. A senha fica só neste aparelho.';
  }
  if(/failed to fetch|network|import|worker|cdn|load.*script/i.test(message))
    return 'Não consegui baixar o leitor neste aparelho. Verifique a internet e tente de novo — ou exporte o extrato em OFX/CSV no app do banco, que lê sem baixar nada.';
  return 'Não consegui ler este extrato. Exporte em OFX ou CSV no app do banco (é o formato mais confiável) ou envie um print nítido.';
}

/* ---------- Tela ---------- */
function monthLabel(key){
  var label=new Date(String(key||'')+'-15T12:00:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
  return label.charAt(0).toUpperCase()+label.slice(1);
}
function classificationOptions(selected){
  return CLASSIFICATIONS.map(function(c){
    return '<option value="'+c[0]+'"'+(c[0]===selected?' selected':'')+'>'+c[1]+'</option>';
  }).join('');
}
function stateTag(entry){
  if(entry.state==='conciliado')
    return '<span class="eddu-bank-tag ok">✓ Conciliado</span>'+(entry.matched?'<small>'+esc(entry.matched.description)+' · '+datePt(entry.matched.date)+'</small>':'');
  if(entry.state==='transferencia')
    return '<span class="eddu-bank-tag transfer">⇄ Transferência entre contas</span>';
  return '<span class="eddu-bank-tag pending">Sem correspondente no app — classifique</span>';
}
function reviewSection(){
  var review=state.review;
  if(!review)return '';
  var rows=review.entries;
  var sumIn=0,sumOut=0;
  rows.forEach(function(e){if(e.amount>0)sumIn=round2(sumIn+e.amount);else sumOut=round2(sumOut-e.amount);});
  return '<section class="eddu-bank-review"><b>Conferência do extrato — '+esc(review.account)+' · '+esc(review.filename)+'</b>'
    +'<p class="sub">Confira cada movimentação e a classificação. Nada vira histórico sem a sua confirmação; subir o mesmo período de novo não duplica.</p>'
    +'<div class="eddu-bank-summary"><span>'+rows.length+' movimentação(ões)</span><span>Entradas <b>'+money(sumIn)+'</b></span><span>Saídas <b>'+money(sumOut)+'</b></span>'
    +(review.final_balance!==null&&review.final_balance!==undefined?'<span>Saldo final do extrato <b>'+money(review.final_balance)+'</b></span>':'')+'</div>'
    +rows.map(function(e,i){
      return '<div class="card eddu-bank-review-row">'
        +'<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="edduBankInc'+i+'" checked> <b>'+(e.amount>0?'Entrada':'Saída')+'</b></label>'
        +'<label>Descrição<input id="edduBankDesc'+i+'" value="'+esc(e.description)+'" maxlength="240"></label>'
        +'<div class="grid2"><label>Data<input id="edduBankDate'+i+'" type="date" value="'+esc(e.date)+'"></label>'
        +'<label>Valor (R$) — negativo = saída<input id="edduBankAmt'+i+'" type="number" step="0.01" value="'+Number(e.amount).toFixed(2)+'"></label></div>'
        +'<label>Classificação<select id="edduBankClass'+i+'">'+classificationOptions(e.classification)+'</select></label>'
        +'</div>';
    }).join('')
    +'<div id="edduBankReviewError"></div>'
    +'<button class="btn primary full" onclick="edduBankConfirmImport()">✓ Confirmar e guardar no histórico</button>'
    +'<button class="btn full" onclick="edduBankCancelReview()">Cancelar esta leitura</button>'
    +'</section>';
}
function analysisSection(){
  var h=state.history;
  if(!h||!h.analysis)return '';
  var a=h.analysis;
  if(!a.total_entries)
    return '<section class="eddu-bank-analysis"><b>📊 Histórico</b><div class="eddu-bank-empty">Nenhum extrato guardado ainda. Exporte o extrato no app do Nubank ou do PagBank (OFX ou CSV), suba aqui em cima e confirme — o histórico do salão começa a se formar e fica acumulado mês a mês.</div></section>';
  var change=a.net_change>0?'▲ '+money(a.net_change):a.net_change<0?'▼ '+money(-a.net_change):'igual';
  return '<section class="eddu-bank-analysis"><b>📊 Análise — '+esc(monthLabel(a.month))+(state.account!=='Todas'?' · '+esc(state.account):' · todas as contas')+'</b>'
    +'<div class="eddu-bank-grid">'
    +'<div><small>Entradas do mês</small><b>'+money(a.current.in)+'</b><span>sem transferências entre contas</span></div>'
    +'<div><small>Saídas do mês</small><b>'+money(a.current.out)+'</b><span>'+a.current.count+' movimentação(ões)</span></div>'
    +'<div><small>Resultado do mês</small><b>'+money(a.current.net)+'</b><span>'+esc(change)+' vs. '+esc(monthLabel(a.previous_month).toLowerCase())+'</span></div>'
    +'<div><small>Mês anterior</small><b>'+money(a.previous.net)+'</b><span>entrou '+money(a.previous.in)+' · saiu '+money(a.previous.out)+'</span></div>'
    +'</div>'
    +'<h3>Por conta</h3>'
    +a.by_account.map(function(x){
      return '<div class="eddu-bank-row"><span>'+esc(x.account)+(x.last_balance!==null?' · saldo '+money(x.last_balance)+' em '+datePt(x.last_balance_date):' · sem saldo registrado')+'</span><b>'+signedMoney(x.net)+'</b></div>';
    }).join('')
    +(a.top_expenses.length?'<h3>Maiores saídas do mês</h3>'+a.top_expenses.map(function(x){
      return '<div class="eddu-bank-row"><span>'+datePt(x.date)+' · '+esc(x.description)+' ('+esc(x.account)+')</span><b>'+money(x.amount)+'</b></div>';
    }).join(''):'')
    +(a.by_classification.length?'<h3>Por classificação</h3>'+a.by_classification.map(function(x){
      return '<div class="eddu-bank-row"><span>'+esc(x.label)+' · '+x.count+'</span><b>'+signedMoney(x.total)+'</b></div>';
    }).join(''):'')
    +'</section>';
}
function historySection(){
  var h=state.history;
  if(state.error)return '<div class="eddu-bank-error">'+esc(state.error)+'</div>';
  if(!h)return '<div class="eddu-bank-empty">'+(state.loading?'Carregando o histórico do Neon…':'Histórico ainda não carregado.')+'</div>';
  var month=state.reference.slice(0,7);
  var monthEntries=h.entries.filter(function(e){return String(e.date).slice(0,7)===month;});
  /* Contadores do MESMO recorte da lista (mês), nunca globais. */
  var counts=h.counts_month||monthEntries.reduce(function(acc,e){acc[e.state]=(acc[e.state]||0)+1;return acc;},
    {conciliado:0,sem_correspondente:0,transferencia:0});
  var html='<section class="eddu-bank-history"><b>Histórico — '+esc(monthLabel(month))+'</b>'
    +(h.truncated?'<div class="eddu-bank-error">⚠ Histórico recortado: mostrando as 5.000 movimentações mais recentes. Meses antigos podem estar fora desta lista.</div>':'')
    +'<div class="eddu-bank-summary"><span>✓ Conciliadas <b>'+(counts.conciliado||0)+'</b></span>'
    +'<span>Sem correspondente <b>'+(counts.sem_correspondente||0)+'</b></span>'
    +'<span>⇄ Transferências <b>'+(counts.transferencia||0)+'</b></span></div>';
  if(!monthEntries.length){
    html+='<div class="eddu-bank-empty">Nenhuma movimentação guardada neste mês'+(state.account!=='Todas'?' na conta '+esc(state.account):'')+'. Suba o extrato do período aqui em cima.</div>';
  }else{
    var lastDay='';
    monthEntries.forEach(function(e){
      if(e.date!==lastDay){lastDay=e.date;html+='<h3>'+datePt(e.date)+'</h3>';}
      html+='<article class="eddu-bank-entry"><div class="eddu-bank-entry-main">'
        +'<b>'+esc(e.description)+'</b>'
        +'<small>'+esc(e.account)+(e.balance!==null&&e.balance!==undefined?' · saldo '+money(e.balance):'')+'</small>'
        +stateTag(e)
        +'</div><div class="eddu-bank-entry-side"><strong class="'+(e.amount>0?'in':'out')+'">'+signedMoney(e.amount)+'</strong>'
        +'<select aria-label="Classificação" onchange="edduBankClassify(\''+esc(e.id)+'\',this.value)">'+classificationOptions(e.classification)+'</select>'
        +'</div></article>';
    });
  }
  var unmatched=(h.unmatched_app||[]).filter(function(r){return String(r.date).slice(0,7)===month;});
  html+='<h3>No app, sem correspondente no extrato</h3>';
  if(!unmatched.length){
    html+='<div class="eddu-bank-empty">Nada pendente neste mês: todo pagamento e conta paga do app encontrou o extrato (ou ainda não há registros).</div>';
  }else{
    html+='<p class="sub">Divergência registrada: estes registros existem no app e não apareceram no extrato subido. Confira se o extrato cobre o período ou se o dinheiro caiu em outra conta.</p>'
      +unmatched.map(function(r){
        return '<div class="eddu-bank-row warn"><span>'+datePt(r.date)+' · '+esc(r.description)+'</span><b>'+money(r.amount)+'</b></div>';
      }).join('');
  }
  return html+'</section>';
}
/* ---------- Importação histórica: o sistema confere sozinho ---------- */
function historicalSection(){
  var h=state.historical;
  var html='<section class="eddu-bank-upload"><b>🗂 Importação histórica — últimos 6 meses</b>'
    +'<p class="sub">Selecione de uma vez os extratos dos últimos ~6 meses e as faturas de cartão dos últimos ~3 meses. O sistema lê, confere soma, duplicidades, transferências e fatura paga sozinho — você só dá o sim final nos totais. Exceção real é o único chamado.</p>'
    +'<label>Extratos e faturas (vários arquivos)<input id="edduHistFiles" type="file" multiple accept=".ofx,.csv,.txt,application/pdf,image/*"></label>'
    +'<label for="edduHistPdfPassword">Senha do PDF (só se algum arquivo pedir)</label>'
    +'<input id="edduHistPdfPassword" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Digite a senha do PDF">'
    +'<button class="btn primary full" id="edduHistStart" onclick="edduHistStart()">🔎 Ler e conferir tudo</button>'
    +'<div id="edduHistStatus" class="sub" role="status"></div>';
  if(h){
    html+='<div class="'+(h.checked?'eddu-bank-empty':'eddu-bank-error')+'"><b>'+esc(h.seal)+'</b></div>'
      +'<div class="eddu-bank-summary"><span>Período <b>'+(h.period?datePt(h.period.from)+' a '+datePt(h.period.to):'—')+'</b></span>'
      +'<span>'+h.unique+' movimentação(ões) únicas</span>'
      +'<span>Já guardadas <b>'+(h.already_stored||0)+'</b></span>'
      +'<span>Novas <b>'+(h.new_entries||0)+'</b></span></div>'
      +'<div class="eddu-bank-grid">'
      +'<div><small>Vendas do período</small><b>'+money(h.totals.sales)+'</b><span>'+h.totals.sales_count+' recebimento(s)</span></div>'
      +'<div><small>Entrou / saiu</small><b>'+money(h.totals.in)+' / '+money(h.totals.out)+'</b><span>sem transferências e sem fatura paga duplicada</span></div>'
      +'<div><small>Resultado</small><b>'+money(h.totals.net)+'</b><span>faturas pagas casadas: '+h.totals.invoice_payments_matched+' ('+money(h.totals.invoice_payments_total)+')</span></div>'
      +'<div><small>Duplicidades evitadas</small><b>'+((h.duplicates_in_files||0)+(h.already_stored||0))+'</b><span>períodos sobrepostos não duplicam</span></div>'
      +'</div>'
      +(h.by_scope?'<h3>Despesas: salão × pessoal</h3>'+Object.keys(h.by_scope).map(function(k){
        return '<div class="eddu-bank-row"><span>'+esc((h.scope_labels||{})[k]||k)+'</span><b>'+money(h.by_scope[k])+'</b></div>';
      }).join('')+(h.by_expense_category?Object.keys(h.by_expense_category).sort(function(a,b){return h.by_expense_category[b]-h.by_expense_category[a];}).slice(0,12).map(function(k){
        return '<div class="eddu-bank-row"><span>'+esc(k)+'</span><b>'+money(h.by_expense_category[k])+'</b></div>';
      }).join(''):''):'')
      +(h.by_month&&h.by_month.length?'<h3>Mês a mês</h3>'+h.by_month.map(function(m){
        return '<div class="eddu-bank-row"><span>'+esc(monthLabel(m.month))+' · vendas '+money(m.sales)+'</span><b>'+signedMoney(m.net)+'</b></div>';
      }).join(''):'')
      +(h.exceptions&&h.exceptions.length?'<h3>⚠ Só isto precisa da sua decisão</h3>'+h.exceptions.map(function(e){
        return '<div class="eddu-bank-row warn"><span>'+esc(e.message)+'</span></div>';
      }).join(''):'')
       +fixedBillsSection(h)
      +(state.histError?'<div class="eddu-bank-error" role="alert"><b>Não guardou:</b> '+esc(state.histError)+'</div>':'')
      +(state.histResult?'<div class="eddu-bank-empty" role="status"><b>✓ '+esc(state.histResult)+'</b></div>':'')
      +'<div id="edduHistError"></div>'
      +'<button class="btn primary full" onclick="edduHistConfirm()">✓ Sim, guardar o histórico conferido</button>'
      +(h.period?'<button class="btn full" onclick="edduHistCommand()">🧾 Gerar comanda histórica única ('+money(h.totals.sales)+')</button>'
        +'<p class="sub">Uma comanda só, marcada histórica/consolidada, com o total das vendas do período para o caixa bater. Comandas de verdade, cliente a cliente, a partir de 2027.</p>':'');
  }
  return html+'</section>';
}

function fixedBillsSection(h){
  var bills=(h&&h.fixed_bills)||[];
  if(!bills.length)return '';
  return '<h3>📌 Contas fixas detectadas — confirme/ajuste</h3>'
   +'<p class="sub">O sistema achou estas contas recorrentes nos seus arquivos. Nada é cadastrado sem o seu sim — marque só as que são fixas de verdade (nascem desmarcadas). Conta única de casa + salão: informe o % do salão (sem chutar proporção).</p>'
   +bills.map(function(b,i){
     return '<div class="eddu-bank-row"><span><label><input type="checkbox" id="edduFixedInc'+i+'"> <b>'+esc(b.name)+'</b></label>'
      +'<br><small>'+b.months_seen+' mês(es) visto(s) · histórico: '
      +(b.history||[]).map(function(x){return esc(x.month)+' '+money(x.total)+(x.note?' ('+esc(x.note)+')':'');}).join(' · ')
      +'</small></span><span><label>Valor esperado<input id="edduFixedAmt'+i+'" type="number" step="0.01" min="0" value="'+Number(b.expected_amount||0).toFixed(2)+'"></label>'
      +'<label>Vence dia<input id="edduFixedDay'+i+'" type="number" min="1" max="28" value="'+(b.due_day||10)+'"></label>'
      +(b.shared?'<label>% do salão<input id="edduFixedShare'+i+'" type="number" min="0" max="100" placeholder="ex.: 50"></label>':'')
      +'</span></div>';
   }).join('')
   +'<button class="btn full" onclick="edduFixedBillsConfirm()">📌 Cadastrar contas fixas confirmadas</button>'
   +(state.fixedError?'<div class="eddu-bank-error" role="alert"><b>Não cadastrou:</b> '+esc(state.fixedError)+'</div>':'')
   +(state.fixedResult?'<div class="eddu-bank-empty" role="status"><b>✓ '+esc(state.fixedResult)+'</b></div>':'')
   +'<div id="edduFixedStatus" class="sub" role="status"></div>';
}
window.edduFixedBillsConfirm=async function(){
  var bills=((state.historical||{}).fixed_bills)||[];var chosen=[];
  for(var i=0;i<bills.length;i++){
    if(!($('edduFixedInc'+i)||{}).checked)continue;
    var shareEl=$('edduFixedShare'+i);
    chosen.push(Object.assign({},bills[i],{
      expected_amount:Number(($('edduFixedAmt'+i)||{}).value),
      due_day:Number(($('edduFixedDay'+i)||{}).value),
      salon_share_pct:shareEl&&shareEl.value!==''?Number(shareEl.value):null}));
  }
  if(!chosen.length){toast('Selecione ao menos uma conta fixa.');return;}
  try{
    var res=await api('/api/bank-reconciliation','POST',{action:'fixed_bills_confirm',confirm:true,bills:chosen});
    var msg='Contas fixas cadastradas: '+res.fixed_bills.created.length+' nova(s), '+res.fixed_bills.existing.length+' já existia(m) — sem duplicar. Alertas de vencimento/variação na central.';
    state.fixedResult=msg;state.fixedError='';toast(msg);
    if(typeof window.render==='function')window.render('bankReconciliation');
  }catch(error){
    state.fixedError=String(error?.message||error);state.fixedResult='';
    toast('Não foi possível cadastrar: '+state.fixedError);
    if(typeof window.render==='function')window.render('bankReconciliation');
  }
};

function guessAccount(filename,text){
  var hay=normalizeDescription(filename+' '+String(text||'').slice(0,2000));
  if(hay.includes('pagbank'))return 'PagBank';
  if(hay.includes('picpay'))return 'PicPay';
  return 'Nubank';
}
/* Documento de FATURA nunca é extrato: item de fatura é compra no
   cartão, jamais venda/recebimento. Defeito 21/12/2026: fatura lida
   pelo parser genérico de extrato transformou compras positivas em
   vendas (R$ 93.756,02 -> R$ 167.944,75) e datas antigas de parcela
   recuaram o período. Fatura só entra como {card_name,total,due_at}
   para casar com o pagamento no extrato. */
function isInvoiceDocument(filename,text){
  var raw=String(text||''),name=String(filename||'').toLowerCase();
  if(/\.ofx$/i.test(name)||/<OFX>|<STMTTRN>/i.test(raw))return false;
  if(isNubankStatementText(raw)||isPagBankStatementText(raw))return false;
  if(/extrato da conta|movimenta[cç][oõ]es/i.test(raw)&&/total de entradas|saldo final do per[ií]odo/i.test(raw))return false;
  var fatura=/fatura/i.test(name)||/fatura/i.test(raw.slice(0,3000));
  var sinais=/(vencimento|total da fatura|total desta fatura|valor total da fatura|total a pagar|pagamento m[ií]nimo|limite de cr[eé]dito|cart[aã]o de cr[eé]dito|melhor dia de compra|fechamento da fatura)/i.test(raw);
  return fatura&&sinais;
}
window.edduIsInvoiceDocument=isInvoiceDocument;
function invoiceFromText(filename,text){
  if(!isInvoiceDocument(filename,text))return null;
  /* Leitor de fatura já provado nos layouts reais (Nubank, PicPay,
     Sicredi, Digio...): total/vencimento certos, itens NÃO viram
     movimentação aqui. */
  if(typeof window.edduInvoiceOcrParse==='function'){
    try{
      var parsed=window.edduInvoiceOcrParse(text,filename);
      if(parsed&&parsed.total>0&&parsed.due_at)
        return {card_name:parsed.card_name||guessAccount(filename,text),total:parsed.total,due_at:parsed.due_at};
    }catch(_){}
  }
  var raw=String(text||'');
  var totalMatch=raw.match(/(?:total da fatura|valor total|total a pagar)[^\d]{0,40}([\d.]+,\d{2})/i);
  var dueMatch=raw.match(/(?:vencimento|vence em)[^\d]{0,30}(\d{1,2}\/\d{1,2}\/\d{4})/i);
  if(!totalMatch||!dueMatch)return null;
  var card=/picpay/i.test(filename+raw)?'PicPay':/pagbank/i.test(filename+raw)?'PagBank':/nubank/i.test(filename+raw)?'Nubank':'Cartão';
  return {card_name:card,total:parseAmountToken(totalMatch[1]),due_at:parseDateToken(dueMatch[1])};
}
window.edduHistStart=async function(){
  var input=$('edduHistFiles');
  var files=input&&input.files?Array.from(input.files):[];
  var status=function(t){var el=$('edduHistStatus');if(el)el.textContent=t||'';};
  if(!files.length){toast('Selecione os extratos e faturas do período.');return;}
  var passwordEl=$('edduHistPdfPassword');
  var pdfPassword=passwordEl?String(passwordEl.value||''):'';
  var btn=$('edduHistStart');if(btn)btn.disabled=true;
  try{
    var payloadFiles=[],invoices=[],unread=[];
    for(var i=0;i<files.length;i++){
      status('Lendo e conferindo '+(i+1)+' de '+files.length+': '+files[i].name);
      var text=await extractText(files[i],isPdfFile(files[i])?pdfPassword:'');
      if(isInvoiceDocument(files[i].name,text)){
        var invoice=invoiceFromText(files[i].name,text);
        if(invoice&&invoice.total&&invoice.due_at){
          var ikey=invoice.card_name+'|'+invoice.due_at+'|'+invoice.total;
          if(!invoices.some(function(x){return x.card_name+'|'+x.due_at+'|'+x.total===ikey;}))invoices.push(invoice);
        }else unread.push(files[i].name);
        continue;
      }
      var parsed=edduStatementParse(text,files[i].name);
      if(parsed.entries.length){
        var account=guessAccount(files[i].name,text);
        payloadFiles.push({account:account,filename:files[i].name,kind:'statement',entries:parsed.entries.map(function(e){
          return Object.assign({},e,{classification:suggestClassification(account,e)});
        })});
      }else unread.push(files[i].name);
    }
    if(!payloadFiles.length)throw new Error('Nenhum extrato legível nos arquivos. Exporte em OFX/CSV ou PDF do banco.');
    state.historicalFiles={files:payloadFiles,invoices:invoices,unread:unread};
    var res=await api('/api/bank-reconciliation','POST',Object.assign({action:'historical_preview'},state.historicalFiles));
    state.historical=res.historical;
    if(typeof window.render==='function')window.render('bankReconciliation');
    toast(unread.length?'Conferido. Não consegui ler: '+unread.join(', '):'Histórico conferido pelo sistema. Confira os totais e dê o sim.');
  }catch(error){
    status(String(error?.message||error));
    toast(String(error?.message||error));
  }finally{
    pdfPassword='';if(passwordEl)passwordEl.value='';
    if(btn)btn.disabled=false;
  }
};
window.edduHistConfirm=async function(){
  if(!state.historicalFiles){toast('Leia e confira os arquivos primeiro.');return;}
  try{
    var res=await api('/api/bank-reconciliation','POST',Object.assign({action:'historical_import',confirm:true},state.historicalFiles));
    state.historical=res.historical;
    state.histResult='Histórico guardado no banco: '+res.historical.inserted+' nova(s), '+res.historical.duplicates+' duplicidade(s) evitada(s). Recarregue a página: continua aqui.';
    state.histError='';state.loaded=false;
    toast(state.histResult);
    await load(true);
  }catch(error){
    state.histError=String(error?.message||error);state.histResult='';
    toast('Não foi possível guardar o histórico: '+state.histError);
    if(typeof window.render==='function')window.render('bankReconciliation');
  }
};
window.edduHistCommand=async function(){
  var h=state.historical;
  if(!h||!h.period){toast('Confira o histórico primeiro.');return;}
  try{
    var res=await api('/api/bank-reconciliation','POST',Object.assign({
      action:'historical_command',confirm:true,from:h.period.from,to:h.period.to
    },state.historicalFiles||{}));
    var c=res.historical_command;
    state.histResult=c.duplicate
      ?'Comanda histórica deste período já existia ('+money(c.total)+') — não duplicou.'
      :'Comanda histórica única gerada e guardada: '+money(c.total)+' de '+c.count+' recebimento(s). Caixa batendo.';
    state.histError='';toast(state.histResult);
    state.loaded=false;await load(true);
  }catch(error){
    state.histError=String(error?.message||error);state.histResult='';
    toast(state.histError);
    if(typeof window.render==='function')window.render('bankReconciliation');
  }
};
function bankView(){
  if(!state.loaded&&!state.loading)setTimeout(function(){load(true);},0);
  return '<div class="eddu-bank"><header><h2>🏦 Conciliação bancária e histórico</h2>'
    +'<p>Extrato das contas do salão guardado no Neon, mês a mês, casado com comandas e contas pagas.</p></header>'
    +'<section class="eddu-bank-upload"><b>Subir extrato</b>'
    +'<p class="sub">No app do banco, exporte o extrato em <b>OFX</b> ou <b>CSV</b> (mais confiável) — PDF ou foto também lê. A leitura é feita neste aparelho e nada vira histórico sem a sua confirmação.</p>'
    +'<label>Conta<select id="edduBankAccount">'+ACCOUNTS.map(function(a){return '<option'+(state.account===a?' selected':'')+'>'+a+'</option>';}).join('')+'</select></label>'
    +'<label>Arquivo do extrato<input id="edduBankFile" type="file" accept=".ofx,.csv,.txt,application/pdf,image/*"></label>'
    +'<label for="edduBankPdfPassword">Senha do PDF (só se o extrato pedir)</label>'
    +'<input id="edduBankPdfPassword" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Digite a senha do PDF">'
    +'<p class="sub">A senha fica só neste aparelho: não é salva nem enviada. Para OFX/CSV/foto, deixe vazio.</p>'
    +'<button class="btn primary full" id="edduBankStart" onclick="edduBankStart()">🔎 Ler extrato</button>'
    +'<div id="edduBankStatus" class="sub" role="status"></div>'
    +'</section>'
    +reviewSection()
    +historicalSection()
    +'<section class="eddu-bank-controls"><b>Consultar histórico</b>'
    +'<div class="eddu-bank-segments">'+['Todas'].concat(ACCOUNTS).map(function(a){
      return '<button type="button" class="'+(state.account===a?'active':'')+'" onclick="edduBankSetAccount(\''+a+'\')">'+a+'</button>';
    }).join('')+'</div>'
    +'<label>Mês de referência<input type="date" id="edduBankReference" value="'+esc(state.reference)+'" onchange="edduBankSetReference(this.value)"></label>'
    +'</section>'
    +analysisSection()
    +historySection()
    +'<button class="btn full" onclick="openSheet(\'finance\')">← Financeiro</button>'
    +'</div>';
}
if(window.views)window.views.bankReconciliation=bankView;

/* Botão dourado no Financeiro (mesmo padrão de Contas a Pagar). */
function enhanceFinance(){
  if(!window.views||typeof window.views.finance!=='function'||window.views.finance.__edduBank)return;
  var original=window.views.finance;
  var enhanced=function(){
    var html=String(original.apply(this,arguments));
    if(html.indexOf('bankReconciliation')>=0)return html;
    var button='<button class="eddu-pay-add eddu-pay-invoice" type="button" style="margin:12px 0" onclick="openSheet(\'bankReconciliation\')">🏦 CONCILIAÇÃO BANCÁRIA E HISTÓRICO</button>';
    if(html.indexOf('<div class="metric-grid">')>=0)
      return html.replace('<div class="metric-grid">',button+'<div class="metric-grid">');
    return button+html;
  };
  enhanced.__edduBank=true;
  window.views.finance=enhanced;
}
enhanceFinance();

window.edduBankSetAccount=function(account){
  state.account=account;state.loaded=false;
  load(true);
};
window.edduBankSetReference=function(value){
  state.reference=value||new Date().toISOString().slice(0,10);state.loaded=false;
  load(true);
};
window.edduBankCancelReview=function(){
  state.review=null;
  if(typeof window.render==='function')window.render('bankReconciliation');
};
window.edduBankStart=async function(){
  var input=$('edduBankFile');
  var file=input&&input.files?input.files[0]:null;
  var status=function(t){var el=$('edduBankStatus');if(el)el.textContent=t||'';};
  if(!file){toast('Selecione o arquivo do extrato primeiro (OFX, CSV, PDF ou foto).');return;}
  var account=String(($('edduBankAccount')||{}).value||'Nubank');
  var passwordEl=$('edduBankPdfPassword');
  var pdfPassword=isPdfFile(file)&&passwordEl?String(passwordEl.value||''):'';
  var hasPassword=pdfPassword.length>0;
  var startBtn=$('edduBankStart');
  if(startBtn)startBtn.disabled=true;
  status('Lendo o extrato no aparelho…');
  try{
    var text=await extractText(file,pdfPassword);
    if(!text||!text.trim())throw new Error('SEM_TEXTO');
    var parsed=edduStatementParse(text,file.name);
    if(!parsed.entries.length){
      status('Não encontrei movimentações neste arquivo. Exporte o extrato em OFX ou CSV no app do banco e tente de novo.');
      toast('Nenhuma movimentação encontrada neste extrato.');
      return;
    }
    state.review={
      account:account,filename:file.name,final_balance:parsed.final_balance,
      entries:parsed.entries.map(function(e){
        return Object.assign({},e,{classification:suggestClassification(account,e)});
      })
    };
    if(typeof window.render==='function')window.render('bankReconciliation');
    toast('Extrato lido: '+parsed.entries.length+' movimentação(ões). Confira e confirme para guardar no histórico.');
  }catch(error){
    var message=readErrorMessage(error,hasPassword);
    status(message);
    toast(message);
    if(/senha do PDF/i.test(message)&&passwordEl)passwordEl.focus();
  }finally{
    pdfPassword='';
    if(passwordEl)passwordEl.value='';
    if(startBtn)startBtn.disabled=false;
  }
};
window.edduBankConfirmImport=async function(){
  var review=state.review;
  var errBox=$('edduBankReviewError');
  var fail=function(msg){
    if(errBox)errBox.innerHTML='<div class="card" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">'+esc(msg)+'</div>';
    toast(msg);
  };
  if(!review){fail('Leia o extrato primeiro.');return;}
  var chosen=[];
  for(var i=0;i<review.entries.length;i++){
    if(!($('edduBankInc'+i)||{}).checked)continue;
    var description=String(($('edduBankDesc'+i)||{}).value||'').trim();
    var date=String(($('edduBankDate'+i)||{}).value||'').slice(0,10);
    var amount=Number(($('edduBankAmt'+i)||{}).value);
    if(!description){fail('Preencha a descrição da movimentação '+(i+1)+'.');return;}
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){fail('Confira a data de "'+description+'".');return;}
    if(!amount||!Number.isFinite(amount)){fail('Confira o valor de "'+description+'" (negativo = saída).');return;}
    chosen.push({
      date:date,description:description,amount:round2(amount),
      balance:review.entries[i].balance,bank_id:review.entries[i].bank_id,
      classification:String(($('edduBankClass'+i)||{}).value||'outro')
    });
  }
  if(!chosen.length){fail('Marque ao menos uma movimentação para guardar.');return;}
  try{
    var res=await api('/api/bank-reconciliation','POST',{
      action:'import',account:review.account,filename:review.filename,entries:chosen
    });
    var imp=res.import||{};
    var done='Extrato guardado no histórico ('+review.account+'): '+imp.inserted+' movimentação(ões) nova(s)'
      +(imp.duplicates?', '+imp.duplicates+' já existia(m) e não duplicou':'')+'.';
    state.review=null;
    state.account=review.account;
    state.loaded=false;
    toast(done);
    await load(true);
  }catch(error){
    fail('Não foi possível guardar o extrato: '+String(error?.message||error));
  }
};
window.edduBankClassify=async function(id,classification){
  try{
    await api('/api/bank-reconciliation','POST',{action:'classify',id:id,classification:classification});
    toast('Classificação guardada no Neon.');
    state.loaded=false;
    await load(true);
  }catch(error){
    toast('Não foi possível classificar: '+String(error?.message||error));
    state.loaded=false;
    await load(true);
  }
};

var style=document.createElement('style');style.id='eddu-bank-runtime-style';style.textContent=
  '.eddu-bank{display:grid;gap:13px;padding:2px 0 18px;color:var(--text,#29202f)}'+
  '.eddu-bank header h2{margin:2px 0 4px;color:#64229c;font-size:24px}.eddu-bank header p{margin:0;color:#766d7c;font-size:13px}'+
  '.eddu-bank-upload,.eddu-bank-controls,.eddu-bank-analysis,.eddu-bank-history,.eddu-bank-review{border:1px solid #e3c878;border-radius:15px;padding:13px;display:grid;gap:9px;background:linear-gradient(180deg,#fffaf0,#fff)}'+
  '.eddu-bank-upload>b,.eddu-bank-controls>b,.eddu-bank-analysis>b,.eddu-bank-history>b,.eddu-bank-review>b{color:#8a6d1b;font-size:15px}'+
  '.eddu-bank label{display:grid;gap:5px;font-size:12px;font-weight:700;color:#625969}'+
  '.eddu-bank input,.eddu-bank select{width:100%;min-width:0;border:1px solid #dcd5df;border-radius:10px;padding:11px;background:#fff;color:#26202a}'+
  '.eddu-bank-segments{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}'+
  '.eddu-bank-segments button{border:1px solid #e0d5e5;background:#f7f4f8;border-radius:9px;padding:10px 4px;font-weight:700;font-size:12px}'+
  '.eddu-bank-segments button.active{background:linear-gradient(90deg,#b8860b,#d4af37);color:#2c2103;border-color:#b8860b}'+
  '.eddu-bank-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}'+
  '.eddu-bank-grid>div{background:#f7ecd2;border-radius:11px;padding:11px;display:grid;gap:4px;min-width:0}'+
  '.eddu-bank-grid small{font-size:11px;font-weight:700;color:#7a6420}.eddu-bank-grid b{font-size:17px;color:#64229c}.eddu-bank-grid span{font-size:10px;color:#77694a}'+
  '.eddu-bank h3{margin:6px 0 0;font-size:12px;color:#64229c;text-transform:uppercase;letter-spacing:.04em}'+
  '.eddu-bank-row{display:flex;justify-content:space-between;gap:8px;font-size:12px;padding:5px 2px;border-bottom:1px dashed #eadfc4}'+
  '.eddu-bank-row b{color:#4c3a12;white-space:nowrap}.eddu-bank-row.warn{background:#fff8e6;border-radius:8px;padding:7px}'+
  '.eddu-bank-summary{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:#625969}'+
  '.eddu-bank-entry{display:flex;gap:8px;align-items:flex-start;border:1px solid #e4dce8;border-radius:12px;padding:10px;background:#fff}'+
  '.eddu-bank-entry-main{flex:1;min-width:0;display:grid;gap:3px}.eddu-bank-entry-main b{font-size:13px}'+
  '.eddu-bank-entry-main small{color:#746b7a;font-size:11px}'+
  '.eddu-bank-entry-side{display:grid;gap:6px;justify-items:end}.eddu-bank-entry-side strong{white-space:nowrap}'+
  '.eddu-bank-entry-side strong.in{color:#28743c}.eddu-bank-entry-side strong.out{color:#b94332}'+
  '.eddu-bank-entry-side select{padding:6px;font-size:11px;width:auto}'+
  '.eddu-bank-tag{display:inline-flex;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:800;width:fit-content}'+
  '.eddu-bank-tag.ok{background:#dff2e3;color:#236c39}.eddu-bank-tag.pending{background:#fff2cf;color:#8b5b00}'+
  '.eddu-bank-tag.transfer{background:#e8f0ff;color:#2d548e}'+
  '.eddu-bank-empty{border-radius:10px;background:#f7f4f8;padding:12px;color:#786f7d;font-size:12px}'+
  '.eddu-bank-error{background:#fff0ed;color:#a32f2f;padding:10px;border-radius:10px;font-size:12px}'+
  '.eddu-bank-review-row{display:grid;gap:8px;margin:0}'+
  '@media(max-width:430px){.eddu-bank-entry{flex-direction:column}.eddu-bank-entry-side{justify-items:start}}';
if(!document.getElementById(style.id))document.head.appendChild(style);
})();
