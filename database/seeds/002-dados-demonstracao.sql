-- Dados fictícios para desenvolvimento local. Pode ser reaplicado sem duplicar
-- tipos, ensaios, unidades ou confirmações. Não usar em produção.
BEGIN;

INSERT INTO tipos_instrumentos (nome)
SELECT dados.nome
FROM (VALUES ('Caixa (demonstração)'), ('Surdo (demonstração)')) AS dados(nome)
WHERE NOT EXISTS (
  SELECT 1 FROM tipos_instrumentos existentes
  WHERE lower(existentes.nome) = lower(dados.nome)
);

INSERT INTO ensaios (inicio_em, local, descricao)
SELECT ((CURRENT_DATE + dados.dias) + TIME '19:00') AT TIME ZONE 'America/Sao_Paulo',
       'Quadra do campus', dados.descricao
FROM (VALUES
  (7, 'Demonstração SCRUM-61 — ensaio da próxima semana'),
  (14, 'Demonstração SCRUM-61 — ensaio da semana seguinte')
) AS dados(dias, descricao)
WHERE NOT EXISTS (
  SELECT 1 FROM ensaios existentes
  WHERE existentes.local = 'Quadra do campus'
    AND existentes.descricao = dados.descricao
);

INSERT INTO instrumentos (tipo_instrumento_id, identificacao, observacoes)
SELECT tipo.id, dados.identificacao, 'Unidade fictícia para demonstração local.'
FROM (VALUES
  ('Caixa (demonstração)', 'DEMO-CAIXA-01'),
  ('Surdo (demonstração)', 'DEMO-SURDO-01')
) AS dados(tipo, identificacao)
JOIN tipos_instrumentos tipo ON lower(tipo.nome) = lower(dados.tipo)
ON CONFLICT (identificacao) DO NOTHING;

INSERT INTO confirmacoes (ensaio_id, usuario_id, tipo_instrumento_id)
SELECT ensaio.id, usuario.id, tipo.id
FROM ensaios ensaio
CROSS JOIN usuarios usuario
JOIN tipos_instrumentos tipo ON tipo.nome = 'Caixa (demonstração)'
WHERE ensaio.local = 'Quadra do campus'
  AND ensaio.descricao = 'Demonstração SCRUM-61 — ensaio da próxima semana'
  AND usuario.email IN ('diretoria@bateria.example', 'integrante@bateria.example')
ON CONFLICT (usuario_id, ensaio_id) DO NOTHING;

COMMIT;
