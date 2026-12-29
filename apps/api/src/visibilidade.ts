import type { Session } from './env.ts';

/** O id que conta em `gestores_setor`: só o perfil gestor tem setores próprios. */
const ownId = (session: Session): string => (session.perfil === 'gestor' ? session.id : '');

/** Setor gerido pela pessoa de `?2`, próprio ou delegado. */
const managed = (column: string): string => `(${column} IN (SELECT value FROM json_each(?2, '$.setores'))
  OR ${column} IN (SELECT setor_id FROM gestores_setor WHERE org_id = ?1 AND funcionario_id = json_extract(?2, '$.id')))`;

/**
 * Condição "quem eu enxergo": o administrador vê todos; os demais, quem tem vínculo com um setor que gerem.
 * Com `date`, também quem está alocado num desses setores naquele dia (remanejamento).
 * Usa os parâmetros `?1` (organização) e `?2` (o valor de `bind`).
 */
export function visiblePeople(session: Session, column: string, date?: string): { sql: string; bind: string } {
  const allocated = date
    ? `OR EXISTS (SELECT 1 FROM alocacoes x WHERE x.org_id = ?1 AND x.funcionario_id = ${column} AND x.data = ${date}
         AND x.encerrada_por IS NULL AND ${managed('x.setor_id')})`
    : '';
  const sql = `(json_extract(?2, '$.todos') = 1 OR EXISTS (
    SELECT 1 FROM vinculos v WHERE v.funcionario_id = ${column} AND v.org_id = ?1 AND ${managed('v.setor_id')}) ${allocated})`;
  const bind = JSON.stringify({
    todos: session.perfil === 'admin' ? 1 : 0,
    id: ownId(session),
    setores: Object.keys(session.delegados),
  });
  return { sql, bind };
}

/** Setores que a pessoa pode editar, na coluna `id`; vai no mesmo `batch` das outras leituras. */
export function managedSectorsStatement(db: D1Database, session: Session): D1PreparedStatement {
  if (session.perfil === 'admin') {
    return db.prepare('SELECT id FROM setores WHERE org_id = ? AND ativo = 1').bind(session.org_id);
  }
  return db
    .prepare(
      `SELECT id FROM setores WHERE org_id = ?1
         AND (id IN (SELECT setor_id FROM gestores_setor WHERE org_id = ?1 AND funcionario_id = ?2)
           OR id IN (SELECT value FROM json_each(?3)))`,
    )
    .bind(session.org_id, ownId(session), JSON.stringify(Object.keys(session.delegados)));
}
