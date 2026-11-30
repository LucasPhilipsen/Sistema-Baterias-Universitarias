# SCRUM-62 — Validação do fluxo completo e conferência das correções finais

Conferência de 30/11/2026, parte da [SCRUM-19](https://pds20262-g14.atlassian.net/browse/SCRUM-19). A validação usa a branch `feature/SCRUM-62-validacao-fluxo-completo`, criada da `main` em `a43ed04`. Essa versão contém todos os módulos da Sprint 4: manutenção (SCRUM-58 e 59) e presença (SCRUM-54 e 55).

A conferência final parte das entregas da [SCRUM-56](https://pds20262-g14.atlassian.net/browse/SCRUM-56), validação de presença, e da [SCRUM-60](https://pds20262-g14.atlassian.net/browse/SCRUM-60), validação de manutenção ([relatório](scrum-60-validacao.md), PR #33).

## Ambiente

- Node.js 24.20.0 e PostgreSQL 18.6, em um container `postgres:18-alpine` acessível só pela máquina local e removido ao final.
- Cada suíte usou um banco novo e vazio. Os bancos tinham só dados fictícios.
- A API Express e o frontend React/Vite foram usados com os repositórios reais, sem implementações em memória.

## Suítes executadas

| Suíte | Resultado |
| --- | --- |
| `npm test` em `backend/` | 102 aprovados, 0 falhas; 10 integrações opcionais ignoradas |
| `npm test` em `frontend/` | 59 aprovados, 0 falhas |
| `npm run build` em `frontend/` | Aprovado |
| `fluxo-completo.postgres.test.js` (esta validação) | 9 etapas aprovadas |
| `auth`, `integrantes`, `ensaio` | 1, 5 e 1 aprovados |
| `confirmacao` | 27 aprovados |
| `estoque`, `demanda` | 9 e 7 aprovados |
| `emprestimos`, `manutencoes`, `presencas` | 6, 6 e 1 aprovados |

As suítes de PostgreSQL rodaram na `main`, com os scripts `001` a `008`.

## Fluxo completo pela API

O teste `backend/tests/fluxo-completo.postgres.test.js` conta uma única história em sequência, como a bateria usaria o sistema. Todos os dados são criados pelas rotas da API. O banco só é consultado para conferir o que a API gravou.

| Critério da SCRUM-62 | Etapa | Resultado |
| --- | --- | --- |
| Acesso | Senha errada responde `401`. Diretoria e integrante entram, e `/auth/me` devolve o perfil certo. Sem sessão, `401`. Depois do logout, o cookie antigo deixa de valer | Aprovado |
| Integrantes | Diretoria cadastra três integrantes, que entram com a senha inicial, e edita um deles. E-mail repetido, mesmo com maiúsculas, responde `409 EMAIL_DUPLICADO`. Integrante recebe `403` ao listar ou cadastrar | Aprovado |
| Ensaios e estoque | Diretoria cria e edita ensaios, tipos (inclusive um sem unidades) e unidades. Integrante consulta ensaios e estoque, mas não cria nem cancela ensaio, não cadastra unidade e não vê a demanda (`403`). Nada muda no banco | Aprovado |
| Confirmação e demanda | Quatro confirmações geram a falta por tipo. Troca de tipo, cancelamento e reativação mudam a próxima consulta, inclusive no tipo sem unidades (1 confirmado, 0 disponíveis, falta 1). Confirmações de outro ensaio não entram na conta | Aprovado |
| Empréstimos | A retirada reduz o estoque e aumenta a falta (4 confirmados, 2 disponíveis, falta 2). Cada integrante vê só os próprios empréstimos. Retirar unidade emprestada responde `409`, e integrante não registra retirada (`403`). A devolução restaura a disponibilidade | Aprovado |
| Manutenção | A abertura tira a unidade do estoque e da demanda, e a retirada dela responde `409`. Com uma unidade em manutenção e outra emprestada, a falta é 3. O encerramento restaura a disponibilidade | Aprovado |
| Presença | Diretoria vê todos os integrantes sem marcação e registra presença e ausência. Repetir a marcação mantém o horário original, e a correção atualiza o registro. Integrante não consulta nem grava (`403`). Conta da diretoria recebe `404 INTEGRANTE_NAO_ENCONTRADO`. Confirmações e demanda não mudam | Aprovado |
| Ensaio cancelado | O cancelamento bloqueia a demanda, a confirmação e a presença (`409 ENSAIO_CANCELADO`). O histórico de presença e a participação continuam consultáveis. O outro ensaio não é afetado | Aprovado |
| Coerência final | Todas as unidades estão `DISPONIVEL`, sem empréstimo ativo nem manutenção aberta. O banco tem 2 empréstimos, 1 manutenção, 3 presenças e 5 confirmações ativas, como esperado | Aprovado |

## Demonstração pela interface

O fluxo foi feito no navegador, do começo ao fim, sobre um banco que só tinha os scripts e as contas fictícias de `database/seeds`. Tudo foi cadastrado pela tela. O PostgreSQL foi conferido depois das gravações.

| Passo | Perfil | Resultado |
| --- | --- | --- |
| Login com senha errada | — | "E-mail ou senha inválidos.", sem sessão |
| Cadastrar a integrante Ana Fictícia | Diretoria | "Integrante cadastrado com sucesso." e Ana aparece na lista |
| Cadastrar o ensaio de 05/12/2026, 19:00, na Quadra do campus | Diretoria | "Ensaio cadastrado." na agenda |
| Cadastrar o tipo Caixa e as unidades `CAIXA-001` e `CAIXA-002` | Diretoria | Resumo com 2 disponíveis de 2 |
| Entrar como Ana | Integrante | O estoque aparece sem botões de gestão |
| Confirmar participação com Caixa | Ana e integrante de demonstração | "Confirmada: Caixa" para os dois |
| Abrir `/demanda` | Integrante | "Acesso restrito à diretoria", e a API responde `403` |
| Comparar a demanda | Diretoria | Caixa: 2 confirmados, 2 disponíveis, falta 0 |
| Emprestar `CAIXA-001` para Ana | Diretoria | "Retirada registrada com sucesso." |
| Abrir manutenção em `CAIXA-002` | Diretoria | "Manutenção aberta com sucesso." Resumo: 0 disponíveis, 1 emprestada, 1 em manutenção |
| Comparar a demanda | Diretoria | Caixa "Insuficiente": 2 confirmados, 0 disponíveis, falta 2 |
| Registrar a devolução de `CAIXA-001` | Diretoria | Pede confirmação e mostra "Devolvido" com as duas datas |
| Marcar presença: Ana presente e integrante de demonstração ausente | Diretoria | Marcações salvas com horário. No banco, as duas confirmações seguem ativas, inclusive a de quem faltou |
| Encerrar a manutenção de `CAIXA-002` | Diretoria | Pede confirmação. Resumo: 2 disponíveis |
| Comparar a demanda | Diretoria | Caixa: 2 confirmados, 2 disponíveis, falta 0 |
| Cancelar o ensaio | Diretoria | Pede confirmação. O ensaio fica "Cancelado" na agenda. A lista de presença continua visível, mas sem controles de marcação, e a participação fica bloqueada. A demanda responde `409` |

No banco, ao final: ensaio `CANCELADO`, 1 empréstimo devolvido, 1 manutenção encerrada, 2 presenças, 2 confirmações ativas e as duas unidades `DISPONIVEL`.

## Correções finais conferidas

| Correção | Situação |
| --- | --- |
| D1 da SCRUM-60: motivo só com U+0085 gerava `500` | Corrigido no PR #29 e revalidado na [SCRUM-60](scrum-60-validacao.md) |
| Pendência da SCRUM-47: demanda com PostgreSQL real depois do ajuste da consulta da SCRUM-43 para `cancelado_em IS NULL` | Resolvida. A demanda acompanhou confirmação, troca de tipo, cancelamento, reativação, retirada, devolução, manutenção, tipo zerado e ensaio cancelado, pela API e pela tela |

## Observações encaminhadas

Nenhum defeito funcional foi encontrado. Ficam dois ajustes de texto, que não afetam a demonstração:

- **O1 — Aviso de fuso horário na lista de presença (SCRUM-55, Pedro).** A validação da SCRUM-59 retirou as indicações de fuso horário das telas. A lista de presença ainda mostra "Datas das marcações em America/Sao_Paulo." (`frontend/src/pages/PresencasEnsaio.jsx`, linha 111). Os dois PRs entraram na `main` no mesmo dia, em paralelo. Os horários aparecem corretos.
- **O2 — Pendência antiga na documentação da SCRUM-47 (Pedro).** `docs/scrum-47-validacao.md` e a seção da SCRUM-47 em `frontend/README.md` ainda dizem que a demanda usa `situacao = 'ATIVA'` e que a integração com PostgreSQL está pendente. A consulta foi ajustada na SCRUM-43, e a integração foi conferida aqui.

Esta validação não altera código nem documentação de outros módulos.

## Como executar

Crie um banco PostgreSQL 18 vazio com prefixo `bateria_fluxo_completo_test_` e configure a conexão em `backend/.env.test`. Em `backend/`, no PowerShell:

```powershell
$env:NODE_ENV = 'test'
$env:FLUXO_COMPLETO_PG_INTEGRATION = '1'
try {
  node --env-file-if-exists=.env.test --test tests/fluxo-completo.postgres.test.js
} finally {
  Remove-Item Env:FLUXO_COMPLETO_PG_INTEGRATION
}
```

O teste recusa banco fora do prefixo ou com tabelas existentes. Para repetir, use outro banco vazio. A suíte padrão (`npm test`) ignora este teste.
