import { monthDays, weekday } from '@qqerescala/regras';

export interface Shift {
  id: string;
  codigo: string;
  nome: string;
  inicio: string;
  duracao_min: number;
}

export interface Entry {
  data: string;
  turno_id: string;
  setor_id: string;
}

export function weeks(month: string): (string | null)[][] {
  const days = monthDays(month);
  const cells: (string | null)[] = [...Array<null>(weekday(days[0])).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export function endTime(start: string, minutes: number): string {
  const total = (Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + minutes) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** O primeiro turno, em ordem de início, que ainda não terminou no relógio do aparelho. */
export function nextShift(entries: readonly Entry[], shifts: readonly Shift[], now: Date): Entry | null {
  const starts = (e: Entry) => {
    const shift = shifts.find((s) => s.id === e.turno_id);
    const start = new Date(`${e.data}T${shift?.inicio ?? '00:00'}:00`).getTime();
    return { e, start, end: start + (shift?.duracao_min ?? 0) * 60_000 };
  };
  const open = entries.map(starts).filter((x) => x.end > now.getTime());
  return open.sort((a, b) => a.start - b.start)[0]?.e ?? null;
}
