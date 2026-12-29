import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Session, toFailure } from '../core/session';

@Component({
  selector: 'app-code',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Verificação em duas etapas</h1>
      <form class="card" (submit)="submit($event, codigo.value)">
        <label>Código do autenticador ou de reserva
          <input #codigo name="codigo" autocomplete="one-time-code" autocapitalize="none" required />
        </label>
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        <button class="primary" type="submit" [disabled]="busy()">Confirmar</button>
        <button type="button" (click)="leave()">Sair</button>
        <p>Sem o celular e sem códigos de reserva? Fale com o administrador.</p>
      </form>
    </main>
  `,
})
export class Code {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly error = signal('');
  readonly busy = signal(false);

  async submit(event: Event, codigo: string): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.http.post('/api/auth/mfa/verificar', { codigo }));
      await this.session.refresh();
      await this.router.navigateByUrl('/');
    } catch (failure) {
      this.error.set(toFailure(failure).erro);
    } finally {
      this.busy.set(false);
    }
  }

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
