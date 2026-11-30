-- Dados fictícios para desenvolvimento local. Pode ser reaplicado sem duplicar
-- tipos, ensaios, unidades ou confirmações. Não usar em produção.
BEGIN;

INSERT INTO tipos_instrumentos (nome)
VALUES ('Caixa (demonstração)'), ('Surdo (demonstração)')
ON CONFLICT (lower(nome COLLATE "pg_unicode_fast")) DO NOTHING;

-- Serializa a busca e a criação dos ensaios em reaplicações simultâneas.
LOCK TABLE ensaios IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO ensaios (inicio_em, local, descricao)
SELECT ((CURRENT_DATE + dados.dias) + TIME '19:00') AT TIME ZONE 'America/Sao_Paulo',
       'Quadra do campus', dados.descricao
FROM (VALUES
  (7, 'Demonstração SCRUM-61 — ensaio da próxima semana'),
  (14, 'Demonstração SCRUM-61 — ensaio da semana seguinte')
) AS dados(dias, descricao)
WHERE NOT EXISTS (
  SELECT 1 FROM ensaios existentes
  WHERE existentes.descricao = dados.descricao
);

INSERT INTO instrumentos (tipo_instrumento_id, identificacao, observacoes)
SELECT tipo.id, dados.identificacao, 'Unidade fictícia para demonstração local.'
FROM (VALUES
  ('Caixa (demonstração)', 'DEMO-CAIXA-01'),
  ('Surdo (demonstração)', 'DEMO-SURDO-01')
) AS dados(tipo, identificacao)
JOIN tipos_instrumentos tipo
  ON lower(tipo.nome COLLATE "pg_unicode_fast") = lower(dados.tipo COLLATE "pg_unicode_fast")
ON CONFLICT (identificacao) DO NOTHING;

INSERT INTO confirmacoes (ensaio_id, usuario_id, tipo_instrumento_id)
SELECT ensaio.id, usuario.id, tipo.id
FROM (
  SELECT id
  FROM ensaios
  WHERE descricao = 'Demonstração SCRUM-61 — ensaio da próxima semana'
    AND situacao = 'AGENDADO'
  ORDER BY id
  LIMIT 1
) AS ensaio
CROSS JOIN usuarios usuario
JOIN tipos_instrumentos tipo
  ON lower(tipo.nome COLLATE "pg_unicode_fast") = lower('Caixa (demonstração)' COLLATE "pg_unicode_fast")
WHERE usuario.email IN ('diretoria@bateria.example', 'integrante@bateria.example')
ON CONFLICT (usuario_id, ensaio_id) DO NOTHING;

COMMIT;
