CREATE TABLE delegacoes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  titular_id TEXT NOT NULL REFERENCES funcionarios(id),
  substituto_id TEXT NOT NULL REFERENCES funcionarios(id),
  inicio TEXT NOT NULL,
  fim TEXT NOT NULL,
  revogada_em TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX delegacoes_substituto ON delegacoes (org_id, substituto_id, fim);

CREATE TABLE delegacao_setores (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  delegacao_id TEXT NOT NULL REFERENCES delegacoes(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (delegacao_id, setor_id)
);
