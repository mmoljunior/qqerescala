import { describe, expect, it } from 'vitest';
import { monthDays } from './calendario';
import { type Allocation, type Person, type RegimeInfo, type ScheduleData, validate } from './escala';

const shift = (id: string, inicio: string, horas: number) => ({ id, codigo: id, inicio, duracao_min: horas * 60 });

const regime: RegimeInfo = {
  id: 'r', tipo: 'jornada', horas_dia_min: 360, max_dia_min: 720, plantoes_mes: null,
  descanso_min_h: 11, max_dias_seguidos: null, turnos: ['M', 'T', 'N', 'D'],
};

const ana: Person = {
  id: 'ana', nome: 'Ana', funcao: 'Técnico', regime_id: 'r', fim_de_semana: 'sim',
  max_fds_mes: null, plantoes_mes: null, escalavel: 1, setores: ['s1'],
};

const at = (data: string, turno_id: string, extra: Partial<Allocation> = {}): Allocation => ({
  funcionario_id: 'ana', data, turno_id, setor_id: 's1', ...extra,
});

function scenario(overrides: Partial<ScheduleData> = {}, person: Partial<Person> = {}, rules: Partial<RegimeInfo> = {}) {
  const data: ScheduleData = {
    ano_mes: '2027-01', tolerancia_h: 6, feriado_fds: false, feriados: [],
    turnos: [shift('M', '07:00', 6), shift('T', '13:00', 6), shift('D', '07:00', 12), shift('N', '19:00', 12)],
    regimes: [{ ...regime, ...rules }], pessoas: [{ ...ana, ...person }],
    alocacoes: [], anteriores: [], indisponibilidades: [], coberturas: [],
    ...overrides,
  };
  return validate(data);
}

/** Só a regra pedida, como `dia` ou mensagem sem dia. */
const days = (found: ReturnType<typeof validate>, rule: string) =>
  found.filter((v) => v.regra === rule).map((v) => v.data);

const absence = (status: 'aprovada' | 'pendente', data_ini: string, data_fim = data_ini) => ({
  funcionario_id: 'ana', tipo: 'folga' as const, data_ini, data_fim, status,
});

describe('regras de erro', () => {
  it('R1: setor sem vínculo, dispensado no remanejamento', () => {
    const found = scenario({
      alocacoes: [at('2027-01-04', 'M', { setor_id: 's2' }), at('2027-01-05', 'M', { setor_id: 's2', remanejado: true })],
    });
    expect(days(found, 'R1')).toEqual(['2027-01-04']);
    expect(found.find((v) => v.regra === 'R1')?.severidade).toBe('erro');
  });

  it('R2: indisponibilidade aprovada no dia', () => {
    const found = scenario({
      alocacoes: [at('2027-01-04', 'M'), at('2027-01-06', 'M')],
      indisponibilidades: [absence('aprovada', '2027-01-04', '2027-01-05')],
    });
    expect(days(found, 'R2')).toEqual(['2027-01-04']);
  });

  it('R3: turno fora do regime', () => {
    expect(days(scenario({ alocacoes: [at('2027-01-04', 'N')] }, {}, { turnos: ['M'] }), 'R3')).toEqual(['2027-01-04']);
  });

  it('R4: turnos sobrepostos, inclusive em setores diferentes', () => {
    const found = scenario({ alocacoes: [at('2027-01-04', 'D'), at('2027-01-04', 'M', { setor_id: 's2' })] }, {
      setores: ['s1', 's2'],
    });
    expect(days(found, 'R4')).toEqual(['2027-01-04']);
  });

  it('R5: descanso entre dias diferentes', () => {
    // N termina 05/01 às 07h e M começa no mesmo horário.
    const found = scenario({ alocacoes: [at('2027-01-04', 'N'), at('2027-01-05', 'M')] });
    expect(days(found, 'R5')).toEqual(['2027-01-05']);
  });

  it('R5: considera o último dia do mês anterior', () => {
    const found = scenario({ anteriores: [at('2026-12-31', 'N')], alocacoes: [at('2027-01-01', 'M')] });
    expect(days(found, 'R5')).toEqual(['2027-01-01']);
  });

  it('R5: M e T no mesmo dia são permitidos até o limite de horas do dia', () => {
    const two = { alocacoes: [at('2027-01-04', 'M'), at('2027-01-04', 'T')] };
    expect(days(scenario(two), 'R5')).toEqual([]);
    expect(days(scenario(two, {}, { max_dia_min: 480 }), 'R5')).toEqual(['2027-01-04']);
  });

  it('R6: quem não trabalha em fim de semana', () => {
    const found = scenario({ alocacoes: [at('2027-01-02', 'M'), at('2027-01-04', 'M')] }, { fim_de_semana: 'nao' });
    expect(days(found, 'R6')).toEqual(['2027-01-02']);
  });

  it('R6: alternado conta fins de semana, não dias', () => {
    const found = scenario(
      { alocacoes: [at('2027-01-02', 'M'), at('2027-01-03', 'M'), at('2027-01-09', 'M')] },
      { fim_de_semana: 'alternado', max_fds_mes: 1 },
    );
    expect(days(found, 'R6')).toEqual(['2027-01-09']);
  });

  it('R6: feriado só conta como fim de semana quando configurado', () => {
    const data = { alocacoes: [at('2027-01-01', 'M')], feriados: ['2027-01-01'] };
    expect(days(scenario(data, { fim_de_semana: 'nao' }), 'R6')).toEqual([]);
    expect(days(scenario({ ...data, feriado_fds: true }, { fim_de_semana: 'nao' }), 'R6')).toEqual(['2027-01-01']);
  });
});

describe('regras de aviso', () => {
  it('R7: dias seguidos, contando o mês anterior', () => {
    const found = scenario(
      { anteriores: [at('2026-12-30', 'M'), at('2026-12-31', 'M')], alocacoes: [at('2027-01-01', 'M')] },
      {}, { max_dias_seguidos: 2 },
    );
    expect(days(found, 'R7')).toEqual(['2027-01-01']);
  });

  it('R8: jornada fora da meta, com feriado e indisponibilidade abatidos', () => {
    // Janeiro de 2027 tem 21 dias de segunda a sexta; com 1 feriado e 1 folga, a meta é 19 × 6h.
    const data = { feriados: ['2027-01-01'], indisponibilidades: [absence('aprovada', '2027-01-04')] };
    expect(scenario(data).find((v) => v.regra === 'R8')?.mensagem).toBe('Ana: 0h de 114h no mês.');
    const worked = monthDays('2027-01').slice(4, 23).map((d) => at(d, 'M'));
    expect(scenario({ ...data, alocacoes: worked }).filter((v) => v.regra === 'R8')).toEqual([]);
  });

  it('R8: plantão compara o número de plantões, com ajuste por pessoa', () => {
    const rules = { tipo: 'plantao' as const, plantoes_mes: 15, descanso_min_h: 36 };
    expect(scenario({}, {}, rules).find((v) => v.regra === 'R8')?.mensagem).toBe('Ana: 0 de 15 plantões no mês.');
    expect(scenario({}, { plantoes_mes: 16 }, rules).find((v) => v.regra === 'R8')?.mensagem).toContain('de 16');
  });

  it('R8: quem não entra na escala não tem meta', () => {
    expect(scenario({}, { escalavel: 0 }).filter((v) => v.regra === 'R8')).toEqual([]);
  });

  it('R9: cobertura mínima por tipo de dia e função', () => {
    const coberturas = [
      { setor_id: 's1', turno_id: 'M', tipo_dia: 'sabado' as const, funcao: null, minimo: 1 },
      { setor_id: 's1', turno_id: 'M', tipo_dia: 'domingo' as const, funcao: 'Enfermeiro', minimo: 1 },
    ];
    const found = scenario({ coberturas, alocacoes: [at('2027-01-02', 'M'), at('2027-01-03', 'M')] });
    expect(days(found, 'R9')).not.toContain('2027-01-02');
    expect(days(found, 'R9')).toContain('2027-01-03');
  });

  it('R10: pedido pendente no dia', () => {
    const found = scenario({
      alocacoes: [at('2027-01-04', 'M')], indisponibilidades: [absence('pendente', '2027-01-04')],
    });
    expect(days(found, 'R10')).toEqual(['2027-01-04']);
    expect(found.find((v) => v.regra === 'R10')?.severidade).toBe('aviso');
  });
});

describe('volume', () => {
  it('valida 60 pessoas em um mês em menos de 200 ms', () => {
    const pessoas = Array.from({ length: 60 }, (_, i) => ({ ...ana, id: `p${i}` }));
    const alocacoes = pessoas.flatMap((p) => monthDays('2027-01').map((d) => at(d, 'M', { funcionario_id: p.id })));
    const coberturas = ['util', 'sabado', 'domingo'].map((tipo_dia) => ({
      setor_id: 's1', turno_id: 'M', tipo_dia: tipo_dia as 'util', funcao: null, minimo: 3,
    }));
    const start = performance.now();
    scenario({ pessoas, alocacoes, coberturas });
    expect(performance.now() - start).toBeLessThan(200);
  });
});
