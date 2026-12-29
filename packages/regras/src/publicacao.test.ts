import { describe, expect, it } from 'vitest';
import { type ScheduleData, sectorViolations } from './escala';

const data: ScheduleData = {
  ano_mes: '2099-01',
  tolerancia_h: 0,
  feriado_fds: false,
  feriados: [],
  turnos: [],
  regimes: [],
  pessoas: [
    { id: 'p', nome: 'P', funcao: 'x', regime_id: null, fim_de_semana: 'sim', max_fds_mes: null, plantoes_mes: null, escalavel: 1, setores: ['a'] },
  ],
  alocacoes: [{ funcionario_id: 'p', data: '2099-01-05', turno_id: 'm', setor_id: 'a' }],
  anteriores: [],
  indisponibilidades: [],
  coberturas: [],
};

const problem = (where: object) => ({ regra: 'R4' as const, severidade: 'erro' as const, mensagem: 'm', ...where });

describe('problemas que pesam na publicação', () => {
  it('pega o setor, o dia em que a pessoa está nele e o mês de quem é dele', () => {
    const found = [
      problem({ setor_id: 'a' }),
      problem({ setor_id: 'b', funcionario_id: 'p', data: '2099-01-05' }),
      problem({ funcionario_id: 'p' }),
    ];
    expect(sectorViolations(data, 'a', found)).toHaveLength(3);
  });

  it('ignora o que é só de outro setor', () => {
    const found = [problem({ setor_id: 'b' }), problem({ setor_id: 'b', funcionario_id: 'p', data: '2099-01-09' })];
    expect(sectorViolations(data, 'a', found)).toEqual([]);
  });
});
