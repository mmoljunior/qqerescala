import { describe, expect, it } from 'vitest';
import type { Allocation, Person, ScheduleData } from './escala';
import { validate } from './escala';
import { applyPattern, copyPrevious, suggest } from './preenchimento';

const person = (id: string, extra: Partial<Person> = {}): Person => ({
  id, nome: id, funcao: 'Técnico', regime_id: 'j', fim_de_semana: 'sim', max_fds_mes: null, plantoes_mes: null,
  escalavel: 1, setores: ['s'], matricula: id, setor_principal: 's', ...extra,
});

const base = (extra: Partial<ScheduleData> = {}): ScheduleData => ({
  ano_mes: '2026-07',
  tolerancia_h: 6,
  feriado_fds: false,
  feriados: [],
  turnos: [
    { id: 'm', codigo: 'M', inicio: '07:00', duracao_min: 360 },
    { id: 'n', codigo: 'N', inicio: '19:00', duracao_min: 720 },
  ],
  regimes: [
    { id: 'j', tipo: 'jornada', horas_dia_min: 360, max_dia_min: 720, plantoes_mes: null, descanso_min_h: 11, max_dias_seguidos: 6, turnos: ['m'] },
    { id: 'p', tipo: 'plantao', horas_dia_min: null, max_dia_min: 720, plantoes_mes: 15, descanso_min_h: 36, max_dias_seguidos: null, turnos: ['n'] },
  ],
  pessoas: [person('ana'), person('bia')],
  alocacoes: [],
  anteriores: [],
  indisponibilidades: [],
  coberturas: [{ setor_id: 's', turno_id: 'm', tipo_dia: 'util', funcao: null, minimo: 1 }],
  ...extra,
});

const errors = (data: ScheduleData, added: Allocation[]) =>
  validate({ ...data, alocacoes: [...data.alocacoes, ...added] }).filter((v) => v.severidade === 'erro');

describe('cópia do mês anterior', () => {
  it('repete o mesmo dia da semana e o quinto usa o quarto', () => {
    // 01/06/2026 é a primeira segunda de junho; 22/06, a quarta.
    const data = base({
      anteriores: ['2026-06-01', '2026-06-22'].map((d) => ({ funcionario_id: 'ana', data: d, turno_id: 'm', setor_id: 's' })),
    });
    const copied = copyPrevious(data, 's').map((a) => a.data);
    expect(copied).toEqual(['2026-07-06', '2026-07-27']);
  });

  it('pula indisponibilidade, feriado e dia já lançado', () => {
    const data = base({
      anteriores: ['2026-06-01', '2026-06-02', '2026-06-03'].map((d) => ({ funcionario_id: 'ana', data: d, turno_id: 'm', setor_id: 's' })),
      feriados: ['2026-07-06'],
      indisponibilidades: [{ funcionario_id: 'ana', tipo: 'folga', data_ini: '2026-07-07', data_fim: '2026-07-07', status: 'pendente' }],
      alocacoes: [{ funcionario_id: 'ana', data: '2026-07-01', turno_id: 'm', setor_id: 's' }],
    });
    expect(copyPrevious(data, 's')).toEqual([]);
  });
});

describe('padrão 12x36', () => {
  it('preenche um dia sim, um dia não, a partir do início', () => {
    const data = base({ pessoas: [person('ana', { regime_id: 'p' })] });
    const made = applyPattern(data, { funcionario_id: 'ana', turno_id: 'n', setor_id: 's', inicio: '2026-07-02' });
    expect(made.map((a) => a.data).slice(0, 3)).toEqual(['2026-07-02', '2026-07-04', '2026-07-06']);
    expect(made).toHaveLength(15);
    expect(errors(data, made)).toEqual([]);
  });
});

describe('sugestão', () => {
  it('cobre as vagas, completa a meta, não cria erro e é sempre igual', () => {
    const data = base();
    const first = suggest(data, 's');
    expect(first).toEqual(suggest(data, 's'));
    expect(errors(data, first.alocacoes)).toEqual([]);
    expect(first.vagas).toEqual([]);
    const found = validate({ ...data, alocacoes: first.alocacoes });
    expect(found.filter((v) => v.regra === 'R9' || v.regra === 'R8')).toEqual([]);
  });

  it('diz por que a vaga ficou aberta', () => {
    const data = base({ pessoas: [person('ana', { regime_id: 'p' })] });
    const { vagas } = suggest(data, 's');
    expect(vagas[0]).toMatchObject({ data: '2026-07-01', turno_id: 'm', faltam: 1 });
    expect(vagas[0].motivo).toContain('regime');
  });

  it('é rápida com 60 pessoas', () => {
    const data = base({
      pessoas: Array.from({ length: 60 }, (_, i) => person(`p${String(i).padStart(2, '0')}`)),
      coberturas: [{ setor_id: 's', turno_id: 'm', tipo_dia: 'util', funcao: null, minimo: 10 }],
    });
    const start = performance.now();
    suggest(data, 's');
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
