import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Session } from '../core/session';
import { MySchedule } from '../my/my-schedule';

@Component({
  selector: 'app-home',
  imports: [MySchedule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      @if (session.me(); as me) {
        <h1>Olá, {{ me.nome }}</h1>
        <app-my-schedule />
      }
    </main>
  `,
})
export class Home {
  readonly session = inject(Session);
}
