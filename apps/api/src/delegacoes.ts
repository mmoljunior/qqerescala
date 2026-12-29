import { Reader } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession, today } from './auth.ts';
import { type Row, historyStatement, newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { notFound } from './errors.ts';

/** O administrador vê todas; o gestor, as que fez ou recebeu. */
function listStatements(db: D1Database, session: Session): D1PreparedStatement[] {
  const all = session.perfil === 'admin' ? 1 : 0;
  return [
    db
      .prepare(
        `SELECT d.id, d.titular_id, t.nome AS titular, d.substituto_id, s.nome AS substituto, d.inicio, d.fim,
           d.revogada_em,
           (SELECT group_concat(x.nome, ', ') FROM delegacao_setores ds JOIN setores x ON x.id = ds.setor_id
            WHERE ds.delegacao_id = d.id) AS setores
         FROM delegacoes d
         JOIN funcionarios t ON t.id = d.titular_id
         JOIN funcionarios s ON s.id = d.substituto_id
         WHERE d.org_id = ?1 AND (?2 = 1 OR d.titular_id = ?3 OR d.substituto_id = ?3)
         ORDER BY d.inicio DESC LIMIT 100`,
      )
      .bind(session.org_id, all, session.id),
    db.prepare('SELECT id, nome, perfil FROM funcionarios WHERE org_id = ? AND ativo = 1 ORDER BY nome').bind(session.org_id),
    db
      .prepare(
        `SELECT id, nome FROM setores WHERE org_id = ?1 AND ativo = 1
           AND (?2 = 1 OR id IN (SELECT setor_id FROM gestores_setor WHERE org_id = ?1 AND funcionario_id = ?3))
         ORDER BY nome`,
      )
      .bind(session.org_id, all, session.id),
  ];
}

const listBody = ([delegations, people, sectors]: D1Result<Row>[]) => ({
  delegacoes: delegations.results,
  pessoas: people.results,
  setores: sectors.results,
});

export const delegacoes = new Hono<AppContext>();
delegacoes.use(requireSession, requireRole('admin', 'gestor'));

delegacoes.get('/', async (c) => c.json(listBody(await c.env.DB.batch<Row>(listStatements(c.env.DB, c.get('session'))))));

delegacoes.post('/', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const r = new Reader(await c.req.json().catch(() => null));
  const substitute = r.text('substituto_id', 40);
  const start = r.date('inicio');
  const end = r.date('fim');
  const sectors = [...new Set(r.list('setores', 30).map(String))];
  // Só o administrador delega em nome de outra pessoa.
  const holder = (session.perfil === 'admin' && r.optionalId('titular_id')) || session.id;
  if (!sectors.length) r.fail('setores', 'Escolha ao menos um setor.');
  if (end < start) r.fail('fim', 'O fim é antes do início.');
  if (substitute === holder) r.fail('substituto_id', 'Escolha outra pessoa.');
  r.done();

  const [people, holderSectors, org] = await db.batch<Row>([
    db
      .prepare('SELECT id, perfil FROM funcionarios WHERE org_id = ? AND ativo = 1 AND id IN (?, ?)')
      .bind(session.org_id, holder, substitute),
    db.prepare('SELECT setor_id FROM gestores_setor WHERE org_id = ? AND funcionario_id = ?').bind(session.org_id, holder),
    db.prepare('SELECT fuso FROM organizacoes WHERE id = ?').bind(session.org_id),
  ]);
  const titular = people.results.find((p) => p['id'] === holder);
  if (!titular || titular['perfil'] === 'funcionario') r.fail('titular_id', 'O titular precisa ser gestor ou administrador.');
  if (!people.results.some((p) => p['id'] === substitute)) r.fail('substituto_id', 'Pessoa inválida.');
  const own = new Set(holderSectors.results.map((s) => s['setor_id']));
  if (titular?.['perfil'] === 'gestor' && sectors.some((s) => !own.has(s))) r.fail('setores', 'Setor fora da gestão do titular.');
  if (end < today(String(org.results[0]?.['fuso']))) r.fail('fim', 'O prazo já passou.');
  r.done();

  const id = newId();
  const stamp = now();
  const after = { titular_id: holder, substituto_id: substitute, inicio: start, fim: end, setores: sectors };
  const results = await db.batch<Row>([
    db
      .prepare(
        `INSERT INTO delegacoes (id, org_id, titular_id, substituto_id, inicio, fim, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, session.org_id, holder, substitute, start, end, stamp, stamp),
    // O SELECT em `setores` descarta id que não é da organização.
    db
      .prepare(
        `INSERT INTO delegacao_setores (org_id, delegacao_id, setor_id, criado_em, atualizado_em)
         SELECT ?1, ?2, id, ?3, ?3 FROM setores WHERE org_id = ?1 AND id IN (SELECT value FROM json_each(?4))`,
      )
      .bind(session.org_id, id, stamp, JSON.stringify(sectors)),
    historyStatement(db, { table: 'delegacoes', id, session, action: 'criar', before: null, after, stamp }),
    ...listStatements(db, session),
  ]);
  return c.json(listBody(results.slice(-3)), 201);
});

delegacoes.post('/:id/revogar', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  const stamp = now();
  const results = await db.batch<Row>([
    db
      .prepare(
        `UPDATE delegacoes SET revogada_em = ?1, atualizado_em = ?1
         WHERE id = ?2 AND org_id = ?3 AND revogada_em IS NULL AND (?4 = 1 OR titular_id = ?5)`,
      )
      .bind(stamp, id, session.org_id, session.perfil === 'admin' ? 1 : 0, session.id),
    historyStatement(db, { table: 'delegacoes', id, session, action: 'editar', before: null, after: { revogada: true }, stamp }),
    ...listStatements(db, session),
  ]);
  if (!results[0].meta.changes) throw notFound();
  return c.json(listBody(results.slice(-3)));
});
