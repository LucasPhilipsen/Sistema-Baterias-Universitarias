// Falhas explicitamente simuladas: complementam a integração PostgreSQL da outra suíte.
import { test, expect } from '@playwright/test';
import { loginInstrumentos } from './support/login-instrumentos.js';

const unit = { id: 821, tipoInstrumentoId: 73, identificacao: 'FX-821', situacao: 'DISPONIVEL', observacoes: null };
const second = { ...unit, id: 1037, identificacao: 'FX-1037' };
const record = { id: 9401, instrumentoId: unit.id, motivo: 'Trocar pele', abertaEm: '2026-11-27T01:30:00.000Z', encerradaEm: null, situacao: 'ABERTA' };
const historyRoute = /\/api\/instrumentos\/\d+\/manutencoes(?:\/\d+\/encerramento)?$/;
const panelFor = page => page.getByRole('region', { name: /^Manutenções de / });
const cardFor = (page, name = unit.identificacao) => page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });

async function setup(page, situation = 'DISPONIVEL', records = []) {
  const state = { units: [ { ...unit, situacao: situation }, second ], records, reads: [], writes: [] };
  await page.route('**/api/tipos-instrumentos', route => route.fulfill({ json: { tiposInstrumentos: [{ id: 73, nome: 'Caixa de teste' }] } }));
  await page.route(/\/api\/instrumentos(?:\?.*)?$/, route => {
    const status = new URL(route.request().url()).searchParams.get('situacao');
    return route.fulfill({ json: { instrumentos: state.units.filter(item => !status || item.situacao === status) } });
  });
  await page.route('**/api/estoque', route => route.fulfill({ json: { estoque: [{ tipoInstrumentoId: 73, nome: 'Caixa de teste', total: 2,
    disponiveis: state.units.filter(item => item.situacao === 'DISPONIVEL').length,
    emprestados: state.units.filter(item => item.situacao === 'EMPRESTADO').length,
    emManutencao: state.units.filter(item => item.situacao === 'EM_MANUTENCAO').length }] } }));
  await page.route(/\/api\/instrumentos\/\d+$/, route => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[3]);
    state.reads.push(`unidade-${id}`);
    return route.fulfill({ json: { instrumento: state.units.find(item => item.id === id) } });
  });
  await page.route(historyRoute, route => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[3]);
    if (route.request().method() === 'GET') { state.reads.push(`historico-${id}`); return route.fulfill({ json: { manutencoes: state.records.filter(item => item.instrumentoId === id) } }); }
    state.writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 500, json: { error: { code: 'ERRO_INTERNO' } } });
  });
  await loginInstrumentos(page);
  return state;
}

async function open(page, name = unit.identificacao) {
  await cardFor(page, name).getByRole('button', { name: `Manutenções de ${name}`, exact: true }).click();
  await expect(panelFor(page)).toBeVisible();
}

test('carregamento, vazio, falha e resposta inconsistente permitem nova consulta', async ({ page }) => {
  await setup(page);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(historyRoute, async route => { await gate; await route.fulfill({ json: { manutencoes: [] } }); });
  await open(page);
  await expect(panelFor(page).getByText('Carregando unidade e histórico de manutenção…')).toBeVisible();
  release();
  await expect(panelFor(page).getByText('Nenhuma manutenção registrada para esta unidade.')).toBeVisible();
  await page.route(historyRoute, route => route.abort());
  await panelFor(page).getByRole('button', { name: 'Atualizar manutenções', exact: true }).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível consultar');
  await page.route(historyRoute, route => route.fulfill({ json: { manutencoes: [{ ...record, instrumentoId: second.id }] } }));
  await panelFor(page).getByRole('button', { name: 'Atualizar manutenções', exact: true }).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível consultar');
  await expect(panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true })).toHaveCount(0);
  await page.route(historyRoute, route => route.fulfill({ json: { manutencoes: [] } }));
  await panelFor(page).getByRole('button', { name: 'Atualizar manutenções', exact: true }).click();
  await expect(panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true })).toBeEnabled();
});

test('envio único bloqueia filtros, edições e troca de unidade até a confirmação', async ({ page }) => {
  const state = await setup(page); await open(page);
  const field = panelFor(page).getByLabel('Motivo (obrigatório)');
  await field.fill('Motivo preservado');
  let writes = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(historyRoute, async route => {
    if (route.request().method() === 'GET') return route.fallback();
    writes++; await gate; return route.abort();
  });
  await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
  await expect(panelFor(page).getByRole('button', { name: 'Abrindo manutenção…', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Filtrar por situação', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: `Editar unidade ${unit.identificacao}`, exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: `Manutenções de ${second.identificacao}`, exact: true })).toBeDisabled();
  await expect(panelFor(page).getByRole('button', { name: 'Fechar manutenções', exact: true })).toBeDisabled();
  expect(writes).toBe(1);
  release();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível confirmar');
  await expect(field).toHaveValue('Motivo preservado');
  await expect(panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true })).toBeEnabled();
  expect(state.reads.filter(item => item === 'unidade-821').length).toBeGreaterThan(1);
  await expect(panelFor(page).getByText('Manutenção aberta com sucesso.', { exact: true })).toHaveCount(0);
});

test('confirmação para outra unidade não anuncia abertura nem encerra o formulário', async ({ page }) => {
  await setup(page); await open(page);
  await panelFor(page).getByLabel('Motivo (obrigatório)').fill(record.motivo);
  await page.route(historyRoute, route => route.request().method() === 'GET' ? route.fallback()
    : route.fulfill({ status: 201, json: { manutencao: { ...record, instrumentoId: second.id } } }));
  await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível confirmar');
  await expect(panelFor(page).getByLabel('Motivo (obrigatório)')).toHaveValue(record.motivo);
  await expect(panelFor(page).getByText('Manutenção aberta com sucesso.', { exact: true })).toHaveCount(0);
});

test('motivo valida Unicode e limite antes de enviar, sem cortar caracteres', async ({ page }) => {
  const state = await setup(page); await open(page);
  const field = panelFor(page).getByLabel('Motivo (obrigatório)');
  await field.fill('\u0085\u2007');
  await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.fill('🥁'.repeat(501));
  await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
  await expect(field).toBeFocused(); expect(state.writes).toHaveLength(0);
  await field.fill('🥁'.repeat(500));
  await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível confirmar');
  expect(state.writes).toEqual([{ motivo: '🥁'.repeat(500) }]);
});

test('histórico com motivo longo mostra apenas campos públicos e cabe em 320px', async ({ page }, testInfo) => {
  const closed = { ...record, motivo: 'Pele'.repeat(125), encerradaEm: '2026-11-30T14:00:00.000Z', situacao: 'ENCERRADA', senhaHash: 'hash-privado', token: 'token-privado' };
  await setup(page, 'DISPONIVEL', [closed]); await open(page);
  await expect(panelFor(page).getByText(closed.motivo, { exact: true })).toBeVisible();
  await expect(panelFor(page)).not.toContainText('hash-privado'); await expect(panelFor(page)).not.toContainText('token-privado');
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('manutencao-motivo-longo-320.png'), fullPage: true });
});

test('unidade removida durante abertura mostra erro e bloqueia ações até nova consulta', async ({ page }) => {
  await setup(page); await open(page);
  await panelFor(page).getByLabel('Motivo (obrigatório)').fill('Pele nova');
  await page.route(historyRoute, route => route.fulfill({ status: 404, json: { error: { code: 'INSTRUMENTO_NAO_ENCONTRADO', message: 'SQL privado' } } }));
  await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
  await expect(panelFor(page).getByRole('alert').first()).toContainText('unidade não foi encontrada');
  await expect(panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true })).toHaveCount(0);
  await expect(panelFor(page)).not.toContainText('SQL privado');
  await expect(panelFor(page).getByRole('button', { name: 'Atualizar manutenções', exact: true })).toBeEnabled();
});

test('resposta antiga não troca o histórico da segunda unidade selecionada', async ({ page }) => {
  await setup(page);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(`**/api/instrumentos/${unit.id}/manutencoes`, async route => { await gate; return route.fulfill({ json: { manutencoes: [record] } }); });
  await open(page);
  await expect(panelFor(page).getByText('Carregando unidade e histórico de manutenção…')).toBeVisible();
  await open(page, second.identificacao);
  await expect(panelFor(page).getByRole('heading', { name: `Manutenções de ${second.identificacao}`, exact: true })).toBeVisible();
  release();
  await expect(panelFor(page).getByText('Nenhuma manutenção registrada para esta unidade.')).toBeVisible();
  await expect(panelFor(page)).not.toContainText(record.motivo);
});

test('encerramento sem confirmação válida preserva estado e busca histórico novamente', async ({ page }) => {
  await setup(page, 'EM_MANUTENCAO', [record]); await open(page);
  await panelFor(page).getByRole('button', { name: 'Encerrar manutenção', exact: true }).click();
  await page.route(historyRoute, route => route.request().method() === 'GET' ? route.fallback()
    : route.fulfill({ json: { manutencao: { ...record, situacao: 'ENCERRADA', encerradaEm: '2026-11-30T14:00:00Z', motivo: 'Motivo de outro registro' } } }));
  await panelFor(page).getByRole('button', { name: 'Confirmar encerramento', exact: true }).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível confirmar');
  await expect(panelFor(page).getByText('Aberta', { exact: true })).toBeVisible();
  await expect(panelFor(page).getByRole('button', { name: 'Encerrar manutenção', exact: true })).toBeEnabled();
  await expect(panelFor(page).getByText('Manutenção encerrada com sucesso.', { exact: true })).toHaveCount(0);
});
