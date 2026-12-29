CREATE TABLE mfa (
  funcionario_id TEXT PRIMARY KEY REFERENCES funcionarios(id),
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  segredo TEXT NOT NULL,
  ativado_em TEXT,
  ultimo_passo INTEGER NOT NULL DEFAULT 0,
  codigos TEXT NOT NULL DEFAULT '[]',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

ALTER TABLE sessoes ADD COLUMN mfa_pendente INTEGER NOT NULL DEFAULT 0;
