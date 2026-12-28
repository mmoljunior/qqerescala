CREATE TABLE organizacoes (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  fuso TEXT NOT NULL DEFAULT 'America/Fortaleza',
  config TEXT NOT NULL DEFAULT '{}',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE setores (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  nome TEXT NOT NULL,
  cor TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, nome)
);

CREATE TABLE turnos (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  codigo TEXT NOT NULL,
  nome TEXT NOT NULL,
  inicio TEXT NOT NULL,
  fim TEXT NOT NULL,
  duracao_min INTEGER NOT NULL,
  cruza_meia_noite INTEGER NOT NULL,
  noturno INTEGER NOT NULL DEFAULT 0,
  cor TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, codigo)
);

CREATE TABLE regimes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('jornada', 'plantao')),
  horas_dia_min INTEGER,
  max_dia_min INTEGER NOT NULL,
  plantoes_mes INTEGER,
  descanso_min_h INTEGER,
  max_dias_seguidos INTEGER,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, nome)
);

CREATE TABLE regime_turnos (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  regime_id TEXT NOT NULL REFERENCES regimes(id),
  turno_id TEXT NOT NULL REFERENCES turnos(id),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (regime_id, turno_id)
);

CREATE TABLE funcionarios (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  matricula TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  funcao TEXT NOT NULL,
  perfil TEXT NOT NULL CHECK (perfil IN ('admin', 'gestor', 'funcionario')),
  regime_id TEXT REFERENCES regimes(id),
  fim_de_semana TEXT NOT NULL CHECK (fim_de_semana IN ('nao', 'sim', 'alternado')),
  max_fds_mes INTEGER,
  plantoes_mes INTEGER,
  escalavel INTEGER NOT NULL DEFAULT 1,
  senha_hash TEXT NOT NULL,
  trocar_senha INTEGER NOT NULL DEFAULT 1,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX funcionarios_org ON funcionarios (org_id, nome);

CREATE TABLE vinculos (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  principal INTEGER NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (funcionario_id, setor_id)
);
CREATE UNIQUE INDEX vinculos_principal ON vinculos (funcionario_id) WHERE principal = 1;
CREATE INDEX vinculos_setor ON vinculos (org_id, setor_id);

CREATE TABLE gestores_setor (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (funcionario_id, setor_id)
);

CREATE TABLE sessoes (
  token_hash TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  expira_em INTEGER NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX sessoes_funcionario ON sessoes (funcionario_id);

-- org_id vazio: a tentativa acontece antes de saber de qual organização é.
CREATE TABLE tentativas_login (
  chave TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  falhas INTEGER NOT NULL,
  janela_inicio INTEGER NOT NULL,
  bloqueado_ate INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE historico (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  autor_id TEXT NOT NULL,
  entidade TEXT NOT NULL,
  entidade_id TEXT NOT NULL,
  acao TEXT NOT NULL,
  antes TEXT,
  depois TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX historico_entidade ON historico (org_id, entidade, entidade_id);
CREATE TRIGGER historico_sem_update BEFORE UPDATE ON historico BEGIN SELECT RAISE(ABORT, 'historico aceita só inclusão'); END;
CREATE TRIGGER historico_sem_delete BEFORE DELETE ON historico BEGIN SELECT RAISE(ABORT, 'historico aceita só inclusão'); END;
