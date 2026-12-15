# Agenda + IA do WhatsApp — contrato de ligação

A agenda oficial é a do app (Neon). A IA do WhatsApp **nunca confirma
sozinha**: ela segura o horário por 2 horas e o Carlos aprova ou recusa
na fila "Aprovações da IA do WhatsApp" dentro do app. Horário oferecido
já respeita duração do procedimento + 15 min de descanso entre clientes
+ expediente (seg–sáb 09:00–19:00, domingo fechado) + bloqueios.

Existem duas rotas para ligar a conversa do WhatsApp nessa agenda:

- **Rota A (conector da Meta):** a IA da própria Meta (Meta Business
  Agent) chama o endpoint abaixo como ferramenta/conector externo. É a
  rota preferida **se** o painel da Meta aceitar conector externo.
- **Rota B (Cloud API própria):** a Meta manda as mensagens para o
  webhook do app e o app responde. Desenho no fim deste documento.

## Rota A — endpoint

```
POST https://ed-du-terapia-da-beleza.pages.dev/api/whatsapp/availability
Header: x-whatsapp-ia-token: <WHATSAPP_IA_TOKEN>   (ou Authorization: Bearer <token>)
```

O token é inventado pelo Carlos (longo e aleatório), cadastrado só no
painel da Cloudflare Pages como `WHATSAPP_IA_TOKEN` e no painel da Meta.
Nunca vai no chat nem no código. Sem token no painel: **503**
`WHATSAPP_IA_NOT_CONFIGURED`. Token errado: **401** `UNAUTHORIZED`.
Toda resposta traz `message` (instrução para a IA) e `say_to_client`
(frase em português pronta para a IA repetir palavra por palavra).

### 1. Catálogo — o que existe de verdade

```json
{ "action": "catalog" }
```

Responde profissionais ativos, serviços ativos (id, nome, duração —
`duration_estimated: true` quando o cadastro não tem duração e vale o
padrão de 60 min — e preço do cadastro ou `null`), expediente por dia
da semana, `rest_minutes` (15) e `hold_minutes` (120). A IA usa **só**
esses IDs; nada de inventar serviço, preço ou duração.

### 2. Disponibilidade — horários reais de um dia

```json
{ "action": "availability", "date": "2026-12-16",
  "professional_id": "<id do catálogo>", "service_ids": ["<id>"] }
```

Responde `slots` livres (já com duração + descanso), ou `slots: []` com
`alternatives` reais dos próximos dias. Dia fechado/passado: `open:
false` + alternativas. `say_to_client` já lista os horários para a
cliente escolher.

### 3. Reserva — segurar o horário (NÃO é confirmação)

```json
{ "action": "reserve", "date": "2026-12-16", "time": "14:00",
  "professional_id": "<id>", "service_ids": ["<id>"],
  "client_name": "Nome da cliente", "client_phone": "5511999999999",
  "idempotency_key": "opcional-id-da-conversa-ou-mensagem" }
```

- **201** com `reservation_id`, `status: "aguardando_aprovacao"`,
  `expires_at`/`expires_at_local` (segura por 2h) e `say_to_client`
  no tom "segurei o horário… vou confirmar e já te retorno". A IA
  **nunca** diz "está agendado" antes da aprovação.
- **Idempotência:** repetir o mesmo pedido (retry do conector, cliente
  chamando de novo) devolve **200** com a **mesma** `reservation_id` e
  `idempotent: true` — não duplica e não dá conflito contra a própria
  reserva. Vale pela `idempotency_key` ou pela mesma
  cliente+profissional+horário ainda aguardando.
- **409** `SLOT_UNAVAILABLE` se o horário foi ocupado ou não respeita
  o descanso; a IA consulta a disponibilidade e oferece outra vaga real.
- Cliente nova é cadastrada só com nome + WhatsApp reais da conversa.

### 4. Status — a cliente pergunta "confirmou?"

```json
{ "action": "status", "reservation_id": "<id>" }
```

Responde `aguardando` (com `expires_at_local` e `hold_minutes_left`),
`aprovada` (só agora a IA pode dizer "está confirmado"), `recusada` ou
`expirada` (horário liberado; oferecer vagas de novo), cada um com
`say_to_client` pronto.

### Erros (sempre honestos, em português)

| HTTP | error | significado |
|---|---|---|
| 503 | `WHATSAPP_IA_NOT_CONFIGURED` | token ainda não cadastrado no painel |
| 401 | `UNAUTHORIZED` | token errado |
| 503 | `DATABASE_NOT_CONFIGURED` | agenda indisponível |
| 400 | `INVALID_DATE` / `INVALID_DATETIME` / `PAST_DATETIME` | data/horário inválidos ou passados |
| 400 | `PROFESSIONAL_REQUIRED` | falta escolher profissional (vem a lista) |
| 400 | `SERVICE_NOT_FOUND` | serviço fora do catálogo |
| 400 | `CLIENT_REQUIRED` | falta nome/WhatsApp da cliente |
| 409 | `SLOT_UNAVAILABLE` / `SALON_CLOSED` / `OUTSIDE_WORKING_HOURS` | horário não cabe |
| 404/400 | `NOT_FOUND` / `NOT_A_RESERVATION` | status de id inválido |

Em qualquer erro, `say_to_client` é a frase segura: "Vou confirmar aqui
e já te retorno, tá? Não quero te prometer um horário sem certeza."

## Rota B — WhatsApp Cloud API própria (desenho)

Pronto sem credencial: `functions/api/whatsapp/webhook.js` com a
verificação do webhook (`GET ?hub.mode=subscribe&hub.verify_token=…&
hub.challenge=…`, comparando com `WHATSAPP_CLOUD_VERIFY_TOKEN`) e erro
honesto **503** em todo o resto — nunca 200 fingindo atendimento.

Falta para funcionar (só com as credenciais do Carlos no painel da
Meta): validar assinatura `X-Hub-Signature-256` com
`WHATSAPP_CLOUD_APP_SECRET`; interpretar a mensagem recebida; conduzir
a conversa (IA) chamando o mesmo motor de disponibilidade/reserva;
responder pela Graph API com `WHATSAPP_CLOUD_ACCESS_TOKEN` +
`WHATSAPP_CLOUD_PHONE_NUMBER_ID`; tratar janela de 24h e templates
para avisar aprovação fora da janela. É uma frente própria (webhook +
conversa + envio), maior que a rota A — decidir só se a Meta não
aceitar conector externo na rota A.

## Rota C — IA agenda no Google Calendar, app importa (ideia do Carlos, 15/12/2026)

A conta Meta do Carlos não tem conector personalizado, mas a IA do
WhatsApp já está conectada ao Google Calendar dele (`bragace28@gmail.com`).
Então: a IA pede **nome completo, CPF e e-mail**, cria o evento nesse
calendário com os três na descrição (instrução pronta na tela de
conexões da fila, botão de copiar; texto também em
`WHATSAPP_IA_INSTRUCTION` em `functions/api/_lib/calendar-import.js`), e o
app puxa o calendário pelo **endereço secreto no formato iCal**, lançando
cada evento novo como pendente na fila "Aprovações da IA do WhatsApp".

- O endereço secreto vive só no segredo `GOOGLE_CALENDAR_ICS_URL` da
  Cloudflare (Carlos cadastra no painel, nunca no chat). Nunca é logado,
  nunca volta para a tela, nunca aparece em erro. Sem o segredo, a tela
  mostra "calendário não ligado" e nada é importado.
- Gatilhos: botão "Importar do calendário agora" na fila + importação ao
  abrir a agenda/fila (cache curto de 60s, sem cron pago).
- Dedupe pelo UID do evento (ocorrência recorrente tem chave própria):
  reimportar não duplica. Evento cancelado/apagado no Google sai da fila
  como cancelado, com histórico; alterado atualiza a pendência. Depois de
  aprovado, cancelamento/alteração no Google só gera aviso — o
  agendamento confirmado e o histórico não são tocados.
- Só entra o que parece agendamento do salão (dados rotulados ou palavras
  do salão): evento pessoal e de dia inteiro ficam fora, e o espelho que
  o próprio app cria no Google não volta como pedido novo. Eventos do
  Edgard compartilhados nesse calendário entram igual, sem conectar a
  conta dele.
- Campo ausente (nome/CPF/e-mail) é pendência visível no cartão, para
  completar na aprovação; CPF é conferido pelo dígito verificador. Nome
  faltando ou CPF inválido bloqueia a aprovação com erro claro.
- Aprovar (um toque) cadastra/vincula a cliente por CPF → e-mail → nome,
  confirma no Neon respeitando expediente, descanso e conflito (conflito
  = erro claro, nunca aprova por cima), marca origem
  `whatsapp-calendario` e **não** cria outro evento no Google (o evento já
  está lá). Recusar só tira da fila, registrado — o evento continua no
  Google e a reimportação não o traz de volta.
- Prova: `scripts/smoke-calendario-importacao.mjs` (parse ICS, extração,
  dedupe, cancelado/alterado, conflito, sem segredo honesto, segredo
  nunca vazado). Prova real depende do Carlos cadastrar o segredo e da
  IA criar o primeiro evento.

## Defaults aguardando confirmação do Carlos

Descanso de 15 min após cada cliente · reserva segura por 2h ·
duração padrão de 60 min sem cadastro (marcada como estimada) ·
expediente seg–sáb 09:00–19:00, domingo fechado. Ajustáveis por
variável no painel (`AGENDA_DESCANSO_MIN`, `AGENDA_RESERVA_MIN`,
`AGENDA_DURACAO_PADRAO_MIN`, `AGENDA_EXPEDIENTE_JSON`) sem mexer no
código.
