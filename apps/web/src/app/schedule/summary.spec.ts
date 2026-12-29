import type { Schedule } from './grid';
import { summarize } from './summary';

const schedule = {
  ano_mes: '2026-07',
  feriados: [],
  turnos: [{ id: 'm', codigo: 'M', inicio: '07:00', duracao_min: 360 }],
  regimes: [{ id: 'j', tipo: 'jornada', horas_dia_min: 360, turnos: ['m'] }],
  pessoas: [{ id: 'a', nome: 'Ana', regime_id: 'j', escalavel: 1, setores: ['s'], plantoes_mes: null }],
  alocacoes: ['2026-07-01', '2026-07-04'].map((data) => ({ funcionario_id: 'a', data, turno_id: 'm', setor_id: 's' })),
  faltas: [{ funcionario_id: 'a', data: '2026-07-02', turno_id: 'm', setor_id: 's' }],
  indisponibilidades: [],
} as unknown as Schedule;

describe('resumo do mês', () => {
  it('conta horas, meta, fins de semana e faltas', () => {
    expect(summarize(schedule, 's')).toEqual([{ id: 'a', nome: 'Ana', done: '12h', goal: '138h', weekends: 1, missed: 1 }]);
  });
});
