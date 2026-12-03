# ED & DU V46 — continuidade da homologação

**Atualizado:** 2026-12-03 12:03 UTC  
**Branch de trabalho:** `fix/v46-homologation-batch1-20261203`  
**PR:** #35 — https://github.com/bragace28-ship-it/ed-du-terapia-da-beleza/pull/35  
**Último commit validado:** `07609ef7e3b16b8646ee1f4381fb1e9c4a6d6830`  
**Base:** `main` (MASTER V46)  
**Status de produção:** sem publicação por este PR; produção permanece no commit anterior.

## Regras de continuidade
- Preservar o MASTER V46 e o baseline visual aprovado. Não alterar `master/index.html`, CSS/branding nem o lock visual sem autorização expressa.
- Cloudflare Pages é o destino. Não direcionar a publicação para Vercel.
- Neon é a autoridade de dados. Não simular sucesso com localStorage/dados hardcoded.
- Não habilitar bypass público, não remover autenticação de produção e não expor APIs de escrita/administração anonimamente.
- Testes com gravação devem ocorrer em QA/preview isolado. Para aprovar uma operação de escrita, exigir resposta da API, registro persistido no Neon e evidência visual/rede.
- Não mesclar nem publicar produção até todos os checks e a revisão funcional estarem concluídos.

## Correções feitas nesta rodada
1. **Autenticação das rotas:** `functions/api/client/session.js` e `functions/api/payments.js` passaram a usar o verificador compartilhado `functions/api/_lib/neon-jwt.js`. Pagamentos registra `EDDU_PAYMENT_AUTH_VALIDATION_FAILED` e falha fechado se a validação lançar erro.
2. **Cadastro de cliente/CPF:** leitura de campos passa a ser escopada ao modal visível; CPF é explicitamente opcional, normalizado para dígitos e mascarado durante a digitação. Evita ler um formulário antigo/oculto.
3. **Modais:** modal centralizado no desktop, rolagem confinada, botões com área mínima e layout mobile preservado. Arquivo: `master/runtime-navigation-hardening.js`.
4. **Agenda:** bloqueio de datas anteriores; botão de salvar fica desativado enquanto faltarem cliente, profissional, serviço, data ou horários válidos; término sugerido usa a soma das durações; duração insuficiente bloqueia a gravação. A validação de sessão é feita imediatamente antes da escrita.
5. **Fidelidade:** removida a simulação local de saldo/cupom do runtime do portal. O portal consulta saldo e cupons no endpoint `/api/client/loyalty`; resgate gera cupom e movimento de pontos em uma consulta transacional no Neon. SQL de resgate validado com `EXPLAIN`, sem executar DML na produção.
6. **Pagamentos/gateways:** ranking em ordem decrescente de valor líquido; PIX segue a política explícita de taxa zero; débito é limitado à rota PagBank; crédito limitado a 1–6 parcelas; taxa sem homologação/configuração é apresentada como desconhecida, sem estimativa inventada. Simulador antigo consome o ranking do servidor e bloqueia valor zero.
7. **Comandas:** a tela foi separada em filas de abertas, aguardando pagamento e histórico, com contadores e filtros; preserva controles existentes de edição, exclusão, cancelamento e envio para pagamento.
8. **QA:** expectativas de autenticação dos testes foram ajustadas para verificar o helper compartilhado, sem duplicar parsers nos handlers.

## Evidências automatizadas
Na execução GitHub Actions `47101601630` (job `144236494953`), resultado **success**:
- `npm run master:check`: PASS — 19 scripts HTML, 10 runtimes, 11 APIs, matriz de 86 itens.
- `npm run build`: PASS — sintaxe de 31 scripts inline e build canônico MASTER.
- `scripts/qa.mjs`: PASS — autenticado write-through, runtime isolado, Agenda, Comandas, transações, checkout e regressões.
- Inventário de superfícies runtime e verificação dos assets HTTP: PASS.
- Identidade do release: `MASTER_ONLY` / `MASTER`.
- Preservação dos secrets e dos ambientes preview/homologação: PASS.

**Limite da evidência:** a etapa de deploy e smoke test de produção foi *skipped* nesta execução; isso não equivale a teste visual/funcional do navegador. Não declarar a aplicação integralmente homologada apenas com os checks estáticos.

## Pendências para a próxima sequência
### P0 — completar evidência QA/preview
- Verificar o estado do preview Cloudflare da branch e confirmar que usa o branch QA do Neon, nunca a base de produção.
- Executar navegador no preview com usuário de QA e capturar: telas, requests/responses e linhas persistidas no Neon QA.
- Validar cadastro de cliente (CPF vazio e preenchido), Agenda, múltiplos serviços, criação de comanda, edição, fechamento/cancelamento e encaminhamento para pagamento.
- Validar PIN financeiro com autenticação e autorização por papel; não manter PIN genérico conhecido como `1234` em produção.
- Validar fidelidade: consulta do saldo real, resgate, transação de pontos e cupom persistido, consulta após reload e aplicação do cupom na comanda.
- Validar gateway: ranking por líquido, PIX, débito e cada parcela de 1x a 6x; não iniciar cobrança real sem autorização explícita.

### P1 — corrigir superfícies ainda suspeitas
- Portal do cliente: remover cartões/valores de exemplo estáticos (p. ex. pagamento de R$ 120,00 e cliente “Mariana”) onde ainda possam estar visíveis; vincular agendamentos, documentos, pagamentos e comprovantes às APIs escopadas por cliente.
- PIN financeiro: substituir PIN fixo de homologação e qualquer persistência local como autoridade por validação segura, com hash/controle no servidor e trilha de auditoria. Manter o PIN apenas nas áreas autorizadas.
- Relatórios/Dashboard: conferir meta mensal, vendas, CPV, lucro, entradas/saídas e categorias; não exibir KPIs hardcoded nem calcular com amostras fictícias.
- Contas a pagar/receber: testar lista, criação, edição, pagamento parcial, quitação, cancelamento, anexos e reflexo em `financial_transactions`.
- Cupons manuais: localizar `createManualCouponV32` no runtime funcional e migrar a gravação/validação do cupom para Neon, preservando as regras de uso/expiração e o layout existente.
- Revalidar todas as funcionalidades afetadas por eventos de sincronização e por renderizadores que podem sobrescrever as views.

## Próximo passo registrado
1. Consultar o preview Cloudflare da branch e sua configuração de ambiente.
2. Inspecionar os itens P0 e P1 no código atual, começando por PIN financeiro e portal do cliente.
3. Corrigir somente runtime/API; preservar baseline visual.
4. Reexecutar Master check, build e QA; depois testar no preview com evidência de navegador/rede/Neon QA.
5. Só então preparar release Cloudflare e smoke test, sem mesclar produção antes da conclusão.
