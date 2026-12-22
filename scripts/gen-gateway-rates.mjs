// Gera master/runtime-gateway-rates.js a partir do registro canônico
// functions/api/_lib/gateway-rates.js. A cópia do front-end nunca é editada
// à mão: altere o registro e rode `node scripts/gen-gateway-rates.mjs`.
// scripts/smoke-taxas.mjs confere que as duas cópias carregam os mesmos dados.
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { GATEWAY_RATES_META, GATEWAY_RATES_REGISTRY } from '../functions/api/_lib/gateway-rates.js';

const root = process.cwd();
const data = JSON.stringify(GATEWAY_RATES_REGISTRY, null, 1);
const meta = JSON.stringify(GATEWAY_RATES_META, null, 1);

const helpers = `
  var money=function(v){return Math.round(Number(v||0)*100)/100};
  function installmentsMatch(entry,installments){
    if(entry.type!=='credit')return true;
    var n=Number(installments)||1;
    if(entry.installments==null)return false;
    if(typeof entry.installments==='number')return entry.installments===n;
    return n>=entry.installments.min&&n<=entry.installments.max;
  }
  function isBand(entry){return entry.installments!=null&&typeof entry.installments==='object';}
  /* Taxa em faixa pode ser só a base sem acréscimo de parcelamento:
     pendente e fora da coroa do ranking até validar no painel. */
  function isComputable(entry){
    return typeof entry.percent==='number'&&isFinite(entry.percent)&&entry.monthlySurchargePercent==null&&!isBand(entry);
  }
  function estimateFromEntry(amount,entry){
    if(!entry||!isComputable(entry))return null;
    var fixed=typeof entry.fixed==='number'?entry.fixed:0;
    var fee=money(amount*entry.percent/100+fixed);
    return {fee_percent:entry.percent,fixed_fee_amount:fixed,fee_amount:fee,net_amount:money(amount-fee)};
  }
  function publicEntry(entry,amount){
    var est=amount>0?estimateFromEntry(amount,entry):null;
    return {id:entry.id,gateway:entry.gateway,modality:entry.modality,brand:entry.brand,
      type:entry.type,installments:entry.installments,percent:entry.percent,fixed:entry.fixed,
      monthly_surcharge_percent:entry.monthlySurchargePercent,settlement:entry.settlement,
      source:entry.source,status:entry.status,manual:entry.manual,chargeable:entry.chargeable,
      operative:entry.operative,note:entry.note,fee_known:!!est,
      fee_percent:est?est.fee_percent:null,fixed_fee_amount:est?est.fixed_fee_amount:null,
      fee_amount:est?est.fee_amount:null,net_amount:est?est.net_amount:null};
  }
  function simulationOptions(amount,method,installments){
    var type=method==='pix'?'pix':method==='debit_card'||method==='debit'?'debit':'credit';
    var ranked=[],pending=[];
    REGISTRY.forEach(function(e){
      if(e.type!==type)return;
      var allowed={'PagBank:maquininha':1,'Nubank:link':1,'Nubank:tap':1,'PicPay:link':1,'PicPay:tap':1};
      if(!allowed[e.gateway+':'+e.modality])return;
      var exact=installmentsMatch(e,installments);
      var unspecifiedCredit=type==='credit'&&e.installments==null;
      if(!exact&&!unspecifiedCredit)return;
      var row=publicEntry(e,amount);
      if(exact&&isComputable(e)&&(e.operative||e.manual))ranked.push(row);
      else pending.push(row);
    });
    ranked.sort(function(a,b){return (b.net_amount||0)-(a.net_amount||0)});
    ranked.forEach(function(row,i){row.position=i+1});
    return {ranked:ranked,pending:pending};
  }
  function modalityLabel(entry){
    var base={checkout:'Checkout online',maquininha:'Maquininha',tap:'Tap',link:'Link de pagamento'}[entry.modality]||entry.modality;
    if(entry.gateway==='Nubank'&&entry.modality==='tap')base='NuTap';
    if(entry.gateway==='PagBank'&&entry.modality==='tap')base='Tap On';
    return base;
  }
  function percentLabel(entry){
    if(entry.percent==null)return 'taxa a confirmar';
    if(typeof entry.percent==='object')return entry.percent.min.toFixed(2).replace('.',',')+'% a '+entry.percent.max.toFixed(2).replace('.',',')+'%';
    var s=(isBand(entry)?'faixa ':'')+entry.percent.toFixed(2).replace('.',',')+'%';
    if(typeof entry.fixed==='number'&&entry.fixed>0)s+=' + R$ '+entry.fixed.toFixed(2).replace('.',',');
    if(entry.monthlySurchargePercent!=null)s+=' + '+entry.monthlySurchargePercent.toFixed(2).replace('.',',')+'%/mês';
    return s;
  }
  window.EDDU_GATEWAY_RATES={
    meta:META,registry:REGISTRY,
    installmentsMatch:installmentsMatch,isBand:isBand,isComputable:isComputable,
    estimateFromEntry:estimateFromEntry,simulationOptions:simulationOptions,
    modalityLabel:modalityLabel,percentLabel:percentLabel
  };
  /* Ranking genérico (sem comanda): lê o registro único, sem valores
     fictícios e sem criar cobrança. A cobrança real continua entrando pela
     comanda (runtime-real-checkout.js sobrescreve esta tela com o contexto
     da comanda e consulta /api/payments?mode=rank). */
  if(window.views){
    window.views.gatewayRanking=function(){
      var cmd=(window.state&&window.state.command)||{};
      var amount=Number(cmd.netAmount||cmd.total||cmd.amount||0);
      var method=cmd.brand==='Pix'||cmd.method==='Pix'?'pix':'card';
      var inst=Math.max(1,Number(cmd.installments||1));
      var esc=function(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
      var brl=function(v){return 'R$ '+Number(v||0).toFixed(2).replace('.',',')};
      if(!(amount>0)){
        return '<h2>Smart Gateway — análise</h2><p class="sub">Abra uma comanda para comparar os gateways pelo valor líquido, ou use a Simulação Smart Gateway para simular qualquer valor.</p><button class="btn primary full" onclick="openSheet(\\'saleSimulation\\')">🧮 Simulação Smart Gateway</button><button class="btn full" onclick="closeSheet()">Voltar</button>';
      }
      var opts=simulationOptions(amount,method,inst);
      if(typeof window.__edduEnsureGatewayRankStyles==='function')window.__edduEnsureGatewayRankStyles();
      var dots={1:'#2e7d32',2:'#ef6c00',3:'#f9a825',4:'#c62828'};
      var rows=opts.ranked.map(function(x,i){
        var pos=Math.min(i+1,4);
        return '<div class="option gateway-choice eddu-rank-'+pos+'"><span><b><span class="eddu-rank-dot" style="background:'+dots[pos]+'"></span>'+(i===0?'🥇 ':i===1?'🥈 ':i===2?'🥉 ':'')+esc(x.gateway)+' · '+esc(modalityLabel(x))+(x.brand?' · '+esc(x.brand):'')+(i===0?' <span class="eddu-rank-tag">· Maior líquido</span>':'')+'</b><small>'+esc(percentLabel(x))+' · '+(method==='card'?inst+'x · ':'')+'líquido '+brl(x.net_amount)+' · recebimento: '+esc(x.settlement)+(x.manual?' · <b>manual — confirmação na mão</b>':'')+(x.status==='pendente'?' · taxa pendente de validação':'')+'</small></span><b>'+brl(x.fee_amount)+' taxa</b></div>';
      }).join('');
      return '<h2>Smart Gateway — análise</h2><p class="sub">Valor: <b>'+brl(amount)+'</b> · '+(method==='pix'?'Pix':inst+'x no cartão')+'. <b>Verde</b> = maior líquido · <b>laranja</b> · <b>amarelo</b> · <b style="color:#c62828">vermelho</b> = menor líquido.</p>'+(rows||'<p class="sub">Nenhuma opção com taxa verificada para esta forma/parcelas.</p>')+'<p class="sub">Para gerar a cobrança, feche a comanda e escolha o gateway no ranking da comanda.</p><button class="btn full" onclick="closeSheet()">Voltar</button>';
    };
  }
`;

const out = `/* ED & DU — Registro único oficial de taxas (cópia do front-end).
 * GERADO por scripts/gen-gateway-rates.mjs a partir de
 * functions/api/_lib/gateway-rates.js — NÃO editar à mão.
 * Decisões do Carlos (13/12/2026): PIX Nubank 0%; PIX Asaas fora do app;
 * modalidades separadas; conflito/lacuna = pendente de validação. */
(function(){
'use strict';
var META=${meta};
var REGISTRY=${data};
${helpers}
window.EDDU_GATEWAY_RATES_READY=true;
})();
`;

await writeFile(resolve(root, 'master/runtime-gateway-rates.js'), out, 'utf8');
console.log('master/runtime-gateway-rates.js gerado com', GATEWAY_RATES_REGISTRY.length, 'tarifas.');
