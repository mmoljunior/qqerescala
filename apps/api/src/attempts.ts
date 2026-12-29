import { HTTPException } from 'hono/http-exception';
import { now } from './db.ts';

const WINDOW = 15 * 60 * 1000;
export const MAX_FAILURES = 5;

interface Attempt {
  falhas: number;
  bloqueado_ate: number;
}

/**
 * Conta a tentativa antes de conferir a senha, para pedidos paralelos não furarem o limite.
 * Com `unless`, não conta se aquela outra chave já estiver bloqueada.
 */
export function attemptStatement(
  db: D1Database,
  key: string,
  { unless = '', unlessMax = MAX_FAILURES } = {},
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO tentativas_login (chave, falhas, janela_inicio, criado_em, atualizado_em)
       SELECT ?1, 1, ?2, ?3, ?3
       WHERE NOT EXISTS (SELECT 1 FROM tentativas_login WHERE chave = ?5 AND (bloqueado_ate > ?2 OR falhas > ?6))
       ON CONFLICT (chave) DO UPDATE SET
         falhas = CASE WHEN bloqueado_ate > ?2 THEN falhas WHEN janela_inicio <= ?2 - ?4 THEN 1 ELSE falhas + 1 END,
         janela_inicio = CASE WHEN bloqueado_ate > ?2 OR janela_inicio > ?2 - ?4 THEN janela_inicio ELSE ?2 END,
         atualizado_em = ?3
       RETURNING falhas, bloqueado_ate`,
    )
    .bind(key, Date.now(), now(), WINDOW, unless, unlessMax);
}

export function checkAttempt(result: D1Result<unknown> | undefined, max = MAX_FAILURES): void {
  const row = result?.results[0] as Attempt | undefined;
  if (row && (row.bloqueado_ate > Date.now() || row.falhas > max)) {
    throw new HTTPException(429, { message: 'Muitas tentativas. Aguarde 15 minutos.' });
  }
}

export const blockIfLimit = (db: D1Database, key: string, max = MAX_FAILURES) =>
  db
    .prepare('UPDATE tentativas_login SET bloqueado_ate = ?2 WHERE chave = ?1 AND falhas >= ?3')
    .bind(key, Date.now() + WINDOW, max);
