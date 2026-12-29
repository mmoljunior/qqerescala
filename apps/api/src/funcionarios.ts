import { Reader, ROLES, WEEKEND, initials } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { assertOwned } from './cadastro.ts';
import { historyStatement, newId, now } from './db.ts';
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
async function read(db: D1Database, session: Session, id?: string): Promise<Funcionario[]> {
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
  const [people, links, managed] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT f.id, f.matricula, ${COLUMNS.map((c) => `f.${c}`).join(', ')}, f.atualizado_em
         FROM funcionarios f WHERE ${where.join(' AND ')} ORDER BY f.nome`,
      )
      .bind(...binds),
    db.prepare('SELECT funcionario_id, setor_id, principal FROM vinculos WHERE org_id = ?').bind(session.org_id),
    db.prepare('SELECT funcionario_id, setor_id FROM gestores_setor WHERE org_id = ?').bind(session.org_id),
  ]);
  return people.results.map((p) => ({
    ...(p as unknown as Funcionario),
    vinculos: links.results
      .filter((l) => l['funcionario_id'] === p['id'])
      .map((l) => ({ setor_id: String(l['setor_id']), principal: !!l['principal'] })),
    setores_geridos: managed.results.filter((g) => g['funcionario_id'] === p['id']).map((g) => String(g['setor_id'])),
  }));
}

async function input(db: D1Database, session: Session, body: unknown) {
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
  if (!(await assertOwned(db, 'setores', session.org_id, sectors))) r.fail('vinculos', 'Setor inválido ou repetido.');
  if (!(await assertOwned(db, 'setores', session.org_id, managed))) r.fail('setores_geridos', 'Setor inválido.');
  if (values.regime_id && !(await assertOwned(db, 'regimes', session.org_id, [values.regime_id]))) {
    r.fail('regime_id', 'Regime inválido.');
  }
  r.done();
  return { values, vinculos, managed };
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
      return c.json({ ...(await read(db, session, id))[0], senha_inicial: senha }, 201);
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
  const [before] = await read(db, session, id);
  if (!before) throw notFound();
  const body = (await c.req.json().catch(() => null)) as { atualizado_em?: unknown } | null;
  const { values, vinculos, managed } = await input(db, session, body);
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
  return c.json((await read(db, session, id))[0]);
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
  return c.json({ senha_inicial: senha });
});
