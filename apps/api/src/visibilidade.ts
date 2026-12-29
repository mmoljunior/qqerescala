import type { Session } from './env.ts';

/**
 * Condição "quem eu enxergo": o administrador vê todos; o gestor, quem tem vínculo com um setor dele.
 * Usa os parâmetros `?1` (organização) e `?2` (o valor de `bind`).
 */
export function visiblePeople(session: Session, column: string): { sql: string; bind: string } {
  const sql = `(?2 = '' OR EXISTS (
    SELECT 1 FROM vinculos v JOIN gestores_setor g ON g.setor_id = v.setor_id AND g.org_id = v.org_id
    WHERE v.funcionario_id = ${column} AND v.org_id = ?1 AND g.funcionario_id = ?2))`;
  return { sql, bind: session.perfil === 'admin' ? '' : session.id };
}

/** Setores que a pessoa pode editar. */
export async function managedSectors(db: D1Database, session: Session): Promise<string[]> {
  const query =
    session.perfil === 'admin'
      ? db.prepare('SELECT id FROM setores WHERE org_id = ? AND ativo = 1').bind(session.org_id)
      : db.prepare('SELECT setor_id AS id FROM gestores_setor WHERE org_id = ? AND funcionario_id = ?').bind(session.org_id, session.id);
  const { results } = await query.all<{ id: string }>();
  return results.map((r) => r.id);
}
