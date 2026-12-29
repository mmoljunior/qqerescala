CREATE TABLE coberturas (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  turno_id TEXT NOT NULL REFERENCES turnos(id),
  tipo_dia TEXT NOT NULL CHECK (tipo_dia IN ('util', 'sabado', 'domingo', 'feriado')),
  funcao TEXT NOT NULL DEFAULT '',
  minimo INTEGER NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, setor_id, turno_id, tipo_dia, funcao)
);

CREATE TABLE feriados (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  data TEXT NOT NULL,
  nome TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, data)
);

CREATE TABLE indisponibilidades (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('folga', 'afastamento', 'ferias', 'outro')),
  data_ini TEXT NOT NULL,
  data_fim TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pendente', 'aprovada', 'recusada')),
  obs TEXT NOT NULL DEFAULT '',
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX indisponibilidades_periodo ON indisponibilidades (org_id, data_fim, data_ini);

CREATE TABLE escalas (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  ano_mes TEXT NOT NULL,
  fechada_em TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, ano_mes)
);

-- Sem linha, o setor está em rascunho. A publicação chega na entrega 2.2.
CREATE TABLE escala_setores (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  escala_id TEXT NOT NULL REFERENCES escalas(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  status TEXT NOT NULL CHECK (status IN ('rascunho', 'publicada')),
  versao INTEGER NOT NULL DEFAULT 0,
  publicada_em TEXT,
  token_leitura TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (escala_id, setor_id)
);

CREATE TABLE excecoes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  escala_id TEXT NOT NULL REFERENCES escalas(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('troca', 'permuta', 'falta', 'remanejamento', 'ajuste')),
  autor_id TEXT NOT NULL,
  em_nome_de_id TEXT,
  observacao TEXT NOT NULL DEFAULT '',
  cancelada_em TEXT,
  cancelada_por TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE alocacoes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  escala_id TEXT NOT NULL REFERENCES escalas(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  data TEXT NOT NULL,
  turno_id TEXT NOT NULL REFERENCES turnos(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  origem TEXT NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'sugerida')),
  travada INTEGER NOT NULL DEFAULT 1,
  excecao_id TEXT REFERENCES excecoes(id),
  encerrada_por TEXT REFERENCES excecoes(id),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE UNIQUE INDEX alocacoes_ativas ON alocacoes (escala_id, funcionario_id, data, turno_id) WHERE encerrada_por IS NULL;
CREATE INDEX alocacoes_mes ON alocacoes (org_id, data);

-- Versão de cada célula (pessoa × dia), para a gravação concorrente virar 409.
CREATE TABLE celulas (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  escala_id TEXT NOT NULL REFERENCES escalas(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  data TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (escala_id, funcionario_id, data)
);
