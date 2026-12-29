import { Reader, type Role } from '@qqerescala/regras';
import { type Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { attemptStatement, blockIfLimit, checkAttempt } from './attempts.ts';
import { historyStatement, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { rateLimit } from './rate-limit.ts';
import { hashPassword, newToken, sha256, verifyPassword } from './security.ts';
import { checkTurnstile } from './turnstile.ts';

const COOKIE = 'sessao';
export const DAYS_30 = 30 * 24 * 60 * 60;
const PENDING = 5 * 60;
/** Uma equipe inteira pode sair pelo mesmo IP. */
const MAX_IP_FAILURES = 50;
const DUMMY_HASH = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

export function setSessionCookie(c: Context<AppContext>, token: string, seconds = DAYS_30): void {
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: seconds });
}

type SessionRow = Omit<Session, 'trocar_senha' | 'token_hash' | 'delegados' | 'mfa_ativo' | 'mfa_pendente'> & {
  trocar_senha: number;
  mfa_ativo: number;
  mfa_pendente: number;
  fuso: string;
  delegacoes: string;
};

/** A data de hoje no fuso da organização. */
export const today = (timeZone: string): string => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

const sessionGuard = (allowPending: boolean) => createMiddleware<AppContext>(async (c, next) => {
  const token = getCookie(c, COOKIE);
  const hash = token ? await sha256(token) : '';
  // A delegação só vale enquanto o titular ainda gere o setor; quem já gere o setor não age como substituto.
  const row = await c.env.DB.prepare(
    `SELECT f.id, f.org_id, f.nome, f.matricula, f.perfil, f.trocar_senha, o.fuso, s.mfa_pendente,
       EXISTS (SELECT 1 FROM mfa m WHERE m.funcionario_id = f.id AND m.org_id = f.org_id AND m.ativado_em IS NOT NULL) AS mfa_ativo,
       (SELECT json_group_array(json_object('setor', ds.setor_id, 'titular', d.titular_id, 'inicio', d.inicio, 'fim', d.fim))
        FROM delegacoes d
        JOIN delegacao_setores ds ON ds.delegacao_id = d.id
        JOIN funcionarios t ON t.id = d.titular_id AND t.ativo = 1
        WHERE d.org_id = f.org_id AND d.substituto_id = f.id AND d.revogada_em IS NULL AND f.perfil <> 'admin'
          AND (t.perfil = 'admin' OR (t.perfil = 'gestor' AND EXISTS (SELECT 1 FROM gestores_setor g
                 WHERE g.org_id = f.org_id AND g.funcionario_id = t.id AND g.setor_id = ds.setor_id)))
          AND NOT (f.perfil = 'gestor' AND EXISTS (SELECT 1 FROM gestores_setor g
                 WHERE g.org_id = f.org_id AND g.funcionario_id = f.id AND g.setor_id = ds.setor_id))) AS delegacoes
     FROM sessoes s
     JOIN funcionarios f ON f.id = s.funcionario_id AND f.org_id = s.org_id
     JOIN organizacoes o ON o.id = f.org_id
     WHERE s.token_hash = ? AND s.expira_em > ? AND f.ativo = 1`,
  )
    .bind(hash, Date.now())
    .first<SessionRow>();
  if (!row) throw new HTTPException(401, { message: 'Entre para continuar.' });
  const { delegacoes, fuso, trocar_senha, mfa_ativo, mfa_pendente, ...user } = row;
  if (mfa_pendente && !allowPending) throw new HTTPException(401, { message: 'Entre para continuar.' });
  const date = today(fuso);
  const valid = (JSON.parse(delegacoes) as { setor: string; titular: string; inicio: string; fim: string }[]).filter(
    (d) => d.inicio <= date && date <= d.fim,
  );
  const delegados = Object.fromEntries(valid.map((d) => [d.setor, d.titular]));
  c.set('session', {
    ...user, trocar_senha: !!trocar_senha, mfa_ativo: !!mfa_ativo, mfa_pendente: !!mfa_pendente, token_hash: hash, delegados,
  });
  await next();
});

export const requireSession = sessionGuard(false);
/** Para quem ainda está com o código por informar: só `eu`, `logout` e a conferência. */
export const requireAnySession = sessionGuard(true);

const needsMfa = () => new HTTPException(403, { message: 'Ative a verificação em duas etapas para continuar.' });

/** Telas de escala: administrador, gestor ou quem está substituindo hoje. */
export const requireManager = createMiddleware<AppContext>(async (c, next) => {
  const session = c.get('session');
  if (session.trocar_senha) throw new HTTPException(403, { message: 'Troque a senha inicial para continuar.' });
  if (session.perfil === 'funcionario' && !Object.keys(session.delegados).length) {
    throw new HTTPException(403, { message: 'Você não tem permissão.' });
  }
  if (!session.mfa_ativo) throw needsMfa();
  await next();
});

/** Com senha por trocar, nenhuma rota com perfil é liberada. */
export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppContext>(async (c, next) => {
    const session = c.get('session');
    if (session.trocar_senha) throw new HTTPException(403, { message: 'Troque a senha inicial para continuar.' });
    if (!roles.includes(session.perfil)) throw new HTTPException(403, { message: 'Você não tem permissão.' });
    if (session.perfil !== 'funcionario' && !session.mfa_ativo) throw needsMfa();
    await next();
  });

export const auth = new Hono<AppContext>()
  .get('/configuracao', (c) =>
    c.json({ turnstile: c.env.TURNSTILE_SECRET ? (c.env.TURNSTILE_SITE_KEY ?? null) : null }),
  )
  .post('/login', rateLimit('LIMITE_LOGIN'), async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const r = new Reader(body);
    const matricula = r.text('matricula', 10).toUpperCase();
    const senha = r.text('senha', 128);
    r.done();
    const ip = c.req.header('CF-Connecting-IP') ?? 'local';
    await checkTurnstile(c.env, typeof body?.['turnstile'] === 'string' ? body['turnstile'] : '', ip);

    const db = c.env.DB;
    const userKey = `m:${matricula}`;
    const ipKey = `ip:${ip}`;
    const [byUser, byIp, found] = await db.batch([
      attemptStatement(db, userKey),
      attemptStatement(db, ipKey, { unless: userKey }),
      db
        .prepare(
          `SELECT f.id, f.org_id, f.senha_hash,
             EXISTS (SELECT 1 FROM mfa m WHERE m.funcionario_id = f.id AND m.org_id = f.org_id AND m.ativado_em IS NOT NULL) AS mfa
           FROM funcionarios f WHERE f.matricula = ? AND f.ativo = 1`,
        )
        .bind(matricula),
    ]);
    checkAttempt(byUser);
    checkAttempt(byIp, MAX_IP_FAILURES);
    const user = found.results[0] as { id: string; org_id: string; senha_hash: string; mfa: number } | undefined;
    // Calcula o hash mesmo sem usuário: o tempo de resposta não revela se a matrícula existe.
    const ok = await verifyPassword(senha, user?.senha_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      await db.batch([blockIfLimit(db, userKey), blockIfLimit(db, ipKey, MAX_IP_FAILURES)]);
      throw new HTTPException(401, { message: 'Matrícula ou senha incorretas.' });
    }

    const token = newToken();
    const stamp = now();
    const seconds = user.mfa ? PENDING : DAYS_30;
    await db.batch([
      db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(userKey),
      db.prepare('UPDATE tentativas_login SET falhas = falhas - 1 WHERE chave = ?').bind(ipKey),
      db.prepare('DELETE FROM sessoes WHERE funcionario_id = ? AND expira_em <= ?').bind(user.id, Date.now()),
      db
        .prepare(
          'INSERT INTO sessoes (token_hash, org_id, funcionario_id, expira_em, criado_em, atualizado_em, mfa_pendente) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(await sha256(token), user.org_id, user.id, Date.now() + seconds * 1000, stamp, stamp, user.mfa ? 1 : 0),
    ]);
    setSessionCookie(c, token, seconds);
    return user.mfa ? c.json({ mfa: true }) : c.body(null, 204);
  })
  .post('/logout', requireAnySession, async (c) => {
    await c.env.DB.prepare('DELETE FROM sessoes WHERE token_hash = ?').bind(c.get('session').token_hash).run();
    deleteCookie(c, COOKIE, { path: '/', secure: true });
    return c.body(null, 204);
  })
  .get('/eu', requireAnySession, (c) => {
    const { id, nome, matricula, perfil, trocar_senha, delegados, mfa_ativo, mfa_pendente } = c.get('session');
    const substitui = Object.keys(delegados).length > 0;
    const ativar_mfa = !mfa_ativo && (perfil !== 'funcionario' || substitui);
    return c.json({ id, nome, matricula, perfil, trocar_senha, substitui, mfa_ativo, ativar_mfa, mfa_pendente });
  })
  .post('/senha', requireSession, async (c) => {
    const session = c.get('session');
    const r = new Reader(await c.req.json().catch(() => null));
    const atual = r.text('atual', 128);
    const nova = r.text('nova', 128);
    if (nova.length < 8) r.fail('nova', 'Use pelo menos 8 caracteres.');
    if (nova === atual) r.fail('nova', 'A senha nova precisa ser diferente da atual.');
    r.done();

    const db = c.env.DB;
    const key = `m:${session.matricula}`;
    const [attempt, found] = await db.batch([
      attemptStatement(db, key),
      db.prepare('SELECT senha_hash, atualizado_em FROM funcionarios WHERE id = ? AND org_id = ?').bind(session.id, session.org_id),
    ]);
    checkAttempt(attempt);
    const user = found.results[0] as { senha_hash: string; atualizado_em: string } | undefined;
    if (!user || !(await verifyPassword(atual, user.senha_hash))) {
      await blockIfLimit(db, key).run();
      r.fail('atual', 'Senha atual incorreta.');
      r.done();
    }

    const stamp = now(user!.atualizado_em);
    await db.batch([
      db
        .prepare('UPDATE funcionarios SET senha_hash = ?, trocar_senha = 0, atualizado_em = ? WHERE id = ? AND org_id = ?')
        .bind(await hashPassword(nova), stamp, session.id, session.org_id),
      db.prepare('DELETE FROM sessoes WHERE funcionario_id = ? AND token_hash <> ?').bind(session.id, session.token_hash),
      db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(key),
      historyStatement(db, {
        table: 'funcionarios', id: session.id, session, action: 'senha', before: null, after: null, stamp,
      }),
    ]);
    return c.body(null, 204);
  });
