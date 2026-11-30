import { Manutencao } from '../entities/Manutencao.js';
import { criarComDados, lerCorpo, lerFiltros, lerIdUrl } from '../validacao/entrada.js';

export class ManutencaoService {
  constructor(manutencoes) {
    this.manutencoes = manutencoes;
  }

  async listar(instrumentoIdUrl, query) {
    const instrumentoId = lerIdUrl(instrumentoIdUrl);
    lerFiltros(query);
    return this.manutencoes.listarPorInstrumento(instrumentoId);
  }

  async abrir(instrumentoIdUrl, corpo, query) {
    const instrumentoId = lerIdUrl(instrumentoIdUrl);
    lerFiltros(query);
    const { motivo } = lerCorpo(corpo, ['motivo']);
    const normalizado = criarComDados(() => Manutencao.normalizarMotivo(motivo));
    return this.manutencoes.abrir(instrumentoId, normalizado);
  }

  async encerrar(instrumentoIdUrl, manutencaoIdUrl, corpo, query) {
    const instrumentoId = lerIdUrl(instrumentoIdUrl);
    const manutencaoId = lerIdUrl(manutencaoIdUrl);
    lerFiltros(query);
    lerCorpo(corpo, []);
    return this.manutencoes.encerrar(instrumentoId, manutencaoId);
  }
}
