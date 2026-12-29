import { Reader, type ScheduleData, addDays, isMonth, monthDays, sectorViolations, validate } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireManager, requireSession, today } from './auth.ts';
import { type Row, newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { notFound } from './errors.ts';
import { newToken, sha256 } from './security.ts';
import { managedSectorsStatement, visiblePeople } from './visibilidade.ts';

const DEFAULT_TOLERANCE_H = 6;
/** Quanto tempo um dia fica reservado para quem o abriu. */
const LOCK_MS = 3 * 60 * 1000;
const BUSY = 'Outra pessoa está editando este dia.';

export function monthParam(value: string | undefined): string {
  if (!value || !isMonth(value)) throw notFound();
  return value;
}

/** Instruções de leitura do mês; juntas, num `batch` só. */
export function monthStatements(db: D1Database, session: Session, month: string): D1PreparedStatement[] {
  const days = monthDays(month);
  const [first, last] = [days[0], days[days.length - 1]];
  const org = session.org_id;
  const all = (sql: string, ...binds: (string | number)[]) => db.prepare(sql).bind(...binds);
  return [
    all('SELECT id, fechada_em FROM escalas WHERE org_id = ? AND ano_mes = ?', org, month),
    managedSectorsStatement(db, session),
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
      `SELECT id, nome, matricula, funcao, regime_id, fim_de_semana, max_fds_mes, plantoes_mes, escalavel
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
    all(
      `SELECT c.funcionario_id, c.data, c.atualizado_em FROM celulas c JOIN escalas s ON s.id = c.escala_id
       WHERE s.org_id = ? AND s.ano_mes = ?`,
      org, month,
    ),
    all('SELECT data FROM feriados WHERE org_id = ? AND ativo = 1 AND data BETWEEN ? AND ?', org, first, last),
    all(
      `SELECT funcionario_id, tipo, data_ini, data_fim, status FROM indisponibilidades
       WHERE org_id = ? AND ativo = 1 AND status <> 'recusada' AND data_fim >= ? AND data_ini <= ?`,
      org, first, last,
    ),
    all('SELECT setor_id, turno_id, tipo_dia, funcao, minimo FROM coberturas WHERE org_id = ? AND ativo = 1', org),
    publishedStatement(db, org, month),
    all(
      `SELECT a.funcionario_id, a.data, a.turno_id, a.setor_id
       FROM alocacoes a JOIN excecoes e ON e.id = a.encerrada_por
       WHERE a.org_id = ? AND a.data BETWEEN ? AND ? AND e.tipo = 'falta' AND e.cancelada_em IS NULL`,
      org, first, last,
    ),
  ];
}

/** Setores já publicados no mês. */
export function publishedStatement(db: D1Database, org: string, month: string): D1PreparedStatement {
  return db
    .prepare(
      `SELECT p.setor_id FROM escala_setores p JOIN escalas s ON s.id = p.escala_id
       WHERE s.org_id = ? AND s.ano_mes = ? AND p.status = 'publicada'`,
    )
    .bind(org, month);
}

/** Monta a resposta do mês a partir do resultado de `monthStatements`. */
export function buildMonth(session: Session, month: string, results: D1Result<Row>[], everyone = false) {
  const first = `${month}-01`;
  const [schedules, sectorsManaged, config, sectors, shifts, regimes, regimeShifts, people, links, allocations, cells, holidays, absences, coverage, published, missed] =
    results.map((r) => r.results);
  const schedule = schedules[0];
  if (!schedule) throw notFound();
  const managed = new Set(sectorsManaged.map((s) => String(s['id'])));
  const sectorsOf = (id: unknown) => links.filter((l) => l['funcionario_id'] === id).map((l) => String(l['setor_id']));
  // Entra quem trabalha num setor gerido ou já está alocado nele neste mês.
  const visible = new Set(
    people
      .filter((p) => everyone || session.perfil === 'admin' || sectorsOf(p['id']).some((s) => managed.has(s)))
      .map((p) => p['id']),
  );
  for (const a of [...allocations, ...missed]) if (managed.has(String(a['setor_id']))) visible.add(a['funcionario_id']);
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
    id: schedule['id'],
    fechada: !!schedule['fechada_em'],
    ano_mes: month,
    tolerancia_h: settings.tolerancia_h ?? DEFAULT_TOLERANCE_H,
    feriado_fds: settings.feriado_fds ?? false,
    setores: sectors,
    setores_geridos: [...managed],
    setores_publicados: published.map((p) => String(p['setor_id'])),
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
    faltas: mine(missed),
    celulas: mine(cells),
    indisponibilidades: mine(absences),
    coberturas: coverage
      .filter((c) => everyone || managed.has(String(c['setor_id'])))
      .map((c) => ({ ...c, funcao: c['funcao'] || null })),
  };
}

export const escalas = new Hono<AppContext>();
escalas.use(requireSession, requireManager);

escalas.get('/:mes', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  return c.json(buildMonth(session, month, await db.batch<Row>(monthStatements(db, session, month))));
});

escalas.post('/', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const r = new Reader(await c.req.json().catch(() => null));
  const month = r.text('ano_mes', 7);
  if (!isMonth(month)) r.fail('ano_mes', 'Use o formato AAAA-MM.');
  r.done();
  const stamp = now();
  // Dois gestores criando o mesmo mês ao mesmo tempo recebem a mesma escala.
  const [, ...results] = await db.batch<Row>([
    db
      .prepare(
        `INSERT INTO escalas (id, org_id, ano_mes, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (org_id, ano_mes) DO NOTHING`,
      )
      .bind(newId(), session.org_id, month, stamp, stamp),
    ...monthStatements(db, session, month),
  ]);
  return c.json(buildMonth(session, month, results), 201);
});

/** Publica o setor no mês. Erro (R1 a R6) barra; aviso pede confirmação. */
escalas.post('/:mes/publicar', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const body = (await c.req.json().catch(() => null)) as { confirmar_avisos?: unknown } | null;
  const r = new Reader(body);
  const sector = r.text('setor_id', 40);
  r.done();

  const data = buildMonth(session, month, await db.batch<Row>(monthStatements(db, session, month)));
  if (!data.setores_geridos.includes(sector)) throw notFound();
  if (data.fechada) return c.json({ erro: 'O mês está fechado.' }, 409);
  if (data.setores_publicados.includes(sector)) return c.json({ erro: 'Este setor já está publicado.' }, 409);

  const found = sectorViolations(data as unknown as ScheduleData, sector);
  const errors = found.filter((v) => v.severidade === 'erro');
  if (errors.length) {
    return c.json({ erro: `Corrija os erros antes de publicar (${errors.length}).`, problemas: errors.map((v) => v.mensagem) }, 422);
  }
  if (found.length && body?.confirmar_avisos !== true) {
    return c.json({ erro: `Há avisos (${found.length}). Confirme para publicar.`, avisos: found.map((v) => v.mensagem) }, 409);
  }

  const stamp = now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO escala_setores (org_id, escala_id, setor_id, status, versao, publicada_em, criado_em, atualizado_em)
         VALUES (?1, ?2, ?3, 'publicada', 1, ?4, ?4, ?4)
         ON CONFLICT (escala_id, setor_id) DO UPDATE SET status = 'publicada', versao = versao + 1, publicada_em = ?4, atualizado_em = ?4
         WHERE escala_setores.status = 'rascunho'`,
      )
      .bind(session.org_id, data.id, sector, stamp),
    db
      .prepare(
        `INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, antes, depois, criado_em, atualizado_em)
         SELECT ?1, ?2, ?3, 'escala_setores', ?4, 'editar', NULL, ?5, ?6, ?6
         WHERE EXISTS (SELECT 1 FROM escala_setores WHERE escala_id = ?7 AND setor_id = ?8 AND atualizado_em = ?6)`,
      )
      .bind(
        newId(), session.org_id, session.id, `${data.id}:${sector}`,
        JSON.stringify({ status: 'publicada', avisos: found.length }), stamp, data.id, sector,
      ),
  ]);
  return c.json({ setores_publicados: [...data.setores_publicados, sector] });
});

/** Gera (ou revoga) o link de leitura de um setor publicado. Gerar outro cancela o anterior. */
escalas.post('/:mes/link', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const body = (await c.req.json().catch(() => null)) as { revogar?: unknown } | null;
  const r = new Reader(body);
  const sector = r.text('setor_id', 40);
  r.done();
  const [managed, published] = await db.batch<Row>([
    managedSectorsStatement(db, session),
    publishedStatement(db, session.org_id, month),
  ]);
  if (!managed.results.some((s) => s['id'] === sector)) throw notFound();
  if (!published.results.some((p) => p['setor_id'] === sector)) {
    return c.json({ erro: 'Publique o setor antes de gerar o link.' }, 409);
  }
  const token = body?.revogar === true ? null : newToken();
  await db
    .prepare(
      `UPDATE escala_setores SET token_leitura = ?1, atualizado_em = ?2
       WHERE org_id = ?3 AND setor_id = ?4 AND escala_id = (SELECT id FROM escalas WHERE org_id = ?3 AND ano_mes = ?5)`,
    )
    .bind(token && (await sha256(token)), now(), session.org_id, sector, month)
    .run();
  return token ? c.json({ token }, 201) : c.body(null, 204);
});

/** Reserva o dia para quem abriu o editor, ou o libera com `soltar`. */
escalas.post('/:mes/bloqueio', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const body = (await c.req.json().catch(() => null)) as { soltar?: unknown } | null;
  const r = new Reader(body);
  const person = r.text('funcionario_id', 40);
  const date = r.date('data');
  if (!date.startsWith(`${month}-`)) r.fail('data', 'Data fora do mês.');
  r.done();
  const where = [session.org_id, person, date] as const;

  if (body?.soltar === true) {
    await db
      .prepare('DELETE FROM bloqueios WHERE org_id = ? AND funcionario_id = ? AND data = ? AND autor_id = ?')
      .bind(...where, session.id)
      .run();
    return c.body(null, 204);
  }

  const visible = visiblePeople(session, 'f.id', '?4');
  const time = Date.now();
  const stamp = now();
  const [, holder] = await db.batch<Row>([
    db
      .prepare(
        `INSERT INTO bloqueios (org_id, funcionario_id, data, autor_id, expira_em, criado_em, atualizado_em)
         SELECT ?1, f.id, ?4, ?5, ?6, ?7, ?7 FROM funcionarios f WHERE f.org_id = ?1 AND f.id = ?3 AND ${visible.sql}
         ON CONFLICT (org_id, funcionario_id, data) DO UPDATE SET autor_id = ?5, expira_em = ?6, atualizado_em = ?7
         WHERE bloqueios.expira_em <= ?8 OR bloqueios.autor_id = ?5`,
      )
      .bind(session.org_id, visible.bind, person, date, session.id, time + LOCK_MS, stamp, time),
    db
      .prepare(
        `SELECT b.autor_id, f.nome FROM bloqueios b JOIN funcionarios f ON f.id = b.autor_id
         JOIN funcionarios p ON p.id = b.funcionario_id
         WHERE b.org_id = ?1 AND b.funcionario_id = ?3 AND b.data = ?4 AND ${visiblePeople(session, 'p.id', '?4').sql}`,
      )
      .bind(session.org_id, visible.bind, person, date),
  ]);
  const current = holder.results[0];
  if (!current) throw notFound();
  if (current['autor_id'] !== session.id) return c.json({ erro: BUSY, por: current['nome'] }, 423);
  return c.body(null, 204);
});

/** Versão e turnos atuais de uma célula, para a resposta e para o conflito. */
function cellStatements(db: D1Database, scheduleOf: readonly string[], person: string, date: string): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `SELECT c.atualizado_em FROM celulas c JOIN escalas s ON s.id = c.escala_id
         WHERE s.org_id = ? AND s.ano_mes = ? AND c.funcionario_id = ? AND c.data = ?`,
      )
      .bind(...scheduleOf, person, date),
    db
      .prepare(
        `SELECT a.funcionario_id, a.data, a.turno_id, a.setor_id FROM alocacoes a JOIN escalas s ON s.id = a.escala_id
         WHERE s.org_id = ? AND s.ano_mes = ? AND a.funcionario_id = ? AND a.data = ? AND a.encerrada_por IS NULL`,
      )
      .bind(...scheduleOf, person, date),
  ];
}

const cellBody = (person: string, date: string, version: D1Result<Row>, allocations: D1Result<Row>) => ({
  funcionario_id: person,
  data: date,
  atualizado_em: (version.results[0]?.['atualizado_em'] as string | undefined) ?? null,
  alocacoes: allocations.results,
});

const stale = 'Alguém gravou antes. Confira o dia e tente de novo.';


type Entry = { turno_id: string; setor_id: string };
const sameEntry = (a: Entry, b: Row): boolean => a.turno_id === b['turno_id'] && a.setor_id === b['setor_id'];

/**
 * Erros (R1 a R6) que os turnos acrescentados criam. Compara a pessoa com e sem eles, para um problema
 * que já existia não impedir a correção.
 */
export function newErrors(data: ScheduleData, added: ScheduleData['alocacoes']): string[] {
  const errors = (alocacoes: ScheduleData['alocacoes']) =>
    validate({ ...data, alocacoes }).filter((v) => v.severidade === 'erro').map((v) => v.mensagem);
  const before = errors(data.alocacoes);
  return errors([...data.alocacoes, ...added]).filter((message) => {
    const known = before.indexOf(message);
    if (known >= 0) before.splice(known, 1);
    return known < 0;
  });
}

/** Substitui os turnos de uma pessoa num dia, só nos setores que quem grava administra. */
escalas.put('/:mes/celula', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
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

  const scheduleOf = [session.org_id, month] as const;
  const days = monthDays(month);
  const [first, last] = [days[0], days[days.length - 1]];
  const regimeOf = 'SELECT regime_id FROM funcionarios WHERE id = ? AND org_id = ?';
  const [
    schedules, people, links, sectors, shifts, published, regimes, regimeShifts, history, holidays, absences, locks, missed, version, current,
  ] = await db.batch<Row>([
    db
      .prepare(
        `SELECT s.id, s.fechada_em, o.fuso, o.config FROM escalas s JOIN organizacoes o ON o.id = s.org_id
         WHERE s.org_id = ? AND s.ano_mes = ?`,
      )
      .bind(...scheduleOf),
    db
      .prepare(
        `SELECT id, nome, funcao, regime_id, fim_de_semana, max_fds_mes, plantoes_mes, escalavel
         FROM funcionarios WHERE id = ? AND org_id = ? AND ativo = 1`,
      )
      .bind(person, session.org_id),
    db.prepare('SELECT setor_id FROM vinculos WHERE funcionario_id = ? AND org_id = ?').bind(person, session.org_id),
    managedSectorsStatement(db, session),
    db.prepare('SELECT id, codigo, inicio, duracao_min, ativo FROM turnos WHERE org_id = ?').bind(session.org_id),
    publishedStatement(db, session.org_id, month),
    db
      .prepare(
        `SELECT id, tipo, horas_dia_min, max_dia_min, plantoes_mes, descanso_min_h, max_dias_seguidos
         FROM regimes WHERE org_id = ? AND id = (${regimeOf})`,
      )
      .bind(session.org_id, person, session.org_id),
    db
      .prepare(`SELECT turno_id FROM regime_turnos WHERE org_id = ? AND regime_id = (${regimeOf})`)
      .bind(session.org_id, person, session.org_id),
    db
      .prepare(
        `SELECT a.funcionario_id, a.data, a.turno_id, a.setor_id, e.tipo AS excecao
         FROM alocacoes a LEFT JOIN excecoes e ON e.id = a.excecao_id
         WHERE a.org_id = ? AND a.funcionario_id = ? AND a.data BETWEEN ? AND ? AND a.encerrada_por IS NULL`,
      )
      .bind(session.org_id, person, addDays(first, -31), last),
    db
      .prepare('SELECT data FROM feriados WHERE org_id = ? AND ativo = 1 AND data BETWEEN ? AND ?')
      .bind(session.org_id, first, last),
    db
      .prepare(
        `SELECT funcionario_id, tipo, data_ini, data_fim, status FROM indisponibilidades
         WHERE org_id = ? AND funcionario_id = ? AND ativo = 1 AND status <> 'recusada' AND data_fim >= ? AND data_ini <= ?`,
      )
      .bind(session.org_id, person, first, last),
    db
      .prepare(
        `SELECT f.nome FROM bloqueios b JOIN funcionarios f ON f.id = b.autor_id
         WHERE b.org_id = ? AND b.funcionario_id = ? AND b.data = ? AND b.autor_id <> ? AND b.expira_em > ?`,
      )
      .bind(session.org_id, person, date, session.id, Date.now()),
    db
      .prepare(
        `SELECT a.turno_id, a.setor_id FROM alocacoes a JOIN excecoes e ON e.id = a.encerrada_por
         WHERE a.org_id = ? AND a.data = ? AND e.tipo = 'falta' AND e.cancelada_em IS NULL`,
      )
      .bind(session.org_id, date),
    ...cellStatements(db, scheduleOf, person, date),
  ]);
  const schedule = schedules.results[0];
  if (!schedule) throw notFound();
  const scheduleId = String(schedule['id']);
  if (schedule['fechada_em']) return c.json({ erro: 'O mês está fechado.' }, 409);

  const found = people.results[0];
  if (!found) r.fail('funcionario_id', 'Pessoa inválida.');
  else if (!found['escalavel'] && entries.length) r.fail('funcionario_id', 'Esta pessoa não entra na escala.');
  const linked = new Set(links.results.map((l) => l['setor_id']));
  const managed = sectors.results.map((s) => String(s['id']));
  // O gestor só mexe em quem trabalha num setor dele.
  const allocatedHere = current.results.some((a) => managed.includes(String(a['setor_id'])));
  if (session.perfil !== 'admin' && !managed.some((s) => linked.has(s)) && !allocatedHere) throw notFound();

  const known = new Set(shifts.results.filter((s) => s['ativo']).map((s) => s['id']));
  if (entries.some((e) => !known.has(e.turno_id))) r.fail('alocacoes', 'Turno inválido.');
  if (entries.some((e) => !managed.includes(e.setor_id))) r.fail('alocacoes', 'Setor fora da sua gestão.');
  // Em rascunho, alocar sem vínculo é remanejamento, que só existe depois de publicada.
  if (entries.some((e) => !linked.has(e.setor_id) && !current.results.some((a) => sameEntry(e, a)))) {
    r.fail('alocacoes', 'A pessoa não tem vínculo com este setor.');
  }
  if (new Set(entries.map((e) => e.turno_id)).size !== entries.length) r.fail('alocacoes', 'Turno repetido no dia.');
  const elsewhere = current.results.filter((a) => !managed.includes(String(a['setor_id'])));
  if (entries.some((e) => elsewhere.some((o) => o['turno_id'] === e.turno_id))) {
    r.fail('alocacoes', 'A pessoa já tem este turno em outro setor.');
  }
  r.done();
  if (locks.results[0]) return c.json({ erro: BUSY, por: locks.results[0]['nome'] }, 423);

  const previous = (version.results[0]?.['atualizado_em'] as string | undefined) ?? null;
  if (previous !== seen) return c.json({ erro: stale, celula: cellBody(person, date, version, current) }, 409);
  const stamp = now(previous ?? undefined);

  // Só o que mudou é gravado: o que continua igual fica como está.
  const mine = current.results.filter((a) => managed.includes(String(a['setor_id'])));
  const removed = mine.filter((a) => !entries.some((e) => sameEntry(e, a)));
  const added = entries.filter((e) => !mine.some((a) => sameEntry(e, a)));
  const isPublished = new Set(published.results.map((p) => p['setor_id']));
  const adjusts = [...removed, ...added].some((e) => isPublished.has((e as Row)['setor_id']));

  if (adjusts) {
    // Em dia passado só entra a cobertura de quem faltou.
    const covering = !removed.length && added.every((e) => missed.results.some((m) => sameEntry(e, m)));
    if (date < today(String(schedule['fuso'])) && !covering) {
      r.fail('alocacoes', 'Escala publicada: só muda de hoje em diante.');
    }
    r.done();
    const settings = JSON.parse(String(schedule['config'] ?? '{}')) as { tolerancia_h?: number; feriado_fds?: boolean };
    const kept = history.results.filter(
      (a) => !(a['data'] === date && removed.some((x) => x['turno_id'] === a['turno_id'] && x['setor_id'] === a['setor_id'])),
    );
    const data = {
      ano_mes: month,
      tolerancia_h: settings.tolerancia_h ?? DEFAULT_TOLERANCE_H,
      feriado_fds: settings.feriado_fds ?? false,
      feriados: holidays.results.map((h) => h['data']),
      turnos: shifts.results,
      regimes: regimes.results.map((x) => ({ ...x, turnos: regimeShifts.results.map((t) => t['turno_id']) })),
      pessoas: [{ ...found, setores: [...linked].map(String) }],
      alocacoes: kept.filter((a) => String(a['data']) >= first).map((a) => ({ ...a, remanejado: a['excecao'] === 'remanejamento' })),
      anteriores: kept.filter((a) => String(a['data']) < first),
      indisponibilidades: absences.results,
      coberturas: [],
    } as unknown as ScheduleData;
    const errors = newErrors(data, added.map((e) => ({ funcionario_id: person, data: date, ...e })));
    if (errors.length) r.fail('alocacoes', errors.join(' '));
    r.done();
  }
  const exception = adjusts ? newId() : null;
  const onBehalf = [...removed, ...added].map((e) => session.delegados[String((e as Row)['setor_id'])]).find(Boolean) ?? null;

  const key = [scheduleId, person, date] as const;
  // A primeira instrução só grava se a célula não mudou; as demais dependem do novo carimbo.
  const guard = 'EXISTS (SELECT 1 FROM celulas WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND atualizado_em = ?)';
  const claim = previous
    ? db
        .prepare('UPDATE celulas SET atualizado_em = ? WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND atualizado_em = ?')
        .bind(stamp, ...key, previous)
    : db
        .prepare(
          `INSERT INTO celulas (org_id, escala_id, funcionario_id, data, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(session.org_id, ...key, stamp, stamp);
  const active = 'escala_id = ? AND funcionario_id = ? AND data = ? AND turno_id = ? AND encerrada_por IS NULL';
  const results = await db.batch<Row>([
    claim,
    ...(exception
      ? [
          db
            .prepare(
              `INSERT INTO excecoes (id, org_id, escala_id, tipo, autor_id, em_nome_de_id, criado_em, atualizado_em)
               SELECT ?, ?, ?, 'ajuste', ?, ?, ?, ? WHERE ${guard}`,
            )
            .bind(exception, session.org_id, scheduleId, session.id, onBehalf, stamp, stamp, ...key, stamp),
        ]
      : []),
    // Em setor publicado a alocação é encerrada; em rascunho, apagada.
    ...removed.map((a) =>
      isPublished.has(a['setor_id'])
        ? db
            .prepare(`UPDATE alocacoes SET encerrada_por = ?, atualizado_em = ? WHERE ${active} AND ${guard}`)
            .bind(exception, stamp, ...key, a['turno_id'], ...key, stamp)
        : db.prepare(`DELETE FROM alocacoes WHERE ${active} AND ${guard}`).bind(...key, a['turno_id'], ...key, stamp),
    ),
    ...added.map((e) =>
      db
        .prepare(
          `INSERT INTO alocacoes (id, org_id, escala_id, funcionario_id, data, turno_id, setor_id, excecao_id, criado_em, atualizado_em)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(
          newId(), session.org_id, ...key, e.turno_id, e.setor_id,
          isPublished.has(e.setor_id) ? exception : null, stamp, stamp, ...key, stamp,
        ),
    ),
    db
      .prepare('DELETE FROM bloqueios WHERE org_id = ? AND funcionario_id = ? AND data = ? AND autor_id = ?')
      .bind(session.org_id, person, date, session.id),
    ...cellStatements(db, scheduleOf, person, date),
  ]);
  const [after, allocations] = results.slice(-2);
  const cell = cellBody(person, date, after, allocations);
  if (!results[0].meta.changes) return c.json({ erro: stale, celula: cell }, 409);
  return c.json(cell);
});
