/** Datas sempre em `YYYY-MM-DD`; as contas são em UTC para o fuso do aparelho não mudar o dia. */
const DAY = 86_400_000;

const toTime = (date: string): number => Date.parse(`${date}T00:00:00Z`);

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = toTime(value);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export const isMonth = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Número do dia desde 1970, para medir distâncias. */
export const dayNumber = (date: string): number => toTime(date) / DAY;

export const addDays = (date: string, days: number): string =>
  new Date(toTime(date) + days * DAY).toISOString().slice(0, 10);

/** 0 é domingo e 6 é sábado. */
export const weekday = (date: string): number => new Date(toTime(date)).getUTCDay();

export function monthDays(month: string): string[] {
  const [year, number] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export const DAY_TYPES = ['util', 'sabado', 'domingo', 'feriado'] as const;
export type DayType = (typeof DAY_TYPES)[number];

export function dayType(date: string, holidays: ReadonlySet<string>): DayType {
  if (holidays.has(date)) return 'feriado';
  const day = weekday(date);
  return day === 0 ? 'domingo' : day === 6 ? 'sabado' : 'util';
}

export const shortDate = (date: string): string => `${date.slice(8)}/${date.slice(5, 7)}`;
