import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Session } from '../core/session';

@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <a routerLink="/">Início</a>
      @if (manages()) {
        <a routerLink="/escala" routerLinkActive="on">Escala</a>
        <a routerLink="/cadastros" routerLinkActive="on">Cadastros</a>
      }
      <a routerLink="/senha">Senha</a>
      <button type="button" (click)="leave()">Sair</button>
    </header>
    <router-outlet />
  `,
})
export class Shell {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly manages = computed(() => this.session.me()?.perfil !== 'funcionario');

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
