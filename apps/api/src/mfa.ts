import { Reader } from '@qqerescala/regras';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { attemptStatement, blockIfLimit, checkAttempt } from './attempts.ts';
import { DAYS_30, requireAnySession, requireSession, setSessionCookie } from './auth.ts';
import { now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { newToken, sha256 } from './security.ts';
import { rateLimit } from './rate-limit.ts';
import { decryptSecret, encryptSecret, matchStep, newBackupCodes, newSecret, normalizeCode, otpauthUri } from './totp.ts';

interface MfaRow {
  segredo: string;
  codigos: string;
  ativado_em: string | null;
}

const attemptKey = (session: Session) => `mfa:${session.id}`;

/** A tentativa e a linha do MFA numa ida só. */
async function readWithAttempt(db: D1Database, session: Session): Promise<MfaRow | undefined> {
  const [attempt, found] = await db.batch([
    attemptStatement(db, attemptKey(session)),
    db
      .prepare('SELECT segredo, codigos, ativado_em FROM mfa WHERE funcionario_id = ? AND org_id = ?')
      .bind(session.id, session.org_id),
  ]);
  checkAttempt(attempt);
  return found.results[0] as MfaRow | undefined;
}

type Match = { step: number } | { rest: string[] };

async function matchCode(row: MfaRow, typed: string, key: string): Promise<Match | null> {
  const digits = typed.replace(/\s/g, '');
  if (/^\d{6}$/.test(digits)) {
    const step = await matchStep(await decryptSecret(row.segredo, key), digits);
    return step === null ? null : { step };
  }
  const hash = await sha256(normalizeCode(typed));
  const codes = JSON.parse(row.codigos) as string[];
  return codes.includes(hash) ? { rest: codes.filter((c) => c !== hash) } : null;
}

async function wrongCode(db: D1Database, session: Session): Promise<never> {
  await blockIfLimit(db, attemptKey(session)).run();
  throw new HTTPException(400, { message: 'Código incorreto.' });
}

/** Gasta o código: o passo só avança, e a lista de reserva só muda se ainda for a que foi lida. */
function spend(db: D1Database, session: Session, row: MfaRow, match: Match, stamp: string): D1PreparedStatement {
  const where = 'WHERE funcionario_id = ?1 AND org_id = ?2';
  return 'step' in match
    ? db
        .prepare(`UPDATE mfa SET ultimo_passo = ?3, atualizado_em = ?4 ${where} AND ultimo_passo < ?3`)
        .bind(session.id, session.org_id, match.step, stamp)
    : db
        .prepare(`UPDATE mfa SET codigos = ?3, atualizado_em = ?4 ${where} AND codigos = ?5`)
        .bind(session.id, session.org_id, JSON.stringify(match.rest), stamp, row.codigos);
}

/** Só grava se a escrita anterior do mesmo `batch` valeu (`changes()`). */
const historyIfChanged = (db: D1Database, session: Session, action: string, stamp: string) =>
  db
    .prepare(
      `INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, antes, depois, criado_em, atualizado_em)
       SELECT ?1, ?2, ?3, 'funcionarios', ?3, ?4, NULL, NULL, ?5, ?5 WHERE changes() = 1`,
    )
    .bind(crypto.randomUUID(), session.org_id, session.id, action, stamp);

export const mfa = new Hono<AppContext>().post('/verificar', rateLimit('LIMITE_LOGIN'), requireAnySession, async (c) => {
  const session = c.get('session');
  if (!session.mfa_pendente) throw new HTTPException(409, { message: 'Não há código a informar.' });
  const r = new Reader(await c.req.json().catch(() => null));
  const codigo = r.text('codigo', 20);
  r.done();

  const db = c.env.DB;
  const row = await readWithAttempt(db, session);
  const match = row?.ativado_em ? await matchCode(row, codigo, c.env.MFA_KEY) : null;
  if (!row || !match) return wrongCode(db, session);

  const token = newToken();
  const stamp = now();
  const [spent] = await db.batch([
    spend(db, session, row, match, stamp),
    db
      .prepare(
        `INSERT INTO sessoes (token_hash, org_id, funcionario_id, expira_em, criado_em, atualizado_em, mfa_pendente)
         SELECT ?, ?, ?, ?, ?, ?, 0 WHERE changes() = 1`,
      )
      .bind(await sha256(token), session.org_id, session.id, Date.now() + DAYS_30 * 1000, stamp, stamp),
    ...('rest' in match ? [historyIfChanged(db, session, 'mfa_codigo', stamp)] : []),
    db.prepare('DELETE FROM sessoes WHERE token_hash = ?').bind(session.token_hash),
    db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(attemptKey(session)),
  ]);
  // Outra requisição gastou o mesmo código primeiro.
  if (!spent.meta.changes) throw new HTTPException(400, { message: 'Código incorreto.' });
  setSessionCookie(c, token);
  return c.body(null, 204);
})
  .post('/iniciar', requireSession, async (c) => {
    const session = c.get('session');
    if (session.trocar_senha) throw new HTTPException(403, { message: 'Troque a senha inicial para continuar.' });
    const secret = newSecret();
    const stamp = now();
    const saved = await c.env.DB.prepare(
      `INSERT INTO mfa (funcionario_id, org_id, segredo, criado_em, atualizado_em) VALUES (?1, ?2, ?3, ?4, ?4)
       ON CONFLICT (funcionario_id) DO UPDATE SET segredo = ?3, atualizado_em = ?4 WHERE mfa.ativado_em IS NULL
       RETURNING funcionario_id`,
    )
      .bind(session.id, session.org_id, await encryptSecret(secret, c.env.MFA_KEY), stamp)
      .first();
    if (!saved) throw new HTTPException(409, { message: 'A verificação em duas etapas já está ativa.' });
    return c.json({ chave: secret, uri: otpauthUri(secret, session.matricula) });
  })
  .post('/ativar', requireSession, async (c) => {
    const session = c.get('session');
    if (session.trocar_senha) throw new HTTPException(403, { message: 'Troque a senha inicial para continuar.' });
    const r = new Reader(await c.req.json().catch(() => null));
    const codigo = r.text('codigo', 20).replace(/\s/g, '');
    r.done();

    const db = c.env.DB;
    const row = await readWithAttempt(db, session);
    if (!row || row.ativado_em) throw new HTTPException(409, { message: 'Comece a ativação de novo.' });
    const step = await matchStep(await decryptSecret(row.segredo, c.env.MFA_KEY), codigo);
    if (step === null) return wrongCode(db, session);

    const codes = newBackupCodes();
    const hashes = await Promise.all(codes.map((code) => sha256(normalizeCode(code))));
    const stamp = now();
    await db.batch([
      db
        .prepare(
          `UPDATE mfa SET ativado_em = ?1, ultimo_passo = ?2, codigos = ?3, atualizado_em = ?1
           WHERE funcionario_id = ?4 AND org_id = ?5 AND ativado_em IS NULL`,
        )
        .bind(stamp, step, JSON.stringify(hashes), session.id, session.org_id),
      historyIfChanged(db, session, 'mfa_ativar', stamp),
      db.prepare('DELETE FROM sessoes WHERE funcionario_id = ? AND token_hash <> ?').bind(session.id, session.token_hash),
      db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(attemptKey(session)),
    ]);
    return c.json({ codigos: codes });
  })
  .post('/desativar', requireSession, async (c) => {
    const session = c.get('session');
    if (session.perfil !== 'funcionario' || Object.keys(session.delegados).length) {
      throw new HTTPException(403, { message: 'Seu perfil exige a verificação em duas etapas.' });
    }
    const r = new Reader(await c.req.json().catch(() => null));
    const codigo = r.text('codigo', 20);
    r.done();

    const db = c.env.DB;
    const row = await readWithAttempt(db, session);
    if (!row?.ativado_em || !(await matchCode(row, codigo, c.env.MFA_KEY))) return wrongCode(db, session);
    await db.batch([
      db.prepare('DELETE FROM mfa WHERE funcionario_id = ? AND org_id = ?').bind(session.id, session.org_id),
      historyIfChanged(db, session, 'mfa_desativar', now()),
      db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(attemptKey(session)),
    ]);
    return c.body(null, 204);
  });
