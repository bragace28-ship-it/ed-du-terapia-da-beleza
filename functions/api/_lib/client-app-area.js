// ED & DU — área da cliente gerada na ficha (decisão do Carlos, 22/12/2026).
//
// Cadastrar a cliente na ficha já gera a área dela no aplicativo, pendente
// de ativação. Sem convite por enquanto: quando ela baixar o app e vincular
// o login (mesmo e-mail da ficha), tudo que foi enviado para a área dela
// enquanto estava pendente aparece de uma vez.
//
// Como funciona sem DDL novo: aviso para cliente sem login vinculado é
// gravado em notifications com user_id NULL e metadata.client_id +
// pending_activation=true. Na vinculação (link/session/dashboard), os
// avisos pendentes daquela ficha são entregues (user_id = login dela).
// A ficha em si é a área: comandas, pontos, guia e documentos já leem por
// client_id, então nada se perde esperando a ativação.

export function clientAppStatus(clientUserId) {
  return clientUserId ? 'active' : 'pending_activation';
}

export function clientAppStatusLabel(clientUserId) {
  return clientUserId
    ? 'Área da cliente ativa no aplicativo'
    : 'Área da cliente gerada — pendente de ativação';
}

/* Entrega os avisos guardados da ficha para o login recém-vinculado.
   Idempotente: só toca aviso ainda pendente (user_id NULL) daquela ficha. */
export async function claimPendingClientNotifications(sql, clientId, authUserId) {
  if (!clientId || !authUserId) return { claimed: 0 };
  const rows = await sql`
    UPDATE public.notifications
    SET user_id = ${authUserId},
        metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
          'pending_activation', false,
          'app_status', 'active',
          'delivered_at', now()::text)
    WHERE user_id IS NULL
      AND metadata->>'client_id' = ${String(clientId)}
      AND metadata->>'pending_activation' = 'true'
    RETURNING id`;
  return { claimed: rows.length };
}
