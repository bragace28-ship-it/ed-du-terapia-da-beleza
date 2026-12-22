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
   nunca vai para API/log e o campo é limpo ao fim de cada tentativa.
   Ampliação 15/12/2026 (fatura de outros bancos): parsers tolerantes
   para os layouts comuns de Nubank, Itaú, Bradesco, Santander, Banco
   do Brasil, C6 e PagBank (mantendo Inter e os demais já reconhecidos):
   detecta o banco/layout e mostra na revisão — se não reconhecer, diz
   "layout não reconhecido, confira com atenção", nunca finge. Seção de
   lançamentos de cada layout (lançamentos atuais, transações, compras
   e saques, detalhamento, movimentação…), lançamentos futuros/próximas
   faturas fora, compra positiva, negativo só com marcador explícito de
   crédito, parcela nos formatos de cada banco ("Parcela 3 de 10",
   "PARC 03/10", "3/10", "3x"), total/vencimento/final do cartão e
   linhas quebradas em duas (estabelecimento numa, valor na outra)
   juntadas com cautela. Sem exemplo real de cada banco, o layout é
   coberto por fixture sintética e a soma×total continua travando a
   confirmação quando não fecha — nada é inventado para fechar. */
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
/* Correção 14/12/2026 (fatura real Inter): texto legal, resumo e oferta
   de parcelamento NÃO são compra. No teste real, trechos como "área do
   Cartão . por atraso máx" (R$ 1.926,49), "ativar o débito automático…"
   (R$ 1.116,04) e "Total de compras feitas no cartão" (R$ 1.079,50)
   viraram lançamentos porque qualquer linha com valor entrava. Agora:
   linha de aviso/resumo é ignorada, fragmento sem estabelecimento não
   vira compra solta, linha idêntica não duplica e, quando a fatura tem
   seção de lançamentos, só ela é lida como compra. */
var SKIP_LINE=/\b(subtotal|pagamento m[ií]nimo|valor m[ií]nimo|saldo anterior|saldo atual|saldo dispon[ií]vel|saldo devedor|saldo financiado|juros|multa|\biof\b|anuidade|fatura anterior|encargos|limite|dispon[ií]vel para saque|\bcet\b|fatura fechada|fechamento da fatura|melhor dia de compra|data de corte|taxa de juros|juros de mora|por atraso|em caso de atraso|d[eé]bito autom[aá]tico|[aá]rea do cart[aã]o|abaixo do m[ií]nimo|acima do m[ií]nimo|total de compras|total de lan[cç]amentos|total de encargos|total de pagamentos|total de cr[eé]ditos|pagamentos efetuados|parcelamento da fatura|financiamento da fatura|parcele|entrada de|op[cç][oõ]es de pagamento|como pagar|c[oó]digo de barras|linha digit[aá]vel|autentica[cç][aã]o|ouvidoria|central de atendimento|\bsac\b|procon|rotativo|cr[eé]dito rotativo|valor dispon[ií]vel|cr[eé]dito dispon[ií]vel|utilizado do limite|vencimento da fatura|data de vencimento|lan[cç]amentos futuros|pr[oó]ximas faturas|resumo da fatura|demonstrativo de encargos)\b/i;
/* Seções de lançamentos dos layouts comuns (15/12/2026): Itaú usa
   "Lançamentos atuais", Nubank/C6/PagBank "Transações", Santander
   "Detalhamento da fatura"/"Compras e saques", BB "Movimentação",
   Bradesco/Inter "Lançamentos". Cabeçalho pode trazer o final do
   cartão e até o subtotal — continua sendo cabeçalho, não compra. */
var SECTION_START=/^(lan[cç]amentos(?!\s+futuros)(\s+atuais|\s+do m[eê]s|\s+nacionais|\s+internacionais|\s+no cart[aã]o|\s+do cart[aã]o|\s*:\s*compras.*)?|transa[cç][oõ]es(?!\s+futuras)(\s+do m[eê]s|\s+da fatura|\s+nacionais|\s+internacionais|\s+de\b[^|]*)?|tarifas|opera[cç][oõ]es de cr[eé]dito( contratados)?|compras e saques|compras nacionais|compras internacionais|compras do m[eê]s|compras realizadas|detalhamento(\s+da fatura|\s+das compras|\s+dos lan[cç]amentos)?|demonstrativo\b[^|]*|extrato(\s+de compras|\s+do cart[aã]o|\s+da fatura)?|movimenta[cç][aã]o(\s+do cart[aã]o|\s+da fatura)?|movimenta[cç][oõ]es|despesas do m[eê]s|hist[oó]rico(\s+de compras|\s+de transa[cç][oõ]es|\s+de lan[cç]amentos)?)\b/i;
/* Fim da seção: resumo/encargos/limites e, crucial, lançamentos
   FUTUROS/próximas faturas (Itaú e outros listam as parcelas a vencer
   depois das atuais) — parcela futura não é compra deste mês. */
var SECTION_END=/^(resumo|informa[cç][oõ]es|encargos|taxas e encargos|demonstrativo de encargos|limites?(\s+de cr[eé]dito)?|como pagar|op[cç][oõ]es de pagamento|op[cç][oõ]es de parcelamento|parcelamento(\s+da fatura)?|financiamento(\s+da fatura)?|cr[eé]dito rotativo|canais|central|ouvidoria|importante|fique atento|aten[cç][aã]o|lan[cç]amentos futuros|pr[oó]ximas parcelas|compras parceladas a vencer|parcelas a vencer|total da fatura|total desta fatura|valor total da fatura|total a pagar|total parcelado|valor consolidado)\b|\bpr[oó]ximas faturas\b/i;
var MERCHANT_STOP=/^(entrada|total|valor|parcela|parcelas|compra|compras|cart[aã]o|fatura|pagamento|saldo|limite|resumo|final|titular|adicional|data|estabelecimento|descri[cç][aã]o|hist[oó]rico|de|do|da|em|no|na|x|cr)$/i;
function merchantPlausible(merchant){
  if(!merchant||merchant==='A conferir')return false;
  var words=merchant.split(/\s+/).filter(Boolean);
  return words.some(function(w){return /[A-Za-zÀ-ÿ]{3,}/.test(w)&&!MERCHANT_STOP.test(w);});
}
var TOTAL_LINE=/\b(total fatura de|total desta fatura|total da fatura|valor total da fatura|valor total|total a pagar|valor a pagar|saldo da fatura|valor da fatura|total desta fatura|saldo total da fatura|total geral da fatura)\b/i;
/* Correção 21/12/2026 (teste real do Carlos): pagamento da fatura
   anterior e "crédito saldo parc./parcelamento" NÃO são compra nem
   estorno deste mês — são acerto do saldo anterior e ficam FORA da
   soma (listados na revisão como fora da soma, nunca lançados).
   Estorno de verdade (compõe o total, entra negativo) é só devolução
   de compra: estorno, devolução, reembolso, cancelamento, abatimento
   e "crédito de/em <estabelecimento>". A palavra "crédito" sozinha
   ("compra a crédito", "cartão de crédito") NUNCA torna a compra
   negativa — era isso que fazia tudo virar estorno/crédito. */
var NON_PURCHASE_LINE=/\b(pagamento\s+(de|da|do)?\s*fatura|pagamento\s+em\s+\d+\b|inclusao pgto fatura|inclus[aã]o pgto fatura|pagamento\s+recebido|pagamento\s+efetuado|pagamento\s+anterior|pagto\.?\s*(fatura|cart[aã]o)?|cr[eé]dito\s+saldo|saldo\s+parc|cr[eé]dito\s+(de\s+)?parcelamento|ajuste\s+de\s+saldo|saldo\s+anterior|saldo\s+parcelado)\b/i;
var CREDIT_LINE=/\b(estorno|devolu[cç][aã]o|reembolso|ajuste a cr[eé]dito|cancelamento de compra|cancelamento|abatimento|cr[eé]dito\s+(de|em|do|da)\b)/i;
function creditKeyword(line){
  if(NON_PURCHASE_LINE.test(line))return false;
  if(CREDIT_LINE.test(line))return true;
  /* "CRÉDITO LOJA TESTE 25,00" (Santander): crédito no início, sem
     ser saldo/rotativo/disponível, é devolução. */
  if(/^\s*(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s+)?cr[eé]dito\b(?!\s+(saldo|rotativo|dispon[ií]vel|parcelamento))/i.test(line))return true;
  return false;
}
/* Correção 14/12/2026 (2º teste real Inter): o traço SEPARADOR da linha
   ("28/11 MERCADOLIVRE * AMERIC OSASCO BR - Virtual - 1742 - 34,82") não
   é sinal — compra é positiva. Negativo só com marcador explícito de
   crédito: palavra de estorno/crédito/pagamento, "CR" junto ao valor,
   valor entre parênteses ou sinal colado ao número ("-34,82", "34,82-").
   Traço com espaço antes do valor ("- 34,82") é separador do layout.
   Ampliação 15/12: "-R$ 29,45", "(R$ 29,45)", valor seguido de "C"
   (coluna D/C de alguns bancos) e "CRÉDITO" no início da linha também
   são crédito explícito. Agregados de resumo ("Pagamentos efetuados",
   "Total de créditos"), "pagamento mínimo", "limite de crédito" e
   "crédito rotativo" nunca são crédito de lançamento. */
function explicitCredit(line){
  var aggregate=/^(pagamentos efetuados|total de pagamentos|total de cr[eé]ditos)\b/i.test(line)
    ||/\b(pagamento m[ií]nimo|limite de cr[eé]dito|cr[eé]dito rotativo|cart[aã]o de cr[eé]dito|compra a cr[eé]dito|compra no cr[eé]dito)\b/i.test(line);
  if(!aggregate&&creditKeyword(line))return true;
  if(/\d{1,3}(?:\.\d{3})*,\d{2}\s*CR\b/i.test(line))return true;
  if(/\d{1,3}(?:\.\d{3})*,\d{2}\s+C\s*$/i.test(line))return true;
  if(/\(\s*(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}\s*\)/.test(line))return true;
  if(/-\s*R\$\s*\d{1,3}(?:\.\d{3})*,\d{2}/.test(line))return true;
  if(/(?:^|[\s(])-\d{1,3}(?:\.\d{3})*,\d{2}/.test(line))return true;
  if(/\d{1,3}(?:\.\d{3})*,\d{2}-(\s|$)/.test(line))return true;
  return false;
}
/* 'keyword' = devolução nomeada (estorno/devolução/…): negativo certo.
   'sign' = só o sinal/coluna CR: pode ser o traço SEPARADOR do layout
   colado no valor pela extração do PDF ("-34,82") — a conferência
   contra o total decide no fim da leitura. */
function creditReason(line){
  if(!explicitCredit(line))return null;
  return creditKeyword(line)?'keyword':'sign';
}
/* Detecção de banco/layout por pontuação (15/12/2026): nome no
   cabeçalho/rodapé ou no nome do arquivo pesa; menção solta no meio
   dos lançamentos (estabelecimento chamado "Santander", por exemplo)
   não basta. Abaixo do limiar, layout não reconhecido — a revisão
   avisa para conferir com atenção em vez de chutar um banco. */
var BANK_LAYOUTS=[
  {id:'nubank',name:'Nubank',patterns:[/\bnubank\b/i,/nu pagamentos/i,/nu financeira/i]},
  {id:'itau',name:'Itaú',patterns:[/\bita[uú]\b/i,/ita[uú] unibanco/i,/\bitaucard\b/i]},
  {id:'bradesco',name:'Bradesco',patterns:[/\bbradesco\b/i,/bradesco cart[oõ]es/i]},
  {id:'santander',name:'Santander',patterns:[/\bsantander\b/i,/santander brasil/i]},
  {id:'bb',name:'Banco do Brasil',patterns:[/banco do brasil/i,/\bourocard\b/i]},
  {id:'c6',name:'C6 Bank',patterns:[/\bc6 bank\b/i,/\bc6 carbon\b/i,/banco c6/i]},
  {id:'pagbank',name:'PagBank',patterns:[/\bpagbank\b/i,/\bpagseguro\b/i]},
  {id:'inter',name:'Inter',patterns:[/banco inter\b/i,/\binter\b/i]},
  {id:'picpay',name:'PicPay',patterns:[/\bpicpay\b/i]},
  {id:'caixa',name:'Caixa',patterns:[/caixa econ[oô]mica/i,/\bcaixa\b/i]},
  {id:'mercado-pago',name:'Mercado Pago',patterns:[/mercado pago/i]},
  {id:'neon',name:'Neon',patterns:[/banco neon/i,/\bneon\b/i]},
  {id:'original',name:'Original',patterns:[/banco original/i]},
  {id:'safra',name:'Safra',patterns:[/banco safra/i]},
  {id:'bmg',name:'BMG',patterns:[/banco bmg/i,/\bbmg\b/i]},
  {id:'sicredi',name:'Sicredi',patterns:[/\bsicredi\b/i]},
  {id:'digio',name:'Digio',patterns:[/\bdigio\b/i]}
];
function detectBankLayout(lines,fileName){
  var notPurchase=function(l){return !(/\d{1,2}\/\d{1,2}/.test(l)&&/\d{1,3}(?:\.\d{3})*,\d{2}/.test(l));};
  var head=lines.slice(0,15).filter(notPurchase).join('\n');
  var tail=lines.slice(-8).filter(notPurchase).join('\n');
  var whole=lines.join('\n');
  var file=String(fileName||'');
  var best=null,bestScore=0;
  for(var i=0;i<BANK_LAYOUTS.length;i++){
    var bank=BANK_LAYOUTS[i],score=0;
    for(var j=0;j<bank.patterns.length;j++){
      var re=bank.patterns[j];
      if(re.test(head))score+=5;
      if(re.test(tail))score+=4;
      if(re.test(file))score+=4;
      var occ=(whole.match(new RegExp(re.source,'gi'))||[]).length;score+=Math.min(occ,4);
    }
    if(score>bestScore){bestScore=score;best=bank;}
  }
  if(best&&bestScore>=4)return {id:best.id,name:best.name,recognized:true,score:bestScore};
  return {id:null,name:'',recognized:false,score:bestScore};
}
var MONTH_NAMES={jan:1,fev:2,mar:3,abr:4,mai:5,jun:6,jul:7,ago:8,set:9,out:10,nov:11,dez:12,
  janeiro:1,fevereiro:2,marco:3,'março':3,abril:4,maio:5,junho:6,julho:7,agosto:8,setembro:9,outubro:10,novembro:11,dezembro:12};
function edduInvoiceOcrParse(text,fileName){
  var raw=String(text||'');
  /* Layout em duas colunas (PicPay real 12/2026): a extração funde os
     dois lançamentos da mesma altura numa linha só
     ("25/11 IOF ... 0,86 25/11 FIN ... 800,62"). Separa antes da
     segunda data quando o trecho anterior já tem valor — parcela
     "PARC 03/10" nunca é data de coluna. */
  var splitColumns=function(line){
    var out=[],rest=line;
    while(true){
      var re=/\b(\d{1,2})\/(\d{1,2})\b/g,m,splitAt=-1,seen=0;
      while((m=re.exec(rest))!==null){
        var prefix=rest.slice(Math.max(0,m.index-14),m.index);
        if(/parc(?:ela)?\.?\s*$/i.test(prefix))continue;
        var d=Number(m[1]),mo=Number(m[2]);
        if(!(d>=1&&d<=31&&mo>=1&&mo<=12))continue;
        seen++;
        if(seen>=2&&/\d{1,3}(?:\.\d{3})*,\d{2}/.test(rest.slice(0,m.index))){splitAt=m.index;break;}
      }
      if(splitAt<0){out.push(rest.trim());break;}
      out.push(rest.slice(0,splitAt).trim());
      rest=rest.slice(splitAt).trim();
    }
    return out.filter(Boolean);
  };
  var rawLines=raw.split(/\r?\n/).map(function(l){return l.replace(/\s+/g,' ').trim();}).filter(Boolean)
    .map(function(l){return l.replace(/(\d)"(\d{3},)/g,'$1.$2').replace(/\b(?:subtotal|total geral) dos lan[cç]amentos\s+-?\d{1,3}(?:\.\d{3})*,\d{2}/gi,' ').replace(/\s+/g,' ').trim();})
    .filter(Boolean)
    .flatMap(splitColumns);
  var purchases=[],excluded=[],total=null,totalExplicit=false,due_at=null,card_last4=null,ignored=0;
  var layout=detectBankLayout(rawLines,fileName);
  var card_name=layout.recognized?layout.name:'';
  var last4Match=raw.match(/(?:final|terminado em|termina em)[^\d]{0,8}(\d{4})\b/i)
    ||raw.match(/(?:\*{2,}|x{2,}|•{2,}|·{2,})[\s*•·xX-]*(\d{4})\b/i)
    ||raw.match(/cart[aã]o[^\d]{0,16}(\d{4})\b/i);
  if(last4Match&&!/^(19|20)\d{2}$/.test(last4Match[1]))card_last4=last4Match[1];
  var moneyOf=function(line){
    var mm=String(line).match(/\d{1,3}(?:\.\d{3})*,\d{2}/g)||[];
    return mm.length?parseBRL(mm[mm.length-1]):null;
  };
  /* Data nos formatos dos bancos: 05/12, 05/12/2026, 05 dez, 05 de
     dezembro de 2026, 05-dez-2026. Parcela com palavra ("PARC 03/10",
     "Parcela 3/10") nunca é data. */
  var dateOf=function(line){
    var str=String(line);
    /* Sicredi real: "03/ jan 11:00 ... 01/02" — a data é dia/mês por
       extenso com barra; o par 01/02 é a parcela, nunca a data. */
    var sicrediDate=str.match(/\b(\d{1,2})\/\s*(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\b/i);
    if(sicrediDate)return {date:toISODate(Number(sicrediDate[1]),MONTH_NAMES[sicrediDate[2].toLowerCase()]),match:sicrediDate};
    var slashRe=/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g,m;
    while((m=slashRe.exec(str))!==null){
      var prefix=str.slice(Math.max(0,m.index-14),m.index);
      if(/parc(?:ela)?\.?\s*$/i.test(prefix))continue;
      var d=Number(m[1]),mo=Number(m[2]);
      if(d>=1&&d<=31&&mo>=1&&mo<=12)return {date:toISODate(d,mo,m[3]),match:m};
    }
    var named=str.match(/\b(\d{1,2})(?:\s+de)?[\s/-]+(jan(?:eiro)?|fev(?:ereiro)?|mar(?:[cç]o)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)\b(?:\s+de)?[\s/-]*(\d{4})?/i);
    if(named){
      var key=named[2].toLowerCase().replace('ç','c');
      var month=MONTH_NAMES[key]||MONTH_NAMES[key.slice(0,3)];
      if(month)return {date:toISODate(Number(named[1]),month,named[3]),match:named};
    }
    return {date:null,match:null};
  };
  var merchantTextOf=function(line){
    return String(line)
      .replace(/\b(compra\s+a\s+cr[eé]dito|compra\s+no\s+cr[eé]dito|compra\s+a\s+d[eé]bito|cart[aã]o\s+de\s+cr[eé]dito|cr[eé]dito\s+saldo\s+parc\w*|pagamento\s+(de|da)\s+fatura)\b/gi,' ')
      .replace(/(?:R|US)\$\s*/gi,' ').replace(/\b(?:USD|EUR)\b/gi,' ')
      .replace(/parc(?:ela)?\.?\s*\d{1,2}\s*(?:de|\/|-)\s*\d{1,2}/gi,' ')
      .replace(/\b\d{1,2}\s+de\s+\d{1,2}\s+parcelas?\b/gi,' ')
      .replace(/-?\d{1,3}(?:\.\d{3})*,\d{2}-?/g,' ')
      .replace(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g,' ')
      .replace(/\b\d{1,2}(?:\s+de)?[\s/-]+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\b(?:\s+de\s+\d{4})?/gi,' ')
      .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g,' ')
      .replace(/\b\d{1,2}x\b/gi,' ')
      .replace(/\b(?:final|terminado em)\s*\d{4}\b/gi,' ')
      .replace(/\b\d{6,}\b/g,' ')
      .replace(/\s*-\s*virtual\b(\s*-\s*\d+)?/gi,' ')
      .replace(/(^|\s)CR(?=\s|$)/gi,' ')
      .replace(/[^A-Za-zÀ-ÿ0-9 &.'\-]/g,' ')
      .replace(/\s+/g,' ').trim()
      .replace(/^[-–—•·|]+|[-–—•·|]+$/g,'').trim();
  };
  /* Linhas quebradas (app/print de Nubank, C6, PagBank): estabelecimento
     numa linha e data/valor na outra, ou data+estabelecimento numa e só
     o valor na outra. Junta com cautela: nunca junta cabeçalho de seção,
     resumo, texto legal, total ou vencimento com a linha seguinte. */
  var lines=[];
  for(var ji=0;ji<rawLines.length;ji++){
    var cur=rawLines[ji],next=rawLines[ji+1];
    if(next&&moneyOf(cur)===null&&moneyOf(next)!==null&&!SECTION_START.test(next)
      &&!SECTION_START.test(cur)&&!SECTION_END.test(cur)
      &&!SKIP_LINE.test(cur)&&!TOTAL_LINE.test(cur)
      &&!/\b(vencimento|vence em|data de vencimento)\b/i.test(cur)
      &&!/^(data|estabelecimento|descri[cç][aã]o|hist[oó]rico|valor|titular|adicional|cliente|nome)\b/i.test(cur)
      &&!/\b(fatura|cart[aã]o|banco)\b/i.test(cur)&&!detectBankLayout([cur],'').recognized
      &&(dateOf(cur).date||merchantPlausible(merchantTextOf(cur)))
      &&(dateOf(cur).date||!merchantPlausible(merchantTextOf(next)))){
      lines.push(cur+' '+next);ji++;continue;
    }
    lines.push(cur);
  }
  /* 1ª passagem: vencimento e total (podem vir antes ou depois das
     compras; rótulo numa linha e valor/data na seguinte também vale). */
  for(var pi=0;pi<lines.length;pi++){
    var pline=lines[pi],pamount=moneyOf(pline),pdate=dateOf(pline).date;
    if(/\b(vencimento|vence em|data de vencimento)\b/i.test(pline)){
      var fullDue=pline.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
      if(fullDue)due_at=toISODate(Number(fullDue[1]),Number(fullDue[2]),fullDue[3]);
      else if(!due_at){
        if(pdate)due_at=pdate;
        else if(lines[pi+1])due_at=dateOf(lines[pi+1]).date;
      }
    }
    /* Nubank real: "fatura de novembro, no valor de" + valor na linha
       seguinte é o total; opções de parcelamento ("Total a pagar
       R$ X R$ Y", duas colunas) e detalhe de financiamento
       ("Total a pagar: ... valor da transação") nunca são o total. */
    var valorDe=pline.match(/\bno valor de\s*(?:R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}))?\s*$/i);
    if(valorDe&&(valorDe[1]||(lines[pi+1]&&moneyOf(lines[pi+1])!==null))){
      total=valorDe[1]?parseBRL(valorDe[1]):moneyOf(lines[pi+1]);totalExplicit=true;continue;
    }
    if((pline.match(/\d{1,3}(?:\.\d{3})*,\d{2}/g)||[]).length>1){
      var tfm=pline.match(/total fatura de\s+\w+\s+R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i);
      if(tfm){total=parseBRL(tfm[1]);totalExplicit=true;}
      continue;
    }
    if(/^total a pagar\s*:/i.test(pline))continue;
    if(/\b(fatura anterior|pr[oó]xima fatura)\b/i.test(pline))continue;
    var totalAmount=pamount;
    if(totalAmount===null&&TOTAL_LINE.test(pline)&&lines[pi+1]&&moneyOf(lines[pi+1])!==null
      &&!merchantPlausible(merchantTextOf(lines[pi+1])))totalAmount=moneyOf(lines[pi+1]);
    if(TOTAL_LINE.test(pline)&&totalAmount!==null&&!/parcela/i.test(pline)){
      if(total===null||!totalExplicit){total=totalAmount;totalExplicit=true;}
    }else if(/\btotal\b/i.test(pline)&&pamount!==null&&total===null&&!/parcela/i.test(pline)
      &&!SKIP_LINE.test(pline)&&!/\btotal\s+(de|do|dos|das)\b/i.test(pline)&&!dateOf(pline).date){
      total=pamount;
    }
  }
  /* Seção de lançamentos: se a fatura tem cabeçalho de seção com compras
     depois dele, só dentro da seção vira lançamento (resumo e avisos ficam
     fora). Sem cabeçalho, vale a regra linha a linha. Cabeçalho com
     subtotal na mesma linha também abre a seção. */
  var hasSection=false;
  for(var si=0;si<lines.length&&!hasSection;si++){
    if(SECTION_START.test(lines[si])&&(!dateOf(lines[si]).date||/^(demonstrativo|transa[cç][oõ]es\s+de)\b/i.test(lines[si]))){
      for(var sj=si+1;sj<lines.length;sj++){
        if(SECTION_END.test(lines[sj]))break;
        if(moneyOf(lines[sj])!==null&&!SKIP_LINE.test(lines[sj])){hasSection=true;break;}
      }
    }
  }
  var inSection=!hasSection;
  var sectionEnded=false,sectionStarted=false,sectionContext='';
  var seenLines={};
  for(var li=0;li<lines.length;li++){
    var line=lines[li];
    var isUndatedChargeExact=!dateOf(line).date&&((layout.id==='sicredi'&&/^(encargos rotativos|encargos saque|encargos compras parceladas|encargos parcelamento de fatura|encargos parcelamento de rotativo|iof)\b/i.test(line))||(layout.id==='digio'&&/^(principal parcelado|juros parcelado|principal iof financiado|juros iof financiado)\b/i.test(line)));
    if(hasSection&&SECTION_END.test(line)&&!/^total a pagar\s*:/i.test(line)&&!isUndatedChargeExact){
      /* Cabeçalho de fim fecha a seção; linha solta de limite/encargo
         com valor no meio dos lançamentos é só ignorada, sem fechar —
         senão a compra seguinte sumiria. Futuros/próximas e total
         fecham sempre, mesmo com valor na linha. */
      if(moneyOf(line)===null||TOTAL_LINE.test(line)||/futuros|pr[oó]ximas|a vencer/i.test(line)){inSection=false;if(sectionStarted)sectionEnded=true;}
      continue;
    }
    if(hasSection&&SECTION_START.test(line)&&(!dateOf(line).date||/^(demonstrativo|transa[cç][oõ]es\s+de)\b/i.test(line))){inSection=true;sectionStarted=true;sectionEnded=false;sectionContext=line.toLowerCase();continue;}
    /* Contexto do cartão/seção para dedupe: lançamento idêntico em
       outro cartão (PicPay tem vários finais) é legítimo; repetido
       no mesmo contexto é duplicata da extração. */
    if(!dateOf(line).date&&moneyOf(line)===null&&/\b(final\s*\d{4}|transa[cç][oõ]es|tarifas|opera[cç][oõ]es de cr[eé]dito|lan[cç]amentos)\b/i.test(line))sectionContext=line.toLowerCase();
    var amount=moneyOf(line);
    if(amount===null||amount===0)continue;
    /* Duas colunas (PicPay): lançamento datado da coluna esquerda pode
       vir ANTES do cabeçalho da seção na ordem das linhas — datado
       antes da primeira seção entra; depois do fim da seção
       (futuros/resumo), datado continua fora. */
    if(isUndatedChargeExact&&amount>0&&!/\b0,00\b/.test(line)){
      var ucKey='uc|'+line.toLowerCase();
      if(!seenLines[ucKey]){seenLines[ucKey]=true;purchases.push({merchant:merchantTextOf(line)||'Encargo',amount:amount,date:due_at,installments:null,installment_no:null,kind:'encargo',credit_reason:null,confidence:'média',line:line.slice(0,140)});}
      continue;
    }
    if(!inSection&&(sectionEnded||!dateOf(line).date)){ignored++;continue;}
    var dInfo=dateOf(line),date=dInfo.date,dateMatch=dInfo.match;
    /* Compra sem ano lida em janeiro com data de dezembro é do ano
       anterior, não do futuro: ajusta pelo vencimento conhecido. */
    if(date&&due_at&&date>due_at){
      var diffDays=(new Date(date+'T12:00:00')-new Date(due_at+'T12:00:00'))/86400000;
      if(diffDays>60)date=(Number(date.slice(0,4))-1)+date.slice(4);
    }
    if(/\b(vencimento|vence em|data de vencimento)\b/i.test(line)){ignored++;continue;}
    if(TOTAL_LINE.test(line)||/\btotal geral\b/i.test(line)||(/\b(total|subtotal)\b/i.test(line)&&!date)){ignored++;continue;}
    /* Resumo "Despesas do mês <total geral> ... dia do corte <data>"
       (PicPay) não é lançamento, mesmo trazendo data de corte. */
    if(/^despesas do m[eê]s\b/i.test(line)||/\bdia do corte\b/i.test(line)){ignored++;continue;}
    /* Cabeçalho de cartão/titular com subtotal não é compra. */
    if(/^(cart[aã]o|titular|adicional|dependente)\b/i.test(line)&&!date){ignored++;continue;}
    /* Pagamento da fatura anterior / crédito saldo parc.: acerto do
       saldo anterior, fora da soma e fora do lançamento — mas visível
       na revisão, para a pessoa ver que foi lido e classificado. */
    if(NON_PURCHASE_LINE.test(line)&&!/pagamento m[ií]nimo/i.test(line)){
      var seenExKey=line.toLowerCase();
      if(!seenLines[seenExKey]){
        seenLines[seenExKey]=true;
        excluded.push({merchant:merchantTextOf(line)||'Pagamento/crédito de saldo',amount:-Math.abs(amount),date:date,
          kind:'pagamento',reason:'Pagamento da fatura anterior ou crédito de saldo — não é compra deste mês e não entra na soma.',
          line:line.slice(0,140)});
      }
      ignored++;continue;
    }
    /* Pagamento recebido/estorno é crédito de verdade: entra negativo,
       não cai na lista de avisos ignorados. */
    /* Encargo datado dentro dos lançamentos (PicPay: JUROS CREDITO
       ROTATIVO, IOF DIARIO/ADICIONAL PARCELADO, MULTA POR ATRASO)
       compõe o total da fatura — entra como lançamento. Resumo de
       encargos sem data continua fora pelo SKIP_LINE. */
    var datedCharge=!!date&&/\b(juros|iof|multa|anuidade|seguro|tarifa|encargo)/i.test(line);
    /* Layouts reais Nubank/Sicredi/Digio/PicPay: lançamento tem data;
       linha sem data dentro da seção é subtotal de cartão/titular ou
       cabeçalho ("Carlos E Braga R$ 246,87", "Pagamentos e
       Financiamentos R$ 76,72") — fora. Exceções sem data que compõem
       o total: encargos do resumo Sicredi e parcelas do Digio Cash. */
    var undatedCharge=/^(encargos rotativos|encargos saque|encargos compras parceladas|encargos parcelamento de fatura|encargos parcelamento de rotativo|iof|principal parcelado|juros parcelado|principal iof financiado|juros iof financiado)\b/i.test(line);
    if(!date&&(layout.id==='nubank'||layout.id==='sicredi'||layout.id==='digio'||layout.id==='picpay')&&!undatedCharge){ignored++;continue;}
    if(undatedCharge&&amount>0&&(layout.id==='sicredi'||layout.id==='digio')){purchases.push({merchant:merchantTextOf(line)||'Encargo',amount:amount,date:due_at,installments:null,installment_no:null,kind:'encargo',credit_reason:null,confidence:'média',line:line.slice(0,140)});continue;}
    if(SKIP_LINE.test(line)&&!explicitCredit(line)&&!datedCharge){ignored++;continue;}
    /* Limite de saque / consolidado de próximas faturas sem data não
       é compra (PicPay: "Valor consolidado ... Saques R$ 2.728,00"
       virava lançamento). */
    if(!date&&/\b(saques?|valor consolidado|pr[oó]ximas faturas|total parcelado)\b/i.test(line)){ignored++;continue;}
    if(/%/.test(line)&&!date){ignored++;continue;}
    /* Linha idêntica repetida (cabeçalho/rodapé/página) não duplica —
       mas lançamento DATADO idêntico pode ser legítimo e repetido
       (PicPay: IOF ADICIONAL PARCELADO 1,98 em vários parcelamentos
       no mesmo dia); dedupe só vale para linha sem data. */
    var lineKey=sectionContext+'|'+line.toLowerCase();
    /* Lançamento datado idêntico repetido é legítimo (fatura real
       PicPay 12/2026: mesma compra 2x no mesmo dia e IOF repetido);
       dedupe só para linha sem data (cabeçalho/rodapé). */
    if(!date&&seenLines[lineKey]){ignored++;continue;}
    seenLines[lineKey]=true;
    var isCredit=explicitCredit(line);
    if(isCredit)amount=-Math.abs(amount);
    /* Parcela nos formatos de cada banco: "Parcela 3 de 10",
       "PARC 03/10", "3 de 10 parcelas", "3/10" (com a data da compra
       na linha, o outro par com barra é a parcela), "3x". */
    var instMatch=line.match(/parc(?:ela)?\.?\s*(\d{1,2})\s*(?:de|\/|-)\s*(\d{1,2})/i);
    if(!instMatch)instMatch=line.match(/\b(\d{1,2})\s+de\s+(\d{1,2})\s+parcelas?\b/i);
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
    var merchant=merchantTextOf(line);
    var plausible=merchantPlausible(merchant);
    if(!plausible){
      /* Fragmento sem estabelecimento ("2 x", "Entrada de") não vira compra
         solta. Com data de compra, mantém como "A conferir" para a pessoa
         preencher — nunca inventa nome. */
      if(!date||(due_at&&date===due_at)){ignored++;continue;}
      merchant='A conferir';
    }
    /* Valor maior que o total da fatura, sem data e sem estabelecimento
       plausível, é limite/resumo — não é compra. */
    if(totalExplicit&&amount>total&&!date&&merchant==='A conferir'){ignored++;continue;}
    /* Frase longa sem data é aviso, não estabelecimento. */
    if(!date&&merchant.split(/\s+/).length>8){ignored++;continue;}
    var confidence=merchant!=='A conferir'&&date?'alta':(merchant!=='A conferir'?'média':'baixa');
    purchases.push({merchant:merchant,amount:amount,date:date,installments:installments,installment_no:installmentNo,kind:isCredit?'estorno':'compra',credit_reason:isCredit?creditReason(line):null,confidence:confidence,line:line.slice(0,140)});
  }
  /* Duplicata da extração × repetição legítima (fatura real PicPay
     12/2026 tem compra idêntica 2x e IOF repetido; outras extrações
     repetem a mesma linha): quem decide é o fechamento — só remove
     duplicatas exatas se isso aproximar a soma do total explícito. */
  if(totalExplicit&&total>0){
    var seenDup={},deduped=[];
    purchases.forEach(function(p){
      var k=(p.line||'').toLowerCase();
      if(p.date&&seenDup[k])return;
      seenDup[k]=true;deduped.push(p);
    });
    if(deduped.length<purchases.length){
      var sumAll=purchases.reduce(function(s2,p){return s2+Number(p.amount||0);},0);
      var sumDedup=deduped.reduce(function(s2,p){return s2+Number(p.amount||0);},0);
      if(Math.abs(sumDedup-total)<Math.abs(sumAll-total))purchases=deduped;
    }
  }
  /* Conferência de sinal contra o total (21/12/2026): fatura com total
     positivo não é feita só de estorno. Se os negativos são só pelo
     sinal (traço separador colado no valor) e virá-los para compra
     aproxima/fecha a soma com o total — ou se TODOS os lançamentos
     vieram negativos — o traço era separador do layout: compra
     positiva. Estorno nomeado (keyword) nunca vira. */
  var signFlipped=0;
  if(totalExplicit&&total>0){
    var signOnly=purchases.filter(function(p){return p.amount<0&&p.credit_reason==='sign';});
    if(signOnly.length){
      var rawSum=purchases.reduce(function(s,p){return s+Number(p.amount||0);},0);
      var flippedSum=rawSum+2*signOnly.reduce(function(s,p){return s+Math.abs(p.amount);},0);
      var allNegative=purchases.every(function(p){return p.amount<0;});
      if(allNegative||Math.abs(flippedSum-total)<Math.abs(rawSum-total)){
        signOnly.forEach(function(p){
          p.amount=Math.abs(p.amount);p.kind='compra';p.credit_reason=null;
          if(p.confidence==='alta')p.confidence='média';
          signFlipped++;
        });
      }
    }
  }
  /* PicPay real: total = fatura anterior + pagamento recebido
     (negativo) + despesas do mês. Saldo anterior não pago entra
     como item; pagamento a maior entra como crédito excedente.
     Sem isso, mês com rotativo nunca fecha. */
  if(layout.id==='picpay'&&totalExplicit){
    var prev=null,pay=null;
    lines.forEach(function(l){
      var m=l.match(/^fatura anterior\s+(-?\d{1,3}(?:\.\d{3})*,\d{2})/i);if(m)prev=parseBRL(m[1]);
      var m2=l.match(/^pagamento recebido\s+(-\d{1,3}(?:\.\d{3})*,\d{2})/i);if(m2)pay=-parseBRL(m2[1].replace('-',''));
    });
    if(prev!==null&&pay!==null){
      var saldo=Math.round((prev+pay)*100)/100;
      var sumBefore=purchases.reduce(function(s3,p3){return s3+Number(p3.amount||0);},0);
      if(Math.abs(saldo)>0.01&&Math.abs(sumBefore+saldo-total)<Math.abs(sumBefore-total))purchases.push({merchant:saldo>0?'Saldo anterior não pago':'Crédito excedente da fatura anterior',amount:saldo,date:due_at,installments:null,installment_no:null,kind:'saldo_anterior',credit_reason:null,confidence:'alta',line:'Fatura anterior + pagamento recebido (resumo PicPay)'});
    }
  }
  var sum=purchases.reduce(function(s,p){return s+Number(p.amount||0);},0);
  if(total===null)total=Math.round(sum*100)/100;
  return {purchases:purchases,total:total,total_explicit:totalExplicit,due_at:due_at,card_name:card_name,card_last4:card_last4,
    bank_id:layout.id,layout_label:layout.recognized?layout.name:null,layout_recognized:layout.recognized,
    layout_message:layout.recognized?('Banco/layout detectado: '+layout.name):'Layout não reconhecido — confira com atenção',
    ignored_lines:ignored,excluded:excluded,sign_flipped:signFlipped,divergence:round2(sum-total),raw_text:raw.slice(0,4000),lines:lines.length};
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
    rows.get(key).push({x:x,width:item.width||0,str:item.str});
  });
  return Array.from(rows.entries())
    .sort(function(a,b){return b[0]-a[0];})
    .map(function(entry){
      /* Duas colunas de lançamentos (PicPay): vão horizontal grande
         seguido de nova data = outra coluna, outra linha. */
      var items=entry[1].sort(function(a,b){return a.x-b.x;});
      var segs=[],cur='',prevEnd=null;
      items.forEach(function(i){
        var gap=prevEnd===null?0:i.x-prevEnd;
        if(cur&&gap>40&&/^\d{1,2}\/\d{1,2}\b/.test(i.str.trim())&&/\d{1,3}(?:\.\d{3})*,\d{2}/.test(cur)){
          segs.push(cur);cur=i.str;
        }else{cur=cur?cur+' '+i.str:i.str;}
        prevEnd=i.x+(i.width||0);
      });
      if(cur)segs.push(cur);
      return segs.join('\n');
    })
    .join('\n');
}
/* CDN com versão exata fixada (auditoria 21/12/2026): pdfjs-dist
   4.10.38 e tesseract.js 6.0.1, nunca faixa flutuante (@4/@6).
   SRI não se aplica a import() dinâmico de módulo (sem atributo
   integrity); verificar hash via fetch+blob quebraria os workers
   relativos das bibliotecas. O pin exato é a trava viável aqui. */
async function extractText(file,pdfPassword){
  if(isPdfFile(file)){
    var pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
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
  var Tesseract=await import('https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.esm.min.mjs');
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
    +(ok?'':'<p class="sub" style="color:#b94332;font-weight:700">⚠ A soma NÃO fecha com o total da fatura — a confirmação fica travada. Corrija antes de lançar: confira se faltou lançamento, se algum valor foi lido errado ou se entrou linha que não é compra (desmarque). Nenhum lançamento é inventado para fechar a conta e nada é lançado com a soma errada.</p>');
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
    +(parsed.layout_recognized
      ?'<p class="sub">Banco/layout detectado: <b>'+esc(parsed.layout_label)+'</b>. Confira mesmo assim cada lançamento e o total antes de lançar.</p>'
      :'<p class="sub" style="color:#b94332;font-weight:700">Layout não reconhecido — confira com atenção cada lançamento, o total e o vencimento antes de lançar. Se faltou ou entrou linha errada, corrija ou desmarque aqui.</p>')
    +(parsed.ignored_lines?'<p class="sub">'+parsed.ignored_lines+' linha(s) de resumo, avisos e textos da fatura foram ignoradas — não são compras.</p>':'')
    +(parsed.sign_flipped?'<p class="sub">O traço antes do valor era separador do layout (não sinal): '+parsed.sign_flipped+' compra(s) lida(s) como positiva(s), conferindo com o total.</p>':'')
    +((parsed.excluded&&parsed.excluded.length)?'<div class="card"><b>Fora da soma — não são compras deste mês</b>'+parsed.excluded.map(function(x){return '<div class="row"><span>'+esc(x.merchant)+'<br><small>'+esc(x.reason)+'</small></span><b>'+money(x.amount)+'</b></div>';}).join('')+'<p class="sub">Pagamento da fatura anterior e crédito de saldo não entram no lançamento nem na soma.</p></div>':'')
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
      ?('Leitura concluída: '+parsed.purchases.length+' lançamento(s) encontrado(s). '+(parsed.layout_recognized?('Banco/layout detectado: '+parsed.layout_label+'.'):'Layout não reconhecido — confira com atenção.')+' Confira cada um e o total antes de lançar.')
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

window.edduInvoiceOcrConfirm=async function(force,forceDivergence){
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
  var summaryNow=reviewSummary();
  if(summaryNow&&Math.abs(summaryNow.divergence)>0.01){
    /* Trava honesta (21/12/2026): soma divergente NÃO confirma, sem
       botão de "lançar mesmo assim". Corrigir a leitura é o caminho. */
    var divMsg='A soma dos lançamentos ('+money(summaryNow.checked)+') não fecha com o total da fatura ('+money(summaryNow.total)+'): divergência de '+money(summaryNow.divergence)+'. Nada foi lançado. Corrija os lançamentos (valor, estabelecimento, desmarque o que não é compra) até a soma fechar com o total.';
    if(errBox)errBox.innerHTML='<div class="card" role="alert" style="border:1px solid #e5b4ac;background:#fff0ed;color:#a32f2f">'+esc(divMsg)+'</div>';
    setStatus(divMsg);
    toast(divMsg);
    return;
  }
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
      forceDivergence:false,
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
      if(errBox)errBox.innerHTML='<div class="card" style="border:1px solid #e8cf9a;background:#fff8e6;color:#7a5200">'+msg+'<div class="action-row"><button class="btn" onclick="edduInvoiceOcrConfirm(true,true)">Lançar mesmo assim</button><button class="btn" onclick="openSheet(\'payables\')">Ver Contas a Pagar</button></div></div>';
      setStatus(msg);
      return;
    }
    var s=imp.summary||{};
    var done='Fatura lançada: '+imp.created_count+' conta(s) a pagar criada(s) — '+money(s.current_total)+' vencendo em '+dueAt.split('-').reverse().join('/')
      +(Number(s.credits_applied||0)>0?(' (estorno de '+money(s.credits_applied)+' já abatido das contas do mês)'):'')
      +(imp.projected_count?(', mais '+imp.projected_count+' parcela(s) futura(s) projetada(s) ('+money(s.future_total)+')'):'')
      +(imp.superseded_count?('. '+imp.superseded_count+' projeção(ões) da fatura anterior substituída(s), sem duplicar'):'')
      +(imp.skipped_duplicate_count?('. '+imp.skipped_duplicate_count+' parcela(s) já lançada(s) não duplicada(s)'):'')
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
