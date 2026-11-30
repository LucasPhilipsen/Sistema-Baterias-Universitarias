# SCRUM-59 — Manutenção no módulo de instrumentos

Conferência de 30/11/2026 na branch `feature/SCRUM-59-manutencoes`, criada da
`origin/main` em `b6c96ca`, que já contém a API da SCRUM-58.
[Task no Jira](https://pds20262-g14.atlassian.net/browse/SCRUM-59) em andamento.
Contrato: [SCRUM-57](contrato-manutencoes.md).

## Implementação e critérios

O card de unidade em `/instrumentos` oferece **Manutenções** somente à diretoria.
O painel reutiliza sessão, componentes, mensagens e identidade visual do módulo.
Consulta unidade e histórico pela API, usa os identificadores retornados e
mostra motivo, datas e situação. A abertura valida o motivo com o mesmo limite
Unicode do backend. O encerramento exige confirmação e usa o ID da manutenção
aberta retornada pelo histórico.

Após uma gravação, só se anuncia sucesso para uma resposta válida que corresponda
à unidade e à operação enviadas. Unidade, histórico e resumo de estoque são
consultados novamente. O mesmo ocorre em conflito ou falha de confirmação,
impedindo usar a situação anterior durante a atualização. O painel fica fora da
listagem filtrada, preservando o histórico quando a unidade sai do filtro de
disponíveis. Os controles ficam bloqueados durante uma gravação.

Conforme solicitado na conferência manual, foram retiradas as indicações de
fuso horário das telas de manutenção, empréstimos, demanda e agenda, incluindo
a ajuda do campo de horário e a menção na mensagem de horário inexistente.

| Critério | Resultado conferido |
| --- | --- |
| Abrir manutenção pela diretoria | POST real com motivo normalizado; SQL confirmou vínculo, motivo, instante e situação `EM_MANUTENCAO`. |
| Encerrar e consultar histórico | PUT real com `{}`, histórico após recarga e SQL com `encerrada_em`; estoque voltou a `DISPONIVEL`. |
| Motivo, datas, situação e validações | Validação de vazio, espaços Unicode, nulo e limite de 500 caracteres; datas em São Paulo; situação e histórico vindos da API. |
| Atualizar consultas após confirmação | Histórico, detalhe e resumo foram consultados novamente; inclusive quando o filtro de disponíveis removeu o card da unidade. |
| Restrições por perfil | Integrante sem botões ou painel; GET, POST e PUT reais recusados com `403`, sem mudança no registro SQL. |
| Conflito com operação externa | Outra abertura ou retirada real antes do envio da tela produziu `409`; a tela mostrou mensagem e atualizou estoque e histórico, sem duplicar manutenção. |
| Sessão e perfil revogados | Sessões removidas e perfil rebaixado no banco descartável produziram `401`/`403` reais; a tela retirou controles e o SQL confirmou ausência de gravação. |
| Idempotência | Repetir encerramento depois de nova retirada conservou a data original e a situação `EMPRESTADO`, sem criar histórico extra. |
| Efeito na demanda | Consulta real de demanda mostrou disponível `1 → 0 → 1` e falta `0 → 1 → 0`, preservando a confirmação do ensaio. |
| Layout e acessibilidade | Desktop, Pixel 7 e 320 px; foco, teclado, motivo longo, ausência de rolagem horizontal e confirmação de encerramento conferidos. |

## Testes executados

Ambiente: Windows, Node.js `26.13.0`, npm `11.20.0`, Chrome, Playwright e
PostgreSQL `18.6`. O projeto declara Node.js 24 LTS; esta rodada não comprova
execução no Node 24.

- **54 testes unitários aprovados**, incluindo cinco cenários novos de motivo,
  resposta, histórico, datas e mensagens de manutenção.
- **Build de produção aprovado.**
- **12 cenários de navegador com API e PostgreSQL reais aprovados**: seis em
  desktop e seis em celular, sem respostas HTTP fabricadas ou interceptadas.
- **16 cenários de falhas de manutenção simuladas aprovados**, incluindo envio
  único, consulta atrasada, resposta de outra unidade, unidade removida, limite
  Unicode, motivo longo e confirmação inválida de encerramento.
- **32 cenários de regressão do estoque aprovados** com serviços reais e
  persistência em memória, além das falhas explicitamente simuladas da suíte.
- Total: **60 cenários de navegador aprovados** nas duas rodadas.

### Integração real

A instância descartável desta conferência usou somente `127.0.0.1:55459`, com
banco `bateria_frontend_manutencoes_test_20261130_01`. Estrutura, dados, registros
de execução e manifesto ficaram sob `backend/node_modules/.cache/scrum59-postgres/`,
fora do Git. Não foi usado o banco da aplicação ou de outras prévias locais.
A instância foi encerrada ao terminar a conferência; os dados de teste foram
preservados no diretório ignorado.

O opt-in `MANUTENCOES_E2E_POSTGRES=1` exige banco vazio com prefixo específico,
aplica `001` a `008` e os usuários fictícios e usa a aplicação, serviços e
repositórios reais. Sequências começam em valores diferentes de 1 para conferir
que o frontend usa os IDs retornados. Os testes criam tipos e unidades pela API;
preparam uma confirmação fictícia por SQL para conferir o cálculo de demanda.
Consultas SQL verificam a persistência e fazem as revogações reais de sessão e
perfil. O perfil é restaurado ao fim do cenário.

Comandos em `frontend/`, após configurar conexão e criar um banco vazio:

```powershell
npm test
npm run build
$env:NODE_ENV = 'test'
$env:MANUTENCOES_E2E_POSTGRES = '1'
$env:PLAYWRIGHT_CHANNEL = 'chrome'
$env:E2E_PORT = '5189'
try {
  npm run test:e2e -- manutencoes-api.spec --output=node_modules/.cache/scrum59-postgres-results
} finally {
  Remove-Item Env:MANUTENCOES_E2E_POSTGRES, Env:PLAYWRIGHT_CHANNEL, Env:E2E_PORT, Env:NODE_ENV
}
```

Para repetir, use outro banco vazio com o prefixo documentado no
[README do frontend](../frontend/README.md#manutenção-de-instrumentos--scrum-59).

### Falhas simuladas e regressão

Em outra execução, sem o opt-in PostgreSQL:

```powershell
$env:PLAYWRIGHT_CHANNEL = 'chrome'
$env:E2E_PORT = '5189'
try {
  npm run test:e2e -- manutencoes-errors.spec instrumentos-api instrumentos-errors --output=node_modules/.cache/scrum59-regression-results
} finally {
  Remove-Item Env:PLAYWRIGHT_CHANNEL, Env:E2E_PORT
}
```

Essa rodada simula explicitamente respostas de manutenção e parte dos erros do
estoque. Não comprova a ocorrência desses defeitos no PostgreSQL. As capturas
locais ficam em `frontend/node_modules/.cache/scrum59-postgres-results/` e
`frontend/node_modules/.cache/scrum59-regression-results/`, fora do Git.

## Limites da conferência

Os conflitos reais desta tela usam uma operação externa já confirmada após a
consulta inicial, antes do envio do formulário. A disputa simultânea de
transações e os demais cenários de concorrência do backend fazem parte da
SCRUM-60; não foram executados nesta rodada do frontend. A repetição no Node.js
24 LTS e a revisão da entrega continuam pendentes.
