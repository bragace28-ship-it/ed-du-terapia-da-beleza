# Modal e formulários — auditoria e correção (Master 46.0.0)

## Escopo examinado
- `master/index.html`: shell do modal `#shade > .sheet > #view`, navegação e 465 botões no artefato fonte.
- Runtimes efetivamente injetados pelo `scripts/build.mjs`: Neon bridge/persistence, checkout, navigation hardening, agenda, client registration, command operations/workflow, client portal e payable dashboard.
- Formulário de autenticação em `master/neon-auth-client.js`.
- Rotas de API de comandos, pagamentos, portal de cliente e contas a pagar.

## Achados
1. O aplicativo é HTML/JavaScript clássico, não React/JSX. O modal existente é um único painel dinâmico e seus handlers de gravação usam delegação de eventos no documento. Substituí-lo por um componente React alteraria o runtime e interromperia a delegação.
2. O modal base não oferecia fechamento global por Escape, gerenciamento de foco, restauração do foco anterior, nem semântica completa de diálogo.
3. O shell e partes das views dinâmicas tinham botões sem atributo `type`. O inventário base encontrou 465 botões e 418 sem `type` na fonte; nem todos são formulários. Um único endurecimento no painel modal corrige controles dinâmicos sem alterar o HTML visual aprovado.
4. A tela de autenticação já usa um `<form>`, submit explícito e os botões auxiliares como `type="button"`.
5. Agenda, cadastro de cliente, comandas e contas a pagar já possuem handlers de persistência autenticada ao Neon/API, estados de bloqueio do botão, tratamento de erro e atualização da UI em graus diferentes. A nova camada não substitui nem intercepta os handlers de persistência; ela garante que os cliques continuem chegando a eles.
6. O evento de clique interno do painel não deve usar `stopPropagation()`: os handlers de salvar são delegados em `document`. O fechamento do backdrop verifica estritamente `event.target === #shade`.

## Correção
- Novo `master/runtime-modal-hardening.js`, injetado como último runtime.
- ESC fecha o modal; clique no fundo fecha; clique no conteúdo não fecha.
- X explicitamente `type="button"`.
- Gerenciamento/restauração do foco, foco preso com Tab/Shift+Tab e atributos ARIA.
- MutationObserver aplica `type="button"` a botões dinâmicos que não declaram o tipo.
- Formulário adicionado futuramente dentro do modal é bloqueado se não declarar um botão submit explícito.
- A trilha de persistência existente (API/Neon) é preservada; o módulo não cria fallback em localStorage nem finge sucesso.

## Limites da validação
- Os runtimes existentes e pontos de persistência foram inspecionados estaticamente.
- A nova camada tem verificação sintática no build e asserções em QA.
- Os fluxos autenticados ainda precisam ser exercitados em browser com usuário sintético profissional e cliente antes de se marcar qualquer cenário E2E como aprovado.
