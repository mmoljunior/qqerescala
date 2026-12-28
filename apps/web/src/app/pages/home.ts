import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Session } from '../core/session';

@Component({
  selector: 'app-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      @if (session.me(); as me) {
        <h1>Olá, {{ me.nome }}</h1>
        <p class="card">
          @if (me.perfil === 'funcionario') { Sua escala aparecerá aqui quando for publicada. }
          @else { Use o menu para os cadastros. A escala do mês chega na próxima etapa. }
        </p>
      }
    </main>
  `,
})
export class Home {
  readonly session = inject(Session);
}
