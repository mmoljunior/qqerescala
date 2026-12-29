import { Reader } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { type Row, allOwned, countOwned, historyStatement, newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { conflict, notFound } from './errors.ts';

export type Values = Record<string, string | number | null>;

/** Lista N:N gravada junto do registro (ex.: turnos de um regime). */
export interface Link {
  field: string;
  table: string;
  owner: string;
  target: string;
  targetTable: string;
}

export interface Resource {
  table: 'setores' | 'turnos' | 'regimes' | 'coberturas' | 'feriados';
  columns: readonly string[];
  /** Colunas que, juntas, não repetem dentro da organização; o erro aparece no campo da primeira. */
  unique: readonly [string, ...string[]];
  order?: string;
  /** Colunas que apontam para registros da mesma organização. */
  refs?: Readonly<Record<string, string>>;
  parse: (r: Reader) => Values;
  link?: Link;
}

export function cadastro({ table, columns, unique, order = 'nome', refs = {}, parse, link }: Resource): Hono<AppContext> {
  const select = `SELECT id, ${columns.join(', ')}, ativo, atualizado_em FROM ${table}`;

  function readStatements(db: D1Database, session: Session, id?: string): D1PreparedStatement[] {
    const where = id ? ' WHERE org_id = ? AND id = ?' : ` WHERE org_id = ? ORDER BY ${order}`;
    const statements = [db.prepare(select + where).bind(...(id ? [session.org_id, id] : [session.org_id]))];
    if (link) {
      const one = id ? ` AND ${link.owner} = ?` : '';
      statements.push(
        db
          .prepare(`SELECT ${link.owner} AS owner, ${link.target} AS target FROM ${link.table} WHERE org_id = ?${one}`)
          .bind(...(id ? [session.org_id, id] : [session.org_id])),
      );
    }
    return statements;
  }

  function assemble([rows, links]: D1Result<Row>[]): Row[] {
    if (link) {
      for (const row of rows.results) {
        row[link.field] = links.results.filter((l) => l['owner'] === row['id']).map((l) => l['target']);
      }
    }
    return rows.results;
  }

  /** Lê o corpo e faz todas as conferências num `batch` só; no `PUT`, lê junto o registro atual. */
  async function input(db: D1Database, session: Session, body: unknown, id?: string) {
    const r = new Reader(body);
    const values: Values = { ...parse(r), ativo: r.flag('ativo', true) };
    const targets = link ? [...new Set(r.list(link.field).filter((v): v is string => typeof v === 'string'))] : [];
    const current = id ? readStatements(db, session, id) : [];
    const references = Object.entries(refs).map(([column, table]) => ({ column, table, ids: [String(values[column])] }));
    if (link) references.push({ column: link.field, table: link.targetTable, ids: targets });
    // Conferido antes de gravar; a restrição UNIQUE do banco continua valendo para gravações simultâneas.
    const repeated = db
      .prepare(`SELECT 1 AS found FROM ${table} WHERE org_id = ? AND ${unique.map((u) => `${u} = ?`).join(' AND ')} AND id <> ?`)
      .bind(session.org_id, ...unique.map((u) => values[u] ?? ''), id ?? '');
    const results = await db.batch<Row>([
      ...current,
      ...references.map((ref) => countOwned(db, ref.table, session.org_id, ref.ids)),
      repeated,
    ]);
    const before = current.length ? assemble(results.slice(0, current.length))[0] : undefined;
    if (id && !before) throw notFound();
    references.forEach((ref, i) => {
      if (!allOwned(results[current.length + i], ref.ids)) r.fail(ref.column, 'Item inválido.');
    });
    if (results[results.length - 1].results.length) r.fail(unique[0], 'Já existe um cadastro com este valor.');
    r.done();
    return { values, targets, before };
  }

  /** O registro como a leitura o devolveria, sem voltar ao banco. */
  const saved = (id: string, values: Values, targets: string[], stamp: string): Row => ({
    id,
    ...values,
    atualizado_em: stamp,
    ...(link ? { [link.field]: targets } : {}),
  });

  /** As linhas ligadas só mudam se o registro principal foi gravado com este `stamp`. */
  function linkStatements(db: D1Database, session: Session, id: string, targets: string[], stamp: string) {
    if (!link) return [];
    const guard = `EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND org_id = ? AND atualizado_em = ?)`;
    return [
      db.prepare(`DELETE FROM ${link.table} WHERE ${link.owner} = ? AND ${guard}`).bind(id, id, session.org_id, stamp),
      ...targets.map((target) =>
        db
          .prepare(
            `INSERT INTO ${link.table} (org_id, ${link.owner}, ${link.target}, criado_em, atualizado_em)
             SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
          )
          .bind(session.org_id, id, target, stamp, stamp, id, session.org_id, stamp),
      ),
    ];
  }

  const app = new Hono<AppContext>();
  app.use(requireSession);

  app.get('/', requireRole('admin', 'gestor'), async (c) => {
    const db = c.env.DB;
    return c.json(assemble(await db.batch<Row>(readStatements(db, c.get('session')))));
  });

  app.post('/', requireRole('admin'), async (c) => {
    const session = c.get('session');
    const db = c.env.DB;
    const { values, targets } = await input(db, session, await c.req.json().catch(() => null));
    const id = newId();
    const stamp = now();
    const names = Object.keys(values);
    await db.batch([
      db
        .prepare(
          `INSERT INTO ${table} (id, org_id, ${names.join(', ')}, criado_em, atualizado_em)
           VALUES (?, ?, ${names.map(() => '?').join(', ')}, ?, ?)`,
        )
        .bind(id, session.org_id, ...Object.values(values), stamp, stamp),
      ...linkStatements(db, session, id, targets, stamp),
      historyStatement(db, {
        table, id, session, action: 'criar', before: null,
        after: link ? { ...values, [link.field]: targets } : values, stamp,
      }),
    ]);
    return c.json(saved(id, values, targets, stamp), 201);
  });

  app.put('/:id', requireRole('admin'), async (c) => {
    const session = c.get('session');
    const db = c.env.DB;
    const id = c.req.param('id') ?? '';
    const body = (await c.req.json().catch(() => null)) as { atualizado_em?: unknown } | null;
    const { values, targets, before } = await input(db, session, body, id);
    const seen = String(body?.atualizado_em);
    if (seen !== before!['atualizado_em']) throw conflict();
    const stamp = now(seen);
    const names = Object.keys(values);
    const [update] = await db.batch([
      db
        .prepare(
          `UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(', ')}, atualizado_em = ?
           WHERE id = ? AND org_id = ? AND atualizado_em = ?`,
        )
        .bind(...Object.values(values), stamp, id, session.org_id, seen),
      ...linkStatements(db, session, id, targets, stamp),
      historyStatement(db, {
        table, id, session, action: 'editar', before,
        after: link ? { ...values, [link.field]: targets } : values, stamp,
      }),
    ]);
    if (!update.meta.changes) throw conflict();
    return c.json(saved(id, values, targets, stamp));
  });

  return app;
}
