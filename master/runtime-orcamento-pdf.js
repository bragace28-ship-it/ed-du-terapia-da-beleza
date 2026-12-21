/* ED & DU — Orçamento oficial em PDF + WhatsApp (21/12/2026).
   O master travado gerava o PDF do orçamento com window.open +
   print (no celular abria about:blank / não baixava) e o WhatsApp
   ia só com texto, sem o documento. Este runtime, carregado depois
   do guia home care (dono do construtor de PDF EDDU_PDF), substitui:
   - v17DownloadQuotePDF: PDF real, bonito, identidade ED & DU
     (roxo escuro + dourado + lótus desenhada), baixado no toque;
   - v17ShareQuoteWhatsApp: mensagem pronta JUNTO com o PDF —
     pelo compartilhamento do aparelho (navigator.share com arquivo,
     a pessoa escolhe o WhatsApp e vai texto + PDF juntos); sem esse
     recurso, baixa o PDF e abre o WhatsApp com a mensagem pronta
     para anexar o arquivo baixado. Nunca finge anexo que não foi.
   - v27DownloadQuotePDF/v27WhatsAppQuote (simulação interna com
     custo/comissão/lucro): NÃO geram documento para cliente. Apontam
     para o orçamento oficial; sem orçamento criado, erro na tela.
   O orçamento lido é o mesmo que a tela cria (lastQuote em
   eddu_block11_v17). Nenhum número interno (custo, comissão, taxa,
   lucro) entra no PDF nem na mensagem. */
(function () {
  'use strict';
  window.EDDU_ORCAMENTO_RUNTIME_READY = true;

  var say = function (t) {
    if (typeof window.toast === 'function') window.toast(t);
    else if (typeof alert === 'function') alert(t);
  };
  var money = function (v) {
    return 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };
  var firstName = function (n) { return String(n || '').trim().split(/\s+/)[0] || ''; };
  function formatDate(iso) {
    var m = String(iso || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso || '—');
  }

  function readQuote() {
    var q = null;
    try {
      var raw = window.localStorage && window.localStorage.getItem('eddu_block11_v17');
      if (raw) q = (JSON.parse(raw) || {}).lastQuote || null;
    } catch (e) { q = null; }
    if (!q && window.__EDDU_LAST_QUOTE) q = window.__EDDU_LAST_QUOTE;
    if (!q || !q.service || !(Number(q.finalValue) >= 0)) return null;
    return q;
  }
  function requireQuote() {
    var q = readQuote();
    if (!q) throw new Error('Crie o orçamento primeiro (Simulação / Orçamento → Criar orçamento oficial) e depois baixe o PDF ou envie pelo WhatsApp.');
    return q;
  }

  function quoteWhatsAppText(q, withPdf) {
    var lines = [
      'Olá' + (q.client ? ', ' + firstName(q.client) : '') + '! Seja bem-vinda ao ED & DU | Terapia da Beleza.',
      '',
      'Não somos apenas um salão: somos um espaço de transformação, na Vila Romana. Preparamos seu orçamento com carinho:',
      '',
      'Serviço: ' + q.service,
      'Tamanho do cabelo: ' + (q.length || 'Médio')
    ];
    if (Number(q.discount) > 0) {
      lines.push('Valor: ' + money(q.base));
      lines.push('Desconto especial: - ' + money(q.discount));
    }
    lines.push('Total do orçamento: ' + money(q.finalValue));
    lines.push('Validade: ' + formatDate(q.validUntil));
    if (q.notes) lines.push('Observações: ' + q.notes);
    lines.push('');
    lines.push(withPdf
      ? 'Segue o PDF do orçamento em anexo, com todos os detalhes.'
      : 'O PDF do orçamento foi baixado neste aparelho para ser anexado aqui na conversa.');
    lines.push('Será um prazer receber você para uma avaliação. Qualquer dúvida, chama a gente por aqui.');
    return lines.join('\n');
  }

  function quotePdfBlocks(q) {
    var blocks = [
      { p: 'Olá' + (q.client ? ', ' + firstName(q.client) : '') + '! Seja bem-vinda ao ED & DU | Terapia da Beleza. Não somos apenas um salão: somos um espaço de transformação, na Vila Romana, São Paulo.', size: 11.5 },
      { h: 'Seu orçamento' },
      { row: ['Cliente', q.client || 'Não informado'] },
      { row: ['Serviço', q.service] },
      { row: ['Tamanho do cabelo', q.length || 'Médio'] }
    ];
    if (Number(q.discount) > 0) {
      blocks.push({ row: ['Valor', money(q.base)] });
      blocks.push({ row: ['Desconto especial', '- ' + money(q.discount)] });
    }
    blocks.push({ rule: true });
    blocks.push({ row: ['Total do orçamento', money(q.finalValue)], size: 15, big: true, gold: true });
    blocks.push({ row: ['Validade deste orçamento', formatDate(q.validUntil)] });
    if (q.id) blocks.push({ row: ['Orçamento', String(q.id)] });
    if (q.notes) {
      blocks.push({ h: 'Observações' });
      blocks.push({ p: q.notes });
    }
    blocks.push({ h: 'Como funciona' });
    blocks.push({ p: 'O atendimento é com agendamento, em horário combinado com você. O valor acima vale até a data de validade e pode ser confirmado pelo nosso WhatsApp (11) 99210-2905. Na avaliação, o profissional confirma o protocolo ideal para o seu fio antes de qualquer procedimento.' });
    blocks.push({ rule: true });
    blocks.push({ p: 'ED & DU | Terapia da Beleza — R. Aurélia, 608, Vila Romana, São Paulo. Será um prazer receber você.' });
    return blocks;
  }
  function buildQuotePdf(q) {
    if (!window.EDDU_PDF || typeof window.EDDU_PDF.buildPdf !== 'function') {
      throw new Error('Gerador de PDF não carregado. Recarregue o aplicativo e tente de novo.');
    }
    return window.EDDU_PDF.buildPdf({
      title: 'Orçamento ED & DU',
      subtitle: 'Terapia da Beleza — espaço de transformação',
      blocks: quotePdfBlocks(q)
    });
  }
  function quoteFileName(q) {
    return 'EDDU-Orcamento-' + String(q.id || 'oficial').replace(/[^\w-]+/g, '') + '.pdf';
  }
  function downloadQuotePdf() {
    var q = requireQuote();
    window.EDDU_PDF.downloadPdf(buildQuotePdf(q), quoteFileName(q));
    say('PDF do orçamento baixado: ' + quoteFileName(q));
    return q;
  }

  async function shareQuoteWhatsApp() {
    var q = requireQuote();
    var pdf = buildQuotePdf(q);
    var fileName = quoteFileName(q);
    /* Caminho completo no celular: texto + PDF juntos no WhatsApp. */
    try {
      if (typeof navigator !== 'undefined' && navigator.share && typeof File !== 'undefined') {
        var file = new File([pdf.blob], fileName, { type: 'application/pdf' });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'Orçamento ED & DU',
            text: quoteWhatsAppText(q, true),
            files: [file]
          });
          say('Orçamento compartilhado com a mensagem pronta e o PDF junto.');
          return q;
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return q; /* pessoa cancelou: nada fingido */
      /* cai para o caminho manual abaixo, com aviso honesto */
    }
    /* Sem compartilhamento com arquivo: baixa o PDF e abre o WhatsApp
       com a mensagem pronta; anexar é um toque, dito na tela. */
    window.EDDU_PDF.downloadPdf(pdf, fileName);
    var phone = String(q.clientPhone || '').replace(/\D/g, '');
    var wa = phone.length >= 10 ? '55' + phone.replace(/^55/, '') : '';
    var url = (wa ? 'https://wa.me/' + wa : 'https://wa.me/') +
      '?text=' + encodeURIComponent(quoteWhatsAppText(q, false));
    window.open(url, '_blank', 'noopener');
    say('PDF do orçamento baixado (' + fileName + ') e WhatsApp aberto com a mensagem pronta — anexe o PDF na conversa antes de enviar.');
    return q;
  }
  function guard(fn) {
    return function () {
      try {
        var out = fn.apply(null, arguments);
        if (out && typeof out.catch === 'function') {
          out.catch(function (e) { say(String((e && e.message) || e)); });
        }
        return out;
      } catch (e) {
        say(String((e && e.message) || e));
      }
    };
  }

  window.v17DownloadQuotePDF = guard(downloadQuotePdf);
  window.v17ShareQuoteWhatsApp = guard(shareQuoteWhatsApp);
  window.v46DownloadQuotePDF = guard(downloadQuotePdf);
  /* Simulação interna (custo/comissão/lucro) nunca vira documento da
     cliente: os botões dela geram o orçamento oficial, ou avisam. */
  window.v27DownloadQuotePDF = guard(function () {
    if (!readQuote()) {
      throw new Error('Esta é a simulação interna (custo e lucro do salão) e não vai para a cliente. Crie o orçamento oficial abaixo para baixar o PDF bonito do orçamento.');
    }
    return downloadQuotePdf();
  });
  window.v27WhatsAppQuote = guard(function () {
    if (!readQuote()) {
      throw new Error('Esta é a simulação interna (custo e lucro do salão) e não vai para a cliente. Crie o orçamento oficial abaixo para enviar pelo WhatsApp com o PDF.');
    }
    return shareQuoteWhatsApp();
  });

  window.EDDU_ORCAMENTO = {
    readQuote: readQuote,
    quoteWhatsAppText: quoteWhatsAppText,
    quotePdfBlocks: quotePdfBlocks,
    buildQuotePdf: buildQuotePdf,
    quoteFileName: quoteFileName,
    formatDate: formatDate
  };
})();
