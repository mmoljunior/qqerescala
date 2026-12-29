import { ABSENCE_STATUS, ABSENCE_TYPES, Reader } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { type Row, historyStatement, newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { conflict, notFound } from './errors.ts';
import { visiblePeople } from './visibilidade.ts';

const COLUMNS = ['funcionario_id', 'tipo', 'data_ini', 'data_fim', 'status', 'obs', 'ativo'] as const;

/** O gestor só enxerga e altera pedidos de quem trabalha nos setores dele. */
function readStatement(db: D1Database, session: Session, id?: string): D1PreparedStatement {
  const visible = visiblePeople(session, 'i.funcionario_id');
  return db
    .prepare(
      `SELECT i.id, ${COLUMNS.map((c) => `i.${c}`).join(', ')}, i.atualizado_em, f.nome
       FROM indisponibilidades i JOIN funcionarios f ON f.id = i.funcionario_id AND f.org_id = i.org_id
       WHERE i.org_id = ?1 AND ${visible.sql} ${id ? 'AND i.id = ?3' : ''}
       ORDER BY i.data_ini DESC LIMIT 500`,
    )
    .bind(session.org_id, visible.bind, ...(id ? [id] : []));
}

/** Lê o corpo e confere a pessoa; no `PUT`, lê junto o pedido atual. */
async function input(db: D1Database, session: Session, body: unknown, id?: string) {
  const r = new Reader(body);
  const values = {
    funcionario_id: r.text('funcionario_id', 40),
    tipo: r.oneOf('tipo', ABSENCE_TYPES),
    data_ini: r.date('data_ini'),
    data_fim: r.date('data_fim'),
    status: r.oneOf('status', ABSENCE_STATUS),
    obs: r.optionalText('obs', 200),
    ativo: r.flag('ativo', true),
  };
  if (values.data_fim < values.data_ini) r.fail('data_fim', 'O fim é antes do início.');
  const visible = visiblePeople(session, 'f.id');
  const person = db
    .prepare(`SELECT f.nome FROM funcionarios f WHERE f.org_id = ?1 AND ${visible.sql} AND f.id = ?3`)
    .bind(session.org_id, visible.bind, values.funcionario_id);
  const results = await db.batch<Row>(id ? [person, readStatement(db, session, id)] : [person]);
  const before = results[1]?.results[0];
  if (id && !before) throw notFound();
  const nome = results[0].results[0]?.['nome'];
  if (nome === undefined) r.fail('funcionario_id', 'Pessoa inválida.');
  r.done();
  return { values, nome, before };
}

export const indisponibilidades = new Hono<AppContext>();
indisponibilidades.use(requireSession, requireRole('admin', 'gestor'));

indisponibilidades.get('/', async (c) => c.json((await readStatement(c.env.DB, c.get('session')).all<Row>()).results));

indisponibilidades.post('/', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const { values, nome } = await input(db, session, await c.req.json().catch(() => null));
  const id = newId();
  const stamp = now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO indisponibilidades (id, org_id, ${COLUMNS.join(', ')}, criado_em, atualizado_em)
         VALUES (?, ?, ${COLUMNS.map(() => '?').join(', ')}, ?, ?)`,
      )
      .bind(id, session.org_id, ...COLUMNS.map((k) => values[k]), stamp, stamp),
    historyStatement(db, { table: 'indisponibilidades', id, session, action: 'criar', before: null, after: values, stamp }),
  ]);
  return c.json({ id, ...values, atualizado_em: stamp, nome }, 201);
});

indisponibilidades.put('/:id', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  const body = (await c.req.json().catch(() => null)) as { atualizado_em?: unknown } | null;
  const { values, nome, before } = await input(db, session, body, id);
  const seen = String(body?.atualizado_em);
  if (seen !== before!['atualizado_em']) throw conflict();
  const stamp = now(seen);
  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE indisponibilidades SET ${COLUMNS.map((k) => `${k} = ?`).join(', ')}, atualizado_em = ?
         WHERE id = ? AND org_id = ? AND atualizado_em = ?`,
      )
      .bind(...COLUMNS.map((k) => values[k]), stamp, id, session.org_id, seen),
    historyStatement(db, { table: 'indisponibilidades', id, session, action: 'editar', before, after: values, stamp }),
  ]);
  if (!update.meta.changes) throw conflict();
  return c.json({ id, ...values, atualizado_em: stamp, nome });
});
