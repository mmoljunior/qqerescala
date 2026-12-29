/** Data e hora ISO; `after` garante que uma nova gravação nunca repete o `atualizado_em` anterior. */
export function now(after?: string): string {
  const time = Math.max(Date.now(), after ? Date.parse(after) + 1 : 0);
  return new Date(time).toISOString();
}

export type Row = Record<string, unknown>;

/** Quantos destes ids existem na organização; vai junto das outras leituras, num `batch` só. */
export const countOwned = (db: D1Database, table: string, orgId: string, ids: string[]): D1PreparedStatement =>
  db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE org_id = ? AND id IN (${ids.map(() => '?').join(',') || 'NULL'})`)
    .bind(orgId, ...ids);

/** Falso se algum id não existe ou veio repetido. */
export const allOwned = (result: D1Result<Row> | undefined, ids: string[]): boolean => result?.results[0]?.['n'] === ids.length;

export const newId = (): string => crypto.randomUUID();

export interface Change {
  table: string;
  id: string;
  session: { org_id: string; id: string };
  action: 'criar' | 'editar' | 'senha';
  before: unknown;
  after: unknown;
  stamp: string;
}

/** No mesmo batch: só grava o histórico se a linha principal foi gravada com este `stamp`. */
export function historyStatement(db: D1Database, c: Change): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, antes, depois, criado_em, atualizado_em)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9
       WHERE EXISTS (SELECT 1 FROM ${c.table} WHERE id = ?5 AND org_id = ?2 AND atualizado_em = ?9)`,
    )
    .bind(
      newId(),
      c.session.org_id,
      c.session.id,
      c.table,
      c.id,
      c.action,
      c.before === null ? null : JSON.stringify(c.before),
      c.after === null ? null : JSON.stringify(c.after),
      c.stamp,
    );
}
