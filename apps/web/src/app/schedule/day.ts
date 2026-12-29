import { dayType } from '@qqerescala/regras';
import type { Schedule } from './grid';

export interface DayPerson {
  id: string;
  nome: string;
  missed: boolean;
  moved: boolean;
}

export interface DayShift {
  id: string;
  title: string;
  /** "1 de 2" quando falta gente para o mínimo. */
  gap: string;
  people: DayPerson[];
}

export interface DaySector {
  id: string;
  nome: string;
  published: boolean;
  shifts: DayShift[];
}

/** Quem está em cada setor gerido e turno do dia, com faltas e vagas. */
export function dayView(schedule: Schedule, date: string): DaySector[] {
  const people = new Map(schedule.pessoas.map((p) => [p.id, p as unknown as { nome: string; funcao: string }]));
  const type = dayType(date, new Set(schedule.feriados));
  return schedule.setores
    .filter((s) => schedule.setores_geridos.includes(s.id))
    .map((sector) => ({
      id: sector.id,
      nome: sector.nome,
      published: schedule.setores_publicados.includes(sector.id),
      shifts: schedule.turnos.flatMap((shift) => {
        const info = shift as unknown as { codigo: string; nome: string };
        const here = (a: { data: string; turno_id: string; setor_id: string }) =>
          a.data === date && a.turno_id === shift.id && a.setor_id === sector.id;
        const working = schedule.alocacoes.filter(here);
        const entry = (id: string, missed: boolean, moved: boolean) => ({ id, nome: people.get(id)?.nome ?? '?', missed, moved });
        const list = [
          ...schedule.faltas.filter(here).map((a) => entry(a.funcionario_id, true, false)),
          ...working.map((a) => entry(a.funcionario_id, false, !!a.remanejado)),
        ].sort((a, b) => a.nome.localeCompare(b.nome));
        const short = schedule.coberturas
          .filter((c) => c.setor_id === sector.id && c.turno_id === shift.id && c.tipo_dia === type)
          .map((c) => {
            const role = c.funcao?.toLowerCase();
            const count = role
              ? working.filter((a) => people.get(a.funcionario_id)?.funcao.toLowerCase() === role).length
              : working.length;
            return count < c.minimo ? `${count} de ${c.minimo}${c.funcao ? ` (${c.funcao})` : ''}` : '';
          })
          .filter(Boolean)
          .join(', ');
        return list.length || short ? [{ id: shift.id, title: `${info.codigo}, ${info.nome}`, gap: short, people: list }] : [];
      }),
    }));
}
