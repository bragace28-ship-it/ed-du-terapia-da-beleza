// Referência curta enviada aos gateways (Asaas, PagBank, Stripe) como
// Idempotency-Key / externalReference / reference_id.
// O Asaas rejeita Idempotency-Key com mais de 48 caracteres; a referência antiga
// ('EDDU-'+uuid+'-'+gateway+'-'+method+'-'+installments, até 64) chegava a 53
// caracteres e a cobrança falhava antes de ser criada ("Idempotency-Key não deve
// conter mais do que 48 caracteres").
// A referência é determinística por (command, gateway, method, installments) e
// sem colisão: um corte simples em 48 caracteres colidiria, porque
// 'EDDU-<uuid>-asaas-' já tem 48 caracteres e apagaria o dígito das parcelas.
// Por isso usamos dois fluxos FNV-1a de 64 bits (sementes diferentes) sobre a
// string completa: 'EDDU-' + 32 hex = 37 caracteres (≤ 48 em todos os gateways).
// A chave interna de idempotência (idempotency_key, gravada no Neon) NÃO muda
// e continua com a forma longa legível.
export function gatewayReferenceLong(commandId, gateway, method, installments) {
  return 'EDDU-' + String(commandId || '') + '-' + String(gateway || '').toLowerCase() + '-' + String(method || '').toLowerCase() + '-' + String(installments ?? 1);
}
function fnv1a64(str, seed) {
  let h = seed;
  const prime = 0x100000001b3n, mask = 0xffffffffffffffffn;
  for (let i = 0; i < str.length; i++) {
    h ^= BigInt(str.charCodeAt(i));
    h = (h * prime) & mask;
  }
  return h;
}
export function gatewayReference(commandId, gateway, method, installments) {
  const full = gatewayReferenceLong(commandId, gateway, method, installments);
  const a = fnv1a64(full, 0xcbf29ce484222325n).toString(16).padStart(16, '0');
  const b = fnv1a64(full, 0x84222325cbf29ce4n).toString(16).padStart(16, '0');
  return 'EDDU-' + a + b;
}
