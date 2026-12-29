import { Reader, type Role } from '@qqerescala/regras';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { historyStatement, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { hashPassword, newToken, sha256, verifyPassword } from './security.ts';

const COOKIE = 'sessao';
const DAYS_30 = 30 * 24 * 60 * 60;
const WINDOW = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const DUMMY_HASH = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

interface Attempt {
  falhas: number;
  bloqueado_ate: number;
}

/**
 * Conta a tentativa antes de conferir a senha, para pedidos paralelos não furarem o limite.
 * Com `unless`, não conta se aquela outra chave já estiver bloqueada.
 */
function attemptStatement(db: D1Database, key: string, unless = ''): D1PreparedStatement {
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
    .bind(key, Date.now(), now(), WINDOW, unless, MAX_FAILURES);
}

function checkAttempt(result: D1Result<unknown> | undefined): void {
  const row = result?.results[0] as Attempt | undefined;
  if (row && (row.bloqueado_ate > Date.now() || row.falhas > MAX_FAILURES)) {
    throw new HTTPException(429, { message: 'Muitas tentativas. Aguarde 15 minutos.' });
  }
}

const blockIfLimit = (db: D1Database, key: string) =>
  db
    .prepare('UPDATE tentativas_login SET bloqueado_ate = ?2 WHERE chave = ?1 AND falhas >= ?3')
    .bind(key, Date.now() + WINDOW, MAX_FAILURES);

type SessionRow = Omit<Session, 'trocar_senha' | 'token_hash' | 'delegados'> & {
  trocar_senha: number;
  fuso: string;
  delegacoes: string;
};

/** A data de hoje no fuso da organização. */
export const today = (timeZone: string): string => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

export const requireSession = createMiddleware<AppContext>(async (c, next) => {
  const token = getCookie(c, COOKIE);
  const hash = token ? await sha256(token) : '';
  // A delegação só vale enquanto o titular ainda gere o setor; quem já gere o setor não age como substituto.
  const row = await c.env.DB.prepare(
    `SELECT f.id, f.org_id, f.nome, f.matricula, f.perfil, f.trocar_senha, o.fuso,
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
  const { delegacoes, fuso, trocar_senha, ...user } = row;
  const date = today(fuso);
  const valid = (JSON.parse(delegacoes) as { setor: string; titular: string; inicio: string; fim: string }[]).filter(
    (d) => d.inicio <= date && date <= d.fim,
  );
  const delegados = Object.fromEntries(valid.map((d) => [d.setor, d.titular]));
  c.set('session', { ...user, trocar_senha: !!trocar_senha, token_hash: hash, delegados });
  await next();
});

/** Telas de escala: administrador, gestor ou quem está substituindo hoje. */
export const requireManager = createMiddleware<AppContext>(async (c, next) => {
  const session = c.get('session');
  if (session.trocar_senha) throw new HTTPException(403, { message: 'Troque a senha inicial para continuar.' });
  if (session.perfil === 'funcionario' && !Object.keys(session.delegados).length) {
    throw new HTTPException(403, { message: 'Você não tem permissão.' });
  }
  await next();
});

/** Com senha por trocar, nenhuma rota com perfil é liberada. */
export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppContext>(async (c, next) => {
    const session = c.get('session');
    if (session.trocar_senha) throw new HTTPException(403, { message: 'Troque a senha inicial para continuar.' });
    if (!roles.includes(session.perfil)) throw new HTTPException(403, { message: 'Você não tem permissão.' });
    await next();
  });

export const auth = new Hono<AppContext>()
  .post('/login', async (c) => {
    const r = new Reader(await c.req.json().catch(() => null));
    const matricula = r.text('matricula', 10).toUpperCase();
    const senha = r.text('senha', 128);
    r.done();

    const db = c.env.DB;
    const userKey = `m:${matricula}`;
    const ipKey = `ip:${c.req.header('CF-Connecting-IP') ?? 'local'}`;
    const [byUser, byIp, found] = await db.batch([
      attemptStatement(db, userKey),
      attemptStatement(db, ipKey, userKey),
      db.prepare('SELECT id, org_id, senha_hash FROM funcionarios WHERE matricula = ? AND ativo = 1').bind(matricula),
    ]);
    checkAttempt(byUser);
    checkAttempt(byIp);
    const user = found.results[0] as { id: string; org_id: string; senha_hash: string } | undefined;
    // Calcula o hash mesmo sem usuário: o tempo de resposta não revela se a matrícula existe.
    const ok = await verifyPassword(senha, user?.senha_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      await db.batch([blockIfLimit(db, userKey), blockIfLimit(db, ipKey)]);
      throw new HTTPException(401, { message: 'Matrícula ou senha incorretas.' });
    }

    const token = newToken();
    const stamp = now();
    await db.batch([
      db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(userKey),
      db.prepare('UPDATE tentativas_login SET falhas = falhas - 1 WHERE chave = ?').bind(ipKey),
      db.prepare('DELETE FROM sessoes WHERE funcionario_id = ? AND expira_em <= ?').bind(user.id, Date.now()),
      db
        .prepare(
          'INSERT INTO sessoes (token_hash, org_id, funcionario_id, expira_em, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(await sha256(token), user.org_id, user.id, Date.now() + DAYS_30 * 1000, stamp, stamp),
    ]);
    setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: DAYS_30 });
    return c.body(null, 204);
  })
  .post('/logout', requireSession, async (c) => {
    await c.env.DB.prepare('DELETE FROM sessoes WHERE token_hash = ?').bind(c.get('session').token_hash).run();
    deleteCookie(c, COOKIE, { path: '/', secure: true });
    return c.body(null, 204);
  })
  .get('/eu', requireSession, (c) => {
    const { id, nome, matricula, perfil, trocar_senha, delegados } = c.get('session');
    return c.json({ id, nome, matricula, perfil, trocar_senha, substitui: Object.keys(delegados).length > 0 });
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
