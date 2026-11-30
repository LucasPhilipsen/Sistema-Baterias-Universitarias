import { ErroAplicacao } from '../errors/ErroAplicacao.js';

export class PresencaService {
  constructor({ presencas }) {
    this.presencas = presencas;
  }

  async listar(ensaioId) {
    const resultado = await this.presencas.listar(ensaioId);
    if (resultado.status === 'ENSAIO_NAO_ENCONTRADO') {
      throw new ErroAplicacao(404, resultado.status, 'Ensaio não encontrado.');
    }
    return resultado.presencas;
  }

  async registrar(ensaioId, integranteId, presente) {
    const resultado = await this.presencas.registrar(ensaioId, integranteId, presente);
    switch (resultado.status) {
      case 'ENSAIO_NAO_ENCONTRADO':
        throw new ErroAplicacao(404, resultado.status, 'Ensaio não encontrado.');
      case 'INTEGRANTE_NAO_ENCONTRADO':
        throw new ErroAplicacao(404, resultado.status, 'Integrante não encontrado.');
      case 'ENSAIO_CANCELADO':
        throw new ErroAplicacao(409, resultado.status, 'Não é possível registrar presença em um ensaio cancelado.');
      default:
        return resultado.presenca;
    }
  }
}
