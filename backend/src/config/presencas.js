import { dbPool } from './database.js';
import { PresencaRepository } from '../repositories/PresencaRepository.js';
import { PresencaService } from '../services/PresencaService.js';

export const presencaService = new PresencaService({
  presencas: new PresencaRepository(dbPool),
});
