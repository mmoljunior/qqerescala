import { ABSENCE_STATUS, ABSENCE_TYPES, COLORS, DAY_TYPES, REGIME_TYPES, ROLES, type Role, WEEKEND, shortDate } from '@qqerescala/regras';

export type Row = Record<string, unknown>;

export interface Option {
  value: string;
  label: string;
}

export interface Field {
  key: string;
  label: string;
  /** `hours`: a tela mostra horas e a API recebe minutos. `links`: setores com um principal. */
  type: 'text' | 'int' | 'hours' | 'time' | 'date' | 'select' | 'bool' | 'multi' | 'links';
  options?: readonly Option[];
  /** Nome do cadastro que fornece as opções. */
  source?: 'setores' | 'turnos' | 'regimes' | 'funcionarios';
  initial?: unknown;
  when?: (model: Row) => boolean;
}

export interface Registry {
  title: string;
  fields: readonly Field[];
  /** Perfis que criam e editam; sem isto, só o administrador. */
  editors?: readonly Role[];
  /** Texto e detalhe na lista, para quem não tem nome próprio. */
  item?: (row: Row, label: (source: string, id: unknown) => string) => [string, string];
}

const labels: Record<string, string> = {
  verde: 'Verde', azul: 'Azul', dourado: 'Dourado', areia: 'Areia', cinza: 'Cinza',
  admin: 'Administrador', gestor: 'Gestor de setor', funcionario: 'Funcionário',
  nao: 'Não', sim: 'Sim', alternado: 'Alternado',
  jornada: 'Jornada', plantao: 'Plantão',
  util: 'Dia útil', sabado: 'Sábado', domingo: 'Domingo', feriado: 'Feriado',
  folga: 'Folga pedida', afastamento: 'Afastamento', ferias: 'Férias', outro: 'Outro',
  pendente: 'Pendente', aprovada: 'Aprovada', recusada: 'Recusada',
};
const options = (values: readonly string[]): Option[] => values.map((value) => ({ value, label: labels[value] }));

const name: Field = { key: 'nome', label: 'Nome', type: 'text' };
const color: Field = { key: 'cor', label: 'Cor', type: 'select', options: options(COLORS), initial: 'verde' };

export const REGISTRIES = {
  setores: { title: 'Setores', fields: [name, color] },
  turnos: {
    title: 'Turnos',
    fields: [
      { key: 'codigo', label: 'Código', type: 'text' },
      name,
      { key: 'inicio', label: 'Início', type: 'time' },
      { key: 'fim', label: 'Fim', type: 'time' },
      { key: 'noturno', label: 'Noturno', type: 'bool' },
      color,
    ],
  },
  regimes: {
    title: 'Regimes',
    fields: [
      name,
      { key: 'tipo', label: 'Tipo', type: 'select', options: options(REGIME_TYPES), initial: 'jornada' },
      { key: 'horas_dia_min', label: 'Horas por dia', type: 'hours', when: (m) => m['tipo'] === 'jornada' },
      { key: 'max_dia_min', label: 'Limite de horas por dia', type: 'hours' },
      { key: 'plantoes_mes', label: 'Plantões no mês', type: 'int', when: (m) => m['tipo'] === 'plantao' },
      { key: 'descanso_min_h', label: 'Descanso mínimo (horas)', type: 'int' },
      { key: 'max_dias_seguidos', label: 'Máximo de dias seguidos', type: 'int' },
      { key: 'turnos', label: 'Turnos permitidos', type: 'multi', source: 'turnos' },
    ],
  },
  funcionarios: {
    title: 'Funcionários',
    fields: [
      name,
      { key: 'funcao', label: 'Função', type: 'text' },
      { key: 'perfil', label: 'Perfil', type: 'select', options: options(ROLES), initial: 'funcionario' },
      { key: 'regime_id', label: 'Regime', type: 'select', source: 'regimes' },
      { key: 'fim_de_semana', label: 'Trabalha fim de semana', type: 'select', options: options(WEEKEND), initial: 'sim' },
      {
        key: 'max_fds_mes', label: 'Máximo de fins de semana no mês', type: 'int',
        when: (m) => m['fim_de_semana'] === 'alternado',
      },
      { key: 'plantoes_mes', label: 'Plantões no mês (se diferente do regime)', type: 'int' },
      { key: 'escalavel', label: 'Entra na escala', type: 'bool', initial: true },
      { key: 'vinculos', label: 'Setores onde trabalha', type: 'links', source: 'setores' },
      {
        key: 'setores_geridos', label: 'Setores que administra', type: 'multi', source: 'setores',
        when: (m) => m['perfil'] === 'gestor',
      },
    ],
  },
  coberturas: {
    title: 'Coberturas',
    fields: [
      { key: 'setor_id', label: 'Setor', type: 'select', source: 'setores' },
      { key: 'turno_id', label: 'Turno', type: 'select', source: 'turnos' },
      { key: 'tipo_dia', label: 'Tipo de dia', type: 'select', options: options(DAY_TYPES), initial: 'util' },
      { key: 'funcao', label: 'Só a função (opcional)', type: 'text' },
      { key: 'minimo', label: 'Mínimo de pessoas', type: 'int' },
    ],
    item: (row, label) => [
      `${label('setores', row['setor_id'])}, ${label('turnos', row['turno_id'])}`,
      `${labels[String(row['tipo_dia'])]}: ${row['minimo']}${row['funcao'] ? ` ${row['funcao']}` : ''}`,
    ],
  },
  feriados: {
    title: 'Feriados',
    fields: [{ key: 'data', label: 'Data', type: 'date' }, name],
    item: (row) => [String(row['nome']), shortDate(String(row['data'])) + `/${String(row['data']).slice(0, 4)}`],
  },
  indisponibilidades: {
    title: 'Indisponibilidades',
    editors: ['admin', 'gestor'],
    fields: [
      { key: 'funcionario_id', label: 'Pessoa', type: 'select', source: 'funcionarios' },
      { key: 'tipo', label: 'Tipo', type: 'select', options: options(ABSENCE_TYPES), initial: 'folga' },
      { key: 'data_ini', label: 'De', type: 'date' },
      { key: 'data_fim', label: 'Até', type: 'date' },
      { key: 'status', label: 'Situação', type: 'select', options: options(ABSENCE_STATUS), initial: 'aprovada' },
      { key: 'obs', label: 'Observação (não informe motivo de saúde)', type: 'text' },
    ],
    item: (row) => [
      String(row['nome']),
      `${labels[String(row['tipo'])]}, ${shortDate(String(row['data_ini']))} a ${shortDate(String(row['data_fim']))}`,
    ],
  },
} satisfies Record<string, Registry>;

export type RegistryName = keyof typeof REGISTRIES;
