import { validate } from '@qqerescala/regras';
import { describe, expect, it } from 'vitest';
import { type Schedule, applyCell, buildLines, describeCell, gaps, markOf, newWarnings } from './grid';

const person = {
  id: 'ana', nome: 'Ana', funcao: 'Técnico', regime_id: null, fim_de_semana: 'sim' as const,
  max_fds_mes: null, plantoes_mes: null, escalavel: 1, setores: ['s1'],
};

const schedule: Schedule = {
  id: 'e', fechada: false, ano_mes: '2027-01', tolerancia_h: 6, feriado_fds: false, feriados: [],
  setores: [{ id: 's1', nome: 'Clínica' }], setores_geridos: ['s1'], setores_publicados: [], faltas: [], celulas: [],
  turnos: [{ id: 'm', codigo: 'M', inicio: '07:00', duracao_min: 360 }],
  regimes: [], pessoas: [person, { ...person, id: 'bia', nome: 'Bia', setores: ['s2'] }],
  alocacoes: [{ funcionario_id: 'ana', data: '2027-01-04', turno_id: 'm', setor_id: 's1' }],
  anteriores: [],
  indisponibilidades: [{ funcionario_id: 'ana', tipo: 'ferias', data_ini: '2027-01-05', data_fim: '2027-01-05', status: 'aprovada' }],
  coberturas: [{ setor_id: 's1', turno_id: 'm', tipo_dia: 'util', funcao: null, minimo: 1 }],
};

describe('grade', () => {
  it('mostra turno e indisponibilidade, só com quem é do setor', () => {
    const lines = buildLines(schedule, validate(schedule), 's1');
    expect(lines.map((l) => l.nome)).toEqual(['Ana']);
    expect(lines[0].cells[3]).toMatchObject({ text: 'M', state: 'shift', label: 'Ana, 04/01, turno M' });
    expect(lines[0].cells[4]).toMatchObject({ text: 'Fé', state: 'absent' });
  });

  it('marca o erro com texto, não só com cor', () => {
    const wrong: Schedule = {
      ...schedule,
      alocacoes: [{ funcionario_id: 'ana', data: '2027-01-05', turno_id: 'm', setor_id: 's1' }],
    };
    expect(buildLines(wrong, validate(wrong), 's1')[0].cells[4]).toMatchObject({
      text: 'M!', state: 'wrong', label: 'Ana, 05/01, turno M, com erro',
    });
  });

  it('conta as faltas de cobertura por dia', () => {
    const counts = gaps('2027-01', validate(schedule), 's1');
    expect(counts[3]).toBe(0);
    expect(counts[4]).toBe(1);
  });
});

describe('célula que mudou', () => {
  const cell = {
    funcionario_id: 'ana', data: '2027-01-04', atualizado_em: 'v2',
    alocacoes: [{ funcionario_id: 'ana', data: '2027-01-04', turno_id: 'm', setor_id: 's1' }],
  };

  it('substitui só aquele dia e guarda a versão', () => {
    const next = applyCell({ ...schedule, alocacoes: [] }, cell);
    expect(next.alocacoes).toEqual(cell.alocacoes);
    expect(next.celulas).toEqual([{ funcionario_id: 'ana', data: '2027-01-04', atualizado_em: 'v2' }]);
    expect(applyCell(next, { ...cell, atualizado_em: null, alocacoes: [] })).toMatchObject({ alocacoes: [], celulas: [] });
  });

  it('descreve o que está gravado', () => {
    expect(describeCell(schedule, cell.alocacoes)).toBe('M (Clínica)');
    expect(describeCell(schedule, [])).toBe('folga');
  });
});

describe('avisos de um ajuste', () => {
  const published: Schedule = {
    ...schedule,
    setores_publicados: ['s1'],
    coberturas: [{ setor_id: 's1', turno_id: 'm', tipo_dia: 'util', funcao: null, minimo: 1 }],
  };
  const kept = [{ turno_id: 'm', setor_id: 's1' }];

  it('aponta só o que a mudança cria', () => {
    expect(newWarnings(published, 'ana', '2027-01-04', [])).toEqual(['04/01: turno M com 0 de 1.']);
    expect(newWarnings(published, 'ana', '2027-01-04', kept)).toEqual([]);
    expect(newWarnings(published, 'ana', '2027-01-05', kept)).toEqual([]);
  });

  it('em rascunho não pede confirmação', () => {
    expect(newWarnings({ ...published, setores_publicados: [] }, 'ana', '2027-01-04', [])).toEqual([]);
  });
});

describe('marcas da célula', () => {
  it('falta e remanejamento têm letra, não só cor', () => {
    expect(markOf(['M'], [], false)).toBe('M');
    expect(markOf(['M'], [], true)).toBe('M R');
    expect(markOf([], ['M'], false)).toBe('Ft M');
  });
});
