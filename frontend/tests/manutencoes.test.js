import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpError } from '../src/services/http.js';
import { displayManutencaoDate, manutencaoError, readManutencao, readManutencoes, validateMotivo } from '../src/pages/manutencoes.js';

const record = { id: 9401, instrumentoId: 821, motivo: 'Trocar pele', abertaEm: '2026-11-27T01:30:00.000Z', encerradaEm: null, situacao: 'ABERTA' };

test('motivo normaliza extremidades, conta Unicode e rejeita vazio, excesso e nulo', () => {
  assert.deepEqual(validateMotivo('  Trocar pele  '), { body: { motivo: 'Trocar pele' }, error: '' });
  assert.equal(validateMotivo('🥁'.repeat(500)).error, '');
  for (const value of ['🥁'.repeat(501), '', ' \t\n', '\u0085\u2007', 'Trocar\0pele', null, 1]) assert.match(validateMotivo(value).error, /1 a 500/);
});

test('resposta exige a unidade consultada, datas coerentes e situação; descarta campos extras', () => {
  assert.deepEqual(readManutencao({ ...record, token: 'segredo' }, 821), record);
  assert.equal(readManutencao({ ...record, encerradaEm: '2026-11-30T14:00:00Z', situacao: 'ENCERRADA' }, 821).situacao, 'ENCERRADA');
  assert.throws(() => readManutencao(record, 822));
  for (const changes of [
    { id: '9401' }, { id: 0 }, { id: 2147483648 }, { motivo: '' }, { motivo: 'a'.repeat(501) },
    { abertaEm: '2026-02-30T12:00:00Z' }, { abertaEm: '2026-11-27T01:30:00-03:00' },
    { encerradaEm: '2026-11-30T14:00:00Z' }, { situacao: 'ENCERRADA' },
    { situacao: 'ENCERRADA', encerradaEm: '2026-11-26T14:00:00Z' },
  ]) assert.throws(() => readManutencao({ ...record, ...changes }, 821));
});

test('histórico rejeita IDs duplicados e mais de uma aberta, ordena data e ID decrescentes', () => {
  const closed = { ...record, id: 9402, situacao: 'ENCERRADA', encerradaEm: '2026-11-30T14:00:00Z' };
  assert.deepEqual(readManutencoes({ manutencoes: [record, closed] }, 821).map(item => item.id), [9402, 9401]);
  assert.deepEqual(readManutencoes({ manutencoes: [] }, 821), []);
  for (const data of [{}, { manutencoes: [record, record] }, { manutencoes: [record, { ...record, id: 9403 }] }]) assert.throws(() => readManutencoes(data, 821));
});

test('datas usam o fuso de São Paulo ao cruzar a meia-noite UTC', () => {
  assert.match(displayManutencaoDate(record.abertaEm), /26\/11\/2026.*22:30/);
});

test('falhas distinguem permissão, unidade, manutenção e conflito sem expor detalhes internos', () => {
  for (const [status, code, text] of [
    [401, 'SESSAO_INVALIDA', 'sessão expirou'], [403, 'ACESSO_NEGADO', 'permissão'], [403, 'ORIGEM_INVALIDA', 'origem'],
    [404, 'INSTRUMENTO_NAO_ENCONTRADO', 'unidade não foi encontrada'], [404, 'MANUTENCAO_NAO_ENCONTRADA', 'manutenção não foi encontrada'],
    [409, 'INSTRUMENTO_INDISPONIVEL', 'ficou indisponível'], [400, 'DADOS_INVALIDOS', 'Confira o motivo'], [415, 'JSON_OBRIGATORIO', 'formato'],
  ]) {
    const message = manutencaoError(new HttpError('SQL privado', status, { error: { code, message: 'SQL privado' } }), true);
    assert.ok(message.includes(text), message); assert.ok(!message.includes('SQL privado'));
  }
  assert.match(manutencaoError(new Error(), true), /consultas atualizadas/);
  assert.match(manutencaoError(new Error()), /consultar a unidade/);
});
