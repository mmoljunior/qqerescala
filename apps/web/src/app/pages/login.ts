import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, type ElementRef, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Session, toFailure } from '../core/session';
import { renderTurnstile } from '../core/turnstile';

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
        <div #challenge></div>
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
  private readonly http = inject(HttpClient);
  private readonly challenge = viewChild.required<ElementRef<HTMLElement>>('challenge');
  private token = '';
  private reset: (() => void) | undefined;

  constructor() {
    afterNextRender(() => void this.protect());
  }

  /** Sem chave configurada (ou sem conexão) o login segue sem o desafio; o Worker decide. */
  private async protect(): Promise<void> {
    try {
      const { turnstile } = await firstValueFrom(this.http.get<{ turnstile: string | null }>('/api/auth/configuracao'));
      if (turnstile) {
        this.reset = await renderTurnstile(this.challenge().nativeElement, turnstile, (token) => (this.token = token));
      }
    } catch {
      this.error.set('Não foi possível carregar a verificação. Confira a conexão e recarregue a página.');
    }
  }

  async submit(event: Event, matricula: string, senha: string): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.error.set('');
    try {
      await this.session.login(matricula.trim(), senha, this.token);
      await this.router.navigateByUrl('/');
    } catch (failure) {
      this.error.set(toFailure(failure).erro);
      this.reset?.();
    } finally {
      this.busy.set(false);
    }
  }
}
