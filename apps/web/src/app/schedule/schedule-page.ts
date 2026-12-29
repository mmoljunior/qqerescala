import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { type Violation, shortDate, validate } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { type ApiFailure, toFailure } from '../core/session';
import { type Schedule, buildLines, columns, gaps, key } from './grid';

interface Entry {
  turno_id: string;
  setor_id: string;
}

interface Editing {
  person: string;
  date: string;
  entries: Entry[];
}

const currentMonth = (): string => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
};

@Component({
  selector: 'app-schedule-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './schedule-page.html',
})
export class SchedulePage {
  private readonly http = inject(HttpClient);

  readonly month = signal(currentMonth());
  readonly sector = signal('');
  readonly schedule = signal<Schedule | null>(null);
  readonly missing = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly failure = signal<ApiFailure | null>(null);
  readonly editing = signal<Editing | null>(null);

  readonly violations = computed<Violation[]>(() => {
    const data = this.schedule();
    return data ? validate(data) : [];
  });
  /** Só os problemas do setor escolhido; os de pessoa aparecem com quem está na grade. */
  readonly shown = computed(() => {
    const people = new Set(this.lines().map((l) => l.id));
    const sector = this.sector();
    return this.violations()
      .filter((v) => (v.funcionario_id ? people.has(v.funcionario_id) : !sector || v.setor_id === sector))
      .sort((a, b) => a.severidade.localeCompare(b.severidade) * -1);
  });
  readonly errors = computed(() => this.shown().filter((v) => v.severidade === 'erro').length);
  readonly days = computed(() => columns(this.month(), this.schedule()?.feriados));
  readonly lines = computed(() => {
    const data = this.schedule();
    return data ? buildLines(data, this.violations(), this.sector()) : [];
  });
  readonly gaps = computed(() => gaps(this.month(), this.violations(), this.sector()));

  readonly editable = computed(() => !!this.schedule() && !this.schedule()!.fechada);
  readonly editor = computed(() => {
    const open = this.editing();
    const data = this.schedule();
    if (!open || !data) return null;
    const person = data.pessoas.find((p) => p.id === open.person)!;
    const regime = data.regimes.find((r) => r.id === person.regime_id);
    return {
      ...open,
      title: `${person.nome}, ${shortDate(open.date)}`,
      shifts: data.turnos.filter((t) => !regime || regime.turnos.includes(t.id) || open.entries.some((e) => e.turno_id === t.id)),
      sectors: data.setores.filter((s) => data.setores_geridos.includes(s.id) && person.setores.includes(s.id)),
      problems: this.violations().filter((v) => v.funcionario_id === open.person && v.data === open.date),
    };
  });

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    const month = this.month();
    this.loading.set(true);
    this.editing.set(null);
    this.failure.set(null);
    this.missing.set(false);
    this.schedule.set(null);
    try {
      const data = await firstValueFrom(this.http.get<Schedule>(`/api/escalas/${month}`));
      if (month === this.month()) this.show(data);
    } catch (error) {
      if (month !== this.month()) return;
      if (error instanceof HttpErrorResponse && error.status === 404) this.missing.set(true);
      else this.failure.set(toFailure(error));
    } finally {
      if (month === this.month()) this.loading.set(false);
    }
  }

  private show(data: Schedule): void {
    this.schedule.set(data);
    if (!data.setores_geridos.includes(this.sector())) this.sector.set(data.setores_geridos[0] ?? '');
  }

  pickMonth(value: string): void {
    if (!value) return;
    this.month.set(value);
    void this.load();
  }

  async create(): Promise<void> {
    this.busy.set(true);
    try {
      this.show(await firstValueFrom(this.http.post<Schedule>('/api/escalas', { ano_mes: this.month() })));
      this.missing.set(false);
    } catch (error) {
      this.failure.set(toFailure(error));
    } finally {
      this.busy.set(false);
    }
  }

  open(person: string, date: string): void {
    const data = this.schedule();
    if (!data || !this.editable()) return;
    this.failure.set(null);
    const entries = data.alocacoes
      .filter((a) => a.funcionario_id === person && a.data === date && data.setores_geridos.includes(a.setor_id))
      .map((a) => ({ turno_id: a.turno_id, setor_id: a.setor_id }));
    this.editing.set({ person, date, entries });
  }

  add(): void {
    const editor = this.editor();
    if (!editor?.shifts.length || !editor.sectors.length) return;
    const sector = editor.sectors.find((s) => s.id === this.sector()) ?? editor.sectors[0];
    const shift = editor.shifts.find((t) => !editor.entries.some((e) => e.turno_id === t.id)) ?? editor.shifts[0];
    this.editing.update((e) => e && { ...e, entries: [...e.entries, { turno_id: shift.id, setor_id: sector.id }] });
  }

  change(index: number, field: keyof Entry, value: string): void {
    this.editing.update(
      (e) => e && { ...e, entries: e.entries.map((entry, i) => (i === index ? { ...entry, [field]: value } : entry)) },
    );
  }

  remove(index: number): void {
    this.editing.update((e) => e && { ...e, entries: e.entries.filter((_, i) => i !== index) });
  }

  async save(event: Event): Promise<void> {
    event.preventDefault();
    const open = this.editing();
    const data = this.schedule();
    if (!open || !data) return;
    this.busy.set(true);
    this.failure.set(null);
    const mine = key(open.person, open.date);
    const version = data.celulas.find((c) => key(c.funcionario_id, c.data) === mine);
    try {
      const saved = await firstValueFrom(
        this.http.put<{ atualizado_em: string; alocacoes: Schedule['alocacoes'] }>(`/api/escalas/${this.month()}/celula`, {
          funcionario_id: open.person,
          data: open.date,
          visto: version?.atualizado_em ?? null,
          alocacoes: open.entries,
        }),
      );
      this.schedule.update(
        (s) =>
          s && {
            ...s,
            alocacoes: [...s.alocacoes.filter((a) => key(a.funcionario_id, a.data) !== mine), ...saved.alocacoes],
            celulas: [
              ...s.celulas.filter((c) => key(c.funcionario_id, c.data) !== mine),
              { funcionario_id: open.person, data: open.date, atualizado_em: saved.atualizado_em },
            ],
          },
      );
      this.editing.set(null);
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409) {
        await this.load();
        this.failure.set({ erro: 'Outra pessoa alterou este dia. A grade foi atualizada: confira e tente de novo.', campos: {} });
      } else this.failure.set(toFailure(error));
    } finally {
      this.busy.set(false);
    }
  }

  /** Setas movem o foco entre as células. */
  move(event: KeyboardEvent): void {
    const steps: Record<string, [number, number]> = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
    };
    const step = steps[event.key];
    const from = (event.target as HTMLElement).dataset;
    if (!step || from['row'] === undefined) return;
    event.preventDefault();
    const selector = `[data-row="${Number(from['row']) + step[0]}"][data-col="${Number(from['col']) + step[1]}"]`;
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>(selector)?.focus();
  }
}
