import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { addDays, monthDays, shortDate } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { readLocal, saveLocal } from '../core/offline';
import { toFailure } from '../core/session';
import { type Entry, type Shift, endTime, nextShift, weeks } from './calendar';

interface Mine {
  ano_mes: string;
  publicada: boolean;
  turnos: Shift[];
  setores: { id: string; nome: string }[];
  meus: Entry[];
  colegas: (Entry & { nome: string })[];
}

interface Loaded {
  data: Mine;
  /** Preenchido quando veio do aparelho, sem conexão. */
  savedAt: string;
}

const today = (): string => new Intl.DateTimeFormat('en-CA').format(new Date());

@Component({
  selector: 'app-my-schedule',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (next(); as n) {
      <section class="card next" aria-label="Próximo turno">
        <span>Próximo turno</span>
        <b>{{ n.when }}</b>
        <span>{{ n.what }}</span>
      </section>
    }
    <label>Mês <input type="month" [value]="month()" (change)="pick($any($event.target).value)" /></label>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (loading()) { <div class="skeleton" role="status" aria-label="Carregando a escala"></div> }
    @if (loaded(); as l) {
      @if (l.savedAt) { <p class="warn">Sem conexão. Dados de {{ l.savedAt }}.</p> }
      @if (!l.data.publicada) {
        <p class="card">A escala deste mês ainda não foi publicada.</p>
      } @else {
        <div class="calendar" role="group" aria-label="Meus turnos no mês">
          @for (name of names; track name) { <span aria-hidden="true">{{ name }}</span> }
          @for (cell of cells(); track $index) {
            @if (cell) {
              <button type="button" [class.on]="cell.codes" [class.picked]="picked() === cell.date"
                [class.today]="cell.date === now" [attr.aria-label]="cell.label" (click)="picked.set(cell.date)">
                <small>{{ cell.day }}</small><b>{{ cell.codes }}</b>
              </button>
            } @else {
              <span></span>
            }
          }
        </div>
        <button type="button" (click)="print()">Imprimir ou salvar PDF</button>
        <ul class="print-only">@for (line of printable(); track line) { <li>{{ line }}</li> }</ul>
        @if (detail(); as d) {
          <section class="card" aria-live="polite">
            <b>{{ d.title }}</b>
            @for (line of d.mine; track $index) { <p>{{ line }}</p> } @empty { <p>Folga.</p> }
            @if (d.others.length) {
              <span>Também neste dia</span>
              <ul>@for (line of d.others; track $index) { <li>{{ line }}</li> }</ul>
            }
          </section>
        }
      }
    }
  `,
})
export class MySchedule {
  private readonly http = inject(HttpClient);
  readonly names = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  readonly now = today();
  readonly month = signal(this.now.slice(0, 7));
  readonly loaded = signal<Loaded | null>(null);
  /** O mês seguinte, só quando o atual não tem mais turnos pela frente. */
  private readonly following = signal<Mine | null>(null);
  private readonly current = signal<Mine | null>(null);
  readonly picked = signal(this.now);
  readonly loading = signal(false);
  readonly error = signal('');

  readonly next = computed(() => {
    const months = [this.current(), this.following()].filter((m) => !!m);
    const all = months.flatMap((m) => m.meus);
    const shifts = months.flatMap((m) => m.turnos);
    const found = nextShift(all, shifts, new Date());
    if (!found) return null;
    const shift = shifts.find((s) => s.id === found.turno_id)!;
    const sector = months.flatMap((m) => m.setores).find((s) => s.id === found.setor_id)?.nome ?? '';
    const day = found.data === this.now ? 'Hoje' : found.data === addDays(this.now, 1) ? 'Amanhã' : shortDate(found.data);
    return {
      when: `${day}, ${shift.inicio} às ${endTime(shift.inicio, shift.duracao_min)}`,
      what: `${shift.nome} em ${sector}`,
    };
  });

  readonly cells = computed(() => {
    const data = this.loaded()?.data;
    if (!data) return [];
    const codes = new Map(data.turnos.map((t) => [t.id, t.codigo]));
    return weeks(data.ano_mes).flat().map((date) => {
      if (!date) return null;
      const mine = data.meus.filter((e) => e.data === date).map((e) => codes.get(e.turno_id) ?? '?').join(' ');
      return { date, day: date.slice(8), codes: mine, label: `${shortDate(date)}, ${mine ? 'turno ' + mine : 'folga'}` };
    });
  });

  readonly detail = computed(() => {
    const data = this.loaded()?.data;
    const date = this.picked();
    if (!data || !date.startsWith(data.ano_mes)) return null;
    const shift = (id: string) => data.turnos.find((t) => t.id === id);
    const sector = (id: string) => data.setores.find((s) => s.id === id)?.nome ?? '';
    const text = (e: Entry) => {
      const t = shift(e.turno_id);
      return t ? `${t.codigo} ${t.inicio} às ${endTime(t.inicio, t.duracao_min)}, ${sector(e.setor_id)}` : sector(e.setor_id);
    };
    return {
      title: shortDate(date),
      mine: data.meus.filter((e) => e.data === date).map(text),
      others: data.colegas.filter((e) => e.data === date).map((e) => `${e.nome}: ${text(e)}`),
    };
  });

  /** A escala do mês em lista, para o papel. */
  readonly printable = computed(() => {
    const data = this.loaded()?.data;
    if (!data) return [];
    return data.meus.map((e) => {
      const shift = data.turnos.find((t) => t.id === e.turno_id);
      const sector = data.setores.find((s) => s.id === e.setor_id)?.nome ?? '';
      const hours = shift ? `${shift.inicio} às ${endTime(shift.inicio, shift.duracao_min)}` : '';
      return `${shortDate(e.data)}: ${shift?.codigo ?? '?'} ${hours}, ${sector}`;
    });
  });

  print(): void {
    window.print();
  }

  constructor() {
    void this.load();
  }

  pick(value: string): void {
    if (!value) return;
    this.month.set(value);
    this.picked.set(value === this.now.slice(0, 7) ? this.now : `${value}-01`);
    void this.load();
  }

  private async load(): Promise<void> {
    const month = this.month();
    this.loaded.set(null);
    this.error.set('');
    this.loading.set(true);
    try {
      const result = await this.fetch(month);
      if (month !== this.month()) return;
      this.loaded.set(result);
      if (month === this.now.slice(0, 7)) {
        this.current.set(result.data);
        if (!nextShift(result.data.meus, result.data.turnos, new Date())) {
          const days = monthDays(month);
          const after = addDays(days[days.length - 1], 1).slice(0, 7);
          this.following.set((await this.fetch(after).catch(() => null))?.data ?? null);
        }
      }
    } catch (error) {
      if (month === this.month()) this.error.set(toFailure(error).erro);
    } finally {
      if (month === this.month()) this.loading.set(false);
    }
  }

  private async fetch(month: string): Promise<Loaded> {
    try {
      const data = await firstValueFrom(this.http.get<Mine>(`/api/minha-escala?mes=${month}`));
      // Os colegas não ficam no aparelho.
      saveLocal(`mes:${month}`, { data: { ...data, colegas: [] }, savedAt: new Date().toLocaleString('pt-BR') });
      return { data, savedAt: '' };
    } catch (error) {
      const saved = error instanceof HttpErrorResponse && error.status === 0 ? readLocal<Loaded>(`mes:${month}`) : null;
      if (saved) return saved;
      throw error;
    }
  }
}
