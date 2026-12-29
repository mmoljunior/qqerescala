import { endTime, nextShift, weeks } from './calendar';

const shifts = [
  { id: 'm', codigo: 'M', nome: 'Manhã', inicio: '07:00', duracao_min: 360 },
  { id: 'n', codigo: 'N', nome: 'Noite', inicio: '19:00', duracao_min: 720 },
];
const entry = (data: string, turno_id: string) => ({ data, turno_id, setor_id: 's' });

describe('calendário', () => {
  it('monta semanas de domingo a sábado', () => {
    const month = weeks('2026-07');
    expect(month.every((w) => w.length === 7)).toBe(true);
    expect(month[0]).toEqual([null, null, null, '2026-07-01', '2026-07-02', '2026-07-03', '2026-07-04']);
  });

  it('o próximo turno é o primeiro que ainda não terminou, inclusive o que vira a noite', () => {
    const list = [entry('2026-07-02', 'm'), entry('2026-07-01', 'n')];
    expect(nextShift(list, shifts, new Date('2026-07-02T03:00:00'))?.data).toBe('2026-07-01');
    expect(nextShift(list, shifts, new Date('2026-07-02T08:00:00'))?.data).toBe('2026-07-02');
    expect(nextShift(list, shifts, new Date('2026-07-02T13:00:00'))).toBeNull();
  });

  it('calcula o horário de fim', () => {
    expect(endTime('19:00', 720)).toBe('07:00');
  });
});
