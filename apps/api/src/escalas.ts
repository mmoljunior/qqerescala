import { Reader, addDays, isMonth, monthDays } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { conflict, notFound } from './errors.ts';
import { managedSectors } from './visibilidade.ts';

type Row = Record<string, unknown>;

const DEFAULT_TOLERANCE_H = 6;

function monthParam(value: string | undefined): string {
  if (!value || !isMonth(value)) throw notFound();
  return value;
}

const findSchedule = (db: D1Database, session: Session, month: string) =>
  db
    .prepare('SELECT id, fechada_em FROM escalas WHERE org_id = ? AND ano_mes = ?')
    .bind(session.org_id, month)
    .first<{ id: string; fechada_em: string | null }>();

/** Tudo o que a grade e as regras precisam para o mês. */
async function load(db: D1Database, session: Session, month: string) {
  const schedule = await findSchedule(db, session, month);
  if (!schedule) throw notFound();
  const days = monthDays(month);
  const [first, last] = [days[0], days[days.length - 1]];
  const org = session.org_id;
  const all = (sql: string, ...binds: (string | number)[]) => db.prepare(sql).bind(...binds);

  const [config, sectors, shifts, regimes, regimeShifts, people, links, allocations, cells, holidays, absences, coverage] =
    (
      await db.batch<Row>([
        all('SELECT config FROM organizacoes WHERE id = ?', org),
        all('SELECT id, nome FROM setores WHERE org_id = ? AND ativo = 1 ORDER BY nome', org),
        all('SELECT id, codigo, nome, inicio, duracao_min, cor, ativo FROM turnos WHERE org_id = ? ORDER BY inicio', org),
        all(
          `SELECT id, tipo, horas_dia_min, max_dia_min, plantoes_mes, descanso_min_h, max_dias_seguidos
           FROM regimes WHERE org_id = ?`,
          org,
        ),
        all('SELECT regime_id, turno_id FROM regime_turnos WHERE org_id = ?', org),
        all(
          `SELECT id, nome, funcao, regime_id, fim_de_semana, max_fds_mes, plantoes_mes, escalavel
           FROM funcionarios WHERE org_id = ? AND ativo = 1 ORDER BY nome`,
          org,
        ),
        all('SELECT funcionario_id, setor_id, principal FROM vinculos WHERE org_id = ?', org),
        all(
          `SELECT a.funcionario_id, a.data, a.turno_id, a.setor_id, e.tipo AS excecao
           FROM alocacoes a LEFT JOIN excecoes e ON e.id = a.excecao_id
           WHERE a.org_id = ? AND a.data BETWEEN ? AND ? AND a.encerrada_por IS NULL`,
          org, addDays(first, -31), last,
        ),
        all('SELECT funcionario_id, data, atualizado_em FROM celulas WHERE org_id = ? AND escala_id = ?', org, schedule.id),
        all('SELECT data FROM feriados WHERE org_id = ? AND ativo = 1 AND data BETWEEN ? AND ?', org, first, last),
        all(
          `SELECT funcionario_id, tipo, data_ini, data_fim, status FROM indisponibilidades
           WHERE org_id = ? AND ativo = 1 AND status <> 'recusada' AND data_fim >= ? AND data_ini <= ?`,
          org, first, last,
        ),
        all(
          'SELECT setor_id, turno_id, tipo_dia, funcao, minimo FROM coberturas WHERE org_id = ? AND ativo = 1',
          org,
        ),
      ])
    ).map((r) => r.results);

  const managed = new Set(await managedSectors(db, session));
  const sectorsOf = (id: unknown) => links.filter((l) => l['funcionario_id'] === id).map((l) => String(l['setor_id']));
  // Entra quem trabalha num setor gerido ou já está alocado nele neste mês.
  const visible = new Set(
    people
      .filter((p) => session.perfil === 'admin' || sectorsOf(p['id']).some((s) => managed.has(s)))
      .map((p) => p['id']),
  );
  for (const a of allocations) if (managed.has(String(a['setor_id']))) visible.add(a['funcionario_id']);
  const mine = (rows: Row[]) => rows.filter((r) => visible.has(r['funcionario_id']));
  const allocation = (a: Row) => ({
    funcionario_id: a['funcionario_id'],
    data: a['data'],
    turno_id: a['turno_id'],
    setor_id: a['setor_id'],
    remanejado: a['excecao'] === 'remanejamento',
  });
  const settings = JSON.parse(String(config[0]?.['config'] ?? '{}')) as { tolerancia_h?: number; feriado_fds?: boolean };

  return {
    id: schedule.id,
    fechada: !!schedule.fechada_em,
    ano_mes: month,
    tolerancia_h: settings.tolerancia_h ?? DEFAULT_TOLERANCE_H,
    feriado_fds: settings.feriado_fds ?? false,
    setores: sectors,
    setores_geridos: [...managed],
    feriados: holidays.map((h) => h['data']),
    turnos: shifts,
    regimes: regimes.map((r) => ({
      ...r,
      turnos: regimeShifts.filter((l) => l['regime_id'] === r['id']).map((l) => l['turno_id']),
    })),
    pessoas: people
      .filter((p) => visible.has(p['id']))
      .map((p) => ({
        ...p,
        setores: sectorsOf(p['id']),
        setor_principal: links.find((l) => l['funcionario_id'] === p['id'] && l['principal'])?.['setor_id'] ?? null,
      })),
    alocacoes: mine(allocations).filter((a) => String(a['data']) >= first).map(allocation),
    anteriores: mine(allocations).filter((a) => String(a['data']) < first).map(allocation),
    celulas: mine(cells),
    indisponibilidades: mine(absences),
    coberturas: coverage
      .filter((c) => managed.has(String(c['setor_id'])))
      .map((c) => ({ ...c, funcao: c['funcao'] || null })),
  };
}

export const escalas = new Hono<AppContext>();
escalas.use(requireSession, requireRole('admin', 'gestor'));

escalas.get('/:mes', async (c) => c.json(await load(c.env.DB, c.get('session'), monthParam(c.req.param('mes')))));

escalas.post('/', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const r = new Reader(await c.req.json().catch(() => null));
  const month = r.text('ano_mes', 7);
  if (!isMonth(month)) r.fail('ano_mes', 'Use o formato AAAA-MM.');
  r.done();
  const stamp = now();
  // Dois gestores criando o mesmo mês ao mesmo tempo recebem a mesma escala.
  await db
    .prepare(
      `INSERT INTO escalas (id, org_id, ano_mes, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (org_id, ano_mes) DO NOTHING`,
    )
    .bind(newId(), session.org_id, month, stamp, stamp)
    .run();
  return c.json(await load(db, session, month), 201);
});

/** Substitui os turnos de uma pessoa num dia, só nos setores que quem grava administra. */
escalas.put('/:mes/celula', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const schedule = await findSchedule(db, session, month);
  if (!schedule) throw notFound();
  const body = await c.req.json().catch(() => null);
  const r = new Reader(body);
  const person = r.text('funcionario_id', 40);
  const date = r.date('data');
  if (!date.startsWith(`${month}-`)) r.fail('data', 'Data fora do mês.');
  const seen = (body as { visto?: unknown } | null)?.visto ?? null;
  const entries = r.list('alocacoes', 4).map((v) => {
    const entry = (v ?? {}) as { turno_id?: unknown; setor_id?: unknown };
    return { turno_id: String(entry.turno_id), setor_id: String(entry.setor_id) };
  });

  const managed = await managedSectors(db, session);
  const found = await db
    .prepare('SELECT escalavel FROM funcionarios WHERE id = ? AND org_id = ? AND ativo = 1')
    .bind(person, session.org_id)
    .first<{ escalavel: number }>();
  if (!found) r.fail('funcionario_id', 'Pessoa inválida.');
  else if (!found.escalavel && entries.length) r.fail('funcionario_id', 'Esta pessoa não entra na escala.');

  const links = await db
    .prepare('SELECT setor_id FROM vinculos WHERE funcionario_id = ? AND org_id = ?')
    .bind(person, session.org_id)
    .all<{ setor_id: string }>();
  const linked = new Set(links.results.map((l) => l.setor_id));
  // O gestor só mexe em quem trabalha num setor dele.
  if (session.perfil !== 'admin' && !managed.some((s) => linked.has(s))) throw notFound();

  const shifts = await db
    .prepare('SELECT id FROM turnos WHERE org_id = ? AND ativo = 1')
    .bind(session.org_id)
    .all<{ id: string }>();
  const known = new Set(shifts.results.map((s) => s.id));
  if (entries.some((e) => !known.has(e.turno_id))) r.fail('alocacoes', 'Turno inválido.');
  if (entries.some((e) => !managed.includes(e.setor_id))) r.fail('alocacoes', 'Setor fora da sua gestão.');
  // Em rascunho, alocar sem vínculo é remanejamento, que só existe depois de publicada.
  if (entries.some((e) => !linked.has(e.setor_id))) r.fail('alocacoes', 'A pessoa não tem vínculo com este setor.');
  if (new Set(entries.map((e) => e.turno_id)).size !== entries.length) r.fail('alocacoes', 'Turno repetido no dia.');

  const marks = managed.map(() => '?').join(',') || 'NULL';
  const key = [schedule.id, person, date] as const;
  const other = await db
    .prepare(
      `SELECT turno_id FROM alocacoes WHERE escala_id = ? AND funcionario_id = ? AND data = ?
       AND encerrada_por IS NULL AND setor_id NOT IN (${marks})`,
    )
    .bind(...key, ...managed)
    .all<{ turno_id: string }>();
  if (entries.some((e) => other.results.some((o) => o.turno_id === e.turno_id))) {
    r.fail('alocacoes', 'A pessoa já tem este turno em outro setor.');
  }
  r.done();

  const cell = await db
    .prepare('SELECT atualizado_em FROM celulas WHERE escala_id = ? AND funcionario_id = ? AND data = ?')
    .bind(...key)
    .first<{ atualizado_em: string }>();
  if ((cell?.atualizado_em ?? null) !== seen) throw conflict();
  const stamp = now(cell?.atualizado_em);

  // A primeira instrução só grava se a célula não mudou; as demais dependem do novo carimbo.
  const guard = 'EXISTS (SELECT 1 FROM celulas WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND atualizado_em = ?)';
  const claim = cell
    ? db
        .prepare('UPDATE celulas SET atualizado_em = ? WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND atualizado_em = ?')
        .bind(stamp, ...key, cell.atualizado_em)
    : db
        .prepare(
          `INSERT INTO celulas (org_id, escala_id, funcionario_id, data, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(session.org_id, ...key, stamp, stamp);
  const [claimed] = await db.batch([
    claim,
    db
      .prepare(
        `DELETE FROM alocacoes WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND encerrada_por IS NULL
         AND setor_id IN (${marks}) AND ${guard}`,
      )
      .bind(...key, ...managed, ...key, stamp),
    ...entries.map((e) =>
      db
        .prepare(
          `INSERT INTO alocacoes (id, org_id, escala_id, funcionario_id, data, turno_id, setor_id, criado_em, atualizado_em)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(newId(), session.org_id, ...key, e.turno_id, e.setor_id, stamp, stamp, ...key, stamp),
    ),
  ]);
  if (!claimed.meta.changes) throw conflict();

  const saved = await db
    .prepare(
      `SELECT funcionario_id, data, turno_id, setor_id FROM alocacoes
       WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND encerrada_por IS NULL`,
    )
    .bind(...key)
    .all<Row>();
  return c.json({ funcionario_id: person, data: date, atualizado_em: stamp, alocacoes: saved.results });
});
