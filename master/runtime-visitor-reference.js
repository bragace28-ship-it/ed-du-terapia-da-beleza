/* ED & DU — Foto de referência no agendamento do visitante — frente 7 dez/2026.
   O cliente (visitante, após criar a conta) anexa uma foto de referência e/ou
   descreve o que quer quando escolhe o serviço. A foto vai para o Drive do
   salão (mesma rota da anamnese, com compressão no aparelho); a descrição e
   o marcador da foto ficam em appointments.notes — sem DDL, sem coluna nova:
     [foto-ref:drive:<id>]   foto enviada ao Drive
     [foto-pendente]         Drive não configurado — descrição salva, foto pendente
   O profissional vê foto + descrição na edição do agendamento. Sem o Drive,
   nada é inventado: a foto aparece como pendente, nunca como enviada. */
(function () {
  'use strict';
  window.EDDU_VISITOR_REFERENCE_RUNTIME_READY = true;

  /* Marcador em appointments.notes. A descrição é o resto do texto. */
  window.edduParseAppointmentReference = function (notes) {
    var text = String(notes || '');
    var lines = text.split(/\r?\n/);
    var photoRef = null, photoPending = false, desc = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      var m = /^\[foto-ref:(drive:[A-Za-z0-9_-]+)\]$/.exec(line);
      if (m) { photoRef = m[1]; continue; }
      if (/^\[foto-pendente\]$/.test(line)) { photoPending = true; continue; }
      desc.push(lines[i]);
    }
    var description = desc.join('\n').replace(/^\s+|\s+$/g, '');
    return { description: description, photoRef: photoRef, photoPending: photoPending };
  };
  window.edduAppointmentHasReference = function (appt) {
    if (!appt) return false;
    var ref = window.edduParseAppointmentReference(appt.notes || '');
    return !!(ref.photoRef || ref.photoPending || ref.description);
  };

  /* Compressão no aparelho: máx. 1280 px, JPEG 0.82 (mesmo padrão da anamnese). */
  window.edduCompressVisitorPhoto = function (file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Não foi possível ler a foto.')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('Não foi possível abrir a foto.')); };
        img.onload = function () {
          var max = 1280, scale = Math.min(1, max / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  };

  async function sessionToken() {
    var session = await window.EDDU_NEON_REFRESH_SESSION?.();
    var token = typeof window.EDDU_NEON_GET_ACCESS_TOKEN === 'function'
      ? await window.EDDU_NEON_GET_ACCESS_TOKEN()
      : (session && (session.session && session.session.token || session.token || session.access_token));
    if (!token) throw new Error('AUTH_REQUIRED');
    return token;
  }
  window.edduUploadVisitorPhoto = async function (dataUrl, filename) {
    var token = await sessionToken();
    var res = await fetch('/api/drive/photo-upload', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ dataUrl: dataUrl, filename: filename || 'foto-referencia.jpg' }) });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok || out.ok === false) throw new Error(out.error || ('Falha no upload (' + res.status + ')'));
    return out;
  };

  /* Foto do Drive na tela: um <img> não manda Authorization — a tela pede
     uma URL assinada (10 min) e só então preenche o src. */
  window.edduSignPhotoUrl = async function (ref) {
    var fileId = String(ref || '').replace(/^drive(-before|-after|-video)?:/, '');
    if (!fileId) return null;
    var token = await sessionToken();
    var res = await fetch('/api/drive/photo-download', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token }, body: JSON.stringify({ fileId: fileId }) });
    var out = await res.json().catch(function () { return {}; });
    if (!res.ok || out.ok === false || !out.url) throw new Error(out.error || ('Falha ao abrir a foto (' + res.status + ')'));
    return out.url;
  };
  window.edduFillPhotoImgs = function (root) {
    var els = (root || document).querySelectorAll('img[data-eddu-photo],video[data-eddu-photo]');
    els.forEach(function (el) {
      var ref = el.getAttribute('data-eddu-photo');
      window.edduSignPhotoUrl(ref).then(function (url) { el.src = url; }).catch(function () { el.setAttribute('alt', 'Foto indisponível — verifique o Drive do salão.'); });
    });
  };

  /* Bloco "Referência do cliente" para a visão do profissional. */
  window.edduAgendaReferenceHtml = function (appt) {
    var esc = function (v) { return String(v ?? '').replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var ref = window.edduParseAppointmentReference(appt && appt.notes ? appt.notes : '');
    if (!ref.photoRef && !ref.photoPending && !ref.description) return '';
    var html = '<div class="card"><b>📷 Referência do cliente</b>';
    if (ref.description) html += '<p class="sub">' + esc(ref.description) + '</p>';
    if (ref.photoRef) html += '<img data-eddu-photo="' + esc(ref.photoRef) + '" src="" alt="Foto de referência do cliente" style="width:100%;border-radius:12px;display:block;margin-top:8px">';
    else if (ref.photoPending) html += '<p class="sub">Foto de referência pendente — o Drive do salão não está configurado; a descrição acima foi salva.</p>';
    return html + '</div>';
  };
})();
