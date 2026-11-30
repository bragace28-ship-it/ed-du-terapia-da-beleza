# Homologação Emergent — correções e resultados (branch `fix/cadastros-neon-homologacao`)

Ambiente de teste: Cloudflare Pages Functions executadas localmente (`wrangler pages dev`), com o MASTER 46.0.0 compilado por `scripts/build.mjs`, contra o branch isolado do Neon **eddu-emergent-testes** (endpoint `ep-tiny-resonance-…`, diferente do endpoint de produção `ep-sweet-meadow-…`). `EDDU_PUBLIC_DEV_MODE=true` (sem login, sem PIN e sem permissões).

## Causas encontradas e correções

| # | Problema | Causa real | Correção | Arquivo |
|---|---|---|---|---|
| 1 | "[object Object]" nos cadastros | O bridge fazia `new Error(result.error)`. Quando a hospedagem devolve `error` como objeto (ex.: JSON de erro de plataforma ou 404 de rota sem Functions), a mensagem virava "[object Object]" | Os erros agora são normalizados por categoria (Conexão, Validação, Campo obrigatório, Permissão, Banco de dados, API, Conflito, Falha inesperada). Respostas 404/HTML recebem uma explicação clara | `master/neon-live-bridge.js` |
| 2 | Erro genérico de banco | A API devolvia só `DATABASE_OPERATION_FAILED` | A API agora devolve a categoria segura (`db_code` e `detail`), sem expor SQL, e `409 CONFLICT` para duplicidade | `functions/api/data/[entity].js` |
| 3 | Cancelar, iniciar ou reagendar atendimento, inativar cliente e mudar status falhavam ("starts_at_required", "name_required") | O PATCH aplicava as regras de campo obrigatório do INSERT | O PATCH agora valida só os campos enviados. O período do agendamento só é validado quando início e fim vêm juntos | `functions/api/data/[entity].js` |
| 4 | Comanda nunca era gravada ("cannot insert a non-DEFAULT value into column total") | `command_items.total` é coluna GERADA no Neon (`round(quantity*unit_price,2)`), mas o código gravava nela | O total não é mais inserido. O servidor calcula o valor com a mesma fórmula | `functions/api/commands.js` |
| 5 | Ranking e checkout bloqueados na homologação ("UNAUTHORIZED" / HTML no lugar de JSON) | `/api/payments` ignorava `EDDU_PUBLIC_DEV_MODE` | Mesma regra da API de dados e de comandas | `functions/api/payments.js` |
| 6 | Confirmação de pagamento (webhook) falharia sempre | O SQL juntava texto com `+` (`'Pagamento '+$1`), operador inexistente para texto no Postgres | Trocado por `\|\|` | `functions/api/_lib/payment-settlement.js` |
| 7 | Lançamentos financeiros do MASTER rejeitados pelo Neon | O MASTER usa `type: income/expense`, mas a CHECK do Neon só aceita `revenue`, `variable_cost` etc. | O tipo é mapeado para um valor aceito, e o original fica guardado em `metadata.original_type` | `master/runtime-neon-persistence.js` |

O `master/index.html` (layout aprovado) **não foi alterado**. `MASTER APPROVED LOCK: PASS`.

## Testes executados (30/11/2026)

### Automatizados — `node scripts/api-regression.mjs <url> --cleanup` → **27 PASS / 0 FAIL**
Para clientes, profissionais, entradas, saídas, contas a pagar, contas a receber, cupons e documentos fiscais (somente armazenamento): POST com ID real, GET confirmando a persistência e PATCH parcial. Também cobre validações (nome obrigatório, período inválido) e a categoria do erro de banco.

### Automatizado — `node scripts/settlement-check.mjs <command_id> --cleanup` → **4 PASS / 0 FAIL**
Simula a confirmação do gateway (sem chamar gateway real): pagamento marcado PAID, lançamento financeiro pago, comanda paga e comissão gerada (R$ 74,70 sobre R$ 249,00 a 30%).

### Navegador (MASTER real, cliques na interface)
| Fluxo | Resultado |
|---|---|
| Cadastrar cliente → ID real → consulta no Neon | APROVADO |
| Editar cliente (telefone) | APROVADO |
| Inativar cliente | APROVADO (antes falhava com name_required) |
| Validação de nome curto exibe motivo legível | APROVADO |
| Cadastrar profissional → ID real → consulta no Neon | APROVADO |
| Criar agendamento (cliente, profissional, serviço) | APROVADO |
| Conflito de horário bloqueado | APROVADO |
| Cancelar agendamento | APROVADO (antes falhava) |
| Iniciar atendimento → cria comanda e itens no Neon | APROVADO (antes falhava) |
| Editar comanda com 2 itens (total recalculado: R$ 498) | APROVADO (via API `/api/commands`) |
| Tela Ranking Gateway carrega sem erro | APROVADO (lista vazia: nenhum gateway com credencial) |

## Pendências (não verificadas)
- **Checkout sandbox real**: nenhuma chave de Stripe, PagBank ou Asaas configurada no branch de teste. PicPay continua desabilitado no próprio código.
- **Google Calendar**: o endpoint `/api/google-calendar` não existe no repositório (é só um contrato no cliente). Exige credenciais OAuth.
- **Reagendamento** pela interface, **relatórios/PDFs/exportações** e **conciliação bancária**: não testados nesta rodada.
- **Hospedagem atual**: confirme se a URL usada nos testes é Cloudflare Pages com `NEON_DATABASE_URL` configurado. Em uma hospedagem que não executa `functions/` (ex.: Vercel sem adaptação), `/api/data` não existe. Agora o app mostra isso claramente em vez de "[object Object]".

## Checklist de reativação segura (antes da produção)
1. `wrangler.toml`: `EDDU_PUBLIC_DEV_MODE = "false"` (ou remover).
2. `master/neon-auth-client.js`: `PUBLIC_DEV_MODE = false`.
3. Criar as identidades no Neon Auth e vincular os administradores em `app_users` (`db/003_admin_user_seed.template.sql`), com `status='active'` e `role='admin'`.
4. Definir as permissões por perfil em `app_users.permissions` (`clients`, `agenda`, `commands`, `finance`, …) e testar um usuário não-admin recebendo 403.
5. Reativar o PIN financeiro (`finance_pin_credentials`) e testar bloqueio e liberação.
6. Configurar os segredos de produção no Cloudflare: `NEON_DATABASE_URL` (branch de produção), chaves dos gateways e segredos de webhook (`STRIPE_WEBHOOK_SECRET` etc.).
7. Rodar `scripts/api-regression.mjs` sem modo público: deve retornar 401 sem sessão.
8. Só então promover o branch e publicar.
