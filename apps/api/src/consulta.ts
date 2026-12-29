import { addDays, isMonth, monthDays } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import type { Row } from './db.ts';
import type { AppContext } from './env.ts';
import { notFound } from './errors.ts';
import { rateLimit } from './rate-limit.ts';
import { sha256 } from './security.ts';

/** Por quantos dias o link de leitura ainda abre depois do fim do mês. */
const LINK_DAYS = 31;

export const minhaEscala = new Hono<AppContext>();
minhaEscala.use(requireSession, requireRole('admin', 'gestor', 'funcionario'));

/** A própria escala e os colegas dos setores da pessoa, só do que está publicado. */
minhaEscala.get('/', async (c) => {
  const { org_id: org, id } = c.get('session');
  const month = c.req.query('mes') ?? '';
  if (!isMonth(month)) throw notFound();
  const db = c.env.DB;
  const [shifts, sectors, published, allocations] = await db.batch<Row>([
    db.prepare('SELECT id, codigo, nome, inicio, duracao_min FROM turnos WHERE org_id = ? ORDER BY inicio').bind(org),
    db.prepare('SELECT id, nome FROM setores WHERE org_id = ? ORDER BY nome').bind(org),
    db
      .prepare(
        `SELECT p.setor_id FROM escala_setores p
         JOIN escalas s ON s.id = p.escala_id
         JOIN vinculos v ON v.setor_id = p.setor_id AND v.org_id = s.org_id AND v.funcionario_id = ?3
         WHERE s.org_id = ?1 AND s.ano_mes = ?2 AND p.status = 'publicada'`,
      )
      .bind(org, month, id),
    db
      .prepare(
        `SELECT a.funcionario_id, f.nome, a.data, a.turno_id, a.setor_id
         FROM alocacoes a
         JOIN escalas s ON s.id = a.escala_id
         JOIN escala_setores p ON p.escala_id = a.escala_id AND p.setor_id = a.setor_id AND p.status = 'publicada'
         JOIN funcionarios f ON f.id = a.funcionario_id
         WHERE s.org_id = ?1 AND s.ano_mes = ?2 AND a.encerrada_por IS NULL
           AND (a.funcionario_id = ?3
             OR a.setor_id IN (SELECT setor_id FROM vinculos WHERE org_id = ?1 AND funcionario_id = ?3))
         ORDER BY a.data, f.nome`,
      )
      .bind(org, month, id),
  ]);
  const entry = (a: Row) => ({ data: a['data'], turno_id: a['turno_id'], setor_id: a['setor_id'] });
  const mine = allocations.results.filter((a) => a['funcionario_id'] === id);
  return c.json({
    ano_mes: month,
    publicada: published.results.length > 0 || mine.length > 0,
    turnos: shifts.results,
    setores: sectors.results,
    meus: mine.map(entry),
    colegas: allocations.results.filter((a) => a['funcionario_id'] !== id).map((a) => ({ ...entry(a), nome: a['nome'] })),
  });
});

/** Leitura anônima de um setor publicado. O token não é guardado, só o hash. */
export const publica = new Hono<AppContext>().get('/:token', rateLimit('LIMITE_PUBLICO'), async (c) => {
  const hash = await sha256(c.req.param('token'));
  const db = c.env.DB;
  const from = `FROM escala_setores p JOIN escalas s ON s.id = p.escala_id
    WHERE p.token_leitura = ?1 AND p.status = 'publicada'`;
  const [links, shifts, allocations] = await db.batch<Row>([
    db.prepare(`SELECT s.ano_mes, (SELECT nome FROM setores WHERE id = p.setor_id) AS setor ${from}`).bind(hash),
    db
      .prepare(`SELECT id, codigo, nome, inicio, duracao_min FROM turnos WHERE org_id = (SELECT s.org_id ${from}) ORDER BY inicio`)
      .bind(hash),
    db
      .prepare(
        `SELECT a.data, a.turno_id, f.nome
         FROM escala_setores p
         JOIN alocacoes a ON a.escala_id = p.escala_id AND a.setor_id = p.setor_id AND a.encerrada_por IS NULL
         JOIN funcionarios f ON f.id = a.funcionario_id
         WHERE p.token_leitura = ?1 AND p.status = 'publicada'
         ORDER BY a.data, f.nome`,
      )
      .bind(hash),
  ]);
  const found = links.results[0];
  if (!found) throw notFound();
  const days = monthDays(String(found['ano_mes']));
  if (new Date().toISOString().slice(0, 10) > addDays(days[days.length - 1], LINK_DAYS)) throw notFound();
  c.header('X-Robots-Tag', 'noindex');
  c.header('Referrer-Policy', 'no-referrer');
  return c.json({ ano_mes: found['ano_mes'], setor: found['setor'], turnos: shifts.results, itens: allocations.results });
});
