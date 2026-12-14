// Smoke — enviar para pagamento com escolha de canal (WhatsApp / app do
// cliente / ambos; e-mail fora). Fixtures são dados de TESTE locais, nunca
// produção. Uso: node scripts/smoke-checkout-canais.mjs
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../master/runtime-real-checkout.js',import.meta.url),'utf8');
const portal=await readFile(new URL('../master/runtime-client-portal.js',import.meta.url),'utf8');

let pass=0,fail=0;
const check=(name,cond)=>{if(cond){pass++;console.log('ok -',name)}else{fail++;console.error('FALHOU -',name)}};

// Stubs mínimos de navegador: o arquivo é um IIFE de runtime.
const sandbox={
 console,Intl,AbortController,setTimeout,clearTimeout,CustomEvent:class{constructor(t,o){this.type=t;this.detail=o?.detail}},
 localStorage:{getItem:()=>null,setItem:()=>{}},
 document:{addEventListener:()=>{},getElementById:()=>null,querySelector:()=>null,createElement:()=>({style:{},setAttribute:()=>{},addEventListener:()=>{}}),head:{appendChild:()=>{}},body:{appendChild:()=>{}}},
 fetch:async()=>{throw new Error('sem rede no smoke')},
};
sandbox.window={views:{},data:{clients:[],professionals:[],commands:[]},state:{commands:[]},addEventListener:()=>{},dispatchEvent:()=>{}};
sandbox.window.window=sandbox.window;
vm.createContext(sandbox);
vm.runInContext(source,sandbox);
const H=sandbox.window.__edduCheckoutChannels;
check('helpers expostos',!!H);

// Canal: normalização e inclusão (ambos = os dois, mesma cobrança)
check('canal whatsapp',H.normalizeChannel('whatsapp')==='whatsapp'&&H.channelIncludes('whatsapp','whatsapp')&&!H.channelIncludes('whatsapp','app'));
check('canal app',H.normalizeChannel('app')==='app'&&H.channelIncludes('app','app')&&!H.channelIncludes('app','whatsapp'));
check('canal ambos inclui os dois',H.channelIncludes('ambos','whatsapp')&&H.channelIncludes('ambos','app'));
check('canal inválido/e-mail cai para ambos (e-mail fora)',H.normalizeChannel('email')==='ambos'&&H.normalizeChannel('')==='ambos'&&!H.CHECKOUT_CHANNELS.includes('email'));
check('rótulos',H.channelLabel('ambos')==='WhatsApp + app do cliente');

// WhatsApp: normalização do número, sem inventar
check('wa com DDD',H.waDigits('(11) 99210-2905')==='5511992102905');
check('wa já com 55',H.waDigits('5511992102905')==='5511992102905');
check('wa vazio/curto não inventa',H.waDigits('')===''&&H.waDigits('123')==='');

// Mensagem pronta com link, serviço e total
const msg=H.whatsappCheckoutMessage({client:{name:'Cliente Teste'},command:{items:[{description:'Serviço Teste'}]},amount:100,method:'card',installments:1,gateway:'Asaas',checkoutUrl:'https://exemplo.invalid/checkout/1'});
check('mensagem com link e total',msg.includes('https://exemplo.invalid/checkout/1')&&msg.includes('Serviço Teste')&&/100/.test(msg));
const msgPix=H.whatsappCheckoutMessage({client:{name:'Cliente Teste'},command:{items:[]},amount:50,method:'pix',gateway:'PagBank',qrCode:'PIX-COPIA-E-COLA-TESTE'});
check('mensagem PIX sem link usa copia e cola',msgPix.includes('PIX-COPIA-E-COLA-TESTE'));

// Validações claras: exatamente o que falta
const CLIENT='11111111-1111-4111-8111-111111111111',PRO='22222222-2222-4222-8222-222222222222';
const okCmd={client_id:CLIENT,professional_id:PRO,total:100,status:'open',items:[{description:'Serviço Teste'}],client:{id:CLIENT,name:'Cliente Teste',phone:'(11) 99999-0000'}};
check('comanda completa sem pendências',H.checkoutValidationIssues(okCmd,'ambos').length===0);
check('sem comanda',H.checkoutValidationIssues(null).some(i=>/Nenhuma comanda/.test(i)));
check('sem cliente',H.checkoutValidationIssues({...okCmd,client_id:null,client:{}},'app').some(i=>/Cliente não selecionado/.test(i)));
check('sem profissional',H.checkoutValidationIssues({...okCmd,professional_id:null},'app').some(i=>/Profissional não selecionado/.test(i)));
check('sem itens',H.checkoutValidationIssues({...okCmd,items:[]},'app').some(i=>/sem itens/.test(i)));
check('sem valor',H.checkoutValidationIssues({...okCmd,total:0},'app').some(i=>/sem valor/.test(i)));
check('encerrada não cobra de novo',H.checkoutValidationIssues({...okCmd,status:'paid'},'app').some(i=>/encerrada/.test(i)));
const semFone={...okCmd,client:{id:CLIENT,name:'Cliente Teste',phone:''}};
check('whatsapp sem telefone bloqueia com instrução',H.checkoutValidationIssues(semFone,'whatsapp').some(i=>/WhatsApp do cliente não cadastrado/.test(i)));
check('app sem telefone não bloqueia',H.checkoutValidationIssues(semFone,'app').length===0);
check('ambos sem telefone bloqueia (canal whatsapp incluso)',H.checkoutValidationIssues(semFone,'ambos').length>0);

// Status visível para o profissional
check('status aguardando',/aguardando pagamento/.test(H.checkoutStatusLabel({status:'payment_pending'},{status:'pending'})));
check('status pago',/^Pago/.test(H.checkoutStatusLabel({status:'paid'},{status:'paid'})));
check('status divergência registrada',/Divergência/.test(H.checkoutStatusLabel({status:'payment_pending'},{status:'divergence'})));

// Fonte: escolha de canal na tela, sem e-mail, uma única criação de cobrança
check('radios de canal na tela do ranking',source.includes('name="v52Channel"')&&source.includes('value="whatsapp"')&&source.includes('value="app"')&&source.includes('value="ambos"'));
check('nenhuma opção de e-mail',!/value="email"/.test(source));
check('uma única criação POST /api/payments (ambos não duplica)',(source.match(/fetch\('\/api\/payments',\{method:'POST'/g)||[]).length===1);
check('idempotência preservada',source.includes("'Idempotency-Key':idem"));
check('aviso do cliente com Pagar agora (PR #47)',portal.includes('data-eddu-client-pay')&&portal.includes('checkout_url'));
check('inbox com timeout e tentar de novo',source.includes('edduClientCommandsRetry')&&source.includes('AbortController'));

console.log(`\nsmoke-checkout-canais: ${pass} passaram, ${fail} falharam`);
if(fail)process.exit(1);
