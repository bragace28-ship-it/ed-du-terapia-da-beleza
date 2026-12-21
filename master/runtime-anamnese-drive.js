/* ED & DU — Etapa 3 (15/12/2026): anamnese com antes/depois + fotos no Drive.
   Runtime aditivo sobre o master travado (index.html não muda).
   O que ele completa do lado do app:
   1. Formulário claro: "Nota para o cliente" é a ÚNICA parte escrita que o
      cliente vê. Relato do dia, análise profissional, cor/fórmula e
      anotações são área exclusiva do profissional e nunca aparecem no app
      do cliente (a visão antiga do cliente mostrava a análise — corrigido).
   2. Foto/vídeo que não sobe (Drive ainda não ligado ou falha) NÃO some:
      fica marcador "pending:..." na anamnese no Neon, visível na ficha e
      no detalhe, com botão "Enviar agora" para tentar de novo quando o
      Drive estiver ligado. No Neon só referência — nunca base64 da foto.
   3. Histórico do profissional mostra a anamnese inteira (nota, relato,
      análise, fórmula, anotações, antes/depois, vídeo, outras fotos e
      pendências) — antes o detalhe escondia fórmula/anotações/fotos.
   4. Estado do Drive avisado na tela antes de escolher a foto
      (GET /api/drive/photo-upload), em português humano.
   5. Compressão com teto: máx. 1280 px, JPEG, reduzindo qualidade/tamanho
      até caber; arquivo que não é foto ou é grande demais é recusado com
      mensagem clara, sem travar o atendimento. */
(function () {
  'use strict';
  window.EDDU_ANAMNESE_DRIVE_RUNTIME_READY = true;

  var esc = function (v) {
    return typeof window.edduEsc === 'function' ? window.edduEsc(v)
      : String(v == null ? '' : v).replace(/[&<>"']/g, function (m) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
        });
  };
  var say = function (t) { if (typeof window.toast === 'function') window.toast(t); };

  /* ---------- referências e pendências ---------- */
  var PENDING_LABELS = { before: 'Foto antes', after: 'Foto depois', video: 'Vídeo do atendimento', photo: 'Foto' };
  function pendingRef(kind, filename) {
    return 'pending:' + kind + ':' + encodeURIComponent(String(filename || 'arquivo').slice(0, 100));
  }
  function parsePending(ref) {
    var m = /^pending:(before|after|video|photo):(.{1,160})$/.exec(String(ref || ''));
    if (!m) return null;
    var name = m[2];
    try { name = decodeURIComponent(m[2]); } catch (e) { /* mantém cru */ }
    return { kind: m[1], filename: name, label: PENDING_LABELS[m[1]] || 'Arquivo' };
  }
  function refsOf(row) { return row && Array.isArray(row.files) ? row.files : []; }
  function pendingOf(row) { return refsOf(row).map(parsePending).filter(Boolean); }
  window.edduAnamnesisPendingRef = pendingRef;
  window.edduAnamnesisParsePending = parsePending;

  function anamnesesOf(clientId) {
    var list = window.data && Array.isArray(window.data.anamneses) ? window.data.anamneses : [];
    return list.filter(function (x) { return x && x.client_id === clientId; })
      .slice().sort(function (a, b) { return new Date(b.created_at || 0) - new Date(a.created_at || 0); });
  }

  /* ---------- compressão com teto (substitui a do master) ---------- */
  var MAX_PHOTO_BYTES = 6 * 1024 * 1024;      // teto do data URL enviado
  var MAX_ORIGINAL_BYTES = 25 * 1024 * 1024;  // foto original do aparelho
  window.edduCompressPhoto = function (file) {
    return new Promise(function (resolve, reject) {
      if (!file || !file.type || file.type.indexOf('image/') !== 0) {
        reject(new Error('O arquivo "' + (file && file.name ? file.name : '') + '" não é foto.'));
        return;
      }
      if (file.size > MAX_ORIGINAL_BYTES) {
        reject(new Error('A foto "' + file.name + '" é grande demais (mais de 25 MB). Escolha outra foto.'));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Não foi possível ler a foto.')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('Não foi possível abrir a foto.')); };
        img.onload = function () {
          var steps = [[1280, 0.82], [1280, 0.7], [1024, 0.7], [800, 0.62]];
          for (var i = 0; i < steps.length; i++) {
            var max = steps[i][0];
            var scale = Math.min(1, max / Math.max(img.width, img.height));
            var w = Math.max(1, Math.round(img.width * scale));
            var h = Math.max(1, Math.round(img.height * scale));
            var canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            var dataUrl = canvas.toDataURL('image/jpeg', steps[i][1]);
            if (dataUrl.length <= MAX_PHOTO_BYTES || i === steps.length - 1) {
              if (dataUrl.length > MAX_PHOTO_BYTES) {
                reject(new Error('Mesmo compactada, a foto ficou grande demais para enviar.'));
              } else resolve(dataUrl);
              return;
            }
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  };

  /* ---------- estado do Drive (honesto, antes da escolha) ---------- */
  async function driveStatus() {
    try {
      var session = window.EDDU_NEON_REFRESH_SESSION ? await window.EDDU_NEON_REFRESH_SESSION() : null;
      var token = typeof window.EDDU_NEON_GET_ACCESS_TOKEN === 'function'
        ? await window.EDDU_NEON_GET_ACCESS_TOKEN()
        : (session && ((session.session && session.session.token) || session.token || session.access_token));
      var res = await fetch('/api/drive/photo-upload', {
        credentials: 'same-origin',
        headers: token ? { Authorization: 'Bearer ' + token } : {}
      });
      var out = await res.json().catch(function () { return {}; });
      if (out && out.ok) return out;
      return { configured: null };
    } catch (e) { return { configured: null }; }
  }
  window.edduDriveStatus = driveStatus;

  function driveBannerHtml(status) {
    if (status && status.configured === true) {
      return '<div class="card"><b>☁️ Drive do salão ligado.</b><p class="sub">As fotos e o vídeo vão compactados para o Drive da conta do salão' +
        (status.folderConfigured ? ' (pasta das fotos configurada).' : ' — a pasta das fotos ainda não foi configurada, então vão para a raiz dessa conta.') + '</p></div>';
    }
    if (status && status.configured === false) {
      return '<div class="card"><b>⚠️ Drive do salão ainda não está ligado.</b><p class="sub">Você pode salvar a anamnese normalmente: a foto escolhida fica <b>pendente na ficha</b>, visível, para enviar depois com um toque quando o Drive for ligado. Ela não some e ninguém finge que enviou.</p></div>';
    }
    return '<div class="card"><p class="sub">Não foi possível confirmar agora se o Drive do salão está ligado. Se o envio falhar, a foto fica pendente na ficha para tentar de novo.</p></div>';
  }

  /* ---------- formulário da anamnese ---------- */
  function statusLabel(s){return ({confirmed:'Confirmado',confirmado:'Confirmado',requested:'Aguardando aprovação',rescheduled:'Reagendado',in_progress:'Em andamento',completed:'Concluído',cancelled:'Cancelado',canceled:'Cancelado',no_show:'Não compareceu',pending:'Pendente'})[String(s||'').toLowerCase()]||s;}
  var originalNewAnamnesis = window.newAnamnesis;
  window.newAnamnesis = function (n) {
    var c = typeof window.edduResolveClient === 'function' ? window.edduResolveClient(n) : null;
    if (!c) { if (typeof originalNewAnamnesis === 'function') return originalNewAnamnesis(n); say('Cliente não encontrado.'); return; }
    var today = new Date().toISOString().slice(0, 10);
    var appts = window.data && Array.isArray(window.data.appointments)
      ? window.data.appointments.filter(function (a) { return a && a.client_id === c.id; })
          .slice().sort(function (a, b) { return new Date(b.starts_at || 0) - new Date(a.starts_at || 0); })
      : [];
    var apptOptions = '<option value="">Sem atendimento específico</option>' + appts.map(function (a) {
      var d = String(a.starts_at || '').slice(0, 10);
      var label = (d ? new Date(d + 'T12:00:00').toLocaleDateString('pt-BR') : '—') + ' · ' +
        (a.service || a.service_name || 'Atendimento') + (a.status ? ' · ' + statusLabel(a.status) : '');
      return '<option value="' + esc(a.id) + '"' + (d === today ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
    var area = 'style="width:100%;margin-top:5px;border:1px solid #dcd0e3;border-radius:11px;padding:12px;font:inherit"';
    document.getElementById('view').innerHTML =
      '<h2>Nova anamnese — ' + esc(c.name) + '</h2>' +
      '<p class="sub">Fica registrada no Neon, vinculada à ficha e ao histórico deste atendimento.</p>' +
      '<div id="anamDriveBanner"><div class="card"><p class="sub">Conferindo o Drive do salão…</p></div></div>' +
      '<label>Atendimento do dia</label><select id="anamAppointment">' + apptOptions + '</select>' +
      '<h3>👀 O que o cliente vê</h3>' +
      '<label>Nota para o cliente <span style="font-weight:400;color:#7b7180">(aparece no app dele, com as fotos antes/depois)</span></label>' +
      '<input id="anamObjective" placeholder="Resultado, cuidados em casa, próxima etapa…">' +
      '<h3>🔒 Área exclusiva do profissional</h3>' +
      '<p class="sub">Nada desta área aparece no app do cliente.</p>' +
      '<label>Relato do dia — como está o cabelo hoje</label>' +
      '<textarea id="anamHairCondition" ' + area + ' placeholder="Textura, oleosidade, quebra, cor, comprimento, o que a cliente relatou…"></textarea>' +
      '<label>Análise profissional</label>' +
      '<textarea id="anamText" ' + area + ' placeholder="Avaliação técnica, observações e conduta"></textarea>' +
      '<label>Cor / fórmula utilizada</label>' +
      '<textarea id="anamFormula" ' + area + ' placeholder="Cor, tonalidade, fórmula, proporção, oxidante…"></textarea>' +
      '<label>Anotações do profissional</label>' +
      '<textarea id="anamPrivate" ' + area + ' placeholder="Anotações internas"></textarea>' +
      '<div class="attach-box"><b>📷 Antes e depois deste atendimento</b>' +
      '<p class="sub">Compactadas no aparelho e enviadas para o Drive do salão. Se o Drive não estiver ligado, ficam pendentes na ficha para enviar depois.</p>' +
      '<label>Foto antes</label><input id="anamBeforePhoto" type="file" accept="image/*">' +
      '<label>Foto depois</label><input id="anamAfterPhoto" type="file" accept="image/*">' +
      '<p class="sub" id="anamBaStatus"></p></div>' +
      '<div class="attach-box"><b>🎥 Vídeo do atendimento</b>' +
      '<p class="sub">Vídeo curto, de até 32 MB, para o mesmo Drive. Sem o Drive ligado, fica pendente na ficha.</p>' +
      '<input id="anamVideo" type="file" accept="video/*"><p class="sub" id="anamVideoStatus"></p></div>' +
      '<div class="attach-box"><b>📎 Outras fotos</b>' +
      '<p class="sub">Compactadas no aparelho. Sem o Drive ligado, ficam pendentes na ficha.</p>' +
      '<input id="anamFiles" type="file" accept="image/*" multiple></div>' +
      '<p class="sub" id="anamPhotoStatus"></p>' +
      '<button class="btn primary full" onclick="saveAnam(\'' + esc(c.id) + '\')">✓ Salvar anamnese</button>' +
      '<button class="btn full" onclick="clientFile(\'' + esc(c.id) + '\')">← Voltar à ficha</button>';
    driveStatus().then(function (status) {
      var host = document.getElementById('anamDriveBanner');
      if (host) host.innerHTML = driveBannerHtml(status);
    });
  };

  /* ---------- salvar: falha de mídia vira pendência, nunca some ---------- */
  window.saveAnam = async function (n) {
    var c = typeof window.edduResolveClient === 'function' ? window.edduResolveClient(n) : null;
    if (!c) { say('Cliente não encontrado.'); return; }
    var objectiveEl = document.getElementById('anamObjective');
    var objective = objectiveEl ? objectiveEl.value.trim() : '';
    if (!objective) { say('Informe a nota para o cliente (o que ele vai ler no app dele)'); return; }
    var setText = function (id, t) { var el = document.getElementById(id); if (el) el.textContent = t; };
    var refs = [];
    var pending = [];
    var apptEl = document.getElementById('anamAppointment');
    if (apptEl && apptEl.value) refs.push('appointment:' + apptEl.value);
    var hair = (document.getElementById('anamHairCondition') || {}).value || '';
    var analysisValue = (document.getElementById('anamText') || {}).value || '';
    var analysis = (hair.trim() ? 'Relato do dia: ' + hair.trim() + '\n' : '') + analysisValue;

    async function tryPhoto(kind, file, statusId) {
      if (!file) return;
      try {
        setText(statusId, 'Enviando ' + (PENDING_LABELS[kind] || 'foto').toLowerCase() + '…');
        var dataUrl = await window.edduCompressPhoto(file);
        var up = await window.edduUploadDrivePhoto(dataUrl, file.name);
        if (!up || !up.fileId) throw new Error('O Drive não confirmou o envio.');
        refs.push((kind === 'before' ? 'drive-before:' : kind === 'after' ? 'drive-after:' : 'drive:') + up.fileId);
        setText(statusId, (PENDING_LABELS[kind] || 'Foto') + ' enviada ao Drive ✓');
      } catch (e) {
        var msg = String((e && e.message) || e || '');
        refs.push(pendingRef(kind, file.name));
        pending.push(PENDING_LABELS[kind] || 'Foto');
        setText(statusId, msg.indexOf('DRIVE_NOT_CONFIGURED') >= 0
          ? (PENDING_LABELS[kind] || 'Foto') + ' pendente — Drive ainda não ligado. Fica na ficha para enviar depois.'
          : (PENDING_LABELS[kind] || 'Foto') + ' não enviada (' + msg + '). Fica pendente na ficha para tentar de novo.');
      }
    }

    var beforeFile = (document.getElementById('anamBeforePhoto') || {}).files;
    var afterFile = (document.getElementById('anamAfterPhoto') || {}).files;
    await tryPhoto('before', beforeFile && beforeFile[0], 'anamBaStatus');
    await tryPhoto('after', afterFile && afterFile[0], 'anamBaStatus');

    var videoInput = document.getElementById('anamVideo');
    var videoFile = videoInput && videoInput.files && videoInput.files[0];
    if (videoFile) {
      try {
        setText('anamVideoStatus', 'Enviando vídeo…');
        var vUp = await window.edduUploadDriveVideo(videoFile);
        if (!vUp || !vUp.fileId) throw new Error('O Drive não confirmou o envio do vídeo.');
        refs.push('drive-video:' + vUp.fileId);
        setText('anamVideoStatus', 'Vídeo enviado ao Drive ✓');
      } catch (e) {
        var vMsg = String((e && e.message) || e || '');
        refs.push(pendingRef('video', videoFile.name));
        pending.push('Vídeo do atendimento');
        setText('anamVideoStatus', vMsg.indexOf('DRIVE_NOT_CONFIGURED') >= 0
          ? 'Vídeo pendente — Drive ainda não ligado. Fica na ficha para enviar depois.'
          : 'Vídeo não enviado (' + vMsg + '). Fica pendente na ficha para tentar de novo.');
      }
    }

    var extraInput = document.getElementById('anamFiles');
    var extras = extraInput && extraInput.files ? Array.prototype.slice.call(extraInput.files) : [];
    for (var k = 0; k < extras.length; k++) {
      await tryPhoto('photo', extras[k], 'anamPhotoStatus');
    }

    try {
      if (!window.EDDU_NEON_API) throw new Error('Neon indisponível.');
      await window.EDDU_NEON_API.insert('anamneses', {
        client_id: c.id,
        objective: objective,
        analysis: analysis,
        private_formula: (document.getElementById('anamFormula') || {}).value || '',
        private_notes: (document.getElementById('anamPrivate') || {}).value || '',
        files: refs
      });
      var sent = refs.filter(function (r) { return String(r).indexOf('drive') === 0; }).length;
      say('Anamnese salva no Neon' +
        (sent ? ' com ' + sent + ' mídia(s) no Drive' : '') +
        (pending.length ? '. Pendente na ficha: ' + pending.join(', ') + ' — envie quando o Drive estiver ligado.' : '.'));
      if (window.EDDU_NEON_SYNC) { try { await window.EDDU_NEON_SYNC(); } catch (e) { /* ficha relê do estado */ } }
      setTimeout(function () { window.clientFile(c.id); }, 350);
    } catch (e) {
      say('Não foi possível salvar a anamnese: ' + String((e && e.message) || e));
    }
  };

  /* ---------- tentar de novo uma pendência ---------- */
  window.edduRetryPendingMedia = async function (anamnesisId, marker, input) {
    var file = input && input.files && input.files[0];
    if (!file) return;
    var parsed = parsePending(marker);
    if (!parsed) { say('Pendência não reconhecida.'); return; }
    var row = (window.data && Array.isArray(window.data.anamneses) ? window.data.anamneses : [])
      .find(function (x) { return x && String(x.id) === String(anamnesisId); });
    if (!row) { say('Anamnese não encontrada. Atualize a ficha e tente de novo.'); return; }
    try {
      say('Enviando ' + parsed.label.toLowerCase() + '…');
      var newRef;
      if (parsed.kind === 'video') {
        var vUp = await window.edduUploadDriveVideo(file);
        if (!vUp || !vUp.fileId) throw new Error('O Drive não confirmou o envio do vídeo.');
        newRef = 'drive-video:' + vUp.fileId;
      } else {
        var dataUrl = await window.edduCompressPhoto(file);
        var up = await window.edduUploadDrivePhoto(dataUrl, file.name);
        if (!up || !up.fileId) throw new Error('O Drive não confirmou o envio.');
        newRef = (parsed.kind === 'before' ? 'drive-before:' : parsed.kind === 'after' ? 'drive-after:' : 'drive:') + up.fileId;
      }
      var files = refsOf(row).map(function (r) { return r === marker ? newRef : r; });
      await window.EDDU_NEON_API.update('anamneses', row.id, { files: files });
      row.files = files;
      say(parsed.label + ' enviada ao Drive ✓');
      if (window.EDDU_NEON_SYNC) { try { await window.EDDU_NEON_SYNC(); } catch (e) { /* estado local já atualizado */ } }
      window.clientFile(row.client_id);
    } catch (e) {
      var msg = String((e && e.message) || e || '');
      say(msg.indexOf('DRIVE_NOT_CONFIGURED') >= 0
        ? 'O Drive do salão ainda não está ligado — a pendência continua na ficha, sem se perder.'
        : 'Não foi possível enviar agora: ' + msg + '. A pendência continua na ficha.');
    }
  };

  function pendingHtml(row) {
    var pend = refsOf(row).filter(function (r) { return parsePending(r); });
    if (!pend.length) return '';
    return '<div class="card"><b>⏳ Mídia pendente de envio ao Drive</b>' +
      '<p class="sub">Escolha o arquivo de novo para enviar agora. Enquanto não enviar, a pendência continua aqui — nada se perde em silêncio.</p>' +
      pend.map(function (marker) {
        var p = parsePending(marker);
        var accept = p.kind === 'video' ? 'video/*' : 'image/*';
        return '<label>' + esc(p.label) + ' — ' + esc(p.filename) + '</label>' +
          '<input type="file" accept="' + accept + '" onchange="edduRetryPendingMedia(\'' + esc(row.id) + '\',\'' +
          esc(marker).replace(/'/g, '&#39;') + '\',this)">';
      }).join('') + '</div>';
  }

  /* ---------- ficha: aviso de pendências por cima da tela original ---------- */
  var originalClientFile = window.clientFile;
  if (typeof originalClientFile === 'function') {
    window.clientFile = function (n) {
      var result = originalClientFile.apply(this, arguments);
      try {
        var c = typeof window.edduResolveClient === 'function' ? window.edduResolveClient(n) : null;
        if (!c) return result;
        var rows = anamnesesOf(c.id);
        var totalPending = rows.reduce(function (sum, r) { return sum + pendingOf(r).length; }, 0);
        var view = document.getElementById('view');
        if (view && totalPending) {
          var banner = document.createElement('div');
          banner.className = 'card';
          banner.innerHTML = '<b>⏳ ' + totalPending + ' mídia(s) pendente(s) de envio ao Drive</b>' +
            '<p class="sub">Abra a anamnese no histórico abaixo e toque em escolher o arquivo para enviar agora. A pendência fica registrada até ser enviada.</p>';
          view.insertBefore(banner, view.children[1] || null);
        }
      } catch (e) { /* aviso é aditivo; a ficha original já está na tela */ }
      return result;
    };
  }

  /* ---------- detalhe da anamnese (profissional: tudo; com pendências) ---------- */
  var originalOpenHistory = window.openHistory;
  window.openHistory = function (n, i) {
    var visits = window.__EDDU_CLIENT_VISITS || [];
    var h = visits[Number(i)];
    if (!h || h.kind !== 'anamnesis') {
      if (typeof originalOpenHistory === 'function') return originalOpenHistory.apply(this, arguments);
      return undefined;
    }
    var c = typeof window.edduResolveClient === 'function' ? window.edduResolveClient(n) : null;
    var row = (window.data && Array.isArray(window.data.anamneses) ? window.data.anamneses : [])
      .find(function (x) { return x && String(x.id) === String(h.id); }) || h;
    var files = refsOf(row);
    var beforeRef = files.find(function (r) { return String(r).indexOf('drive-before:') === 0; });
    var afterRef = files.find(function (r) { return String(r).indexOf('drive-after:') === 0; });
    var videoRef = files.find(function (r) { return String(r).indexOf('drive-video:') === 0; });
    var photos = files.filter(function (r) { return String(r).indexOf('drive:') === 0; });
    var when = row.created_at ? new Date(row.created_at).toLocaleString('pt-BR') : '—';
    var baHtml = (beforeRef || afterRef)
      ? '<div class="grid2">' +
        (beforeRef ? '<div><b>Antes</b><img data-eddu-photo="' + esc(beforeRef) + '" src="" alt="Foto antes" style="width:100%;border-radius:12px;display:block;margin-top:4px"></div>' : '') +
        (afterRef ? '<div><b>Depois</b><img data-eddu-photo="' + esc(afterRef) + '" src="" alt="Foto depois" style="width:100%;border-radius:12px;display:block;margin-top:4px"></div>' : '') +
        '</div>'
      : '';
    var photosHtml = photos.length
      ? '<div class="grid2">' + photos.map(function (r) {
          return '<img data-eddu-photo="' + esc(r) + '" src="" alt="Foto do atendimento" style="width:100%;border-radius:12px;display:block">';
        }).join('') + '</div>'
      : '';
    document.getElementById('view').innerHTML =
      '<h2>Anamnese</h2><p class="sub"><b>Registro:</b> ' + esc(when) + (c ? ' · <b>Cliente:</b> ' + esc(c.name) : '') + '</p>' +
      '<div class="card"><b>👀 Nota para o cliente</b><p class="sub">' + esc(row.objective || '—') + '</p>' + baHtml +
      (videoRef ? '<video data-eddu-photo="' + esc(videoRef) + '" controls preload="none" style="width:100%;border-radius:12px;margin-top:8px"></video>' : '') +
      photosHtml + '</div>' +
      '<div class="card"><b>🔒 Área exclusiva do profissional</b>' +
      (row.analysis ? '<p class="sub"><b>Relato do dia / análise:</b><br>' + esc(row.analysis).replace(/\n/g, '<br>') + '</p>' : '') +
      (row.private_formula ? '<p class="sub"><b>Cor / fórmula:</b><br>' + esc(row.private_formula).replace(/\n/g, '<br>') + '</p>' : '') +
      (row.private_notes ? '<p class="sub"><b>Anotações:</b><br>' + esc(row.private_notes).replace(/\n/g, '<br>') + '</p>' : '') +
      (!row.analysis && !row.private_formula && !row.private_notes ? '<p class="sub">Nenhum registro exclusivo nesta anamnese.</p>' : '') +
      '</div>' +
      pendingHtml(row) +
      (c ? '<button class="btn primary full" onclick="clientFile(\'' + esc(c.id) + '\')">← Voltar à ficha</button>' : '');
    setTimeout(function () { if (window.edduFillPhotoImgs) window.edduFillPhotoImgs(); }, 60);
    return undefined;
  };

  /* ---------- visão do cliente: só a parte dele ---------- */
  if (window.views) {
    window.views.clientAnamnesis = function () {
      var id = window.__EDDU_CLIENT_PREVIEW_ID ||
        (window.__EDDU_CLIENT_DATA && window.__EDDU_CLIENT_DATA.client && window.__EDDU_CLIENT_DATA.client.id) || null;
      if (!id) {
        return '<h2>Anamnese e histórico</h2><p class="sub">Entre com a sua conta de cliente para ver os seus registros.</p><button class="btn full" onclick="closeSheet()">Fechar</button>';
      }
      var client = window.data && Array.isArray(window.data.clients)
        ? window.data.clients.find(function (x) { return x.id === id; }) : null;
      var name = client ? client.name
        : (window.__EDDU_CLIENT_PREVIEW_NAME ||
           (window.__EDDU_CLIENT_DATA && window.__EDDU_CLIENT_DATA.client && window.__EDDU_CLIENT_DATA.client.name) || '');
      var anams = anamnesesOf(id);
      var appts = window.data && Array.isArray(window.data.appointments)
        ? window.data.appointments.filter(function (a) { return a && a.client_id === id; })
            .slice().sort(function (a, b) { return new Date(b.starts_at || 0) - new Date(a.starts_at || 0); })
        : [];
      setTimeout(function () { if (window.edduFillPhotoImgs) window.edduFillPhotoImgs(); }, 60);
      var cards = anams.map(function (a) {
        var files = refsOf(a);
        var apptRef = files.find(function (r) { return String(r).indexOf('appointment:') === 0; });
        var appt = apptRef ? appts.find(function (x) { return x.id === String(apptRef).slice('appointment:'.length); }) : null;
        var beforeRef = files.find(function (r) { return String(r).indexOf('drive-before:') === 0; });
        var afterRef = files.find(function (r) { return String(r).indexOf('drive-after:') === 0; });
        var videoRef = files.find(function (r) { return String(r).indexOf('drive-video:') === 0; });
        var photos = files.filter(function (r) { return String(r).indexOf('drive:') === 0; });
        var baHtml = (beforeRef || afterRef)
          ? '<div class="grid2">' +
            (beforeRef ? '<div><b>Antes</b><img data-eddu-photo="' + esc(beforeRef) + '" src="" alt="Foto antes" style="width:100%;border-radius:12px;display:block;margin-top:4px"></div>' : '') +
            (afterRef ? '<div><b>Depois</b><img data-eddu-photo="' + esc(afterRef) + '" src="" alt="Foto depois" style="width:100%;border-radius:12px;display:block;margin-top:4px"></div>' : '') +
            '</div>'
          : '';
        var photosHtml = photos.length
          ? '<div class="grid2">' + photos.map(function (r) {
              return '<img data-eddu-photo="' + esc(r) + '" src="" alt="Foto do atendimento" style="width:100%;border-radius:12px;display:block">';
            }).join('') + '</div>'
          : '';
        return '<div class="card"><div class="row"><span><b>' +
          (a.created_at ? esc(new Date(a.created_at).toLocaleDateString('pt-BR')) : '—') + '</b></span></div>' +
          (appt ? '<p class="sub">📅 Atendimento de ' +
            esc(new Date(String(appt.starts_at || '').slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR')) +
            ' · ' + esc(appt.service || appt.service_name || 'Atendimento') + '</p>' : '') +
          '<p class="sub">' + esc(a.objective || '') + '</p>' + baHtml + photosHtml +
          (videoRef ? '<video data-eddu-photo="' + esc(videoRef) + '" controls preload="none" style="width:100%;border-radius:12px;margin-top:8px"></video>' : '') +
          '</div>';
      }).join('');
      return '<h2>Anamnese e histórico</h2>' +
        '<p class="sub">As notas e fotos que o profissional preparou para você em cada atendimento.</p>' +
        '<div class="card"><div class="row"><span>Cliente</span><b>' + esc(name || '—') + '</b></div>' +
        '<div class="row"><span>Registros</span><b>' + anams.length + '</b></div></div>' +
        (anams.length ? '<h3>Seus atendimentos</h3>' + cards
          : '<div class="card"><b>Nenhum registro ainda.</b><p class="sub">Depois do primeiro atendimento com registro do profissional, a nota e as fotos aparecem aqui.</p></div>') +
        '<div class="action-row"><button class="btn" onclick="openSheet(\'documents\')">← Documentos</button></div>';
    };

    /* Galeria antes/depois do profissional: registro sem foto no Drive
       mostra a pendência com caminho para enviar (antes era só texto). */
    var originalGallery = window.views.beforeAfterGallery;
    window.views.beforeAfterGallery = function () {
      var cur = window.__EDDU_CURRENT_CLIENT || null;
      var id = cur && cur.id ? cur.id : null;
      var rows = id && window.data && Array.isArray(window.data.beforeAfterGallery)
        ? window.data.beforeAfterGallery.filter(function (x) { return x && x.client_id === id; }) : [];
      var missing = rows.filter(function (x) { return !x.before_ref || !x.after_ref || !x.collage_ref; });
      var html = typeof originalGallery === 'function' ? originalGallery() : '';
      if (!missing.length) return html;
      var retry = '<h3>⏳ Fotos pendentes de envio ao Drive</h3>' + missing.map(function (x) {
        var fields = [['before_ref', 'Foto antes'], ['after_ref', 'Foto depois'], ['collage_ref', 'Colagem']]
          .filter(function (pair) { return !x[pair[0]]; });
        return '<div class="card"><b>' + esc(x.title || 'Antes e depois') + '</b>' +
          '<p class="sub">Escolha o arquivo para enviar agora. A pendência continua registrada até ser enviada.</p>' +
          fields.map(function (pair) {
            return '<label>' + esc(pair[1]) + '</label>' +
              '<input type="file" accept="image/*" onchange="edduRetryGalleryPhoto(\'' + esc(x.id) + '\',\'' + pair[0] + '\',this)">';
          }).join('') + '</div>';
      }).join('');
      return html + retry;
    };
  }

  window.edduRetryGalleryPhoto = async function (rowId, field, input) {
    var file = input && input.files && input.files[0];
    if (!file || ['before_ref', 'after_ref', 'collage_ref'].indexOf(field) < 0) return;
    try {
      say('Enviando foto…');
      var dataUrl = await window.edduCompressPhoto(file);
      var up = await window.edduUploadDrivePhoto(dataUrl, file.name);
      if (!up || !up.fileId) throw new Error('O Drive não confirmou o envio.');
      var patch = {};
      patch[field] = 'drive:' + up.fileId;
      await window.EDDU_NEON_API.update('before_after_gallery', rowId, patch);
      say('Foto enviada ao Drive ✓');
      if (window.EDDU_NEON_SYNC) { try { await window.EDDU_NEON_SYNC(); } catch (e) { /* galeria relê */ } }
      if (typeof window.openSheet === 'function') window.openSheet('beforeAfterGallery');
    } catch (e) {
      var msg = String((e && e.message) || e || '');
      say(msg.indexOf('DRIVE_NOT_CONFIGURED') >= 0
        ? 'O Drive do salão ainda não está ligado — a pendência continua na galeria, sem se perder.'
        : 'Não foi possível enviar agora: ' + msg + '. A pendência continua na galeria.');
    }
  };
})();
