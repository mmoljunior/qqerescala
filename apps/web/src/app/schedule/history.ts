import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input, linkedSignal, output, signal } from '@angular/core';
import { shortDate } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { toFailure } from '../core/session';
import type { Schedule } from './grid';

interface Line {
  pessoa: string;
  data: string;
  turno_id: string;
  setor_id: string;
  acao: 'entrou' | 'saiu';
}

interface Item {
  id: string;
  tipo: string;
  autor: string;
  em_nome_de: string | null;
  criado_em: string;
  desfeita: boolean;
  pode_desfazer: boolean;
  linhas: Line[];
}

const TYPES: Record<string, string> = {
  falta: 'Falta', ajuste: 'Ajuste', remanejamento: 'Remanejamento', troca: 'Troca', permuta: 'Permuta',
};

/** O que mudou depois da publicação, com a opção de desfazer. */
@Component({
  selector: 'app-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <b>Mudanças depois de publicada</b>
    @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
    @if (items(); as list) {
      <ul class="issues">
        @for (item of list; track item.id) {
          <li>
            <b>{{ TYPES[item.tipo] }}{{ item.desfeita ? ' (desfeita)' : '' }}</b>,
            {{ when(item.criado_em) }}, por {{ item.autor }}{{ item.em_nome_de ? ' em substituição a ' + item.em_nome_de : '' }}
            @for (line of item.linhas; track $index) { <br />{{ text(line) }} }
            @if (item.pode_desfazer) {
              <br /><button type="button" [disabled]="busy()" (click)="undo(item.id)">
                {{ asking() === item.id ? 'Confirmar: desfazer' : 'Desfazer' }}
              </button>
            }
          </li>
        } @empty {
          <li>Nenhuma mudança.</li>
        }
      </ul>
      <button type="button" (click)="load()">Atualizar</button>
    } @else {
      <button type="button" [disabled]="busy()" (click)="load()">Ver mudanças</button>
    }
  `,
  host: { class: 'card' },
})
export class History {
  private readonly http = inject(HttpClient);
  readonly schedule = input.required<Schedule>();
  readonly changed = output<Schedule>();
  readonly TYPES = TYPES;
  private readonly month = () => this.schedule().ano_mes;
  readonly items = linkedSignal<string, Item[] | null>({ source: this.month, computation: () => null });
  readonly busy = signal(false);
  readonly error = signal('');
  readonly asking = signal('');

  when(stamp: string): string {
    return new Date(stamp).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  text(line: Line): string {
    const data = this.schedule();
    const shift = data.turnos.find((t) => t.id === line.turno_id)?.codigo ?? '?';
    const sector = data.setores.find((s) => s.id === line.setor_id)?.nome ?? '?';
    return `${line.pessoa} ${line.acao}: ${shortDate(line.data)}, ${shift} em ${sector}`;
  }

  async load(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const found = await firstValueFrom(this.http.get<{ excecoes: Item[] }>(`/api/escalas/${this.month()}/excecoes`));
      this.items.set(found.excecoes);
    } catch (error) {
      this.error.set(toFailure(error).erro);
    } finally {
      this.busy.set(false);
    }
  }

  async undo(id: string): Promise<void> {
    if (this.asking() !== id) {
      this.asking.set(id);
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      const url = `/api/escalas/${this.month()}/excecoes/${id}/desfazer`;
      this.changed.emit(await firstValueFrom(this.http.post<Schedule>(url, {})));
      await this.load();
    } catch (error) {
      this.error.set(toFailure(error).erro);
    } finally {
      this.asking.set('');
      this.busy.set(false);
    }
  }
}
