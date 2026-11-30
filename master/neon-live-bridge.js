/* ED & DU MASTER 46.0.0 — API bridge. Browser storage is never treated as the database. */
(function () {
  'use strict';
  const TABLES = {
    clients: 'clients',
    professionals: 'professionals',
    services: 'services',
    products: 'products',
    appointments: 'appointments',
    appointment_services: 'appointment_services',
    commands: 'commands',
    command_items: 'command_items',
    financial_transactions: 'financial_transactions',
    agenda_blocks: 'agenda_blocks',
    coupons: 'coupons',
    payments: 'payments',
    receivables: 'receivables',
    receivable_installments: 'receivable_installments',
    payables: 'payables',
    card_invoices: 'card_invoices',
    commissions: 'commissions',
    quotes: 'quotes',
    referrals: 'referrals',
    gift_cards: 'gift_cards',
    notifications: 'notifications',
    terms: 'terms',
    anamneses: 'anamneses',
    before_after_gallery: 'before_after_gallery',
    open_finance_connections: 'open_finance_connections',
    loyalty_accounts: 'loyalty_accounts',
    loyalty_transactions: 'loyalty_transactions',
    credit_accounts: 'credit_accounts',
    credit_alerts: 'credit_alerts',
    recurring_payments: 'recurring_payments',
    ocr_documents: 'ocr_documents',
    account_actions: 'account_actions'
  };
  const DATA_KEYS = {
    clients: 'clients', professionals: 'professionals', services: 'services', products: 'products',
    appointments: 'appointments', appointment_services: 'appointmentServices', commands: 'commands', financial_transactions: 'financialTransactions',
    agenda_blocks: 'blocks', payments: 'payments', payables: 'payables', receivables: 'receivables',
    commissions: 'commissions', anamneses: 'anamneses', terms: 'terms', coupons: 'coupons',
    gift_cards: 'giftCards', referrals: 'referrals', card_invoices: 'cardInvoices',
    receivable_installments: 'receivableInstallments', command_items: 'commandItems',
    notifications: 'notifications', quotes: 'quotes', loyalty_accounts: 'loyaltyAccounts',
    loyalty_transactions: 'loyaltyTransactions', credit_accounts: 'creditAccounts',
    credit_alerts: 'creditAlerts', recurring_payments: 'recurringPayments',
    ocr_documents: 'ocrDocuments', before_after_gallery: 'beforeAfterGallery',
    open_finance_connections: 'openFinanceConnections', account_actions: 'accountActions'
  };
  const state = () => window.data && typeof window.data === 'object' ? window.data : (window.data = {});
  const waitReady = async () => {
    if (window.__EDDU_NEON_READY === true) return;
    if (window.__EDDU_NEON_READY === false) throw new Error(window.__EDDU_NEON_LAST_ERROR || 'Neon indisponível.');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Tempo esgotado aguardando Neon Auth.')), 12000);
      window.addEventListener('eddu-neon-ready', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    if (window.__EDDU_NEON_READY !== true) throw new Error(window.__EDDU_NEON_LAST_ERROR || 'Neon indisponível.');
  };
  const ERROR_TEXT = {
    DATABASE_NOT_CONFIGURED:'Banco de dados: a conexão com o Neon (NEON_DATABASE_URL) não está configurada no servidor.',
    DATABASE_OPERATION_FAILED:'Banco de dados: o Neon recusou a operação.',
    UNAUTHORIZED:'Permissão: sessão inválida ou expirada.',
    APPLICATION_USER_NOT_ACTIVE:'Permissão: usuário do sistema inativo ou não vinculado.',
    FORBIDDEN:'Permissão: seu perfil não pode executar esta ação.',
    INVALID_ORIGIN:'Permissão: a origem da requisição foi recusada pelo servidor.',
    ENTITY_NOT_ALLOWED:'API: módulo não autorizado no servidor.',
    INVALID_BODY:'Validação: dados enviados em formato inválido.',
    EMPTY_PAYLOAD:'Validação: nenhum campo válido foi enviado.',
    NOT_FOUND:'API: registro não encontrado.',
    INVALID_APPOINTMENT_PERIOD:'Validação: período do agendamento inválido.',
    INVALID_APPOINTMENT_STATUS:'Validação: status do agendamento inválido.',
    INVALID_AMOUNT:'Validação: valor inválido.',
    INVALID_DURATION:'Validação: duração inválida.',
    INVALID_TRANSACTION_DIRECTION:'Validação: tipo de lançamento inválido.',
    CONFLICT:'Conflito: já existe um registro com estes dados.'
  };
  function describeError(result, status) {
    const raw = result?.error;
    const code = typeof raw === 'string' ? raw : String(raw?.code || raw?.message || '');
    let text = ERROR_TEXT[code] || (code.endsWith('_required') ? 'Campo obrigatório: ' + code.replace(/_required$/, '') + '.' : '');
    if (!text && typeof raw === 'object' && raw?.message) text = 'API: ' + String(raw.message);
    if (!text && code) text = 'API: ' + code;
    if (!text) text = status === 404 ? 'API: o endereço /api/data não existe neste servidor (404). A hospedagem não está executando as Functions do Cloudflare.'
      : status >= 500 ? 'Falha inesperada no servidor (' + status + ').' : 'Falha na API (' + status + ').';
    if (result?.detail) text += ' Detalhe: ' + String(result.detail);
    const error = new Error(text);
    error.code = code || 'HTTP_' + status;
    error.status = status;
    return error;
  }
  async function api(entity, method, body, query) {
    if (!TABLES[entity]) throw new Error('Entidade não autorizada: ' + entity);
    await waitReady();
    const session = window.EDDU_PUBLIC_DEV_MODE === true ? { publicDevelopment:true } : await window.EDDU_NEON_REFRESH_SESSION?.();
    if (!session) {
      window.__EDDU_NEON_AUTH_REQUIRED?.();
      throw new Error('AUTH_REQUIRED');
    }
    const url = new URL('/api/data/' + encodeURIComponent(entity), location.origin);
    if (query?.id) url.searchParams.set('id', query.id);
    if (query?.limit) url.searchParams.set('limit', String(query.limit));
    const authToken = session?.session?.token || session?.token || session?.accessToken || session?.session?.accessToken;
    if (!authToken && window.EDDU_PUBLIC_DEV_MODE !== true) throw new Error('NEON_SESSION_TOKEN_UNAVAILABLE');
    let response;
    try { response = await fetch(url.toString(), {
      method: method || 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(authToken ? { Authorization: 'Bearer ' + authToken } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    }); } catch (networkError) {
      throw new Error('Conexão: não foi possível contatar a API do sistema. Verifique a internet e tente novamente.');
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok === false) {
      if (response.status === 401) window.__EDDU_NEON_AUTH_REQUIRED?.();
      throw describeError(result, response.status);
    }
    return result;
  }
  function applyRows(entity, rows) {
    const key = DATA_KEYS[entity];
    if (!key) return;
    state()[key] = Array.isArray(rows) ? rows : [];
    window.dispatchEvent(new CustomEvent('eddu-neon-data-loaded', { detail: { entity, key, rows: state()[key] } }));
  }
  function hydrateCommands() {
    if (!window.state) return;
    const commands = Array.isArray(state().commands) ? state().commands : [];
    const items = Array.isArray(state().commandItems) ? state().commandItems : [];
    const clients = Array.isArray(state().clients) ? state().clients : [];
    for (const command of commands) {
      command.items = items.filter(item => item.command_id === command.id).map(item => ({ ...item, service:item.description, qty:Number(item.quantity || 1), price:Number(item.unit_price || 0) }));
      command.grossAmount = Number(command.grossAmount ?? command.subtotal ?? command.total ?? 0);
      command.netAmount = Number(command.netAmount ?? command.total ?? 0);
      command.discount = Number(command.discount || 0);
      if (!command.client && command.client_id) command.client = clients.find(client => client.id === command.client_id)?.name || '';
      if (!command.service && command.items.length) command.service = command.items[0].description;
    }
    window.state.commands = commands;
    if (!commands.some(command => command.id === window.state.activeCommandId)) window.state.activeCommandId = commands[0]?.id || null;
  }
  async function load(entity, options) {
    const result = await api(entity, 'GET', undefined, options);
    applyRows(entity, result.data || []);
    return result.data || [];
  }
  async function create(entity, payload) {
    const result = await api(entity, 'POST', payload);
    const row = result.data;
    if (row) {
      const key = DATA_KEYS[entity];
      if (key) state()[key] = [row, ...(Array.isArray(state()[key]) ? state()[key].filter(item => item.id !== row.id) : [])];
      if (entity === 'commands') hydrateCommands();
      window.dispatchEvent(new CustomEvent('eddu-neon-data-changed', { detail: { operation: 'insert', entity, row } }));
    }
    return row;
  }
  async function update(entity, id, patch) {
    if (!id) throw new Error('ID_REQUIRED');
    const result = await api(entity, 'PATCH', { ...patch, id });
    const row = result.data;
    const key = DATA_KEYS[entity];
    if (row && key) state()[key] = (state()[key] || []).map(item => item.id === id ? row : item);
    if (entity === 'commands') hydrateCommands();
    window.dispatchEvent(new CustomEvent('eddu-neon-data-changed', { detail: { operation: 'update', entity, row } }));
    return row;
  }
  async function remove(entity, id) {
    if (!id) throw new Error('ID_REQUIRED');
    const result = await api(entity, 'DELETE', undefined, { id });
    const key = DATA_KEYS[entity];
    if (key) state()[key] = (state()[key] || []).filter(item => item.id !== id);
    if (entity === 'commands') hydrateCommands();
    window.dispatchEvent(new CustomEvent('eddu-neon-data-changed', { detail: { operation: 'delete', entity, id } }));
    return result;
  }
  const CORE_ENTITIES = new Set(['clients','professionals','services','products','commands','command_items']);
  async function sync() {
    if (window.__EDDU_NEON_SYNCING) return;
    window.__EDDU_NEON_SYNCING = true;
    try {
      await waitReady();
      const session = window.EDDU_PUBLIC_DEV_MODE === true ? { publicDevelopment:true } : await window.EDDU_NEON_REFRESH_SESSION?.();
      if (!session) {
        window.__EDDU_NEON_CONNECTED = false;
        window.__EDDU_NEON_ENTITY_STATUS = {};
        window.__EDDU_NEON_AUTH_REQUIRED?.();
        return false;
      }
      const entities = Object.keys(TABLES);
      const results = await Promise.allSettled(entities.map(entity => load(entity, { limit: 500 })));
      const failed = results.map((result, index) => result.status === 'rejected' ? { entity: entities[index], error: String(result.reason?.message || result.reason) } : null).filter(Boolean);
      const entityStatus = {};
      results.forEach((result, index) => {
        entityStatus[entities[index]] = result.status === 'fulfilled'
          ? { ok:true, count:Array.isArray(result.value) ? result.value.length : 0 }
          : { ok:false, error:String(result.reason?.message || result.reason) };
      });
      window.__EDDU_NEON_ENTITY_STATUS = entityStatus;
      const coreFailed = failed.filter(item => CORE_ENTITIES.has(item.entity));
      hydrateCommands();
      window.__EDDU_NEON_CONNECTED = coreFailed.length === 0;
      window.__EDDU_NEON_SYNC_ERRORS = failed;
      window.__EDDU_NEON_CORE_SYNC_ERRORS = coreFailed;
      if (failed.length) console.error('[EDDU] Neon synchronization errors:', failed);
      window.dispatchEvent(new CustomEvent('eddu-neon-sync-complete', { detail: { connected:coreFailed.length === 0, errors:failed, coreErrors:coreFailed, entityStatus } }));
      return coreFailed.length === 0;
    } finally {
      window.__EDDU_NEON_SYNCING = false;
    }
  }
  window.EDDU_NEON_API = Object.freeze({ get: load, insert: create, update, delete: remove, sync, entities: Object.freeze(Object.keys(TABLES)) });
  window.EDDU_NEON_SYNC = sync;
  window.addEventListener('eddu-neon-authenticated', sync);
  window.addEventListener('eddu-neon-session-changed', event => {
    if (event.detail?.authenticated) sync();
    else window.__EDDU_NEON_CONNECTED = false;
  });
  window.addEventListener('online', () => { if (window.__EDDU_NEON_SESSION) sync(); });
  window.addEventListener('eddu-neon-ready', () => { if (window.__EDDU_NEON_SESSION) sync(); });
  setTimeout(() => { if (window.__EDDU_NEON_SESSION) sync(); }, 1200);
})();