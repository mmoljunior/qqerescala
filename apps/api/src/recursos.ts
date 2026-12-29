import { COLORS, DAY_TYPES, REGIME_TYPES, shiftDuration } from '@qqerescala/regras';
import { cadastro } from './cadastro.ts';

export const setores = cadastro({
  table: 'setores',
  columns: ['nome', 'cor'],
  unique: ['nome'],
  parse: (r) => ({ nome: r.text('nome'), cor: r.oneOf('cor', COLORS) }),
});

export const turnos = cadastro({
  table: 'turnos',
  columns: ['codigo', 'nome', 'inicio', 'fim', 'duracao_min', 'cruza_meia_noite', 'noturno', 'cor'],
  unique: ['codigo'],
  parse: (r) => {
    const inicio = r.time('inicio');
    const fim = r.time('fim');
    return {
      codigo: r.text('codigo', 3).toUpperCase(),
      nome: r.text('nome'),
      inicio,
      fim,
      ...shiftDuration(String(inicio), String(fim)),
      noturno: r.flag('noturno', false),
      cor: r.oneOf('cor', COLORS),
    };
  },
});

export const regimes = cadastro({
  table: 'regimes',
  columns: ['nome', 'tipo', 'horas_dia_min', 'max_dia_min', 'plantoes_mes', 'descanso_min_h', 'max_dias_seguidos'],
  unique: ['nome'],
  link: { field: 'turnos', table: 'regime_turnos', owner: 'regime_id', target: 'turno_id', targetTable: 'turnos' },
  parse: (r) => {
    const tipo = r.oneOf('tipo', REGIME_TYPES);
    return {
      nome: r.text('nome'),
      tipo,
      horas_dia_min: tipo === 'jornada' ? r.int('horas_dia_min', 60, 1440) : null,
      max_dia_min: r.int('max_dia_min', 60, 1440),
      plantoes_mes: tipo === 'plantao' ? r.int('plantoes_mes', 1, 31) : null,
      descanso_min_h: r.optionalInt('descanso_min_h', 0, 72),
      max_dias_seguidos: r.optionalInt('max_dias_seguidos', 1, 31),
    };
  },
});

export const coberturas = cadastro({
  table: 'coberturas',
  columns: ['setor_id', 'turno_id', 'tipo_dia', 'funcao', 'minimo'],
  unique: ['setor_id', 'turno_id', 'tipo_dia', 'funcao'],
  order: 'setor_id, tipo_dia, turno_id',
  refs: { setor_id: 'setores', turno_id: 'turnos' },
  parse: (r) => ({
    setor_id: r.text('setor_id', 40),
    turno_id: r.text('turno_id', 40),
    tipo_dia: r.oneOf('tipo_dia', DAY_TYPES),
    funcao: r.optionalText('funcao', 80),
    minimo: r.int('minimo', 1, 99),
  }),
});

export const feriados = cadastro({
  table: 'feriados',
  columns: ['data', 'nome'],
  unique: ['data'],
  order: 'data',
  parse: (r) => ({ data: r.date('data'), nome: r.text('nome') }),
});
