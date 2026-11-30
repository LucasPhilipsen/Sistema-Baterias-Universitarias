export class Presenca {
  constructor({ integranteId, nome, presente, registradoEm }) {
    this.integranteId = integranteId;
    this.nome = nome;
    this.presente = presente;
    this.registradoEm = registradoEm === null ? null : new Date(registradoEm).toISOString();
  }
}
