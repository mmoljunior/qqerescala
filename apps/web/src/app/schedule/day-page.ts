import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { toFailure } from '../core/session';
import { dayView } from './day';
import type { Schedule } from './grid';

interface Candidate {
  id: string;
  nome: string;
  funcao: string;
  vinculo: boolean;
  no_dia: string;
  origem_abaixo: boolean;
}

interface Vacancy {
  sector: string;
  shift: string;
  title: string;
}

const today = (): string => new Intl.DateTimeFormat('en-CA').format(new Date());

@Component({
  selector: 'app-day-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Escala do dia</h1>
      <label>Dia <input type="date" [value]="date()" (change)="pick($any($event.target).value)" /></label>
      <a class="item" routerLink="/escala">Ver o mês</a>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (loading()) { <div class="skeleton" role="status" aria-label="Carregando o dia"></div> }
      @for (sector of sectors(); track sector.id) {
        <section class="card">
          <b>{{ sector.nome }}{{ sector.published ? '' : ' (rascunho)' }}</b>
          @for (shift of sector.shifts; track shift.id) {
            <div class="shift">
              <span>{{ shift.title }}</span>
              @if (shift.gap) { <p class="warn">Falta gente: {{ shift.gap }}.</p> }
              @for (person of shift.people; track person.id) {
                <div class="link-row">
                  <span>{{ person.nome }}{{ person.missed ? ' (falta)' : person.moved ? ' (remanejamento)' : '' }}</span>
                  @if (!person.missed && sector.published && open()) {
                    <button type="button" [disabled]="busy()" (click)="miss(person.id, shift.id)">
                      {{ asking() === person.id + shift.id ? 'Confirmar falta' : 'Falta' }}
                    </button>
                  }
                </div>
              }
              @if (sector.published && open()) {
                <button type="button" [disabled]="busy()" (click)="seek(sector.id, shift.id, shift.title + ' em ' + sector.nome)">
                  Cobrir vaga
                </button>
              }
              @if (vacancy()?.sector === sector.id && vacancy()?.shift === shift.id) {
                @if (candidates(); as list) {
                  <p>Quem pode cobrir {{ vacancy()!.title }}:</p>
                  @for (c of list; track c.id) {
                    <button type="button" class="item" [disabled]="busy()" (click)="cover(c.id)">
                      <span>{{ c.nome }}, {{ c.funcao }}{{ c.vinculo ? '' : ' (outro setor)' }}
                        @if (c.no_dia) { <br />Já no dia: {{ c.no_dia }}{{ c.origem_abaixo ? '. A origem fica abaixo do mínimo.' : '' }} }
                      </span>
                    </button>
                  } @empty {
                    <p>Ninguém pode cobrir sem quebrar uma regra.</p>
                  }
                  <button type="button" (click)="vacancy.set(null)">Fechar</button>
                } @else {
                  <div class="skeleton" role="status" aria-label="Procurando quem pode cobrir"></div>
                }
              }
            </div>
          } @empty {
            <p>Ninguém neste dia.</p>
          }
        </section>
      }
    </main>
  `,
})
export class DayPage {
  private readonly http = inject(HttpClient);
  readonly date = signal(today());
  readonly schedule = signal<Schedule | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  /** Falta pedida uma vez; o segundo toque confirma. */
  readonly asking = signal('');
  readonly vacancy = signal<Vacancy | null>(null);
  readonly candidates = signal<Candidate[] | null>(null);
  readonly open = computed(() => !!this.schedule() && !this.schedule()!.fechada);
  readonly sectors = computed(() => {
    const data = this.schedule();
    return data ? dayView(data, this.date()) : [];
  });
  private readonly base = computed(() => `/api/escalas/${this.date().slice(0, 7)}`);

  constructor() {
    void this.load();
  }

  pick(value: string): void {
    if (!value) return;
    const month = this.date().slice(0, 7);
    this.date.set(value);
    this.asking.set('');
    this.vacancy.set(null);
    if (value.slice(0, 7) !== month) void this.load();
  }

  private async load(): Promise<void> {
    this.schedule.set(null);
    this.error.set('');
    this.loading.set(true);
    const url = this.base();
    try {
      const data = await firstValueFrom(this.http.get<Schedule>(url));
      if (url === this.base()) this.schedule.set(data);
    } catch (error) {
      if (url !== this.base()) return;
      const none = error instanceof HttpErrorResponse && error.status === 404;
      this.error.set(none ? 'Ainda não há escala neste mês.' : toFailure(error).erro);
    } finally {
      if (url === this.base()) this.loading.set(false);
    }
  }

  async miss(person: string, shift: string): Promise<void> {
    if (this.asking() !== person + shift) {
      this.asking.set(person + shift);
      return;
    }
    await this.send('falta', { funcionario_id: person, data: this.date(), turno_id: shift });
  }

  async seek(sector: string, shift: string, title: string): Promise<void> {
    this.vacancy.set({ sector, shift, title });
    this.candidates.set(null);
    this.error.set('');
    try {
      const query = `data=${this.date()}&turno_id=${shift}&setor_id=${sector}`;
      const found = await firstValueFrom(this.http.get<{ candidatos: Candidate[] }>(`${this.base()}/candidatos?${query}`));
      if (this.vacancy()?.shift === shift && this.vacancy()?.sector === sector) this.candidates.set(found.candidatos);
    } catch (error) {
      this.vacancy.set(null);
      this.error.set(toFailure(error).erro);
    }
  }

  async cover(person: string): Promise<void> {
    const slot = this.vacancy();
    if (!slot) return;
    await this.send('cobrir', { funcionario_id: person, data: this.date(), turno_id: slot.shift, setor_id: slot.sector });
  }

  private async send(path: string, body: object): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      this.schedule.set(await firstValueFrom(this.http.post<Schedule>(`${this.base()}/${path}`, body)));
      this.vacancy.set(null);
    } catch (error) {
      const failure = toFailure(error);
      this.error.set(Object.values(failure.campos).join(' ') || failure.erro);
    } finally {
      this.asking.set('');
      this.busy.set(false);
    }
  }
}
