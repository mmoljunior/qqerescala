import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { type ApiFailure, Session, toFailure } from '../core/session';
import { type Field, type Option, REGISTRIES, type Registry, type RegistryName, type Row } from './fields';
import { type Link, emptyModel, fromRow, setPrincipal, toPayload, toggle, toggleLink, upsert } from './model';

@Component({
  selector: 'app-registry-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './registry-page.html',
})
export class RegistryPage {
  /** Vem do `data` da rota. */
  readonly name = input.required<RegistryName>();

  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);

  readonly myId = computed(() => this.session.me()?.id);
  readonly notice = signal('');
  readonly registry = computed(() => REGISTRIES[this.name()]);
  readonly fields = computed<readonly Field[]>(() => this.registry().fields);
  readonly canEdit = computed(() => {
    const role = this.session.me()?.perfil;
    const editors: readonly string[] = (this.registry() as Registry).editors ?? ['admin'];
    return !!role && editors.includes(role);
  });
  readonly rows = signal<Row[]>([]);
  readonly sources = signal<Record<string, Option[]>>({});
  readonly search = signal('');
  readonly model = signal<Row | null>(null);
  readonly failure = signal<ApiFailure | null>(null);
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly secret = signal<{ matricula: string; senha: string } | null>(null);
  readonly filtered = computed(() => {
    const term = this.search().toLowerCase();
    return this.items().filter((i) => `${i.title} ${i.detail}`.toLowerCase().includes(term));
  });
  private readonly items = computed(() => {
    const sources = this.sources();
    const label = (source: string, id: unknown) => sources[source]?.find((o) => o.value === id)?.label ?? '';
    const item = (this.registry() as Registry).item;
    return this.rows().map((row) => {
      const [title, detail] = item
        ? item(row, label)
        : [String(row['nome']), String(row['matricula'] ?? row['codigo'] ?? '')];
      return { row, title, detail };
    });
  });

  constructor() {
    // O mesmo componente é reaproveitado entre os cadastros: recarrega quando o nome muda.
    effect(() => {
      this.name();
      untracked(() => void this.load());
    });
  }

  private async load(): Promise<void> {
    this.model.set(null);
    this.secret.set(null);
    this.notice.set('');
    this.search.set('');
    this.rows.set([]);
    this.failure.set(null);
    this.loading.set(true);
    try {
      const names = [...new Set(this.fields().flatMap((f) => (f.source ? [f.source] : [])))];
      const lists = await Promise.all(names.map((n) => this.get(n)));
      this.sources.set(
        Object.fromEntries(
          names.map((n, i) => [n, lists[i].map((r) => ({ value: String(r['id']), label: String(r['nome']) }))]),
        ),
      );
      this.rows.set(await this.get(this.name()));
    } catch (error) {
      this.failure.set(toFailure(error));
    } finally {
      this.loading.set(false);
    }
  }

  private get(name: string): Promise<Row[]> {
    return firstValueFrom(this.http.get<Row[]>(`/api/${name}`));
  }

  options(field: Field): readonly Option[] {
    return field.options ?? this.sources()[field.source ?? ''] ?? [];
  }

  create(): void {
    this.failure.set(null);
    this.model.set(emptyModel(this.fields()));
  }

  edit(row: Row): void {
    this.failure.set(null);
    this.model.set(fromRow(this.fields(), row));
  }

  set(key: string, value: unknown): void {
    this.model.update((m) => ({ ...m, [key]: value }));
  }

  has(key: string, value: string): boolean {
    return (this.model()?.[key] as string[]).includes(value);
  }

  flip(key: string, value: string): void {
    this.set(key, toggle(this.model()?.[key] as string[], value));
  }

  link(key: string, sector: string): Link | undefined {
    return (this.model()?.[key] as Link[]).find((l) => l.setor_id === sector);
  }

  flipLink(key: string, sector: string): void {
    this.set(key, toggleLink(this.model()?.[key] as Link[], sector));
  }

  principal(key: string, sector: string): void {
    this.set(key, setPrincipal(this.model()?.[key] as Link[], sector));
  }

  async save(event: Event): Promise<void> {
    event.preventDefault();
    const model = this.model();
    if (!model) return;
    this.busy.set(true);
    this.failure.set(null);
    const body = toPayload(this.fields(), model);
    const base = `/api/${this.name()}`;
    try {
      const saved = await firstValueFrom(
        model['id'] ? this.http.put<Row>(`${base}/${model['id']}`, body) : this.http.post<Row>(base, body),
      );
      this.model.set(null);
      const { senha_inicial, ...row } = saved;
      this.rows.update((rows) => upsert(rows, row));
      this.reveal({ ...row, senha_inicial });
    } catch (error) {
      this.failure.set(toFailure(error));
    } finally {
      this.busy.set(false);
    }
  }

  async resetPassword(model: Row): Promise<void> {
    this.failure.set(null);
    try {
      const url = `/api/funcionarios/${model['id']}/senha`;
      const result = await firstValueFrom(this.http.post<Row>(url, {}));
      this.model.set(null);
      // A senha nova muda o `atualizado_em`: sem isto, a próxima edição daria conflito.
      this.rows.update((rows) =>
        rows.map((r) => (r['id'] === model['id'] ? { ...r, atualizado_em: result['atualizado_em'] } : r)),
      );
      this.reveal({ ...result, matricula: model['matricula'] });
    } catch (error) {
      this.failure.set(toFailure(error));
    }
  }

  async resetMfa(model: Row): Promise<void> {
    if (!confirm(`Zerar a verificação em duas etapas de ${String(model['nome'])}? As sessões dessa pessoa serão encerradas.`)) return;
    this.failure.set(null);
    this.notice.set('');
    try {
      await firstValueFrom(this.http.post(`/api/funcionarios/${model['id']}/mfa/zerar`, {}));
      this.model.set(null);
      this.notice.set('Verificação em duas etapas zerada.');
    } catch (error) {
      this.failure.set(toFailure(error));
    }
  }

  private reveal(row: Row): void {
    if (row['senha_inicial']) {
      this.secret.set({ matricula: String(row['matricula']), senha: String(row['senha_inicial']) });
    }
  }
}
