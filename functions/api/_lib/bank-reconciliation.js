/* ED & DU — Conciliação bancária + histórico financeiro (dez/2026).
   Lógica pura, sem banco e sem DOM: leitura de extrato OFX/CSV/texto
   (PDF/foto), chave de deduplicação, sugestão de classificação,
   casamento com os registros do app e análise do histórico.
   O Carlos sobe o extrato das contas do salão (Nubank, PagBank e
   PicPay quando tiver movimento) com frequência; o histórico fica
   acumulado no Neon e subir o mesmo período duas vezes não duplica.
   Nada é inventado: linha sem data/valor legível não vira movimentação
   e divergência (app sem extrato / extrato sem app) aparece registrada,
   nunca some em silêncio. */

export const BANK_ACCOUNTS = ['Nubank', 'PagBank', 'PicPay'];
export const CLASSIFICATIONS = ['venda', 'despesa', 'transferencia', 'taxa', 'rendimento', 'outro'];
export const CLASSIFICATION_LABELS = {
  venda: 'Venda/recebimento', despesa: 'Despesa', transferencia: 'Transferência entre contas',
  taxa: 'Taxa/tarifa', rendimento: 'Rendimento', outro: 'Outro'
};

const round2 = v => Math.round(Number(v || 0) * 100) / 100;
const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();

export function normalizeDescription(value) {
  return clean(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/* Valor monetário em qualquer formato que os bancos exportam:
   "-123.45" (OFX/CSV Nubank), "-1.234,56" (pt-BR), "R$ 1.234,56",
   "123,45 D" / "123,45 C". Devolve número com sinal ou null. */
export function parseAmountToken(token) {
  if (token === null || token === undefined) return null;
  let s = String(token).trim().replace(/R\$/gi, '').trim();
  if (!s) return null;
  let sign = 1;
  const dc = s.match(/([DC])\s*$/i);
  if (dc && /\d/.test(s)) { sign = dc[1].toUpperCase() === 'D' ? -1 : 1; s = s.slice(0, dc.index).trim(); }
  if (/^-/.test(s) || /^\(.*\)$/.test(s)) sign = -1;
  s = s.replace(/[()+\-\s]/g, '');
  if (!/^[\d.,]+$/.test(s)) return null;
  let n;
  if (s.includes(',')) n = Number(s.replace(/\./g, '').replace(',', '.'));
  else n = Number(s);
  if (!Number.isFinite(n)) return null;
  return round2(sign * n);
}

function isoDate(y, m, d) {
  y = Number(y); m = Number(m); d = Number(d);
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const iso = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const dt = new Date(iso + 'T12:00:00Z');
  return dt.getUTCDate() === d && dt.getUTCMonth() === m - 1 ? iso : null;
}
export function parseDateToken(token, fallbackYear) {
  const s = clean(token);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return isoDate(m[1], m[2], m[3]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})/); /* OFX DTPOSTED */
  if (m) return isoDate(m[1], m[2], m[3]);
  m = s.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (m) {
    let y = m[3] ? Number(m[3]) : Number(fallbackYear || new Date().getFullYear());
    if (y < 100) y += 2000;
    return isoDate(y, m[2], m[1]);
  }
  return null;
}

/* ---------- OFX (exportado pelos apps dos bancos) ---------- */
export function parseOFX(text) {
  const raw = String(text || '');
  const entries = [];
  const blocks = raw.split(/<STMTTRN>/i).slice(1);
  for (const block of blocks) {
    const field = name => {
      const m = block.match(new RegExp('<' + name + '>([^<\\r\\n]+)', 'i'));
      return m ? clean(m[1]) : '';
    };
    const date = parseDateToken(field('DTPOSTED'));
    const amount = parseAmountToken(field('TRNAMT'));
    const description = clean(field('MEMO') || field('NAME') || field('PAYEE'));
    const bankId = field('FITID') || null;
    if (!date || amount === null || amount === 0 || !description) continue;
    entries.push({ date, description: description.slice(0, 240), amount, balance: null, bank_id: bankId });
  }
  let finalBalance = null;
  const bal = raw.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i);
  if (bal) finalBalance = parseAmountToken(bal[1]);
  return { entries, final_balance: finalBalance, format: 'ofx' };
}

/* ---------- CSV (Nubank: Data,Valor,Identificador,Descrição;
   PagBank e outros: separador ; ou , com cabeçalho próprio) ---------- */
function splitCsvLine(line, delimiter) {
  const out = []; let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(v => v.trim());
}
export function parseCSV(text) {
  const lines = String(text || '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return { entries: [], final_balance: null, format: 'csv' };
  const delimiter = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
  const header = splitCsvLine(lines[0], delimiter).map(h => normalizeDescription(h));
  const col = names => header.findIndex(h => names.some(n => h === n || h.includes(n)));
  const dateCol = col(['data', 'date']);
  const amountCol = col(['valor', 'amount', 'quantia']);
  const descCol = col(['descricao', 'description', 'historico', 'detalhe', 'memo']);
  const balanceCol = col(['saldo', 'balance']);
  const idCol = col(['identificador', 'id', 'fitid', 'documento']);
  const typeCol = col(['tipo', 'type', 'natureza']);
  const hasHeader = dateCol >= 0 && amountCol >= 0;
  const entries = [];
  for (let i = hasHeader ? 1 : 0; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    if (cells.length < 2) continue;
    const date = parseDateToken(hasHeader ? cells[dateCol] : cells[0]);
    let amount = parseAmountToken(hasHeader ? cells[amountCol] : cells[1]);
    if (!date || amount === null || amount === 0) continue;
    if (hasHeader && typeCol >= 0 && amount > 0) {
      const t = normalizeDescription(cells[typeCol]);
      if (/^(d|debito|saida|pagamento)$/.test(t)) amount = -amount;
    }
    const description = clean(hasHeader && descCol >= 0 ? cells[descCol] : cells.slice(2).join(' '));
    if (!description) continue;
    entries.push({
      date, description: description.slice(0, 240), amount,
      balance: hasHeader && balanceCol >= 0 ? parseAmountToken(cells[balanceCol]) : null,
      bank_id: hasHeader && idCol >= 0 ? clean(cells[idCol]) || null : null
    });
  }
  const withBalance = entries.filter(e => e.balance !== null);
  return { entries, final_balance: withBalance.length ? withBalance[withBalance.length - 1].balance : null, format: 'csv' };
}

/* ---------- Texto de PDF/foto (contorno, mesmo leitor da fatura) ---------- */
const STATEMENT_SKIP = /\b(saldo anterior|saldo final|saldo do dia|saldo disponivel|saldo bloqueado|extrato|periodo|agencia|conta corrente|limite|total de entradas|total de saidas)\b/i;
export function parseStatementText(text, fallbackYear) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const entries = [];
  let finalBalance = null;
  for (const line of lines) {
    const moneyTokens = line.match(/-?\d{1,3}(?:\.\d{3})*,\d{2}\s*[DC]?|-?\d+\.\d{2}\s*[DC]?/g) || [];
    if (!moneyTokens.length) continue;
    if (/\bsaldo (final|atual|disponivel)\b/i.test(line)) {
      finalBalance = parseAmountToken(moneyTokens[moneyTokens.length - 1]);
      continue;
    }
    if (STATEMENT_SKIP.test(line)) continue;
    const dateMatch = line.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (!dateMatch) continue;
    const date = parseDateToken(dateMatch[0], fallbackYear);
    if (!date) continue;
    /* Último valor da linha costuma ser o saldo; com 2+ valores, o
       lançamento é o penúltimo e o saldo é o último. */
    let amount, balance = null;
    if (moneyTokens.length >= 2) {
      amount = parseAmountToken(moneyTokens[moneyTokens.length - 2]);
      balance = parseAmountToken(moneyTokens[moneyTokens.length - 1]);
    } else amount = parseAmountToken(moneyTokens[0]);
    if (amount === null || amount === 0) continue;
    const description = clean(line
      .replace(/R\$\s*/gi, ' ')
      .replace(/-?\d{1,3}(?:\.\d{3})*,\d{2}\s*[DC]?/g, ' ')
      .replace(/-?\d+\.\d{2}\s*[DC]?/g, ' ')
      .replace(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g, ' '));
    if (description.length < 3) continue;
    entries.push({ date, description: description.slice(0, 240), amount, balance, bank_id: null });
  }
  if (finalBalance === null) {
    const withBalance = entries.filter(e => e.balance !== null);
    if (withBalance.length) finalBalance = withBalance[withBalance.length - 1].balance;
  }
  return { entries, final_balance: finalBalance, format: 'texto' };
}


/* ---------- Extrato PDF Nubank (conta PJ/PF): dia como cabeçalho
   "23 OUT 2026", seções Total de entradas/saídas e lançamentos com
   valor sem sinal — o sinal vem do tipo (recebida/crédito entra,
   enviada/pagamento sai). Totais do cabeçalho conferem a soma. */
const PT_MONTHS = { JAN:1,FEV:2,MAR:3,ABR:4,MAI:5,JUN:6,JUL:7,AGO:8,SET:9,OUT:10,NOV:11,DEZ:12 };
export function parseNubankStatementText(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const entries = [];
  let currentDate = null, finalBalance = null;
  for (const line of lines) {
    const day = line.match(/^(\d{1,2})\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\s+(\d{4})\b/i);
    if (day) { currentDate = isoDate(day[3], PT_MONTHS[day[2].toUpperCase()], day[1]); continue; }
    if (/^saldo final do per[ií]odo\s+[\d.,]+$/i.test(line)) {
      finalBalance = parseAmountToken(line.match(/[\d.]+,\d{2}/)[0]); continue;
    }
    if (!currentDate) continue;
    if (/^(total de (entradas|sa[ií]das)|saldo do dia|saldo inicial|rendimento l[ií]quido)\b/i.test(line)) continue;
    const m = line.match(/^(.+?)\s+([\d.]+,\d{2})$/);
    if (!m) continue;
    const description = clean(m[1]);
    const value = parseAmountToken(m[2]);
    if (!value || description.length < 3) continue;
    const d = normalizeDescription(description);
    let sign = null;
    if (/(recebid|credito em conta|deposito|rendimento)/.test(d)) sign = 1;
    else if (/(enviad|pagamento|debito|compra|saque|tarifa)/.test(d)) sign = -1;
    if (sign === null) continue;
    entries.push({ date: currentDate, description: description.slice(0, 240), amount: round2(sign * value), balance: null, bank_id: null });
  }
  return { entries, final_balance: finalBalance, format: 'nubank-pdf' };
}
export function isNubankStatementText(text) {
  const raw = String(text || '');
  return /movimenta[cç][oõ]es/i.test(raw) && /total de entradas/i.test(raw)
    && /\d{1,2}\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\s+\d{4}/i.test(raw);
}


/* ---------- Extrato PDF PagBank: "14/08/2026 Pix enviado - ... -R$ 77,47"
   e "Vendas - Disponivel CREDITO VISA R$ 192,73". Sinal explícito no
   R$; saldo do dia fora. Pix enviado da conta PagBank do salão para o
   próprio titular é transferência entre contas, não despesa. */
export function parsePagBankStatementText(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const entries = [];
  for (const line of lines) {
    const m = line.match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s+(.+?)\s+(-?)R\$\s*([\d.]+,\d{2})$/);
    if (!m) continue;
    if (/^saldo do dia$/i.test(m[2].trim())) continue;
    const date = parseDateToken(m[1]);
    const value = parseAmountToken(m[4]);
    if (!date || !value) continue;
    entries.push({ date, description: clean(m[2]).slice(0, 240), amount: round2((m[3] ? -1 : 1) * value), balance: null, bank_id: null });
  }
  return { entries, final_balance: null, format: 'pagbank-pdf' };
}
export function isPagBankStatementText(text) {
  const raw = String(text || '');
  return /extrato da conta/i.test(raw) && /vendas - disponivel/i.test(raw)
    && /\d{1,2}\/\d{1,2}\/\d{4}\s+.+\s+-?R\$\s*[\d.]+,\d{2}/.test(raw);
}

export function detectAndParseStatement(text, filename) {
  const raw = String(text || '');
  const name = String(filename || '').toLowerCase();
  if (/\.ofx$/i.test(name) || /<OFX>|<STMTTRN>/i.test(raw)) return parseOFX(raw);
  if (/\.csv$/i.test(name) || /^[^<\n]*(data|date)[^<\n]*(valor|amount)/i.test(raw.split(/\r?\n/)[0] || '')) return parseCSV(raw);
  if (isNubankStatementText(raw)) return parseNubankStatementText(raw);
  if (isPagBankStatementText(raw)) return parsePagBankStatementText(raw);
  return parseStatementText(raw);
}

/* ---------- Dedupe: mesmo período subido de novo não duplica ---------- */
export function dedupeKey(account, entry) {
  const acc = normalizeDescription(account);
  if (entry.bank_id) return acc + '|id|' + String(entry.bank_id).trim().toLowerCase();
  /* Saldo após o lançamento entra na chave quando o extrato traz:
     dois Pix iguais no mesmo dia têm saldos diferentes e não colidem. */
  const balance = entry.balance === null || entry.balance === undefined || entry.balance === ''
    ? '' : '|saldo:' + round2(entry.balance).toFixed(2);
  return acc + '|' + entry.date + '|' + round2(entry.amount).toFixed(2) + '|' + normalizeDescription(entry.description) + balance;
}

/* ---------- Classificação sugerida (ele confirma/corrige na tela) ---------- */
/* Titular das contas do salão: transferência em nome próprio
   (pessoal ou CNPJ) é dinheiro mudando de conta, nunca venda/despesa. */
export function isOwnHolderDescription(description) {
  const d = normalizeDescription(description);
  return /carlos eduardo braga|58 902 726|58902726|ed du terapia/.test(d);
}
export function suggestClassification(account, entry) {
  const d = normalizeDescription(entry.description);
  if (isOwnHolderDescription(entry.description)
    && /(transferencia|pix|ted|doc|enviado|recebido|deposito)/.test(d)) return 'transferencia';
  const others = BANK_ACCOUNTS.filter(a => normalizeDescription(a) !== normalizeDescription(account))
    .map(a => normalizeDescription(a));
  const mentionsOther = others.some(a => d.includes(a));
  /* Pagamento à instituição do cartão (ex.: PICPAY INSTITUICAO) é
     pagamento de fatura = despesa uma vez, não transferência. */
  if (entry.amount < 0 && /(picpay|nubank|pagbank) instituicao/.test(d)) return 'despesa';
  if (mentionsOther && /(transferencia|pix|ted|doc|enviado|recebido)/.test(d)) return 'transferencia';
  if (/^vendas - disponivel/.test(d)) return 'venda';
  if (normalizeDescription(account) === 'pagbank' && /^pix enviado/.test(d)) return 'transferencia';
  if (/(tarifa|taxa|anuidade|iof|juros cobrados)/.test(d)) return 'taxa';
  if (/(rendimento|juros recebidos|resgate|aplicacao)/.test(d) && entry.amount > 0) return 'rendimento';
  if (entry.amount > 0) return 'venda';
  return 'despesa';
}

/* ---------- Validação do que a tela manda para importar ---------- */
export function validateStatementImport(body) {
  const account = clean(body?.account);
  if (!BANK_ACCOUNTS.includes(account)) throw new Error('Escolha a conta do extrato (Nubank, PagBank ou PicPay).');
  const filename = clean(body?.filename).slice(0, 240) || 'extrato';
  const rawEntries = Array.isArray(body?.entries) ? body.entries : [];
  if (!rawEntries.length) throw new Error('Nenhuma movimentação para importar. Leia o extrato e marque ao menos uma linha.');
  if (rawEntries.length > 2000) throw new Error('Extrato muito grande de uma vez (máximo 2.000 movimentações). Suba por período menor.');
  const seen = new Map();
  const entries = [];
  for (const raw of rawEntries) {
    const date = parseDateToken(raw?.date);
    const amount = round2(raw?.amount);
    const description = clean(raw?.description).slice(0, 240);
    if (!date) throw new Error('Movimentação sem data válida: "' + (description || 'sem descrição') + '". Corrija na revisão.');
    if (!amount || !Number.isFinite(amount)) throw new Error('Movimentação sem valor válido: "' + (description || 'sem descrição') + '". Corrija na revisão.');
    if (!description) throw new Error('Movimentação sem descrição em ' + date + '. Preencha na revisão.');
    const classification = CLASSIFICATIONS.includes(raw?.classification)
      ? raw.classification : suggestClassification(account, { description, amount });
    const entry = {
      date, description, amount,
      balance: raw?.balance === null || raw?.balance === undefined || raw?.balance === '' ? null : round2(raw.balance),
      bank_id: clean(raw?.bank_id).slice(0, 120) || null,
      classification,
      /* Categoria/lado e casamento de fatura conferidos na leitura
         histórica atravessam a validação para serem guardados no
         registro — antes eram descartados aqui e a tela do
         Financeiro tinha que adivinhar tudo de novo. */
      expense_category: clean(raw?.expense_category).slice(0, 80) || null,
      expense_scope: ['salao', 'pessoal', 'compartilhada', 'a_classificar'].includes(raw?.expense_scope)
        ? raw.expense_scope : null,
      invoice_payment: raw?.invoice_payment === true,
      invoice_matched: clean(raw?.invoice_matched).slice(0, 160) || null
    };
    /* Dois lançamentos idênticos de verdade (dois Pix iguais, sem id do
       banco e sem saldo) não podem colidir: a 2ª ocorrência ganha
       sequência (#2, #3…) na ordem do arquivo. Subir o mesmo arquivo
       de novo gera as mesmas chaves na mesma ordem — não duplica e
       não perde o segundo Pix. */
    const baseKey = dedupeKey(account, entry);
    if (entry.bank_id && seen.has(baseKey)) continue; /* mesmo id do banco = mesma movimentação */
    const occurrence = (seen.get(baseKey) || 0) + 1;
    seen.set(baseKey, occurrence);
    entry.dedupe_key = occurrence > 1 ? baseKey + '|#' + occurrence : baseKey;
    entries.push(entry);
  }
  if (!entries.length) throw new Error('Nenhuma movimentação válida para importar.');
  return { account, filename, entries };
}

/* ---------- Conciliação: extrato × registros do app ----------
   appRecords: [{kind:'payment'|'payable_payment', id, date, amount>0,
   description}] — pagamentos de comandas/gateways e contas pagas.
   Entrada no extrato casa com pagamento; saída casa com conta paga.
   Valor exato e data próxima (gateway liquida com atraso). Cada
   registro do app casa uma vez só. O que não casa fica visível dos
   dois lados — divergência registrada, nunca some em silêncio. */
/* Afinidade conta × gateway: pagamento cuja origem é identificável
   (Nubank/PagBank/PicPay, manual ou automático) só casa com extrato
   daquela conta — Pix do Nubank não concilia no extrato do PagBank.
   Dinheiro (espécie) nunca casa com extrato bancário. Origem sem banco
   identificável (ex.: gateway antigo, conta paga via Pix) casa como
   antes, mas perde para um candidato com afinidade exata. */
export function recordBankAffinity(rec) {
  const text = normalizeDescription([rec.gateway, rec.method, rec.description].filter(Boolean).join(' '));
  if (/\b(dinheiro|cash|especie)\b/.test(text)) return 'cash';
  for (const account of BANK_ACCOUNTS) {
    if (text.includes(normalizeDescription(account))) return account;
  }
  return null;
}

export function matchEntries(entries, appRecords, options = {}) {
  const windowDays = Number(options.windowDays ?? 5);
  const dayMs = 86400000;
  const used = new Set();
  const sorted = [...entries].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const matchedByKey = new Map();
  for (const entry of sorted) {
    if (entry.classification === 'transferencia') continue;
    const wantKind = entry.amount > 0 ? 'payment' : 'payable_payment';
    let best = null;
    for (const rec of appRecords) {
      if (rec.kind !== wantKind || used.has(rec.kind + ':' + rec.id)) continue;
      const affinity = recordBankAffinity(rec);
      if (affinity === 'cash') continue; /* dinheiro não aparece em extrato */
      if (affinity && entry.account && affinity !== entry.account) continue;
      if (Math.abs(Math.abs(entry.amount) - Math.abs(rec.amount)) > 0.005) continue;
      const diff = Math.abs(new Date(entry.date + 'T12:00:00Z') - new Date(String(rec.date).slice(0, 10) + 'T12:00:00Z')) / dayMs;
      if (diff > windowDays) continue;
      const score = diff + (affinity ? 0 : 100); /* afinidade exata ganha de origem desconhecida */
      if (!best || score < best.score) best = { rec, diff, score };
    }
    if (best) {
      used.add(best.rec.kind + ':' + best.rec.id);
      matchedByKey.set(entry.dedupe_key || entry.id, {
        kind: best.rec.kind, id: best.rec.id, description: best.rec.description || '', date: String(best.rec.date).slice(0, 10)
      });
    }
  }
  const unmatchedApp = appRecords.filter(rec => !used.has(rec.kind + ':' + rec.id));
  return { matchedByKey, unmatchedApp };
}

export function entryState(entry, matched) {
  if (entry.classification === 'transferencia') return 'transferencia';
  if (matched) return 'conciliado';
  return 'sem_correspondente';
}

/* ---------- Análise do histórico (mês, contas, dias) ---------- */
export function computeHistoryAnalysis(entries, reference) {
  const ref = /^\d{4}-\d{2}-\d{2}$/.test(String(reference || '')) ? reference : new Date().toISOString().slice(0, 10);
  const month = ref.slice(0, 7);
  const prevDate = new Date(ref.slice(0, 7) + '-15T12:00:00Z');
  prevDate.setUTCMonth(prevDate.getUTCMonth() - 1);
  const previousMonth = prevDate.toISOString().slice(0, 7);
  const isoDay = v => v instanceof Date ? (isNaN(v)?'':v.toISOString().slice(0,10)) : (String(v||'').match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '');
  const inMonth = (e, m) => isoDay(e.date).slice(0, 7) === m;
  const totals = list => {
    let entriesIn = 0, entriesOut = 0, transfers = 0;
    for (const e of list) {
      if (e.classification === 'transferencia') { transfers = round2(transfers + e.amount); continue; }
      if (e.amount > 0) entriesIn = round2(entriesIn + e.amount);
      else entriesOut = round2(entriesOut - e.amount);
    }
    return { in: entriesIn, out: entriesOut, net: round2(entriesIn - entriesOut), transfers, count: list.length };
  };
  const monthEntries = entries.filter(e => inMonth(e, month));
  const previousEntries = entries.filter(e => inMonth(e, previousMonth));
  const byAccount = BANK_ACCOUNTS.map(account => {
    const list = monthEntries.filter(e => e.account === account);
    const all = entries.filter(e => e.account === account && e.balance !== null && e.balance !== undefined)
      .sort((a, b) => isoDay(a.date).localeCompare(isoDay(b.date)));
    return {
      account, ...totals(list),
      last_balance: all.length ? round2(all[all.length - 1].balance) : null,
      last_balance_date: all.length ? isoDay(all[all.length - 1].date) : null,
      total_count: entries.filter(e => e.account === account).length
    };
  });
  const byDayMap = new Map();
  for (const e of monthEntries) {
    const day = isoDay(e.date);
    if (!byDayMap.has(day)) byDayMap.set(day, []);
    byDayMap.get(day).push(e);
  }
  const byDay = [...byDayMap.entries()].sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, list]) => ({ date, ...totals(list) }));
  const topExpenses = monthEntries.filter(e => e.amount < 0 && e.classification !== 'transferencia')
    .sort((a, b) => a.amount - b.amount).slice(0, 8)
    .map(e => ({ date: isoDay(e.date), description: e.description, amount: round2(-e.amount), account: e.account }));
  const byClassification = CLASSIFICATIONS.map(c => {
    const list = monthEntries.filter(e => e.classification === c);
    return { classification: c, label: CLASSIFICATION_LABELS[c], count: list.length, total: round2(list.reduce((s, e) => s + e.amount, 0)) };
  }).filter(x => x.count > 0);
  const current = totals(monthEntries);
  const previous = totals(previousEntries);
  return {
    month, previous_month: previousMonth,
    current, previous,
    net_change: round2(current.net - previous.net),
    by_account: byAccount, by_day: byDay,
    top_expenses: topExpenses, by_classification: byClassification,
    total_entries: entries.length
  };
}
