/* Migração Contas a Pagar REAL — HOMOLOGAÇÃO / DRY-RUN (23/12/2026).
   NÃO conecta em banco nenhum e NÃO executa nada: só confere o plano
   (somas, ids, idempotência descrita) para o Carlos autorizar.
   Produção só com autorização expressa dele nesta frente. */
import assert from 'node:assert';

const round2 = v => Math.round(v * 100) / 100;

// 19 falsas do lote de 22/12: desativar (status Cancelada + motivo),
// nunca apagar. Prefixo do id conferido em leitura em 23/12/2026.
const desativar = [
  ['2772cd07', 'Picpay Instituicao Pagamento', 1206.75, 'pagamento de fatura'],
  ['c860f733', 'Camilla Mello Silveira Santos', 200.00, 'pessoa repetida, sem boleto'],
  ['df0f2f7e', 'Carlos Eduardo Braga Coop', 2103.53, 'transferência própria'],
  ['0c5970cd', 'Banco Csf Banco Csf', 1871.63, 'pagamento de fatura'],
  ['d347575f', 'Cartao Brb', 1416.89, 'pagamento de fatura'],
  ['efa02443', 'Carlos Eduardo Braga Neon', 1404.85, 'transferência própria'],
  ['5f575bd9', 'Sicredi Vale Piquiri Abcd', 921.93, 'pagamento de fatura'],
  ['713062cb', 'Edgard Ferreira Silva', 560.00, 'pessoa/comissão, sem boleto fixo'],
  ['170fabbd', 'Banco Afinz', 287.67, 'pagamento de fatura'],
  ['c074724e', 'Jose Fabricio Vieira Ferreira', 200.00, 'pessoa repetida, sem boleto'],
  ['412d2c0c', 'Carlos Eduardo Braga Picpay', 200.00, 'transferência própria'],
  ['5c1458af', 'Gilvan Alves Bco Safra', 150.00, 'pessoa repetida, sem boleto'],
  ['86318624', 'Dia Brasil Sociedade Limitada', 121.00, 'compra repetida'],
  ['7b700770', 'Carlos Eduardo Braga', 100.00, 'transferência própria'],
  ['ba2599ec', 'Companhia Brasileira Distribuicao', 64.42, 'compra repetida'],
  ['e5ff5222', 'Tecnologia Ltda', 49.40, 'compra repetida'],
  ['1af66414', 'Raia Drogasil Bco', 24.67, 'compra repetida'],
  ['67dd5072', 'Rede Integrada Lojas Conveniencia', 15.50, 'compra repetida'],
  ['8f1e19b1', 'Jafe Paiva Nascimento', 14.90, 'pessoa repetida, sem boleto']
];
// 7 mantidas como a confirmar, fora da falta até confirmar/boleto.
const manterAConfirmar = [
  ['bd98c73d', 'Faculdade', 424.00],
  ['f4776469', 'Condomínio', 314.16],
  ['0511a363', 'DAS — Simples Nacional', 87.05],
  ['6fe1da37', 'Aluguel — Suely', 1850.00],
  ['2d6792ff', 'William Pamfilli Pagamentos (pessoal)', 360.00],
  ['5190a388', 'Luz — Enel (previsão casa+salão)', 246.29],
  ['7dc28a7c', 'Água — Sabesp (previsão casa+salão)', 163.96]
];
const faturas = [
  { key: 'picpay-2026-12', card: 'PicPay', total: 3973.48, due: '2026-12-20',
    state: 'quitada', payments: [
      ['2026-12-17', 861.40], ['2026-12-17', 710.73], ['2026-12-18', 531.58],
      ['2026-12-20', 935.27], ['2026-12-22', 934.50]] },
  { key: 'digio-2026-12', card: 'Digio', total: 201.30, due: '2026-12-20', state: 'a_confirmar', payments: [] },
  { key: 'inter-2026-12', card: 'Inter', total: 1261.08, due: '2026-12-11', state: 'a_confirmar', payments: [] }
];
const boletoPago = { description: 'Boleto cartão BRB — pago', amount: 912.94, paid_at: '2026-12-22',
  source: 'Extrato Nubank 17–23/12/2026' };

const totalDesativar = round2(desativar.reduce((s, x) => s + x[2], 0));
const totalManter = round2(manterAConfirmar.reduce((s, x) => s + x[2], 0));
assert.equal(desativar.length, 19, '19 falsas');
assert.equal(totalDesativar, 10913.14, 'soma das falsas');
assert.equal(manterAConfirmar.length, 7, '7 mantidas');
assert.equal(totalManter, 3445.46, 'soma das mantidas');
assert.equal(round2(totalDesativar + totalManter), 14358.60, 'total do lote de 22/12');
const picpay = faturas[0];
assert.equal(round2(picpay.payments.reduce((s, x) => s + x[1], 0)), picpay.total,
  'pagamentos PicPay somam a fatura: quitada, falta zero');

console.log('PLANO DE MIGRAÇÃO — HOMOLOGAÇÃO (dry-run, nada executado)');
console.log(`Desativar sem apagar: ${desativar.length} falsas, R$ ${totalDesativar.toFixed(2)}`);
for (const [id, name, amount, why] of desativar)
  console.log(`  - ${id} ${name} R$ ${amount.toFixed(2)} (${why})`);
console.log(`Manter a confirmar, fora da falta: ${manterAConfirmar.length}, R$ ${totalManter.toFixed(2)}`);
for (const [id, name, amount] of manterAConfirmar)
  console.log(`  - ${id} ${name} R$ ${amount.toFixed(2)}`);
for (const f of faturas)
  console.log(`Fatura ${f.card} ${f.key}: R$ ${f.total.toFixed(2)} venc. ${f.due} — ${f.state}` +
    (f.payments.length ? ` (${f.payments.length} pagamentos registrados, sem duplicar despesa)` : ''));
console.log(`Histórico pago: ${boletoPago.description} R$ ${boletoPago.amount.toFixed(2)} em ${boletoPago.paid_at}`);
console.log('Idempotência prevista: UPDATE só onde status<>\'Cancelada\'; INSERT de fatura/boleto');
console.log('só onde a chave não existe; pagamentos ligados pelo dedupe do extrato, sem somar.');
console.log('PORTÃO: executar em produção só com autorização expressa do Carlos.');
