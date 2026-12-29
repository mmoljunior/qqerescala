# Entrega 2.2a: aviso de edição, publicação e ajuste (plano de implementação)

> **Para quem executa:** use superpowers:executing-plans (nesta sessão) ou superpowers:subagent-driven-development, tarefa por tarefa. Os passos usam caixas (`- [ ]`) para acompanhar.

**Objetivo:** a gestão publica cada setor e corrige a escala publicada sem perder o rastro; duas pessoas não editam o mesmo dia sem saber.

**Arquitetura:** o Worker continua lendo tudo num `db.batch` e gravando em outro. A validação no servidor usa a mesma função `validate` da tela.

**Stack:** TypeScript 5.9, Hono 4, D1, Angular 21, Vitest 4. Nenhuma dependência nova.

**Desenho:** [escala.md](escala.md). Ler junto.

**Fica para a 2.2b:** Minha escala, link de leitura e consulta offline.

## Restrições globais

- Textos, mensagens e commits em pt-BR; identificadores em inglês, salvo nomes de tabela e coluna. Sem `any`.
- Toda consulta e escrita filtra por `org_id`; no máximo 3 idas ao D1 por requisição, sessão incluída.
- Sem biblioteca de UI e sem emoji; cores só por variável CSS; alvo de toque de 44px; nada informado só por cor.
- Regras de validação só em `packages/regras`.
- Um commit por tarefa, com a entrada no `CHANGELOG.md`.
- Antes de concluir: `npm run build`, `npm test` e `npm run typecheck` na raiz.
- Cada bloco `diff` se aplica sobre o resultado do bloco anterior: salve-o num arquivo fora do repositório e rode `git apply --whitespace=nowarn arquivo.diff` na raiz.

## Tarefa 1: Aviso de dia em edição

Quem abre o dia de uma pessoa o reserva por 3 minutos (tabela `bloqueios`). Uma segunda pessoa é avisada ao abrir, com o nome de quem está editando, e não consegue salvar. Salvar ou fechar libera. Não há consulta periódica: quem espera usa "Tentar de novo". A conferência de versão (409) continua como garantia.

**Arquivos**

- `apps/api/src/escalas.ts`
- `apps/api/test/bloqueio.test.ts`
- `apps/api/test/cenario.ts`
- `apps/api/test/consultas.test.ts`
- `apps/web/src/app/schedule/schedule-page.html`
- `apps/web/src/app/schedule/schedule-page.ts`
- `apps/web/src/styles.css`
- `packages/db/migrations/0003_bloqueios.sql`

- [ ] **Passo 1: escrever os testes**

```diff
diff --git a/apps/api/test/bloqueio.test.ts b/apps/api/test/bloqueio.test.ts
new file mode 100644
index 0000000..efbb006
--- /dev/null
+++ b/apps/api/test/bloqueio.test.ts
@@ -0,0 +1,33 @@
+import { env } from 'cloudflare:workers';
+import { describe, expect, it } from 'vitest';
+import { json } from './helpers.ts';
+import { scheduleScenario } from './cenario.ts';
+
+describe('dia em edição', () => {
+  it('avisa a segunda pessoa, com o nome de quem está editando', async () => {
+    const t = await scheduleScenario();
+    expect((await t.lock(t.cookie)).status).toBe(204);
+    expect((await t.lock(t.cookie)).status).toBe(204); // a própria pessoa pode abrir de novo
+    const second = await t.lock(t.managerCookie);
+    expect(second.status).toBe(423);
+    expect(await json(second)).toMatchObject({ por: 'Pessoa admin' });
+    expect((await t.put(t.managerCookie, null, t.entry)).status).toBe(423);
+  });
+
+  it('libera ao fechar, ao salvar e ao vencer', async () => {
+    const t = await scheduleScenario();
+    await t.lock(t.cookie);
+    await t.lock(t.cookie, true);
+    expect((await t.lock(t.managerCookie)).status).toBe(204);
+    expect((await t.put(t.managerCookie, null, t.entry)).status).toBe(200);
+    expect((await t.lock(t.cookie)).status).toBe(204);
+    await env.DB.prepare('UPDATE bloqueios SET expira_em = 0 WHERE org_id = ?').bind(t.org).run();
+    expect((await t.lock(t.managerCookie)).status).toBe(204);
+  });
+
+  it('quem não vê a pessoa não reserva o dia dela', async () => {
+    const t = await scheduleScenario();
+    const another = await scheduleScenario();
+    expect((await t.lock(another.cookie)).status).toBe(404);
+  });
+});
diff --git a/apps/api/test/cenario.ts b/apps/api/test/cenario.ts
new file mode 100644
index 0000000..7c0a9a5
--- /dev/null
+++ b/apps/api/test/cenario.ts
@@ -0,0 +1,42 @@
+import { env } from 'cloudflare:workers';
+import { call, json, login, seedSector, seedSession, seedUser } from './helpers.ts';
+
+export async function link(org: string, person: string, sector: string, table = 'vinculos') {
+  const stamp = new Date().toISOString();
+  const extra = table === 'vinculos' ? ', principal' : '';
+  await env.DB.prepare(
+    `INSERT INTO ${table} (org_id, funcionario_id, setor_id, criado_em, atualizado_em${extra})
+     VALUES (?, ?, ?, ?, ?${extra ? ', 1' : ''})`,
+  )
+    .bind(org, person, sector, stamp, stamp)
+    .run();
+}
+
+/** Administrador, gestor, um setor, uma pessoa, o turno M e a escala do mês criada. */
+export async function scheduleScenario(month = '2099-01') {
+  const admin = await seedSession('admin');
+  const { org, ip, cookie } = admin;
+  const sector = await seedSector(org);
+  const person = await seedUser(org, 'funcionario');
+  await link(org, person.id, sector);
+  const shift = await json<{ id: string }>(
+    await call('/turnos', {
+      method: 'POST', cookie,
+      body: { codigo: 'M', nome: 'Manhã', inicio: '07:00', fim: '13:00', noturno: false, cor: 'azul' },
+    }),
+  );
+  await call('/escalas', { method: 'POST', cookie, body: { ano_mes: month } });
+  const manager = await seedUser(org, 'gestor');
+  await link(org, manager.id, sector, 'gestores_setor');
+  const managerCookie = await login(manager.matricula, ip);
+
+  const day = `${month}-05`;
+  const entry = [{ turno_id: shift.id, setor_id: sector }];
+  const post = (path: string, as: string, body: object) => call(`/escalas/${month}/${path}`, { method: 'POST', cookie: as, body });
+  return {
+    ...admin, month, day, sector, person, entry, shift: shift.id, managerCookie, post,
+    put: (as: string, visto: string | null, alocacoes: object[], data = day) =>
+      call(`/escalas/${month}/celula`, { method: 'PUT', cookie: as, body: { funcionario_id: person.id, data, visto, alocacoes } }),
+    lock: (as: string, soltar = false) => post('bloqueio', as, { funcionario_id: person.id, data: day, soltar }),
+  };
+}
diff --git a/apps/api/test/consultas.test.ts b/apps/api/test/consultas.test.ts
index 8db7ebf..5a162a3 100644
--- a/apps/api/test/consultas.test.ts
+++ b/apps/api/test/consultas.test.ts
@@ -117,6 +117,11 @@ describe('idas ao banco por requisição', () => {
       funcionario_id: person.data['id'], data: '2027-03-01', visto: null,
       alocacoes: [{ turno_id: shift.data['id'], setor_id: sector }],
     };
+    const lock = { funcionario_id: person.data['id'], data: '2027-03-01' };
+    const locked = await measure('POST', '/escalas/2027-03/bloqueio', { cookie, body: lock });
+    expect([locked.status, locked.trips]).toEqual([204, 2]);
+    const freed = await measure('POST', '/escalas/2027-03/bloqueio', { cookie, body: { ...lock, soltar: true } });
+    expect([freed.status, freed.trips]).toEqual([204, 2]);
     const saved = await measure('PUT', '/escalas/2027-03/celula', { cookie, body: cell });
     expect([saved.status, saved.trips]).toEqual([200, 3]);
     const stale = await measure('PUT', '/escalas/2027-03/celula', { cookie, body: cell });
```

- [ ] **Passo 2: ver os testes falharem**

Rodar `npm test`. Esperado: falha nos testes novos.

- [ ] **Passo 3: implementar**

```diff
diff --git a/apps/api/src/escalas.ts b/apps/api/src/escalas.ts
index a235410..8b27030 100644
--- a/apps/api/src/escalas.ts
+++ b/apps/api/src/escalas.ts
@@ -4,9 +4,12 @@ import { requireRole, requireSession } from './auth.ts';
 import { type Row, newId, now } from './db.ts';
 import type { AppContext, Session } from './env.ts';
 import { notFound } from './errors.ts';
-import { managedSectorsStatement } from './visibilidade.ts';
+import { managedSectorsStatement, visiblePeople } from './visibilidade.ts';
 
 const DEFAULT_TOLERANCE_H = 6;
+/** Quanto tempo um dia fica reservado para quem o abriu. */
+const LOCK_MS = 3 * 60 * 1000;
+const BUSY = 'Outra pessoa está editando este dia.';
 
 function monthParam(value: string | undefined): string {
   if (!value || !isMonth(value)) throw notFound();
@@ -146,6 +149,53 @@ escalas.post('/', async (c) => {
   return c.json(buildMonth(session, month, results), 201);
 });
 
+/** Reserva o dia para quem abriu o editor, ou o libera com `soltar`. */
+escalas.post('/:mes/bloqueio', async (c) => {
+  const session = c.get('session');
+  const db = c.env.DB;
+  const month = monthParam(c.req.param('mes'));
+  const body = (await c.req.json().catch(() => null)) as { soltar?: unknown } | null;
+  const r = new Reader(body);
+  const person = r.text('funcionario_id', 40);
+  const date = r.date('data');
+  if (!date.startsWith(`${month}-`)) r.fail('data', 'Data fora do mês.');
+  r.done();
+  const where = [session.org_id, person, date] as const;
+
+  if (body?.soltar === true) {
+    await db
+      .prepare('DELETE FROM bloqueios WHERE org_id = ? AND funcionario_id = ? AND data = ? AND autor_id = ?')
+      .bind(...where, session.id)
+      .run();
+    return c.body(null, 204);
+  }
+
+  const visible = visiblePeople(session, 'f.id');
+  const time = Date.now();
+  const stamp = now();
+  const [, holder] = await db.batch<Row>([
+    db
+      .prepare(
+        `INSERT INTO bloqueios (org_id, funcionario_id, data, autor_id, expira_em, criado_em, atualizado_em)
+         SELECT ?1, f.id, ?4, ?5, ?6, ?7, ?7 FROM funcionarios f WHERE f.org_id = ?1 AND f.id = ?3 AND ${visible.sql}
+         ON CONFLICT (org_id, funcionario_id, data) DO UPDATE SET autor_id = ?5, expira_em = ?6, atualizado_em = ?7
+         WHERE bloqueios.expira_em <= ?8 OR bloqueios.autor_id = ?5`,
+      )
+      .bind(session.org_id, visible.bind, person, date, session.id, time + LOCK_MS, stamp, time),
+    db
+      .prepare(
+        `SELECT b.autor_id, f.nome FROM bloqueios b JOIN funcionarios f ON f.id = b.autor_id
+         JOIN funcionarios p ON p.id = b.funcionario_id
+         WHERE b.org_id = ?1 AND b.funcionario_id = ?3 AND b.data = ?4 AND ${visiblePeople(session, 'p.id').sql}`,
+      )
+      .bind(session.org_id, visible.bind, person, date),
+  ]);
+  const current = holder.results[0];
+  if (!current) throw notFound();
+  if (current['autor_id'] !== session.id) return c.json({ erro: BUSY, por: current['nome'] }, 423);
+  return c.body(null, 204);
+});
+
 /** Versão e turnos atuais de uma célula, para a resposta e para o conflito. */
 function cellStatements(db: D1Database, scheduleOf: readonly string[], person: string, date: string): D1PreparedStatement[] {
   return [
@@ -190,12 +240,18 @@ escalas.put('/:mes/celula', async (c) => {
   });
 
   const scheduleOf = [session.org_id, month] as const;
-  const [schedules, people, links, sectors, shifts, version, current] = await db.batch<Row>([
+  const [schedules, people, links, sectors, shifts, locks, version, current] = await db.batch<Row>([
     db.prepare('SELECT id FROM escalas WHERE org_id = ? AND ano_mes = ?').bind(...scheduleOf),
     db.prepare('SELECT escalavel FROM funcionarios WHERE id = ? AND org_id = ? AND ativo = 1').bind(person, session.org_id),
     db.prepare('SELECT setor_id FROM vinculos WHERE funcionario_id = ? AND org_id = ?').bind(person, session.org_id),
     managedSectorsStatement(db, session),
     db.prepare('SELECT id FROM turnos WHERE org_id = ? AND ativo = 1').bind(session.org_id),
+    db
+      .prepare(
+        `SELECT f.nome FROM bloqueios b JOIN funcionarios f ON f.id = b.autor_id
+         WHERE b.org_id = ? AND b.funcionario_id = ? AND b.data = ? AND b.autor_id <> ? AND b.expira_em > ?`,
+      )
+      .bind(session.org_id, person, date, session.id, Date.now()),
     ...cellStatements(db, scheduleOf, person, date),
   ]);
   const scheduleId = schedules.results[0]?.['id'] as string | undefined;
@@ -220,6 +276,7 @@ escalas.put('/:mes/celula', async (c) => {
     r.fail('alocacoes', 'A pessoa já tem este turno em outro setor.');
   }
   r.done();
+  if (locks.results[0]) return c.json({ erro: BUSY, por: locks.results[0]['nome'] }, 423);
 
   const previous = (version.results[0]?.['atualizado_em'] as string | undefined) ?? null;
   if (previous !== seen) return c.json({ erro: stale, celula: cellBody(person, date, version, current) }, 409);
@@ -255,6 +312,9 @@ escalas.put('/:mes/celula', async (c) => {
         )
         .bind(newId(), session.org_id, ...key, e.turno_id, e.setor_id, stamp, stamp, ...key, stamp),
     ),
+    db
+      .prepare('DELETE FROM bloqueios WHERE org_id = ? AND funcionario_id = ? AND data = ? AND autor_id = ?')
+      .bind(session.org_id, person, date, session.id),
     ...cellStatements(db, scheduleOf, person, date),
   ]);
   const [after, allocations] = results.slice(-2);
diff --git a/apps/web/src/app/schedule/schedule-page.html b/apps/web/src/app/schedule/schedule-page.html
index 55c781b..02fc547 100644
--- a/apps/web/src/app/schedule/schedule-page.html
+++ b/apps/web/src/app/schedule/schedule-page.html
@@ -75,6 +75,10 @@
     @if (editor(); as e) {
       <form class="card editor" (submit)="save($event)" aria-label="Turnos do dia">
         <b>{{ e.title }}</b>
+        @if (lockedBy()) {
+          <p class="warn" role="alert"><b>{{ lockedBy() }}</b> está editando este dia.</p>
+          <button type="button" (click)="claim(e.person, e.date)">Tentar de novo</button>
+        }
         @if (conflict()) {
           <p class="warn" role="alert">
             Outra pessoa alterou este dia. Agora está: <b>{{ conflict() }}</b>.
@@ -84,6 +88,7 @@
         @for (problem of e.problems; track $index) {
           <p [class]="problem.severidade === 'erro' ? 'error' : 'warn'">{{ problem.mensagem }}</p>
         }
+        <fieldset class="plain" [disabled]="!!lockedBy()">
         @for (entry of e.entries; track $index; let i = $index) {
           <div class="toolbar">
             <label>Turno
@@ -108,8 +113,9 @@
         <div class="toolbar">
           <button type="button" (click)="add()">Adicionar turno</button>
           <button class="primary" type="submit" [disabled]="busy()">Salvar</button>
-          <button type="button" (click)="editing.set(null)">Fechar</button>
         </div>
+        </fieldset>
+        <button type="button" (click)="close()">Fechar</button>
       </form>
     }
 
diff --git a/apps/web/src/app/schedule/schedule-page.ts b/apps/web/src/app/schedule/schedule-page.ts
index b618c49..e6ddbb1 100644
--- a/apps/web/src/app/schedule/schedule-page.ts
+++ b/apps/web/src/app/schedule/schedule-page.ts
@@ -1,5 +1,5 @@
 import { HttpClient, HttpErrorResponse } from '@angular/common/http';
-import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
+import { ChangeDetectionStrategy, Component, type OnDestroy, computed, inject, signal } from '@angular/core';
 import { type Violation, shortDate, validate } from '@qqerescala/regras';
 import { firstValueFrom } from 'rxjs';
 import { type ApiFailure, toFailure } from '../core/session';
@@ -26,7 +26,7 @@ const currentMonth = (): string => {
   changeDetection: ChangeDetectionStrategy.OnPush,
   templateUrl: './schedule-page.html',
 })
-export class SchedulePage {
+export class SchedulePage implements OnDestroy {
   private readonly http = inject(HttpClient);
 
   readonly month = signal(currentMonth());
@@ -39,6 +39,8 @@ export class SchedulePage {
   readonly editing = signal<Editing | null>(null);
   /** O que outra pessoa gravou na célula aberta; a escolha de quem edita continua no formulário. */
   readonly conflict = signal('');
+  /** Nome de quem está editando o dia aberto; enquanto houver, o formulário fica travado. */
+  readonly lockedBy = signal('');
   readonly placeholders = [0, 1, 2, 3, 4, 5];
 
   readonly violations = computed<Violation[]>(() => {
@@ -81,6 +83,10 @@ export class SchedulePage {
     void this.load();
   }
 
+  ngOnDestroy(): void {
+    this.release();
+  }
+
   async load(): Promise<void> {
     const month = this.month();
     this.loading.set(true);
@@ -107,6 +113,8 @@ export class SchedulePage {
 
   pickMonth(value: string): void {
     if (!value) return;
+    this.release();
+    this.editing.set(null);
     this.month.set(value);
     void this.load();
   }
@@ -128,10 +136,44 @@ export class SchedulePage {
     if (!data || !this.editable()) return;
     this.failure.set(null);
     this.conflict.set('');
+    this.release();
+    this.lockedBy.set('');
     const entries = data.alocacoes
       .filter((a) => a.funcionario_id === person && a.data === date && data.setores_geridos.includes(a.setor_id))
       .map((a) => ({ turno_id: a.turno_id, setor_id: a.setor_id }));
     this.editing.set({ person, date, entries });
+    void this.claim(person, date);
+  }
+
+  /** Reserva o dia; se outra pessoa já o abriu, avisa e trava o formulário. */
+  async claim(person: string, date: string): Promise<void> {
+    try {
+      await firstValueFrom(this.http.post(`/api/escalas/${this.month()}/bloqueio`, { funcionario_id: person, data: date }));
+      if (this.isOpen(person, date)) this.lockedBy.set('');
+    } catch (error) {
+      if (!this.isOpen(person, date)) return;
+      if (error instanceof HttpErrorResponse && error.status === 423) this.lockedBy.set(String(error.error?.por));
+      else this.failure.set(toFailure(error));
+    }
+  }
+
+  close(): void {
+    this.release();
+    this.lockedBy.set('');
+    this.editing.set(null);
+  }
+
+  /** Libera o dia reservado. Se o pedido falhar, a reserva vence sozinha. */
+  private release(): void {
+    const open = this.editing();
+    if (!open || this.lockedBy()) return;
+    const body = { funcionario_id: open.person, data: open.date, soltar: true };
+    this.http.post(`/api/escalas/${this.month()}/bloqueio`, body).subscribe({ error: () => undefined });
+  }
+
+  private isOpen(person: string, date: string): boolean {
+    const open = this.editing();
+    return open?.person === person && open.date === date;
   }
 
   add(): void {
@@ -174,6 +216,10 @@ export class SchedulePage {
       this.schedule.update((s) => s && applyCell(s, saved));
       this.editing.set(null);
     } catch (error) {
+      if (error instanceof HttpErrorResponse && error.status === 423) {
+        this.lockedBy.set(String(error.error?.por));
+        return;
+      }
       const current = error instanceof HttpErrorResponse && error.status === 409 ? (error.error?.celula as SavedCell) : null;
       if (current) {
         this.schedule.update((s) => s && applyCell(s, current));
diff --git a/apps/web/src/styles.css b/apps/web/src/styles.css
index 39402b0..edae594 100644
--- a/apps/web/src/styles.css
+++ b/apps/web/src/styles.css
@@ -68,6 +68,7 @@ main.wide { max-width: none; }
 /* Esqueleto do conteúdo enquanto a resposta não chega. */
 .skeletons { display: grid; gap: 4px; }
 .skeleton { height: 44px; border-radius: 8px; background: var(--borda); }
+fieldset.plain { border: 0; padding: 0; margin: 0; gap: 12px; }
 .editor { position: sticky; bottom: 0; z-index: 4; max-height: 60vh; overflow: auto; }
 .issues { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: 320px; overflow: auto; }
 .issues button { width: 100%; justify-content: flex-start; min-height: 44px; text-align: left; border: 0; }
diff --git a/packages/db/migrations/0003_bloqueios.sql b/packages/db/migrations/0003_bloqueios.sql
new file mode 100644
index 0000000..9fb310f
--- /dev/null
+++ b/packages/db/migrations/0003_bloqueios.sql
@@ -0,0 +1,11 @@
+-- Quem está com o dia de uma pessoa aberto. Vence sozinho.
+CREATE TABLE bloqueios (
+  org_id TEXT NOT NULL REFERENCES organizacoes(id),
+  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
+  data TEXT NOT NULL,
+  autor_id TEXT NOT NULL REFERENCES funcionarios(id),
+  expira_em INTEGER NOT NULL,
+  criado_em TEXT NOT NULL,
+  atualizado_em TEXT NOT NULL,
+  PRIMARY KEY (org_id, funcionario_id, data)
+);
```

- [ ] **Passo 4: verificar**

Rodar `npm test`, `npm run build` e `npm run typecheck`. Esperado: tudo sem erro.

- [ ] **Passo 5: commit**

Acrescentar ao `CHANGELOG.md`, em **Não lançado > Adicionado**:

```markdown
- Cadastrar o aviso de dia em edição por outra pessoa.
```

```bash
git add CHANGELOG.md apps/api apps/web packages/db
git commit -m "feat: avisa quando o dia está em edição por outra pessoa" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

## Tarefa 2: Publicação por setor

`POST /api/escalas/:mes/publicar` valida o setor no servidor: erro (R1 a R6) barra, aviso pede confirmação. A regra do que pesa em cada setor é `sectorViolations`, em `packages/regras`, usada pela tela e pelo Worker.

**Arquivos**

- `apps/api/src/escalas.ts`
- `apps/api/test/consultas.test.ts`
- `apps/api/test/publicacao.test.ts`
- `apps/web/src/app/schedule/grid.spec.ts`
- `apps/web/src/app/schedule/grid.ts`
- `apps/web/src/app/schedule/schedule-page.html`
- `apps/web/src/app/schedule/schedule-page.ts`
- `packages/regras/src/escala.ts`
- `packages/regras/src/publicacao.test.ts`

- [ ] **Passo 1: escrever os testes**

```diff
diff --git a/apps/api/test/consultas.test.ts b/apps/api/test/consultas.test.ts
index 5a162a3..9d14a36 100644
--- a/apps/api/test/consultas.test.ts
+++ b/apps/api/test/consultas.test.ts
@@ -117,6 +117,9 @@ describe('idas ao banco por requisição', () => {
       funcionario_id: person.data['id'], data: '2027-03-01', visto: null,
       alocacoes: [{ turno_id: shift.data['id'], setor_id: sector }],
     };
+    const publication = { setor_id: sector, confirmar_avisos: true };
+    const published = await measure('POST', '/escalas/2027-03/publicar', { cookie, body: publication });
+    expect(published.trips).toBeLessThanOrEqual(3);
     const lock = { funcionario_id: person.data['id'], data: '2027-03-01' };
     const locked = await measure('POST', '/escalas/2027-03/bloqueio', { cookie, body: lock });
     expect([locked.status, locked.trips]).toEqual([204, 2]);
diff --git a/apps/api/test/publicacao.test.ts b/apps/api/test/publicacao.test.ts
new file mode 100644
index 0000000..417a1cb
--- /dev/null
+++ b/apps/api/test/publicacao.test.ts
@@ -0,0 +1,55 @@
+import { env } from 'cloudflare:workers';
+import { describe, expect, it } from 'vitest';
+import { call, json } from './helpers.ts';
+import { scheduleScenario } from './cenario.ts';
+
+type Scenario = Awaited<ReturnType<typeof scheduleScenario>>;
+
+const publish = (t: Scenario, as = t.cookie, confirmar_avisos = false) =>
+  t.post('publicar', as, { setor_id: t.sector, confirmar_avisos });
+const published = async (t: Scenario) =>
+  (await json<{ setores_publicados: string[] }>(await call(`/escalas/${t.month}`, { cookie: t.cookie }))).setores_publicados;
+
+describe('publicação por setor', () => {
+  it('publica um setor sem problemas e registra no histórico', async () => {
+    const t = await scheduleScenario();
+    expect(await published(t)).toEqual([]);
+    const response = await publish(t, t.managerCookie);
+    expect(response.status).toBe(200);
+    expect(await published(t)).toEqual([t.sector]);
+    const history = await env.DB.prepare("SELECT COUNT(*) AS n FROM historico WHERE org_id = ? AND entidade = 'escala_setores'")
+      .bind(t.org)
+      .first<{ n: number }>();
+    expect(history?.n).toBe(1);
+    expect((await publish(t)).status).toBe(409);
+  });
+
+  it('aviso pede confirmação', async () => {
+    const t = await scheduleScenario();
+    await call('/coberturas', {
+      method: 'POST', cookie: t.cookie,
+      body: { setor_id: t.sector, turno_id: t.shift, tipo_dia: 'util', minimo: 1 },
+    });
+    const asked = await publish(t);
+    expect(asked.status).toBe(409);
+    expect((await json<{ avisos: string[] }>(asked)).avisos.length).toBeGreaterThan(0);
+    expect((await publish(t, t.cookie, true)).status).toBe(200);
+  });
+
+  it('erro barra mesmo com confirmação', async () => {
+    const t = await scheduleScenario();
+    await t.put(t.cookie, null, t.entry);
+    await call('/indisponibilidades', {
+      method: 'POST', cookie: t.cookie,
+      body: { funcionario_id: t.person.id, tipo: 'folga', data_ini: t.day, data_fim: t.day, status: 'aprovada' },
+    });
+    expect((await publish(t, t.cookie, true)).status).toBe(422);
+    expect(await published(t)).toEqual([]);
+  });
+
+  it('gestor de outro setor não publica', async () => {
+    const t = await scheduleScenario();
+    const another = await scheduleScenario();
+    expect((await publish(t, another.managerCookie)).status).toBe(404);
+  });
+});
diff --git a/apps/web/src/app/schedule/grid.spec.ts b/apps/web/src/app/schedule/grid.spec.ts
index 86a4400..be76f2d 100644
--- a/apps/web/src/app/schedule/grid.spec.ts
+++ b/apps/web/src/app/schedule/grid.spec.ts
@@ -9,7 +9,7 @@ const person = {
 
 const schedule: Schedule = {
   id: 'e', fechada: false, ano_mes: '2027-01', tolerancia_h: 6, feriado_fds: false, feriados: [],
-  setores: [{ id: 's1', nome: 'Clínica' }], setores_geridos: ['s1'], celulas: [],
+  setores: [{ id: 's1', nome: 'Clínica' }], setores_geridos: ['s1'], setores_publicados: [], celulas: [],
   turnos: [{ id: 'm', codigo: 'M', inicio: '07:00', duracao_min: 360 }],
   regimes: [], pessoas: [person, { ...person, id: 'bia', nome: 'Bia', setores: ['s2'] }],
   alocacoes: [{ funcionario_id: 'ana', data: '2027-01-04', turno_id: 'm', setor_id: 's1' }],
diff --git a/packages/regras/src/publicacao.test.ts b/packages/regras/src/publicacao.test.ts
new file mode 100644
index 0000000..40924d7
--- /dev/null
+++ b/packages/regras/src/publicacao.test.ts
@@ -0,0 +1,36 @@
+import { describe, expect, it } from 'vitest';
+import { type ScheduleData, sectorViolations } from './escala';
+
+const data: ScheduleData = {
+  ano_mes: '2099-01',
+  tolerancia_h: 0,
+  feriado_fds: false,
+  feriados: [],
+  turnos: [],
+  regimes: [],
+  pessoas: [
+    { id: 'p', nome: 'P', funcao: 'x', regime_id: null, fim_de_semana: 'sim', max_fds_mes: null, plantoes_mes: null, escalavel: 1, setores: ['a'] },
+  ],
+  alocacoes: [{ funcionario_id: 'p', data: '2099-01-05', turno_id: 'm', setor_id: 'a' }],
+  anteriores: [],
+  indisponibilidades: [],
+  coberturas: [],
+};
+
+const problem = (where: object) => ({ regra: 'R4' as const, severidade: 'erro' as const, mensagem: 'm', ...where });
+
+describe('problemas que pesam na publicação', () => {
+  it('pega o setor, o dia em que a pessoa está nele e o mês de quem é dele', () => {
+    const found = [
+      problem({ setor_id: 'a' }),
+      problem({ setor_id: 'b', funcionario_id: 'p', data: '2099-01-05' }),
+      problem({ funcionario_id: 'p' }),
+    ];
+    expect(sectorViolations(data, 'a', found)).toHaveLength(3);
+  });
+
+  it('ignora o que é só de outro setor', () => {
+    const found = [problem({ setor_id: 'b' }), problem({ setor_id: 'b', funcionario_id: 'p', data: '2099-01-09' })];
+    expect(sectorViolations(data, 'a', found)).toEqual([]);
+  });
+});
```

- [ ] **Passo 2: ver os testes falharem**

Rodar `npm test`. Esperado: falha nos testes novos.

- [ ] **Passo 3: implementar**

```diff
diff --git a/apps/api/src/escalas.ts b/apps/api/src/escalas.ts
index 8b27030..2bcd1a4 100644
--- a/apps/api/src/escalas.ts
+++ b/apps/api/src/escalas.ts
@@ -1,4 +1,4 @@
-import { Reader, addDays, isMonth, monthDays } from '@qqerescala/regras';
+import { Reader, type ScheduleData, addDays, isMonth, monthDays, sectorViolations } from '@qqerescala/regras';
 import { Hono } from 'hono';
 import { requireRole, requireSession } from './auth.ts';
 import { type Row, newId, now } from './db.ts';
@@ -58,13 +58,24 @@ function monthStatements(db: D1Database, session: Session, month: string): D1Pre
       org, first, last,
     ),
     all('SELECT setor_id, turno_id, tipo_dia, funcao, minimo FROM coberturas WHERE org_id = ? AND ativo = 1', org),
+    publishedStatement(db, org, month),
   ];
 }
 
+/** Setores já publicados no mês. */
+function publishedStatement(db: D1Database, org: string, month: string): D1PreparedStatement {
+  return db
+    .prepare(
+      `SELECT p.setor_id FROM escala_setores p JOIN escalas s ON s.id = p.escala_id
+       WHERE s.org_id = ? AND s.ano_mes = ? AND p.status = 'publicada'`,
+    )
+    .bind(org, month);
+}
+
 /** Monta a resposta do mês a partir do resultado de `monthStatements`. */
 function buildMonth(session: Session, month: string, results: D1Result<Row>[]) {
   const first = `${month}-01`;
-  const [schedules, sectorsManaged, config, sectors, shifts, regimes, regimeShifts, people, links, allocations, cells, holidays, absences, coverage] =
+  const [schedules, sectorsManaged, config, sectors, shifts, regimes, regimeShifts, people, links, allocations, cells, holidays, absences, coverage, published] =
     results.map((r) => r.results);
   const schedule = schedules[0];
   if (!schedule) throw notFound();
@@ -95,6 +106,7 @@ function buildMonth(session: Session, month: string, results: D1Result<Row>[]) {
     feriado_fds: settings.feriado_fds ?? false,
     setores: sectors,
     setores_geridos: [...managed],
+    setores_publicados: published.map((p) => String(p['setor_id'])),
     feriados: holidays.map((h) => h['data']),
     turnos: shifts,
     regimes: regimes.map((r) => ({
@@ -149,6 +161,54 @@ escalas.post('/', async (c) => {
   return c.json(buildMonth(session, month, results), 201);
 });
 
+/** Publica o setor no mês. Erro (R1 a R6) barra; aviso pede confirmação. */
+escalas.post('/:mes/publicar', async (c) => {
+  const session = c.get('session');
+  const db = c.env.DB;
+  const month = monthParam(c.req.param('mes'));
+  const body = (await c.req.json().catch(() => null)) as { confirmar_avisos?: unknown } | null;
+  const r = new Reader(body);
+  const sector = r.text('setor_id', 40);
+  r.done();
+
+  const data = buildMonth(session, month, await db.batch<Row>(monthStatements(db, session, month)));
+  if (!data.setores_geridos.includes(sector)) throw notFound();
+  if (data.fechada) return c.json({ erro: 'O mês está fechado.' }, 409);
+  if (data.setores_publicados.includes(sector)) return c.json({ erro: 'Este setor já está publicado.' }, 409);
+
+  const found = sectorViolations(data as unknown as ScheduleData, sector);
+  const errors = found.filter((v) => v.severidade === 'erro');
+  if (errors.length) {
+    return c.json({ erro: `Corrija os erros antes de publicar (${errors.length}).`, problemas: errors.map((v) => v.mensagem) }, 422);
+  }
+  if (found.length && body?.confirmar_avisos !== true) {
+    return c.json({ erro: `Há avisos (${found.length}). Confirme para publicar.`, avisos: found.map((v) => v.mensagem) }, 409);
+  }
+
+  const stamp = now();
+  await db.batch([
+    db
+      .prepare(
+        `INSERT INTO escala_setores (org_id, escala_id, setor_id, status, versao, publicada_em, criado_em, atualizado_em)
+         VALUES (?1, ?2, ?3, 'publicada', 1, ?4, ?4, ?4)
+         ON CONFLICT (escala_id, setor_id) DO UPDATE SET status = 'publicada', versao = versao + 1, publicada_em = ?4, atualizado_em = ?4
+         WHERE escala_setores.status = 'rascunho'`,
+      )
+      .bind(session.org_id, data.id, sector, stamp),
+    db
+      .prepare(
+        `INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, antes, depois, criado_em, atualizado_em)
+         SELECT ?1, ?2, ?3, 'escala_setores', ?4, 'editar', NULL, ?5, ?6, ?6
+         WHERE EXISTS (SELECT 1 FROM escala_setores WHERE escala_id = ?7 AND setor_id = ?8 AND atualizado_em = ?6)`,
+      )
+      .bind(
+        newId(), session.org_id, session.id, `${data.id}:${sector}`,
+        JSON.stringify({ status: 'publicada', avisos: found.length }), stamp, data.id, sector,
+      ),
+  ]);
+  return c.json({ setores_publicados: [...data.setores_publicados, sector] });
+});
+
 /** Reserva o dia para quem abriu o editor, ou o libera com `soltar`. */
 escalas.post('/:mes/bloqueio', async (c) => {
   const session = c.get('session');
diff --git a/apps/web/src/app/schedule/grid.ts b/apps/web/src/app/schedule/grid.ts
index 43f0e20..5ce370d 100644
--- a/apps/web/src/app/schedule/grid.ts
+++ b/apps/web/src/app/schedule/grid.ts
@@ -17,6 +17,7 @@ export interface Schedule extends ScheduleData {
   fechada: boolean;
   setores: Sector[];
   setores_geridos: string[];
+  setores_publicados: string[];
   celulas: CellVersion[];
 }
 
diff --git a/apps/web/src/app/schedule/schedule-page.html b/apps/web/src/app/schedule/schedule-page.html
index 02fc547..c6d868b 100644
--- a/apps/web/src/app/schedule/schedule-page.html
+++ b/apps/web/src/app/schedule/schedule-page.html
@@ -4,7 +4,7 @@
     <label>Mês <input type="month" [value]="month()" (change)="pickMonth($any($event.target).value)" /></label>
     @if (schedule(); as s) {
       <label>Setor
-        <select (change)="sector.set($any($event.target).value)">
+        <select (change)="pickSector($any($event.target).value)">
           <option value="" [selected]="!sector()">Todos</option>
           @for (option of s.setores; track option.id) {
             @if (s.setores_geridos.includes(option.id)) {
@@ -17,6 +17,16 @@
         {{ errors() }} {{ errors() === 1 ? 'erro' : 'erros' }},
         {{ shown().length - errors() }} {{ shown().length - errors() === 1 ? 'aviso' : 'avisos' }}
       </p>
+      @if (publication(); as p) {
+        @if (p.published) {
+          <p class="ok">Publicada</p>
+        } @else {
+          <p>Rascunho</p>
+          @if (editable()) {
+            <button type="button" (click)="askPublication()">Publicar setor</button>
+          }
+        }
+      }
     }
   </div>
 
@@ -33,6 +43,28 @@
     </div>
   }
 
+  @if (publishing() && publication(); as p) {
+    <section class="card" aria-label="Publicar setor">
+      <b>Publicar {{ p.name }}</b>
+      @if (p.errors) {
+        <p class="error" role="alert">
+          Corrija {{ p.errors === 1 ? '1 erro' : p.errors + ' erros' }} antes de publicar.
+        </p>
+      } @else {
+        @if (p.warnings) {
+          <p class="warn">
+            Há {{ p.warnings === 1 ? '1 aviso' : p.warnings + ' avisos' }}. Confira a lista abaixo da grade.
+          </p>
+        }
+        <p>Depois de publicada, cada mudança fica registrada como ajuste.</p>
+      }
+      <div class="toolbar">
+        <button class="primary" type="button" [disabled]="busy() || !!p.errors" (click)="publish()">Confirmar publicação</button>
+        <button type="button" (click)="publishing.set(false)">Cancelar</button>
+      </div>
+    </section>
+  }
+
   @if (schedule(); as s) {
     @if (lines().length) {
       <div class="grid-box">
diff --git a/apps/web/src/app/schedule/schedule-page.ts b/apps/web/src/app/schedule/schedule-page.ts
index e6ddbb1..da881a6 100644
--- a/apps/web/src/app/schedule/schedule-page.ts
+++ b/apps/web/src/app/schedule/schedule-page.ts
@@ -1,6 +1,6 @@
 import { HttpClient, HttpErrorResponse } from '@angular/common/http';
 import { ChangeDetectionStrategy, Component, type OnDestroy, computed, inject, signal } from '@angular/core';
-import { type Violation, shortDate, validate } from '@qqerescala/regras';
+import { type Violation, sectorViolations, shortDate, validate } from '@qqerescala/regras';
 import { firstValueFrom } from 'rxjs';
 import { type ApiFailure, toFailure } from '../core/session';
 import { type SavedCell, type Schedule, applyCell, buildLines, columns, describeCell, gaps, key } from './grid';
@@ -41,6 +41,8 @@ export class SchedulePage implements OnDestroy {
   readonly conflict = signal('');
   /** Nome de quem está editando o dia aberto; enquanto houver, o formulário fica travado. */
   readonly lockedBy = signal('');
+  /** Aberta a confirmação de publicação. */
+  readonly publishing = signal(false);
   readonly placeholders = [0, 1, 2, 3, 4, 5];
 
   readonly violations = computed<Violation[]>(() => {
@@ -63,6 +65,20 @@ export class SchedulePage implements OnDestroy {
   });
   readonly gaps = computed(() => gaps(this.month(), this.violations(), this.sector()));
 
+  readonly publication = computed(() => {
+    const data = this.schedule();
+    const sector = this.sector();
+    if (!data || !sector) return null;
+    const found = sectorViolations(data, sector, this.violations());
+    const errors = found.filter((v) => v.severidade === 'erro').length;
+    return {
+      name: data.setores.find((s) => s.id === sector)?.nome ?? '',
+      published: data.setores_publicados.includes(sector),
+      errors,
+      warnings: found.length - errors,
+    };
+  });
+
   readonly editable = computed(() => !!this.schedule() && !this.schedule()!.fechada);
   readonly editor = computed(() => {
     const open = this.editing();
@@ -111,10 +127,41 @@ export class SchedulePage implements OnDestroy {
     if (!data.setores_geridos.includes(this.sector())) this.sector.set(data.setores_geridos[0] ?? '');
   }
 
+  pickSector(value: string): void {
+    this.publishing.set(false);
+    this.sector.set(value);
+  }
+
+  askPublication(): void {
+    this.close();
+    this.failure.set(null);
+    this.publishing.set(true);
+  }
+
+  async publish(): Promise<void> {
+    this.busy.set(true);
+    this.failure.set(null);
+    try {
+      const done = await firstValueFrom(
+        this.http.post<{ setores_publicados: string[] }>(`/api/escalas/${this.month()}/publicar`, {
+          setor_id: this.sector(),
+          confirmar_avisos: true,
+        }),
+      );
+      this.schedule.update((s) => s && { ...s, ...done });
+      this.publishing.set(false);
+    } catch (error) {
+      this.failure.set(toFailure(error));
+    } finally {
+      this.busy.set(false);
+    }
+  }
+
   pickMonth(value: string): void {
     if (!value) return;
     this.release();
     this.editing.set(null);
+    this.publishing.set(false);
     this.month.set(value);
     void this.load();
   }
@@ -135,6 +182,7 @@ export class SchedulePage implements OnDestroy {
     const data = this.schedule();
     if (!data || !this.editable()) return;
     this.failure.set(null);
+    this.publishing.set(false);
     this.conflict.set('');
     this.release();
     this.lockedBy.set('');
diff --git a/packages/regras/src/escala.ts b/packages/regras/src/escala.ts
index 949bacf..39cfa0b 100644
--- a/packages/regras/src/escala.ts
+++ b/packages/regras/src/escala.ts
@@ -163,6 +163,20 @@ export function validate(data: ScheduleData): Violation[] {
   return found;
 }
 
+/**
+ * O que pesa na publicação de um setor: a cobertura dele, os problemas nos turnos dele ou em dia em que
+ * a pessoa trabalha nele, e os do mês de quem é do setor.
+ */
+export function sectorViolations(data: ScheduleData, sector: string, found: readonly Violation[] = validate(data)): Violation[] {
+  const there = new Set(data.alocacoes.filter((a) => a.setor_id === sector).map((a) => `${a.funcionario_id}|${a.data}`));
+  const members = new Set(data.pessoas.filter((p) => p.setores.includes(sector)).map((p) => p.id));
+  return found.filter((v) => {
+    if (v.setor_id === sector) return true;
+    if (!v.funcionario_id) return false;
+    return v.data ? there.has(`${v.funcionario_id}|${v.data}`) : members.has(v.funcionario_id);
+  });
+}
+
 type Add = (regra: Rule, mensagem: string, where?: Partial<Violation>) => void;
 type At = (s: Slot) => Partial<Violation>;
 type Who = (s: Slot) => string;
```

- [ ] **Passo 4: verificar**

Rodar `npm test`, `npm run build` e `npm run typecheck`. Esperado: tudo sem erro.

- [ ] **Passo 5: commit**

Acrescentar ao `CHANGELOG.md`, em **Não lançado > Adicionado**:

```markdown
- Publicação da escala por setor, com os erros barrando e os avisos pedindo confirmação.
```

```bash
git add CHANGELOG.md apps/api apps/web packages/regras
git commit -m "feat: publica a escala por setor" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

## Tarefa 3: Ajuste depois de publicada

Em setor publicado a alocação não é apagada: a exceção `ajuste` a encerra e cria a nova. Só vale de hoje em diante, no fuso da organização, o servidor recusa o que criar erro de R1 a R6, e a tela pede confirmação dos avisos que a mudança cria (R7 a R10).

**Arquivos**

- `apps/api/src/escalas.ts`
- `apps/api/test/ajuste.test.ts`
- `apps/web/src/app/schedule/grid.spec.ts`
- `apps/web/src/app/schedule/grid.ts`
- `apps/web/src/app/schedule/schedule-page.html`
- `apps/web/src/app/schedule/schedule-page.ts`

- [ ] **Passo 1: escrever os testes**

```diff
diff --git a/apps/api/test/ajuste.test.ts b/apps/api/test/ajuste.test.ts
new file mode 100644
index 0000000..f8baef8
--- /dev/null
+++ b/apps/api/test/ajuste.test.ts
@@ -0,0 +1,72 @@
+import { env } from 'cloudflare:workers';
+import { describe, expect, it } from 'vitest';
+import { call, json } from './helpers.ts';
+import { scheduleScenario } from './cenario.ts';
+
+type Scenario = Awaited<ReturnType<typeof scheduleScenario>>;
+type Cell = { atualizado_em: string };
+
+async function publishedCell(month = '2099-01') {
+  const t = await scheduleScenario(month);
+  const saved = await json<Cell>(await t.put(t.cookie, null, t.entry));
+  await t.post('publicar', t.cookie, { setor_id: t.sector, confirmar_avisos: true });
+  return { ...t, version: saved.atualizado_em };
+}
+
+const rows = async (t: Scenario) =>
+  (await env.DB.prepare(
+    `SELECT a.excecao_id, a.encerrada_por, e.tipo, e.autor_id FROM alocacoes a
+     LEFT JOIN excecoes e ON e.id = COALESCE(a.encerrada_por, a.excecao_id)
+     WHERE a.org_id = ? ORDER BY a.criado_em`,
+  ).bind(t.org).all<{ excecao_id: string | null; encerrada_por: string | null; tipo: string | null; autor_id: string | null }>()).results;
+const count = async (t: Scenario) =>
+  (await env.DB.prepare('SELECT COUNT(*) AS n FROM excecoes WHERE org_id = ?').bind(t.org).first<{ n: number }>())!.n;
+
+describe('ajuste depois de publicada', () => {
+  it('encerra a alocação em vez de apagar e registra quem ajustou', async () => {
+    const t = await publishedCell();
+    expect((await t.put(t.managerCookie, t.version, [])).status).toBe(200);
+    const [row] = await rows(t);
+    expect(row.tipo).toBe('ajuste');
+    expect(row.encerrada_por).not.toBeNull();
+    expect(row.autor_id).not.toBeNull();
+  });
+
+  it('a alocação criada aponta para o ajuste; salvar sem mudar não cria outro', async () => {
+    const t = await publishedCell();
+    const removed = await json<Cell>(await t.put(t.cookie, t.version, []));
+    const added = await json<Cell>(await t.put(t.cookie, removed.atualizado_em, t.entry));
+    expect(await count(t)).toBe(2);
+    expect((await rows(t)).filter((r) => !r.encerrada_por && r.excecao_id)).toHaveLength(1);
+    await t.put(t.cookie, added.atualizado_em, t.entry);
+    expect(await count(t)).toBe(2);
+  });
+
+  it('barra o ajuste que cria erro de regra', async () => {
+    const t = await publishedCell();
+    const other = '2099-01-09';
+    await call('/indisponibilidades', {
+      method: 'POST', cookie: t.cookie,
+      body: { funcionario_id: t.person.id, tipo: 'folga', data_ini: other, data_fim: other, status: 'aprovada' },
+    });
+    const response = await t.put(t.cookie, null, t.entry, other);
+    expect(response.status).toBe(400);
+    expect((await json<{ campos: { alocacoes: string } }>(response)).campos.alocacoes).toContain('indisponibilidade');
+    expect(await count(t)).toBe(0);
+  });
+
+  it('deixa tirar um turno que já estava com erro', async () => {
+    const t = await publishedCell();
+    await call('/indisponibilidades', {
+      method: 'POST', cookie: t.cookie,
+      body: { funcionario_id: t.person.id, tipo: 'folga', data_ini: t.day, data_fim: t.day, status: 'aprovada' },
+    });
+    expect((await t.put(t.cookie, t.version, [])).status).toBe(200);
+  });
+
+  it('não altera dia que já passou', async () => {
+    const t = await publishedCell('2020-01');
+    expect((await t.put(t.cookie, t.version, [])).status).toBe(400);
+    expect(await count(t)).toBe(0);
+  });
+});
diff --git a/apps/web/src/app/schedule/grid.spec.ts b/apps/web/src/app/schedule/grid.spec.ts
index be76f2d..796fb78 100644
--- a/apps/web/src/app/schedule/grid.spec.ts
+++ b/apps/web/src/app/schedule/grid.spec.ts
@@ -1,6 +1,6 @@
 import { validate } from '@qqerescala/regras';
 import { describe, expect, it } from 'vitest';
-import { type Schedule, applyCell, buildLines, describeCell, gaps } from './grid';
+import { type Schedule, applyCell, buildLines, describeCell, gaps, newWarnings } from './grid';
 
 const person = {
   id: 'ana', nome: 'Ana', funcao: 'Técnico', regime_id: null, fim_de_semana: 'sim' as const,
@@ -61,3 +61,22 @@ describe('célula que mudou', () => {
     expect(describeCell(schedule, [])).toBe('folga');
   });
 });
+
+describe('avisos de um ajuste', () => {
+  const published: Schedule = {
+    ...schedule,
+    setores_publicados: ['s1'],
+    coberturas: [{ setor_id: 's1', turno_id: 'm', tipo_dia: 'util', funcao: null, minimo: 1 }],
+  };
+  const kept = [{ turno_id: 'm', setor_id: 's1' }];
+
+  it('aponta só o que a mudança cria', () => {
+    expect(newWarnings(published, 'ana', '2027-01-04', [])).toEqual(['04/01: turno M com 0 de 1.']);
+    expect(newWarnings(published, 'ana', '2027-01-04', kept)).toEqual([]);
+    expect(newWarnings(published, 'ana', '2027-01-05', kept)).toEqual([]);
+  });
+
+  it('em rascunho não pede confirmação', () => {
+    expect(newWarnings({ ...published, setores_publicados: [] }, 'ana', '2027-01-04', [])).toEqual([]);
+  });
+});
```

- [ ] **Passo 2: ver os testes falharem**

Rodar `npm test`. Esperado: falha nos testes novos.

- [ ] **Passo 3: implementar**

```diff
diff --git a/apps/api/src/escalas.ts b/apps/api/src/escalas.ts
index 2bcd1a4..15d7857 100644
--- a/apps/api/src/escalas.ts
+++ b/apps/api/src/escalas.ts
@@ -1,4 +1,4 @@
-import { Reader, type ScheduleData, addDays, isMonth, monthDays, sectorViolations } from '@qqerescala/regras';
+import { Reader, type ScheduleData, addDays, isMonth, monthDays, sectorViolations, validate } from '@qqerescala/regras';
 import { Hono } from 'hono';
 import { requireRole, requireSession } from './auth.ts';
 import { type Row, newId, now } from './db.ts';
@@ -283,6 +283,27 @@ const cellBody = (person: string, date: string, version: D1Result<Row>, allocati
 
 const stale = 'Alguém gravou antes. Confira o dia e tente de novo.';
 
+/** A data de hoje no fuso da organização. */
+const today = (timeZone: string): string => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
+
+type Entry = { turno_id: string; setor_id: string };
+const sameEntry = (a: Entry, b: Row): boolean => a.turno_id === b['turno_id'] && a.setor_id === b['setor_id'];
+
+/**
+ * Erros (R1 a R6) que os turnos acrescentados criam. Compara a pessoa com e sem eles, para um problema
+ * que já existia não impedir a correção.
+ */
+function newErrors(data: ScheduleData, added: ScheduleData['alocacoes']): string[] {
+  const errors = (alocacoes: ScheduleData['alocacoes']) =>
+    validate({ ...data, alocacoes }).filter((v) => v.severidade === 'erro').map((v) => v.mensagem);
+  const before = errors(data.alocacoes);
+  return errors([...data.alocacoes, ...added]).filter((message) => {
+    const known = before.indexOf(message);
+    if (known >= 0) before.splice(known, 1);
+    return known < 0;
+  });
+}
+
 /** Substitui os turnos de uma pessoa num dia, só nos setores que quem grava administra. */
 escalas.put('/:mes/celula', async (c) => {
   const session = c.get('session');
@@ -300,12 +321,53 @@ escalas.put('/:mes/celula', async (c) => {
   });
 
   const scheduleOf = [session.org_id, month] as const;
-  const [schedules, people, links, sectors, shifts, locks, version, current] = await db.batch<Row>([
-    db.prepare('SELECT id FROM escalas WHERE org_id = ? AND ano_mes = ?').bind(...scheduleOf),
-    db.prepare('SELECT escalavel FROM funcionarios WHERE id = ? AND org_id = ? AND ativo = 1').bind(person, session.org_id),
+  const days = monthDays(month);
+  const [first, last] = [days[0], days[days.length - 1]];
+  const regimeOf = 'SELECT regime_id FROM funcionarios WHERE id = ? AND org_id = ?';
+  const [
+    schedules, people, links, sectors, shifts, published, regimes, regimeShifts, history, holidays, absences, locks, version, current,
+  ] = await db.batch<Row>([
+    db
+      .prepare(
+        `SELECT s.id, s.fechada_em, o.fuso, o.config FROM escalas s JOIN organizacoes o ON o.id = s.org_id
+         WHERE s.org_id = ? AND s.ano_mes = ?`,
+      )
+      .bind(...scheduleOf),
+    db
+      .prepare(
+        `SELECT id, nome, funcao, regime_id, fim_de_semana, max_fds_mes, plantoes_mes, escalavel
+         FROM funcionarios WHERE id = ? AND org_id = ? AND ativo = 1`,
+      )
+      .bind(person, session.org_id),
     db.prepare('SELECT setor_id FROM vinculos WHERE funcionario_id = ? AND org_id = ?').bind(person, session.org_id),
     managedSectorsStatement(db, session),
-    db.prepare('SELECT id FROM turnos WHERE org_id = ? AND ativo = 1').bind(session.org_id),
+    db.prepare('SELECT id, codigo, inicio, duracao_min, ativo FROM turnos WHERE org_id = ?').bind(session.org_id),
+    publishedStatement(db, session.org_id, month),
+    db
+      .prepare(
+        `SELECT id, tipo, horas_dia_min, max_dia_min, plantoes_mes, descanso_min_h, max_dias_seguidos
+         FROM regimes WHERE org_id = ? AND id = (${regimeOf})`,
+      )
+      .bind(session.org_id, person, session.org_id),
+    db
+      .prepare(`SELECT turno_id FROM regime_turnos WHERE org_id = ? AND regime_id = (${regimeOf})`)
+      .bind(session.org_id, person, session.org_id),
+    db
+      .prepare(
+        `SELECT a.funcionario_id, a.data, a.turno_id, a.setor_id, e.tipo AS excecao
+         FROM alocacoes a LEFT JOIN excecoes e ON e.id = a.excecao_id
+         WHERE a.org_id = ? AND a.funcionario_id = ? AND a.data BETWEEN ? AND ? AND a.encerrada_por IS NULL`,
+      )
+      .bind(session.org_id, person, addDays(first, -31), last),
+    db
+      .prepare('SELECT data FROM feriados WHERE org_id = ? AND ativo = 1 AND data BETWEEN ? AND ?')
+      .bind(session.org_id, first, last),
+    db
+      .prepare(
+        `SELECT funcionario_id, tipo, data_ini, data_fim, status FROM indisponibilidades
+         WHERE org_id = ? AND funcionario_id = ? AND ativo = 1 AND status <> 'recusada' AND data_fim >= ? AND data_ini <= ?`,
+      )
+      .bind(session.org_id, person, first, last),
     db
       .prepare(
         `SELECT f.nome FROM bloqueios b JOIN funcionarios f ON f.id = b.autor_id
@@ -314,8 +376,10 @@ escalas.put('/:mes/celula', async (c) => {
       .bind(session.org_id, person, date, session.id, Date.now()),
     ...cellStatements(db, scheduleOf, person, date),
   ]);
-  const scheduleId = schedules.results[0]?.['id'] as string | undefined;
-  if (!scheduleId) throw notFound();
+  const schedule = schedules.results[0];
+  if (!schedule) throw notFound();
+  const scheduleId = String(schedule['id']);
+  if (schedule['fechada_em']) return c.json({ erro: 'O mês está fechado.' }, 409);
 
   const found = people.results[0];
   if (!found) r.fail('funcionario_id', 'Pessoa inválida.');
@@ -325,7 +389,7 @@ escalas.put('/:mes/celula', async (c) => {
   // O gestor só mexe em quem trabalha num setor dele.
   if (session.perfil !== 'admin' && !managed.some((s) => linked.has(s))) throw notFound();
 
-  const known = new Set(shifts.results.map((s) => s['id']));
+  const known = new Set(shifts.results.filter((s) => s['ativo']).map((s) => s['id']));
   if (entries.some((e) => !known.has(e.turno_id))) r.fail('alocacoes', 'Turno inválido.');
   if (entries.some((e) => !managed.includes(e.setor_id))) r.fail('alocacoes', 'Setor fora da sua gestão.');
   // Em rascunho, alocar sem vínculo é remanejamento, que só existe depois de publicada.
@@ -342,7 +406,39 @@ escalas.put('/:mes/celula', async (c) => {
   if (previous !== seen) return c.json({ erro: stale, celula: cellBody(person, date, version, current) }, 409);
   const stamp = now(previous ?? undefined);
 
-  const marks = managed.map(() => '?').join(',') || 'NULL';
+  // Só o que mudou é gravado: o que continua igual fica como está.
+  const mine = current.results.filter((a) => managed.includes(String(a['setor_id'])));
+  const removed = mine.filter((a) => !entries.some((e) => sameEntry(e, a)));
+  const added = entries.filter((e) => !mine.some((a) => sameEntry(e, a)));
+  const isPublished = new Set(published.results.map((p) => p['setor_id']));
+  const adjusts = [...removed, ...added].some((e) => isPublished.has((e as Row)['setor_id']));
+
+  if (adjusts) {
+    if (date < today(String(schedule['fuso']))) r.fail('alocacoes', 'Escala publicada: só muda de hoje em diante.');
+    r.done();
+    const settings = JSON.parse(String(schedule['config'] ?? '{}')) as { tolerancia_h?: number; feriado_fds?: boolean };
+    const kept = history.results.filter(
+      (a) => !(a['data'] === date && removed.some((x) => x['turno_id'] === a['turno_id'] && x['setor_id'] === a['setor_id'])),
+    );
+    const data = {
+      ano_mes: month,
+      tolerancia_h: settings.tolerancia_h ?? DEFAULT_TOLERANCE_H,
+      feriado_fds: settings.feriado_fds ?? false,
+      feriados: holidays.results.map((h) => h['data']),
+      turnos: shifts.results,
+      regimes: regimes.results.map((x) => ({ ...x, turnos: regimeShifts.results.map((t) => t['turno_id']) })),
+      pessoas: [{ ...found, setores: [...linked].map(String) }],
+      alocacoes: kept.filter((a) => String(a['data']) >= first).map((a) => ({ ...a, remanejado: a['excecao'] === 'remanejamento' })),
+      anteriores: kept.filter((a) => String(a['data']) < first),
+      indisponibilidades: absences.results,
+      coberturas: [],
+    } as unknown as ScheduleData;
+    const errors = newErrors(data, added.map((e) => ({ funcionario_id: person, data: date, ...e })));
+    if (errors.length) r.fail('alocacoes', errors.join(' '));
+    r.done();
+  }
+  const exception = adjusts ? newId() : null;
+
   const key = [scheduleId, person, date] as const;
   // A primeira instrução só grava se a célula não mudou; as demais dependem do novo carimbo.
   const guard = 'EXISTS (SELECT 1 FROM celulas WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND atualizado_em = ?)';
@@ -356,21 +452,37 @@ escalas.put('/:mes/celula', async (c) => {
            VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
         )
         .bind(session.org_id, ...key, stamp, stamp);
+  const active = 'escala_id = ? AND funcionario_id = ? AND data = ? AND turno_id = ? AND encerrada_por IS NULL';
   const results = await db.batch<Row>([
     claim,
-    db
-      .prepare(
-        `DELETE FROM alocacoes WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND encerrada_por IS NULL
-         AND setor_id IN (${marks}) AND ${guard}`,
-      )
-      .bind(...key, ...managed, ...key, stamp),
-    ...entries.map((e) =>
+    ...(exception
+      ? [
+          db
+            .prepare(
+              `INSERT INTO excecoes (id, org_id, escala_id, tipo, autor_id, criado_em, atualizado_em)
+               SELECT ?, ?, ?, 'ajuste', ?, ?, ? WHERE ${guard}`,
+            )
+            .bind(exception, session.org_id, scheduleId, session.id, stamp, stamp, ...key, stamp),
+        ]
+      : []),
+    // Em setor publicado a alocação é encerrada; em rascunho, apagada.
+    ...removed.map((a) =>
+      isPublished.has(a['setor_id'])
+        ? db
+            .prepare(`UPDATE alocacoes SET encerrada_por = ?, atualizado_em = ? WHERE ${active} AND ${guard}`)
+            .bind(exception, stamp, ...key, a['turno_id'], ...key, stamp)
+        : db.prepare(`DELETE FROM alocacoes WHERE ${active} AND ${guard}`).bind(...key, a['turno_id'], ...key, stamp),
+    ),
+    ...added.map((e) =>
       db
         .prepare(
-          `INSERT INTO alocacoes (id, org_id, escala_id, funcionario_id, data, turno_id, setor_id, criado_em, atualizado_em)
-           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
+          `INSERT INTO alocacoes (id, org_id, escala_id, funcionario_id, data, turno_id, setor_id, excecao_id, criado_em, atualizado_em)
+           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
         )
-        .bind(newId(), session.org_id, ...key, e.turno_id, e.setor_id, stamp, stamp, ...key, stamp),
+        .bind(
+          newId(), session.org_id, ...key, e.turno_id, e.setor_id,
+          isPublished.has(e.setor_id) ? exception : null, stamp, stamp, ...key, stamp,
+        ),
     ),
     db
       .prepare('DELETE FROM bloqueios WHERE org_id = ? AND funcionario_id = ? AND data = ? AND autor_id = ?')
diff --git a/apps/web/src/app/schedule/grid.ts b/apps/web/src/app/schedule/grid.ts
index 5ce370d..f03322c 100644
--- a/apps/web/src/app/schedule/grid.ts
+++ b/apps/web/src/app/schedule/grid.ts
@@ -1,4 +1,4 @@
-import { type Allocation, type ScheduleData, type Violation, monthDays, shortDate, weekday } from '@qqerescala/regras';
+import { validate, type Allocation, type ScheduleData, type Violation, monthDays, shortDate, weekday } from '@qqerescala/regras';
 
 export interface Sector {
   id: string;
@@ -123,3 +123,29 @@ export function describeCell(schedule: Schedule, allocations: readonly Allocatio
   const sector = (id: string) => schedule.setores.find((s) => s.id === id)?.nome ?? '?';
   return allocations.map((a) => `${code(a.turno_id)} (${sector(a.setor_id)})`).join(' e ') || 'folga';
 }
+
+/**
+ * Avisos (R7 a R10) que a mudança de um dia cria em setor publicado, para pedir confirmação.
+ * A carga do mês (R8) só conta quando passa a haver o aviso, porque o texto muda a cada turno.
+ */
+export function newWarnings(data: Schedule, person: string, date: string, entries: { turno_id: string; setor_id: string }[]): string[] {
+  const replaced = (a: Schedule['alocacoes'][number]) =>
+    a.funcionario_id === person && a.data === date && data.setores_geridos.includes(a.setor_id);
+  const same = (a: { turno_id: string; setor_id: string }, b: { turno_id: string; setor_id: string }) =>
+    a.turno_id === b.turno_id && a.setor_id === b.setor_id;
+  const old = data.alocacoes.filter(replaced);
+  const removed = old.filter((a) => !entries.some((e) => same(e, a)));
+  const added = entries.filter((e) => !old.some((a) => same(e, a)));
+  if (![...removed, ...added].some((e) => data.setores_publicados.includes(e.setor_id))) return [];
+
+  const warnings = (alocacoes: Schedule['alocacoes']) => validate({ ...data, alocacoes }).filter((v) => v.severidade === 'aviso');
+  const id = (v: Violation) => (v.regra === 'R8' ? `R8|${v.funcionario_id}` : v.mensagem);
+  const before = new Set(warnings(data.alocacoes).map(id));
+  return warnings([
+    ...data.alocacoes.filter((a) => !replaced(a)),
+    ...entries.map((e) => ({ funcionario_id: person, data: date, ...e })),
+  ])
+    // Falta de cobertura só preocupa no setor de onde alguém saiu.
+    .filter((v) => !before.has(id(v)) && (v.regra !== 'R9' || removed.some((e) => e.setor_id === v.setor_id)))
+    .map((v) => v.mensagem);
+}
diff --git a/apps/web/src/app/schedule/schedule-page.html b/apps/web/src/app/schedule/schedule-page.html
index c6d868b..a16c547 100644
--- a/apps/web/src/app/schedule/schedule-page.html
+++ b/apps/web/src/app/schedule/schedule-page.html
@@ -107,6 +107,10 @@
     @if (editor(); as e) {
       <form class="card editor" (submit)="save($event)" aria-label="Turnos do dia">
         <b>{{ e.title }}</b>
+        @if (s.setores_publicados.length) {
+          <p>Em setor publicado, a mudança fica registrada como ajuste e só vale de hoje em diante.</p>
+        }
+        @if (failure(); as f) { <p class="error" role="alert">{{ f.erro }} {{ f.campos['alocacoes'] }}</p> }
         @if (lockedBy()) {
           <p class="warn" role="alert"><b>{{ lockedBy() }}</b> está editando este dia.</p>
           <button type="button" (click)="claim(e.person, e.date)">Tentar de novo</button>
@@ -142,9 +146,12 @@
         } @empty {
           <p>Folga.</p>
         }
+        @for (warning of pending(); track $index) {
+          <p class="warn" role="alert">Aviso: {{ warning }}</p>
+        }
         <div class="toolbar">
           <button type="button" (click)="add()">Adicionar turno</button>
-          <button class="primary" type="submit" [disabled]="busy()">Salvar</button>
+          <button class="primary" type="submit" [disabled]="busy()">{{ pending().length ? 'Salvar mesmo assim' : 'Salvar' }}</button>
         </div>
         </fieldset>
         <button type="button" (click)="close()">Fechar</button>
diff --git a/apps/web/src/app/schedule/schedule-page.ts b/apps/web/src/app/schedule/schedule-page.ts
index da881a6..b90b895 100644
--- a/apps/web/src/app/schedule/schedule-page.ts
+++ b/apps/web/src/app/schedule/schedule-page.ts
@@ -3,7 +3,7 @@ import { ChangeDetectionStrategy, Component, type OnDestroy, computed, inject, s
 import { type Violation, sectorViolations, shortDate, validate } from '@qqerescala/regras';
 import { firstValueFrom } from 'rxjs';
 import { type ApiFailure, toFailure } from '../core/session';
-import { type SavedCell, type Schedule, applyCell, buildLines, columns, describeCell, gaps, key } from './grid';
+import { type SavedCell, type Schedule, applyCell, buildLines, columns, describeCell, gaps, key, newWarnings } from './grid';
 
 interface Entry {
   turno_id: string;
@@ -43,6 +43,8 @@ export class SchedulePage implements OnDestroy {
   readonly lockedBy = signal('');
   /** Aberta a confirmação de publicação. */
   readonly publishing = signal(false);
+  /** Avisos que o ajuste criaria; salvar de novo confirma. */
+  readonly pending = signal<string[]>([]);
   readonly placeholders = [0, 1, 2, 3, 4, 5];
 
   readonly violations = computed<Violation[]>(() => {
@@ -184,6 +186,7 @@ export class SchedulePage implements OnDestroy {
     this.failure.set(null);
     this.publishing.set(false);
     this.conflict.set('');
+    this.pending.set([]);
     this.release();
     this.lockedBy.set('');
     const entries = data.alocacoes
@@ -227,18 +230,21 @@ export class SchedulePage implements OnDestroy {
   add(): void {
     const editor = this.editor();
     if (!editor?.shifts.length || !editor.sectors.length) return;
+    this.pending.set([]);
     const sector = editor.sectors.find((s) => s.id === this.sector()) ?? editor.sectors[0];
     const shift = editor.shifts.find((t) => !editor.entries.some((e) => e.turno_id === t.id)) ?? editor.shifts[0];
     this.editing.update((e) => e && { ...e, entries: [...e.entries, { turno_id: shift.id, setor_id: sector.id }] });
   }
 
   change(index: number, field: keyof Entry, value: string): void {
+    this.pending.set([]);
     this.editing.update(
       (e) => e && { ...e, entries: e.entries.map((entry, i) => (i === index ? { ...entry, [field]: value } : entry)) },
     );
   }
 
   remove(index: number): void {
+    this.pending.set([]);
     this.editing.update((e) => e && { ...e, entries: e.entries.filter((_, i) => i !== index) });
   }
 
@@ -247,6 +253,11 @@ export class SchedulePage implements OnDestroy {
     const open = this.editing();
     const data = this.schedule();
     if (!open || !data) return;
+    if (!this.pending().length) {
+      const warnings = newWarnings(data, open.person, open.date, open.entries);
+      this.pending.set(warnings);
+      if (warnings.length) return;
+    }
     this.busy.set(true);
     this.failure.set(null);
     this.conflict.set('');
```

- [ ] **Passo 4: verificar**

Rodar `npm test`, `npm run build` e `npm run typecheck`. Esperado: tudo sem erro.

- [ ] **Passo 5: commit**

Acrescentar ao `CHANGELOG.md`, em **Não lançado > Adicionado**:

```markdown
- Ajuste da escala publicada, registrado como exceção.
```

```bash
git add CHANGELOG.md apps/api apps/web
git commit -m "feat: registra como ajuste a mudança na escala publicada" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

## Tarefa 4: Documentação

- [ ] `docs/arquitetura.md`: tabela `bloqueios`, rotas `POST /api/escalas/:mes/bloqueio` (204, 423) e `POST /api/escalas/:mes/publicar` (200, 409, 422), campo `setores_publicados` e o ajuste na gravação da célula.
- [ ] `README.md`: publicar a escala e ajustar depois de publicada.
- [ ] `docs/pendencias.md`: o que ficou de fora (lista abaixo) e o resultado dos checklists de UX e performance.
- [ ] Rodar no banco local: `npm run db:local`.
- [ ] Commit `docs: documenta a entrega 2.2a`.

## O que esta entrega não faz

- Não desfaz um ajuste nem mostra o histórico dele na tela (2.3).
- O ajuste não confere o descanso com os turnos do mês seguinte.
- Quem não fecha o editor libera o dia só quando a reserva vence (3 minutos).
- Um setor publicado não volta para rascunho.
- A mudança num setor publicado não marca a célula como ajustada.
