import { Router } from 'express';
import { PresencaController } from '../controllers/PresencaController.js';
import { exigirAutenticacao, exigirDiretoria, exigirJsonMesmaOrigem } from '../middlewares/autenticacao.js';

export function createPresencasRouter({ authService, presencaService }) {
  const router = Router();
  const controller = new PresencaController(presencaService);
  const autenticar = exigirAutenticacao(authService);

  router.get('/:ensaioId/presencas', autenticar, exigirDiretoria,
    (req, res) => controller.listar(req, res));
  router.put('/:ensaioId/presencas/:integranteId', autenticar, exigirDiretoria, exigirJsonMesmaOrigem,
    (req, res) => controller.registrar(req, res));

  return router;
}
