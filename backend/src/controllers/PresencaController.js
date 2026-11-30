import { dadosInvalidos, lerCorpo, lerFiltros, lerIdUrl } from '../validacao/entrada.js';

export class PresencaController {
  constructor(servico) {
    this.servico = servico;
  }

  async listar(req, res) {
    lerFiltros(req.query);
    const ensaioId = lerIdUrl(req.params.ensaioId);
    const presencas = await this.servico.listar(ensaioId);
    res.status(200).json({ presencas });
  }

  async registrar(req, res) {
    lerFiltros(req.query);
    const ensaioId = lerIdUrl(req.params.ensaioId);
    const integranteId = lerIdUrl(req.params.integranteId);
    const { presente } = lerCorpo(req.body, ['presente']);
    if (typeof presente !== 'boolean') throw dadosInvalidos('O campo presente deve ser booleano.');

    const presenca = await this.servico.registrar(ensaioId, integranteId, presente);
    res.status(200).json({ presenca });
  }
}
