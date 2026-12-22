// ED & DU — Cadeias de automação A→B→C (21/12/2026).
//
// O que já era automático e NÃO é refeito aqui: aprovar reserva confirma o
// agendamento + espelha no Google (agenda-reservations); pagamento confirmado
// (manual/gateway) lança financeiro + comissão por item + baixa de estoque
// uma vez só; Aura/Memória do Fio e home da cliente são calculadas na
// leitura a partir de anamneses/agendamentos/documentos reais; calendário
// sincroniza sozinho a cada 10 min (runtime-conceito-completo).
//
// O que estas cadeias acrescentam, sempre idempotentes (replay não duplica)
// e sem furar as confirmações do Carlos (aprovação da agenda, revisão da IA
// antes de gravar e divergência de pagamento continuam onde estavam):
//  1. Aprovação → comanda rascunho (itens dos serviços aprovados) + aviso
//     à cliente no app. Recusa → aviso à cliente.
//  2. Atendimento concluído → comanda rascunho garantida + aviso à equipe
//     (a Aura/memória já lê o 'completed' na próxima abertura).
//  3. Comanda paga → Lotus Points creditados uma vez só + atendimento
//     vinculado concluído + alerta de estoque baixo dos produtos vendidos
//     + aviso à cliente (gateway não avisava).
//  4. Guia/termo/análise salvos → aviso à cliente (a home/documentos já
//     leem do Neon; sem conteúdo privado no aviso).
//  5. Estoque no mínimo (venda ou ajuste manual) → alerta à equipe,
//     sem repetir enquanto o alerta anterior não for lido.
//
// Regra de pontos: NÃO havia taxa definida no código. Padrão 1 ponto por
// R$ 1 inteiro da comanda paga, ajustável por LOYALTY_POINTS_PER_BRL no
// painel — Carlos confirma/ajusta; nada de ponto fracionário inventado.

export const DEFAULT_POINTS_PER_BRL = 1;

export function pointsRate(env) {
  const raw = Number(env?.LOYALTY_POINTS_PER_BRL);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_POINTS_PER_BRL;
}

export function pointsForAmount(amount, rate = DEFAULT_POINTS_PER_BRL) {
  const value = Number(amount);
  const r = Number(rate);
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(r) || r <= 0) return 0;
  return Math.floor(value * r);
}

export function isLowStock(product) {
  const stock = Number(product?.stock);
  const minimum = Number(product?.minimum_stock);
  return Number.isFinite(stock) && Number.isFinite(minimum) && minimum > 0 && stock <= minimum;
}

/* Itens da comanda rascunho a partir dos serviços do agendamento aprovado.
   Preço: o gravado no vínculo, senão price_base/price do catálogo. Serviço
   sem preço real não entra com valor inventado — fica fora e o total é só
   do que tem preço; Carlos completa na comanda antes de cobrar. */
export function draftCommandItems(services) {
  const items = (Array.isArray(services) ? services : [])
    .map(s => ({
      service_id: s.service_id || s.id || null,
      description: String(s.name || s.description || '').trim(),
      unit_price: Number(s.price ?? s.price_base ?? s.catalog_price)
    }))
    .filter(i => i.description && Number.isFinite(i.unit_price) && i.unit_price > 0)
    .map(i => ({ ...i, quantity: 1, total: Math.round(i.unit_price * 100) / 100 }));
  return { items, total: Math.round(items.reduce((sum, i) => sum + i.total, 0) * 100) / 100 };
}

/* Cadeia nunca derruba o fluxo principal já confirmado (aprovação,
   pagamento): falha vira resultado visível + log, não rollback silencioso. */
export async function runChainSafely(label, fn) {
  try {
    return { ok: true, ...(await fn()) };
  } catch (error) {
    console.error('[EDDU] cadeia de automação falhou:', label, error);
    return { ok: false, error: String(error?.message || error).slice(0, 200) };
  }
}

export async function notifyClientOnce(sql, { clientId, type, title, message, dedupeKey, metadata = {} }) {
  if (!clientId || !dedupeKey) return { notified: 0, pending_activation: 0 };
  // Área da cliente já nasce na ficha: sem login vinculado o aviso fica
  // guardado (user_id NULL, pending_activation) e é entregue quando ela
  // ativar — nunca é descartado nem tratado como erro de entrega.
  const rows = await sql`
    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    SELECT cl.user_id, ${type}, ${title}, ${message},
      ${JSON.stringify({ ...metadata, dedupe_key: dedupeKey, client_id: String(clientId) })}::jsonb
        || jsonb_build_object(
             'pending_activation', cl.user_id IS NULL,
             'app_status', CASE WHEN cl.user_id IS NULL THEN 'pending_activation' ELSE 'active' END)
    FROM public.clients cl
    WHERE cl.id = ${clientId}
      AND NOT EXISTS (SELECT 1 FROM public.notifications n
        WHERE n.metadata->>'dedupe_key' = ${dedupeKey}
          AND (n.metadata->>'client_id' = ${String(clientId)}
               OR (cl.user_id IS NOT NULL AND n.user_id = cl.user_id)))
    RETURNING id, user_id`;
  return {
    notified: rows.length,
    pending_activation: rows.filter(r => !r.user_id).length
  };
}

export async function notifyAdminsOnce(sql, { type, title, message, dedupeKey, metadata = {}, unreadOnly = false }) {
  if (!dedupeKey) return { notified: 0 };
  const rows = await sql`
    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    SELECT au.auth_user_id, ${type}, ${title}, ${message},
      ${JSON.stringify({ ...metadata, dedupe_key: dedupeKey })}::jsonb
    FROM public.app_users au
    WHERE lower(coalesce(au.role, '')) IN ('admin','owner','super_admin','administrator')
      AND lower(coalesce(au.status, '')) IN ('active','ativo')
      AND au.auth_user_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.notifications n
        WHERE n.user_id = au.auth_user_id AND n.metadata->>'dedupe_key' = ${dedupeKey}
          AND (${unreadOnly} = false OR n.read_at IS NULL))
    RETURNING id`;
  return { notified: rows.length };
}

/* Comanda rascunho do atendimento: uma por agendamento, qualquer que seja
   o status dela depois (se Carlos já abriu/cobrou, nada nasce de novo).
   Trava consultiva por agendamento fecha a corrida aprovação × conclusão. */
export async function ensureDraftCommand(sql, appointmentId) {
  const rows = await sql`
    WITH lock AS (SELECT pg_advisory_xact_lock(hashtext('eddu-draft-command-' || ${appointmentId}::text))),
    appt AS (
      SELECT a.id, a.client_id, a.professional_id FROM public.appointments a, lock
      WHERE a.id = ${appointmentId}
        AND a.client_id IS NOT NULL AND a.professional_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM public.commands c WHERE c.appointment_id = a.id)
    ),
    priced AS (
      SELECT aps.service_id, s.name AS description,
        COALESCE(NULLIF(aps.price, 0), NULLIF(s.price_base, 0), NULLIF(s.price, 0)) AS unit_price
      FROM public.appointment_services aps
      JOIN public.services s ON s.id = aps.service_id
      JOIN appt a ON a.id = aps.appointment_id
      WHERE COALESCE(NULLIF(aps.price, 0), NULLIF(s.price_base, 0), NULLIF(s.price, 0)) > 0
    ),
    new_command AS (
      INSERT INTO public.commands (client_id, professional_id, appointment_id, status, subtotal, discount, total)
      SELECT a.client_id, a.professional_id, a.id, 'open',
        (SELECT round(sum(unit_price)::numeric, 2) FROM priced), 0,
        (SELECT round(sum(unit_price)::numeric, 2) FROM priced)
      FROM appt a WHERE EXISTS (SELECT 1 FROM priced)
      RETURNING id, total
    ),
    new_items AS (
      INSERT INTO public.command_items (command_id, item_type, service_id, description, quantity, unit_price, professional_id, commission_percent)
      SELECT nc.id, 'service', p.service_id, p.description, 1, p.unit_price,
        (SELECT professional_id FROM appt),
        COALESCE((SELECT commission_rate FROM public.professionals WHERE id = (SELECT professional_id FROM appt)), 0)
      FROM new_command nc CROSS JOIN priced p
      RETURNING id
    )
    SELECT (SELECT id FROM new_command) AS command_id,
      (SELECT total FROM new_command) AS total,
      (SELECT count(*) FROM new_items)::int AS items,
      EXISTS (SELECT 1 FROM public.commands c WHERE c.appointment_id = ${appointmentId}) AS has_command`;
  const row = rows[0] || {};
  return {
    created: Boolean(row.command_id),
    command_id: row.command_id || null,
    total: row.total == null ? null : Number(row.total),
    items: Number(row.items || 0),
    already_existed: !row.command_id && Boolean(row.has_command)
  };
}

export async function onAppointmentApproved(sql, appointmentId) {
  const [appt] = await sql`SELECT client_id FROM public.appointments WHERE id = ${appointmentId} LIMIT 1`;
  const draft = await ensureDraftCommand(sql, appointmentId);
  const notice = appt?.client_id
    ? await notifyClientOnce(sql, {
        clientId: appt.client_id, type: 'appointment_confirmed',
        title: 'Horário confirmado',
        message: 'Seu horário no ED & DU | Terapia da Beleza foi confirmado. Te esperamos!',
        dedupeKey: 'appointment_confirmed:' + appointmentId,
        metadata: { appointment_id: String(appointmentId) }
      })
    : { notified: 0 };
  return { draft_command: draft, client_notified: notice.notified };
}

export async function onAppointmentRejected(sql, appointmentId) {
  const [appt] = await sql`SELECT client_id FROM public.appointments WHERE id = ${appointmentId} LIMIT 1`;
  if (!appt?.client_id) return { client_notified: 0 };
  const notice = await notifyClientOnce(sql, {
    clientId: appt.client_id, type: 'appointment_rejected',
    title: 'Horário não confirmado',
    message: 'Não conseguimos confirmar esse horário. Chame a gente no WhatsApp para escolhermos outro juntas.',
    dedupeKey: 'appointment_rejected:' + appointmentId,
    metadata: { appointment_id: String(appointmentId) }
  });
  return { client_notified: notice.notified };
}

/* Conclusão alimenta Aura/Memória na leitura; aqui só garantimos a comanda
   pronta para cobrar e avisamos a equipe uma vez. */
export async function onAppointmentCompleted(sql, appointmentId) {
  const draft = await ensureDraftCommand(sql, appointmentId);
  const notice = await notifyAdminsOnce(sql, {
    type: 'appointment_completed',
    title: 'Atendimento concluído',
    message: draft.created
      ? 'Atendimento concluído e comanda rascunho pronta para conferir e cobrar.'
      : 'Atendimento concluído. Confira a comanda para cobrar.',
    dedupeKey: 'appointment_completed:' + appointmentId,
    metadata: { appointment_id: String(appointmentId), command_id: draft.command_id }
  });
  return { draft_command: draft, admins_notified: notice.notified };
}

/* Pontos uma vez só por comanda: a transação de fidelidade com reason
   'command_paid:<id>' é o marcador; saldo e espelho em clients só mudam
   quando ela nasce. Replay de webhook/confirmação não credita de novo. */
export async function creditLoyaltyForPaidCommand(sql, commandId, env) {
  const rate = pointsRate(env);
  const rows = await sql`
    WITH cmd AS (
      SELECT id, client_id, total FROM public.commands
      WHERE id = ${commandId} AND status = 'paid' AND client_id IS NOT NULL
    ),
    pts AS (SELECT floor(total * ${rate})::int AS points FROM cmd),
    acc AS (
      INSERT INTO public.loyalty_accounts (client_id, points_balance)
      SELECT client_id, 0 FROM cmd
      ON CONFLICT (client_id) DO UPDATE SET updated_at = now()
      RETURNING id, client_id
    ),
    tx AS (
      INSERT INTO public.loyalty_transactions (loyalty_account_id, points, reason)
      SELECT acc.id, pts.points, 'command_paid:' || ${commandId}::text
      FROM acc CROSS JOIN pts
      WHERE pts.points > 0
        AND NOT EXISTS (SELECT 1 FROM public.loyalty_transactions lt
          WHERE lt.loyalty_account_id = acc.id AND lt.reason = 'command_paid:' || ${commandId}::text)
      RETURNING loyalty_account_id, points
    ),
    upd AS (
      UPDATE public.loyalty_accounts la
      SET points_balance = la.points_balance + (SELECT points FROM tx), updated_at = now()
      WHERE la.id IN (SELECT loyalty_account_id FROM tx)
      RETURNING la.client_id, la.points_balance
    ),
    mirror AS (
      UPDATE public.clients cl SET loyalty_points = upd.points_balance, updated_at = now()
      FROM upd WHERE cl.id = upd.client_id
      RETURNING cl.id
    )
    SELECT (SELECT points FROM pts) AS points,
      (SELECT count(*) FROM tx)::int AS credited,
      (SELECT points_balance FROM upd) AS balance`;
  const row = rows[0] || {};
  return {
    points: Number(row.points || 0),
    credited: Number(row.credited || 0) > 0,
    balance: row.balance == null ? null : Number(row.balance)
  };
}

export async function completeLinkedAppointment(sql, commandId) {
  const rows = await sql`
    UPDATE public.appointments a SET status = 'completed', updated_at = now()
    FROM public.commands c
    WHERE c.id = ${commandId} AND a.id = c.appointment_id
      AND a.status IN ('confirmed', 'rescheduled', 'in_progress')
    RETURNING a.id`;
  return { completed: rows.length };
}

/* Alerta de estoque baixo: escopo por comanda (produtos vendidos), por
   produto (ajuste manual) ou geral. Não repete enquanto o alerta do mesmo
   produto/nível estiver não lido; se cair mais, alerta de novo. */
export async function lowStockAlerts(sql, { commandId = null, productId = null } = {}) {
  const rows = await sql`
    SELECT pr.id, pr.name, pr.stock, pr.minimum_stock
    FROM public.products pr
    WHERE COALESCE(pr.active, true) = true
      AND pr.minimum_stock > 0 AND COALESCE(pr.stock, 0) <= pr.minimum_stock
      AND (${productId}::uuid IS NULL OR pr.id = ${productId}::uuid)
      AND (${commandId}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM public.command_items ci
        WHERE ci.command_id = ${commandId}::uuid AND ci.product_id = pr.id))
    LIMIT 100`;
  let notified = 0;
  for (const product of rows) {
    const notice = await notifyAdminsOnce(sql, {
      type: 'low_stock',
      title: 'Estoque baixo: ' + product.name,
      message: product.name + ' está com ' + Number(product.stock || 0) +
        ' em estoque (mínimo ' + Number(product.minimum_stock || 0) + '). Hora de repor.',
      dedupeKey: 'low_stock:' + product.id + ':' + Number(product.stock || 0),
      metadata: { product_id: String(product.id), stock: Number(product.stock || 0) },
      unreadOnly: true
    });
    notified += notice.notified;
  }
  return { low_stock_products: rows.length, admins_notified: notified };
}

export async function onCommandPaid(sql, commandId, env) {
  const loyalty = await creditLoyaltyForPaidCommand(sql, commandId, env);
  const appointment = await completeLinkedAppointment(sql, commandId);
  const stock = await lowStockAlerts(sql, { commandId });
  const [cmd] = await sql`SELECT client_id FROM public.commands WHERE id = ${commandId} LIMIT 1`;
  const notice = cmd?.client_id
    ? await notifyClientOnce(sql, {
        clientId: cmd.client_id, type: 'payment_confirmed',
        title: 'Pagamento confirmado',
        message: loyalty.credited
          ? 'Pagamento confirmado. Você ganhou ' + loyalty.points + ' Lotus Points. Obrigado!'
          : 'O salão confirmou o recebimento do pagamento da sua comanda. Obrigado!',
        dedupeKey: 'payment_confirmed:' + commandId,
        metadata: { command_id: String(commandId), points: loyalty.points }
      })
    : { notified: 0 };
  return { loyalty, appointment, stock, client_notified: notice.notified };
}

const DOCUMENT_NOTICES = {
  home_care_guide: ['Seu guia de cuidados chegou', 'Preparamos seu guia de cuidados em casa. Abra o app para ver o passo a passo.'],
  term: ['Documento para você', 'Um documento do salão ficou disponível no seu app.'],
  aura_questionnaire: ['Sua Aura foi atualizada', 'Sua leitura da Aura Capilar foi atualizada no app.'],
  anamnesis: ['Sua avaliação foi registrada', 'Registramos sua avaliação. Sua memória do fio foi atualizada no app.']
};

/* Guia/termo/análise salvos → cliente avisada uma vez por documento.
   Nenhum conteúdo clínico/privado vai no aviso. */
export async function onDocumentSaved(sql, { clientId, kind, documentId }) {
  const notice = DOCUMENT_NOTICES[kind] || DOCUMENT_NOTICES.term;
  const result = await notifyClientOnce(sql, {
    clientId, type: 'document_saved', title: notice[0], message: notice[1],
    dedupeKey: 'document_saved:' + kind + ':' + documentId,
    metadata: { kind, document_id: String(documentId) }
  });
  return { client_notified: result.notified };
}
