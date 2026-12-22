/* Taxonomia completa salão × pessoal (Carlos, 21/12/2026).
   Regras dele: terapia com William Panfigli = pessoal/saúde;
   academia = pessoal; seguro saúde Petlove = pessoal/pet;
   Petlove e outras casas de ração = ração e medicamentos pet.
   Conta única casa+salão (Vivo, luz, água, condomínio) = compartilhada,
   rateio nunca inventado. */
import { normalizeDescription } from './bank-reconciliation.js';

const RULES = [
  { category: 'Terapia — William Panfigli', scope: 'pessoal', test: d => /william panf/.test(d) },
  { category: 'Seguro saúde pet — Petlove', scope: 'pessoal', test: d => /petlove/.test(d) && /(seguro|saude|plano)/.test(d) },
  { category: 'Ração e medicamentos pet', scope: 'pessoal', test: d => /petlove|petz|cobasi|pet shop|petshop|casa de racao|racao|agropecuaria|veterinar/.test(d) },
  { category: 'Academia', scope: 'pessoal', test: d => /academia|totalpass|smart fit|smartfit|bluefit|gympass|wellhub|bodytech|bio ritmo/.test(d) },
  { category: 'Aluguel — Suely', scope: 'salao', test: d => d.includes('suely') },
  { category: 'Internet Vivo (casa + salão)', scope: 'compartilhada', test: d => /(^| )vivo( |$)|telefonica/.test(d) },
  { category: 'Luz — Enel (casa + salão)', scope: 'compartilhada', test: d => d.includes('enel') },
  { category: 'Água — Sabesp (casa + salão)', scope: 'compartilhada', test: d => d.includes('sabesp') },
  { category: 'Condomínio', scope: 'compartilhada', test: d => d.includes('condominio') },
  { category: 'Faculdade', scope: 'pessoal', test: d => /faculdade|universidade|anhanguera|unip|estacio|uninove|mackenzie/.test(d) },
  { category: 'Imposto — DAS/Simples', scope: 'salao', test: d => /das simples|simples nacional|darf|imposto/.test(d) },
  { category: 'Produtos do salão', scope: 'salao', test: d => /cosmet|beleza|salao|wella|l oreal|kerastase|truss|brae|distribuidora.*(beleza|cosmet)/.test(d) },
  { category: 'Equipe/comissão', scope: 'salao', test: d => /edgard ferreira/.test(d) },
  { category: 'Mercado', scope: 'pessoal', test: d => /mercado|supermercado|atacadao|assai|carrefour|pao de acucar|dia brasil|rede integrada de lojas/.test(d) },
  { category: 'Restaurante/delivery', scope: 'pessoal', test: d => /ifood|restaurante|lanchonete|pizzaria|delivery/.test(d) && !/recebid/.test(d) },
  { category: 'Farmácia/saúde', scope: 'pessoal', test: d => /farmacia|drogaria|drogasil|pague menos|hospital|clinica|odonto|dentista|psicolog/.test(d) },
  { category: 'Transporte', scope: 'pessoal', test: d => /uber|99app|99 tecnologia|posto|combustivel|estacionamento|pedagio|metro|bilhete unico/.test(d) },
  { category: 'Assinaturas', scope: 'pessoal', test: d => /netflix|spotify|amazon prime|disney|hbo|youtube|apple|google play|assinatura/.test(d) },
  { category: 'Fatura de cartão', scope: 'compartilhada', test: d => /pagamento de fatura|fatura cartao|(picpay|nubank|pagbank) instituicao/.test(d) },
  { category: 'Taxas e juros', scope: 'salao', test: d => /tarifa|anuidade|iof|juros cobrados/.test(d) }
];

export function categorizeExpense(description) {
  const d = normalizeDescription(description);
  const rule = RULES.find(r => r.test(d));
  return rule ? { category: rule.category, scope: rule.scope }
    : { category: 'Outras despesas', scope: 'a_classificar' };
}
export const SCOPE_LABELS = {
  salao: 'Salão', pessoal: 'Pessoal', compartilhada: 'Casa + salão (rateio a confirmar)',
  a_classificar: 'A classificar'
};
