import { Reader, ROLES, WEEKEND, initials } from '@qqerescala/regras';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { requireRole, requireSession } from './auth.ts';
import { type Row, allOwned, countOwned, historyStatement, newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { conflict, notFound } from './errors.ts';
import { hashPassword, randomInt, randomPassword } from './security.ts';

const COLUMNS = [
  'nome', 'funcao', 'perfil', 'regime_id', 'fim_de_semana', 'max_fds_mes', 'plantoes_mes', 'escalavel', 'ativo',
] as const;

interface Vinculo {
  setor_id: string;
  principal: boolean;
}

interface Funcionario {
  id: string;
  matricula: string;
  atualizado_em: string;
  vinculos: Vinculo[];
  setores_geridos: string[];
  [field: string]: unknown;
}

/** O gestor só enxerga quem tem vínculo com um setor que ele administra. */
function readStatements(db: D1Database, session: Session, id?: string): D1PreparedStatement[] {
  const where = ['f.org_id = ?1'];
  const binds: string[] = [session.org_id];
  if (session.perfil !== 'admin') {
    binds.push(session.id);
    where.push(`EXISTS (SELECT 1 FROM vinculos v JOIN gestores_setor g ON g.setor_id = v.setor_id AND g.org_id = v.org_id
      WHERE v.funcionario_id = f.id AND v.org_id = f.org_id AND g.funcionario_id = ?${binds.length})`);
  }
  if (id) {
    binds.push(id);
    where.push(`f.id = ?${binds.length}`);
  }
  // De uma pessoa só, lê só as ligações dela.
  const links = (sql: string) =>
    db.prepare(`${sql} WHERE org_id = ?${id ? ' AND funcionario_id = ?' : ''}`).bind(session.org_id, ...(id ? [id] : []));
  return [
    db
      .prepare(
        `SELECT f.id, f.matricula, ${COLUMNS.map((c) => `f.${c}`).join(', ')}, f.atualizado_em
         FROM funcionarios f WHERE ${where.join(' AND ')} ORDER BY f.nome`,
      )
      .bind(...binds),
    links('SELECT funcionario_id, setor_id, principal FROM vinculos'),
    links('SELECT funcionario_id, setor_id FROM gestores_setor'),
  ];
}

function assemble([people, links, managed]: D1Result<Row>[]): Funcionario[] {
  return people.results.map((p) => ({
    ...(p as unknown as Funcionario),
    vinculos: links.results
      .filter((l) => l['funcionario_id'] === p['id'])
      .map((l) => ({ setor_id: String(l['setor_id']), principal: !!l['principal'] })),
    setores_geridos: managed.results.filter((g) => g['funcionario_id'] === p['id']).map((g) => String(g['setor_id'])),
  }));
}

const read = async (db: D1Database, session: Session, id?: string): Promise<Funcionario[]> =>
  assemble(await db.batch<Row>(readStatements(db, session, id)));

/** Lê o corpo e faz as conferências num `batch` só; no `PUT`, lê junto a pessoa atual. */
async function input(db: D1Database, session: Session, body: unknown, id?: string) {
  const r = new Reader(body);
  const values = {
    nome: r.text('nome'),
    funcao: r.text('funcao'),
    perfil: r.oneOf('perfil', ROLES),
    regime_id: r.optionalId('regime_id'),
    fim_de_semana: r.oneOf('fim_de_semana', WEEKEND),
    max_fds_mes: r.optionalInt('max_fds_mes', 0, 5),
    plantoes_mes: r.optionalInt('plantoes_mes', 1, 31),
    escalavel: r.flag('escalavel', true),
    ativo: r.flag('ativo', true),
  };
  const vinculos = r.list('vinculos').map((v) => {
    const link = (v ?? {}) as Partial<Vinculo>;
    return { setor_id: String(link.setor_id), principal: link.principal === true };
  });
  const managed =
    values.perfil === 'gestor'
      ? [...new Set(r.list('setores_geridos').filter((v): v is string => typeof v === 'string'))]
      : [];

  if (vinculos.length && vinculos.filter((v) => v.principal).length !== 1) r.fail('vinculos', 'Marque um setor principal.');
  const sectors = vinculos.map((v) => v.setor_id);
  const regimes = values.regime_id ? [values.regime_id] : [];
  const current = id ? readStatements(db, session, id) : [];
  const results = await db.batch<Row>([
    ...current,
    countOwned(db, 'setores', session.org_id, sectors),
    countOwned(db, 'setores', session.org_id, managed),
    countOwned(db, 'regimes', session.org_id, regimes),
  ]);
  const before = current.length ? assemble(results.slice(0, current.length))[0] : undefined;
  if (id && !before) throw notFound();
  if (!allOwned(results[current.length], sectors)) r.fail('vinculos', 'Setor inválido ou repetido.');
  if (!allOwned(results[current.length + 1], managed)) r.fail('setores_geridos', 'Setor inválido.');
  if (!allOwned(results[current.length + 2], regimes)) r.fail('regime_id', 'Regime inválido.');
  r.done();
  return { values, vinculos, managed, before };
}

function linkStatements(db: D1Database, session: Session, id: string, vinculos: Vinculo[], managed: string[], stamp: string) {
  const guard = 'EXISTS (SELECT 1 FROM funcionarios WHERE id = ? AND org_id = ? AND atualizado_em = ?)';
  const bound = [id, session.org_id, stamp] as const;
  return [
    db.prepare(`DELETE FROM vinculos WHERE funcionario_id = ? AND ${guard}`).bind(id, ...bound),
    db.prepare(`DELETE FROM gestores_setor WHERE funcionario_id = ? AND ${guard}`).bind(id, ...bound),
    ...vinculos.map((v) =>
      db
        .prepare(
          `INSERT INTO vinculos (org_id, funcionario_id, setor_id, principal, criado_em, atualizado_em)
           SELECT ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(session.org_id, id, v.setor_id, v.principal ? 1 : 0, stamp, stamp, ...bound),
    ),
    ...managed.map((setor) =>
      db
        .prepare(
          `INSERT INTO gestores_setor (org_id, funcionario_id, setor_id, criado_em, atualizado_em)
           SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(session.org_id, id, setor, stamp, stamp, ...bound),
    ),
  ];
}

/** Confere antes de gravar: no D1 local a violação de UNIQUE demora e não chega com o nome da coluna. */
export async function freeMatricula(db: D1Database, prefix: string, random = randomInt): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const matricula = prefix + String(random(1000)).padStart(3, '0');
    const taken = await db.prepare('SELECT 1 AS found FROM funcionarios WHERE matricula = ?').bind(matricula).first();
    if (!taken) return matricula;
  }
  throw new Error('Sem matrícula livre');
}

export const funcionarios = new Hono<AppContext>();
funcionarios.use(requireSession);

funcionarios.get('/', requireRole('admin', 'gestor'), async (c) => c.json(await read(c.env.DB, c.get('session'))));

funcionarios.get('/:id', requireRole('admin', 'gestor'), async (c) => {
  const [person] = await read(c.env.DB, c.get('session'), c.req.param('id') ?? '');
  if (!person) throw notFound();
  return c.json(person);
});

funcionarios.post('/', requireRole('admin'), async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const { values, vinculos, managed } = await input(db, session, await c.req.json().catch(() => null));
  const id = newId();
  const stamp = now();
  const senha = randomPassword();
  const hash = await hashPassword(senha);
  const prefix = initials(values.nome);

  // A matrícula é única no banco: em caso de colisão, sorteia outra.
  for (let attempt = 0; attempt < 20; attempt++) {
    const matricula = await freeMatricula(db, prefix);
    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO funcionarios (id, org_id, matricula, senha_hash, ${COLUMNS.join(', ')}, criado_em, atualizado_em)
             VALUES (?, ?, ?, ?, ${COLUMNS.map(() => '?').join(', ')}, ?, ?)`,
          )
          .bind(id, session.org_id, matricula, hash, ...COLUMNS.map((k) => values[k]), stamp, stamp),
        ...linkStatements(db, session, id, vinculos, managed, stamp),
        historyStatement(db, {
          table: 'funcionarios', id, session, action: 'criar', before: null,
          after: { matricula, ...values, vinculos, setores_geridos: managed }, stamp,
        }),
      ]);
      return c.json(
        { id, matricula, ...values, atualizado_em: stamp, vinculos, setores_geridos: managed, senha_inicial: senha },
        201,
      );
    } catch (error) {
      if (!String(error).includes('funcionarios.matricula')) throw error;
    }
  }
  throw new Error('Sem matrícula livre');
});

funcionarios.put('/:id', requireRole('admin'), async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  const body = (await c.req.json().catch(() => null)) as { atualizado_em?: unknown } | null;
  const { values, vinculos, managed, before: found } = await input(db, session, body, id);
  const before = found!;
  if (body?.atualizado_em !== before.atualizado_em) throw conflict();
  const stamp = now(before.atualizado_em);
  const keepsAdmin = values.perfil === 'admin' && values.ativo === 1;

  // A trava do último administrador fica no próprio UPDATE, para valer com gravações simultâneas.
  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE funcionarios SET ${COLUMNS.map((k) => `${k} = ?`).join(', ')}, atualizado_em = ?
         WHERE id = ? AND org_id = ? AND atualizado_em = ?
           AND (? = 1 OR perfil <> 'admin' OR ativo = 0 OR EXISTS (
             SELECT 1 FROM funcionarios o WHERE o.org_id = ? AND o.id <> ? AND o.perfil = 'admin' AND o.ativo = 1))`,
      )
      .bind(
        ...COLUMNS.map((k) => values[k]), stamp, id, session.org_id, before.atualizado_em,
        keepsAdmin ? 1 : 0, session.org_id, id,
      ),
    ...linkStatements(db, session, id, vinculos, managed, stamp),
    db
      .prepare(
        `DELETE FROM sessoes WHERE funcionario_id = ?
         AND EXISTS (SELECT 1 FROM funcionarios WHERE id = ? AND org_id = ? AND atualizado_em = ? AND ativo = 0)`,
      )
      .bind(id, id, session.org_id, stamp),
    historyStatement(db, {
      table: 'funcionarios', id, session, action: 'editar', before,
      after: { ...values, vinculos, setores_geridos: managed }, stamp,
    }),
  ]);

  if (!update.meta.changes) {
    const [current] = await read(db, session, id);
    if (current?.atualizado_em !== before.atualizado_em) throw conflict();
    const r = new Reader({});
    r.fail('perfil', 'Este é o último administrador ativo.');
    r.done();
  }
  return c.json({ id, matricula: before.matricula, ...values, atualizado_em: stamp, vinculos, setores_geridos: managed });
});

funcionarios.post('/:id/senha', requireRole('admin'), async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  const [person] = await read(db, session, id);
  if (!person) throw notFound();
  const senha = randomPassword();
  const stamp = now(person.atualizado_em);
  await db.batch([
    db
      .prepare('UPDATE funcionarios SET senha_hash = ?, trocar_senha = 1, atualizado_em = ? WHERE id = ? AND org_id = ?')
      .bind(await hashPassword(senha), stamp, id, session.org_id),
    db.prepare('DELETE FROM sessoes WHERE funcionario_id = ? AND org_id = ?').bind(id, session.org_id),
    db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(`m:${person.matricula}`),
    historyStatement(db, { table: 'funcionarios', id, session, action: 'senha', before: null, after: null, stamp }),
  ]);
  return c.json({ senha_inicial: senha, atualizado_em: stamp });
});

funcionarios.post('/:id/mfa/zerar', requireRole('admin'), async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  if (id === session.id) throw new HTTPException(400, { message: 'Peça a outro administrador ou use um código de reserva.' });
  const [person] = await read(db, session, id);
  if (!person) throw notFound();
  const stamp = now();
  await db.batch([
    db.prepare('DELETE FROM mfa WHERE funcionario_id = ? AND org_id = ?').bind(id, session.org_id),
    db.prepare('DELETE FROM sessoes WHERE funcionario_id = ? AND org_id = ?').bind(id, session.org_id),
    db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(`mfa:${id}`),
    db
      .prepare(
        `INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, criado_em, atualizado_em)
         VALUES (?, ?, ?, 'funcionarios', ?, 'mfa_zerar', ?, ?)`,
      )
      .bind(newId(), session.org_id, session.id, id, stamp, stamp),
  ]);
  return c.body(null, 204);
});
