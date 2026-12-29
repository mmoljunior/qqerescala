import { addDays, dayNumber, dayType, monthDays, shortDate, weekday } from './calendario';
import type { DayType } from './calendario';
import type { RegimeType, Weekend } from './tipos';

export const ABSENCE_TYPES = ['folga', 'afastamento', 'ferias', 'outro'] as const;
export type AbsenceType = (typeof ABSENCE_TYPES)[number];

export const ABSENCE_STATUS = ['pendente', 'aprovada', 'recusada'] as const;
export type AbsenceStatus = (typeof ABSENCE_STATUS)[number];

export interface ShiftInfo {
  id: string;
  codigo: string;
  inicio: string;
  duracao_min: number;
}

export interface RegimeInfo {
  id: string;
  tipo: RegimeType;
  horas_dia_min: number | null;
  max_dia_min: number;
  plantoes_mes: number | null;
  descanso_min_h: number | null;
  max_dias_seguidos: number | null;
  turnos: string[];
}

export interface Person {
  id: string;
  nome: string;
  funcao: string;
  regime_id: string | null;
  fim_de_semana: Weekend;
  max_fds_mes: number | null;
  plantoes_mes: number | null;
  /** 0: aparece nos cálculos, mas não tem meta. */
  escalavel: number;
  setores: string[];
  /** Desempate da sugestão. */
  matricula?: string;
  setor_principal?: string | null;
}

export interface Allocation {
  funcionario_id: string;
  data: string;
  turno_id: string;
  setor_id: string;
  /** Criada por um remanejamento: dispensa a R1. */
  remanejado?: boolean;
}

export interface Absence {
  funcionario_id: string;
  tipo: AbsenceType;
  data_ini: string;
  data_fim: string;
  status: AbsenceStatus;
}

export interface Coverage {
  setor_id: string;
  turno_id: string;
  tipo_dia: DayType;
  funcao: string | null;
  minimo: number;
}

export interface ScheduleData {
  ano_mes: string;
  tolerancia_h: number;
  feriado_fds: boolean;
  feriados: string[];
  turnos: ShiftInfo[];
  regimes: RegimeInfo[];
  pessoas: Person[];
  alocacoes: Allocation[];
  /** Alocações do fim do mês anterior, para descanso e dias seguidos na virada. */
  anteriores: Allocation[];
  indisponibilidades: Absence[];
  coberturas: Coverage[];
}

export type Rule = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9' | 'R10';

export interface Violation {
  regra: Rule;
  severidade: 'erro' | 'aviso';
  mensagem: string;
  funcionario_id?: string;
  data?: string;
  setor_id?: string;
}

const ERRORS: readonly Rule[] = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'];

interface Slot extends Allocation {
  dia: number;
  /** Minutos desde 1970. */
  ini: number;
  fim: number;
}

const covers = (absence: Absence, date: string): boolean => absence.data_ini <= date && date <= absence.data_fim;

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

export function validate(data: ScheduleData): Violation[] {
  const found: Violation[] = [];
  const add = (regra: Rule, mensagem: string, where: Partial<Violation> = {}): void => {
    found.push({ regra, severidade: ERRORS.includes(regra) ? 'erro' : 'aviso', mensagem, ...where });
  };

  const holidays = new Set(data.feriados);
  const shifts = new Map(data.turnos.map((t) => [t.id, t]));
  const regimes = new Map(data.regimes.map((r) => [r.id, r]));
  const days = monthDays(data.ano_mes);
  const first = days[0];
  const absences = groupBy(data.indisponibilidades, (a) => a.funcionario_id);
  const slots = groupBy([...data.anteriores, ...data.alocacoes], (a) => a.funcionario_id);

  for (const person of data.pessoas) {
    const regime = person.regime_id ? regimes.get(person.regime_id) : undefined;
    const mine: Slot[] = (slots.get(person.id) ?? [])
      .flatMap((a) => {
        const shift = shifts.get(a.turno_id);
        if (!shift) return [];
        const dia = dayNumber(a.data);
        const ini = dia * 1440 + Number(shift.inicio.slice(0, 2)) * 60 + Number(shift.inicio.slice(3));
        return [{ ...a, dia, ini, fim: ini + shift.duracao_min }];
      })
      .sort((a, b) => a.ini - b.ini);
    const current = mine.filter((s) => s.data >= first);
    const own = absences.get(person.id) ?? [];
    const approved = own.filter((a) => a.status === 'aprovada');
    const pending = own.filter((a) => a.status === 'pendente');
    const at = (s: Slot): Partial<Violation> => ({ funcionario_id: person.id, data: s.data, setor_id: s.setor_id });
    const who = (s: Slot): string => `${person.nome}, ${shortDate(s.data)}:`;

    for (const s of current) {
      if (!s.remanejado && !person.setores.includes(s.setor_id)) add('R1', `${who(s)} setor sem vínculo.`, at(s));
      if (approved.some((a) => covers(a, s.data))) add('R2', `${who(s)} há indisponibilidade aprovada.`, at(s));
      if (regime && !regime.turnos.includes(s.turno_id)) add('R3', `${who(s)} turno fora do regime.`, at(s));
      if (pending.some((a) => covers(a, s.data))) add('R10', `${who(s)} há pedido pendente.`, at(s));
    }

    checkOverlapAndRest(mine, first, regime, who, at, add);
    if (person.fim_de_semana !== 'sim') checkWeekends(person, current, holidays, data.feriado_fds, who, at, add);
    if (regime?.max_dias_seguidos) checkStreak(mine, first, regime.max_dias_seguidos, who, at, add);
    if (regime && person.escalavel) {
      checkWorkload(person, regime, current, approved, days, holidays, data.tolerancia_h, add);
    }
  }

  checkCoverage(data, days, holidays, add);
  return found;
}

/**
 * O que pesa na publicação de um setor: a cobertura dele, os problemas nos turnos dele ou em dia em que
 * a pessoa trabalha nele, e os do mês de quem é do setor.
 */
export function sectorViolations(data: ScheduleData, sector: string, found: readonly Violation[] = validate(data)): Violation[] {
  const there = new Set(data.alocacoes.filter((a) => a.setor_id === sector).map((a) => `${a.funcionario_id}|${a.data}`));
  const members = new Set(data.pessoas.filter((p) => p.setores.includes(sector)).map((p) => p.id));
  return found.filter((v) => {
    if (v.setor_id === sector) return true;
    if (!v.funcionario_id) return false;
    return v.data ? there.has(`${v.funcionario_id}|${v.data}`) : members.has(v.funcionario_id);
  });
}

type Add = (regra: Rule, mensagem: string, where?: Partial<Violation>) => void;
type At = (s: Slot) => Partial<Violation>;
type Who = (s: Slot) => string;

/** R4 e R5. `mine` vem ordenado pelo início; só o turno posterior, se for deste mês, é apontado. */
function checkOverlapAndRest(mine: Slot[], first: string, regime: RegimeInfo | undefined, who: Who, at: At, add: Add): void {
  const rest = (regime?.descanso_min_h ?? 0) * 60;
  const perDay = new Map<number, number>();
  let latest: Slot | undefined; // o turno já visto que termina mais tarde
  let previousDayEnd = -Infinity; // fim mais tardio entre os dias anteriores ao atual
  for (const s of mine) {
    if (latest && s.dia !== latest.dia) previousDayEnd = latest.fim;
    const total = (perDay.get(s.dia) ?? 0) + s.fim - s.ini;
    perDay.set(s.dia, total);
    if (s.data >= first) {
      if (latest && s.ini < latest.fim) add('R4', `${who(s)} dois turnos no mesmo horário.`, at(s));
      else if (rest && s.ini - previousDayEnd < rest) add('R5', `${who(s)} descanso menor que ${rest / 60}h.`, at(s));
      if (regime && total > regime.max_dia_min) {
        add('R5', `${who(s)} mais de ${regime.max_dia_min / 60}h no dia.`, at(s));
      }
    }
    if (!latest || s.fim >= latest.fim) latest = s;
  }
}

/** Fim de semana é identificado pelo sábado; feriado em dia útil conta sozinho quando configurado. */
function weekendKey(date: string, holidays: ReadonlySet<string>, holidayCounts: boolean): string | null {
  const day = weekday(date);
  if (day === 6) return date;
  if (day === 0) return addDays(date, -1);
  return holidayCounts && holidays.has(date) ? date : null;
}

function checkWeekends(
  person: Person, current: Slot[], holidays: ReadonlySet<string>, holidayCounts: boolean, who: Who, at: At, add: Add,
): void {
  const worked: string[] = [];
  for (const s of current) {
    const key = weekendKey(s.data, holidays, holidayCounts);
    if (!key) continue;
    if (!worked.includes(key)) worked.push(key);
    if (person.fim_de_semana === 'nao') add('R6', `${who(s)} não trabalha em fim de semana.`, at(s));
    else if (person.max_fds_mes !== null && worked.indexOf(key) >= person.max_fds_mes) {
      add('R6', `${who(s)} passa de ${person.max_fds_mes} fim(ns) de semana no mês.`, at(s));
    }
  }
}

function checkStreak(mine: Slot[], first: string, max: number, who: Who, at: At, add: Add): void {
  let previous = -Infinity;
  let streak = 0;
  for (const s of mine) {
    if (s.dia === previous) continue;
    streak = s.dia === previous + 1 ? streak + 1 : 1;
    previous = s.dia;
    if (streak > max && s.data >= first) add('R7', `${who(s)} ${streak} dias seguidos.`, at(s));
  }
}

/** Meta do mês. Indisponibilidades aprovadas abatem a meta dos dias cobertos. */
export function monthTarget(
  person: Person, regime: RegimeInfo, approved: readonly Absence[], days: readonly string[], holidays: ReadonlySet<string>,
): number {
  const absent = (date: string): boolean => approved.some((a) => covers(a, date));
  if (regime.tipo === 'jornada') {
    const working = days.filter((d) => dayType(d, holidays) === 'util' && !absent(d));
    return working.length * (regime.horas_dia_min ?? 0);
  }
  const shifts = person.plantoes_mes ?? regime.plantoes_mes ?? 0;
  return Math.round((shifts * days.filter((d) => !absent(d)).length) / days.length);
}

function checkWorkload(
  person: Person, regime: RegimeInfo, current: Slot[], approved: Absence[], days: string[],
  holidays: ReadonlySet<string>, tolerance: number, add: Add,
): void {
  const target = monthTarget(person, regime, approved, days, holidays);
  const where = { funcionario_id: person.id };
  if (regime.tipo === 'plantao') {
    if (current.length !== target) add('R8', `${person.nome}: ${current.length} de ${target} plantões no mês.`, where);
    return;
  }
  const worked = current.reduce((sum, s) => sum + s.fim - s.ini, 0);
  if (Math.abs(worked - target) > tolerance * 60) {
    add('R8', `${person.nome}: ${worked / 60}h de ${target / 60}h no mês.`, where);
  }
}

function checkCoverage(data: ScheduleData, days: string[], holidays: ReadonlySet<string>, add: Add): void {
  const functions = new Map(data.pessoas.map((p) => [p.id, p.funcao.toLowerCase()]));
  const present = groupBy(data.alocacoes, (a) => `${a.data}|${a.setor_id}|${a.turno_id}`);
  const codes = new Map(data.turnos.map((t) => [t.id, t.codigo]));
  for (const date of days) {
    const type = dayType(date, holidays);
    for (const c of data.coberturas) {
      if (c.tipo_dia !== type) continue;
      const people = present.get(`${date}|${c.setor_id}|${c.turno_id}`) ?? [];
      const role = c.funcao?.toLowerCase();
      const count = role ? people.filter((a) => functions.get(a.funcionario_id) === role).length : people.length;
      if (count < c.minimo) {
        const what = `turno ${codes.get(c.turno_id) ?? '?'}${c.funcao ? ` (${c.funcao})` : ''}`;
        add('R9', `${shortDate(date)}: ${what} com ${count} de ${c.minimo}.`, { data: date, setor_id: c.setor_id });
      }
    }
  }
}
