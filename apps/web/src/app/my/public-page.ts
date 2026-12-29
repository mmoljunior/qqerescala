import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, type OnInit, inject, input, signal } from '@angular/core';
import { shortDate, weekday } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { type Shift, endTime } from './calendar';

interface Published {
  ano_mes: string;
  setor: string;
  turnos: Shift[];
  itens: { data: string; turno_id: string; nome: string }[];
}

interface View {
  title: string;
  days: { date: string; title: string; shifts: { title: string; names: string }[] }[];
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

@Component({
  selector: 'app-public-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      @if (error()) {
        <p class="error" role="alert">Este link não está disponível. Peça um novo à gestão.</p>
      } @else if (view(); as v) {
        <h1>{{ v.title }}</h1>
        @for (day of v.days; track day.date) {
          <section class="card">
            <b>{{ day.title }}</b>
            @for (shift of day.shifts; track shift.title) {
              <div><span>{{ shift.title }}</span><br />{{ shift.names }}</div>
            }
          </section>
        } @empty {
          <p class="card">Nenhum turno neste mês.</p>
        }
      } @else {
        <div class="skeleton" role="status" aria-label="Carregando a escala"></div>
      }
    </main>
  `,
})
export class PublicPage implements OnInit {
  private readonly http = inject(HttpClient);
  readonly token = input.required<string>();
  readonly view = signal<View | null>(null);
  readonly error = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      const data = await firstValueFrom(this.http.get<Published>(`/api/publica/${this.token()}`));
      const dates = [...new Set(data.itens.map((i) => i.data))];
      this.view.set({
        title: `${data.setor}, ${data.ano_mes.slice(5)}/${data.ano_mes.slice(0, 4)}`,
        days: dates.map((date) => ({
          date,
          title: `${WEEKDAYS[weekday(date)]}, ${shortDate(date)}`,
          shifts: data.turnos.flatMap((t) => {
            const names = data.itens.filter((i) => i.data === date && i.turno_id === t.id).map((i) => i.nome);
            return names.length
              ? [{ title: `${t.codigo} ${t.inicio} às ${endTime(t.inicio, t.duracao_min)}`, names: names.join(', ') }]
              : [];
          }),
        })),
      });
    } catch {
      this.error.set(true);
    }
  }
}
