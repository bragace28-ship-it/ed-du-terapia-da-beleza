/* ED & DU — correções do teste real de 14/12/2026 (runtime aditivo).
   O master travado tem uma rotina antiga de avisos de parcela que mostra
   linguagem de máquina na tela ("CRON executado: nenhuma parcela
   elegível hoje."). Este runtime não muda a rotina nem os dados: só
   traduz o aviso para linguagem humana. Sem parcela para avisar, a
   verificação automática fica em silêncio; quando a pessoa pede a
   verificação na tela, ela recebe uma frase simples. Com parcela, o
   aviso diz o que aconteceu e para quem. */
(function () {
  'use strict';
  window.EDDU_CORRECOES_RUNTIME_READY = true;

  var manualCheck = false;

  function humanRule(rule) {
    if (rule === 'D-3') return 'vence em 3 dias';
    if (rule === 'D-1') return 'vence amanhã';
    if (rule === 'D0') return 'vence hoje';
    return rule;
  }

  function humanCronToast(message, isManual) {
    var text = String(message == null ? '' : message).trim();
    if (/^CRON executado: nenhuma parcela elegível hoje\.?$/i.test(text)) {
      return isManual ? 'Nenhuma parcela para avisar hoje.' : null;
    }
    var match = text.match(/^CRON:\s*(.+)$/i);
    if (match) {
      var parts = match[1].split('|').map(function (part) {
        var item = part.trim().match(/^(D-3|D-1|D0)\s*·\s*(.+)$/);
        return item ? (item[2].trim() + ' (' + humanRule(item[1]) + ')') : part.trim();
      }).filter(Boolean);
      return 'Aviso de parcela criado: ' + parts.join('; ') + '.';
    }
    return text;
  }
  window.edduHumanCronToast = humanCronToast;

  if (typeof window.toast === 'function' && !window.toast.__edduCorrecoesWrapped) {
    var originalToast = window.toast;
    var wrappedToast = function (message) {
      var human = humanCronToast(message, manualCheck);
      if (human !== null) return originalToast.call(this, human);
      return undefined;
    };
    wrappedToast.__edduCorrecoesWrapped = true;
    window.toast = wrappedToast;
  }

  /* O botão da tela chama window.runCron16: marca como pedido manual para
     a pessoa receber retorno simples mesmo quando não há parcela. A
     verificação automática do master chama a função interna e, sem
     parcela, o toast acima fica em silêncio. */
  if (typeof window.runCron16 === 'function' && !window.runCron16.__edduCorrecoesWrapped) {
    var originalRunCron = window.runCron16;
    var wrappedRunCron = function () {
      manualCheck = true;
      try {
        return originalRunCron.apply(this, arguments);
      } finally {
        manualCheck = false;
      }
    };
    wrappedRunCron.__edduCorrecoesWrapped = true;
    window.runCron16 = wrappedRunCron;
  }

  /* Mesma tradução nos rótulos visíveis da tela antiga de avisos. */
  if (window.views && typeof window.views.cronPush16 === 'function' && !window.views.cronPush16.__edduCorrecoesWrapped) {
    var originalCronView = window.views.cronPush16;
    var wrappedCronView = function () {
      return String(originalCronView.apply(this, arguments))
        .replace(/CRON \+ Push \+ Deep Linking/g, 'Avisos de parcelas')
        .replace(/Modo de teste local do Bloco 16\. A rotina usa as parcelas existentes e não cria nova cobrança\./g, 'A verificação usa as parcelas existentes e não cria nova cobrança.')
        .replace(/▶ Executar CRON agora/g, '▶ Verificar parcelas agora')
        .replace(/🔔 Autorizar Push neste dispositivo/g, '🔔 Autorizar avisos neste dispositivo')
        .replace(/D-3 · D-1 · D0 e Deep Link/g, '3 dias antes · 1 dia antes · no vencimento')
        .replace(/D-3 · D-1 · D0/g, '3 dias antes · 1 dia antes · no vencimento')
        .replace(/Idempotência por parcela \+ regra \+ vencimento\./g, 'Cada aviso é criado uma única vez por parcela e vencimento.')
        .replace(/Deep Link abre a parcela original\./g, 'O aviso abre a parcela original.')
        .replace(/\bD-3\b/g, '3 dias antes')
        .replace(/\bD-1\b/g, '1 dia antes')
        .replace(/\bD0\b/g, 'vence hoje');
    };
    wrappedCronView.__edduCorrecoesWrapped = true;
    window.views.cronPush16 = wrappedCronView;
  }
})();
