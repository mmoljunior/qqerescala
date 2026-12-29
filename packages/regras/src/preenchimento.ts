/**
 * Geradores de escala: cópia do mês anterior, padrão 12x36 e sugestão. Todos devolvem só o que
 * acrescentar, um turno por pessoa por dia, sem criar erro (R1 a R6) nem usar dia com pedido pendente.
 */
import { addDays, dayNumber, dayType, monthDays, weekday } from './calendario';
import { type Allocation, type Person, type ScheduleData, monthTarget, validate } from './escala';

export interface Vacancy {
  data: string;
  turno_id: string;
  faltam: number;
  motivo: string;
}

/** O que cada pessoa já tem, atualizado a cada turno acrescentado. */
class Draft {
  readonly added: Allocation[] = [];
  private readonly own = new Map<string, Allocation[]>();
  private readonly before = new Map<string, Allocation[]>();

  constructor(readonly data: ScheduleData) {
    for (const a of data.alocacoes) this.push(this.own, a);
    for (const a of data.anteriores) this.push(this.before, a);
  }

  private push(map: Map<string, Allocation[]>, a: Allocation): void {
    const list = map.get(a.funcionario_id);
    if (list) list.push(a);
    else map.set(a.funcionario_id, [a]);
  }

  shifts(person: string): readonly Allocation[] {
    return this.own.get(person) ?? [];
  }

  /** Dia livre e sem indisponibilidade aprovada ou pedido pendente. */
  free(person: string, date: string): boolean {
    return (
      !this.shifts(person).some((a) => a.data === date) &&
      !this.data.indisponibilidades.some(
        (i) => i.funcionario_id === person && i.status !== 'recusada' && i.data_ini <= date && date <= i.data_fim,
      )
    );
  }

  /** Verdadeiro se o turno não acrescenta erro aos que a pessoa já tem. */
  fits(person: Person, entry: Allocation): boolean {
    const count = (alocacoes: Allocation[]) =>
      validate({
        ...this.data,
        pessoas: [person],
        alocacoes,
        anteriores: this.before.get(person.id) ?? [],
        coberturas: [],
      }).filter((v) => v.severidade === 'erro').length;
    const current = [...this.shifts(person.id)];
    return count([...current, entry]) === count(current);
  }

  take(entry: Allocation): void {
    this.added.push(entry);
    this.push(this.own, entry);
  }

  /** Acrescenta se couber. */
  offer(person: Person, entry: Allocation): boolean {
    if (!this.free(person.id, entry.data) || !this.fits(person, entry)) return false;
    this.take(entry);
    return true;
  }
}

const eligible = (data: ScheduleData, sector: string): Person[] =>
  data.pessoas.filter((p) => p.escalavel && p.setores.includes(sector));

/** A data do mês anterior no mesmo dia da semana e na mesma posição; o quinto usa o quarto. */
function sourceDate(date: string): string {
  const first = `${date.slice(0, 7)}-01`;
  const previous = addDays(first, -1).slice(0, 7);
  const same = monthDays(previous).filter((d) => weekday(d) === weekday(date));
  const position = Math.floor((Number(date.slice(8)) - 1) / 7);
  return same[Math.min(position, same.length - 1)];
}

export function copyPrevious(data: ScheduleData, sector: string): Allocation[] {
  const draft = new Draft(data);
  const holidays = new Set(data.feriados);
  const people = eligible(data, sector);
  for (const date of monthDays(data.ano_mes)) {
    if (holidays.has(date)) continue;
    const source = sourceDate(date);
    for (const person of people) {
      const old = data.anteriores.find((a) => a.funcionario_id === person.id && a.data === source && a.setor_id === sector);
      if (old) draft.offer(person, { funcionario_id: person.id, data: date, turno_id: old.turno_id, setor_id: sector });
    }
  }
  return draft.added;
}

export interface Pattern {
  funcionario_id: string;
  turno_id: string;
  setor_id: string;
  inicio: string;
}

export function applyPattern(data: ScheduleData, pattern: Pattern): Allocation[] {
  const draft = new Draft(data);
  const person = eligible(data, pattern.setor_id).find((p) => p.id === pattern.funcionario_id);
  if (!person) return [];
  const start = dayNumber(pattern.inicio);
  for (const date of monthDays(data.ano_mes)) {
    const offset = dayNumber(date) - start;
    if (offset < 0 || offset % 2) continue;
    const { funcionario_id, turno_id, setor_id } = pattern;
    draft.offer(person, { funcionario_id, data: date, turno_id, setor_id });
  }
  return draft.added;
}

interface Need {
  data: string;
  turno_id: string;
  funcao: string | null;
  faltam: number;
}

export function suggest(data: ScheduleData, sector: string): { alocacoes: Allocation[]; vagas: Vacancy[] } {
  const draft = new Draft(data);
  const holidays = new Set(data.feriados);
  const days = monthDays(data.ano_mes);
  const people = eligible(data, sector).sort((a, b) => (a.matricula ?? a.id).localeCompare(b.matricula ?? b.id));
  const shifts = new Map(data.turnos.map((t) => [t.id, t]));
  const regimes = new Map(data.regimes.map((r) => [r.id, r]));
  const regimeOf = (p: Person) => (p.regime_id ? regimes.get(p.regime_id) : undefined);
  const role = new Map(data.pessoas.map((p) => [p.id, p.funcao.toLowerCase()]));
  const does = (p: Person, shift: string) => regimeOf(p)?.turnos.includes(shift) ?? true;

  // Meta do mês de cada pessoa: minutos na jornada, plantões no plantão.
  const goals = new Map(
    people.map((p) => {
      const regime = regimeOf(p);
      const approved = data.indisponibilidades.filter((i) => i.funcionario_id === p.id && i.status === 'aprovada');
      return [p.id, regime ? monthTarget(p, regime, approved, days, holidays) : 0];
    }),
  );
  const load = (p: Person): number =>
    regimeOf(p)?.tipo === 'plantao'
      ? draft.shifts(p.id).length
      : draft.shifts(p.id).reduce((sum, a) => sum + (shifts.get(a.turno_id)?.duracao_min ?? 0), 0);
  const ratio = (p: Person): number => (goals.get(p.id) ? load(p) / goals.get(p.id)! : 1);
  const weekends = (p: Person): number => draft.shifts(p.id).filter((a) => weekday(a.data) % 6 === 0).length;
  const streak = (p: Person, date: string): number => {
    const worked = new Set(draft.shifts(p.id).map((a) => a.data));
    let count = 0;
    while (worked.has(addDays(date, -count - 1))) count++;
    return count;
  };

  const needs: (Need & { candidates: number })[] = days.flatMap((date) =>
    data.coberturas
      .filter((c) => c.setor_id === sector && c.tipo_dia === dayType(date, holidays))
      .flatMap((c) => {
        const wanted = c.funcao?.toLowerCase() ?? null;
        const present = data.alocacoes.filter(
          (a) => a.data === date && a.turno_id === c.turno_id && a.setor_id === sector && (!wanted || role.get(a.funcionario_id) === wanted),
        ).length;
        const faltam = c.minimo - present;
        const candidates = people.filter(
          (p) => (!wanted || role.get(p.id) === wanted) && does(p, c.turno_id) && draft.free(p.id, date),
        ).length;
        return faltam > 0 ? [{ data: date, turno_id: c.turno_id, funcao: wanted, faltam, candidates }] : [];
      }),
  );
  // Mais escassas primeiro; depois fim de semana e turno da noite.
  const night = (id: string) => ((shifts.get(id)?.inicio ?? '') >= '18:00' ? 0 : 1);
  needs.sort(
    (a, b) =>
      a.candidates - b.candidates ||
      Number(weekday(a.data) % 6 !== 0) - Number(weekday(b.data) % 6 !== 0) ||
      night(a.turno_id) - night(b.turno_id) ||
      a.data.localeCompare(b.data) ||
      a.turno_id.localeCompare(b.turno_id),
  );

  const vagas: Vacancy[] = [];
  for (const need of needs) {
    let left = need.faltam;
    const able = people.filter((p) => (!need.funcao || role.get(p.id) === need.funcao) && does(p, need.turno_id));
    const ranked = able
      .map((p) => ({ p, key: [ratio(p), weekends(p), streak(p, need.data)] }))
      .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2]);
    for (const { p } of ranked) {
      if (!left) break;
      if (draft.offer(p, { funcionario_id: p.id, data: need.data, turno_id: need.turno_id, setor_id: sector })) left--;
    }
    if (!left) continue;
    const motivo = !able.length
      ? 'ninguém do setor tem este turno no regime ou a função pedida'
      : able.every((p) => !draft.free(p.id, need.data))
        ? 'todos já escalados ou indisponíveis'
        : 'ninguém pode sem quebrar descanso, horas do dia ou fim de semana';
    vagas.push({ data: need.data, turno_id: need.turno_id, faltam: left, motivo });
  }
  vagas.sort((a, b) => a.data.localeCompare(b.data) || a.turno_id.localeCompare(b.turno_id));

  // Completa a meta de quem tem este como setor principal, nos dias com menos gente.
  const crowd = (date: string) => [...data.alocacoes, ...draft.added].filter((a) => a.data === date && a.setor_id === sector).length;
  for (const person of people) {
    const regime = regimeOf(person);
    if (!regime || person.setor_principal !== sector) continue;
    const goal = goals.get(person.id)!;
    const margin = regime.tipo === 'plantao' ? 0 : data.tolerancia_h * 60;
    const open = days.filter((d) => regime.tipo === 'plantao' || dayType(d, holidays) === 'util');
    const tried = new Set<string>();
    while (load(person) < goal - margin) {
      const date = open
        .filter((d) => !tried.has(d) && draft.free(person.id, d))
        .sort((a, b) => crowd(a) - crowd(b) || streak(person, a) - streak(person, b) || a.localeCompare(b))[0];
      if (!date) break;
      tried.add(date);
      regime.turnos.some((turno_id) => draft.offer(person, { funcionario_id: person.id, data: date, turno_id, setor_id: sector }));
    }
  }
  return { alocacoes: draft.added, vagas };
}
