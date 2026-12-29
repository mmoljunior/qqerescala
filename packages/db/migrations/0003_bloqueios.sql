-- Quem está com o dia de uma pessoa aberto. Vence sozinho.
CREATE TABLE bloqueios (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  data TEXT NOT NULL,
  autor_id TEXT NOT NULL REFERENCES funcionarios(id),
  expira_em INTEGER NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (org_id, funcionario_id, data)
);
