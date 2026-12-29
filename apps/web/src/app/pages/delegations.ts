import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { shortDate } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { Session, toFailure } from '../core/session';

interface Delegation {
  id: string;
  titular_id: string;
  titular: string;
  substituto: string;
  inicio: string;
  fim: string;
  revogada_em: string | null;
  setores: string;
}

interface Data {
  delegacoes: Delegation[];
  pessoas: { id: string; nome: string; perfil: string }[];
  setores: { id: string; nome: string }[];
}

@Component({
  selector: 'app-delegations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Gestão temporária</h1>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (data(); as d) {
        <form class="card" (submit)="create($event, substitute.value, start.value, end.value)">
          <b>Novo substituto</b>
          @if (isAdmin()) {
            <label>Titular
              <select name="titular">
                @for (p of d.pessoas; track p.id) {
                  @if (p.perfil !== 'funcionario') { <option [value]="p.id" [selected]="p.id === me()">{{ p.nome }}</option> }
                }
              </select>
            </label>
          }
          <label>Substituto
            <select #substitute required>
              <option value="">Escolha</option>
              @for (p of d.pessoas; track p.id) { @if (p.id !== me()) { <option [value]="p.id">{{ p.nome }}</option> } }
            </select>
          </label>
          <fieldset>
            <legend>Setores</legend>
            @for (s of d.setores; track s.id) {
              <label class="row"><input type="checkbox" [checked]="chosen().includes(s.id)" (change)="toggle(s.id)" /> {{ s.nome }}</label>
            }
          </fieldset>
          <label>Início <input #start type="date" required /></label>
          <label>Fim <input #end type="date" required /></label>
          <p>O substituto monta, publica e trata exceções desses setores só nesse período. Ele não pode repassar.</p>
          <button class="primary" type="submit" [disabled]="busy()">Delegar</button>
        </form>
        @for (item of d.delegacoes; track item.id) {
          <section class="card">
            <b>{{ item.substituto }} substitui {{ item.titular }}</b>
            <span>{{ item.setores }}</span>
            <span>De {{ date(item.inicio) }} a {{ date(item.fim) }}{{ item.revogada_em ? ' (encerrada)' : '' }}</span>
            @if (!item.revogada_em && (isAdmin() || item.titular_id === me())) {
              <button type="button" [disabled]="busy()" (click)="revoke(item.id)">Encerrar agora</button>
            }
          </section>
        } @empty {
          <p>Nenhuma delegação.</p>
        }
      } @else if (!error()) {
        <div class="skeleton" role="status" aria-label="Carregando"></div>
      }
    </main>
  `,
})
export class Delegations {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  readonly isAdmin = computed(() => this.session.me()?.perfil === 'admin');
  readonly me = computed(() => this.session.me()?.id);
  readonly data = signal<Data | null>(null);
  readonly chosen = signal<string[]>([]);
  readonly error = signal('');
  readonly busy = signal(false);

  constructor() {
    void this.run(() => firstValueFrom(this.http.get<Data>('/api/delegacoes')));
  }

  date(value: string): string {
    return `${shortDate(value)}/${value.slice(0, 4)}`;
  }

  toggle(id: string): void {
    this.chosen.update((list) => (list.includes(id) ? list.filter((i) => i !== id) : [...list, id]));
  }

  async create(event: Event, substituto_id: string, inicio: string, fim: string): Promise<void> {
    event.preventDefault();
    const holder = (event.target as HTMLFormElement).querySelector<HTMLSelectElement>('select[name=titular]');
    const body = { substituto_id, inicio, fim, setores: this.chosen(), titular_id: holder?.value };
    await this.run(() => firstValueFrom(this.http.post<Data>('/api/delegacoes', body)));
    if (!this.error()) this.chosen.set([]);
  }

  async revoke(id: string): Promise<void> {
    await this.run(() => firstValueFrom(this.http.post<Data>(`/api/delegacoes/${id}/revogar`, {})));
  }

  private async run(request: () => Promise<Data>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      this.data.set(await request());
    } catch (error) {
      const failure = toFailure(error);
      this.error.set(Object.values(failure.campos).join(' ') || failure.erro);
    } finally {
      this.busy.set(false);
    }
  }
}
