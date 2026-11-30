// Integração opt-in: nenhuma resposta HTTP é fabricada; banco descartável real.
import { test, expect } from '@playwright/test';
import { loginInstrumentos } from './support/login-instrumentos.js';
import { postgresTestPool } from './support/postgres-pool.js';

test.skip(process.env.MANUTENCOES_E2E_POSTGRES !== '1', 'Exige PostgreSQL vazio e opt-in de manutenção.');
const panelFor = page => page.getByRole('region', { name: /^Manutenções de / });
const unitCard = (page, name) => page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });

async function prepare(page, testInfo) {
  await loginInstrumentos(page);
  const suffix = `${testInfo.project.name}-${Date.now()}`;
  const tipoResponse = await page.request.post('/api/tipos-instrumentos', { data: { nome: `Caixa ${suffix}` } });
  expect(tipoResponse.status()).toBe(201);
  const { tipoInstrumento: tipo } = await tipoResponse.json();
  const unitResponse = await page.request.post('/api/instrumentos', { data: { tipoInstrumentoId: tipo.id, identificacao: `MANUT-${suffix}`.toUpperCase(), observacoes: null } });
  expect(unitResponse.status()).toBe(201);
  const { instrumento: unidade } = await unitResponse.json();
  await page.getByRole('button', { name: 'Atualizar consultas', exact: true }).click();
  await expect(unitCard(page, unidade.identificacao)).toBeVisible();
  return { tipo, unidade };
}

async function openHistory(page, unidade) {
  await unitCard(page, unidade.identificacao).getByRole('button', { name: `Manutenções de ${unidade.identificacao}`, exact: true }).click();
  await expect(panelFor(page).getByRole('heading', { name: `Manutenções de ${unidade.identificacao}`, exact: true })).toBeFocused();
  await expect(panelFor(page).getByText('Situação atual da unidade:', { exact: false })).toBeVisible();
}

test('abre, encerra, recarrega e confere SQL, estoque, demanda e repetição após empréstimo', async ({ page }, testInfo) => {
  const { tipo, unidade } = await prepare(page, testInfo);
  const pool = postgresTestPool();
  try {
    const ensaioResponse = await page.request.post('/api/ensaios', { data: { inicioEm: '2026-12-02T22:00:00.000Z', local: `Demanda ${unidade.identificacao}`, descricao: null } });
    expect(ensaioResponse.status()).toBe(201);
    const { ensaio } = await ensaioResponse.json();
    const { rows: [member] } = await pool.query("SELECT id FROM usuarios WHERE perfil = 'INTEGRANTE' ORDER BY id LIMIT 1");
    await pool.query('INSERT INTO confirmacoes (ensaio_id, usuario_id, tipo_instrumento_id) VALUES ($1, $2, $3)', [ensaio.id, member.id, tipo.id]);
    const demand = async () => {
      const response = await page.request.get(`/api/ensaios/${ensaio.id}/demanda`);
      expect(response.status()).toBe(200);
      return (await response.json()).demanda.tipos.find(item => item.tipoInstrumentoId === tipo.id);
    };
    expect(await demand()).toMatchObject({ confirmados: 1, disponiveis: 1, falta: 0 });
    await page.getByLabel('Filtrar por situação', { exact: true }).selectOption('DISPONIVEL');
    await openHistory(page, unidade);
    await expect(panelFor(page).getByText('Nenhuma manutenção registrada para esta unidade.')).toBeVisible();
    const field = panelFor(page).getByLabel('Motivo (obrigatório)', { exact: true });
    await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
    await expect(field).toBeFocused(); await expect(field).toHaveAttribute('aria-invalid', 'true');
    await field.fill('  Trocar pele 🥁  ');
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('manutencao-abertura-320.png'), fullPage: true });
    await page.setViewportSize(viewport);
    const created = page.waitForResponse(response => response.url().endsWith(`/api/instrumentos/${unidade.id}/manutencoes`) && response.request().method() === 'POST');
    await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).focus(); await page.keyboard.press('Enter');
    const response = await created;
    expect(response.status()).toBe(201); expect(response.request().postDataJSON()).toEqual({ motivo: 'Trocar pele 🥁' });
    const { manutencao } = await response.json();
    expect(manutencao.id).toBeGreaterThan(1); expect(manutencao.instrumentoId).toBe(unidade.id);
    await expect(panelFor(page).getByText('Manutenção aberta com sucesso.', { exact: true })).toBeVisible();
    await expect(panelFor(page).getByText('Aberta', { exact: true })).toBeVisible();
    await expect(unitCard(page, unidade.identificacao)).toHaveCount(0);
    const summary = unitCard(page, tipo.nome);
    await expect(summary.locator('dd')).toHaveText(['0', '1', '0', '1']);
    expect(await demand()).toMatchObject({ confirmados: 1, disponiveis: 0, falta: 1 });
    const { rows: [row] } = await pool.query('SELECT motivo, aberta_em, encerrada_em, instrumento_id FROM manutencoes WHERE id = $1', [manutencao.id]);
    expect(row).toMatchObject({ motivo: 'Trocar pele 🥁', encerrada_em: null, instrumento_id: unidade.id });
    expect(row.aberta_em.toISOString()).toBe(manutencao.abertaEm);
    expect((await pool.query('SELECT situacao FROM instrumentos WHERE id = $1', [unidade.id])).rows[0].situacao).toBe('EM_MANUTENCAO');
    await panelFor(page).getByRole('button', { name: 'Encerrar manutenção', exact: true }).click();
    await expect(panelFor(page).getByRole('region', { name: 'Confirmar encerramento', exact: true })).toBeFocused();
    await panelFor(page).getByRole('button', { name: 'Manter manutenção aberta', exact: true }).click();
    await expect(panelFor(page).getByRole('button', { name: 'Encerrar manutenção', exact: true })).toBeFocused();
    await panelFor(page).getByRole('button', { name: 'Encerrar manutenção', exact: true }).click();
    const closed = page.waitForResponse(res => res.url().endsWith(`/manutencoes/${manutencao.id}/encerramento`));
    await panelFor(page).getByRole('button', { name: 'Confirmar encerramento', exact: true }).click();
    const closingResponse = await closed;
    expect(closingResponse.status()).toBe(200); expect(closingResponse.request().method()).toBe('PUT'); expect(closingResponse.request().postDataJSON()).toEqual({});
    const { manutencao: encerrada } = await closingResponse.json();
    await expect(panelFor(page).getByText('Manutenção encerrada com sucesso.', { exact: true })).toBeVisible();
    await expect(panelFor(page).getByText('Encerrada', { exact: true })).toBeVisible();
    await expect(summary.locator('dd')).toHaveText(['1', '1', '0', '0']);
    expect(await demand()).toMatchObject({ confirmados: 1, disponiveis: 1, falta: 0 });
    await page.reload(); await openHistory(page, unidade);
    await expect(panelFor(page).getByText('Encerrada', { exact: true })).toBeVisible();
    await expect(panelFor(page).getByRole('button', { name: 'Encerrar manutenção', exact: true })).toHaveCount(0);
    expect((await pool.query('SELECT encerrada_em FROM manutencoes WHERE id = $1', [manutencao.id])).rows[0].encerrada_em.toISOString()).toBe(encerrada.encerradaEm);
    const emprestimo = await page.request.post('/api/emprestimos', { data: { integranteId: member.id, instrumentoId: unidade.id } });
    expect(emprestimo.status()).toBe(201);
    const repeated = await page.request.put(`/api/instrumentos/${unidade.id}/manutencoes/${manutencao.id}/encerramento`, { data: {} });
    expect(repeated.status()).toBe(200); expect((await repeated.json()).manutencao.encerradaEm).toBe(encerrada.encerradaEm);
    await panelFor(page).getByRole('button', { name: 'Atualizar manutenções', exact: true }).click();
    await expect(panelFor(page).getByText('Unidade emprestada.', { exact: false })).toBeVisible();
    await expect(panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true })).toHaveCount(0);
    expect((await pool.query('SELECT situacao FROM instrumentos WHERE id = $1', [unidade.id])).rows[0].situacao).toBe('EMPRESTADO');
    expect(Number((await pool.query('SELECT count(*) FROM manutencoes WHERE instrumento_id = $1', [unidade.id])).rows[0].count)).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('manutencao-historico-real.png'), fullPage: true });
  } finally { await pool.end(); }
});

test('integrante consulta estoque, sem ações de manutenção, e API recusa as três rotas', async ({ page }, testInfo) => {
  const { unidade } = await prepare(page, testInfo);
  const opened = await page.request.post(`/api/instrumentos/${unidade.id}/manutencoes`, { data: { motivo: 'Conferir permissões' } });
  expect(opened.status()).toBe(201);
  const { manutencao } = await opened.json();
  expect((await page.request.post('/api/auth/logout', { data: {} })).status()).toBe(204);
  await loginInstrumentos(page, 'integrante');
  await expect(unitCard(page, unidade.identificacao)).toContainText('Em manutenção');
  await expect(page.getByRole('button', { name: /^Manutenções de / })).toHaveCount(0);
  await expect(panelFor(page)).toHaveCount(0);
  for (const response of [
    await page.request.get(`/api/instrumentos/${unidade.id}/manutencoes`),
    await page.request.post(`/api/instrumentos/${unidade.id}/manutencoes`, { data: { motivo: 'Proibido' } }),
    await page.request.put(`/api/instrumentos/${unidade.id}/manutencoes/${manutencao.id}/encerramento`, { data: {} }),
  ]) { expect(response.status()).toBe(403); expect((await response.json()).error.code).toBe('ACESSO_NEGADO'); }
  const pool = postgresTestPool();
  try { expect((await pool.query('SELECT encerrada_em FROM manutencoes WHERE id = $1', [manutencao.id])).rows[0].encerrada_em).toBeNull(); }
  finally { await pool.end(); }
});

for (const operation of ['manutencao', 'emprestimo']) {
  test(`conflito real após ${operation} externa atualiza unidade, histórico e estoque`, async ({ page }, testInfo) => {
    const { tipo, unidade } = await prepare(page, testInfo); await openHistory(page, unidade);
    await panelFor(page).getByLabel('Motivo (obrigatório)').fill('Operação com dados antigos');
    const pool = postgresTestPool();
    try {
      const { rows: [member] } = await pool.query("SELECT id FROM usuarios WHERE perfil = 'INTEGRANTE' ORDER BY id LIMIT 1");
      const external = operation === 'manutencao'
        ? await page.request.post(`/api/instrumentos/${unidade.id}/manutencoes`, { data: { motivo: 'Aberta por outra sessão' } })
        : await page.request.post('/api/emprestimos', { data: { integranteId: member.id, instrumentoId: unidade.id } });
      expect(external.status()).toBe(201);
      const conflict = page.waitForResponse(res => res.url().endsWith(`/instrumentos/${unidade.id}/manutencoes`) && res.request().method() === 'POST');
      await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
      const response = await conflict;
      expect(response.status()).toBe(409); expect((await response.json()).error.code).toBe('INSTRUMENTO_INDISPONIVEL');
      await expect(panelFor(page).getByRole('alert')).toContainText('ficou indisponível');
      await expect(panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true })).toHaveCount(0);
      const counts = operation === 'manutencao' ? ['0', '1', '0', '1'] : ['0', '1', '1', '0'];
      await expect(unitCard(page, tipo.nome).locator('dd')).toHaveText(counts);
      if (operation === 'manutencao') await expect(panelFor(page).getByText('Aberta por outra sessão', { exact: true })).toBeVisible();
      else await expect(panelFor(page).getByText('Unidade emprestada.', { exact: false })).toBeVisible();
      expect(Number((await pool.query('SELECT count(*) FROM manutencoes WHERE instrumento_id = $1', [unidade.id])).rows[0].count)).toBe(operation === 'manutencao' ? 1 : 0);
    } finally { await pool.end(); }
  });
}

for (const action of ['rebaixar', 'revogar']) {
  test(`alteração real de sessão: ${action} impede gravação e remove controles`, async ({ page }, testInfo) => {
    const { unidade } = await prepare(page, testInfo); await openHistory(page, unidade);
    await panelFor(page).getByLabel('Motivo (obrigatório)').fill('Não deve ser gravado');
    const { usuario } = await (await page.request.get('/api/auth/me')).json();
    const pool = postgresTestPool();
    try {
      if (action === 'rebaixar') await pool.query("UPDATE usuarios SET perfil = 'INTEGRANTE' WHERE id = $1", [usuario.id]);
      else await pool.query('DELETE FROM sessoes WHERE usuario_id = $1', [usuario.id]);
      const refused = page.waitForResponse(res => res.url().endsWith(`/instrumentos/${unidade.id}/manutencoes`) && res.request().method() === 'POST');
      await panelFor(page).getByRole('button', { name: 'Abrir manutenção', exact: true }).click();
      expect((await refused).status()).toBe(action === 'rebaixar' ? 403 : 401);
      await expect(panelFor(page)).toHaveCount(0);
      if (action === 'rebaixar') await expect(page.getByRole('button', { name: /^Manutenções de / })).toHaveCount(0);
      else await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
      expect(Number((await pool.query('SELECT count(*) FROM manutencoes WHERE instrumento_id = $1', [unidade.id])).rows[0].count)).toBe(0);
      expect((await pool.query('SELECT situacao FROM instrumentos WHERE id = $1', [unidade.id])).rows[0].situacao).toBe('DISPONIVEL');
    } finally {
      if (action === 'rebaixar') await pool.query("UPDATE usuarios SET perfil = 'DIRETORIA' WHERE id = $1", [usuario.id]);
      await pool.end();
    }
  });
}
