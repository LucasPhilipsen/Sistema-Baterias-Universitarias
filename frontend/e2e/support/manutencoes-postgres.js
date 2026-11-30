// Exclusivo dos testes: serviços e repositórios reais em banco vazio descartável.
import { readFile } from 'node:fs/promises';
import { createApp } from '../../../backend/src/app.js';
import { dbPool } from '../../../backend/src/config/database.js';
import { authService } from '../../../backend/src/config/autenticacao.js';
import { env } from '../../../backend/src/config/env.js';

export async function postgresManutencoes() {
  if (process.env.NODE_ENV !== 'test' || !/^bateria_frontend_manutencoes_test_[a-z0-9_]+$/.test(env.db.database)) {
    throw new Error('Use NODE_ENV=test e banco vazio bateria_frontend_manutencoes_test_*.');
  }
  try {
    if ((await dbPool.query("SELECT 1 FROM pg_tables WHERE schemaname = 'public'")).rowCount) throw new Error('Use outro banco vazio para repetir os testes.');
    for (const file of [
      '001-criar-usuarios.sql', '002-criar-sessoes.sql', '003-criar-ensaios.sql', '004-criar-instrumentos.sql',
      '005-criar-confirmacoes.sql', '006-criar-emprestimos.sql', '007-criar-presencas.sql', '008-criar-manutencoes.sql',
      'seeds/001-usuarios-desenvolvimento.sql',
    ]) await dbPool.query(await readFile(new URL(`../../../database/${file}`, import.meta.url), 'utf8'));
    await dbPool.query('ALTER SEQUENCE tipos_instrumentos_id_seq RESTART WITH 73');
    await dbPool.query('ALTER SEQUENCE instrumentos_id_seq RESTART WITH 821');
    await dbPool.query('ALTER SEQUENCE manutencoes_id_seq RESTART WITH 9401');
    return { app: createApp({ limiteTentativas: 1000 }), authService, close: () => dbPool.end() };
  } catch (error) { await dbPool.end(); throw error; }
}
