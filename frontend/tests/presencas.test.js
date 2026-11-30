import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpError } from '../src/services/http.js';
import { displayPresencaDate, presencaError, presencaLabel, readPresenca, readPresencas, validatePresenca } from '../src/pages/presencas.js';

const unmarked = { integranteId: 503, nome: 'Ana', presente: null, registradoEm: null };
const absent = { integranteId: 917, nome: 'Bruno', presente: false, registradoEm: '2026-11-27T01:30:00.000Z' };

test('leitura distingue ausência de falta de marcação e guarda apenas os campos públicos', () => {
  assert.deepEqual(readPresenca({ ...unmarked, senhaHash: 'segredo', email: 'privado', confirmado: true }), unmarked);
  assert.deepEqual(readPresenca(absent, true), absent);
  assert.equal(presencaLabel(false), 'Ausente');
  assert.equal(presencaLabel(true), 'Presente');
  assert.equal(presencaLabel(null), 'Sem marcação');
  assert.throws(() => readPresenca(unmarked, true));
});

test('lista exige identificação única, estado coerente e ordena por nome e ID', () => {
  assert.deepEqual(readPresencas({ presencas: [] }), []);
  assert.deepEqual(readPresencas({ presencas: [absent, { ...unmarked, integranteId: 800 }, unmarked] }).map(item => item.integranteId), [503, 800, 917]);
  for (const data of [{}, { presencas: null }, { presencas: [unmarked, unmarked] }]) assert.throws(() => readPresencas(data));
  for (const changes of [
    { integranteId: '503' }, { integranteId: 0 }, { integranteId: 2147483648 }, { nome: '' }, { nome: 'Ana\0' },
    { presente: false }, { presente: 'false' }, { registradoEm: absent.registradoEm },
    { presente: true, registradoEm: '2026-02-30T12:00:00Z' },
    { presente: true, registradoEm: '2026-11-27T12:00:00-03:00' },
  ]) assert.throws(() => readPresenca({ ...unmarked, ...changes }));
});

test('gravação envia somente presente como booleano, incluindo false sem coerção', () => {
  assert.deepEqual(validatePresenca('true'), { body: { presente: true }, error: '' });
  assert.deepEqual(validatePresenca('false'), { body: { presente: false }, error: '' });
  for (const value of ['', null, undefined, 'null', '1', '0', false, true]) {
    assert.equal(validatePresenca(value).body, null);
    assert.match(validatePresenca(value).error, /Presente ou Ausente/);
  }
});

test('datas de marcação usam São Paulo, inclusive ao cruzar a meia-noite UTC', () => {
  assert.match(displayPresencaDate(absent.registradoEm), /26\/11\/2026.*22:30/);
});

test('falhas orientam nova consulta e não mostram detalhes brutos da API', () => {
  for (const [status, code, text] of [
    [400, 'DADOS_INVALIDOS', 'selecione Presente ou Ausente'],
    [401, 'SESSAO_INVALIDA', 'sessão expirou'],
    [403, 'ACESSO_NEGADO', 'não tem permissão'], [403, 'ORIGEM_INVALIDA', 'origem'],
    [404, 'ENSAIO_NAO_ENCONTRADO', 'Atualize a agenda'],
    [404, 'INTEGRANTE_NAO_ENCONTRADO', 'Atualize a lista'],
    [409, 'ENSAIO_CANCELADO', 'cancelado'], [409, 'CONFLITO', 'conflito'],
    [415, 'JSON_OBRIGATORIO', 'formato'], [500, 'ERRO_INTERNO', 'confirmar a marcação'],
  ]) {
    const message = presencaError(new HttpError('SQL privado', status, { error: { code, message: 'SQL privado' } }), true);
    assert.ok(message.includes(text), message); assert.ok(!message.includes('SQL privado'));
  }
  assert.match(presencaError(new Error()), /carregar a lista/);
  assert.match(presencaError(new Error(), true), /Atualize a lista de presença/);
});
