# HOMOLOGAÇÃO ED & DU V46 — RELATÓRIO DE EXECUÇÃO QA

**Data de referência:** 02/12/2026 (America/Sao_Paulo)  
**Branch de código:** `qa/homologacao-v46-20261202`  
**Projeto Neon:** `divine-dew-72623617`  
**Branch Neon QA:** `qa-rls-validation-20261202` (`br-square-term-b4stibgs`)  
**Branch de produção:** `production` — NÃO ALTERADA  
**Master visual V46:** blob SHA `5ef3590ac9826f2f5e861200ffe67cca9f8d2a15`

> **DECLARAÇÃO:** Nenhum item foi aprovado sem execução real. Nenhuma evidência de navegador, screenshot ou rede foi fabricada. Os módulos sem execução autenticada estão reprovados/não homologados.

## Resumo executivo

| Fase | Módulo | Status | Resultado verificável |
|---|---|---|---|
| 1 | Integridade de agendamentos órfãos | **REPROVADO** | Causa raiz corrigida na API genérica e proteção preventiva aplicada no Neon QA; cinco vínculos históricos ainda sem identificação segura |
| 2 | Agenda — operação ponta a ponta | **REPROVADO** | Não executada em navegador autenticado; falta prova visual, requests e persistência de operações reais |
| 3 | Gateway / ranking / webhook | **REPROVADO** | Tabela de config vazia; variáveis de credencial dos provedores não aparecem no preview; sem transação real |
| 4 | Comandas até checkout | **REPROVADO** | Não executada em navegador autenticado |
| 5 | Contas a pagar | **REPROVADO** | Não executada em navegador autenticado |
| 6 | RLS | **REPROVADO** | Políticas inspecionadas; não foi executada a matriz admin/não-admin por API/sessões reais |
| 7 | Layout master responsivo | **REPROVADO** | SHA confirmado; faltam screenshots 1280/768/375, cliques e vídeo |
| 8 | Regressão E2E dos 86 casos | **REPROVADO** | Matriz de 86 itens existe; execução Playwright, traces e screenshots não foram produzidos |

## Fase 1 — Agendamentos órfãos

### Causa raiz identificada

A rota dedicada `functions/api/appointments.js` já validava UUID de cliente e profissional. A rota genérica `functions/api/data/[entity].js`, contudo, exigia apenas `starts_at` e `ends_at` para INSERT em `appointments`. Essa rota aceitava gravações sem `client_id` e `professional_id`.

As FKs originais também utilizavam `ON DELETE SET NULL`, permitindo que a remoção de clientes/profissionais transformasse vínculos existentes em nulos.

### Correção versionada na branch QA

- Commit `4f07a505a5c629849da1b457b8771db275c9fe06`: rota genérica exige `client_id`, `professional_id`, `starts_at`, `ends_at`, valida UUID e impede apagar cliente/profissional referenciado por agendamento.
- Commit `74cacbf9388d7960708d4b1066ee4d9bdc910e4f`: script `scripts/backfill-appointments.ts`. Execução padrão é dry-run; `--apply` exige arquivo de mapeamento revisado com IDs explícitos para cada agendamento. Não seleciona um único cadastro existente como fallback e escreve cada alteração em `audit_logs`.
- Commit `50e7a68b703d798d78bea1a5bb2add0ef1f78296`: migration `20261202_001_appointments_reference_integrity.sql`.
- Commit `4db0db0f5c9f060fcb53ea8a859238fbc0128c60`: migration `20261202_002_appointments_not_null.sql`, versionada, mas **não aplicada**.

### Migration 001 executada no Neon QA

Comandos SQL executados (em transação):

```sql
CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version text PRIMARY KEY,
  description text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_client_id_fkey;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_client_id_fkey
  FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE RESTRICT;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_professional_id_fkey;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_professional_id_fkey
  FOREIGN KEY (professional_id) REFERENCES public.professionals(id) ON DELETE RESTRICT;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_client_id_required;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_client_id_required
  CHECK (client_id IS NOT NULL) NOT VALID;

ALTER TABLE public.appointments
  DROP CONSTRAINT IF EXISTS appointments_professional_id_required;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_professional_id_required
  CHECK (professional_id IS NOT NULL) NOT VALID;

INSERT INTO public.schema_migrations(version, description)
VALUES (
  '20261202_001',
  'Prevent new appointment orphans; preserve existing rows pending audited backfill'
)
ON CONFLICT (version) DO NOTHING;
```

### Consultas de evidência executadas

```sql
SELECT id, client_id, professional_id, starts_at, ends_at, status,
       notes, created_by, created_at
FROM public.appointments
WHERE client_id IS NULL OR professional_id IS NULL
ORDER BY created_at;
```

Resultado: **5 registros**. IDs:

- `4e517635-45e8-4762-b9be-89fd61cdd705`
- `0f0748a6-41a0-4611-8fb9-8a9da1d00410`
- `aa4ba8d3-0d4c-49db-8520-1aa7f3c0476f`
- `9628d09f-1d56-4c01-92db-ff8bfe7da99d`
- `518cafc1-0681-4c01-807d-2d96787f4e2a`

```sql
SELECT count(*)::int AS orphan_count
FROM public.appointments
WHERE client_id IS NULL OR professional_id IS NULL;
```

Resultado: `orphan_count = 5`.

```sql
SELECT version, description, applied_at
FROM public.schema_migrations
ORDER BY version;
```

Resultado: `20261202_001` registrado em `2026-12-03 01:13:18.614+00`.

```sql
SELECT conname, contype, pg_get_constraintdef(oid) AS definition,
       convalidated
FROM pg_constraint
WHERE conrelid = 'public.appointments'::regclass
ORDER BY conname;
```

Resultado relevante: FKs com `ON DELETE RESTRICT`; checks `appointments_client_id_required` e `appointments_professional_id_required` presentes com `convalidated = false`. CHECK NOT VALID protege novas inserções/atualizações sem exigir que os dados históricos sejam validados na criação.

### Por que o backfill histórico não foi aplicado

Os cinco registros têm `notes IS NULL` e `created_by IS NULL`. A tabela `professional_services` não possui vínculos. Os serviços relacionados são identificáveis, mas não identificam univocamente um cliente ou profissional. O catálogo atual contém apenas um cliente e um profissional, criados depois dos agendamentos históricos; associá-los seria inventar a origem.

A tabela `audit_logs` permanece sem os cinco logs de backfill, pois nenhuma associação foi confirmada. A migration 002 (`SET NOT NULL`) permanece pendente até o backfill comprovado.

### Evidência operacional ausente

- Screenshot autenticado do módulo: **não produzido**.
- Payload/response HTTP da API após a correção: **não capturado em navegador autenticado**.
- SELECT após backfill: **não aprovado; há cinco órfãos**.

## Fase 2 — Agenda

**Status: REPROVADO.** Não foi realizada execução autenticada de criação, reload, edição, reagendamento, cancelamento ou conflito de horário. Não há screenshots, payloads de rede ou evidência de persistência para essas sete operações.

Inspeção de código constatou que a seleção múltipla de serviços está implementada e soma as durações para exibição. O formulário de criação ainda apresenta campo de término separado; a soma exibida, por si só, não prova que o término persistido seja calculado automaticamente. Isso requer teste real e correção após execução em navegador.

## Fase 3 — Gateways

**Status: REPROVADO.**

Consulta executada:

```sql
SELECT *
FROM public.payment_gateway_configs
ORDER BY gateway;
```

Resultado: **0 linhas**.

O schema atual não possui tabela `gateway_fees`. As taxas são lidas das variáveis de ambiente e/ou de `payment_gateway_configs.fee_config`. A tabela possui CHECK que aceita apenas `pagbank`, `asaas` e `stripe`; PicPay não pode ser inserido sem mudança versionada de schema e segue fora do fluxo pendente de tokenização.

O código de ranking oferece PagBank para débito; PagBank e Asaas para PIX; PagBank e Asaas para crédito parcelado; e Stripe apenas para crédito 1x. Asaas não é candidato a débito nesse fluxo. Portanto, o requisito de pelo menos dois gateways para débito é incompatível com as limitações explicitadas no próprio pedido; o critério deve ser ajustado para um único gateway compatível com débito.

Não foram identificadas variáveis de credenciais de provedor no ambiente preview do Pages (não aparecem `PAGBANK_TOKEN`, `ASAAS_API_KEY` ou `STRIPE_SECRET_KEY` na configuração lida). A variável `NEON_DATABASE_URL` está definida como `secret_text`, mas seu valor é mascarado e não foi validado por chamada autenticada. Não foram inventados tokens, tarifas, transaction IDs ou webhooks. Nenhuma cobrança sandbox foi criada. O livro financeiro do esquema atual é `financial_transactions`; não existe `financial_entries`.

Consultas executadas para configuração e métodos:

```sql
SELECT * FROM public.payment_gateway_configs ORDER BY gateway;
SELECT * FROM public.payment_methods ORDER BY code;
```

Resultado: nenhuma configuração de gateway; quatro métodos de pagamento ativos (cash, credit_card, debit_card, pix).

## Fase 4 — Comandas

**Status: REPROVADO.** Nenhuma comanda foi criada, alterada, cancelada, fechada ou enviada a checkout através do navegador autenticado. Não existem evidências de valores, descontos, idempotência, pagamento ou estoque para um fluxo operacional completo.

## Fase 5 — Contas a pagar

**Status: REPROVADO.** O schema possui `payables`, `payable_payments`, `ocr_documents` e `financial_transactions`. A API contém operações de pagamentos parciais, cancelamento, exclusão de conta cancelada e atualização do livro financeiro, mas não foram executadas pelo navegador autenticado. Nenhuma aprovação funcional ou de RLS é atribuída com base somente na leitura do código.

## Fase 6 — RLS

**Status: REPROVADO.** Políticas de `appointments`, `commands`, `payables` e `financial_transactions` foram inspecionadas no catálogo `pg_policies`. Há políticas permissivas e restritivas, incluindo restrição de `payables`/lançamentos financeiros a dois administradores. Não foram executadas tentativas SELECT/INSERT/UPDATE/DELETE com sessões reais admin e não-admin; não existe arquivo de evidência com 100% dos casos executados.

## Fase 7 — Master visual

**Status: REPROVADO para homologação visual; integridade de arquivo confirmada.**

O blob SHA de `master/index.html` foi lido na branch QA e corresponde exatamente a:

```text
5ef3590ac9826f2f5e861200ffe67cca9f8d2a15
```

Não foi produzido screenshot em 1280px, 768px ou 375px, nem vídeo de 30 segundos. Menus, estados vazios, loading, erros, botões e ícones não foram aprovados por clique real nesta execução.

## Fase 8 — Regressão E2E 86 casos

**Status: REPROVADO.** O arquivo `master/FEATURE_MATRIX_86.json` contém 86 itens (IDs 001–086). Não foi executada uma suite Playwright nesta execução e não foram gerados `qa/evidence/e2e-report.html`, screenshots por caso ou traces.

## Inventário de migrations

| Migration | Estado |
|---|---|
| `20261202_001_appointments_reference_integrity.sql` | Aplicada no Neon QA |
| `20261202_002_appointments_not_null.sql` | Versionada; não aplicada até backfill histórico seguro |

## Configurações de gateway

Nenhuma configuração criada. A tabela `payment_gateway_configs` estava vazia e não foram fornecidas/identificadas credenciais sandbox reais nesta execução. Não há IDs de configuração a reportar.

## Proteção de produção

- Nenhum deploy ou publicação em produção foi executado.
- O branch Neon `production` não foi alterado.
- `master/index.html` permanece no blob SHA aprovado `5ef3590ac9826f2f5e861200ffe67cca9f8d2a15`.
- As alterações de código ficaram restritas à branch `qa/homologacao-v46-20261202`.

## Bloqueios necessários para retomar homologação

1. Disponibilizar sessão de navegador autenticada para o domínio/preview de QA, incluindo acesso admin. Uma sessão não-admin separada será necessária para os testes negativos de RLS.
2. Confirmar cliente e profissional corretos dos cinco agendamentos históricos com evidência de origem para preencher o mapa do backfill; então executar dry-run, revisar, aplicar e conferir cinco registros em `audit_logs`.
3. Confirmar, por execução real autenticada, se os secrets sandbox do preview estão válidos e apontam ao ambiente de testes; fornecer credenciais reais se estiverem ausentes. Não usar tokens fictícios.
4. Disponibilizar ambiente de execução Playwright com dependências, sessão autenticada e artefatos habilitados para screenshots/traces.

```text
Nenhum item foi aprovado sem execução real.
```


## Preview Cloudflare Pages da branch QA

- Projeto: `ed-du-terapia-da-beleza-master-v46-qa`.
- URL do preview mais recente da branch QA: https://9b8f88e0.ed-du-terapia-da-beleza-master-v46-qa.pages.dev
- Deployment ID: `9b8f88e0-96da-41bc-82e4-2e2caea26ab3`.
- Ambiente: `preview` (não produção).
- Commit associado: `a97bc9798edab2c0cf0a90441006cc40d0ab60f5`.
- Estado verificado: `queued/active`; o preview ainda não foi considerado pronto para teste.
- Sessão autenticada do ED & DU não estava disponível no contexto de navegador; nenhuma operação UI foi executada. A variável `NEON_DATABASE_URL` existe no preview como `secret_text`, mas o Cloudflare mascara seu valor na leitura.


---

## Adendo de execução — 02/12/2026 (estado mais recente do QA)

### Migration 001: resultado confirmado após execução

A migration `20261202_001` foi aplicada por transação exclusivamente em `br-square-term-b4stibgs`. O SELECT posterior executado foi:

```sql
SELECT
  (SELECT count(*) FROM public.appointments
   WHERE client_id IS NULL OR professional_id IS NULL) AS remaining_orphans,
  (SELECT count(*) FROM public.audit_logs
   WHERE action='backfill_appointments_orphan') AS backfill_audit_rows,
  (SELECT count(*) FROM public.schema_migrations
   WHERE version='20261202_001') AS migration_001_rows,
  (SELECT count(*) FROM public.schema_migrations
   WHERE version='20261202_002') AS migration_002_rows;
```

Resultado literal retornado pelo Neon QA:

| remaining_orphans | backfill_audit_rows | migration_001_rows | migration_002_rows |
|---:|---:|---:|---:|
| 5 | 0 | 1 | 0 |

A consulta direta de `pg_constraint` confirmou ambas as FKs como `ON DELETE RESTRICT` e os dois checks `NOT VALID`. Nenhum dado histórico foi atualizado. A migration 002 segue corretamente pendente.

### Histórico dos cinco órfãos — confirmação adicional

Foram consultados os branches snapshot `pre-e2e-hardening-20261201` e `backup-master-rebuild-20261130`. Quatro registros têm vínculo original idêntico nos dois snapshots; o agendamento `4e517635-45e8-4762-b9be-89fd61cdd705` já estava sem `client_id` e `professional_id` em ambos. Todos os cinco tinham `notes IS NULL`; nenhum snapshot consultado contém log que resolva a origem do quinto. Os registros dos clientes/profissionais históricos já não estão no branch QA atual. Portanto, nenhum backfill foi realizado e não se escolheu o único cadastro atual como valor padrão.

### Duração da Agenda — bloqueio adicional identificado em código

O formulário soma e exibe as durações dos serviços marcados, mas o término continua sendo recebido de um campo `aptEnd` selecionado manualmente. O payload POST envia `starts_at` e `ends_at` do formulário; a API valida que `ends_at > starts_at`, mas não valida que a diferença seja igual à soma das durações de `services`. A regra solicitada (duração total persistida = soma dos serviços selecionados) não está comprovada e requer correção e execução real.

### Gateway e financeiro — nomes reais do schema e capacidade

Consultas `to_regclass` confirmaram:
- `public.gateway_fees` = NULL (não existe tabela).
- `public.financial_entries` = NULL (não existe tabela).
- `public.payment_gateway_configs` = existe, sem linhas.
- `public.financial_transactions` = existe.

As tarifas são armazenadas em `payment_gateway_configs.fee_config` (JSONB) ou lidas de variáveis de ambiente; não foi criada uma tabela de tarifas sem migration aprovada. A constraint de gateway aceita `pagbank`, `asaas`, `stripe`; PicPay não está habilitado nessa tabela nem no checkout até tokenização. O código do ranking restringe débito ao PagBank, PIX a PagBank/Asaas, crédito parcelado 2–6x a PagBank/Asaas e crédito 1x também a Stripe. Assim, **dois gateways para débito não são tecnicamente suportados no fluxo atual**. Nenhuma credencial ou tarifa contratual fictícia foi criada.

O projeto Cloudflare Pages QA lista a variável `NEON_DATABASE_URL` no Preview como `secret_text`, mas a API mascara seu valor; a existência da variável não prova, por si só, que a conexão está funcional. A lista de variáveis do Preview não inclui `PAGBANK_TOKEN`, `ASAAS_API_KEY` nem `STRIPE_SECRET_KEY`. Não houve cobrança nem webhook.

### Branch/preview mais recente

- Projeto Cloudflare: `ed-du-terapia-da-beleza-master-v46-qa`.
- `production_deployments_enabled=false`; apenas Preview da branch QA.
- Deployment mais recente consultado: `19194f59-8e57-4fb4-958b-3b47b21ff5dd`.
- URL: https://19194f59.ed-du-terapia-da-beleza-master-v46-qa.pages.dev
- Commit: `0847b27408e865f2d1b08583a7b5cfad8805dc38`.
- Estado consultado: `queued`; não foi usado como preview pronto para homologação.
- `functions/api/app-config.js` determina o host de preview QA e direciona autenticação e Data API ao endpoint `ep-royal-tooth-b42x1lhg`; o valor real de `NEON_DATABASE_URL` do Worker não foi legível e ainda precisa de verificação por request autenticado.

### Estado de execução do navegador

Foi criado um perfil de navegador isolado chamado `ED & DU V46 QA Admin`, ainda sem sessão autenticada. Não foi feita tentativa de login com perfil não confirmado, nem foram usados cookies/tokens no chat. O perfil precisa ser aberto pelo link de setup entregue diretamente ao usuário; após login como admin e salvar o perfil, os testes Playwright/UI poderão ser iniciados.

**Estado final desta atualização:** migration preventiva 001 aplicada no QA; cinco órfãos ainda existem; nenhum log de backfill foi gerado; nenhum módulo foi aprovado; nenhuma publicação em produção ocorreu. Nenhum item foi aprovado sem execução real.
