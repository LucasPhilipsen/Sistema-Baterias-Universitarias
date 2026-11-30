import { Presenca } from '../entities/Presenca.js';

function mapear(integrante, marcacao) {
  return new Presenca({
    integranteId: integrante.id,
    nome: integrante.nome,
    presente: marcacao?.presente ?? null,
    registradoEm: marcacao?.registrado_em ?? null,
  });
}

export class PresencaRepository {
  constructor(banco) {
    this.banco = banco;
  }

  async listar(ensaioId) {
    const { rows } = await this.banco.query(
      `SELECT u.id, u.nome, p.presente, p.registrado_em
       FROM ensaios e
       LEFT JOIN usuarios u ON u.perfil = 'INTEGRANTE'
       LEFT JOIN presencas p ON p.ensaio_id = e.id AND p.usuario_id = u.id
       WHERE e.id = $1
       ORDER BY u.nome, u.id`,
      [ensaioId],
    );
    if (rows.length === 0) return { status: 'ENSAIO_NAO_ENCONTRADO' };
    const presencas = rows[0].id === null ? [] : rows.map(row => mapear(row, row));
    return { presencas };
  }

  async registrar(ensaioId, integranteId, presente) {
    const conexao = await this.banco.connect();
    try {
      await conexao.query('BEGIN');
      const { rows: [ensaio] } = await conexao.query(
        'SELECT situacao FROM ensaios WHERE id = $1 FOR SHARE', [ensaioId],
      );
      if (!ensaio || ensaio.situacao === 'CANCELADO') {
        await conexao.query('ROLLBACK');
        return { status: ensaio ? 'ENSAIO_CANCELADO' : 'ENSAIO_NAO_ENCONTRADO' };
      }

      const { rows: [integrante] } = await conexao.query(
        "SELECT id, nome FROM usuarios WHERE id = $1 AND perfil = 'INTEGRANTE' FOR SHARE",
        [integranteId],
      );
      if (!integrante) {
        await conexao.query('ROLLBACK');
        return { status: 'INTEGRANTE_NAO_ENCONTRADO' };
      }

      const parametros = [ensaioId, integranteId];
      const { rows } = await conexao.query(
        `INSERT INTO presencas (ensaio_id, usuario_id, presente)
         VALUES ($1, $2, $3)
         ON CONFLICT (ensaio_id, usuario_id) DO UPDATE
           SET presente = EXCLUDED.presente, registrado_em = clock_timestamp()
           WHERE presencas.presente <> EXCLUDED.presente
         RETURNING presente, registrado_em`,
        [...parametros, presente],
      );
      // O conflito mantém a linha bloqueada mesmo quando a marcação já tem o valor pedido.
      const marcacao = rows[0] ?? (await conexao.query(
        'SELECT presente, registrado_em FROM presencas WHERE ensaio_id = $1 AND usuario_id = $2',
        parametros,
      )).rows[0];

      const presenca = mapear(integrante, marcacao);
      await conexao.query('COMMIT');
      return { presenca };
    } catch (erro) {
      await conexao.query('ROLLBACK');
      throw erro;
    } finally {
      conexao.release();
    }
  }
}
