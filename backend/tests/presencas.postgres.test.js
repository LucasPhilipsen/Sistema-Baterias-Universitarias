import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { dbPool } from '../src/config/database.js';
import { env } from '../src/config/env.js';

test('API de presença com PostgreSQL descartável', { skip: process.env.PRESENCAS_PG_INTEGRATION !== '1' }, async t => {
  assert.equal(env.nodeEnv, 'test');
  assert.match(env.db.database, /^bateria_presencas_test_[a-z0-9_]+$/);
  let servidor;
  t.after(async () => {
    if (servidor?.listening) {
      const fechado = once(servidor, 'close');
      servidor.close();
      servidor.closeAllConnections();
      await fechado;
    }
    await dbPool.end();
  });

  const query = async (sql, valores) => (await dbPool.query(sql, valores)).rows;
  assert.deepEqual(await query("SELECT 1 FROM pg_tables WHERE schemaname = 'public'"), []);
  for (const arquivo of [
    '001-criar-usuarios.sql', '002-criar-sessoes.sql', '003-criar-ensaios.sql',
    '004-criar-instrumentos.sql', '005-criar-confirmacoes.sql', '007-criar-presencas.sql',
    'seeds/001-usuarios-desenvolvimento.sql',
  ]) {
    await query(await readFile(new URL(`../../database/${arquivo}`, import.meta.url), 'utf8'));
  }

  const [ensaio] = await query("INSERT INTO ensaios (inicio_em, local) VALUES (now(), 'Sala') RETURNING id");
  const [tipo] = await query("INSERT INTO tipos_instrumentos (nome) VALUES ('Caixa') RETURNING id");
  const [integrante] = await query("SELECT id, nome FROM usuarios WHERE perfil = 'INTEGRANTE'");
  const [diretor] = await query("SELECT id FROM usuarios WHERE perfil = 'DIRETORIA'");
  const confirmacao = await query(
    'INSERT INTO confirmacoes (ensaio_id, usuario_id, tipo_instrumento_id) VALUES ($1, $2, $3) RETURNING *',
    [ensaio.id, integrante.id, tipo.id],
  );

  servidor = createApp().listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  const base = `http://127.0.0.1:${servidor.address().port}/api`;
  const lista = `/ensaios/${ensaio.id}/presencas`;
  const destino = `${lista}/${integrante.id}`;

  async function chamar(path, { method = 'GET', cookie, body } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resposta = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    return { status: resposta.status, headers: resposta.headers, dados: await resposta.json() };
  }

  async function entrar(email, senha) {
    const resposta = await chamar('/auth/login', { method: 'POST', body: { email, senha } });
    assert.equal(resposta.status, 200);
    return resposta.headers.get('set-cookie').split(';')[0];
  }

  const diretoria = await entrar('diretoria@bateria.example', 'DiretoriaDemo!2026');
  const membro = await entrar('integrante@bateria.example', 'IntegranteDemo!2026');
  const registrar = (presente, cookie = diretoria, path = destino) =>
    chamar(path, { method: 'PUT', cookie, body: { presente } });

  assert.equal((await chamar(lista)).status, 401);
  assert.equal((await chamar(lista, { cookie: membro })).status, 403);
  assert.equal((await registrar(true, membro)).status, 403);
  assert.equal((await registrar('false')).dados.error.code, 'DADOS_INVALIDOS');
  assert.equal((await registrar(true, diretoria, `${lista}/${diretor.id}`)).dados.error.code, 'INTEGRANTE_NAO_ENCONTRADO');
  assert.deepEqual((await chamar(lista, { cookie: diretoria })).dados, {
    presencas: [{ integranteId: integrante.id, nome: integrante.nome, presente: null, registradoEm: null }],
  });

  const marcacoes = await Promise.all([registrar(true), registrar(true)]);
  assert.deepEqual(marcacoes.map(r => r.status), [200, 200]);
  assert.deepEqual(marcacoes[0].dados, marcacoes[1].dados);
  assert.equal((await query('SELECT * FROM presencas')).length, 1);

  const correcao = await registrar(false);
  assert.equal(correcao.status, 200);
  assert.equal(correcao.dados.presenca.presente, false);
  assert.deepEqual((await registrar(false)).dados, correcao.dados);
  await query("UPDATE ensaios SET situacao = 'CANCELADO' WHERE id = $1", [ensaio.id]);
  assert.deepEqual((await chamar(lista, { cookie: diretoria })).dados, { presencas: [correcao.dados.presenca] });
  assert.equal((await registrar(true)).dados.error.code, 'ENSAIO_CANCELADO');
  assert.deepEqual(await query('SELECT * FROM confirmacoes'), confirmacao);
});
