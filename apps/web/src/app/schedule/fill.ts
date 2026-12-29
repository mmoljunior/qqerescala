import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { type Allocation, applyPattern, copyPrevious, shortDate, suggest, type Vacancy } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { toFailure } from '../core/session';
import type { Schedule } from './grid';

interface Preview {
  origem: 'manual' | 'sugerida';
  itens: Allocation[];
  vagas: Vacancy[];
}

/** Preenche um setor em rascunho. Nada é gravado antes de aceitar a prévia. */
@Component({
  selector: 'app-fill',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <b>Preencher o setor</b>
    <p>Só em dias vazios. Nada é gravado antes de você aceitar.</p>
    <div class="toolbar">
      <button type="button" (click)="copy()">Copiar mês anterior</button>
      <button type="button" (click)="suggestAll()">Sugerir</button>
    </div>
    <details>
      <summary>Aplicar 12x36</summary>
      <form class="toolbar" (submit)="pattern($event, who.value, shift.value, start.value)">
        <label>Pessoa
          <select #who>@for (p of people(); track p.id) { <option [value]="p.id">{{ p.nome }}</option> }</select>
        </label>
        <label>Turno
          <select #shift>@for (t of schedule().turnos; track t.id) { <option [value]="t.id">{{ t.codigo }}</option> }</select>
        </label>
        <label>Primeiro plantão <input #start type="date" required [value]="schedule().ano_mes + '-01'" /></label>
        <button type="submit">Ver prévia</button>
      </form>
    </details>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (preview(); as p) {
      <div class="shift" aria-live="polite">
        <b>Prévia: {{ p.itens.length }} {{ p.itens.length === 1 ? 'turno' : 'turnos' }}</b>
        <ul class="issues">
          @for (line of lines(); track line) { <li>{{ line }}</li> } @empty { <li>Nada a acrescentar.</li> }
        </ul>
        @if (p.vagas.length) {
          <p class="warn">Vagas que continuam abertas:</p>
          <ul class="issues">
            @for (v of p.vagas; track v.data + v.turno_id) {
              <li>{{ date(v.data) }}, {{ code(v.turno_id) }}: faltam {{ v.faltam }} ({{ v.motivo }})</li>
            }
          </ul>
        }
        <div class="toolbar">
          <button class="primary" type="button" [disabled]="busy() || !p.itens.length" (click)="accept()">Aceitar</button>
          <button type="button" (click)="preview.set(null)">Descartar</button>
        </div>
      </div>
    }
  `,
  host: { class: 'card' },
})
export class Fill {
  private readonly http = inject(HttpClient);
  readonly schedule = input.required<Schedule>();
  readonly sector = input.required<string>();
  readonly done = output<Schedule>();
  private readonly target = () => `${this.schedule().ano_mes}|${this.sector()}`;
  readonly preview = linkedSignal<string, Preview | null>({ source: this.target, computation: () => null });
  readonly error = linkedSignal({ source: this.target, computation: () => '' });
  readonly busy = signal(false);
  readonly date = shortDate;
  readonly people = computed(() => this.schedule().pessoas.filter((p) => p.escalavel && p.setores.includes(this.sector())));
  /** Uma linha por pessoa, com os dias propostos. */
  readonly lines = computed(() => {
    const items = this.preview()?.itens ?? [];
    return this.people().flatMap((p) => {
      const mine = items.filter((a) => a.funcionario_id === p.id).sort((a, b) => a.data.localeCompare(b.data));
      return mine.length ? [`${p.nome}: ${mine.map((a) => `${a.data.slice(8)} ${this.code(a.turno_id)}`).join(', ')}`] : [];
    });
  });

  code(id: string): string {
    return this.schedule().turnos.find((t) => t.id === id)?.codigo ?? '?';
  }

  copy(): void {
    this.show({ origem: 'manual', itens: copyPrevious(this.schedule(), this.sector()), vagas: [] });
  }

  suggestAll(): void {
    const { alocacoes, vagas } = suggest(this.schedule(), this.sector());
    this.show({ origem: 'sugerida', itens: alocacoes, vagas });
  }

  pattern(event: Event, funcionario_id: string, turno_id: string, inicio: string): void {
    event.preventDefault();
    const itens = applyPattern(this.schedule(), { funcionario_id, turno_id, inicio, setor_id: this.sector() });
    this.show({ origem: 'manual', itens, vagas: [] });
  }

  private show(preview: Preview): void {
    this.error.set('');
    this.preview.set(preview);
  }

  async accept(): Promise<void> {
    const preview = this.preview();
    if (!preview) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const body = { setor_id: this.sector(), origem: preview.origem, itens: preview.itens };
      const url = `/api/escalas/${this.schedule().ano_mes}/lote`;
      this.done.emit(await firstValueFrom(this.http.post<Schedule>(url, body)));
      this.preview.set(null);
    } catch (error) {
      const failure = toFailure(error);
      this.error.set(Object.values(failure.campos).join(' ') || failure.erro);
    } finally {
      this.busy.set(false);
    }
  }
}
