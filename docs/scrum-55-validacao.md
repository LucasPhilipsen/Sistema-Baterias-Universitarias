# SCRUM-55 — Registro de presença na agenda

Conferência de 30/11/2026 na branch `feature/SCRUM-55-presencas`, criada da
`origin/main` em `2143107`. [Task no Jira](https://pds20262-g14.atlassian.net/browse/SCRUM-55)
em **Em andamento**. Contrato: [SCRUM-53](contrato-presencas.md).

## Implementação

A diretoria escolhe o ensaio pelo botão **Lista de presença** do card em
`/ensaios`. O componente reutiliza sessão, botões, mensagens, carregamento,
campos, tipografia e cores existentes. Só uma lista fica aberta por vez, com
busca local por nome, foco ao abrir e retorno ao botão de origem ao fechar.

O GET da lista fornece todos os integrantes e suas marcações; a interface não
deriva a lista das confirmações antecipadas e não usa IDs fixos. Os três estados
são distintos: `true` representa Presente, `false` representa Ausente e `null`
representa Sem marcação. A API devolve as datas; o frontend usa São Paulo na
exibição. Repetir a mesma marcação usa o mesmo PUT e respeita a data retornada.

O PUT envia somente `{ presente: boolean }` para o integrante e ensaio
selecionados. Só uma resposta válida, com o mesmo integrante e booleano,
atualiza a linha e anuncia sucesso. Dados extras são descartados. Consultas
com formato inválido ou IDs duplicados bloqueiam gravações.

Durante o envio, a lista e os controles de agenda e participação ficam
bloqueados para evitar submissões duplicadas e desmontagem no meio da operação.
Em falha de confirmação, é necessário consultar a lista antes de tentar
novamente. Consultas atrasadas são canceladas ao trocar de ensaio ou desmontar;
os resultados também são associados ao ensaio, revisão e identidade da sessão.

Ensaio cancelado permite consulta do histórico, sem formulários de alteração.
Se o servidor confirmar cancelamento por `409 ENSAIO_CANCELADO`, o card passa
a indicar Cancelado e a lista continua bloqueada mesmo após fechar e reabrir.
Uma sessão sem perfil de diretoria não monta o componente nem consulta a API
de presença. A própria participação continua disponível na agenda.

## Critérios e evidência

| Critério | Conferência |
| --- | --- |
| Selecionar ensaio e consultar seus integrantes | Botão no card e GET com ID retornado pela agenda; estados de carregamento, vazio, falha e repetição conferidos pelo contrato. |
| Registrar e corrigir comparecimento | PUT com booleano, validação de seleção e atualização da linha após confirmação; respostas de outro integrante são recusadas. |
| Distinguir Presente, Ausente e Sem marcação | Leitores, seletores e estados da listagem conferidos; ausência não é inferida da falta de registro. |
| Preservar participação prevista | A interface não envia gravações de participação durante a marcação; conservação no banco continua pendente da API real. |
| Persistir após recarga | Reabertura consulta de novo a API e mostra o estado simulado pelo teste; persistência PostgreSQL ainda pendente. |
| Restrições por perfil | Integrante sem botão, lista ou chamadas de presença; revogação e expiração conferidas por respostas simuladas. Autorização no servidor pendente. |
| Cancelamento | Histórico consultável, sem formulários; conflito concorrente bloqueia o card e a reabertura. |
| Acessibilidade e responsividade | Rótulos, validação associada, operação por teclado, foco, anúncios de estado e layout em desktop e até 320 px. |
| Fluxo integrado real | **Pendente da SCRUM-54 e da conferência com SCRUM-56. A task permanece em andamento.** |

## Testes e limites

Ambiente: Windows, Node.js `26.13.0`, npm `11.20.0`, Chrome e Playwright em
desktop e Pixel 7. O projeto declara Node.js 24 LTS; esta rodada não comprova
execução no Node 24.

Em `frontend/`, depois de `npm ci` também em `backend/`:

```powershell
npm test
npm run build
$env:PLAYWRIGHT_CHANNEL = 'chrome'
$env:E2E_PORT = '5185'
try {
  npm run test:e2e -- presencas.spec ensaios-api ensaios-errors participacoes.spec --output=node_modules/.cache/scrum55-validation
  npm run test:e2e -- presencas.spec ensaios-api --output=node_modules/.cache/scrum55-final
} finally {
  Remove-Item Env:PLAYWRIGHT_CHANNEL, Env:E2E_PORT
}
```

- 54 testes unitários aprovados, incluindo cinco novos cenários de contrato,
  coerência de dados, validação de booleano, fuso e mensagens de presença.
- Compilação de produção aprovada.
- 30 cenários de presença aprovados: 15 em desktop e 15 em celular.
- 44 cenários de regressão da agenda e da participação aprovados, incluindo
  operações reais de ensaio com persistência em memória.
- A rodada final repetiu os 30 cenários de presença e os quatro de operações
  de ensaio: **34 aprovados** após ajustar a expectativa de consulta do ensaio
  cancelado e conferir o bloqueio depois de fechar e reabrir a lista.
- Total de 74 cenários distintos de navegador conferidos. A inspeção visual
  incluiu desktop e 320 px com nomes longos e foco visível.

Os testes de presença interceptam explicitamente agenda, participação e as
rotas de presença, mantendo as rotas reais de autenticação, scrypt e cookie com
repositórios em memória. O teste de recarga mantém o estado no interceptador;
não comprova persistência no PostgreSQL. A suíte `ensaios-api.spec.js` usa
operações reais de ensaio com repositórios em memória; as suítes de falhas e
participação mantêm suas simulações explícitas. Não foi criada uma API fictícia
de presença na aplicação ou no servidor de testes.

O teste antigo de cancelamento da agenda foi atualizado para proibir os botões
de edição e cancelamento e permitir a nova consulta de presença do histórico.
Capturas e rastros locais ficam em `frontend/node_modules/.cache/scrum55-final/`
e `frontend/node_modules/.cache/scrum55-validation/`, fora do Git.

## Conferência pendente com SCRUM-54 e SCRUM-56

A base desta entrega contém a migração `007` e o contrato, mas não registra
as rotas de presença em `backend/src/app.js`. Quando a API estiver disponível,
executar com banco descartável, sem interceptar presença:

1. Aplicar a estrutura compatível e cadastrar integrantes e ensaios. Abrir a
   lista com integrantes que confirmaram e que não confirmaram participação;
   conferir inicialmente Sem marcação e os dados públicos retornados.
2. Marcar Presente e Ausente, corrigir e recarregar. Conferir `presencas` por
   SQL, os vínculos com ensaio e integrante, booleanos e instantes.
3. Repetir o mesmo PUT e disputar gravações; conferir unicidade e preservação
   de `registrado_em` quando o valor permanece igual e atualização quando muda.
4. Comparar as confirmações, demanda e estoque antes e depois: registrar
   presença deve preservar esses dados.
5. Como integrante, tentar GET e PUT diretamente e conferir `403`. Expirar ou
   revogar sessão e perfil reais durante uma gravação e verificar ausência de
   alteração persistida.
6. Cancelar o ensaio e repetir a gravação; conferir `409`, histórico consultável
   e coordenação transacional entre presença e cancelamento concorrentes.
7. Repetir no Node.js 24 LTS e registrar resultados reais antes de concluir a
   tarefa no Jira.
