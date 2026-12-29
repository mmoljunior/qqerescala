import { validate, type Allocation, type ScheduleData, type Violation, monthDays, shortDate, weekday } from '@qqerescala/regras';

export interface Sector {
  id: string;
  nome: string;
}

export interface CellVersion {
  funcionario_id: string;
  data: string;
  atualizado_em: string;
}

/** Resposta de `GET /api/escalas/:mes`. */
export interface Schedule extends ScheduleData {
  id: string;
  fechada: boolean;
  setores: Sector[];
  setores_geridos: string[];
  setores_publicados: string[];
  celulas: CellVersion[];
  faltas: Allocation[];
}

/** Texto da célula: falta com `Ft`, remanejamento com `R`. */
export function markOf(shifts: readonly string[], missed: readonly string[], moved: boolean): string {
  const worked = shifts.length ? `${shifts.join(' ')}${moved ? ' R' : ''}` : '';
  const absent = missed.length ? `Ft ${missed.join(' ')}` : '';
  return [worked, absent].filter(Boolean).join(' ');
}

export interface Cell {
  date: string;
  weekend: boolean;
  text: string;
  state: '' | 'shift' | 'absent' | 'warned' | 'wrong';
  label: string;
}

export interface Line {
  id: string;
  nome: string;
  cells: Cell[];
}

const ABSENCE = { folga: 'Fo', afastamento: 'Af', ferias: 'Fé', outro: 'Ou' } as const;
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export const key = (person: string, date: string): string => `${person}|${date}`;

/** `weekend` sombreia a coluna: sábado, domingo e feriado. */
export const columns = (month: string, holidays: readonly string[] = []) =>
  monthDays(month).map((date) => ({
    date,
    day: date.slice(8),
    name: holidays.includes(date) ? 'fer' : WEEKDAYS[weekday(date)],
    weekend: weekday(date) % 6 === 0 || holidays.includes(date),
  }));

/** Monta a grade de um setor (vazio: todos), com o pior problema de cada célula. */
export function buildLines(schedule: Schedule, violations: readonly Violation[], sector: string): Line[] {
  const codes = new Map(schedule.turnos.map((t) => [t.id, t.codigo]));
  const allocations = new Map<string, Allocation[]>();
  for (const a of schedule.alocacoes) {
    const k = key(a.funcionario_id, a.data);
    allocations.set(k, [...(allocations.get(k) ?? []), a]);
  }
  const severity = new Map<string, 'erro' | 'aviso'>();
  for (const v of violations) {
    if (!v.funcionario_id || !v.data) continue;
    const k = key(v.funcionario_id, v.data);
    if (severity.get(k) !== 'erro') severity.set(k, v.severidade);
  }
  const days = columns(schedule.ano_mes, schedule.feriados);
  return schedule.pessoas
    .filter(
      (p) =>
        !sector ||
        p.setores.includes(sector) ||
        schedule.alocacoes.some((a) => a.funcionario_id === p.id && a.setor_id === sector),
    )
    .map((person) => ({
      id: person.id,
      nome: person.nome,
      cells: days.map(({ date, weekend }) => {
        const k = key(person.id, date);
        const shifts = (allocations.get(k) ?? []).map((a) => codes.get(a.turno_id) ?? '?');
        const absence = schedule.indisponibilidades.find(
          (i) => i.funcionario_id === person.id && i.status === 'aprovada' && i.data_ini <= date && date <= i.data_fim,
        );
        const problem = severity.get(k);
        const mark = problem === 'erro' ? '!' : problem === 'aviso' ? '?' : '';
        const missed = (schedule.faltas ?? [])
          .filter((a) => a.funcionario_id === person.id && a.data === date)
          .map((a) => codes.get(a.turno_id) ?? '?');
        const moved = (allocations.get(k) ?? []).some((a) => a.remanejado);
        const text = markOf(shifts, missed, moved) || (absence ? ABSENCE[absence.tipo] : '');
        const state = problem === 'erro' ? 'wrong' : problem ? 'warned' : shifts.length ? 'shift' : absence || missed.length ? 'absent' : '';
        const what = shifts.length ? `turno ${shifts.join(' e ')}` : missed.length ? 'falta' : absence ? 'indisponível' : 'folga';
        const flag = (moved ? ', remanejamento' : '') + (problem ? `, com ${problem}` : '');
        return { date, weekend, text: text + mark, state, label: `${person.nome}, ${shortDate(date)}, ${what}${flag}` };
      }),
    }));
}

/** Quantas faltas de cobertura há em cada dia, no setor escolhido (vazio: todos). */
export function gaps(month: string, violations: readonly Violation[], sector: string): number[] {
  return monthDays(month).map(
    (date) => violations.filter((v) => v.regra === 'R9' && v.data === date && (!sector || v.setor_id === sector)).length,
  );
}

export interface SavedCell {
  funcionario_id: string;
  data: string;
  atualizado_em: string | null;
  alocacoes: Allocation[];
}

/** Troca na escala só a célula que a API devolveu, sem buscar o mês de novo. */
export function applyCell(schedule: Schedule, cell: SavedCell): Schedule {
  const mine = key(cell.funcionario_id, cell.data);
  const others = <T extends { funcionario_id: string; data: string }>(list: T[]) =>
    list.filter((i) => key(i.funcionario_id, i.data) !== mine);
  const { funcionario_id, data, atualizado_em } = cell;
  return {
    ...schedule,
    alocacoes: [...others(schedule.alocacoes), ...cell.alocacoes],
    celulas: [...others(schedule.celulas), ...(atualizado_em ? [{ funcionario_id, data, atualizado_em }] : [])],
  };
}

export function describeCell(schedule: Schedule, allocations: readonly Allocation[]): string {
  const code = (id: string) => schedule.turnos.find((t) => t.id === id)?.codigo ?? '?';
  const sector = (id: string) => schedule.setores.find((s) => s.id === id)?.nome ?? '?';
  return allocations.map((a) => `${code(a.turno_id)} (${sector(a.setor_id)})`).join(' e ') || 'folga';
}

/**
 * Avisos (R7 a R10) que a mudança de um dia cria em setor publicado, para pedir confirmação.
 * A carga do mês (R8) só conta quando passa a haver o aviso, porque o texto muda a cada turno.
 */
export function newWarnings(data: Schedule, person: string, date: string, entries: { turno_id: string; setor_id: string }[]): string[] {
  const replaced = (a: Schedule['alocacoes'][number]) =>
    a.funcionario_id === person && a.data === date && data.setores_geridos.includes(a.setor_id);
  const same = (a: { turno_id: string; setor_id: string }, b: { turno_id: string; setor_id: string }) =>
    a.turno_id === b.turno_id && a.setor_id === b.setor_id;
  const old = data.alocacoes.filter(replaced);
  const removed = old.filter((a) => !entries.some((e) => same(e, a)));
  const added = entries.filter((e) => !old.some((a) => same(e, a)));
  if (![...removed, ...added].some((e) => data.setores_publicados.includes(e.setor_id))) return [];

  const warnings = (alocacoes: Schedule['alocacoes']) => validate({ ...data, alocacoes }).filter((v) => v.severidade === 'aviso');
  const id = (v: Violation) => (v.regra === 'R8' ? `R8|${v.funcionario_id}` : v.mensagem);
  const before = new Set(warnings(data.alocacoes).map(id));
  return warnings([
    ...data.alocacoes.filter((a) => !replaced(a)),
    ...entries.map((e) => ({ funcionario_id: person, data: date, ...e })),
  ])
    // Falta de cobertura só preocupa no setor de onde alguém saiu.
    .filter((v) => !before.has(id(v)) && (v.regra !== 'R9' || removed.some((e) => e.setor_id === v.setor_id)))
    .map((v) => v.mensagem);
}
