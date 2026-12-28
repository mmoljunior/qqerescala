import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Session, toFailure } from '../core/session';

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Escala da equipe</h1>
      <form class="card" (submit)="submit($event, matricula.value, senha.value)">
        <label>Matrícula <input #matricula name="matricula" autocomplete="username" autocapitalize="characters" required /></label>
        <label>Senha <input #senha name="senha" type="password" autocomplete="current-password" required /></label>
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        <button class="primary" type="submit" [disabled]="busy()">Entrar</button>
        <p>Primeiro acesso ou senha esquecida? Fale com a gestão do seu setor.</p>
      </form>
    </main>
  `,
})
export class Login {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly error = signal('');
  readonly busy = signal(false);

  async submit(event: Event, matricula: string, senha: string): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.error.set('');
    try {
      await this.session.login(matricula.trim(), senha);
      await this.router.navigateByUrl('/');
    } catch (failure) {
      this.error.set(toFailure(failure).erro);
    } finally {
      this.busy.set(false);
    }
  }
}
