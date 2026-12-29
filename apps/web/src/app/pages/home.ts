import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Session } from '../core/session';
import { MySchedule } from '../my/my-schedule';

@Component({
  selector: 'app-home',
  imports: [MySchedule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      @if (session.me(); as me) {
        <h1>Olá, {{ me.nome }}</h1>
        @if (me.perfil !== 'funcionario' || me.substitui) { <a class="item" routerLink="/dia">Escala do dia</a> }
        <app-my-schedule />
      }
    </main>
  `,
})
export class Home {
  readonly session = inject(Session);
}
