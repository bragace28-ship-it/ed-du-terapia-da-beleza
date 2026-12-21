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
      return '<div class="card"><b>⚠️ Drive do salão ainda não está ligado.</b><p class="sub">Você pode salvar a anamnese normalmente: a foto escolhida fica <b>pendente na ficha</b>, visível, para enviar depois com um toque quando o Drive for ligado. Ela não some e ninguém finge que enviou.</p><button type="button" class="btn full" onclick="openSheet(\'driveConnection\')">☁️ Ver o passo a passo para ligar o Drive</button></div>';
    }
    return '<div class="card"><p class="sub">Não foi possível confirmar agora se o Drive do salão está ligado. Se o envio falhar, a foto fica pendente na ficha para tentar de novo.</p></div>';
  }

  /* Coloração do dia: numeração completa 1.0–12.x, reflexos .0–.8 e
     duplos, corretores/neutralizadores e oxidante (21/12). Salva na
     fórmula privada como linha estruturada "Numeração: X.Y + …". */
  var COLOR_HEIGHTS = [[1,'Preto'],[2,'Castanho escuríssimo'],[3,'Castanho escuro'],[4,'Castanho médio'],[5,'Castanho claro'],[6,'Loiro escuro'],[7,'Loiro médio'],[8,'Loiro claro'],[9,'Loiro claríssimo'],[10,'Loiro claríssimo especial'],[11,'Superclareador'],[12,'Superclareador especial']];
  var COLOR_REFLEXES = [['0','Natural'],['1','Acinzentado'],['2','Irisado'],['3','Dourado'],['4','Acobreado'],['5','Acaju'],['6','Vermelho'],['7','Marrom'],['8','Pérola'],['11','Cinza intenso'],['22','Irisado intenso'],['33','Dourado intenso'],['44','Cobre intenso'],['66','Vermelho intenso'],['71','Marrom acinzentado'],['73','Marrom dourado'],['31','Dourado acinzentado'],['13','Cinza dourado']];
  var COLOR_CORRECTORS = ['0.1 corretor cinza/azul','0.2 corretor irisado/violeta','0.3 corretor dourado/amarelo','0.4 corretor cobre/laranja','0.5 corretor acaju','0.6 corretor vermelho','0.7 corretor marrom','0.8 corretor pérola','0.11 neutralizador azul intenso','0.22 neutralizador violeta intenso','000 reforçador de clareamento','Tonalizante (sem amônia)','Descolorante/pó descolorante'];
  function colorNumberSelectHtml() {
    return '<select id="anamColorNumber"><option value="">Sem coloração hoje / não registrar</option>' +
      COLOR_HEIGHTS.map(function (h) {
        return '<optgroup label="' + h[0] + '.x — ' + esc(h[1]) + '">' + COLOR_REFLEXES.map(function (r) {
          var n = h[0] + '.' + r[0];
          return '<option value="' + n + '">' + n + ' — ' + esc(h[1]) + ' ' + esc(r[1].toLowerCase()) + '</option>';
        }).join('') + '</optgroup>';
      }).join('') + '</select>';
  }
  window.edduColorNumberSelectHtml = colorNumberSelectHtml;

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
      '<button type="button" class="btn primary full" style="padding:18px;font-size:16px;font-weight:800;border-radius:16px;margin:12px 0 4px" onclick="window.EDDU_CONCEITO_FICHA_OPEN?window.EDDU_CONCEITO_FICHA_OPEN(\'conceitoAuraPro\',\'' + esc(c.id) + '\'):toast(\'Análise da Aura ainda carregando — tente de novo em instantes.\')">✦ Análise físico-química da Aura</button>' +
      '<p class="sub" style="text-align:center;margin:0">Tricologia + estrutura + ficha + cards da cliente = resultado final</p>' +
      '<h3>👀 O que o cliente vê</h3>' +
      '<label>Nota para o cliente <span style="font-weight:400;color:#7b7180">(aparece no app dele, com as fotos antes/depois)</span></label>' +
      '<input id="anamObjective" placeholder="Resultado, cuidados em casa, próxima etapa…">' +
      '<h3>🔒 Área exclusiva do profissional</h3>' +
      '<p class="sub">Nada desta área aparece no app do cliente.</p>' +
      '<label>Relato do dia — como está o cabelo hoje</label>' +
      '<textarea id="anamHairCondition" ' + area + ' placeholder="Textura, oleosidade, quebra, cor, comprimento, o que a cliente relatou…"></textarea>' +
      '<label>Análise profissional</label>' +
      '<textarea id="anamText" ' + area + ' placeholder="Avaliação técnica, observações e conduta"></textarea>' +
      '<label>Coloração feita hoje — numeração (1.0 a 12.x, reflexos .0–.8 e duplos)</label>' + colorNumberSelectHtml() +
      '<label>Corretor / neutralizador</label><select id="anamColorCorrector"><option value="">Nenhum</option>' +
      COLOR_CORRECTORS.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select>' +
      '<label>Oxidante</label><select id="anamOxidant"><option value="">Não registrar</option>' +
      ['6 vol (1,8%)','10 vol (3%)','20 vol (6%)','30 vol (9%)','40 vol (12%)'].map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select>' +
      '<label>Cor / fórmula utilizada (detalhes)</label>' +
      '<textarea id="anamFormula" ' + area + ' placeholder="Proporção, marca da tinta, tempo de pausa, observações…"></textarea>' +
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
        private_formula: (function () {
          var numEl = document.getElementById('anamColorNumber');
          var corrEl = document.getElementById('anamColorCorrector');
          var oxEl = document.getElementById('anamOxidant');
          var detail = ((document.getElementById('anamFormula') || {}).value || '').trim();
          var line = numEl && numEl.value
            ? 'Numeração: ' + numEl.value + (corrEl && corrEl.value ? ' + ' + corrEl.value : '') + (oxEl && oxEl.value ? ' · oxidante ' + oxEl.value : '')
            : '';
          return [line, detail].filter(Boolean).join('\n');
        })(),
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

  /* ---------- ligações: Google Drive (fotos/vídeos) ----------
     Caminho pronto no app, estado honesto: quem diz "ligado" é só o
     backend (GET /api/drive/photo-upload -> configured:true). Sem isso,
     a tela mostra o passo exato do Carlos (OAuth uma única vez) e nunca
     finge ligação. Segredo nunca passa pelo chat nem por esta tela:
     vai direto do painel do Google para o painel da Cloudflare. */
  var DRIVE_CONNECTION_STEPS = [
    '1. Na conta Google DO SALÃO (a que vai guardar as fotos), abra drive.google.com e crie a pasta “ED & DU — Fotos das clientes”. Abra a pasta e copie o trecho final do endereço, depois de /folders/ — esse é o GOOGLE_DRIVE_FOLDER_ID.',
    '2. Abra console.cloud.google.com com a mesma conta e crie um projeto (ex.: “ED & DU Drive”). Ativar a API do Drive e criar a credencial OAuth não pede cartão nem plano pago: é o caminho gratuito do Google para ligar o Drive; o espaço usado é o da conta do salão.',
    '3. No projeto: APIs e serviços → Biblioteca → procure “Google Drive API” → Ativar.',
    '4. APIs e serviços → Tela de consentimento OAuth → Externo → nome do app “ED & DU”, e-mail de suporte da conta do salão → Salvar. Depois clique em Publicar app / Em produção: se ficar em “Teste”, o Google faz a autorização expirar em cerca de 7 dias e as fotos param de subir.',
    '5. APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth → tipo “Aplicativo da Web” → em URIs de redirecionamento autorizados adicione exatamente: https://developers.google.com/oauthplayground → Criar. Guarde o Client ID e o Client Secret que o Google mostra (não mande no chat).',
    '6. Abra developers.google.com/oauthplayground → engrenagem (canto superior direito) → marque “Use your own OAuth credentials” → cole o Client ID e o Client Secret do passo 5.',
    '7. Ainda no OAuth Playground, no campo de escopo da esquerda cole exatamente https://www.googleapis.com/auth/drive → Authorize APIs → entre com a conta Google do salão e aceite. O escopo é o do Drive porque a pasta foi criada à mão no passo 1 e o app precisa gravar nela e baixar a foto depois. Se aparecer aviso de app não verificado, é o seu próprio projeto: Avançado → Acessar ED & DU.',
    '8. Clique em “Exchange authorization code for tokens” e copie o Refresh token que aparece. Ele é a chave permanente do app no Drive: não mande no chat, não cole em documento compartilhado.',
    '9. Na Cloudflare: Workers & Pages → projeto ed-du-terapia-da-beleza → Settings → Variables and Secrets → ambiente Production → adicione GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET (como Secret), GOOGLE_DRIVE_REFRESH_TOKEN (como Secret) e GOOGLE_DRIVE_FOLDER_ID (o do passo 1) → Save e faça um novo deploy (Deployments → Retry deployment ou próximo deploy) para valer.',
    '10. Volte aqui (Configurações → Ligações → Google Drive) e toque em “Conferir agora”: tem que dizer “Drive ligado”. Depois abra uma anamnese com foto pendente na ficha e toque em enviar — foto/vídeo sobem para a pasta do passo 1 e a pendência some da ficha.'
  ];
  window.edduDriveConnectionSteps = DRIVE_CONNECTION_STEPS;

  function driveConnectionHtml(status) {
    var head;
    if (status && status.configured === true) {
      head = '<div class="card"><b>☁️ Drive ligado.</b><p class="sub">O servidor confirmou as credenciais do Drive' +
        (status.folderConfigured ? ' e a pasta das fotos está configurada.' : ', mas a pasta das fotos (GOOGLE_DRIVE_FOLDER_ID) ainda não foi configurada — as mídias vão para a raiz da conta do salão.') +
        ' Fotos antes/depois e vídeos da anamnese sobem para essa conta; no Neon fica só a referência.</p></div>';
    } else if (status && status.configured === false) {
      head = '<div class="card"><b>⚠️ Drive ainda NÃO está ligado.</b><p class="sub">Ninguém está fingindo ligação: sem o OAuth abaixo, foto/vídeo escolhido fica <b>pendente na ficha</b> da cliente, visível, para enviar com um toque depois que ligar. Faça o passo a passo uma única vez:</p></div>';
    } else {
      head = '<div class="card"><p class="sub">Conferindo com o servidor se o Drive está ligado…</p></div>';
    }
    var steps = DRIVE_CONNECTION_STEPS.map(function (step) {
      return '<div class="card" style="margin:8px 0"><p class="sub" style="margin:0">' + esc(step) + '</p></div>';
    }).join('');
    return '<h2>Ligações — Google Drive</h2>' +
      '<p class="sub">Fotos antes/depois e vídeos das clientes no Drive da conta do salão. O app já sabe enviar, baixar e guardar a pendência; falta só a autorização única do Google (OAuth) e as variáveis na Cloudflare.</p>' +
      '<div id="edduDriveConnStatus">' + head + '</div>' +
      '<button type="button" class="btn primary full" onclick="window.edduDriveCheckNow&&window.edduDriveCheckNow()">↻ Conferir agora se ligou</button>' +
      '<h3>Passo a passo do Carlos (uma vez só)</h3>' + steps +
      '<div class="card"><b>Nomes exatos das variáveis (Cloudflare → Production)</b>' +
      '<p class="sub">GOOGLE_DRIVE_CLIENT_ID<br>GOOGLE_DRIVE_CLIENT_SECRET (Secret)<br>GOOGLE_DRIVE_REFRESH_TOKEN (Secret)<br>GOOGLE_DRIVE_FOLDER_ID</p>' +
      '<button type="button" class="btn full" onclick="window.edduDriveCopyVars&&window.edduDriveCopyVars()">Copiar os nomes das variáveis</button>' +
      '<p class="sub">Segredo nunca vai no chat: do painel do Google direto para o painel da Cloudflare, no projeto <b>ed-du-terapia-da-beleza</b> (não no projeto antigo de teste).</p></div>' +
      '<button type="button" class="btn full" onclick="openSheet(\'settings\')">← Configurações</button>';
  }
  window.edduDriveConnectionHtml = driveConnectionHtml;
  window.edduDriveCheckNow = function () {
    var host = document.getElementById('edduDriveConnStatus');
    if (host) host.innerHTML = '<div class="card"><p class="sub">Conferindo com o servidor se o Drive está ligado…</p></div>';
    return driveStatus().then(function (status) {
      var el = document.getElementById('edduDriveConnStatus');
      if (el) {
        var tmp = document.createElement('div');
        tmp.innerHTML = driveConnectionHtml(status);
        var fresh = tmp.querySelector('#edduDriveConnStatus');
        if (fresh) el.innerHTML = fresh.innerHTML;
      }
      say(status && status.configured === true ? 'Drive ligado ✓'
        : status && status.configured === false ? 'Drive ainda não está ligado — siga o passo a passo.'
        : 'Não consegui confirmar o estado do Drive agora.');
      return status;
    });
  };
  window.edduDriveCopyVars = function () {
    var text = 'GOOGLE_DRIVE_CLIENT_ID\nGOOGLE_DRIVE_CLIENT_SECRET\nGOOGLE_DRIVE_REFRESH_TOKEN\nGOOGLE_DRIVE_FOLDER_ID';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { say('Nomes das variáveis copiados.'); },
        function () { say('Não consegui copiar — os nomes estão escritos na tela.'); });
    } else say('Não consegui copiar — os nomes estão escritos na tela.');
  };

  function installDriveConnection() {
    if (!window.views || window.views.__edduDriveConnectionInstalled) return;
    window.views.__edduDriveConnectionInstalled = true;
    window.views.driveConnection = function () {
      setTimeout(function () { if (window.edduDriveCheckNow) window.edduDriveCheckNow(); }, 60);
      return driveConnectionHtml(null);
    };
    var priorSettings = window.views.settings;
    if (typeof priorSettings === 'function') {
      window.views.settings = function () {
        var html = String(priorSettings.apply(this, arguments));
        if (String(window.__EDDU_USER_ROLE || '').toLowerCase() === 'client') return html;
        if (html.indexOf('driveConnection') >= 0) return html;
        return html + '<div class="option" onclick="openSheet(\'driveConnection\')" style="cursor:pointer"><span><b>Ligações — Google Drive (fotos/vídeos)</b><small>Estado real + passo a passo OAuth para ligar</small></span>›</div>';
      };
    }
  }
  installDriveConnection();
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('DOMContentLoaded', installDriveConnection);
  }
})();
