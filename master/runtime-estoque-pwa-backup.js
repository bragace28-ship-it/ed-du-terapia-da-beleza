/* ED & DU — Produtos & Estoque, instalar app (PWA), backup e horários
   (varredura 15/12/2026). Runtime aditivo sobre o master travado
   (index.html não muda; manifest/SW/ícones entram no build).
   - Estoque: CRUD na entidade products que já existe no Neon
     (stock/minimum_stock). Nenhum produto fictício: lista vazia é vazia
     de verdade e o Carlos cadastra os dele. Excluir = inativar
     (active=false), nunca apagar registro real nem quebrar comanda
     antiga que aponta para o produto.
   - PWA: botão Instalar app com beforeinstallprompt quando o navegador
     oferece; sem oferta, instrução manual honesta (Android/iPhone).
   - Backup: exporta JSON dos dados reais buscados na hora no Neon,
     por módulo. Restauração NÃO é feita pelo app (risco de sobrescrever
     dado real): a tela diz isso e aponta Neon/suporte. Conferir arquivo
     só lê e conta, não grava nada.
   - Horários: mostra o expediente real da agenda (seg–sáb 09:00–19:00,
     domingo fechado — functions/api/_lib/agenda-availability.js). Não há
     edição na tela porque a agenda lê o padrão + variável do painel
     (AGENDA_EXPEDIENTE_JSON); não inventamos persistência. */
(function () {
  'use strict';
  window.EDDU_ESTOQUE_PWA_BACKUP_RUNTIME_READY = true;

  var esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  };
  var say = function (t) { if (typeof window.toast === 'function') window.toast(t); };
  var money = function (v) {
    var n = Number(v || 0);
    return 'R$ ' + n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };
  var isClientMode = function () {
    return ['client', 'client_unlinked', 'client_unverified'].indexOf(String(window.__EDDU_USER_ROLE || '')) >= 0;
  };

  /* Expediente real usado pela agenda inteligente. Espelho de
     AGENDA_DEFAULTS em functions/api/_lib/agenda-availability.js —
     o smoke compara os dois para nunca divergir em silêncio. */
  var EXPEDIENTE = {
    timezone: 'America/Sao_Paulo',
    restMinutes: 15,
    workingHours: {
      0: null,
      1: ['09:00', '19:00'],
      2: ['09:00', '19:00'],
      3: ['09:00', '19:00'],
      4: ['09:00', '19:00'],
      5: ['09:00', '19:00'],
      6: ['09:00', '19:00']
    }
  };
  var DAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

  /* ================= produtos / estoque ================= */
  function numField(value, label) {
    if (value === '' || value == null) return 0;
    var n = Number(String(value).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) throw new Error(label + ' precisa ser um número maior ou igual a zero.');
    return n;
  }
  function buildProductPayload(input) {
    input = input || {};
    var name = String(input.name || '').trim();
    if (!name) throw new Error('Escreva o nome do produto.');
    return {
      name: name,
      sku: String(input.sku || '').trim() || null,
      description: String(input.description || '').trim() || null,
      sale_price: numField(input.sale_price, 'Preço de venda'),
      cost_price: numField(input.cost_price, 'Preço de custo'),
      stock: numField(input.stock, 'Estoque'),
      minimum_stock: numField(input.minimum_stock, 'Estoque mínimo'),
      active: input.active !== false
    };
  }
  function productAlert(p) {
    if (!p || p.active === false) return null;
    var stock = Number(p.stock || 0);
    var min = Number(p.minimum_stock || 0);
    if (stock <= 0) return 'sem-estoque';
    if (min > 0 && stock <= min) return 'estoque-baixo';
    return null;
  }
  function lowStockProducts(list) {
    return (Array.isArray(list) ? list : []).filter(function (p) { return productAlert(p); });
  }
  function products() {
    return (window.data && Array.isArray(window.data.products)) ? window.data.products : [];
  }

  var editingId = null;
  var stockError = '';
  var stockBusy = false;

  function productFormHtml() {
    var p = editingId ? products().filter(function (x) { return x.id === editingId; })[0] : null;
    var v = function (k) { return p && p[k] != null ? esc(p[k]) : ''; };
    return '<div class="card"><h3>' + (p ? 'Editar produto' : 'Cadastrar produto') + '</h3>' +
      '<label>Nome do produto *<input id="edduProdName" value="' + v('name') + '" placeholder="Ex.: nome como está na embalagem"></label>' +
      '<label>Código / SKU (opcional)<input id="edduProdSku" value="' + v('sku') + '"></label>' +
      '<label>Descrição (opcional)<input id="edduProdDesc" value="' + v('description') + '"></label>' +
      '<div class="grid2">' +
      '<label>Preço de venda (R$)<input id="edduProdSale" inputmode="decimal" value="' + v('sale_price') + '" placeholder="0,00"></label>' +
      '<label>Preço de custo (R$)<input id="edduProdCost" inputmode="decimal" value="' + v('cost_price') + '" placeholder="0,00"></label>' +
      '<label>Estoque atual<input id="edduProdStock" inputmode="numeric" value="' + (p ? v('stock') : '0') + '"></label>' +
      '<label>Estoque mínimo (alerta)<input id="edduProdMin" inputmode="numeric" value="' + (p ? v('minimum_stock') : '0') + '"></label>' +
      '</div>' +
      '<button type="button" class="btn primary full" data-eddu-prod-save="1">' + (p ? 'Salvar alterações no Neon' : 'Cadastrar no Neon') + '</button>' +
      (p ? '<button type="button" class="btn full" data-eddu-prod-cancel="1">Cancelar edição</button>' : '') +
      '</div>';
  }

  function productsStockHtml() {
    var list = products().slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
    });
    var alerts = lowStockProducts(list);
    var html = '<h2>Produtos &amp; Estoque</h2>' +
      '<p class="sub">Cadastro real do Neon. Produto cadastrado aqui entra na comanda e pode ser indicado no guia home care.</p>';
    if (stockError) html += '<div class="card" role="alert" style="border-color:#c0392b;color:#8b1e12"><b>Não deu certo:</b> ' + esc(stockError) + '</div>';
    if (alerts.length) {
      html += '<div class="card" role="alert" style="border-color:#d4af37"><b>⚠️ ' + alerts.length +
        (alerts.length === 1 ? ' produto precisa' : ' produtos precisam') + ' de reposição:</b> ' +
        alerts.map(function (p) { return esc(p.name) + ' (' + esc(p.stock || 0) + ' un.)'; }).join(' · ') + '</div>';
    }
    html += productFormHtml();
    if (!list.length) {
      html += '<div class="card"><b>Nenhum produto cadastrado ainda.</b>' +
        '<p class="sub">A lista está vazia de verdade no Neon — nenhum produto de exemplo. ' +
        'Cadastre o primeiro produto no formulário acima (nome, preço e estoque) e ele passa a aparecer na comanda e no home care.</p></div>';
    } else {
      html += '<h3>Produtos cadastrados (' + list.length + ')</h3>' + list.map(function (p) {
        var alert = productAlert(p);
        var badge = p.active === false ? '<span class="status">inativo</span>'
          : alert === 'sem-estoque' ? '<span class="status" style="color:#c0392b">⚠️ sem estoque</span>'
          : alert === 'estoque-baixo' ? '<span class="status" style="color:#b8860b">⚠️ estoque baixo</span>'
          : '<span class="status ok">em estoque</span>';
        return '<div class="card"><div class="row"><span><b>' + esc(p.name) + '</b>' +
          (p.sku ? '<small style="display:block">SKU ' + esc(p.sku) + '</small>' : '') +
          (p.description ? '<small style="display:block">' + esc(p.description) + '</small>' : '') +
          '</span>' + badge + '</div>' +
          '<div class="row"><span>Venda</span><b>' + money(p.sale_price) + '</b></div>' +
          '<div class="row"><span>Custo</span><b>' + money(p.cost_price) + '</b></div>' +
          '<div class="row"><span>Estoque / mínimo</span><b>' + esc(p.stock == null ? 0 : p.stock) + ' / ' + esc(p.minimum_stock == null ? 0 : p.minimum_stock) + ' un.</b></div>' +
          '<div class="grid2">' +
          '<button type="button" class="btn" data-eddu-prod-adjust="-1" data-id="' + esc(p.id) + '">−1 saída</button>' +
          '<button type="button" class="btn" data-eddu-prod-adjust="1" data-id="' + esc(p.id) + '">+1 entrada</button>' +
          '<button type="button" class="btn" data-eddu-prod-edit="' + esc(p.id) + '">Editar</button>' +
          (p.active === false
            ? '<button type="button" class="btn" data-eddu-prod-toggle="1" data-id="' + esc(p.id) + '">Reativar</button>'
            : '<button type="button" class="btn" data-eddu-prod-toggle="0" data-id="' + esc(p.id) + '">Inativar</button>') +
          '</div></div>';
      }).join('');
      html += '<p class="sub">Inativar tira o produto da comanda/home care sem apagar o registro nem o histórico das comandas antigas.</p>';
    }
    html += '<button type="button" class="btn full" onclick="openSheet(\'more\')">← Mais</button>';
    return html;
  }

  function refreshStockView() {
    var host = document.getElementById('view');
    if (host && host.querySelector('[data-eddu-prod-save]')) host.innerHTML = productsStockHtml();
  }
  async function reloadProducts() {
    if (!window.EDDU_NEON_API) throw new Error('Conexão com o Neon ainda não está pronta. Entre de novo e tente outra vez.');
    await window.EDDU_NEON_API.get('products', { limit: 500 });
  }
  async function saveProduct() {
    var get = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    var payload = buildProductPayload({
      name: get('edduProdName'), sku: get('edduProdSku'), description: get('edduProdDesc'),
      sale_price: get('edduProdSale'), cost_price: get('edduProdCost'),
      stock: get('edduProdStock'), minimum_stock: get('edduProdMin')
    });
    if (!window.EDDU_NEON_API) throw new Error('Conexão com o Neon ainda não está pronta. Entre de novo e tente outra vez.');
    var saved = editingId
      ? await window.EDDU_NEON_API.update('products', editingId, payload)
      : await window.EDDU_NEON_API.insert('products', payload);
    if (!saved || !saved.id) throw new Error('O Neon não confirmou a gravação do produto.');
    editingId = null;
    await reloadProducts();
    say('✓ Produto gravado no Neon: ' + payload.name);
  }
  async function adjustStock(id, delta) {
    var p = products().filter(function (x) { return x.id === id; })[0];
    if (!p) throw new Error('Produto não encontrado na lista carregada. Recarregue a tela.');
    var next = Number(p.stock || 0) + delta;
    if (next < 0) throw new Error('Estoque de "' + p.name + '" já está em zero; saída não registrada.');
    await window.EDDU_NEON_API.update('products', id, { stock: next });
    await reloadProducts();
    say('✓ Estoque de ' + p.name + ': ' + next + ' un.');
  }
  async function toggleProduct(id, active) {
    await window.EDDU_NEON_API.update('products', id, { active: active });
    await reloadProducts();
    say(active ? '✓ Produto reativado.' : '✓ Produto inativado (registro mantido no Neon).');
  }

  /* ================= backup ================= */
  var BACKUP_MODULES = [
    { entity: 'clients', label: 'Clientes' },
    { entity: 'professionals', label: 'Profissionais' },
    { entity: 'services', label: 'Serviços' },
    { entity: 'products', label: 'Produtos & estoque' },
    { entity: 'appointments', label: 'Agenda (atendimentos)' },
    { entity: 'agenda_blocks', label: 'Bloqueios da agenda' },
    { entity: 'commands', label: 'Comandas' },
    { entity: 'command_items', label: 'Itens das comandas' },
    { entity: 'payments', label: 'Pagamentos' },
    { entity: 'payables', label: 'Contas a pagar' },
    { entity: 'receivables', label: 'Contas a receber' },
    { entity: 'financial_transactions', label: 'Movimentos financeiros / extratos' },
    { entity: 'card_invoices', label: 'Faturas de cartão' },
    { entity: 'commissions', label: 'Comissões' },
    { entity: 'coupons', label: 'Cupons' },
    { entity: 'terms', label: 'Documentos (guias e termos)' },
    { entity: 'anamneses', label: 'Anamneses (dado clínico — guarde com cuidado)' },
    { entity: 'before_after_gallery', label: 'Antes/depois (referências das fotos)' },
    { entity: 'loyalty_accounts', label: 'Fidelidade (contas)' },
    { entity: 'loyalty_transactions', label: 'Fidelidade (movimentos)' },
    { entity: 'quotes', label: 'Orçamentos' },
    { entity: 'referrals', label: 'Indicações' },
    { entity: 'gift_cards', label: 'Gift cards' },
    { entity: 'appointment_services', label: 'Serviços dos agendamentos' },
    { entity: 'receivable_installments', label: 'Parcelas a receber' },
    { entity: 'notifications', label: 'Notificações' },
    { entity: 'credit_accounts', label: 'Crédito de clientes (contas)' },
    { entity: 'credit_alerts', label: 'Crédito de clientes (alertas)' },
    { entity: 'recurring_payments', label: 'Pagamentos recorrentes' },
    { entity: 'ocr_documents', label: 'Documentos lidos (OCR)' },
    { entity: 'open_finance_connections', label: 'Conexões Open Finance' },
    { entity: 'account_actions', label: 'Ações de conta (auditoria)' }
  ];
  var BACKUP_LIMIT = 500;

  /* Paginação do backup (auditoria 21/12): busca página a página
     (limit+offset) até a API dizer que não truncou. Se o servidor
     ainda não suportar offset (devolve a mesma primeira página), a
     duplicidade é detectada, a busca para e o módulo é marcado como
     truncado no arquivo e na tela — nunca duplica nem finge completo. */
  async function fetchAllPages(fetchPage, pageSize) {
    var size = pageSize || BACKUP_LIMIT;
    var all = [];
    var seen = {};
    var offset = 0;
    var pages = 0;
    var truncated = false;
    for (;;) {
      var page = await fetchPage(size, offset);
      var list = Array.isArray(page) ? page : [];
      pages++;
      var fresh = list.filter(function (row) {
        var key = row && row.id != null ? String(row.id) : null;
        if (key && seen[key]) return false;
        if (key) seen[key] = true;
        return true;
      });
      all = all.concat(fresh);
      var pageTruncated = list.truncated === true || list.length >= size;
      if (!pageTruncated) break;
      if (!fresh.length || list.length < size) { truncated = true; break; }
      offset += list.length;
      if (pages >= 40) { truncated = true; break; } /* teto de segurança: 20 mil registros/módulo */
    }
    return { rows: all, pages: pages, truncated: truncated };
  }
  function buildBackup(entitiesData, exportedAt, pagination) {
    var entities = {};
    var counts = {};
    var possiblyTruncated = [];
    Object.keys(entitiesData || {}).forEach(function (entity) {
      var rows = Array.isArray(entitiesData[entity]) ? entitiesData[entity] : [];
      entities[entity] = rows;
      counts[entity] = rows.length;
      var meta = pagination && pagination[entity];
      if (meta ? meta.truncated : rows.length >= BACKUP_LIMIT) possiblyTruncated.push(entity);
    });
    return {
      app: 'ED & DU | Terapia da Beleza',
      kind: 'eddu-backup',
      version: 2,
      exported_at: exportedAt || new Date().toISOString(),
      source: 'Neon PostgreSQL (buscado na hora da exportação, paginado)',
      page_size: BACKUP_LIMIT,
      limit_per_module: BACKUP_LIMIT,
      pagination: pagination || {},
      possibly_truncated: possiblyTruncated,
      counts: counts,
      entities: entities
    };
  }
  function validateBackupFile(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Arquivo não é um backup do ED & DU (JSON inválido).');
    if (parsed.kind !== 'eddu-backup') throw new Error('Arquivo não é um backup do ED & DU (marcador ausente).');
    if (!parsed.entities || typeof parsed.entities !== 'object') throw new Error('Backup sem a seção de dados (entities).');
    var counts = {};
    Object.keys(parsed.entities).forEach(function (entity) {
      if (!Array.isArray(parsed.entities[entity])) throw new Error('Backup com módulo inválido: ' + entity);
      counts[entity] = parsed.entities[entity].length;
    });
    return { exported_at: parsed.exported_at || null, counts: counts };
  }

  var backupError = '';
  var backupResult = '';
  function backupHtml() {
    var html = '<h2>Backup dos dados</h2>' +
      '<p class="sub">Exporta um arquivo JSON com os dados reais do Neon, buscados na hora. Guarde o arquivo em lugar seguro: ele contém dados pessoais e financeiros do salão.</p>';
    if (backupError) html += '<div class="card" role="alert" style="border-color:#c0392b;color:#8b1e12"><b>Não deu certo:</b> ' + esc(backupError) + '</div>';
    if (backupResult) html += '<div class="card" role="status">' + backupResult + '</div>';
    html += '<div class="card"><h3>Exportar</h3><p class="sub">Escolha os módulos. A exportação busca página a página (' + BACKUP_LIMIT + ' por página) até trazer tudo; se algum módulo não puder ser completado, o arquivo e esta tela avisam qual.</p>' +
      BACKUP_MODULES.map(function (m) {
        return '<label style="display:flex;gap:10px;align-items:center;font-size:14px"><input type="checkbox" data-eddu-backup-module="' + esc(m.entity) + '" checked style="width:auto;margin:0"> ' + esc(m.label) + '</label>';
      }).join('') +
      '<button type="button" class="btn primary full" data-eddu-backup-export="1">⬇ Exportar backup (JSON)</button></div>';
    html += '<div class="card"><h3>Restaurar</h3>' +
      '<p class="sub"><b>A restauração não é feita por esta tela.</b> Sobrescrever o Neon a partir de um arquivo pode apagar dado real mais novo, então restaurar é feito pelo Neon (cópia/branch do banco) com o suporte, usando este arquivo como referência. Nada aqui finge restaurar.</p>' +
      '<p class="sub">Você pode <b>conferir</b> um arquivo de backup: a conferência só lê e conta os registros, não grava nada.</p>' +
      '<label>Arquivo de backup (.json)<input type="file" id="edduBackupFile" accept=".json,application/json"></label>' +
      '<button type="button" class="btn full" data-eddu-backup-check="1">Conferir arquivo (sem gravar)</button></div>';
    html += '<button type="button" class="btn full" onclick="openSheet(\'settings\')">← Configurações</button>';
    return html;
  }
  function refreshBackupView() {
    var host = document.getElementById('view');
    if (host && host.querySelector('[data-eddu-backup-export]')) host.innerHTML = backupHtml();
  }
  async function exportBackup() {
    if (!window.EDDU_NEON_API) throw new Error('Conexão com o Neon ainda não está pronta. Entre de novo e tente outra vez.');
    var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-eddu-backup-module]:checked'));
    if (!boxes.length) throw new Error('Marque pelo menos um módulo para exportar.');
    var data = {};
    var pagination = {};
    for (var i = 0; i < boxes.length; i++) {
      var entity = boxes[i].getAttribute('data-eddu-backup-module');
      var result = await fetchAllPages(function (limit, offset) {
        return window.EDDU_NEON_API.get(entity, { limit: limit, offset: offset });
      }, BACKUP_LIMIT);
      data[entity] = result.rows;
      pagination[entity] = { pages: result.pages, fetched: result.rows.length, truncated: result.truncated };
    }
    var backup = buildBackup(data, null, pagination);
    var blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'ed-du-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    var total = Object.keys(backup.counts).reduce(function (s, k) { return s + backup.counts[k]; }, 0);
    backupResult = '<b>✓ Backup exportado:</b> ' + total + ' registros em ' + Object.keys(backup.counts).length + ' módulos.' +
      (backup.possibly_truncated.length
        ? '<br>⚠️ Módulos incompletos nesta exportação (o servidor não entregou todas as páginas): ' + esc(backup.possibly_truncated.join(', ')) + '.'
        : '');
    say('✓ Backup exportado.');
  }
  async function checkBackupFile() {
    var input = document.getElementById('edduBackupFile');
    var file = input && input.files && input.files[0];
    if (!file) throw new Error('Escolha o arquivo de backup primeiro.');
    var text = await file.text();
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { throw new Error('Arquivo não é um JSON válido.'); }
    var info = validateBackupFile(parsed);
    var lines = Object.keys(info.counts).sort().map(function (k) { return esc(k) + ': ' + info.counts[k]; }).join('<br>');
    backupResult = '<b>✓ Arquivo conferido</b> (nada foi gravado).' +
      (info.exported_at ? '<br>Exportado em ' + esc(new Date(info.exported_at).toLocaleString('pt-BR')) + '.' : '') +
      '<br>' + lines;
  }

  /* ================= PWA / instalar ================= */
  var deferredInstallPrompt = null;
  var installOutcome = '';
  function isStandalone() {
    try {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        window.navigator.standalone === true;
    } catch (e) { return false; }
  }
  function installInstructions() {
    var ua = String((window.navigator && window.navigator.userAgent) || '');
    if (/iphone|ipad|ipod/i.test(ua)) {
      return 'No iPhone/iPad: abra no Safari, toque em Compartilhar (quadrado com seta) e depois em "Adicionar à Tela de Início".';
    }
    if (/android/i.test(ua)) {
      return 'No Android: abra o menu ⋮ do Chrome e toque em "Instalar app" (ou "Adicionar à tela inicial").';
    }
    return 'No computador: use o ícone de instalar na barra de endereço do Chrome/Edge, ou o menu do navegador → "Instalar ED & DU".';
  }
  function installCardHtml() {
    if (isStandalone()) {
      return '<div class="card"><h3>📱 App instalado</h3><p class="sub">Você já está usando o ED &amp; DU como app instalado neste aparelho.</p></div>';
    }
    return '<div class="card"><h3>📱 Instalar app</h3>' +
      '<p class="sub">Instale o ED &amp; DU na tela inicial: abre em tela cheia, com o lótus dourado, sem barra do navegador. Os dados continuam no Neon e precisam de internet.</p>' +
      (installOutcome ? '<p class="sub" role="status">' + esc(installOutcome) + '</p>' : '') +
      '<button type="button" class="btn primary full" data-eddu-install="1">Instalar app</button>' +
      '<p class="sub" data-eddu-install-help="1" hidden></p></div>';
  }
  async function installApp(button) {
    if (deferredInstallPrompt) {
      var promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      await promptEvent.prompt();
      var choice = await promptEvent.userChoice;
      installOutcome = choice && choice.outcome === 'accepted'
        ? '✓ Instalação aceita. O ícone do ED & DU vai aparecer na tela inicial.'
        : 'Instalação cancelada. Você pode instalar quando quiser por aqui.';
      say(installOutcome);
      return;
    }
    var help = document.querySelector('[data-eddu-install-help]');
    if (help) { help.hidden = false; help.textContent = installInstructions(); }
    say('Siga a instrução na tela para instalar.');
  }
  function registerServiceWorker() {
    try {
      if (!('serviceWorker' in navigator)) return;
      if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
      navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then(function (registration) { if (registration && registration.update) return registration.update(); })
        .catch(function () {
        /* Sem SW o app continua funcionando no navegador; nada é fingido. */
      });
    } catch (e) { /* idem */ }
  }

  /* ================= horários ================= */
  function scheduleHtml() {
    var rows = [1, 2, 3, 4, 5, 6, 0].map(function (day) {
      var hours = EXPEDIENTE.workingHours[day];
      return '<div class="row"><span>' + DAY_NAMES[day] + '</span><b>' +
        (hours ? hours[0] + '–' + hours[1] : 'Fechado') + '</b></div>';
    }).join('');
    return '<div class="masterFinance"><h2>Horários e bloqueios</h2>' +
      '<p class="sub">Expediente real usado pela agenda inteligente (fuso ' + EXPEDIENTE.timezone + '). ' +
      'É este horário que a IA do WhatsApp respeita ao oferecer vagas.</p>' +
      '<div class="card">' + rows +
      '<div class="row"><span>Descanso entre clientes</span><b>' + EXPEDIENTE.restMinutes + ' min</b></div></div>' +
      '<div class="card"><h3>Como alterar</h3>' +
      '<p class="sub">Hoje o expediente não é editável nesta tela: ele vive no padrão da agenda e pode ser ' +
      'sobrescrito pela variável <b>AGENDA_EXPEDIENTE_JSON</b> (e o descanso por <b>AGENDA_DESCANSO_MIN</b>) ' +
      'no painel da Cloudflare. Bloqueios pontuais e férias são lançados na Agenda. ' +
      'Quando o expediente virar cadastro no Neon, a edição entra aqui — sem fingir que já salva.</p></div>' +
      '<button class="btn primary full" onclick="openSheet(\'agenda\')">Abrir Agenda</button>' +
      '<button class="btn full" onclick="openSheet(\'settings\')">← Configurações</button></div>';
  }

  /* ================= entradas no menu ================= */
  function extraCardsHtml() {
    if (isClientMode()) return '';
    var alerts = lowStockProducts(products()).length;
    return '<div class="grid2">' +
      '<button type="button" class="card" onclick="openSheet(\'productsStock\')"><b>📦 Produtos &amp; Estoque</b><p>' +
      (alerts ? '⚠️ ' + alerts + ' em alerta de reposição' : 'Cadastro, estoque e mínimo') + '</p></button>' +
      '<button type="button" class="card" onclick="openSheet(\'backupData\')"><b>💾 Backup</b><p>Exportar dados do Neon</p></button>' +
      '</div>' + installCardHtml();
  }

  function installViews() {
    if (!window.views || window.views.__edduEstoquePwaBackupInstalled) return;
    window.views.__edduEstoquePwaBackupInstalled = true;

    window.views.productsStock = function () {
      stockError = '';
      /* Busca fresca no Neon e redesenha se a tela continuar aberta. */
      reloadProducts().then(refreshStockView).catch(function (e) {
        stockError = String((e && e.message) || e);
        refreshStockView();
      });
      return productsStockHtml();
    };
    window.views.backupData = function () { backupError = ''; return backupHtml(); };
    window.views.scheduleSettingsV9 = function () { return scheduleHtml(); };

    var priorMore = window.views.more;
    if (typeof priorMore === 'function') {
      window.views.more = function () {
        return priorMore.apply(this, arguments) + extraCardsHtml();
      };
    }
    var priorSettings = window.views.settings;
    if (typeof priorSettings === 'function') {
      window.views.settings = function () {
        var html = String(priorSettings.apply(this, arguments));
        /* Corrige o texto fixo divergente (09–18) e liga Horários à tela real. */
        html = html.replace(/09:00–18:00/g, '09:00–19:00');
        html = html.replace(/onclick="toast\('Horários de atendimento'\)"/g, 'onclick="openSheet(\'scheduleSettingsV9\')"');
        if (!isClientMode()) {
          html += '<div class="option" onclick="openSheet(\'productsStock\')" style="cursor:pointer"><span><b>Produtos &amp; Estoque</b><small>Cadastro, estoque, mínimo e alerta</small></span>›</div>' +
            '<div class="option" onclick="openSheet(\'backupData\')" style="cursor:pointer"><span><b>Backup dos dados</b><small>Exportar JSON do Neon · restauração via Neon/suporte</small></span>›</div>' +
            installCardHtml();
        }
        return html;
      };
    }
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      deferredInstallPrompt = event;
    });
    window.addEventListener('appinstalled', function () {
      deferredInstallPrompt = null;
      installOutcome = '✓ ED & DU instalado neste aparelho.';
      say(installOutcome);
    });
    window.addEventListener('eddu-neon-data-changed', function (event) {
      if (event.detail && event.detail.entity === 'products') refreshStockView();
    });
  }

  installViews();
  registerServiceWorker();
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('DOMContentLoaded', function () { installViews(); registerServiceWorker(); });
    document.addEventListener('click', async function (event) {
      var t = event.target && event.target.closest
        ? event.target.closest('[data-eddu-prod-save],[data-eddu-prod-cancel],[data-eddu-prod-edit],[data-eddu-prod-adjust],[data-eddu-prod-toggle],[data-eddu-backup-export],[data-eddu-backup-check],[data-eddu-install]')
        : null;
      if (!t) return;
      event.preventDefault();
      if (t.dataset.busy === '1' || stockBusy) return;
      t.dataset.busy = '1';
      stockBusy = true;
      try {
        if (t.hasAttribute('data-eddu-prod-save')) { await saveProduct(); stockError = ''; refreshStockView(); }
        else if (t.hasAttribute('data-eddu-prod-cancel')) { editingId = null; refreshStockView(); }
        else if (t.hasAttribute('data-eddu-prod-edit')) {
          editingId = t.getAttribute('data-eddu-prod-edit');
          refreshStockView();
          var nameEl = document.getElementById('edduProdName');
          if (nameEl && nameEl.focus) nameEl.focus();
        }
        else if (t.hasAttribute('data-eddu-prod-adjust')) { await adjustStock(t.getAttribute('data-id'), Number(t.getAttribute('data-eddu-prod-adjust'))); stockError = ''; refreshStockView(); }
        else if (t.hasAttribute('data-eddu-prod-toggle')) { await toggleProduct(t.getAttribute('data-id'), t.getAttribute('data-eddu-prod-toggle') === '1'); stockError = ''; refreshStockView(); }
        else if (t.hasAttribute('data-eddu-backup-export')) { await exportBackup(); backupError = ''; refreshBackupView(); }
        else if (t.hasAttribute('data-eddu-backup-check')) { await checkBackupFile(); backupError = ''; refreshBackupView(); }
        else if (t.hasAttribute('data-eddu-install')) { await installApp(t); }
      } catch (e) {
        var message = String((e && e.message) || e);
        if (t.hasAttribute('data-eddu-backup-export') || t.hasAttribute('data-eddu-backup-check')) {
          backupError = message; refreshBackupView();
        } else if (t.hasAttribute('data-eddu-install')) {
          say(message);
        } else {
          stockError = message; refreshStockView();
        }
      } finally {
        t.dataset.busy = '';
        stockBusy = false;
      }
    });
  }

  /* Núcleo puro exposto para smoke (sem Neon, sem dado real). */
  window.EDDU_ESTOQUE_PWA_BACKUP = {
    EXPEDIENTE: EXPEDIENTE,
    BACKUP_MODULES: BACKUP_MODULES,
    BACKUP_LIMIT: BACKUP_LIMIT,
    buildProductPayload: buildProductPayload,
    productAlert: productAlert,
    lowStockProducts: lowStockProducts,
    buildBackup: buildBackup,
    fetchAllPages: fetchAllPages,
    validateBackupFile: validateBackupFile,
    installInstructions: installInstructions,
    productsStockHtml: productsStockHtml,
    backupHtml: backupHtml,
    scheduleHtml: scheduleHtml,
    installCardHtml: installCardHtml
  };
})();
