import { Reader } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { historyStatement, newId, now } from './db.ts';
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
  table: 'setores' | 'turnos' | 'regimes';
  columns: readonly string[];
  /** Coluna que não pode repetir dentro da organização. */
  unique: string;
  parse: (r: Reader) => Values;
  link?: Link;
}

/** Todos os ids, sem repetição, existem nesta organização. */
export async function assertOwned(db: D1Database, table: string, orgId: string, ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const marks = ids.map(() => '?').join(',');
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE org_id = ? AND id IN (${marks})`)
    .bind(orgId, ...ids)
    .first<{ n: number }>();
  return row?.n === ids.length;
}

export function cadastro({ table, columns, unique, parse, link }: Resource): Hono<AppContext> {
  const select = `SELECT id, ${columns.join(', ')}, ativo, atualizado_em FROM ${table}`;

  async function read(db: D1Database, session: Session, id?: string) {
    const where = id ? ' WHERE org_id = ? AND id = ?' : ' WHERE org_id = ? ORDER BY nome';
    const { results } = await db
      .prepare(select + where)
      .bind(...(id ? [session.org_id, id] : [session.org_id]))
      .all<Record<string, unknown>>();
    if (link) {
      const links = await db
        .prepare(`SELECT ${link.owner} AS owner, ${link.target} AS target FROM ${link.table} WHERE org_id = ?`)
        .bind(session.org_id)
        .all<{ owner: string; target: string }>();
      for (const row of results) row[link.field] = links.results.filter((l) => l.owner === row['id']).map((l) => l.target);
    }
    return results;
  }

  async function input(db: D1Database, session: Session, body: unknown, id = '') {
    const r = new Reader(body);
    const values: Values = { ...parse(r), ativo: r.flag('ativo', true) };
    const targets = link ? [...new Set(r.list(link.field).filter((v): v is string => typeof v === 'string'))] : [];
    if (link && !(await assertOwned(db, link.targetTable, session.org_id, targets))) r.fail(link.field, 'Item inválido.');
    // Conferido antes de gravar; a restrição UNIQUE do banco continua valendo para gravações simultâneas.
    const repeated = await db
      .prepare(`SELECT 1 AS found FROM ${table} WHERE org_id = ? AND ${unique} = ? AND id <> ?`)
      .bind(session.org_id, values[unique] ?? '', id)
      .first();
    if (repeated) r.fail(unique, 'Já existe um cadastro com este valor.');
    r.done();
    return { values, targets };
  }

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

  app.get('/', requireRole('admin', 'gestor'), async (c) => c.json(await read(c.env.DB, c.get('session'))));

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
    return c.json((await read(db, session, id))[0], 201);
  });

  app.put('/:id', requireRole('admin'), async (c) => {
    const session = c.get('session');
    const db = c.env.DB;
    const id = c.req.param('id') ?? '';
    const [before] = await read(db, session, id);
    if (!before) throw notFound();
    const body = (await c.req.json().catch(() => null)) as { atualizado_em?: unknown } | null;
    const { values, targets } = await input(db, session, body, id);
    const seen = String(body?.atualizado_em);
    if (seen !== before['atualizado_em']) throw conflict();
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
    return c.json((await read(db, session, id))[0]);
  });

  return app;
}
