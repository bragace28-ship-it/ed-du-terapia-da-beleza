# Agenda — reconstrução funcional

## Arquitetura
- Interface desacoplada da persistência; nenhum save depende de estado local como autoridade.
- API server-side em `/api/agenda/*`, autenticação e validação centralizadas.
- Neon PostgreSQL como fonte única da verdade.
- Vercel Preview para execução da API e CI de validação; Cloudflare Pages apenas entrega o frontend estático e encaminha `/api/*` para a API Vercel, sem duplicar backend.

## Requisitos funcionais
1. Calendário day/week/month/list, timezone `America/Sao_Paulo`.
2. CRUD appointments, cancelamento e reagendamento.
3. Clientes, profissionais ativos, serviços ativos e múltiplos serviços por atendimento.
4. Duração total calculada pelo servidor a partir de serviços e buffers; preço snapshot no momento do agendamento.
5. Conflitos por profissional, bloqueios e horário de funcionamento; operações transacionais.
6. Estados: scheduled, confirmed, completed, cancelled, no_show; transições validadas.
7. Listagem com filtros e paginação; atualização pós-save baseada na resposta persistida.
8. Conversão para comanda com idempotência.
9. Auditoria de mudanças e registro de erro estruturado, sem expor dados sensíveis.
10. Testes: unitários, API, concorrência, integração Neon e E2E.

## Contrato mínimo de salvar
POST `/api/agenda/appointments` JSON `{client_id, professional_id, service_ids, starts_at, notes?}`.
Resposta 201 `{ok:true,data:{appointment,services}}`; erros estruturados `{ok:false,error:{code,message,fields?}}`.
Idempotência por `Idempotency-Key`. Validar client/profissional/serviços, horários e conflito na mesma transação. Nunca confiar em duration/price do cliente.

## Fechamento
Agenda não é aprovada apenas pelo deploy. Exige: criar, ler, editar, reagendar, cancelar, bloqueio, conflito, persistência após reload, concorrência e conversão para comanda testados. Ver `test-plan.md` e `schema.sql`.
