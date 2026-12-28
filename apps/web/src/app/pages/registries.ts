import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CADASTROS } from './menu';

@Component({
  selector: 'app-registries',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Cadastros</h1>
      @for (link of links; track link.path) {
        <a class="item" [routerLink]="link.path">{{ link.label }}</a>
      }
    </main>
  `,
})
export class Registries {
  readonly links = CADASTROS;
}
