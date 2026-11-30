import { HttpError } from '../services/http.js';

const validId = value => Number.isInteger(value) && value > 0 && value <= 2147483647;
const validDate = value => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().replace('.000Z', 'Z') === value.replace('.000Z', 'Z');

export function validateMotivo(value) {
  const motivo = typeof value === 'string' ? value.trim() : '';
  const error = !/\P{White_Space}/u.test(motivo) || motivo.includes('\0') || [...motivo].length > 500
    ? 'Informe um motivo de 1 a 500 caracteres.' : '';
  return { body: { motivo }, error };
}

export function readManutencao(value, instrumentoId) {
  if (!validId(instrumentoId) || !validId(value?.id) || value.instrumentoId !== instrumentoId
    || typeof value.motivo !== 'string' || validateMotivo(value.motivo).error
    || !validDate(value.abertaEm)
    || !(value.situacao === 'ABERTA' && value.encerradaEm === null
      || value.situacao === 'ENCERRADA' && validDate(value.encerradaEm)
      && Date.parse(value.encerradaEm) >= Date.parse(value.abertaEm))) throw new Error('Manutenção inválida.');
  const { id, motivo, abertaEm, encerradaEm, situacao } = value;
  return { id, instrumentoId, motivo, abertaEm, encerradaEm, situacao };
}

export function readManutencoes(data, instrumentoId) {
  if (!Array.isArray(data?.manutencoes)) throw new Error('Histórico inválido.');
  const items = data.manutencoes.map(item => readManutencao(item, instrumentoId));
  if (new Set(items.map(item => item.id)).size !== items.length || items.filter(item => item.situacao === 'ABERTA').length > 1) throw new Error('Histórico inválido.');
  return items.sort((a, b) => Date.parse(b.abertaEm) - Date.parse(a.abertaEm) || b.id - a.id);
}

const formatter = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
export const displayManutencaoDate = value => formatter.format(new Date(value));

export function manutencaoError(error, saving = false) {
  if (error instanceof HttpError) {
    const code = error.data?.error?.code;
    if (error.status === 401) return 'Sua sessão expirou. Entre novamente para continuar.';
    if (code === 'ORIGEM_INVALIDA') return 'O servidor recusou a origem do acesso. Abra o sistema pelo endereço configurado.';
    if (error.status === 403) return 'Você não tem permissão para administrar manutenções. Seu perfil foi consultado novamente.';
    if (code === 'INSTRUMENTO_NAO_ENCONTRADO') return 'A unidade não foi encontrada. Confira as consultas atualizadas.';
    if (code === 'MANUTENCAO_NAO_ENCONTRADA') return 'A manutenção não foi encontrada para esta unidade. Confira o histórico atualizado.';
    if (error.status === 409) return 'A unidade ficou indisponível para esta operação. Confira a situação e o histórico atualizados.';
    if (error.status === 400) return 'Confira o motivo e os registros selecionados. A operação foi recusada.';
    if (error.status === 415) return 'O servidor não aceitou o formato da solicitação. Recarregue a página e tente novamente.';
  }
  return saving ? 'Não foi possível confirmar a operação. Confira as consultas atualizadas antes de tentar novamente.'
    : 'Não foi possível consultar a unidade e suas manutenções. Verifique sua conexão e tente novamente.';
}
