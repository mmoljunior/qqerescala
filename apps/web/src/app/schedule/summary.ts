import { addDays, monthDays, monthTarget, weekday } from '@qqerescala/regras';
import type { Schedule } from './grid';

export interface SummaryLine {
  id: string;
  nome: string;
  done: string;
  goal: string;
  weekends: number;
  missed: number;
}

/** Horas ou plantões, meta, fins de semana e faltas de quem é do setor. */
export function summarize(schedule: Schedule, sector: string): SummaryLine[] {
  const days = monthDays(schedule.ano_mes);
  const holidays = new Set(schedule.feriados);
  const duration = new Map(schedule.turnos.map((t) => [t.id, t.duracao_min]));
  return schedule.pessoas
    .filter((p) => !sector || p.setores.includes(sector))
    .map((person) => {
      const mine = schedule.alocacoes.filter((a) => a.funcionario_id === person.id);
      const regime = schedule.regimes.find((r) => r.id === person.regime_id);
      const approved = schedule.indisponibilidades.filter((i) => i.funcionario_id === person.id && i.status === 'aprovada');
      const shifts = regime?.tipo === 'plantao';
      const unit = (value: number) => (shifts ? `${value} plantões` : `${value}h`);
      const worked = mine.reduce((sum, a) => sum + (duration.get(a.turno_id) ?? 0), 0) / 60;
      const saturdays = mine
        .filter((a) => weekday(a.data) % 6 === 0)
        .map((a) => (weekday(a.data) === 6 ? a.data : addDays(a.data, -1)));
      return {
        id: person.id,
        nome: person.nome,
        done: unit(shifts ? mine.length : worked),
        // Na jornada a meta vem em minutos; no plantão, em número de plantões.
        goal: regime && person.escalavel ? unit(monthTarget(person, regime, approved, days, holidays) / (shifts ? 1 : 60)) : 'sem meta',
        weekends: new Set(saturdays).size,
        missed: schedule.faltas.filter((a) => a.funcionario_id === person.id).length,
      };
    });
}
