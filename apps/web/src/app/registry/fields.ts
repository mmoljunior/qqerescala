import { COLORS, REGIME_TYPES, ROLES, WEEKEND } from '@qqerescala/regras';

export type Row = Record<string, unknown>;

export interface Option {
  value: string;
  label: string;
}

export interface Field {
  key: string;
  label: string;
  /** `hours`: a tela mostra horas e a API recebe minutos. `links`: setores com um principal. */
  type: 'text' | 'int' | 'hours' | 'time' | 'select' | 'bool' | 'multi' | 'links';
  options?: readonly Option[];
  /** Nome do cadastro que fornece as opções. */
  source?: 'setores' | 'turnos' | 'regimes';
  initial?: unknown;
  when?: (model: Row) => boolean;
}

export interface Registry {
  title: string;
  fields: readonly Field[];
}

const labels: Record<string, string> = {
  verde: 'Verde', azul: 'Azul', dourado: 'Dourado', areia: 'Areia', cinza: 'Cinza',
  admin: 'Administrador', gestor: 'Gestor de setor', funcionario: 'Funcionário',
  nao: 'Não', sim: 'Sim', alternado: 'Alternado',
  jornada: 'Jornada', plantao: 'Plantão',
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
} satisfies Record<string, Registry>;

export type RegistryName = keyof typeof REGISTRIES;
