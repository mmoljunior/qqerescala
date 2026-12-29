import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, type OnDestroy, computed, inject, signal } from '@angular/core';
import { type Violation, sectorViolations, shortDate, validate } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { RouterLink } from '@angular/router';
import { type ApiFailure, Session, toFailure } from '../core/session';
import { Fill } from './fill';
import { History } from './history';
import { summarize } from './summary';
import { ReadLink } from './read-link';
import { type SavedCell, type Schedule, applyCell, buildLines, columns, describeCell, gaps, key, newWarnings } from './grid';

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
  imports: [Fill, History, ReadLink, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './schedule-page.html',
})
export class SchedulePage implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  readonly isAdmin = computed(() => this.session.me()?.perfil === 'admin');
  /** Aberta a confirmação de fechamento do mês. */
  readonly closing = signal(false);

  readonly month = signal(currentMonth());
  readonly sector = signal('');
  readonly schedule = signal<Schedule | null>(null);
  readonly missing = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly failure = signal<ApiFailure | null>(null);
  readonly editing = signal<Editing | null>(null);
  /** O que outra pessoa gravou na célula aberta; a escolha de quem edita continua no formulário. */
  readonly conflict = signal('');
  /** Nome de quem está editando o dia aberto; enquanto houver, o formulário fica travado. */
  readonly lockedBy = signal('');
  /** Aberta a confirmação de publicação. */
  readonly publishing = signal(false);
  /** Avisos que o ajuste criaria; salvar de novo confirma. */
  readonly pending = signal<string[]>([]);
  readonly placeholders = [0, 1, 2, 3, 4, 5];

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
  readonly summary = computed(() => {
    const data = this.schedule();
    return data ? summarize(data, this.sector()) : [];
  });

  print(): void {
    window.print();
  }

  readonly publication = computed(() => {
    const data = this.schedule();
    const sector = this.sector();
    if (!data || !sector) return null;
    const found = sectorViolations(data, sector, this.violations());
    const errors = found.filter((v) => v.severidade === 'erro').length;
    return {
      name: data.setores.find((s) => s.id === sector)?.nome ?? '',
      published: data.setores_publicados.includes(sector),
      errors,
      warnings: found.length - errors,
    };
  });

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
      // O setor de um remanejamento entra na lista mesmo sem vínculo.
      sectors: data.setores.filter(
        (s) => data.setores_geridos.includes(s.id) && (person.setores.includes(s.id) || open.entries.some((e) => e.setor_id === s.id)),
      ),
      problems: this.violations().filter((v) => v.funcionario_id === open.person && v.data === open.date),
    };
  });

  constructor() {
    void this.load();
  }

  ngOnDestroy(): void {
    this.release();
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

  async closeMonth(): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      await firstValueFrom(this.http.post(`/api/escalas/${this.month()}/fechar`, {}));
      this.schedule.update((s) => s && { ...s, fechada: true });
      this.editing.set(null);
    } catch (error) {
      this.failure.set(toFailure(error));
    } finally {
      this.closing.set(false);
      this.busy.set(false);
    }
  }

  show(data: Schedule): void {
    this.schedule.set(data);
    if (!data.setores_geridos.includes(this.sector())) this.sector.set(data.setores_geridos[0] ?? '');
  }

  pickSector(value: string): void {
    this.publishing.set(false);
    this.sector.set(value);
  }

  askPublication(): void {
    this.close();
    this.failure.set(null);
    this.publishing.set(true);
  }

  async publish(): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      const done = await firstValueFrom(
        this.http.post<{ setores_publicados: string[] }>(`/api/escalas/${this.month()}/publicar`, {
          setor_id: this.sector(),
          confirmar_avisos: true,
        }),
      );
      this.schedule.update((s) => s && { ...s, ...done });
      this.publishing.set(false);
    } catch (error) {
      this.failure.set(toFailure(error));
    } finally {
      this.busy.set(false);
    }
  }

  pickMonth(value: string): void {
    if (!value) return;
    this.release();
    this.editing.set(null);
    this.publishing.set(false);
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
    this.publishing.set(false);
    this.conflict.set('');
    this.pending.set([]);
    this.release();
    this.lockedBy.set('');
    const entries = data.alocacoes
      .filter((a) => a.funcionario_id === person && a.data === date && data.setores_geridos.includes(a.setor_id))
      .map((a) => ({ turno_id: a.turno_id, setor_id: a.setor_id }));
    this.editing.set({ person, date, entries });
    void this.claim(person, date);
  }

  /** Reserva o dia; se outra pessoa já o abriu, avisa e trava o formulário. */
  async claim(person: string, date: string): Promise<void> {
    try {
      await firstValueFrom(this.http.post(`/api/escalas/${this.month()}/bloqueio`, { funcionario_id: person, data: date }));
      if (this.isOpen(person, date)) this.lockedBy.set('');
    } catch (error) {
      if (!this.isOpen(person, date)) return;
      if (error instanceof HttpErrorResponse && error.status === 423) this.lockedBy.set(String(error.error?.por));
      else this.failure.set(toFailure(error));
    }
  }

  close(): void {
    this.release();
    this.lockedBy.set('');
    this.editing.set(null);
  }

  /** Libera o dia reservado. Se o pedido falhar, a reserva vence sozinha. */
  private release(): void {
    const open = this.editing();
    if (!open || this.lockedBy()) return;
    const body = { funcionario_id: open.person, data: open.date, soltar: true };
    this.http.post(`/api/escalas/${this.month()}/bloqueio`, body).subscribe({ error: () => undefined });
  }

  private isOpen(person: string, date: string): boolean {
    const open = this.editing();
    return open?.person === person && open.date === date;
  }

  add(): void {
    const editor = this.editor();
    if (!editor?.shifts.length || !editor.sectors.length) return;
    this.pending.set([]);
    const sector = editor.sectors.find((s) => s.id === this.sector()) ?? editor.sectors[0];
    const shift = editor.shifts.find((t) => !editor.entries.some((e) => e.turno_id === t.id)) ?? editor.shifts[0];
    this.editing.update((e) => e && { ...e, entries: [...e.entries, { turno_id: shift.id, setor_id: sector.id }] });
  }

  change(index: number, field: keyof Entry, value: string): void {
    this.pending.set([]);
    this.editing.update(
      (e) => e && { ...e, entries: e.entries.map((entry, i) => (i === index ? { ...entry, [field]: value } : entry)) },
    );
  }

  remove(index: number): void {
    this.pending.set([]);
    this.editing.update((e) => e && { ...e, entries: e.entries.filter((_, i) => i !== index) });
  }

  async save(event: Event): Promise<void> {
    event.preventDefault();
    const open = this.editing();
    const data = this.schedule();
    if (!open || !data) return;
    if (!this.pending().length) {
      const warnings = newWarnings(data, open.person, open.date, open.entries);
      this.pending.set(warnings);
      if (warnings.length) return;
    }
    this.busy.set(true);
    this.failure.set(null);
    this.conflict.set('');
    const mine = key(open.person, open.date);
    const version = data.celulas.find((c) => key(c.funcionario_id, c.data) === mine);
    try {
      const saved = await firstValueFrom(
        this.http.put<SavedCell>(`/api/escalas/${this.month()}/celula`, {
          funcionario_id: open.person,
          data: open.date,
          visto: version?.atualizado_em ?? null,
          alocacoes: open.entries,
        }),
      );
      this.schedule.update((s) => s && applyCell(s, saved));
      this.editing.set(null);
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 423) {
        this.lockedBy.set(String(error.error?.por));
        return;
      }
      const current = error instanceof HttpErrorResponse && error.status === 409 ? (error.error?.celula as SavedCell) : null;
      if (current) {
        this.schedule.update((s) => s && applyCell(s, current));
        this.conflict.set(describeCell(this.schedule()!, current.alocacoes));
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
