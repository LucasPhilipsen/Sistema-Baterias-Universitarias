// SCRUM-55: os endpoints de presença são explicitamente simulados pelo contrato
// SCRUM-53. A API SCRUM-54 e a persistência PostgreSQL são uma conferência separada.
import { test, expect } from '@playwright/test';
import { cardFor, exampleEnsaio, cancelledEnsaio, loginParticipacoes, mockParticipacoes } from './support/participacoes-fixtures.js';

const ana = { integranteId: 503, nome: 'Ana de Teste', presente: null, registradoEm: null };
const bruno = { integranteId: 917, nome: 'Bruno de Teste', presente: false, registradoEm: '2026-11-27T01:30:00.000Z' };
const caio = { integranteId: 2081, nome: 'Caio de Teste', presente: true, registradoEm: '2026-11-27T22:15:00.000Z' };
const presenceRoute = /\/api\/ensaios\/\d+\/presencas(?:\/\d+)?(?:\?.*)?$/;
const panelFor = page => page.getByRole('region', { name: 'Lista de presença', exact: true });
const rowFor = (page, name = ana.nome) => panelFor(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });
const selectFor = (page, name = ana.nome) => rowFor(page, name).getByLabel(`Comparecimento de ${name}`, { exact: true });
const saveFor = (page, name = ana.nome) => rowFor(page, name).getByRole('button', { name: `Salvar presença de ${name}`, exact: true });

async function fixture(page) {
  const participations = await mockParticipacoes(page);
  const state = { participations, rows: new Map([
    [exampleEnsaio.id, structuredClone([ana, bruno, caio])], [cancelledEnsaio.id, structuredClone([caio, bruno, ana])],
  ]), reads: [], writes: [], otherWrites: [] };
  page.on('request', request => {
    if (/\/minha-participacao$/.test(request.url()) && request.method() !== 'GET') state.otherWrites.push(request.url());
  });
  await page.route(presenceRoute, route => {
    const request = route.request();
    const url = new URL(request.url());
    expect(url.search).toBe('');
    const parts = url.pathname.split('/');
    const ensaioId = Number(parts[3]);
    if (request.method() === 'GET') {
      state.reads.push(ensaioId);
      return route.fulfill({ json: { presencas: state.rows.get(ensaioId) ?? [] } });
    }
    const integranteId = Number(parts[5]);
    const body = request.postDataJSON();
    expect(Object.keys(body)).toEqual(['presente']); expect(typeof body.presente).toBe('boolean');
    state.writes.push({ path: url.pathname, method: request.method(), body });
    const previous = state.rows.get(ensaioId).find(item => item.integranteId === integranteId);
    const saved = { ...previous, presente: body.presente,
      registradoEm: previous.presente === body.presente ? previous.registradoEm : `2026-11-30T14:00:${String(state.writes.length).padStart(2, '0')}.000Z` };
    state.rows.set(ensaioId, state.rows.get(ensaioId).map(item => item.integranteId === integranteId ? saved : item));
    return route.fulfill({ json: { presenca: saved } });
  });
  return state;
}

async function openList(page, ensaio = exampleEnsaio) {
  await cardFor(page, ensaio.local).getByRole('button', { name: `Consultar presença em ${ensaio.local}`, exact: true }).click();
  await expect(panelFor(page)).toBeVisible();
}

test('diretoria registra, corrige, repete e consulta após recarga sem alterar a participação', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const state = await fixture(page);
  const originalParticipation = structuredClone([...state.participations]);
  await loginParticipacoes(page, 'diretoria');
  expect(state.reads).toEqual([]);
  await openList(page);
  await expect(panelFor(page).getByRole('heading', { name: 'Lista de presença', exact: true })).toBeFocused();
  await expect(rowFor(page).getByRole('status')).toHaveText('Sem marcação');
  await expect(rowFor(page, bruno.nome).getByRole('status')).toHaveText('Ausente');
  await expect(rowFor(page, caio.nome).getByRole('status')).toHaveText('Presente');
  await saveFor(page).click();
  await expect(selectFor(page)).toBeFocused(); await expect(selectFor(page)).toHaveAttribute('aria-invalid', 'true');
  expect(state.writes).toHaveLength(0);
  await selectFor(page).selectOption('true');
  await expect(rowFor(page).getByRole('status')).toHaveText('Sem marcação');
  await saveFor(page).focus(); await page.keyboard.press('Enter');
  await expect(panelFor(page).getByText(`Marcação de ${ana.nome} salva: Presente.`, { exact: true })).toBeVisible();
  await expect(rowFor(page).getByRole('status')).toHaveText('Presente');
  const firstInstant = await rowFor(page).locator('time').getAttribute('datetime');
  expect(state.writes[0]).toEqual({ path: `/api/ensaios/${exampleEnsaio.id}/presencas/${ana.integranteId}`, method: 'PUT', body: { presente: true } });
  await saveFor(page).click();
  await expect.poll(() => state.writes.length).toBe(2);
  await expect(rowFor(page).locator('time')).toHaveAttribute('datetime', firstInstant);
  await expect(saveFor(page)).toBeEnabled();
  await selectFor(page).selectOption('false'); await saveFor(page).click();
  await expect(panelFor(page).getByText(`Marcação de ${ana.nome} salva: Ausente.`, { exact: true })).toBeVisible();
  expect(state.writes[2].body).toEqual({ presente: false });
  await expect(rowFor(page).getByRole('status')).toHaveText('Ausente');
  expect(state.otherWrites).toEqual([]); expect([...state.participations]).toEqual(originalParticipation);
  await page.reload(); await openList(page);
  await expect(selectFor(page)).toHaveValue('false');
  await expect(rowFor(page).getByRole('status')).toHaveText('Ausente');
  await page.screenshot({ path: testInfo.outputPath('presencas-agenda.png'), fullPage: true });
  await panelFor(page).getByRole('button', { name: 'Fechar lista de presença', exact: true }).click();
  await expect(cardFor(page).getByRole('button', { name: `Consultar presença em ${exampleEnsaio.local}` })).toBeFocused();
});

test('cancelado permite consultar as três situações e não oferece gravações', async ({ page }) => {
  const state = await fixture(page); await loginParticipacoes(page, 'diretoria'); await openList(page, cancelledEnsaio);
  await expect(panelFor(page).getByText('Sem marcação', { exact: true })).toBeVisible();
  await expect(panelFor(page).getByText('Ausente', { exact: true })).toBeVisible();
  await expect(panelFor(page).getByText('Presente', { exact: true })).toBeVisible();
  await expect(panelFor(page).getByText(/Ensaio cancelado/)).toBeVisible();
  await expect(panelFor(page).locator('form, select')).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test('integrante mantém a agenda e a própria participação sem consultar presença nem oferecer alterações', async ({ page }) => {
  const state = await fixture(page); await loginParticipacoes(page);
  await expect(cardFor(page).getByRole('heading', { name: 'Minha participação', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Consultar presença em/ })).toHaveCount(0);
  await expect(panelFor(page)).toHaveCount(0);
  expect(state.reads).toEqual([]); expect(state.writes).toEqual([]);
});

test('carregamento, vazio, falha e resposta malformada podem ser consultados novamente sem expor extras', async ({ page }) => {
  await fixture(page);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(presenceRoute, async route => { await gate; await route.fulfill({ json: { presencas: [] } }); });
  await loginParticipacoes(page, 'diretoria'); await openList(page);
  await expect(panelFor(page).getByText('Carregando lista de presença…', { exact: true })).toBeVisible();
  release();
  await expect(panelFor(page).getByText('Nenhum integrante cadastrado para registrar presença.')).toBeVisible();
  await page.route(presenceRoute, route => route.abort());
  await panelFor(page).getByRole('button', { name: 'Atualizar lista de presença', exact: true }).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível carregar');
  await page.route(presenceRoute, route => route.fulfill({ json: { presencas: [ana, ana] } }));
  await panelFor(page).getByRole('button', { name: 'Atualizar lista de presença', exact: true }).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível carregar');
  await expect(panelFor(page).locator('select')).toHaveCount(0);
  await page.route(presenceRoute, route => route.fulfill({ json: { presencas: [{ ...ana, senhaHash: 'hash-privado', token: 'token-privado' }, caio] } }));
  await panelFor(page).getByRole('button', { name: 'Atualizar lista de presença', exact: true }).click();
  await expect(rowFor(page)).toBeVisible();
  await expect(panelFor(page)).not.toContainText('hash-privado'); await expect(panelFor(page)).not.toContainText('token-privado');
  await panelFor(page).getByLabel('Buscar integrante na lista de presença').fill('não existe');
  await expect(panelFor(page).getByText('Nenhum integrante encontrado nesta busca.')).toBeVisible();
  await panelFor(page).getByLabel('Buscar integrante na lista de presença').fill('ana');
  await expect(panelFor(page).getByRole('listitem')).toHaveCount(1);
});

test('envio pendente bloqueia duplicação e agenda; falha incerta exige conferir os registros', async ({ page }) => {
  const state = await fixture(page); await loginParticipacoes(page, 'diretoria'); await openList(page);
  await selectFor(page).selectOption('true');
  let writes = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(presenceRoute, async route => {
    if (route.request().method() === 'GET') return route.fallback();
    writes++; await gate; return route.abort();
  });
  await saveFor(page).click();
  await expect(saveFor(page)).toBeDisabled(); await expect(selectFor(page, bruno.nome)).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Atualizar agenda', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Situação', { exact: true })).toBeDisabled();
  await expect(panelFor(page).getByRole('button', { name: 'Fechar lista de presença', exact: true })).toBeDisabled();
  await expect(cardFor(page).getByRole('button', { name: 'Confirmar participação', exact: true })).toBeDisabled();
  await expect(rowFor(page).getByText('Sem marcação', { exact: true })).toBeVisible();
  expect(writes).toBe(1);
  release();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível confirmar a marcação');
  await expect(saveFor(page)).toBeDisabled();
  state.rows.set(exampleEnsaio.id, [{ ...ana, presente: true, registradoEm: caio.registradoEm }, bruno, caio]);
  await panelFor(page).getByRole('button', { name: 'Atualizar lista de presença', exact: true }).click();
  await expect(selectFor(page)).toHaveValue('true'); await expect(saveFor(page)).toBeEnabled();
  await expect(panelFor(page).getByText(/Marcação de .* salva:/)).toHaveCount(0);
});

test('confirmação de outro integrante não atualiza linha nem anuncia sucesso', async ({ page }) => {
  await fixture(page); await loginParticipacoes(page, 'diretoria'); await openList(page);
  await selectFor(page).selectOption('true');
  await page.route(presenceRoute, route => route.request().method() === 'GET' ? route.fallback()
    : route.fulfill({ json: { presenca: caio } }));
  await saveFor(page).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('Não foi possível confirmar a marcação');
  await expect(rowFor(page).getByText('Sem marcação', { exact: true })).toBeVisible();
  await expect(saveFor(page)).toBeDisabled();
  await expect(panelFor(page).getByText(/Marcação de .* salva:/)).toHaveCount(0);
});

for (const [status, code, message] of [
  [400, 'DADOS_INVALIDOS', 'marcação foi recusada'], [403, 'ACESSO_NEGADO', 'não tem permissão'],
  [404, 'INTEGRANTE_NAO_ENCONTRADO', 'integrante não está mais disponível'], [415, 'JSON_OBRIGATORIO', 'formato da marcação'],
]) {
  test(`falha ${status}/${code} preserva a linha e orienta nova consulta`, async ({ page }) => {
    await fixture(page); await loginParticipacoes(page, 'diretoria'); await openList(page);
    await selectFor(page).selectOption('false');
    await page.route(presenceRoute, route => route.request().method() === 'GET' ? route.fallback()
      : route.fulfill({ status, json: { error: { code, message: 'SQL privado' } } }));
    await saveFor(page).click();
    await expect(panelFor(page).getByRole('alert')).toContainText(message);
    await expect(panelFor(page)).not.toContainText('SQL privado');
    await expect(rowFor(page).getByText('Sem marcação', { exact: true })).toBeVisible();
    await expect(saveFor(page)).toBeDisabled();
    await panelFor(page).getByRole('button', { name: 'Atualizar lista de presença', exact: true }).click();
    await expect(saveFor(page)).toBeEnabled();
  });
}

test('cancelamento concorrente bloqueia novas marcações e preserva consulta do histórico', async ({ page }) => {
  await fixture(page); await loginParticipacoes(page, 'diretoria'); await openList(page);
  await selectFor(page).selectOption('true');
  await page.route(presenceRoute, route => route.request().method() === 'GET' ? route.fallback()
    : route.fulfill({ status: 409, json: { error: { code: 'ENSAIO_CANCELADO' } } }));
  await saveFor(page).click();
  await expect(panelFor(page).getByRole('alert')).toContainText('ensaio foi cancelado');
  await expect(panelFor(page).locator('select')).toHaveCount(0);
  await panelFor(page).getByRole('button', { name: 'Atualizar lista de presença', exact: true }).click();
  await expect(rowFor(page)).toBeVisible();
  await expect(panelFor(page).locator('form')).toHaveCount(0);
  await expect(cardFor(page).getByText('Cancelado', { exact: true })).toBeVisible();
  await expect(cardFor(page).getByRole('button', { name: 'Editar ensaio em Ensaio da participação', exact: true })).toHaveCount(0);
  await panelFor(page).getByRole('button', { name: 'Fechar lista de presença', exact: true }).click();
  await openList(page);
  await expect(rowFor(page)).toBeVisible();
  await expect(panelFor(page).locator('form')).toHaveCount(0);
});

test('revogação de perfil remove lista e ações administrativas e mantém participação própria', async ({ page }) => {
  await fixture(page); await loginParticipacoes(page, 'diretoria'); await openList(page);
  await selectFor(page).selectOption('true');
  await page.route('**/api/auth/me', async route => {
    const response = await route.fetch(); const data = await response.json();
    data.usuario.perfil = 'INTEGRANTE'; await route.fulfill({ response, json: data });
  });
  await page.route(presenceRoute, route => route.request().method() === 'GET' ? route.fallback()
    : route.fulfill({ status: 403, json: { error: { code: 'ACESSO_NEGADO' } } }));
  await saveFor(page).click();
  await expect(page.getByRole('button', { name: /Consultar presença em/ })).toHaveCount(0);
  await expect(panelFor(page)).toHaveCount(0);
  await expect(cardFor(page).getByRole('heading', { name: 'Minha participação', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cadastrar ensaio', exact: true })).toHaveCount(0);
});

test('sessão expirada na consulta não conserva nomes nem ações administrativas', async ({ page }) => {
  await fixture(page); await loginParticipacoes(page, 'diretoria'); await openList(page);
  await expect(rowFor(page)).toBeVisible();
  await page.route(presenceRoute, route => route.fulfill({ status: 401, json: { error: { code: 'SESSAO_INVALIDA' } } }));
  await panelFor(page).getByRole('button', { name: 'Atualizar lista de presença', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: ana.nome, exact: true })).toHaveCount(0);
  await expect(panelFor(page)).toHaveCount(0);
});

test('consulta atrasada de outro ensaio não substitui a lista selecionada', async ({ page }) => {
  await fixture(page);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(`**/api/ensaios/${exampleEnsaio.id}/presencas`, async route => { await gate; await route.fulfill({ json: { presencas: [{ ...ana, nome: 'Resposta antiga' }] } }); });
  await loginParticipacoes(page, 'diretoria'); await openList(page);
  await expect(panelFor(page).getByText('Carregando lista de presença…', { exact: true })).toBeVisible();
  await openList(page, cancelledEnsaio);
  await expect(rowFor(page)).toBeVisible();
  release();
  await expect(panelFor(page)).not.toContainText('Resposta antiga');
  await expect(cardFor(page).getByRole('button', { name: `Consultar presença em ${exampleEnsaio.local}` })).toHaveAttribute('aria-expanded', 'false');
});

test('nomes longos, foco de teclado e formulário em 320px sem rolagem horizontal', async ({ page }, testInfo) => {
  const state = await fixture(page);
  const name = 'Integrante '.repeat(12).trim();
  state.rows.set(exampleEnsaio.id, [{ ...ana, nome: name }, bruno]);
  await loginParticipacoes(page, 'diretoria'); await openList(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await selectFor(page, name).selectOption('false'); await selectFor(page, name).focus();
  await page.keyboard.press('Tab'); await expect(saveFor(page, name)).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('presencas-320.png'), fullPage: true });
});
