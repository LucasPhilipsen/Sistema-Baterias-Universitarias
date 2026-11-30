# SCRUM-60 — Validação de manutenção, empréstimos e disponibilidade

Conferência de 30/11/2026, parte da [SCRUM-17](https://pds20262-g14.atlassian.net/browse/SCRUM-17). A validação usa a branch `feature/SCRUM-60-validacao-manutencao`, sobre a `main` em `a43ed04`. Essa versão já inclui o PR #29 da [SCRUM-58](https://pds20262-g14.atlassian.net/browse/SCRUM-58), com a correção do motivo, e os PRs das SCRUM-54, 55 e 59. Contratos: [manutenção](contrato-manutencoes.md), [empréstimos](contrato-emprestimos.md) e [demanda](contrato-demanda.md).

A conferência cobre a API, o PostgreSQL e a interface da [SCRUM-59](https://pds20262-g14.atlassian.net/browse/SCRUM-59).

## Ambiente

- Node.js 24.20.0 e PostgreSQL 18.6, em um container `postgres:18-alpine` acessível só pela máquina local, removido ao final.
- Cada suíte usou um banco novo e vazio. Os bancos tinham só dados fictícios.
- A API Express foi usada com os repositórios reais, sem implementações em memória.

## Suítes executadas

| Suíte | Resultado |
| --- | --- |
| `npm test` em `backend/` | 102 aprovados, 0 falhas; 10 integrações opcionais ignoradas |
| `manutencoes.postgres.test.js` (SCRUM-58) | 6 aprovados |
| `emprestimos.postgres.test.js` (SCRUM-42) | 6 aprovados |
| `demanda.postgres.test.js` (SCRUM-43) | 7 aprovados |
| `estoque.postgres.test.js` (SCRUM-31) | 9 aprovados |
| `manutencao-validacao.postgres.test.js` (esta validação) | 7 cenários aprovados |

O PR #29 registrou os testes em PostgreSQL 19.0. Aqui, as suítes também passaram no PostgreSQL 18, a versão documentada no projeto.

## Cenários da validação

O teste `backend/tests/manutencao-validacao.postgres.test.js` aplica os scripts `001` a `008` e as contas fictícias. Todos os dados são criados pelas rotas da API: tipos, unidades, ensaio, quatro integrantes, cinco confirmações, empréstimos e manutenções. As situações das unidades não são preparadas direto no banco.

| Critério da SCRUM-60 | Cenário | Resultado |
| --- | --- | --- |
| Abertura e encerramento persistidos | Abrir manutenção em `CAIXA-001`, conferir histórico, situação e motivo no PostgreSQL e encerrar | Aprovado |
| Disponibilidade no estoque | `GET /api/estoque` passa de 4 para 3 disponíveis e 1 em manutenção, e volta a 4 após o encerramento. O integrante também vê a unidade fora do estoque disponível | Aprovado |
| Disponibilidade no painel de demanda | Com 5 confirmações de Caixa, a falta passa de 1 para 2 com a abertura (exemplo dos critérios: 5 confirmados e 3 disponíveis) e volta a 1 com o encerramento. Com uma unidade emprestada e outra em manutenção, a falta é 3 | Aprovado |
| Recusa de operações incompatíveis | Abertura em unidade emprestada, retirada de unidade em manutenção e troca de tipo de unidade em manutenção respondem `409 INSTRUMENTO_INDISPONIVEL`, sem alterar registros. Encerrar a manutenção pela URL de outra unidade responde `404 MANUTENCAO_NAO_ENCONTRADA`. Após a devolução, a unidade volta a aceitar manutenção | Aprovado |
| Disputa pela mesma unidade | 10 rodadas de cada par simultâneo: abertura e retirada (uma `201` e uma `409`), encerramento e retirada, devolução e abertura. Em todas, a situação da unidade bate com as manutenções abertas e os empréstimos ativos | Aprovado (30 disputas) |
| Encerramento repetido | Dois encerramentos simultâneos respondem `200` com a mesma `encerradaEm`, e há um único registro | Aprovado |
| Permissões | Integrante recebe `403 ACESSO_NEGADO` ao consultar, abrir e encerrar; sem sessão, `401`. Nada é alterado no banco | Aprovado |
| Validação do motivo | Motivos compostos apenas de espaços Unicode, inclusive U+0085, retornam `400 DADOS_INVALIDOS` e mantêm a unidade disponível. Motivos com texto retornam `201`, e o valor gravado é conferido no banco | Aprovado após a correção do D1 |
| Coerência final | Em todas as unidades: `DISPONIVEL` sem registros ativos, `EM_MANUTENCAO` com uma manutenção aberta e `EMPRESTADO` com um empréstimo ativo | Aprovado |

## Defeitos encontrados

### D1 — Motivo só com U+0085 gerava erro interno (SCRUM-58, corrigido)

- **Requisição:** `POST /api/instrumentos/:instrumentoId/manutencoes`, como diretoria, com `{ "motivo": "\u0085" }`. O mesmo ocorre com `"\u0085\u0085"` e `" \u0085 "`.
- **Esperado:** `400 DADOS_INVALIDOS`, porque o contrato recusa motivo vazio depois de aparar as extremidades.
- **Observado antes da correção:** `500 ERRO_INTERNO`. O PostgreSQL registra a violação de `manutencoes_motivo_valido`.
- **Causa:** o serviço valida com `trim()` do JavaScript, que não remove U+0085 (NEL). Já a restrição usa `motivo ~ '[^[:space:]]'`, e o PostgreSQL considera U+0085 um espaço. O motivo passa pela validação da API e é recusado pelo banco.
- **Impacto:** baixo. A transação é revertida e a unidade continua `DISPONIVEL`, mas o contrato promete `400` com mensagem própria.
- **Correção:** integrada no PR #29 pelo commit `20a8109`. `Manutencao.normalizarMotivo` passou a recusar texto composto só de espaços em branco Unicode, e o contrato foi atualizado.
- **Revalidação:** o teste confirma `400 DADOS_INVALIDOS` para cada motivo em branco e `201` para os motivos com texto, com conferência do valor gravado no PostgreSQL.

## Como executar

Crie um banco PostgreSQL 18 vazio com prefixo `bateria_validacao_manut_test_` e configure a conexão em `backend/.env.test`. Em `backend/`, no PowerShell:

```powershell
$env:NODE_ENV = 'test'
$env:VALIDACAO_MANUTENCAO_PG_INTEGRATION = '1'
try {
  node --env-file-if-exists=.env.test --test tests/manutencao-validacao.postgres.test.js
} finally {
  Remove-Item Env:VALIDACAO_MANUTENCAO_PG_INTEGRATION
}
```

O teste recusa banco fora do prefixo ou com tabelas existentes. Para repetir, use outro banco vazio. A suíte padrão (`npm test`) ignora este teste.

## Conferência pela interface

Feita manualmente no navegador, com o frontend (Vite) e a API ligados a um PostgreSQL 18.6 descartável. O banco recebeu os scripts `001` a `008` e as contas fictícias. Tipos, unidades (`CAIXA-001` a `CAIXA-004` e `SURDO-001`), ensaio, quatro integrantes e cinco confirmações de Caixa foram criados pela API. Depois de cada gravação, os dados foram conferidos no PostgreSQL.

| Verificação | Resultado |
| --- | --- |
| Motivo vazio | A tela mostra "Informe um motivo de 1 a 500 caracteres." e não envia |
| Motivo só com U+0085 | Mesma mensagem, sem envio |
| Abertura em `CAIXA-001` com `"  Trocar a pele da caixa  "` | Mensagem de sucesso, situação "Em manutenção" e histórico com o motivo aparado. O banco gravou o motivo aparado, `aberta_em` e `EM_MANUTENCAO`. A abertura aparece em horário de São Paulo (14:08 para 17:08 UTC) |
| Recarga da página | Histórico e situação continuam iguais |
| Estoque | Caixa passa de 4 para 3 disponíveis e 1 em manutenção |
| Empréstimos | `CAIXA-001` não aparece entre as unidades da retirada |
| Painel de demanda | Caixa com 5 confirmados, 3 disponíveis e falta 2. Com `CAIXA-002` emprestada pela tela, 2 disponíveis e falta 3 |
| Disputa (`409`) | Com o formulário de `CAIXA-003` preenchido, a unidade foi retirada por fora, pela API. Ao enviar, a tela avisou que a unidade ficou indisponível e atualizou a situação para "Emprestado". Também atualizou o resumo do estoque e manteve o histórico vazio, sem criar manutenção |
| Encerramento | Pede confirmação. Depois, mostra "Encerrada" com as duas datas e a unidade "Disponível". O estoque volta a 2 disponíveis e 0 em manutenção, e o banco grava `encerrada_em` e `DISPONIVEL` |
| Demanda após o encerramento | 2 disponíveis e falta 3: `CAIXA-001` voltou, e `CAIXA-002` e `CAIXA-003` seguem emprestadas |
| Integrante | Não vê botões nem painel de manutenção. As chamadas `GET` e `POST` feitas na sessão dele respondem `403 ACESSO_NEGADO` |
| Coerência final no banco | Um único registro de manutenção. Cada unidade emprestada tem um empréstimo ativo, e nenhuma tem manutenção aberta |

O layout em celular e a acessibilidade já foram conferidos na validação da SCRUM-59 ([relatório](scrum-59-validacao.md)) e não foram repetidos aqui.
