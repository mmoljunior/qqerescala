import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input, linkedSignal, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { toFailure } from '../core/session';

/** Link de leitura do setor publicado. Só aparece inteiro logo depois de gerado. */
@Component({
  selector: 'app-read-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <b>Link de leitura para a equipe</b>
    <p>Quem tiver o link vê nomes e turnos deste setor, sem entrar. Gerar outro cancela o anterior.</p>
    @if (url()) {
      <label>Link <input readonly [value]="url()" (focus)="$any($event.target).select()" /></label>
    }
    @if (message()) { <p class="ok" role="status">{{ message() }}</p> }
    <div class="toolbar">
      <button type="button" [disabled]="busy()" (click)="send(false)">Gerar link</button>
      @if (url()) { <button type="button" (click)="copy()">Copiar</button> }
      <button type="button" [disabled]="busy()" (click)="send(true)">Cancelar link</button>
    </div>
  `,
  host: { class: 'card' },
})
export class ReadLink {
  private readonly http = inject(HttpClient);
  readonly month = input.required<string>();
  readonly sector = input.required<string>();
  private readonly target = () => `${this.month()}|${this.sector()}`;
  readonly url = linkedSignal({ source: this.target, computation: () => '' });
  readonly message = linkedSignal({ source: this.target, computation: () => '' });
  readonly busy = signal(false);

  async send(revoke: boolean): Promise<void> {
    this.busy.set(true);
    try {
      const body = { setor_id: this.sector(), revogar: revoke };
      const result = await firstValueFrom(this.http.post<{ token: string } | null>(`/api/escalas/${this.month()}/link`, body));
      this.url.set(result ? `${location.origin}/publica/${result.token}` : '');
      this.message.set(revoke ? 'Link cancelado.' : '');
    } catch (error) {
      this.message.set(toFailure(error).erro);
    } finally {
      this.busy.set(false);
    }
  }

  async copy(): Promise<void> {
    await navigator.clipboard.writeText(this.url());
    this.message.set('Link copiado.');
  }
}
