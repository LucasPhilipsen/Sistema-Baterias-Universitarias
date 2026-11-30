# Sistema de Gestão de Baterias Universitárias

Projeto da disciplina **Processo de Desenvolvimento de Software**, professora **Fabíola**, **Grupo 14**.

Nosso projeto é uma aplicação web para gerenciar integrantes, instrumentos, ensaios, confirmações, presença, empréstimos e manutenções de baterias universitárias. A principal funcionalidade será comparar a demanda de instrumentos de cada ensaio com o estoque disponível.

## Estado do projeto

Na **Sprint 1 — Ajustes iniciais do projeto**, organizamos o repositório, definimos as tecnologias e o escopo e preparamos o backlog.

Na **Sprint 2 — 04 a 11/11/2026**, entregamos o acesso ao sistema por perfil, a agenda de ensaios e o cadastro e a consulta de estoque, com interface React, API Express e PostgreSQL integrados. Diretoria cadastra e altera os registros; integrantes consultam. Os resultados e os limites dos testes estão no [registro da integração](docs/integracao-sprint-2.md) e na [Wiki](https://github.com/LucasPhilipsen/Sistema-Baterias-Universitarias/wiki).

## Tecnologias definidas

| Parte | Tecnologia |
| --- | --- |
| Linguagem | JavaScript com módulos ES |
| Frontend | React 19 com Vite 8, HTML/JSX e CSS Modules |
| Backend | Node.js 24 LTS com Express 5 |
| Banco de dados | PostgreSQL 18 |
| Acesso ao banco | `pg` (node-postgres) |
| Comunicação | API REST com JSON |
| Dependências | npm |

Vamos organizar o servidor em classes de entidades, serviços, repositórios e controladores. Detalhamos essas escolhas em [tecnologias e justificativas](docs/tecnologias.md).

## Equipe

Dividimos o trabalho com Pedro no frontend de todos os módulos e os demais integrantes no backend das suas áreas. Cada um vai acompanhar a integração e os testes da sua parte com ele.

| Integrante | Responsabilidade |
| --- | --- |
| Pedro Batista Ribeiro | Frontend de todos os módulos, componentes e navegação |
| Giovani de Oliveira Lopes | Backend de autenticação, perfis e integrantes; coordenação da integração, validação de permissões entre módulos e organização da Wiki |
| Felipe Miranda Morais | Backend de instrumentos e estoque e cálculo de demanda e disponibilidade |
| Lucas Borges Philipsen | Backend de empréstimos e manutenção, infraestrutura compartilhada e apoio aos testes de integração |
| Vitor Eduardo Gonçalves | Backend de ensaios, confirmações e presença |

Todos vamos contribuir com a documentação das nossas partes, e Giovani vai organizar esse material na Wiki. Antes de alterar autenticação, dados compartilhados ou contratos da API, vamos combinar com os responsáveis envolvidos.

## Organização

```text
frontend/          interface React, acesso, sessão, agenda e estoque
backend/           API Express, entidades e testes
database/          scripts PostgreSQL, dados fictícios e testes
docs/              documentação técnica das tecnologias
CONTRIBUTING.md    organização do nosso trabalho
```

Este guia prepara um ambiente local desde um banco vazio: instalação, configuração, migrações, dados de demonstração, execução da API e da interface e testes. O [guia do banco](database/README.md) detalha as migrações e os dados fictícios; o [guia do frontend](frontend/README.md) descreve a interface e os cenários de navegador.

## Obter o repositório

```sh
git clone https://github.com/LucasPhilipsen/Sistema-Baterias-Universitarias.git
cd Sistema-Baterias-Universitarias
```

## Instalar, configurar e executar

Pré-requisitos: **Node.js 24 LTS**, **npm** e **PostgreSQL 18** com `psql` e `createdb` no `PATH`. Os comandos abaixo são para PowerShell, partindo da raiz do repositório. Eles criam o banco da aplicação; use outro nome se já tiver um banco de desenvolvimento.

### 1. Criar o banco e aplicar as migrações

```powershell
createdb -h localhost -p 5432 -U postgres bateria_db
if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar bateria_db' }
$arquivosBanco = @(
  'database/001-criar-usuarios.sql',
  'database/002-criar-sessoes.sql',
  'database/003-criar-ensaios.sql',
  'database/004-criar-instrumentos.sql',
  'database/005-criar-confirmacoes.sql',
  'database/006-criar-emprestimos.sql',
  'database/007-criar-presencas.sql',
  'database/008-criar-manutencoes.sql',
  'database/seeds/001-usuarios-desenvolvimento.sql',
  'database/seeds/002-dados-demonstracao.sql'
)
foreach ($arquivo in $arquivosBanco) {
  psql -X -h localhost -p 5432 -U postgres -d bateria_db -v ON_ERROR_STOP=1 -f $arquivo
  if ($LASTEXITCODE -ne 0) { throw "Falha ao aplicar $arquivo" }
}
```

`createdb` e `psql` pedem a senha do usuário PostgreSQL quando necessário. A migração `007` prepara a tabela de presença e a API correspondente está integrada na SCRUM-54. Não reaplique migrações em um banco que já as recebeu. Para os detalhes dos dados fictícios e dos bancos descartáveis de teste, consulte [database/README.md](database/README.md).

### 2. Instalar dependências e configurar o backend

```powershell
Push-Location backend
npm ci
if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
if (-not (Test-Path -LiteralPath .env.test)) { Copy-Item -LiteralPath .env.test.example -Destination .env.test }
Pop-Location
```

Edite `backend/.env` e troque `DB_PASSWORD` pela senha local do PostgreSQL. O exemplo aponta para `bateria_db`. `backend/.env.test` é uma configuração separada para testes; ajuste a senha e o banco descartável antes de ativar testes PostgreSQL. Os arquivos `.env` são locais e não devem ser commitados.

### 3. Instalar dependências e iniciar a aplicação

Em um terminal, inicie a API:

```powershell
Set-Location backend
npm run dev
```

Em outro terminal, instale e inicie a interface:

```powershell
Set-Location frontend
npm ci
npm run dev
```

Abra o endereço mostrado pelo Vite (normalmente `http://localhost:5173`). O proxy encaminha `/api` para `http://localhost:3000`. Entre com uma das [contas fictícias](database/README.md#acessos-fictícios). Para confirmar a API e o banco, execute em outro terminal:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
```

Para conferir o login pela API diretamente, sem a interface:

```powershell
$corpo = @{ email = 'integrante@bateria.example'; senha = 'IntegranteDemo!2026' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/auth/login -ContentType 'application/json' -Body $corpo
```

### 4. Executar os testes

Rode as suítes unitárias e HTTP em memória. Elas não alteram `bateria_db`:

Na primeira execução do Playwright, instale o navegador Chromium uma vez:

```powershell
Push-Location frontend
npx playwright install chromium
Pop-Location
```

```powershell
Set-Location backend
npm test
Set-Location ../frontend
npm test
npm run build
npm run test:e2e
```

Os testes de integração com PostgreSQL são opt-in e exigem um banco vazio, descartável, com o prefixo específico de cada suíte. Use os comandos e nomes indicados em [database/README.md](database/README.md) e no [guia do frontend](frontend/README.md); não aponte os testes para `bateria_db`. As suítes de navegador padrão simulam explicitamente o que não integra um teste PostgreSQL e não substituem a conferência com serviços reais.

### Conferir a API integrada com PostgreSQL

Crie um banco de teste vazio com nome dentro do prefixo protegido pela suíte:

```powershell
createdb -h localhost -p 5432 -U postgres bateria_fluxo_completo_test_local
```

O teste aplica as migrações `001` a `008` e as contas fictícias do zero. Configure `backend/.env.test` com a conexão local e execute:

```powershell
Set-Location backend
$env:DB_NAME = 'bateria_fluxo_completo_test_local'
$env:FLUXO_COMPLETO_PG_INTEGRATION = '1'
try {
  node --env-file-if-exists=.env.test --test tests/fluxo-completo.postgres.test.js
} finally {
  Remove-Item Env:DB_NAME, Env:FLUXO_COMPLETO_PG_INTEGRATION
}
```

Essa suíte confere login, integrantes, ensaios, confirmações, demanda, estoque, empréstimos, manutenção e presença pelas rotas reais. Ela exige PostgreSQL 18, usa apenas o banco descartável com o prefixo indicado e recusa bancos que já contenham tabelas públicas. O relato da [SCRUM-62](docs/scrum-62-validacao.md) registra a execução integrada já realizada na `main`; os passos e resultados locais da SCRUM-61 estão em [docs/scrum-61-validacao.md](docs/scrum-61-validacao.md).

## Acompanhamento

- [Quadro e backlog no Jira](https://pds20262-g14.atlassian.net/jira/software/projects/SCRUM/boards/1/backlog).
- Histórias da Sprint 2: [SCRUM-10 — Acesso](https://pds20262-g14.atlassian.net/browse/SCRUM-10), [SCRUM-12 — Ensaios](https://pds20262-g14.atlassian.net/browse/SCRUM-12) e [SCRUM-13 — Estoque](https://pds20262-g14.atlassian.net/browse/SCRUM-13).
- [Como vamos trabalhar](CONTRIBUTING.md).

Vamos manter as histórias, os critérios de aceite, os responsáveis e o andamento das Sprints no **Jira**. O relatório da disciplina ficará na **Wiki do GitHub**.
