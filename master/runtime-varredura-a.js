/* ED & DU — Varredura completa, área A: navegação/documentos/agenda
   (15/12/2026). Runtime aditivo sobre o master travado (index.html não
   muda), carregado por último para envolver as telas efetivas:
   1. Documentos visível: card no menu Mais, Termos aposentando o
      termsManager fictício, grade de ações na ficha logo abaixo do
      cadastro e tela Documentos da equipe com guia/termo no topo.
   2. Bloqueio de agenda: hidrata date/start/end de starts_at/ends_at
      (não some ao recarregar), salva aguardando o Neon, profissional
      opcional com aviso quando bloqueia todos e desbloqueio real.
   3. Agendamento manual respeita as mesmas regras da IA do WhatsApp:
      expediente, descanso de 15 min, bloqueio e reserva aguardando
      aprovação — com o motivo na tela, sem gravar por cima.
   4. Sino marca lida ao abrir a lista (PATCH read_at; cliente pela
      rota do dashboard, equipe pela API de dados).
   5. Meta sem número inventado e um critério só (faturamento pago),
      igual na home e no Desempenho.
   Neon é a única autoridade: nada aqui grava em armazenamento local. */
(function () {
  'use strict';
  window.EDDU_VARREDURA_A_RUNTIME_READY = true;

  var REST_MINUTES = 15;
  /* Mesmo expediente padrão de functions/api/_lib/agenda-availability.js
     (AGENDA_DEFAULTS.workingHours): seg–sáb 09:00–19:00, domingo fechado.
     Se o painel mudar AGENDA_EXPEDIENTE_JSON, atualizar aqui também. */
  var WORKING_HOURS = { 0: null, 1: ['09:00', '19:00'], 2: ['09:00', '19:00'], 3: ['09:00', '19:00'], 4: ['09:00', '19:00'], 5: ['09:00', '19:00'], 6: ['09:00', '19:00'] };

  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  };
  var say = function (t) { if (typeof window.toast === 'function') window.toast(t); };
  var money = function (v) { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0); };
  var rows = function (key) { return (window.data && Array.isArray(window.data[key])) ? window.data[key] : []; };
  var isClientMode = function () { return window.__EDDU_USER_ROLE === 'client' || !!window.__EDDU_CLIENT_PREVIEW_ID; };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var localDay = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var localTime = function (d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  var minutesOf = function (hhmm) {
    var m = /^([01]\d|2[0-3]):([0-5]\d)/.exec(String(hhmm || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };

  /* ================= 2. bloqueio: hidratação =================
     O Neon devolve agenda_blocks com starts_at/ends_at; as telas da
     agenda leem b.date/b.start/b.end. Sem hidratar, o bloqueio salvo
     "sumia" ao recarregar. Hidrata no lugar, sem apagar o original. */
  function hydrateBlock(block, professionals) {
    if (!block || typeof block !== 'object') return block;
    var start = block.starts_at ? new Date(block.starts_at) : null;
    var end = block.ends_at ? new Date(block.ends_at) : null;
    if (start && Number.isFinite(start.getTime())) {
      if (!block.date) block.date = localDay(start);
      if (!block.start) block.start = localTime(start);
    }
    if (end && Number.isFinite(end.getTime()) && !block.end) block.end = localTime(end);
    if (!block.professional && block.professional_id && Array.isArray(professionals)) {
      var p = professionals.filter(function (x) { return String(x.id) === String(block.professional_id); })[0];
      if (p) block.professional = p.name;
    }
    return block;
  }
  function hydrateBlocks() {
    var professionals = rows('professionals');
    rows('blocks').forEach(function (b) { hydrateBlock(b, professionals); });
    return rows('blocks');
  }
  function blockAppliesTo(block, professionalId) {
    return !block.professional_id || !professionalId || String(block.professional_id) === String(professionalId);
  }
  function blockLabel(block) {
    hydrateBlock(block, rows('professionals'));
    var day = block.date ? new Date(block.date + 'T12:00:00').toLocaleDateString('pt-BR') : '—';
    return day + ' · ' + (block.start || '—') + '–' + (block.end || '—') + ' · ' +
      (block.reason || 'Bloqueio de agenda') + ' · ' +
      (block.professional_id ? (block.professional || 'profissional') : 'todos os profissionais');
  }

  /* ================= 3. regra do agendamento manual =================
     Carlos (22/12/2026): a equipe atende clientes SIMULTANEAMENTE.
     Descanso de 15 min é só sugestão para fins de agendamento/encaixe
     (disponibilidade da IA e sugestões), NUNCA trava editar/aprovar/
     salvar. Sobreposição e descanso viram aviso; só bloqueio de agenda
     cadastrado e expediente continuam barrando o manual. */
  function reservationMarker(notes) {
    var m = /\[whatsapp-ia:([a-z-]+)((?:\s+[^\]]*)?)\]/.exec(String(notes || ''));
    if (!m) return null;
    var fields = {};
    String(m[2] || '').trim().split(/\s+/).filter(Boolean).forEach(function (pair) {
      var eq = pair.indexOf('=');
      if (eq > 0) fields[pair.slice(0, eq)] = pair.slice(eq + 1);
    });
    return { state: m[1], fields: fields };
  }
  function appointmentOccupies(apt, nowMs) {
    var status = String((apt && apt.status) || '').toLowerCase();
    if (['confirmed', 'confirmado', 'rescheduled', 'in_progress', 'completed'].indexOf(status) >= 0) return 'atendimento';
    if (status === 'requested' || status === 'pendente') {
      var marker = reservationMarker(apt.notes);
      if (marker && marker.state === 'recusada') return null;
      if (marker && marker.state === 'aguardando-aprovacao') {
        var expires = Date.parse(marker.fields.expira || '');
        if (Number.isFinite(expires) && expires <= nowMs) return null;
        return 'reserva-ia';
      }
      if (marker && marker.state === 'aprovada') return 'atendimento';
      return 'pendente';
    }
    return null;
  }
  function aptWindow(apt) {
    var date = apt.date || (apt.starts_at ? localDay(new Date(apt.starts_at)) : '');
    var start = apt.start || (apt.starts_at ? localTime(new Date(apt.starts_at)) : '');
    var end = apt.end || (apt.ends_at ? localTime(new Date(apt.ends_at)) : '');
    return { date: String(date).slice(0, 10), start: start, end: end };
  }
  function checkManualSlot(input) {
    input = input || {};
    var reasons = [];
    var warnings = [];
    var date = String(input.date || '').slice(0, 10);
    var startMin = minutesOf(input.start);
    var endMin = minutesOf(input.end);
    if (!date || startMin == null || endMin == null || endMin <= startMin) {
      return { ok: false, reasons: ['Informe data e horários válidos (término depois do início).'], warnings: [] };
    }
    var weekday = new Date(date + 'T12:00:00').getDay();
    var hours = WORKING_HOURS[weekday];
    if (!hours) {
      reasons.push('Domingo o salão está fechado (expediente seg–sáb, 09:00–19:00). Escolha outro dia.');
    } else if (startMin < minutesOf(hours[0]) || endMin > minutesOf(hours[1])) {
      reasons.push('Fora do expediente (' + hours[0] + '–' + hours[1] + '): o atendimento precisa começar e terminar dentro do horário de funcionamento.');
    }
    var professionalId = input.professionalId || null;
    (input.blocks || []).forEach(function (raw) {
      var b = hydrateBlock(Object.assign({}, raw), input.professionals || []);
      if (b.date !== date || !blockAppliesTo(b, professionalId)) return;
      var bs = minutesOf(b.start), be = minutesOf(b.end);
      if (bs == null || be == null) return;
      if (startMin < be && endMin > bs) {
        reasons.push('Horário bloqueado na agenda (' + b.start + '–' + b.end + ' · ' + (b.reason || 'bloqueio') +
          (b.professional_id ? '' : ' · vale para todos os profissionais') + '). Desbloqueie ou escolha outro horário.');
      }
    });
    var nowMs = input.nowMs || Date.now();
    (input.appointments || []).forEach(function (apt) {
      if (input.excludeAppointmentId && String(apt.id) === String(input.excludeAppointmentId)) return;
      if (apt.professional_id && professionalId && String(apt.professional_id) !== String(professionalId)) return;
      var kind = appointmentOccupies(apt, nowMs);
      if (!kind) return;
      var w = aptWindow(apt);
      if (w.date !== date) return;
      var as = minutesOf(w.start), ae = minutesOf(w.end);
      if (as == null || ae == null) return;
      var who = apt.client ? ' de ' + apt.client : '';
      if (startMin < ae && endMin > as) {
        warnings.push(kind === 'reserva-ia'
          ? 'Aviso: esse horário tem reserva da IA do WhatsApp aguardando aprovação (' + w.start + '–' + w.end + who + '). Atendimento simultâneo é permitido — salvando mesmo assim.'
          : 'Aviso: atendimento simultâneo com ' + w.start + '–' + w.end + who + ' — permitido, salvando mesmo assim.');
      } else if (startMin < ae + REST_MINUTES && endMin + REST_MINUTES > as) {
        warnings.push('Sugestão de descanso de ' + REST_MINUTES + ' min entre clientes (vizinho ' + w.start + '–' + w.end + who +
          ') — é só sugestão de agendamento, não bloqueia salvar.');
      }
    });
    return { ok: reasons.length === 0, reasons: reasons, warnings: warnings };
  }
  function showSlotError(reasons) {
    var msg = reasons.join(' ');
    var host = document.getElementById('view');
    if (host) {
      var box = document.getElementById('edduVarreduraAError');
      if (!box) {
        box = document.createElement('div');
        box.id = 'edduVarreduraAError';
        box.setAttribute('role', 'alert');
        box.style.cssText = 'background:#fdecea;border:1px solid #e5a09a;color:#8c1d12;border-radius:12px;padding:10px 12px;font-weight:600;margin:10px 0';
        host.insertBefore(box, host.children[1] || null);
      }
      box.textContent = '⛔ Não salvou: ' + msg;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    say('Não salvou: ' + reasons[0]);
  }
  function guardManualSave() {
    var dateEl = document.getElementById('aptDate');
    var startEl = document.getElementById('aptStart');
    var endEl = document.getElementById('aptEnd');
    if (!dateEl || !startEl || !endEl) return true;
    var profEl = document.getElementById('aptProfessionalId');
    var check = checkManualSlot({
      date: dateEl.value, start: startEl.value, end: endEl.value,
      professionalId: profEl ? profEl.value : null,
      appointments: rows('appointments'), blocks: hydrateBlocks(),
      professionals: rows('professionals')
    });
    if (!check.ok) { showSlotError(check.reasons); return false; }
    if (check.warnings && check.warnings.length) say('⚠ ' + check.warnings[0]);
    return true;
  }
  /* Captura na window: roda antes do handler de documento do
     runtime-agenda-sync, que é quem grava. Inválido = nem chega lá. */
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('click', function (event) {
      var btn = event.target && event.target.closest ? event.target.closest('#edduSaveAppointment') : null;
      if (!btn) return;
      if (!guardManualSave()) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
    }, true);
  }
  /* Edição manual do agendamento grava de verdade no Neon e vence a
     reimportação do Google (Carlos 22/12: editou Talita p/ DU +
     Avaliação Técnica, salvou, e voltou Escova progressiva sem
     profissional — a edição legada só mudava nomes locais, nunca
     professional_id/serviço/horário no banco, e o sync sobrescrevia).
     Aqui: resolve profissional/serviço/cliente pelo nome, PATCH com
     marcador manual=servico,profissional,horario,cliente nas notas e
     troca o vínculo de serviço. Erro real na tela, sem fingir salvo. */
  function normName(v) {
    return String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function resolveNamed(list, name, aliases) {
    var target = normName(name);
    if (!target) return null;
    var exact = list.filter(function (x) { return normName(x.name) === target; })[0];
    if (exact) return exact;
    var contained = list.filter(function (x) {
      var n = normName(x.name); return n && (target.indexOf(n) >= 0 || n.indexOf(target) >= 0);
    });
    if (contained.length === 1) return contained[0];
    var alias = (aliases || {})[target];
    if (alias) {
      var hit = list.filter(function (x) { return alias.test(normName(x.name)); });
      if (hit.length === 1) return hit[0];
    }
    return null;
  }
  function stampManualNotes(notes, clientName, serviceName, professionalName) {
    var text = String(notes || '');
    var m = /\[calendario-ia:([a-z-]+)((?:\s+[^\]]*)?)\]/.exec(text);
    if (!m) return text || null;
    var fields = {};
    String(m[2] || '').trim().split(/\s+/).filter(Boolean).forEach(function (pair) {
      var eq = pair.indexOf('='); if (eq > 0) fields[pair.slice(0, eq)] = pair.slice(eq + 1);
    });
    fields.manual = 'servico,profissional,horario,cliente';
    if (clientName) fields.nome = encodeURIComponent(clientName);
    if (serviceName) fields.servico = encodeURIComponent(serviceName);
    if (professionalName) fields.profissional = encodeURIComponent(professionalName);
    var marker = '[calendario-ia:' + m[1] + ' ' + Object.keys(fields)
      .map(function (k) { return k + '=' + fields[k]; }).join(' ') + ']';
    return text.replace(/\[calendario-ia:[^\]]*\]/, marker);
  }
  window.EDDU_MANUAL_EDIT = { resolveNamed: resolveNamed, stampManualNotes: stampManualNotes };
  if (typeof window.saveAgendaEditM === 'function' && !window.saveAgendaEditM.__edduManualEdit) {
    var manualEdit = async function (id) {
      var apt = rows('appointments').filter(function (x) { return String(x.id) === String(id); })[0];
      var val = function (elId) { var el = document.getElementById(elId); return el ? String(el.value || '').trim() : ''; };
      var date = val('aptDate'), start = val('aptStart'), end = val('aptEnd');
      var clientName = val('aptClient'), professionalName = val('aptProfessional');
      var serviceName = val('aptService'), statusLabel = val('aptStatus');
      if (!apt) { showSlotError(['Agendamento não encontrado na agenda. Recarregue e tente de novo.']); return; }
      if (!clientName) { showSlotError(['Informe o cliente.']); return; }
      var professional = resolveNamed(rows('professionals'), professionalName,
        { du: /^(du|edu|carlos)/, ed: /^(ed|edgard)/, 'profissional du': /^(du|edu|carlos)/, 'profissional ed': /^(ed|edgard)/ });
      var service = resolveNamed(rows('services'), serviceName, {});
      var client = resolveNamed(rows('clients'), clientName, {});
      var check = checkManualSlot({
        date: date, start: start, end: end,
        professionalId: professional ? professional.id : null,
        appointments: rows('appointments'), blocks: hydrateBlocks(),
        professionals: rows('professionals'), excludeAppointmentId: id
      });
      if (!check.ok) { showSlotError(check.reasons); return; }
      if (check.warnings && check.warnings.length) say('⚠ ' + check.warnings[0]);
      if (!window.EDDU_NEON_API || typeof window.EDDU_NEON_API.update !== 'function') {
        showSlotError(['Conexão com o Neon indisponível agora. Nada foi salvo — tente de novo após entrar.']); return;
      }
      if (serviceName && !service) {
        showSlotError(['Serviço "' + serviceName + '" não está no catálogo do Neon. Nada foi salvo — cadastre o serviço ou escolha outro.']); return;
      }
      var statusMap = { confirmado: 'confirmed', pendente: 'requested', cancelado: 'cancelled' };
      var status = statusMap[normName(statusLabel)] || apt.status || 'requested';
      try {
        var notes = stampManualNotes(apt.notes, clientName, serviceName, professional ? professional.name : professionalName);
        var saved = await window.EDDU_NEON_API.update('appointments', id, {
          client_id: client ? client.id : (apt.client_id || null),
          professional_id: professional ? professional.id : null,
          starts_at: new Date(date + 'T' + start + ':00').toISOString(),
          ends_at: new Date(date + 'T' + end + ':00').toISOString(),
          status: status,
          notes: notes
        });
        if (!saved || !saved.id) throw new Error('O Neon não confirmou a edição.');
        if (service) {
          var oldLinks = rows('appointmentServices').filter(function (x) { return String(x.appointment_id) === String(id); });
          for (var i = 0; i < oldLinks.length; i++) {
            if (String(oldLinks[i].service_id) !== String(service.id)) {
              await window.EDDU_NEON_API.delete('appointment_services', oldLinks[i].id);
            }
          }
          var hasLink = oldLinks.some(function (x) { return String(x.service_id) === String(service.id); });
          var newLink = null;
          if (!hasLink) {
            newLink = await window.EDDU_NEON_API.insert('appointment_services', {
              appointment_id: id, service_id: service.id,
              price: Number(service.price_base != null ? service.price_base : (service.price || 0)),
              duration_minutes: Number(service.duration_minutes || 60)
            });
            if (!newLink || !newLink.id) throw new Error('O Neon não confirmou o serviço editado.');
          }
          if (window.data) {
            window.data.appointmentServices = rows('appointmentServices')
              .filter(function (x) { return String(x.appointment_id) !== String(id); })
              .concat(newLink ? [newLink] : oldLinks.filter(function (x) { return String(x.service_id) === String(service.id); }));
          }
        }
        Object.assign(apt, {
          client_id: client ? client.id : apt.client_id,
          professional_id: professional ? professional.id : null,
          starts_at: saved.starts_at, ends_at: saved.ends_at,
          status: status, notes: notes,
          date: date, start: start, end: end,
          client: clientName, client_name: clientName,
          professional: professional ? professional.name : professionalName,
          service: serviceName, service_name: serviceName
        });
        if (typeof window.syncAgendaCalendarM === 'function') window.syncAgendaCalendarM();
        window.selectedDayM = date;
        say('✓ Agendamento atualizado — edição manual guardada, o Google não sobrescreve.');
        setTimeout(function () { if (typeof window.openSheet === 'function') window.openSheet('agenda'); }, 250);
      } catch (error) {
        showSlotError(['Não salvou no Neon: ' + String((error && error.message) || error)]);
      }
    };
    manualEdit.__edduManualEdit = true;
    window.saveAgendaEditM = manualEdit;
  }

  /* ================= 2. bloqueio: salvar/desbloquear no Neon ================= */
  function blockPayload(input) {
    return {
      professional_id: input.professionalId || null,
      starts_at: new Date(input.date + 'T' + input.start + ':00').toISOString(),
      ends_at: new Date(input.date + 'T' + input.end + ':00').toISOString(),
      reason: String(input.reason || '').trim() || 'Bloqueio de agenda'
    };
  }
  async function saveBlock(input) {
    if (!window.EDDU_NEON_API || typeof window.EDDU_NEON_API.insert !== 'function') {
      throw new Error('Conexão com o Neon indisponível agora. Nada foi bloqueado — tente de novo após entrar.');
    }
    var saved = await window.EDDU_NEON_API.insert('agenda_blocks', blockPayload(input));
    if (!saved || !saved.id) throw new Error('O Neon não confirmou o bloqueio. Nada foi bloqueado.');
    hydrateBlock(saved, rows('professionals'));
    if (window.data) {
      window.data.blocks = [saved].concat(rows('blocks').filter(function (b) { return String(b.id) !== String(saved.id); }));
    }
    return saved;
  }
  async function deleteBlock(id) {
    if (!window.EDDU_NEON_API || typeof window.EDDU_NEON_API.delete !== 'function') {
      throw new Error('Conexão com o Neon indisponível agora. O bloqueio continua valendo.');
    }
    await window.EDDU_NEON_API.delete('agenda_blocks', id);
    if (window.data) window.data.blocks = rows('blocks').filter(function (b) { return String(b.id) !== String(id); });
    return true;
  }
  window.edduDeleteAgendaBlock = async function (id) {
    var block = rows('blocks').filter(function (b) { return String(b.id) === String(id); })[0];
    var label = block ? blockLabel(block) : 'este bloqueio';
    if (typeof window.confirm === 'function' && !window.confirm('Desbloquear ' + label + '? O horário volta a ficar livre para agendamento.')) return;
    try {
      await deleteBlock(id);
      say('✓ Horário desbloqueado no Neon: ' + label);
      if (typeof window.openSheet === 'function') window.openSheet('agenda');
    } catch (e) {
      say('Não desbloqueou: ' + String((e && e.message) || e));
    }
  };
  window.openAgendaBlockM = function (day) {
    var d = day || window.selectedDayM || localDay(new Date());
    var professionals = rows('professionals').filter(function (p) { return p.active !== false; });
    var options = '<option value="">Todos os profissionais</option>' + professionals.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>';
    }).join('');
    window.views.agendaBlock = function () {
      return '<h2>Bloquear horário</h2><p class="sub">O bloqueio impede novos agendamentos no intervalo e fica gravado no Neon.</p>' +
        '<div id="edduBlockError" role="alert" style="display:none;background:#fdecea;border:1px solid #e5a09a;color:#8c1d12;border-radius:12px;padding:10px 12px;font-weight:600;margin:10px 0"></div>' +
        '<div class="card"><label>Profissional</label><select id="blkProfessional">' + options + '</select>' +
        '<p class="sub" id="blkScopeWarn">⚠️ Sem escolher um profissional, o bloqueio vale para <b>todos</b> os profissionais do salão.</p>' +
        '<div class="row"><div><label>Data</label><input id="blkDate" type="date" value="' + esc(d) + '"></div>' +
        '<div><label>Motivo</label><input id="blkReason" placeholder="Ex.: compromisso"></div></div>' +
        '<div class="row"><div><label>Início</label><input id="blkStart" type="time" value="12:00"></div>' +
        '<div><label>Fim</label><input id="blkEnd" type="time" value="13:00"></div></div>' +
        '<div class="action-row"><button class="btn primary full" id="edduSaveBlock" onclick="saveAgendaBlockM()">Salvar bloqueio</button>' +
        '<button class="btn full" onclick="openSheet(\'agenda\')">Cancelar</button></div></div>';
    };
    if (typeof window.openSheet === 'function') window.openSheet('agendaBlock');
    var select = document.getElementById('blkProfessional');
    if (select) select.addEventListener('change', function () {
      var warn = document.getElementById('blkScopeWarn');
      if (warn) warn.innerHTML = select.value
        ? 'O bloqueio vale só para o profissional escolhido.'
        : '⚠️ Sem escolher um profissional, o bloqueio vale para <b>todos</b> os profissionais do salão.';
    });
  };
  var savingBlock = false;
  window.saveAgendaBlockM = async function () {
    if (savingBlock) return;
    var get = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    var input = {
      date: get('blkDate'), start: get('blkStart'), end: get('blkEnd'),
      reason: get('blkReason'), professionalId: get('blkProfessional') || null
    };
    var fail = function (msg) {
      var box = document.getElementById('edduBlockError');
      if (box) { box.textContent = msg; box.style.display = 'block'; }
      say(msg);
    };
    if (!input.date || minutesOf(input.start) == null || minutesOf(input.end) == null || input.end <= input.start) {
      fail('Informe data e horários válidos (fim depois do início). Nada foi bloqueado.');
      return;
    }
    var conflict = rows('appointments').some(function (apt) {
      if (apt.professional_id && input.professionalId && String(apt.professional_id) !== String(input.professionalId)) return false;
      if (!appointmentOccupies(apt, Date.now())) return false;
      var w = aptWindow(apt);
      return w.date === input.date && input.start < w.end && input.end > w.start;
    });
    if (conflict) { fail('Existe agendamento nesse intervalo. Reagende ou cancele antes de bloquear.'); return; }
    var already = hydrateBlocks().some(function (b) {
      return b.date === input.date && blockAppliesTo(b, input.professionalId) &&
        String(b.professional_id || '') === String(input.professionalId || '') &&
        input.start < b.end && input.end > b.start;
    });
    if (already) { fail('Esse intervalo já está bloqueado.'); return; }
    savingBlock = true;
    var button = document.getElementById('edduSaveBlock');
    if (button) { button.disabled = true; button.textContent = 'Gravando no Neon…'; }
    try {
      var saved = await saveBlock(input);
      say('✓ Horário bloqueado e confirmado no Neon: ' + blockLabel(saved) +
        (input.professionalId ? '' : ' (vale para todos os profissionais)'));
      if (typeof window.openSheet === 'function') window.openSheet('agenda');
    } catch (e) {
      fail('Não bloqueou: ' + String((e && e.message) || e));
    } finally {
      savingBlock = false;
      var current = document.getElementById('edduSaveBlock');
      if (current) { current.disabled = false; current.textContent = 'Salvar bloqueio'; }
    }
  };
  /* Agenda: bloqueios hidratados + botão Desbloquear (a lista do master
     só mostrava o intervalo, sem caminho para desfazer). */
  function blocksSectionHtml() {
    var today = localDay(new Date());
    var list = hydrateBlocks().filter(function (b) { return b.date && b.date >= today; })
      .slice().sort(function (a, b) { return (a.date + a.start).localeCompare(b.date + b.start); });
    if (!list.length) return '';
    return '<h3>⏱ Bloqueios ativos</h3>' + list.map(function (b) {
      return '<div class="option"><span><b>' + esc(blockLabel(b)) + '</b><small>Bloqueio gravado no Neon</small></span>' +
        '<button type="button" class="btn" onclick="edduDeleteAgendaBlock(\'' + esc(b.id) + '\')">Desbloquear</button></div>';
    }).join('');
  }
  if (window.views && typeof window.views.agenda === 'function' && !window.views.agenda.__edduVarreduraA) {
    var priorAgenda = window.views.agenda;
    var wrappedAgenda = function () {
      hydrateBlocks();
      var html = String(priorAgenda.apply(this, arguments));
      var section = blocksSectionHtml();
      if (!section || html.indexOf('Bloqueios ativos') >= 0) return html;
      var marker = '<div class="day-list">';
      return html.indexOf(marker) >= 0 ? html.replace(marker, section + marker) : html + section;
    };
    wrappedAgenda.__edduVarreduraA = true;
    window.views.agenda = wrappedAgenda;
  }

  /* ================= 1. Documentos visível ================= */
  var DOCUMENTS_CARD = '<button class="card" onclick="openSheet(\'documents\')"><b>📄 Documentos — guia home care e termos</b><p>Gerar guia, gerar termo e ver os documentos das clientes</p></button>';
  function moreHtml(html) {
    var out = String(html || '');
    /* Card Termos legado (clientes fictícias) → termo novo real. */
    out = out.replace(/<button class="card" onclick="openSheet\('termsManager'\)">[\s\S]*?<\/button>/,
      '<button class="card" onclick="edduOpenResponsibilityTerm()"><b>✍️ Termo de responsabilidade</b><p>Gerar termo real (assinatura em Documentos)</p></button>');
    if (out.indexOf('Documentos — guia home care e termos') < 0) {
      var gridEnd = out.lastIndexOf('</div>');
      out = gridEnd > 0 ? out.slice(0, gridEnd) + DOCUMENTS_CARD + out.slice(gridEnd) : out + DOCUMENTS_CARD;
    }
    return out;
  }
  if (window.views && typeof window.views.more === 'function' && !window.views.more.__edduVarreduraA) {
    var priorMore = window.views.more;
    var wrappedMore = function () { return moreHtml(priorMore.apply(this, arguments)); };
    wrappedMore.__edduVarreduraA = true;
    window.views.more = wrappedMore;
  }
  if (window.views && typeof window.views.settings === 'function' && !window.views.settings.__edduVarreduraA) {
    var priorSettings = window.views.settings;
    var wrappedSettings = function () {
      return String(priorSettings.apply(this, arguments))
        .replace(/openSheet\('termsManager'\)/g, "openSheet('documents')");
    };
    wrappedSettings.__edduVarreduraA = true;
    window.views.settings = wrappedSettings;
  }
  /* Qualquer entrada antiga em termsManager cai na tela real. */
  if (window.views) {
    window.views.termsManager = function () {
      return typeof window.views.documents === 'function' ? window.views.documents() : '<h2>Documentos</h2>';
    };
  }
  window.sendResponsibilityTerm = function () {
    if (typeof window.edduOpenResponsibilityTerm === 'function') window.edduOpenResponsibilityTerm();
  };
  /* Equipe: título "Documentos" e card guia/termo ANTES da lista. A
     view do runtime-home-care anexava o card embaixo da lista antiga. */
  function documentsTeamHtml(html) {
    var out = String(html || '');
    var cardMatch = /<div class="card"><h3>Guia home care e termo<\/h3>[\s\S]*?<\/div>(?=<h3>Documentos gerados|<\/div>|$)/.exec(out);
    var card = cardMatch ? cardMatch[0] :
      '<div class="card"><h3>Guia home care e termo</h3><p class="sub">Monte o guia no padrão da casa e o termo de responsabilidade das transformações. Ficam guardados no documento da cliente.</p>' +
      '<button type="button" class="btn primary full" onclick="edduOpenHomeCare()">🪷 Gerar guia home care</button>' +
      '<button type="button" class="btn full" onclick="edduOpenResponsibilityTerm()">📄 Gerar termo de responsabilidade</button></div>';
    /* Só a lista real de documentos gerados sobrevive; a base legada
       ("Meus documentos" + termos locais) sai da tela da equipe. */
    var recentAt = out.indexOf('<h3>Documentos gerados</h3>');
    var recent = recentAt >= 0 ? out.slice(recentAt) : '';
    return '<h2>Documentos</h2>' +
      '<p class="sub">Guia home care e termos de responsabilidade das clientes. Caminho: Mais → Documentos, ou ficha da cliente → Documentos.</p>' +
      card +
      (recent || '<p class="sub">Nenhum guia ou termo gerado ainda. Gere o primeiro no cartão acima.</p>');
  }
  if (window.views && typeof window.views.documents === 'function' && !window.views.documents.__edduVarreduraA) {
    var priorDocuments = window.views.documents;
    var wrappedDocuments = function () {
      var html = String(priorDocuments.apply(this, arguments));
      return isClientMode() ? html : documentsTeamHtml(html);
    };
    wrappedDocuments.__edduVarreduraA = true;
    window.views.documents = wrappedDocuments;
  }
  /* Ficha: grade de ações logo abaixo do cadastro (antes: só botões
     guia/termo anexados no rodapé pelo runtime-home-care). */
  function fichaActionsHtml(clientId) {
    var id = esc(clientId);
    return '<h3>Ações da cliente</h3><div class="grid2" data-eddu-ficha-actions="1">' +
      '<button type="button" class="btn" onclick="newAnamnesis(\'' + id + '\')">＋ Nova anamnese</button>' +
      '<button type="button" class="btn" onclick="edduOpenClientGallery(\'' + id + '\')">📷 Galeria antes/depois</button>' +
      '<button type="button" class="btn primary" onclick="edduOpenHomeCare(\'' + id + '\')">🪷 Guia home care</button>' +
      '<button type="button" class="btn" onclick="edduOpenResponsibilityTerm(\'' + id + '\')">✍️ Termo de responsabilidade</button>' +
      '<button type="button" class="btn" onclick="openSheet(\'documents\')">📄 Documentos</button>' +
      '</div>';
  }
  window.edduOpenClientGallery = function (clientId) {
    var client = rows('clients').filter(function (c) { return String(c.id) === String(clientId); })[0];
    window.__EDDU_CURRENT_CLIENT = { id: clientId, name: client ? client.name : '' };
    if (window.views && typeof window.views.beforeAfterGallery === 'function' && typeof window.openSheet === 'function') {
      window.openSheet('beforeAfterGallery');
    } else if (typeof window.newBeforeAfter === 'function') {
      window.newBeforeAfter(clientId);
    }
  };
  if (typeof window.clientFile === 'function' && !window.clientFile.__edduVarreduraA) {
    var priorClientFile = window.clientFile;
    var wrappedClientFile = function (n) {
      var result = priorClientFile.apply(this, arguments);
      try {
        if (!isClientMode()) {
          var client = rows('clients').filter(function (c) {
            return String(c.id) === String(n) || c.name === n;
          })[0];
          var host = document.getElementById('view');
          if (client && host && !host.querySelector('[data-eddu-ficha-actions]')) {
            var legacy = host.querySelector('[data-eddu-hc-ficha]');
            if (legacy) legacy.remove();
            var div = document.createElement('div');
            div.innerHTML = fichaActionsHtml(client.id);
            var firstCard = host.querySelector('.card');
            if (firstCard && firstCard.parentNode === host) {
              host.insertBefore(div, firstCard.nextSibling);
            } else {
              host.insertBefore(div, host.children[1] || null);
            }
          }
        }
      } catch (e) { /* ficha original já está na tela */ }
      return result;
    };
    wrappedClientFile.__edduVarreduraA = true;
    window.clientFile = wrappedClientFile;
  }

  /* ================= 4. sino marca lida ao abrir ================= */
  async function clientToken() {
    if (typeof window.EDDU_NEON_GET_ACCESS_TOKEN === 'function') {
      var token = await window.EDDU_NEON_GET_ACCESS_TOKEN();
      if (token) return token;
    }
    var session = typeof window.EDDU_NEON_REFRESH_SESSION === 'function'
      ? await window.EDDU_NEON_REFRESH_SESSION() : null;
    var s = (session && (session.session || (session.data && session.data.session))) || session;
    return (s && (s.token || s.access_token || s.accessToken)) || null;
  }
  async function markOneRead(id, role) {
    if (role === 'client') {
      var token = await clientToken();
      if (!token) throw new Error('Sessão não encontrada.');
      var res = await fetch('/api/client/dashboard', {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ id: id })
      });
      var out = await res.json().catch(function () { return {}; });
      if (!res.ok || !out.ok) throw new Error(out.error || ('HTTP ' + res.status));
      return (out.notification && out.notification.read_at) || new Date().toISOString();
    }
    if (!window.EDDU_NEON_API || typeof window.EDDU_NEON_API.update !== 'function') {
      throw new Error('Conexão com o Neon indisponível.');
    }
    var saved = await window.EDDU_NEON_API.update('notifications', id, { read_at: new Date().toISOString() });
    return (saved && saved.read_at) || new Date().toISOString();
  }
  var markingRead = false;
  async function markNotificationsRead() {
    if (markingRead) return { marked: 0, failed: 0, skipped: true };
    /* Prévia "ver como cliente" não consome as notificações dela. */
    if (window.__EDDU_CLIENT_PREVIEW_ID && window.__EDDU_USER_ROLE !== 'client') {
      return { marked: 0, failed: 0, skipped: true };
    }
    var role = window.__EDDU_USER_ROLE === 'client' ? 'client' : 'staff';
    /* Aviso guardado na área pendente da cliente não é da equipe:
       nunca marcar como lido antes de ela ativar e ver. */
    var unread = rows('notifications').filter(function (n) {
      return n && n.id && !n.read_at &&
        !(role !== 'client' && n.metadata && n.metadata.pending_activation === true);
    });
    if (!unread.length) return { marked: 0, failed: 0 };
    markingRead = true;
    var marked = 0, failed = 0;
    try {
      for (var i = 0; i < unread.length; i++) {
        try {
          var readAt = await markOneRead(unread[i].id, role);
          unread[i].read_at = readAt;
          marked++;
        } catch (e) {
          failed++;
        }
      }
    } finally {
      markingRead = false;
    }
    if (marked) {
      var unreadLeft = rows('notifications').filter(function (x) { return x && !x.read_at; }).length;
      ['edduGoldProBellBadge', 'v44BellBadge'].forEach(function (id) {
        var badge = document.getElementById(id);
        if (badge) {
          badge.textContent = unreadLeft > 99 ? '99+' : String(unreadLeft);
          badge.style.display = unreadLeft ? 'flex' : 'none';
        }
      });
      if (typeof window.EDDU_GOLD_PRO_REFRESH === 'function') window.EDDU_GOLD_PRO_REFRESH();
      if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('eddu-notifications-read', { detail: { marked: marked } }));
      }
    }
    if (failed) say('Não foi possível marcar ' + failed + ' notificação(ões) como lida(s) no Neon — elas continuam como não lidas.');
    return { marked: marked, failed: failed };
  }
  if (typeof window.openSheet === 'function' && !window.openSheet.__edduVarreduraA) {
    var priorOpenSheet = window.openSheet;
    var wrappedOpenSheet = function (route) {
      var result = priorOpenSheet.apply(this, arguments);
      if (route === 'v44Notifications' || route === 'notifications') {
        markNotificationsRead().then(function (r) {
          if (r && r.marked && typeof window.render === 'function') {
            var view = document.getElementById('view');
            if (view && /Notificações/.test(view.textContent || '')) window.render(route);
          }
        }).catch(function () { /* erro já avisado na tela */ });
      }
      return result;
    };
    wrappedOpenSheet.__edduVarreduraA = true;
    window.openSheet = wrappedOpenSheet;
  }

  /* ================= 5. meta honesta, critério pago =================
     Mesmo critério da view Desempenho (runtime-varredura-86):
     financial_transactions de entrada pagas no mês; sem elas,
     comandas pagas do mês. Sem meta configurada, "— defina sua
     meta": nenhum R$ 7.000 (nem mês anterior +10%) inventado. */
  function paidMonthTotal(data, now) {
    data = data || {};
    now = now || new Date();
    var monthKey = now.getFullYear() + '-' + pad(now.getMonth() + 1);
    var inMonth = function (s) { return String(s || '').slice(0, 7) === monthKey; };
    var tx = Array.isArray(data.financialTransactions) ? data.financialTransactions : [];
    var gross = tx.filter(function (x) {
      return x.direction === 'in' &&
        ['paid', 'paga', 'recebido'].indexOf(String(x.status || '').toLowerCase()) >= 0 &&
        inMonth(x.paid_at || x.due_date || x.created_at || '');
    }).reduce(function (n, x) { return n + Number(x.amount || 0); }, 0);
    if (!gross) {
      gross = (Array.isArray(data.commands) ? data.commands : []).filter(function (c) {
        return String(c.status || '').toLowerCase() === 'paid' && inMonth(c.created_at || '');
      }).reduce(function (n, c) { return n + Number(c.total || 0); }, 0);
    }
    return gross;
  }
  function metaState(data, now) {
    var paid = paidMonthTotal(data, now);
    return {
      paid: paid,
      meta: null,
      metaText: '— defina sua meta',
      footText: 'Faturamento pago no mês: ' + money(paid) + ' · sem meta definida ainda',
      barPercent: 0
    };
  }
  function fixHomeMeta() {
    var metaEl = document.getElementById('edduGoldPerfMeta');
    if (!metaEl) return;
    var state = metaState(window.data || {});
    metaEl.textContent = state.metaText;
    var bar = document.getElementById('edduGoldPerfBar');
    if (bar) bar.style.width = '0%';
    var foot = document.getElementById('edduGoldPerfFoot');
    if (foot) foot.textContent = state.footText;
  }
  if (typeof window.EDDU_GOLD_PRO_REFRESH === 'function' && !window.EDDU_GOLD_PRO_REFRESH.__edduVarreduraA) {
    var priorRefresh = window.EDDU_GOLD_PRO_REFRESH;
    var wrappedRefresh = function () {
      var result = priorRefresh.apply(this, arguments);
      fixHomeMeta();
      return result;
    };
    wrappedRefresh.__edduVarreduraA = true;
    window.EDDU_GOLD_PRO_REFRESH = wrappedRefresh;
  }
  if (window.views && typeof window.views.performance === 'function' && !window.views.performance.__edduVarreduraA) {
    var priorPerformance = window.views.performance;
    var wrappedPerformance = function () {
      var html = String(priorPerformance.apply(this, arguments));
      if (html.indexOf('defina sua meta') >= 0) return html;
      var state = metaState(window.data || {});
      var card = '<div class="card"><b>Meta do salão: ' + esc(state.metaText) + '</b>' +
        '<p class="sub">' + esc(state.footText) + '. Mesmo critério da home: só entra o que foi pago.</p></div>';
      var marker = '<button class="btn primary full" onclick="openSheet(\'saleSimulation\')">';
      return html.indexOf(marker) >= 0 ? html.replace(marker, card + marker) : html + card;
    };
    wrappedPerformance.__edduVarreduraA = true;
    window.views.performance = wrappedPerformance;
  }
  if (typeof window.addEventListener === 'function') {
    ['eddu-neon-sync-complete', 'eddu-neon-data-loaded', 'eddu-client-data-loaded'].forEach(function (name) {
      window.addEventListener(name, function (event) {
        if (event && event.detail && event.detail.entity === 'agenda_blocks') hydrateBlocks();
        if (name === 'eddu-neon-sync-complete') hydrateBlocks();
        /* O master recalcula a meta com setTimeout de 50 ms; corrigimos depois. */
        setTimeout(fixHomeMeta, 150);
      });
    });
    setTimeout(function () { hydrateBlocks(); fixHomeMeta(); }, 600);
  }

  window.EDDU_VARREDURA_A = {
    REST_MINUTES: REST_MINUTES,
    WORKING_HOURS: WORKING_HOURS,
    hydrateBlock: hydrateBlock,
    hydrateBlocks: hydrateBlocks,
    blockLabel: blockLabel,
    blockPayload: blockPayload,
    checkManualSlot: checkManualSlot,
    appointmentOccupies: appointmentOccupies,
    saveBlock: saveBlock,
    deleteBlock: deleteBlock,
    markNotificationsRead: markNotificationsRead,
    paidMonthTotal: paidMonthTotal,
    metaState: metaState,
    moreHtml: moreHtml,
    documentsTeamHtml: documentsTeamHtml,
    fichaActionsHtml: fichaActionsHtml,
    blocksSectionHtml: blocksSectionHtml
  };
})();
