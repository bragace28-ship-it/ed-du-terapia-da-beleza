# Contas a Pagar — reconstrução financeira (homologação, 23/12/2026)

**Estado: branch de homologação. Nada publicado em produção, nenhuma
migração executada no banco real.** Publicar e migrar só com autorização
expressa do Carlos nesta frente.

## Regra única

Falta de verdade = obrigação com fonte + evidência. Todo o resto fica
separado, visível e fora do total. Nada do passado é apagado:
desativar guarda histórico com motivo.

## Especificação incorporada

1. **Fatura fechada = uma obrigação** (total oficial da fatura; itens
   são detalhe rastreável, nunca contas separadas).
2. **Conciliação fatura × extrato**: pagamento parcial no extrato casa
   por cartão nomeado + valor que cabe + data perto do vencimento, com
   selo **provável — ainda NÃO abatido**. Só abate pagamento ligado/
   confirmado pelo Carlos ou registrado na fatura. Pago confirmado e
   extrato nunca somam (vale o maior): sem duplicar despesa.
3. **Saldo**: falta = total − pago confirmado. Fatura quitada sai da
   falta e vai ao histórico com os pagamentos listados.
4. **Juros e custo do crédito**: lidos da própria fatura
   (`metadata.breakdown`: saldo anterior, juros, IOF, multa). Sem
   fonte, a tela diz "não informado — não inventado". Saldo anterior
   não pago é sinalizado como rotativo.
5. **A confirmar**: fatura provável/sem quitação confirmada e fixa
   provável ficam fora da falta até o Carlos decidir (confirmar falta,
   quitar ou desativar).
6. **Fixas**: confirmada = valor previsto, subtotal separado; só vira
   falta quando o boleto/conta chega com valor real. Detectada no
   extrato = provável (conhecida ≥2 meses, genérica ≥3), nasce
   desmarcada na conciliação, servidor exige evidência. Transferência
   para si mesmo e pagamento de cartão nunca viram fixa provável.
7. **Parcelas projetadas** = compromisso futuro separado; só viram
   falta quando a fatura do mês fechar.
8. **Inteligência**: leitura do sistema com evidência — fatura vencida
   e risco de juros no próximo ciclo, provável aguardando confirmação,
   custo do crédito conhecido, rotativo, compromisso futuro.
9. **Rastreável**: cada linha mostra vencimento, origem/fonte, total,
   já pago, falta, evidência e rastreio (chave da fatura, pagamentos
   registrados, itens de detalhe). Erro real aparece na tela.
10. **Uma fonte só**: `GET /api/payables?real=1` traz contas, faturas e
    extrato no mesmo carregamento (fim do topo+lista com duas verdades).

## Testes A–G (`scripts/smoke-contas-pagar-real.mjs`)

- A — fatura uma só, total oficial, itens detalhe.
- B — parcial provável não abate; confirmado abate sem duplicar.
- C — pagamentos parciais registrados quitam, saldo zero, histórico.
- D — a confirmar fora da falta real.
- E — falsa desativada no histórico com motivo, não volta como
  provável, nada apagado.
- F — juros/custo do crédito só com fonte; saldo anterior/rotativo;
  sem fonte, não inventa.
- G — inteligência rastreável, leitura do sistema, ordem por vencimento.

Mais `scripts/smoke-financeiro-simples.mjs` atualizado: provável não
abate no Dinheiro do salão, previsão de fixa e projeção fora das contas
vencidas/7/30 dias, alertas só para obrigação de verdade.

## Proposta de migração (NÃO executada)

Conferência em leitura no banco em 23/12/2026: só existem as 26 fixas
do lote de 22/12 (R$ 14.358,60); nenhuma fatura gravada, nenhuma conta
manual. Plano idempotente em
`scripts/migracao-contas-pagar-homologacao-20261223.mjs` (dry-run,
não conecta em banco nenhum):

- **Desativar 19 falsas** (R$ 10.913,14), sem apagar, com motivo:
  PicPay instituição, Camilla, Carlos Coop, Banco CSF, Cartão BRB,
  Carlos Neon, Sicredi, Edgard, Banco Afinz, José Fabrício, Carlos
  PicPay, Gilvan, Dia Brasil, Carlos (genérico), Companhia Brasileira,
  Tecnologia, Raia Drogasil, Rede Integrada, Jafe. Eram pagamento de
  fatura, transferência própria ou compra/pessoa repetida — não conta
  fixa com boleto.
- **Manter 7 a confirmar** (R$ 3.445,46), fora da falta até confirmar/
  boleto: Faculdade R$ 424,00; Condomínio R$ 314,16; DAS R$ 87,05;
  Aluguel Suely R$ 1.850,00; William R$ 360,00 (pessoal); Luz Enel
  R$ 246,29 (previsão casa+salão); Água Sabesp R$ 163,96 (previsão
  casa+salão).
- **Fatura PicPay dez/2026 quitada**: total R$ 3.973,48, venc. 20/12,
  pagamentos 17/12 R$ 861,40 + R$ 710,73, 18/12 R$ 531,58, 20/12
  R$ 935,27, 22/12 R$ 934,50 = R$ 3.973,48. Registrar na fatura, ligar
  os pagamentos já no extrato, sem criar itens nem despesa duplicada.
  Não falta R$ 934,50.
- **Boleto BRB R$ 912,94 pago em 22/12** (extrato Nubank 17–23/12):
  histórico pago, sem despesa nova.
- **Digio R$ 201,30 venc. 20/12** provável aberta e **Inter
  R$ 1.261,08 venc. 11/12** sem quitação confirmada: seção
  "a confirmar", fora da falta certa até evidência/decisão.

## Portão de autorização

Merge, deploy de produção e migração no banco real só depois do sim
expresso do Carlos vendo a prévia. Até lá: branch + testes + proposta.
