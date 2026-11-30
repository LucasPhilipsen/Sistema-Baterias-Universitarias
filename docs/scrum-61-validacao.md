# SCRUM-61 — Guia de instalação e conferência local

Conferência local em 30/11/2026 sobre a `main` no commit `63e9665`, com o guia e o seed preparados para a SCRUM-61.

## Banco e dados de demonstração

Foi criado um cluster temporário e isolado a partir do zero. Nele, foram aplicadas, nesta ordem, as migrações `001` a `008`, seguidas pelos seeds `001-usuarios-desenvolvimento.sql` e `002-dados-demonstracao.sql`.

O banco de demonstração resultou em 2 usuários, 2 ensaios, 2 tipos de instrumento, 2 unidades e 2 confirmações. A reaplicação do seed `002` não criou duplicatas; as contagens permaneceram iguais.

Na revisão com PostgreSQL 18.3, as contagens permaneceram iguais após reaplicar o seed com o local de um ensaio alterado, com o tipo de Caixa já cadastrado em maiúsculas e em duas execuções simultâneas. O local editado foi preservado e o cenário com o tipo existente manteve as duas confirmações. Os comandos do README criaram os arquivos `.env` ausentes e preservaram os arquivos já configurados.

## API e interface

- `GET /api/health`: `OK`, banco conectado.
- `POST /api/auth/login`: login com a conta fictícia de integrante retornou perfil `INTEGRANTE`.
- Navegador: login pelo formulário, redirecionamento para `/ensaios` e exibição do ensaio fictício da próxima semana.
- Teste integrado `fluxo-completo.postgres.test.js` no PostgreSQL 18.7: 10 aprovados, 0 falhas, incluindo presença, manutenção, estoque e demanda pelas rotas reais.

## Suítes do projeto

| Comando | Resultado |
| --- | --- |
| `npm test` em `backend/` | 102 aprovados, 0 falhas; 11 integrações PostgreSQL opcionais ignoradas |
| `npm test` em `frontend/` | 59 aprovados, 0 falhas |
| `npm run build` em `frontend/` | Aprovado |
| `npm run test:e2e` em `frontend/` | 231 aprovados, 0 falhas; 41 cenários opt-in ignorados |

Os testes E2E padrão usam serviços de teste; os 41 cenários ignorados requerem ativação específica de PostgreSQL. A confirmação de UI com backend real foi feita separadamente com o banco de demonstração.

## Versão do PostgreSQL

O cluster temporário final usou PostgreSQL 18.7, compatível com a versão principal declarada pelo projeto. As migrações `001` a `008`, os dois seeds, a reaplicação idempotente do seed de demonstração, o fluxo completo, a API e o login da interface foram conferidos nessa versão. O teste exploratório anterior em PostgreSQL 19 foi descartado e não é usado como evidência final.
