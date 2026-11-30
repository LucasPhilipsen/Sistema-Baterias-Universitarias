import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { dbPool } from '../src/config/database.js';
import { env } from '../src/config/env.js';

// Validação da SCRUM-60: manutenção cruzada com empréstimos, estoque e painel de demanda, usando
// somente as rotas reais (sem preparar situações direto no banco) e os scripts 001 a 008.
// Complementa tests/manutencoes.postgres.test.js (SCRUM-58), que cobre as regras próprias da manutenção.
test('validação de manutenção, empréstimos e disponibilidade (SCRUM-60)', { skip: process.env.VALIDACAO_MANUTENCAO_PG_INTEGRATION !== '1' }, async t => {
  assert.equal(env.nodeEnv, 'test');
  assert.match(env.db.database, /^bateria_validacao_manut_test_[a-z0-9_]+$/, 'Use um banco novo com prefixo bateria_validacao_manut_test_.');
  let server;
  t.after(async () => {
    if (server?.listening) {
      const fechado = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await fechado;
    }
    await dbPool.end();
  });

  const tabelas = await dbPool.query("SELECT 1 FROM pg_tables WHERE schemaname = 'public'");
  assert.equal(tabelas.rowCount, 0, 'Use um banco de teste vazio.');
  for (const arquivo of [
    '001-criar-usuarios.sql', '002-criar-sessoes.sql', '003-criar-ensaios.sql', '004-criar-instrumentos.sql',
    '005-criar-confirmacoes.sql', '006-criar-emprestimos.sql', '007-criar-presencas.sql', '008-criar-manutencoes.sql',
    'seeds/001-usuarios-desenvolvimento.sql',
  ]) {
    await dbPool.query(await readFile(new URL(`../../database/${arquivo}`, import.meta.url), 'utf8'));
  }

  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function chamar(caminho, { method = 'GET', cookie, body } = {}) {
    const resposta = await fetch(base + caminho, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = resposta.headers.get('content-type')?.includes('application/json');
    return { status: resposta.status, headers: resposta.headers, dados: json ? await resposta.json() : null };
  }
  const query = async (sql, params = []) => (await dbPool.query(sql, params)).rows;
  const entrar = async (email, senha) => {
    const resposta = await chamar('/auth/login', { method: 'POST', body: { email, senha } });
    assert.equal(resposta.status, 200, email);
    return { cookie: resposta.headers.get('set-cookie').split(';')[0], id: resposta.dados.usuario.id };
  };
  const diretoria = (await entrar('diretoria@bateria.example', 'DiretoriaDemo!2026')).cookie;
  const integranteDemo = await entrar('integrante@bateria.example', 'IntegranteDemo!2026');

  // Operações pela API, como a interface fará.
  const criar = async (caminho, body, chave) => {
    const resposta = await chamar(caminho, { method: 'POST', cookie: diretoria, body });
    assert.equal(resposta.status, 201, `${caminho} ${JSON.stringify(resposta.dados)}`);
    return resposta.dados[chave];
  };
  const abrir = (instrumentoId, motivo = 'Trocar a pele', cookie = diretoria) =>
    chamar(`/instrumentos/${instrumentoId}/manutencoes`, { method: 'POST', cookie, body: { motivo } });
  const encerrar = (instrumentoId, manutencaoId, cookie = diretoria) =>
    chamar(`/instrumentos/${instrumentoId}/manutencoes/${manutencaoId}/encerramento`, { method: 'PUT', cookie, body: {} });
  const retirar = (instrumentoId, integranteId = integranteDemo.id) =>
    chamar('/emprestimos', { method: 'POST', cookie: diretoria, body: { integranteId, instrumentoId } });
  const devolver = emprestimoId => chamar(`/emprestimos/${emprestimoId}/devolucao`, { method: 'PUT', cookie: diretoria, body: {} });
  const estoqueDe = async nome => {
    const resposta = await chamar('/estoque', { cookie: diretoria });
    assert.equal(resposta.status, 200);
    const { tipoInstrumentoId, ...contagens } = resposta.dados.estoque.find(item => item.nome === nome);
    return contagens;
  };
  const situacao = async id => (await query('SELECT situacao FROM instrumentos WHERE id = $1', [id]))[0].situacao;
  const contarAtivos = async id => (await query(
    `SELECT (SELECT count(*)::integer FROM manutencoes WHERE instrumento_id = $1 AND encerrada_em IS NULL) AS manutencoes,
            (SELECT count(*)::integer FROM emprestimos WHERE instrumento_id = $1 AND devolucao_em IS NULL) AS emprestimos`,
    [id],
  ))[0];

  // Dados fictícios: Caixa com quatro unidades, Surdo com uma, um ensaio e cinco confirmações de Caixa.
  const caixa = await criar('/tipos-instrumentos', { nome: 'Caixa' }, 'tipoInstrumento');
  const surdo = await criar('/tipos-instrumentos', { nome: 'Surdo' }, 'tipoInstrumento');
  const unidades = {};
  for (const identificacao of ['CAIXA-001', 'CAIXA-002', 'CAIXA-003', 'CAIXA-004']) {
    unidades[identificacao] = (await criar('/instrumentos', { tipoInstrumentoId: caixa.id, identificacao }, 'instrumento')).id;
  }
  unidades['SURDO-001'] = (await criar('/instrumentos', { tipoInstrumentoId: surdo.id, identificacao: 'SURDO-001' }, 'instrumento')).id;
  const ensaio = await criar('/ensaios', { inicioEm: '2026-12-05T19:00:00-03:00', local: 'Quadra do campus' }, 'ensaio');
  const confirmantes = [integranteDemo];
  for (let i = 1; i <= 4; i++) {
    const email = `validacao${i}@bateria.example`;
    const senha = `ValidacaoDemo!${i}2026`;
    await criar('/integrantes', { nome: `Integrante Validação ${i}`, email, senha }, 'integrante');
    confirmantes.push(await entrar(email, senha));
  }
  for (const { cookie } of confirmantes) {
    const resposta = await chamar(`/ensaios/${ensaio.id}/minha-participacao`, { method: 'PUT', cookie, body: { tipoInstrumentoId: caixa.id } });
    assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  }
  const demandaDe = async nome => {
    const resposta = await chamar(`/ensaios/${ensaio.id}/demanda`, { cookie: diretoria });
    assert.equal(resposta.status, 200);
    const { tipoInstrumentoId, nome: _, ...contagens } = resposta.dados.demanda.tipos.find(item => item.nome === nome);
    return contagens;
  };

  await t.test('abertura e encerramento mudam estoque e demanda na próxima consulta', async () => {
    assert.deepEqual(await estoqueDe('Caixa'), { nome: 'Caixa', total: 4, disponiveis: 4, emprestados: 0, emManutencao: 0 });
    assert.deepEqual(await demandaDe('Caixa'), { confirmados: 5, disponiveis: 4, falta: 1 });

    const aberta = await abrir(unidades['CAIXA-001']);
    assert.equal(aberta.status, 201);
    assert.deepEqual(await estoqueDe('Caixa'), { nome: 'Caixa', total: 4, disponiveis: 3, emprestados: 0, emManutencao: 1 });
    assert.deepEqual(await demandaDe('Caixa'), { confirmados: 5, disponiveis: 3, falta: 2 }, 'Exemplo dos critérios: cinco confirmações e três disponíveis.');
    const filtradas = await chamar('/instrumentos?situacao=EM_MANUTENCAO', { cookie: integranteDemo.cookie });
    assert.deepEqual(filtradas.dados.instrumentos.map(item => item.identificacao), ['CAIXA-001'], 'Integrante consulta a unidade em manutenção no estoque.');

    const encerrada = await encerrar(unidades['CAIXA-001'], aberta.dados.manutencao.id);
    assert.equal(encerrada.status, 200);
    assert.equal(encerrada.dados.manutencao.situacao, 'ENCERRADA');
    assert.deepEqual(await estoqueDe('Caixa'), { nome: 'Caixa', total: 4, disponiveis: 4, emprestados: 0, emManutencao: 0 });
    assert.deepEqual(await demandaDe('Caixa'), { confirmados: 5, disponiveis: 4, falta: 1 });

    const historico = await chamar(`/instrumentos/${unidades['CAIXA-001']}/manutencoes`, { cookie: diretoria });
    assert.equal(historico.status, 200);
    assert.deepEqual(historico.dados.manutencoes.map(item => item.situacao), ['ENCERRADA']);
    const [registro] = await query('SELECT motivo, encerrada_em IS NOT NULL AS encerrada FROM manutencoes WHERE id = $1', [aberta.dados.manutencao.id]);
    assert.deepEqual(registro, { motivo: 'Trocar a pele', encerrada: true });
  });

  await t.test('empréstimo e manutenção recusam operações incompatíveis', async () => {
    const emprestada = unidades['CAIXA-002'];
    const emprestimo = await retirar(emprestada);
    assert.equal(emprestimo.status, 201);
    const recusada = await abrir(emprestada);
    assert.equal(recusada.status, 409);
    assert.equal(recusada.dados.error.code, 'INSTRUMENTO_INDISPONIVEL');
    assert.deepEqual(await contarAtivos(emprestada), { manutencoes: 0, emprestimos: 1 });

    const emManutencao = unidades['CAIXA-003'];
    const manutencao = await abrir(emManutencao);
    assert.equal(manutencao.status, 201);
    const retiradaRecusada = await retirar(emManutencao);
    assert.equal(retiradaRecusada.status, 409);
    assert.equal(retiradaRecusada.dados.error.code, 'INSTRUMENTO_INDISPONIVEL');
    const trocaTipo = await chamar(`/instrumentos/${emManutencao}`, {
      method: 'PUT', cookie: diretoria, body: { tipoInstrumentoId: surdo.id, identificacao: 'CAIXA-003' },
    });
    assert.equal(trocaTipo.status, 409, 'A edição de tipo respeita o bloqueio da unidade em manutenção.');
    assert.equal(trocaTipo.dados.error.code, 'INSTRUMENTO_INDISPONIVEL');
    assert.deepEqual(await contarAtivos(emManutencao), { manutencoes: 1, emprestimos: 0 });
    assert.deepEqual(await estoqueDe('Caixa'), { nome: 'Caixa', total: 4, disponiveis: 2, emprestados: 1, emManutencao: 1 });
    assert.deepEqual(await demandaDe('Caixa'), { confirmados: 5, disponiveis: 2, falta: 3 });

    const outraUnidade = await encerrar(unidades['CAIXA-004'], manutencao.dados.manutencao.id);
    assert.equal(outraUnidade.status, 404, 'Manutenção de outra unidade não pode ser encerrada por este caminho.');
    assert.equal(outraUnidade.dados.error.code, 'MANUTENCAO_NAO_ENCONTRADA');
    assert.equal(await situacao(emManutencao), 'EM_MANUTENCAO');

    assert.equal((await devolver(emprestimo.dados.emprestimo.id)).status, 200);
    const depoisDaDevolucao = await abrir(emprestada, 'Revisar aro');
    assert.equal(depoisDaDevolucao.status, 201, 'Após a devolução a unidade pode entrar em manutenção.');
    for (const [id, registro] of [[emprestada, depoisDaDevolucao], [emManutencao, manutencao]]) {
      assert.equal((await encerrar(id, registro.dados.manutencao.id)).status, 200);
    }
    assert.deepEqual(await estoqueDe('Caixa'), { nome: 'Caixa', total: 4, disponiveis: 4, emprestados: 0, emManutencao: 0 });
    const historico = await chamar(`/instrumentos/${emprestada}/manutencoes`, { cookie: diretoria });
    assert.equal(historico.dados.manutencoes.length, 1);
  });

  await t.test('disputas repetidas entre retirada, devolução, abertura e encerramento', async () => {
    const id = unidades['CAIXA-004'];
    const consistente = async (rodada) => {
      const [estado, ativos] = [await situacao(id), await contarAtivos(id)];
      const esperado = { DISPONIVEL: { manutencoes: 0, emprestimos: 0 }, EM_MANUTENCAO: { manutencoes: 1, emprestimos: 0 }, EMPRESTADO: { manutencoes: 0, emprestimos: 1 } }[estado];
      assert.deepEqual(ativos, esperado, `Rodada ${rodada}: ${estado} com ${JSON.stringify(ativos)}`);
      return estado;
    };
    const desfazer = async () => {
      const [manutencao] = await query('SELECT id FROM manutencoes WHERE instrumento_id = $1 AND encerrada_em IS NULL', [id]);
      if (manutencao) assert.equal((await encerrar(id, manutencao.id)).status, 200);
      const [emprestimo] = await query('SELECT id FROM emprestimos WHERE instrumento_id = $1 AND devolucao_em IS NULL', [id]);
      if (emprestimo) assert.equal((await devolver(emprestimo.id)).status, 200);
      assert.equal(await consistente('desfazer'), 'DISPONIVEL');
    };

    for (let rodada = 1; rodada <= 10; rodada++) {
      // Unidade disponível: abertura e retirada simultâneas; exatamente uma vence.
      const [manutencao, emprestimo] = await Promise.all([abrir(id), retirar(id)]);
      assert.deepEqual([manutencao.status, emprestimo.status].sort(), [201, 409], `Rodada ${rodada}`);
      assert.notEqual(await consistente(rodada), 'DISPONIVEL');
      await desfazer();

      // Unidade em manutenção: encerramento e retirada simultâneos. O encerramento sempre conclui;
      // a retirada só é aceita se for processada depois dele.
      const aberta = await abrir(id);
      assert.equal(aberta.status, 201);
      const [encerramento, retirada] = await Promise.all([encerrar(id, aberta.dados.manutencao.id), retirar(id)]);
      assert.equal(encerramento.status, 200, `Rodada ${rodada}`);
      assert.ok([201, 409].includes(retirada.status), `Rodada ${rodada}: retirada ${retirada.status}`);
      assert.equal(await consistente(rodada), retirada.status === 201 ? 'EMPRESTADO' : 'DISPONIVEL');
      await desfazer();

      // Unidade emprestada: devolução e abertura simultâneas, simétrico ao caso anterior.
      const retirado = await retirar(id);
      assert.equal(retirado.status, 201);
      const [devolucao, abertura] = await Promise.all([devolver(retirado.dados.emprestimo.id), abrir(id)]);
      assert.equal(devolucao.status, 200, `Rodada ${rodada}`);
      assert.ok([201, 409].includes(abertura.status), `Rodada ${rodada}: abertura ${abertura.status}`);
      assert.equal(await consistente(rodada), abertura.status === 201 ? 'EM_MANUTENCAO' : 'DISPONIVEL');
      await desfazer();
    }
  });

  await t.test('encerramentos simultâneos mantêm um único registro e a data original', async () => {
    const id = unidades['SURDO-001'];
    const aberta = await abrir(id);
    const respostas = await Promise.all([encerrar(id, aberta.dados.manutencao.id), encerrar(id, aberta.dados.manutencao.id)]);
    assert.deepEqual(respostas.map(item => item.status), [200, 200]);
    assert.equal(respostas[0].dados.manutencao.encerradaEm, respostas[1].dados.manutencao.encerradaEm);
    assert.equal(await situacao(id), 'DISPONIVEL');
    assert.equal((await query('SELECT count(*)::integer AS total FROM manutencoes WHERE instrumento_id = $1', [id]))[0].total, 1);
    assert.deepEqual(await estoqueDe('Surdo'), { nome: 'Surdo', total: 1, disponiveis: 1, emprestados: 0, emManutencao: 0 });
  });

  await t.test('integrante e sessão ausente não operam manutenção', async () => {
    const id = unidades['SURDO-001'];
    const aberta = await abrir(id);
    assert.equal(aberta.status, 201);
    const antes = await query('SELECT * FROM manutencoes ORDER BY id');
    for (const resposta of [
      await chamar(`/instrumentos/${id}/manutencoes`, { cookie: integranteDemo.cookie }),
      await abrir(unidades['CAIXA-001'], 'Tentativa', integranteDemo.cookie),
      await encerrar(id, aberta.dados.manutencao.id, integranteDemo.cookie),
    ]) {
      assert.equal(resposta.status, 403);
      assert.equal(resposta.dados.error.code, 'ACESSO_NEGADO');
    }
    assert.equal((await chamar(`/instrumentos/${id}/manutencoes`)).status, 401);
    assert.deepEqual(await query('SELECT * FROM manutencoes ORDER BY id'), antes);
    assert.equal(await situacao(id), 'EM_MANUTENCAO');
    const estoqueIntegrante = await chamar('/estoque', { cookie: integranteDemo.cookie });
    assert.equal(estoqueIntegrante.dados.estoque.find(item => item.nome === 'Surdo').emManutencao, 1, 'Integrante vê a unidade fora do estoque disponível.');
    assert.equal((await encerrar(id, aberta.dados.manutencao.id)).status, 200);
  });

  await t.test('motivos em branco Unicode são recusados e motivos com texto são gravados', async () => {
    const id = unidades['CAIXA-001'];
    const casos = [
      { motivo: '\u0085', esperado: null },
      { motivo: '\u0085\u0085', esperado: null },
      { motivo: ' \u0085 ', esperado: null },
      { motivo: '\u00a0Trocar pele\u00a0', esperado: 'Trocar pele' },
      { motivo: '\tTrocar pele\n', esperado: 'Trocar pele' },
      { motivo: '\u0085Trocar pele\u0085', esperado: '\u0085Trocar pele\u0085' },
      { motivo: '\u2028Trocar pele', esperado: 'Trocar pele' },
    ];
    for (const { motivo, esperado } of casos) {
      const resposta = await abrir(id, motivo);
      if (esperado === null) {
        assert.equal(resposta.status, 400, JSON.stringify(resposta.dados));
        assert.equal(resposta.dados.error.code, 'DADOS_INVALIDOS');
      } else {
        assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
        assert.equal(resposta.dados.manutencao.motivo, esperado);
        const [registro] = await query('SELECT motivo FROM manutencoes WHERE id = $1', [resposta.dados.manutencao.id]);
        assert.equal(registro.motivo, esperado);
        assert.equal((await encerrar(id, resposta.dados.manutencao.id)).status, 200);
      }
      assert.equal(await situacao(id), 'DISPONIVEL');
    }
  });

  await t.test('ao final, situação, manutenções e empréstimos continuam coerentes', async () => {
    const divergentes = await query(
      `SELECT i.identificacao, i.situacao,
              (SELECT count(*) FROM manutencoes m WHERE m.instrumento_id = i.id AND m.encerrada_em IS NULL)::integer AS manutencoes,
              (SELECT count(*) FROM emprestimos e WHERE e.instrumento_id = i.id AND e.devolucao_em IS NULL)::integer AS emprestimos
       FROM instrumentos i`,
    ).then(linhas => linhas.filter(l => !(
      (l.situacao === 'DISPONIVEL' && l.manutencoes === 0 && l.emprestimos === 0)
      || (l.situacao === 'EM_MANUTENCAO' && l.manutencoes === 1 && l.emprestimos === 0)
      || (l.situacao === 'EMPRESTADO' && l.manutencoes === 0 && l.emprestimos === 1))));
    assert.deepEqual(divergentes, []);
  });
});
