import { HttpError } from '../services/http.js';

const validId = value => Number.isInteger(value) && value > 0 && value <= 2147483647;
const validInstant = value => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().replace('.000Z', 'Z') === value.replace('.000Z', 'Z');

export function readPresenca(value, marked = false) {
  if (!validId(value?.integranteId) || typeof value.nome !== 'string' || !value.nome.trim() || value.nome.includes('\0')
    || !(typeof value.presente === 'boolean' && validInstant(value.registradoEm)
      || !marked && value.presente === null && value.registradoEm === null)) throw new Error('Presença inválida.');
  const { integranteId, nome, presente, registradoEm } = value;
  return { integranteId, nome, presente, registradoEm };
}

export function readPresencas(data) {
  if (!Array.isArray(data?.presencas)) throw new Error('Lista de presença inválida.');
  const items = data.presencas.map(item => readPresenca(item));
  if (new Set(items.map(item => item.integranteId)).size !== items.length) throw new Error('Lista de presença inválida.');
  return items.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.integranteId - b.integranteId);
}

export function validatePresenca(value) {
  return value === 'true' || value === 'false'
    ? { body: { presente: value === 'true' }, error: '' }
    : { body: null, error: 'Selecione Presente ou Ausente antes de salvar.' };
}

export const presencaLabel = value => value === null ? 'Sem marcação' : value ? 'Presente' : 'Ausente';

const dateFormatter = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
export const displayPresencaDate = value => dateFormatter.format(new Date(value));

export function presencaError(error, saving = false) {
  if (error instanceof HttpError) {
    const code = error.data?.error?.code;
    if (error.status === 401) return 'Sua sessão expirou. Entre novamente para continuar.';
    if (code === 'ORIGEM_INVALIDA') return 'O servidor recusou a origem do acesso. Abra o sistema pelo endereço configurado.';
    if (error.status === 403) return 'Você não tem permissão para registrar ou consultar presenças. Seu perfil foi consultado novamente.';
    if (code === 'ENSAIO_NAO_ENCONTRADO') return 'Este ensaio não foi encontrado. Atualize a agenda antes de continuar.';
    if (code === 'INTEGRANTE_NAO_ENCONTRADO') return 'Este integrante não está mais disponível. Atualize a lista de presença.';
    if (code === 'ENSAIO_CANCELADO') return 'Este ensaio foi cancelado. A lista permanece disponível para consulta, sem novas marcações.';
    if (error.status === 400) return 'A marcação foi recusada. Atualize a lista e selecione Presente ou Ausente.';
    if (error.status === 409) return 'A marcação entrou em conflito com uma alteração recente. Atualize a lista antes de continuar.';
    if (error.status === 415) return 'O servidor não aceitou o formato da marcação. Recarregue a página e tente novamente.';
    if (error.status === 404) return 'O serviço de presença não está disponível. Tente atualizar a lista mais tarde.';
  }
  return saving ? 'Não foi possível confirmar a marcação. Atualize a lista de presença antes de tentar novamente.'
    : 'Não foi possível carregar a lista de presença. Verifique sua conexão e tente novamente.';
}
