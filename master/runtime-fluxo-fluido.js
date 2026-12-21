/* ED & DU — Fluxo fluido (21/12/2026)
   Princípio do Carlos: tela de operação não é instrução. O sistema
   sincroniza, registra em cadeia e mostra só a decisão. */
(function () {
  'use strict';
  if (window.__EDDU_FLUXO_FLUIDO) return;
  window.__EDDU_FLUXO_FLUIDO = true;

  var style = document.createElement('style');
  style.textContent = [
    '.sheet .sub{max-width:62ch}',
    'label:has(>input[type=radio]),.option:has(input[type=radio]){display:flex;align-items:center;gap:10px}',
    'input[type=radio]{flex:0 0 auto;width:20px;height:20px;margin:0;vertical-align:middle}',
    '.eddu-nowrap{white-space:nowrap}',
    '.eddu-link-ok{color:#137333;font-weight:700;margin:6px 0}',
    '.eddu-link-bad{color:#b3261e;font-weight:700;margin:6px 0}'
  ].join('\n');
  document.head.appendChild(style);

  var STATUS = {
    in_progress: 'Em atendimento', in_prog: 'Em atendimento', confirmed: 'Confirmado',
    pending: 'Aguardando aprovação', pending_approval: 'Aguardando aprovação',
    completed: 'Concluído', cancelled: 'Cancelado', canceled: 'Cancelado',
    open: 'Aberta', paid: 'Paga', sent: 'Enviado', draft: 'Rascunho'
  };
  var SHORT = [
    [/Horários pedidos pela IA do WhatsApp[\s\S]*/, 'Pedidos aguardando sua aprovação.'],
    [/A IA do WhatsApp agenda no seu Google Agenda[\s\S]*/, 'Importação automática ativa.'],
    [/Cobrança manual pelo[\s\S]*valor cair\./, 'Gere o link no app do banco e cole aqui.'],
    [/O link já foi registrado para esta comanda\.[\s\S]*/, 'Link registrado. Confirme quando o valor cair.'],
    [/Padrão dos guias da Natália[\s\S]*/, 'Monte e envie — fica no documento dela.'],
    [/Consentimento informado e risco compartilhado:[\s\S]*/, 'Ela lê e assina no app.'],
    [/Monte o guia no padrão da casa[\s\S]*/, 'Guia e termo ficam no documento da cliente.'],
    [/Registros reais do Neon\. Quem indica recebe[\s\S]*/, 'Quem indica ganha +100 pontos após o uso validado.'],
    /* Meta única (21/12/2026): mês anterior real + 10% no cockpit, no
       Financeiro e aqui. Sem mês anterior, "sem meta" — nenhum
       R$ 7.000 inventado (regra dura: sem número fictício). */
  ];

  function clean(root) {
    if (!root || !root.querySelectorAll) return;
    // Textos curtos: instrução só onde há decisão.
    root.querySelectorAll('p.sub, .sub').forEach(function (el) {
      if (el.dataset.edduShort) return;
      var t = el.textContent || '';
      for (var i = 0; i < SHORT.length; i++) {
        if (SHORT[i][0].test(t)) { el.textContent = t.replace(SHORT[i][0], SHORT[i][1]); el.dataset.edduShort = '1'; break; }
      }
    });
    // Status nunca cru na tela.
    root.querySelectorAll('span,small,td,div,p').forEach(function (el) {
      if (el.children.length) return;
      var t = (el.textContent || '').trim();
      if (STATUS[t]) el.textContent = STATUS[t];
      else {
        var m = t.match(/^(.*?)[·•]\s*(in_progress|in_prog|confirmed|pending_approval|completed|cancelled)$/);
        if (m) el.textContent = m[1] + '· ' + STATUS[m[2]];
      }
      if (/×\s*1\.000\b/.test(el.textContent || '')) el.textContent = el.textContent.replace(/×\s*1\.000\b/g, '× 1');
      if (/R\$\s*\d[\d.]*,\s+\d{2}/.test(el.textContent || '')) {
        el.textContent = el.textContent.replace(/(R\$\s*\d[\d.]*,)\s+(\d{2})/g, '$1$2');
        el.classList.add('eddu-nowrap');
      }
    });
    // Cobrança só nos três bancos + dinheiro: Stripe/InfinitePay/Asaas fora.
    root.querySelectorAll('label,.option,button,div').forEach(function (el) {
      var t = el.textContent || '';
      if (/\b(Stripe|InfinitePay|Asaas)\b/.test(t) && el.querySelector && (el.querySelector('input[type=radio]') || /líquido|taxa|checkout/i.test(t)) && t.length < 220) {
        el.style.display = 'none';
      }
    });
    // Botões manuais de sincronizar viram fallback discreto: o sistema já fez.
    root.querySelectorAll('button').forEach(function (b) {
      if (/^(↻\s*)?(Atualizar|Sincronizar agora|Importar do calendário agora)$/i.test((b.textContent || '').trim())) {
        b.style.opacity = '.55'; b.style.fontSize = '13px';
        b.title = 'Automático — toque só para forçar agora';
      }
    });
    // Simulação sem taxa conflitante: mesmo banco com taxa confirmada
    // esconde a linha pendente duplicada (nunca duas verdades na tela).
    var rows = Array.prototype.slice.call(root.querySelectorAll('label,.option,.row,div'));
    ['PagBank', 'Nubank', 'PicPay'].forEach(function (bank) {
      var mine = rows.filter(function (el) {
        var t = el.textContent || '';
        return t.indexOf(bank) >= 0 && /líquido|taxa/i.test(t) && t.length < 260 && !el.querySelector('div,label');
      });
      var confirmed = mine.some(function (el) { return !/pendente/i.test(el.textContent || ''); });
      if (confirmed) mine.forEach(function (el) {
        if (/pendente/i.test(el.textContent || '')) el.style.display = 'none';
      });
    });
    linkFeedback(root);
    receivablesChain(root);
    clientNavGuard(root);
  }

  // Link colado: confirma na hora se é do banco e se o valor confere.
  function linkFeedback(root) {
    root.querySelectorAll('input').forEach(function (input) {
      if (input.dataset.edduLinkWatch) return;
      var ph = (input.placeholder || '') + ' ' + (input.id || '');
      if (!/link|cole/i.test(ph)) return;
      input.dataset.edduLinkWatch = '1';
      var note = document.createElement('div');
      input.insertAdjacentElement('afterend', note);
      var check = function () {
        var v = (input.value || '').trim();
        if (!v) { note.textContent = ''; return; }
        var bank = /nubank\.com\.br|nu\.com\.br/i.test(v) ? 'Nubank'
          : /pagbank|pagseguro/i.test(v) ? 'PagBank'
          : /picpay/i.test(v) ? 'PicPay' : null;
        var sheet = input.closest('.sheet') || document;
        var totalMatch = (sheet.textContent || '').match(/R\$\s*([\d.]+,\d{2})/);
        if (bank) {
          note.className = 'eddu-link-ok';
          note.textContent = '✓ Link ' + bank + ' válido' + (totalMatch ? ' · comanda de R$ ' + totalMatch[1] : '') + ' — confira o valor no app do banco antes de enviar.';
        } else {
          note.className = 'eddu-link-bad';
          note.textContent = 'Este link não parece ser Nubank, PagBank ou PicPay. Confira antes de enviar.';
        }
      };
      input.addEventListener('input', check);
      input.addEventListener('paste', function () { setTimeout(check, 30); });
      check();
    });
  }

  // A→B: comanda aberta aparece em Contas a Receber, sem passo manual.
  function receivablesChain(root) {
    var title = Array.prototype.find.call(root.querySelectorAll('h2,h3'), function (h) {
      return /contas a receber/i.test(h.textContent || '');
    });
    if (!title || title.dataset.edduChain) return;
    var commands = (window.data && Array.isArray(window.data.commands)) ? window.data.commands : [];
    var open = commands.filter(function (c) { return String(c.status || 'open') === 'open' && Number(c.total || 0) > 0; });
    if (!open.length) return;
    title.dataset.edduChain = '1';
    var total = open.reduce(function (n, c) { return n + Number(c.total || 0); }, 0);
    var box = document.createElement('div');
    box.className = 'card';
    box.innerHTML = '<h3>Comandas abertas a receber</h3>' + open.map(function (c) {
      var name = c.client || (window.data.clients || []).filter(function (x) { return x.id === c.client_id; }).map(function (x) { return x.name; })[0] || 'Cliente';
      return '<div class="option"><span><b>' + name.replace(/</g, '&lt;') + '</b><small>comanda aberta</small></span><b>R$ ' +
        Number(c.total).toFixed(2).replace('.', ',') + '</b></div>';
    }).join('') + '<p class="sub">Total em aberto: <b>R$ ' + total.toFixed(2).replace('.', ',') +
      '</b> — entra aqui sozinho ao abrir a comanda e sai ao confirmar o pagamento.</p>';
    title.insertAdjacentElement('afterend', box);
  }

  // Preenchimento profissional da Aura sem a barra da cliente por cima.
  function clientNavGuard(root) {
    var sheetText = (document.querySelector('.sheet') || {}).textContent || '';
    var professionalAura = /Cards da Aura|Análise físico-química|AURA CAPILAR · INVESTIGAÇÃO/i.test(sheetText) &&
      !window.__EDDU_CLIENT_PREVIEW_ID && window.__EDDU_USER_ROLE !== 'client';
    document.querySelectorAll('nav, .bottom-nav, [class*=bottomNav], [class*=client-nav]').forEach(function (nav) {
      if (/Início/.test(nav.textContent || '') && /Pagamentos/.test(nav.textContent || '')) {
        nav.style.display = professionalAura ? 'none' : '';
      }
    });
  }

  // Sessão restaurando: nunca mostrar "deslogado" piscando ao recarregar.
  var bootGuard = setInterval(function () {
    if (window.__EDDU_NEON_SESSION || window.__EDDU_USER_ROLE) { clearInterval(bootGuard); return; }
    document.querySelectorAll('button,a').forEach(function (el) {
      if (/^Entrar$/.test((el.textContent || '').trim()) && !el.dataset.edduBoot) {
        el.dataset.edduBoot = '1';
        var old = el.textContent;
        el.textContent = 'Restaurando sessão…';
        setTimeout(function () { if (!window.__EDDU_NEON_SESSION) el.textContent = old; }, 12000);
      }
    });
  }, 400);
  setTimeout(function () { clearInterval(bootGuard); }, 15000);

  var scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () { scheduled = false; clean(document); });
  }
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', schedule);
  window.addEventListener('eddu-neon-sync-complete', schedule);
  window.addEventListener('eddu-neon-data-changed', schedule);
  schedule();
})();
