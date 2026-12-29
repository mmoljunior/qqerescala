/** Exceções da escala publicada. As rotas entram no mesmo roteador de `/escalas`. */
import { Reader, type ScheduleData, dayType, monthDays } from '@qqerescala/regras';
import { today } from './auth.ts';
import { type Row, newId, now } from './db.ts';
import type { Session } from './env.ts';
import { notFound } from './errors.ts';
import { buildMonth, escalas, monthParam, monthStatements, newErrors } from './escalas.ts';
import { managedSectorsStatement } from './visibilidade.ts';

const LATER = 'Desfaça primeiro a mudança posterior.';
const CLOSED = 'O mês está fechado.';

/** O mês inteiro, com todas as pessoas, para as contas do servidor. */
async function load(db: D1Database, session: Session, month: string, extra: D1PreparedStatement[] = []) {
  const statements = monthStatements(db, session, month);
  const results = await db.batch<Row>([...statements, db.prepare('SELECT fuso FROM organizacoes WHERE id = ?').bind(session.org_id), ...extra]);
  const data = buildMonth(session, month, results.slice(0, statements.length), true);
  const zone = String(results[statements.length].results[0]?.['fuso']);
  return { data, date: today(zone), extra: results.slice(statements.length + 1) };
}

type Month = Awaited<ReturnType<typeof load>>['data'];
type Allocation = ScheduleData['alocacoes'][number];

const rules = (data: Month): ScheduleData => data as unknown as ScheduleData;

/** Só a pessoa e sem cobertura, para validar uma mudança dela. */
const onlyPerson = (data: Month, person: string, without?: Allocation): ScheduleData => {
  const all = rules(data);
  return {
    ...all,
    pessoas: all.pessoas.filter((p) => p.id === person),
    alocacoes: all.alocacoes.filter((a) => a.funcionario_id === person && a !== without),
    anteriores: all.anteriores.filter((a) => a.funcionario_id === person),
    coberturas: [],
  };
};

/** Grava e devolve o mês atualizado, num `batch` só. */
async function write(db: D1Database, session: Session, month: string, statements: D1PreparedStatement[]) {
  const read = monthStatements(db, session, month);
  const results = await db.batch<Row>([...statements, ...read]);
  return buildMonth(session, month, results.slice(statements.length));
}

/** Muda a versão das células tocadas, para quem as tinha abertas receber o aviso ao gravar. */
const bumpCells = (db: D1Database, org: string, schedule: unknown, cells: { funcionario_id: unknown; data: unknown }[], stamp: string) =>
  db
    .prepare(
      `INSERT INTO celulas (org_id, escala_id, funcionario_id, data, criado_em, atualizado_em)
       SELECT ?1, ?2, json_extract(value, '$[0]'), json_extract(value, '$[1]'), ?3, ?3 FROM json_each(?4) WHERE true
       ON CONFLICT (escala_id, funcionario_id, data) DO UPDATE SET atualizado_em = ?3`,
    )
    .bind(org, schedule, stamp, JSON.stringify(cells.map((c) => [c.funcionario_id, c.data])));

const insertException = (
  db: D1Database, session: Session, schedule: unknown, id: string, type: string, sector: string, stamp: string,
) =>
  db
    .prepare(
      `INSERT INTO excecoes (id, org_id, escala_id, tipo, autor_id, em_nome_de_id, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, session.org_id, schedule, type, session.id, session.delegados[sector] ?? null, stamp, stamp);

const closeAllocation = (db: D1Database, schedule: unknown, a: Allocation, exception: string, stamp: string) =>
  db
    .prepare(
      `UPDATE alocacoes SET encerrada_por = ?, atualizado_em = ?
       WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND turno_id = ? AND encerrada_por IS NULL`,
    )
    .bind(exception, stamp, schedule, a.funcionario_id, a.data, a.turno_id);

escalas.post('/:mes/falta', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const r = new Reader(await c.req.json().catch(() => null));
  const person = r.text('funcionario_id', 40);
  const date = r.date('data');
  const shift = r.text('turno_id', 40);
  r.done();

  const { data } = await load(db, session, month);
  const found = rules(data).alocacoes.find((a) => a.funcionario_id === person && a.data === date && a.turno_id === shift);
  const missedBefore = data.faltas.some((a) => a['funcionario_id'] === person && a['data'] === date && a['turno_id'] === shift);
  if (data.fechada) return c.json({ erro: CLOSED }, 409);
  if (!found && missedBefore) return c.json({ erro: 'A falta já está registrada.' }, 409);
  if (!found || !data.setores_geridos.includes(found.setor_id)) throw notFound();
  if (!data.setores_publicados.includes(found.setor_id)) {
    return c.json({ erro: 'Em rascunho, basta tirar o turno na grade.' }, 409);
  }

  const id = newId();
  const stamp = now();
  return c.json(
    await write(db, session, month, [
      insertException(db, session, data.id, id, 'falta', found.setor_id, stamp),
      closeAllocation(db, data.id, found, id, stamp),
      bumpCells(db, session.org_id, data.id, [{ funcionario_id: person, data: date }], stamp),
    ]),
  );
});

/** Os turnos da pessoa no dia, para quem decide a cobertura. */
const dayShifts = (data: Month, person: string, date: string) =>
  rules(data).alocacoes.filter((a) => a.funcionario_id === person && a.data === date);

/** Falso quando a saída não derruba a cobertura mínima do setor de origem. */
function originShort(data: Month, origin: Allocation): boolean {
  const all = rules(data);
  const type = dayType(origin.data, new Set(all.feriados));
  const role = new Map(all.pessoas.map((p) => [p.id, p.funcao.toLowerCase()]));
  const there = all.alocacoes.filter(
    (a) => a.data === origin.data && a.turno_id === origin.turno_id && a.setor_id === origin.setor_id,
  );
  return all.coberturas.some((c) => {
    if (c.setor_id !== origin.setor_id || c.turno_id !== origin.turno_id || c.tipo_dia !== type) return false;
    const wanted = c.funcao?.toLowerCase();
    if (wanted && role.get(origin.funcionario_id) !== wanted) return false;
    const count = wanted ? there.filter((a) => role.get(a.funcionario_id) === wanted).length : there.length;
    return count - 1 < c.minimo;
  });
}

escalas.get('/:mes/candidatos', async (c) => {
  const session = c.get('session');
  const month = monthParam(c.req.param('mes'));
  const r = new Reader(c.req.query());
  const date = r.date('data');
  const shift = r.text('turno_id', 40);
  const sector = r.text('setor_id', 40);
  r.done();

  const { data } = await load(c.env.DB, session, month);
  if (!data.setores_geridos.includes(sector)) throw notFound();
  const code = new Map(rules(data).turnos.map((t) => [t.id, t.codigo]));
  const names = new Map((data.setores as { id: string; nome: string }[]).map((s) => [s.id, s.nome]));
  const candidates = rules(data).pessoas.flatMap((p) => {
    if (!p.escalavel) return [];
    const shifts = dayShifts(data, p.id, date);
    const origin = shifts.find((a) => a.turno_id === shift);
    if (origin?.setor_id === sector) return [];
    const linked = p.setores.includes(sector);
    const added = { funcionario_id: p.id, data: date, turno_id: shift, setor_id: sector, remanejado: !linked };
    if (newErrors(onlyPerson(data, p.id, origin), [added]).length) return [];
    const person = p as unknown as { nome: string; funcao: string };
    return [{
      id: p.id,
      nome: person.nome,
      funcao: person.funcao,
      vinculo: linked,
      no_dia: shifts.map((a) => `${code.get(a.turno_id)} em ${names.get(a.setor_id)}`).join(' e '),
      origem_abaixo: !!origin && originShort(data, origin),
    }];
  });
  // Primeiro quem é do setor e está livre.
  candidates.sort((a, b) => Number(b.vinculo) - Number(a.vinculo) || Number(!!a.no_dia) - Number(!!b.no_dia) || a.nome.localeCompare(b.nome));
  return c.json({ candidatos: candidates });
});

/** Põe alguém numa vaga de setor publicado: ajuste se tem vínculo, remanejamento se não tem. */
escalas.post('/:mes/cobrir', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const r = new Reader(await c.req.json().catch(() => null));
  const person = r.text('funcionario_id', 40);
  const date = r.date('data');
  const shift = r.text('turno_id', 40);
  const sector = r.text('setor_id', 40);
  if (!date.startsWith(`${month}-`)) r.fail('data', 'Data fora do mês.');
  r.done();

  const { data, date: todayDate } = await load(db, session, month);
  if (!data.setores_geridos.includes(sector)) throw notFound();
  if (data.fechada) return c.json({ erro: CLOSED }, 409);
  if (!data.setores_publicados.includes(sector)) return c.json({ erro: 'Em rascunho, edite a grade.' }, 409);
  const found = rules(data).pessoas.find((p) => p.id === person);
  if (!found?.escalavel) r.fail('funcionario_id', 'Pessoa inválida.');
  if (!rules(data).turnos.some((t) => t.id === shift)) r.fail('turno_id', 'Turno inválido.');
  r.done();
  const origin = dayShifts(data, person, date).find((a) => a.turno_id === shift);
  if (origin?.setor_id === sector) r.fail('funcionario_id', 'A pessoa já está neste turno.');
  const absence = data.faltas.some((a) => a['data'] === date && a['turno_id'] === shift && a['setor_id'] === sector);
  if (date < todayDate && !absence) r.fail('data', 'Em dia passado só se cobre quem faltou.');
  r.done();
  const linked = found!.setores.includes(sector);
  const added = { funcionario_id: person, data: date, turno_id: shift, setor_id: sector, remanejado: !linked };
  const errors = newErrors(onlyPerson(data, person, origin), [added]);
  if (errors.length) r.fail('funcionario_id', errors.join(' '));
  r.done();

  const id = newId();
  const stamp = now();
  return c.json(
    await write(db, session, month, [
      insertException(db, session, data.id, id, linked ? 'ajuste' : 'remanejamento', sector, stamp),
      ...(origin ? [closeAllocation(db, data.id, origin, id, stamp)] : []),
      db
        .prepare(
          `INSERT INTO alocacoes (id, org_id, escala_id, funcionario_id, data, turno_id, setor_id, excecao_id, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(newId(), session.org_id, data.id, person, date, shift, sector, id, stamp, stamp),
      bumpCells(db, session.org_id, data.id, [{ funcionario_id: person, data: date }], stamp),
    ]),
  );
});

escalas.get('/:mes/excecoes', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const [sectors, schedules, rows] = await db.batch<Row>([
    managedSectorsStatement(db, session),
    db.prepare('SELECT fechada_em FROM escalas WHERE org_id = ? AND ano_mes = ?').bind(session.org_id, month),
    db
      .prepare(
        `SELECT e.id, e.tipo, e.criado_em, e.cancelada_em, e.autor_id, au.nome AS autor, t.nome AS em_nome_de,
           a.data, a.turno_id, a.setor_id, a.excecao_id, f.nome AS pessoa
         FROM excecoes e
         JOIN escalas s ON s.id = e.escala_id
         JOIN funcionarios au ON au.id = e.autor_id
         LEFT JOIN funcionarios t ON t.id = e.em_nome_de_id
         LEFT JOIN alocacoes a ON a.excecao_id = e.id OR a.encerrada_por = e.id
         LEFT JOIN funcionarios f ON f.id = a.funcionario_id
         WHERE s.org_id = ? AND s.ano_mes = ?
         ORDER BY e.criado_em DESC, e.id`,
      )
      .bind(session.org_id, month),
  ]);
  const managed = new Set(sectors.results.map((s) => String(s['id'])));
  const closed = !!schedules.results[0]?.['fechada_em'];
  const groups = new Map<string, Row[]>();
  for (const row of rows.results) groups.set(String(row['id']), [...(groups.get(String(row['id'])) ?? []), row]);
  const list = [...groups.values()].flatMap((group) => {
    const [first] = group;
    const lines = group.filter((l) => l['data']).map((l) => ({
      pessoa: l['pessoa'],
      data: l['data'],
      turno_id: l['turno_id'],
      setor_id: String(l['setor_id']),
      acao: l['excecao_id'] === first['id'] ? 'entrou' : 'saiu',
    }));
    const mine = session.perfil === 'admin' || first['autor_id'] === session.id || lines.some((l) => managed.has(l.setor_id));
    if (!mine) return [];
    const entered = lines.filter((l) => l.acao === 'entrou');
    const touched = entered.length ? entered : lines;
    return [{
      id: first['id'],
      tipo: first['tipo'],
      autor: first['autor'],
      em_nome_de: first['em_nome_de'],
      criado_em: first['criado_em'],
      desfeita: !!first['cancelada_em'],
      pode_desfazer: !closed && !first['cancelada_em'] && !!touched.length && touched.every((l) => managed.has(l.setor_id)),
      linhas: lines,
    }];
  });
  return c.json({ excecoes: list });
});

/** Encerra o que a exceção criou e reativa o que ela tinha encerrado. */
escalas.post('/:mes/excecoes/:id/desfazer', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const id = c.req.param('id') ?? '';
  const [sectors, found, allocations, taken] = await db.batch<Row>([
    managedSectorsStatement(db, session),
    db
      .prepare(
        `SELECT e.escala_id, e.cancelada_em, s.fechada_em FROM excecoes e JOIN escalas s ON s.id = e.escala_id
         WHERE e.id = ? AND e.org_id = ? AND s.ano_mes = ?`,
      )
      .bind(id, session.org_id, month),
    db
      .prepare(
        `SELECT funcionario_id, data, setor_id, excecao_id, encerrada_por FROM alocacoes
         WHERE org_id = ?1 AND (excecao_id = ?2 OR encerrada_por = ?2)`,
      )
      .bind(session.org_id, id),
    // Outro turno ativo ocupou o lugar do que voltaria.
    db
      .prepare(
        `SELECT 1 FROM alocacoes a JOIN alocacoes b ON b.escala_id = a.escala_id AND b.funcionario_id = a.funcionario_id
           AND b.data = a.data AND b.turno_id = a.turno_id AND b.encerrada_por IS NULL AND b.excecao_id IS NOT ?2
         WHERE a.org_id = ?1 AND a.encerrada_por = ?2`,
      )
      .bind(session.org_id, id),
  ]);
  const exception = found.results[0];
  if (!exception) throw notFound();
  if (exception['fechada_em']) return c.json({ erro: CLOSED }, 409);
  if (exception['cancelada_em']) return c.json({ erro: 'Já foi desfeita.' }, 409);
  const created = allocations.results.filter((a) => a['excecao_id'] === id);
  const managed = new Set(sectors.results.map((s) => String(s['id'])));
  const touched = created.length ? created : allocations.results;
  if (!touched.length || !touched.every((a) => managed.has(String(a['setor_id'])))) throw notFound();
  if (created.some((a) => a['encerrada_por'] && a['encerrada_por'] !== id) || taken.results.length) {
    return c.json({ erro: LATER }, 409);
  }

  const stamp = now();
  const guard = 'EXISTS (SELECT 1 FROM excecoes WHERE id = ?2 AND cancelada_em = ?1)';
  return c.json(
    await write(db, session, month, [
      db
        .prepare('UPDATE excecoes SET cancelada_em = ?1, cancelada_por = ?3, atualizado_em = ?1 WHERE id = ?2 AND cancelada_em IS NULL')
        .bind(stamp, id, session.id),
      db
        .prepare(`UPDATE alocacoes SET encerrada_por = ?2, atualizado_em = ?1 WHERE excecao_id = ?2 AND encerrada_por IS NULL AND ${guard}`)
        .bind(stamp, id),
      db
        .prepare(`UPDATE alocacoes SET encerrada_por = NULL, atualizado_em = ?1 WHERE encerrada_por = ?2 AND excecao_id IS NOT ?2 AND ${guard}`)
        .bind(stamp, id),
      bumpCells(db, session.org_id, exception['escala_id'], allocations.results as { funcionario_id: unknown; data: unknown }[], stamp),
    ]),
  );
});

escalas.post('/:mes/fechar', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  if (session.perfil !== 'admin') return c.json({ erro: 'Só o administrador fecha o mês.' }, 403);
  const stamp = now();
  const [update] = await db.batch([
    db
      .prepare('UPDATE escalas SET fechada_em = ?1, atualizado_em = ?1 WHERE org_id = ?2 AND ano_mes = ?3 AND fechada_em IS NULL')
      .bind(stamp, session.org_id, month),
    db
      .prepare(
        `INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, antes, depois, criado_em, atualizado_em)
         SELECT ?1, org_id, ?2, 'escalas', id, 'editar', NULL, '{"fechada":true}', ?3, ?3
         FROM escalas WHERE org_id = ?4 AND ano_mes = ?5 AND fechada_em = ?3`,
      )
      .bind(newId(), session.id, stamp, session.org_id, month),
  ]);
  if (!update.meta.changes) return c.json({ erro: 'O mês já está fechado ou não existe.' }, 409);
  return c.json({ fechada: true });
});

/** Grava de uma vez o que a cópia, o padrão ou a sugestão propuseram, em setor em rascunho. */
escalas.post('/:mes/lote', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const r = new Reader(await c.req.json().catch(() => null));
  const sector = r.text('setor_id', 40);
  const origin = r.oneOf('origem', ['manual', 'sugerida'] as const);
  const items = r.list('itens', 2000).map((v) => {
    const item = (v ?? {}) as { funcionario_id?: unknown; data?: unknown; turno_id?: unknown };
    return { funcionario_id: String(item.funcionario_id), data: String(item.data), turno_id: String(item.turno_id), setor_id: sector };
  });
  if (!items.length) r.fail('itens', 'Nada para gravar.');
  if (new Set(items.map((i) => `${i.funcionario_id}|${i.data}`)).size !== items.length) r.fail('itens', 'Dia repetido.');
  r.done();

  const { data } = await load(db, session, month);
  if (!data.setores_geridos.includes(sector)) throw notFound();
  if (data.fechada) return c.json({ erro: CLOSED }, 409);
  if (data.setores_publicados.includes(sector)) return c.json({ erro: 'Setor publicado: ajuste dia a dia.' }, 409);
  const all = rules(data);
  const days = new Set(monthDays(month));
  const shifts = new Set(all.turnos.filter((t) => (t as unknown as { ativo: number }).ativo).map((t) => t.id));
  const people = new Map(all.pessoas.filter((p) => p.escalavel && p.setores.includes(sector)).map((p) => [p.id, p]));
  if (items.some((i) => !days.has(i.data) || !shifts.has(i.turno_id) || !people.has(i.funcionario_id))) {
    r.fail('itens', 'Há pessoa, turno ou data que não vale para este setor.');
  }
  r.done();
  const busy = new Set(all.alocacoes.map((a) => `${a.funcionario_id}|${a.data}`));
  if (items.some((i) => busy.has(`${i.funcionario_id}|${i.data}`))) {
    return c.json({ erro: 'A escala mudou. Gere a prévia de novo.' }, 409);
  }
  for (const person of new Set(items.map((i) => i.funcionario_id))) {
    const errors = newErrors(onlyPerson(data, person), items.filter((i) => i.funcionario_id === person));
    if (errors.length) r.fail('itens', errors.join(' '));
  }
  r.done();

  const stamp = now();
  const rows = items.map((i) => [newId(), i.funcionario_id, i.data, i.turno_id]);
  return c.json(
    await write(db, session, month, [
      db
        .prepare(
          `INSERT INTO alocacoes (id, org_id, escala_id, funcionario_id, data, turno_id, setor_id, origem, travada, criado_em, atualizado_em)
           SELECT json_extract(value, '$[0]'), ?1, ?2, json_extract(value, '$[1]'), json_extract(value, '$[2]'),
             json_extract(value, '$[3]'), ?3, ?4, ?5, ?6, ?6
           FROM json_each(?7)
           WHERE NOT EXISTS (SELECT 1 FROM alocacoes x WHERE x.escala_id = ?2 AND x.funcionario_id = json_extract(value, '$[1]')
             AND x.data = json_extract(value, '$[2]') AND x.encerrada_por IS NULL)`,
        )
        .bind(session.org_id, data.id, sector, origin, origin === 'manual' ? 1 : 0, stamp, JSON.stringify(rows)),
      bumpCells(db, session.org_id, data.id, items, stamp),
    ]),
  );
});

/** Texto que o Excel não executa como fórmula e que não quebra a linha. */
const cell = (value: unknown): string => {
  const text = String(value ?? '').replace(/[\r\n;"]/g, ' ');
  return /^[=+\-@\t]/.test(text) ? `'${text}` : text;
};

escalas.get('/:mes/exportar.csv', async (c) => {
  const session = c.get('session');
  const month = monthParam(c.req.param('mes'));
  const wanted = c.req.query('setor');
  const { data } = await load(c.env.DB, session, month);
  const managed = new Set(data.setores_geridos);
  const sectors = new Map((data.setores as { id: string; nome: string }[]).map((s) => [s.id, s.nome]));
  const shifts = new Map(rules(data).turnos.map((t) => [t.id, t]));
  const people = new Map(rules(data).pessoas.map((p) => [p.id, p as unknown as { nome: string; matricula: string }]));
  const rows = rules(data)
    .alocacoes.filter((a) => managed.has(a.setor_id) && (!wanted || a.setor_id === wanted))
    .sort((a, b) => a.data.localeCompare(b.data) || (people.get(a.funcionario_id)?.nome ?? '').localeCompare(people.get(b.funcionario_id)?.nome ?? ''))
    .map((a) => {
      const shift = shifts.get(a.turno_id)!;
      const person = people.get(a.funcionario_id);
      const end = (Number(shift.inicio.slice(0, 2)) * 60 + Number(shift.inicio.slice(3)) + shift.duracao_min) % 1440;
      const hour = `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
      const date = a.data.split('-').reverse().join('/');
      return [
        date, person?.matricula, person?.nome, sectors.get(a.setor_id), (shift as unknown as { codigo: string }).codigo,
        shift.inicio, hour, String(shift.duracao_min / 60).replace('.', ','),
      ].map(cell).join(';');
    });
  const text = ['data;matricula;nome;setor;turno;inicio;fim;horas', ...rows].join('\r\n');
  c.header('Content-Disposition', `attachment; filename="escala-${month}.csv"`);
  return c.body(`﻿${text}\r\n`, 200, { 'Content-Type': 'text/csv; charset=utf-8' });
});
