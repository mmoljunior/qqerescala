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
        @for (link of links; track link.path) {
          <a [routerLink]="link.path" routerLinkActive="on">{{ link.label }}</a>
        }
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
  readonly links = [
    { path: '/cadastros/funcionarios', label: 'Funcionários' },
    { path: '/cadastros/setores', label: 'Setores' },
    { path: '/cadastros/turnos', label: 'Turnos' },
    { path: '/cadastros/regimes', label: 'Regimes' },
  ];

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
