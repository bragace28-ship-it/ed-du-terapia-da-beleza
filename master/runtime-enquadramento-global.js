/* ED & DU — Enquadramento global das telas/folhas (20/12/2026).
   Causa: .sheet usava max-height:92vh (vh inclui a área sob a barra do
   navegador no celular, então o topo da folha — handle, × e título —
   ficava cortado/fora da área visível) e elementos sem box-sizing
   estouravam à direita. Correção só de layout: dvh, respiro superior,
   box-sizing e quebra de texto em todas as folhas. */
(function () {
  var css = [
    '#shade{padding-top:env(safe-area-inset-top,0px);box-sizing:border-box}',
    '.sheet{box-sizing:border-box;width:min(100vw,681px);max-width:100vw;max-height:92vh;max-height:92dvh;overflow-x:hidden;overflow-y:auto;padding-top:26px;-webkit-overflow-scrolling:touch}',
    '.sheet .handle{flex:none}',
    '#view{box-sizing:border-box;max-width:100%;overflow-wrap:anywhere}',
    '#view h2{line-height:1.15;padding-top:6px;margin-top:4px;overflow-wrap:anywhere}',
    '#view h3{line-height:1.25;overflow-wrap:anywhere}',
    '.sheet .card,.sheet .option{box-sizing:border-box;max-width:100%;overflow-wrap:anywhere}',
    '.sheet .row{flex-wrap:wrap;box-sizing:border-box;max-width:100%}',
    '.sheet .row>*{min-width:0;overflow-wrap:anywhere}',
    '.sheet input,.sheet select,.sheet textarea{box-sizing:border-box;max-width:100%}',
    '.sheet img,.sheet video{max-width:100%;height:auto}',
    '.sheet table{max-width:100%}',
    '.sheet h2{font-size:24px;line-height:1.18;margin-top:8px;clear:both;overflow-wrap:anywhere}',
    '@media(max-width:520px){.sheet{padding-left:15px;padding-right:15px}#view h2{font-size:25px}.sheet h2{font-size:23px}}'
  ].join('\n');
  var style = document.createElement('style');
  style.id = 'eddu-enquadramento-global';
  style.textContent = css;
  document.head.appendChild(style);
})();
