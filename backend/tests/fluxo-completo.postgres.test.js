import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { dbPool } from '../src/config/database.js';
import { env } from '../src/config/env.js';

// Validação da SCRUM-62: o fluxo completo da bateria em uma única história, com a API e o PostgreSQL
// reais (scripts 001 a 008). Acesso, integrantes, ensaios, estoque, confirmação, demanda, empréstimos,
// manutenção e presença são exercitados em sequência, sempre pelas rotas da API. O banco só é usado
// para conferir o que a API gravou. Os testes de cada módulo continuam nas suítes próprias.
test('fluxo completo da bateria (SCRUM-62)', { skip: process.env.FLUXO_COMPLETO_PG_INTEGRATION !== '1' }, async t => {
  assert.equal(env.nodeEnv, 'test');
  assert.match(env.db.database, /^bateria_fluxo_completo_test_[a-z0-9_]+$/, 'Use um banco novo com prefixo bateria_fluxo_completo_test_.');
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
    assert.equal(resposta.status, 200, `${email} ${JSON.stringify(resposta.dados)}`);
    return { cookie: resposta.headers.get('set-cookie').split(';')[0], id: resposta.dados.usuario.id };
  };
  const esperar = (resposta, status, code) => {
    assert.equal(resposta.status, status, JSON.stringify(resposta.dados));
    if (code) assert.equal(resposta.dados.error.code, code);
    return resposta.dados;
  };

  // Estado compartilhado pela história, preenchido nas etapas.
  let diretoria;
  let integranteDemo;
  const pessoas = {};
  const tipos = {};
  const unidades = {};
  let ensaio;
  let outroEnsaio;

  const criar = async (caminho, body, chave) => esperar(await chamar(caminho, { method: 'POST', cookie: diretoria, body }), 201)[chave];
  const confirmar = async (pessoa, ensaioId, tipoId) =>
    chamar(`/ensaios/${ensaioId}/minha-participacao`, { method: 'PUT', cookie: pessoa.cookie, body: { tipoInstrumentoId: tipoId } });
  const demanda = async (ensaioId = ensaio.id) => {
    const { demanda: dados } = esperar(await chamar(`/ensaios/${ensaioId}/demanda`, { cookie: diretoria }), 200);
    return Object.fromEntries(dados.tipos.map(({ nome, confirmados, disponiveis, falta }) => [nome, [confirmados, disponiveis, falta]]));
  };
  const estoque = async (cookie = diretoria) => {
    const { estoque: dados } = esperar(await chamar('/estoque', { cookie }), 200);
    return Object.fromEntries(dados.map(({ nome, total, disponiveis, emprestados, emManutencao }) =>
      [nome, { total, disponiveis, emprestados, emManutencao }]));
  };
  const presencas = async () => esperar(await chamar(`/ensaios/${ensaio.id}/presencas`, { cookie: diretoria }), 200).presencas;
  const marcar = (integranteId, presente, cookie = diretoria) =>
    chamar(`/ensaios/${ensaio.id}/presencas/${integranteId}`, { method: 'PUT', cookie, body: { presente } });

  await t.test('acesso: login, perfil da sessão e logout', async () => {
    esperar(await chamar('/auth/login', { method: 'POST', body: { email: 'diretoria@bateria.example', senha: 'senha-errada-123' } }), 401);
    diretoria = (await entrar('diretoria@bateria.example', 'DiretoriaDemo!2026')).cookie;
    integranteDemo = await entrar('integrante@bateria.example', 'IntegranteDemo!2026');
    assert.equal(esperar(await chamar('/auth/me', { cookie: diretoria }), 200).usuario.perfil, 'DIRETORIA');
    assert.equal(esperar(await chamar('/auth/me', { cookie: integranteDemo.cookie }), 200).usuario.perfil, 'INTEGRANTE');
    esperar(await chamar('/ensaios'), 401, 'SESSAO_INVALIDA');

    const descartavel = await entrar('integrante@bateria.example', 'IntegranteDemo!2026');
    assert.equal((await chamar('/auth/logout', { method: 'POST', cookie: descartavel.cookie, body: {} })).status, 204);
    esperar(await chamar('/auth/me', { cookie: descartavel.cookie }), 401, 'SESSAO_INVALIDA');
    esperar(await chamar('/auth/me', { cookie: integranteDemo.cookie }), 200);
  });

  await t.test('integrantes: diretoria cadastra e edita; integrante não administra', async () => {
    for (const [chave, nome] of [['ana', 'Ana Fictícia'], ['bruno', 'Bruno Fictício'], ['carla', 'Carla Fictícia']]) {
      const email = `${chave}.fluxo@bateria.example`;
      const senha = `FluxoDemo!${chave}2026`;
      const integrante = await criar('/integrantes', { nome, email, senha }, 'integrante');
      assert.equal(integrante.perfil, 'INTEGRANTE');
      pessoas[chave] = { ...(await entrar(email, senha)), nome };
      assert.equal(pessoas[chave].id, integrante.id);
    }
    pessoas.demo = integranteDemo;
    const editado = esperar(await chamar(`/integrantes/${pessoas.carla.id}`, {
      method: 'PUT', cookie: diretoria, body: { nome: 'Carla Fictícia Souza', email: 'carla.fluxo@bateria.example' },
    }), 200).integrante;
    assert.equal(editado.nome, 'Carla Fictícia Souza');
    esperar(await chamar('/integrantes', { method: 'POST', cookie: diretoria, body: { nome: 'Outra Ana', email: 'ANA.fluxo@bateria.example', senha: 'FluxoDemo!outra2026' } }), 409, 'EMAIL_DUPLICADO');
    esperar(await chamar('/integrantes', { cookie: pessoas.ana.cookie }), 403, 'ACESSO_NEGADO');
    esperar(await chamar('/integrantes', { method: 'POST', cookie: pessoas.ana.cookie, body: { nome: 'X', email: 'x@bateria.example', senha: 'FluxoDemo!x2026' } }), 403, 'ACESSO_NEGADO');
    const lista = esperar(await chamar('/integrantes', { cookie: diretoria }), 200).integrantes;
    assert.equal(lista.length, 4);
    assert.equal((await query("SELECT count(*)::integer AS n FROM usuarios WHERE perfil = 'INTEGRANTE'"))[0].n, 4);
  });

  await t.test('ensaios e estoque: diretoria cadastra; integrante só consulta', async () => {
    ensaio = await criar('/ensaios', { inicioEm: '2026-12-05T19:00:00-03:00', local: 'Quadra do campus' }, 'ensaio');
    outroEnsaio = await criar('/ensaios', { inicioEm: '2026-12-12T19:00:00-03:00', local: 'Ginásio' }, 'ensaio');
    const editado = esperar(await chamar(`/ensaios/${ensaio.id}`, {
      method: 'PUT', cookie: diretoria, body: { inicioEm: '2026-12-05T19:30:00-03:00', local: 'Quadra coberta do campus' },
    }), 200).ensaio;
    assert.equal(editado.local, 'Quadra coberta do campus');
    assert.equal(editado.situacao, 'AGENDADO');

    for (const nome of ['Caixa', 'Surdo', 'Tamborim']) tipos[nome] = (await criar('/tipos-instrumentos', { nome }, 'tipoInstrumento')).id;
    for (const [identificacao, tipo] of [['CAIXA-001', 'Caixa'], ['CAIXA-002', 'Caixa'], ['CAIXA-003', 'Caixa'], ['SURDO-001', 'Surdo']]) {
      unidades[identificacao] = (await criar('/instrumentos', { tipoInstrumentoId: tipos[tipo], identificacao }, 'instrumento')).id;
    }
    assert.deepEqual(await estoque(), {
      Caixa: { total: 3, disponiveis: 3, emprestados: 0, emManutencao: 0 },
      Surdo: { total: 1, disponiveis: 1, emprestados: 0, emManutencao: 0 },
      Tamborim: { total: 0, disponiveis: 0, emprestados: 0, emManutencao: 0 },
    });

    const ana = pessoas.ana.cookie;
    assert.equal(esperar(await chamar('/ensaios', { cookie: ana }), 200).ensaios.length, 2);
    assert.deepEqual(await estoque(ana), await estoque());
    esperar(await chamar('/ensaios', { method: 'POST', cookie: ana, body: { inicioEm: '2026-12-20T19:00:00-03:00', local: 'X' } }), 403, 'ACESSO_NEGADO');
    esperar(await chamar(`/ensaios/${ensaio.id}/cancelamento`, { method: 'PATCH', cookie: ana, body: {} }), 403, 'ACESSO_NEGADO');
    esperar(await chamar('/instrumentos', { method: 'POST', cookie: ana, body: { tipoInstrumentoId: tipos.Caixa, identificacao: 'CAIXA-999' } }), 403, 'ACESSO_NEGADO');
    esperar(await chamar(`/ensaios/${ensaio.id}/demanda`, { cookie: ana }), 403, 'ACESSO_NEGADO');
    assert.equal((await query('SELECT count(*)::integer AS n FROM ensaios'))[0].n, 2);
    assert.equal((await query('SELECT count(*)::integer AS n FROM instrumentos'))[0].n, 4);
  });

  await t.test('confirmações alimentam a demanda com falta por tipo', async () => {
    assert.deepEqual(await demanda(), { Caixa: [0, 3, 0], Surdo: [0, 1, 0], Tamborim: [0, 0, 0] });
    for (const quem of ['demo', 'ana', 'bruno']) esperar(await confirmar(pessoas[quem], ensaio.id, tipos.Caixa), 200);
    esperar(await confirmar(pessoas.carla, ensaio.id, tipos.Surdo), 200);
    assert.deepEqual(await demanda(), { Caixa: [3, 3, 0], Surdo: [1, 1, 0], Tamborim: [0, 0, 0] });

    // Troca de tipo, cancelamento e reativação mudam a próxima consulta.
    esperar(await confirmar(pessoas.carla, ensaio.id, tipos.Caixa), 200);
    assert.deepEqual(await demanda(), { Caixa: [4, 3, 1], Surdo: [0, 1, 0], Tamborim: [0, 0, 0] });
    esperar(await chamar(`/ensaios/${ensaio.id}/minha-participacao`, { method: 'DELETE', cookie: pessoas.bruno.cookie }), 200);
    assert.deepEqual(await demanda(), { Caixa: [3, 3, 0], Surdo: [0, 1, 0], Tamborim: [0, 0, 0] });
    esperar(await confirmar(pessoas.bruno, ensaio.id, tipos.Caixa), 200);
    esperar(await confirmar(pessoas.ana, ensaio.id, tipos.Tamborim), 200);
    assert.deepEqual(await demanda(), { Caixa: [3, 3, 0], Surdo: [0, 1, 0], Tamborim: [1, 0, 1] });
    esperar(await confirmar(pessoas.ana, ensaio.id, tipos.Caixa), 200);

    // A confirmação em outro ensaio não entra nesta demanda.
    esperar(await confirmar(pessoas.ana, outroEnsaio.id, tipos.Surdo), 200);
    assert.deepEqual(await demanda(), { Caixa: [4, 3, 1], Surdo: [0, 1, 0], Tamborim: [0, 0, 0] });
    assert.deepEqual(await demanda(outroEnsaio.id), { Caixa: [0, 3, 0], Surdo: [1, 1, 0], Tamborim: [0, 0, 0] });

    const participacao = esperar(await chamar(`/ensaios/${ensaio.id}/minha-participacao`, { cookie: pessoas.carla.cookie }), 200).participacao;
    assert.equal(participacao.tipoInstrumentoId, tipos.Caixa);
    assert.equal((await query('SELECT count(*)::integer AS n FROM confirmacoes WHERE ensaio_id = $1 AND cancelado_em IS NULL', [ensaio.id]))[0].n, 4);
  });

  let emprestimoAna;
  await t.test('empréstimos e devoluções atualizam estoque e demanda', async () => {
    emprestimoAna = esperar(await chamar('/emprestimos', {
      method: 'POST', cookie: diretoria, body: { integranteId: pessoas.ana.id, instrumentoId: unidades['CAIXA-001'] },
    }), 201).emprestimo;
    assert.deepEqual((await estoque()).Caixa, { total: 3, disponiveis: 2, emprestados: 1, emManutencao: 0 });
    assert.deepEqual((await demanda()).Caixa, [4, 2, 2]);

    // Cada integrante vê apenas os próprios empréstimos; a unidade emprestada não sai de novo.
    assert.equal(esperar(await chamar('/emprestimos', { cookie: pessoas.ana.cookie }), 200).emprestimos.length, 1);
    assert.equal(esperar(await chamar('/emprestimos', { cookie: pessoas.bruno.cookie }), 200).emprestimos.length, 0);
    esperar(await chamar('/emprestimos', {
      method: 'POST', cookie: diretoria, body: { integranteId: pessoas.bruno.id, instrumentoId: unidades['CAIXA-001'] },
    }), 409, 'INSTRUMENTO_INDISPONIVEL');
    esperar(await chamar('/emprestimos', {
      method: 'POST', cookie: pessoas.ana.cookie, body: { integranteId: pessoas.ana.id, instrumentoId: unidades['CAIXA-002'] },
    }), 403, 'ACESSO_NEGADO');

    const devolvido = esperar(await chamar(`/emprestimos/${emprestimoAna.id}/devolucao`, { method: 'PUT', cookie: diretoria, body: {} }), 200).emprestimo;
    assert.notEqual(devolvido.devolucaoEm, null);
    assert.deepEqual((await estoque()).Caixa, { total: 3, disponiveis: 3, emprestados: 0, emManutencao: 0 });
    assert.deepEqual((await demanda()).Caixa, [4, 3, 1]);
  });

  await t.test('manutenção tira a unidade do estoque e da demanda até o encerramento', async () => {
    const aberta = esperar(await chamar(`/instrumentos/${unidades['CAIXA-002']}/manutencoes`, {
      method: 'POST', cookie: diretoria, body: { motivo: 'Trocar a pele' },
    }), 201).manutencao;
    assert.deepEqual((await estoque()).Caixa, { total: 3, disponiveis: 2, emprestados: 0, emManutencao: 1 });
    assert.deepEqual((await demanda()).Caixa, [4, 2, 2]);
    esperar(await chamar('/emprestimos', {
      method: 'POST', cookie: diretoria, body: { integranteId: pessoas.bruno.id, instrumentoId: unidades['CAIXA-002'] },
    }), 409, 'INSTRUMENTO_INDISPONIVEL');
    esperar(await chamar(`/instrumentos/${unidades['CAIXA-002']}/manutencoes`, { cookie: pessoas.ana.cookie }), 403, 'ACESSO_NEGADO');

    // Empréstimo e manutenção juntos: as duas indisponibilidades se somam na demanda.
    const emprestimo = esperar(await chamar('/emprestimos', {
      method: 'POST', cookie: diretoria, body: { integranteId: pessoas.bruno.id, instrumentoId: unidades['CAIXA-003'] },
    }), 201).emprestimo;
    assert.deepEqual((await demanda()).Caixa, [4, 1, 3]);
    esperar(await chamar(`/emprestimos/${emprestimo.id}/devolucao`, { method: 'PUT', cookie: diretoria, body: {} }), 200);

    esperar(await chamar(`/instrumentos/${unidades['CAIXA-002']}/manutencoes/${aberta.id}/encerramento`, { method: 'PUT', cookie: diretoria, body: {} }), 200);
    assert.deepEqual((await estoque()).Caixa, { total: 3, disponiveis: 3, emprestados: 0, emManutencao: 0 });
    assert.deepEqual((await demanda()).Caixa, [4, 3, 1]);
  });

  await t.test('presença é registrada pela diretoria sem alterar confirmações nem demanda', async () => {
    const demandaAntes = await demanda();
    const confirmacoesAntes = await query('SELECT * FROM confirmacoes ORDER BY ensaio_id, usuario_id');

    const inicial = await presencas();
    assert.deepEqual(inicial.map(item => [item.integranteId, item.presente]).sort((a, b) => a[0] - b[0]),
      [pessoas.demo.id, pessoas.ana.id, pessoas.bruno.id, pessoas.carla.id].sort((a, b) => a - b).map(id => [id, null]));

    const ana = esperar(await marcar(pessoas.ana.id, true), 200).presenca;
    assert.equal(ana.presente, true);
    const repetida = esperar(await marcar(pessoas.ana.id, true), 200).presenca;
    assert.equal(repetida.registradoEm, ana.registradoEm, 'Repetir a marcação mantém o horário original.');
    const brunoAusente = esperar(await marcar(pessoas.bruno.id, false), 200).presenca;
    const brunoCorrigido = esperar(await marcar(pessoas.bruno.id, true), 200).presenca;
    assert.equal(brunoCorrigido.presente, true);
    assert.ok(brunoCorrigido.registradoEm >= brunoAusente.registradoEm);
    esperar(await marcar(pessoas.carla.id, false), 200);

    // Integrante não consulta nem grava presença; diretoria não é integrante.
    esperar(await chamar(`/ensaios/${ensaio.id}/presencas`, { cookie: pessoas.ana.cookie }), 403, 'ACESSO_NEGADO');
    esperar(await marcar(pessoas.ana.id, false, pessoas.ana.cookie), 403, 'ACESSO_NEGADO');
    const [{ id: idDiretoria }] = await query("SELECT id FROM usuarios WHERE perfil = 'DIRETORIA'");
    esperar(await marcar(idDiretoria, true), 404, 'INTEGRANTE_NAO_ENCONTRADO');

    const persistidas = await query('SELECT usuario_id, presente FROM presencas WHERE ensaio_id = $1 ORDER BY usuario_id', [ensaio.id]);
    assert.deepEqual(persistidas.map(item => [item.usuario_id, item.presente]),
      [[pessoas.ana.id, true], [pessoas.bruno.id, true], [pessoas.carla.id, false]]);
    const lista = await presencas();
    assert.equal(lista.find(item => item.integranteId === pessoas.demo.id).presente, null, 'Sem marcação continua sem marcação.');
    assert.deepEqual(await demanda(), demandaAntes);
    assert.deepEqual(await query('SELECT * FROM confirmacoes ORDER BY ensaio_id, usuario_id'), confirmacoesAntes);
  });

  await t.test('cancelar o ensaio preserva o histórico e bloqueia novas gravações', async () => {
    const cancelado = esperar(await chamar(`/ensaios/${ensaio.id}/cancelamento`, { method: 'PATCH', cookie: diretoria, body: {} }), 200).ensaio;
    assert.equal(cancelado.situacao, 'CANCELADO');
    esperar(await chamar(`/ensaios/${ensaio.id}/demanda`, { cookie: diretoria }), 409, 'ENSAIO_CANCELADO');
    esperar(await confirmar(pessoas.demo, ensaio.id, tipos.Surdo), 409, 'ENSAIO_CANCELADO');
    esperar(await marcar(pessoas.demo.id, true), 409, 'ENSAIO_CANCELADO');
    assert.equal((await presencas()).filter(item => item.presente !== null).length, 3, 'O histórico de presença continua consultável.');
    assert.equal(esperar(await chamar(`/ensaios/${ensaio.id}/minha-participacao`, { cookie: pessoas.carla.cookie }), 200).participacao.tipoInstrumentoId, tipos.Caixa);
    assert.deepEqual(await demanda(outroEnsaio.id), { Caixa: [0, 3, 0], Surdo: [1, 1, 0], Tamborim: [0, 0, 0] });
  });

  await t.test('ao final, estoque, empréstimos, manutenções e presenças estão coerentes no banco', async () => {
    const incoerentes = await query(`
      SELECT i.identificacao, i.situacao,
        (SELECT count(*)::integer FROM manutencoes m WHERE m.instrumento_id = i.id AND m.encerrada_em IS NULL) AS manutencoes,
        (SELECT count(*)::integer FROM emprestimos e WHERE e.instrumento_id = i.id AND e.devolucao_em IS NULL) AS emprestimos
      FROM instrumentos i`);
    for (const linha of incoerentes) {
      assert.equal(linha.situacao, 'DISPONIVEL', linha.identificacao);
      assert.deepEqual([linha.manutencoes, linha.emprestimos], [0, 0], linha.identificacao);
    }
    const [contagem] = await query(`SELECT
      (SELECT count(*)::integer FROM emprestimos) AS emprestimos,
      (SELECT count(*)::integer FROM manutencoes) AS manutencoes,
      (SELECT count(*)::integer FROM presencas) AS presencas,
      (SELECT count(*)::integer FROM confirmacoes WHERE cancelado_em IS NULL) AS confirmacoes`);
    assert.deepEqual(contagem, { emprestimos: 2, manutencoes: 1, presencas: 3, confirmacoes: 5 });
  });
});
