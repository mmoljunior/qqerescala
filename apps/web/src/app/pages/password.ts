import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { type ApiFailure, Session, toFailure } from '../core/session';

@Component({
  selector: 'app-password',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Trocar senha</h1>
      @if (session.me()?.trocar_senha) { <p class="warn">Troque a senha inicial para continuar.</p> }
      <form class="card" (submit)="submit($event, atual.value, nova.value)">
        <label>Senha atual <input #atual type="password" autocomplete="current-password" required /></label>
        @if (failure()?.campos?.['atual']; as message) { <p class="error">{{ message }}</p> }
        <label>Senha nova (8 caracteres ou mais) <input #nova type="password" autocomplete="new-password" required /></label>
        @if (failure()?.campos?.['nova']; as message) { <p class="error">{{ message }}</p> }
        @if (failure(); as f) { <p class="error" role="alert">{{ f.erro }}</p> }
        <button class="primary" type="submit">Salvar senha</button>
        <button type="button" (click)="leave()">Sair</button>
      </form>
      @if (!session.me()?.trocar_senha) { <a class="item" routerLink="/verificacao">Verificação em duas etapas</a> }
    </main>
  `,
})
export class Password {
  readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly failure = signal<ApiFailure | null>(null);

  async submit(event: Event, atual: string, nova: string): Promise<void> {
    event.preventDefault();
    this.failure.set(null);
    try {
      await this.session.changePassword(atual, nova);
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.failure.set(toFailure(error));
    }
  }

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
