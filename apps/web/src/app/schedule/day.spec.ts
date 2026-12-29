import { dayView } from './day';
import type { Schedule } from './grid';

const schedule = {
  ano_mes: '2026-07',
  setores: [{ id: 's', nome: 'Triagem' }],
  setores_geridos: ['s'],
  setores_publicados: ['s'],
  feriados: [],
  turnos: [{ id: 'm', codigo: 'M', nome: 'Manhã', inicio: '07:00', duracao_min: 360 }],
  pessoas: [{ id: 'a', nome: 'Ana', funcao: 'Técnica' }, { id: 'b', nome: 'Bia', funcao: 'Técnica' }],
  alocacoes: [{ funcionario_id: 'b', data: '2026-07-01', turno_id: 'm', setor_id: 's', remanejado: true }],
  faltas: [{ funcionario_id: 'a', data: '2026-07-01', turno_id: 'm', setor_id: 's' }],
  coberturas: [{ setor_id: 's', turno_id: 'm', tipo_dia: 'util', funcao: null, minimo: 2 }],
} as unknown as Schedule;

describe('escala do dia', () => {
  it('mostra por setor e turno quem está, quem faltou e a vaga', () => {
    const [sector] = dayView(schedule, '2026-07-01');
    expect(sector.nome).toBe('Triagem');
    expect(sector.shifts).toEqual([
      {
        id: 'm', title: 'M, Manhã', gap: '1 de 2',
        people: [
          { id: 'a', nome: 'Ana', missed: true, moved: false },
          { id: 'b', nome: 'Bia', missed: false, moved: true },
        ],
      },
    ]);
  });
});
