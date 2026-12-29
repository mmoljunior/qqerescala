# Segurança antes da homologação: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** exigir MFA da gestão, proteger o login contra robôs e abuso e fechar a higiene do repositório e do build.

**Architecture:** o MFA reaproveita a sessão no D1, com uma marca de sessão pendente; a obrigatoriedade fica nos guardas de `auth.ts`. O Turnstile e o limitador dos Workers são middlewares isolados, desligados ou substituíveis nos testes. A higiene são arquivos de configuração, um script de conferência do build e um teste que percorre as rotas.

**Tech Stack:** Cloudflare Worker (Hono), D1, Web Crypto, Angular 21, vitest, `qrcode-generator` 2.x (só no front).

**Spec:** [2026-12-29-seguranca-pre-homologacao-design.md](../specs/2026-12-29-seguranca-pre-homologacao-design.md)

## Global Constraints

- Nenhuma dependência nova no Worker. No front, só `qrcode-generator`, importada apenas pela tela de ativação.
- TypeScript estrito, sem `any`. Textos em pt-BR, identificadores em inglês (rotas e colunas seguem o padrão pt-BR já existente).
- Toda consulta e escrita filtra por `org_id` (exceto `tentativas_login`, que é anterior à organização).
- No máximo 3 idas ao D1 por requisição, sessão incluída, conferidas em `apps/api/test/consultas.test.ts`.
- Angular: `OnPush`, signals, `@if`/`@for`, `<button>`/`<a>` reais, alvo de toque ≥ 44px, variáveis CSS, sem emoji.
- Um commit por tarefa, cada um com a sua linha no `CHANGELOG.md` (seção **Não lançado**), terminando com `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`.
- Antes de cada commit: `npm test` e `npm run typecheck` na raiz. Nas tarefas com front, também `npm run build`.
- Não instalar o `gitleaks` nem rodar `npm audit` no registro público sem aval do usuário.

---

### Task 1: TOTP, cifra do segredo e códigos de reserva

**Files:**
- Create: `apps/api/src/totp.ts`
- Test: `apps/api/test/totp.test.ts`

**Interfaces:**
- Consumes: `randomInt` de `apps/api/src/security.ts`.
- Produces: `base32Encode(bytes)`, `totpStep(time?)`, `totpCode(secret, step, digits?)`, `matchStep(secret, code, time?): Promise<number | null>`, `newSecret()`, `otpauthUri(secret, matricula)`, `encryptSecret(secret, key)`, `decryptSecret(stored, key)`, `newBackupCodes(): string[]`, `normalizeCode(code)`.

- [ ] **Step 1: escrever o teste** em `apps/api/test/totp.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import {
  base32Encode, decryptSecret, encryptSecret, matchStep, newBackupCodes, newSecret, normalizeCode, totpCode, totpStep,
} from '../src/totp.ts';

// Segredo dos vetores SHA-1 da RFC 6238.
const SECRET = base32Encode(new TextEncoder().encode('12345678901234567890'));
const KEY = btoa('0123456789abcdef0123456789abcdef');

describe('TOTP', () => {
  it('confere com os vetores da RFC 6238', async () => {
    const vectors = [
      [59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'],
      [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130'],
    ] as const;
    for (const [seconds, code] of vectors) {
      expect(await totpCode(SECRET, totpStep(seconds * 1000), 8)).toBe(code);
    }
  });

  it('aceita um passo antes e um depois, e nada além', async () => {
    const time = 1_700_000_000_000;
    const step = totpStep(time);
    for (const offset of [-1, 0, 1]) {
      expect(await matchStep(SECRET, await totpCode(SECRET, step + offset), time)).toBe(step + offset);
    }
    expect(await matchStep(SECRET, await totpCode(SECRET, step + 2), time)).toBeNull();
    expect(await matchStep(SECRET, 'abc', time)).toBeNull();
  });

  it('cifra o segredo e devolve o mesmo texto', async () => {
    const secret = newSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const stored = await encryptSecret(secret, KEY);
    expect(stored).not.toContain(secret);
    expect(await decryptSecret(stored, KEY)).toBe(secret);
    await expect(decryptSecret(stored, btoa('x'.repeat(32)))).rejects.toThrow();
  });

  it('gera 8 códigos de reserva distintos e ignora espaço, hífen e caixa', () => {
    const codes = newBackupCodes();
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(normalizeCode(' ABcde-fghjk ')).toBe('abcdefghjk');
  });
});
```

- [ ] **Step 2: ver falhar** com `npm test -w apps/api -- totp`. Esperado: FAIL, `../src/totp.ts` não existe.

- [ ] **Step 3: implementar** `apps/api/src/totp.ts`

```ts
import { randomInt } from './security.ts';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.floor((text.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const char of text) {
    value = ((value << 5) | BASE32.indexOf(char)) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      out[at++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return out;
}

export const totpStep = (time = Date.now()): number => Math.floor(time / 30_000);

export async function totpCode(secret: string, step: number, digits = 6): Promise<string> {
  const counter = new ArrayBuffer(8);
  new DataView(counter).setBigUint64(0, BigInt(step));
  const key = await crypto.subtle.importKey('raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
  const offset = mac[mac.length - 1] & 0xf;
  const number = new DataView(mac.buffer).getUint32(offset) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, '0');
}

/** O passo em que o código vale (atual, anterior ou seguinte), ou `null`. */
export async function matchStep(secret: string, code: string, time = Date.now()): Promise<number | null> {
  const current = totpStep(time);
  for (const step of [current - 1, current, current + 1]) {
    if ((await totpCode(secret, step)) === code) return step;
  }
  return null;
}

export const newSecret = (): string => base32Encode(crypto.getRandomValues(new Uint8Array(20)));

export const otpauthUri = (secret: string, matricula: string): string =>
  `otpauth://totp/qqerescala:${matricula}?secret=${secret}&issuer=qqerescala&digits=6&period=30`;

/** `key` é a `MFA_KEY`: 32 bytes em base64. Sem ela, falha em vez de gravar sem cifra. */
async function aesKey(key: string): Promise<CryptoKey> {
  const raw = fromBase64(key);
  if (raw.length !== 32) throw new Error('MFA_KEY precisa ter 32 bytes em base64.');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(secret: string, key: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key), new TextEncoder().encode(secret));
  return `${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

export async function decryptSecret(stored: string, key: string): Promise<string> {
  const [iv, data] = stored.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, await aesKey(key), fromBase64(data));
  return new TextDecoder().decode(plain);
}

const block = () => Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

export const newBackupCodes = (): string[] => Array.from({ length: 8 }, () => `${block()}-${block()}`);

export const normalizeCode = (code: string): string => code.toLowerCase().replace(/[\s-]/g, '');
```

- [ ] **Step 4: ver passar** com `npm test -w apps/api -- totp` e `npm run typecheck`. Esperado: 4 testes PASS, sem erro de tipo.

- [ ] **Step 5: commit.** No `CHANGELOG.md`, em Adicionado: `- Cálculo do código do autenticador (TOTP), cifra do segredo e códigos de reserva.`

```bash
git add apps/api/src/totp.ts apps/api/test/totp.test.ts CHANGELOG.md
git commit -m "feat: calcula o código do autenticador e cifra o segredo"
```

---

### Task 2: sessão pendente e conferência do código no login

**Files:**
- Create: `packages/db/migrations/0006_mfa.sql`, `apps/api/src/attempts.ts`, `apps/api/src/mfa.ts`, `apps/api/test/mfa.test.ts`
- Modify: `apps/api/src/auth.ts`, `apps/api/src/env.ts`, `apps/api/src/index.ts`, `packages/regras/src/tipos.ts:13-21`, `apps/api/vitest.config.ts`, `apps/api/test/env.d.ts`, `apps/api/test/helpers.ts`, `apps/api/test/consultas.test.ts`

**Interfaces:**
- Consumes: tudo de `totp.ts` (Task 1).
- Produces:
  - `attempts.ts`: `attemptStatement(db, key, options?: { max?: number; unless?: string; unlessMax?: number })`, `checkAttempt(result, max?)`, `blockIfLimit(db, key, max?)`.
  - `auth.ts`: `requireSession`, `requireAnySession`, `setSessionCookie(c, token, seconds)`, `DAYS_30`.
  - `mfa.ts`: `export const mfa = new Hono<AppContext>()`, montado em `/api/auth/mfa`.
  - Teste: `MFA_SECRET`, `enableMfa(org, id)`, `seedUser(org, perfil, trocar?, mfa?)`.

- [ ] **Step 1: migration** `packages/db/migrations/0006_mfa.sql`

```sql
CREATE TABLE mfa (
  funcionario_id TEXT PRIMARY KEY REFERENCES funcionarios(id),
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  segredo TEXT NOT NULL,
  ativado_em TEXT,
  ultimo_passo INTEGER NOT NULL DEFAULT 0,
  codigos TEXT NOT NULL DEFAULT '[]',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

ALTER TABLE sessoes ADD COLUMN mfa_pendente INTEGER NOT NULL DEFAULT 0;
```

- [ ] **Step 2: chave nos testes.** Em `apps/api/vitest.config.ts`:

```ts
miniflare: { bindings: { TEST_MIGRATIONS: migrations, MFA_KEY: btoa('0123456789abcdef0123456789abcdef') } },
```

Em `apps/api/test/env.d.ts`, acrescentar `MFA_KEY: string;`.

- [ ] **Step 3: helpers.** Em `apps/api/test/helpers.ts`, importar `sha256` (junto de `hashPassword`) e `encryptSecret`, e acrescentar:

```ts
import { encryptSecret } from '../src/totp.ts';

export const MFA_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

export async function enableMfa(org: string, id: string): Promise<void> {
  const stamp = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO mfa (funcionario_id, org_id, segredo, ativado_em, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(id, org, await encryptSecret(MFA_SECRET, env.MFA_KEY), stamp, stamp, stamp)
    .run();
}
```

A gestão nasce com MFA nos testes. Mudar a assinatura e o fim de `seedUser`, e trocar `login`:

```ts
export async function seedUser(org: string, perfil: Perfil, trocar = false, mfa = perfil !== 'funcionario') {
  // ...inserção como hoje...
  if (mfa) await enableMfa(org, id);
  return { id, matricula };
}

/** Entra e, se a conta tiver MFA, promove a sessão direto no banco (a conferência do código é testada em mfa.test.ts). */
export async function login(matricula: string, ip: string, senha = PASSWORD): Promise<string> {
  const res = await call('/auth/login', { method: 'POST', body: { matricula, senha }, ip });
  if (res.status !== 204 && res.status !== 200) throw new Error(`login ${res.status}`);
  const cookie = res.headers.get('set-cookie')!.split(';')[0];
  if (res.status === 200) {
    await env.DB.prepare('UPDATE sessoes SET mfa_pendente = 0, expira_em = ? WHERE token_hash = ?')
      .bind(Date.now() + 86_400_000, await sha256(cookie.slice(cookie.indexOf('=') + 1)))
      .run();
  }
  return cookie;
}
```

- [ ] **Step 4: teste que falha**, `apps/api/test/mfa.test.ts`

```ts
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../src/security.ts';
import { normalizeCode, totpCode, totpStep } from '../src/totp.ts';
import { MFA_SECRET, PASSWORD, call, json, seedOrg, seedUser } from './helpers.ts';

async function pending() {
  const { org, ip } = await seedOrg();
  const user = await seedUser(org, 'admin');
  const enter = async () => {
    const res = await call('/auth/login', { method: 'POST', body: { matricula: user.matricula, senha: PASSWORD }, ip });
    return { res, cookie: res.headers.get('set-cookie')!.split(';')[0] };
  };
  const first = await enter();
  const verify = (codigo: string, cookie = first.cookie) =>
    call('/auth/mfa/verificar', { method: 'POST', cookie, body: { codigo }, ip });
  return { org, ip, user, enter, verify, ...first };
}

const code = () => totpCode(MFA_SECRET, totpStep());

describe('login com MFA', () => {
  it('a sessão pendente só serve para informar o código', async () => {
    const t = await pending();
    expect(t.res.status).toBe(200);
    expect(await json(t.res)).toEqual({ mfa: true });
    expect(t.res.headers.get('set-cookie')).toContain('Max-Age=300');
    expect(await json(await call('/auth/eu', { cookie: t.cookie }))).toMatchObject({ mfa_pendente: true });
    for (const path of ['/minha-escala', '/funcionarios', '/setores']) {
      expect((await call(path, { cookie: t.cookie })).status).toBe(401);
    }
  });

  it('o código certo troca a sessão; o mesmo código não vale de novo', async () => {
    const t = await pending();
    const current = await code();
    const res = await t.verify(current);
    expect(res.status).toBe(204);
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    expect((await call('/funcionarios', { cookie })).status).toBe(200);
    expect((await call('/auth/eu', { cookie: t.cookie })).status).toBe(401);
    const second = await t.enter();
    expect((await t.verify(current, second.cookie)).status).toBe(400);
  });

  it('bloqueia após 5 códigos errados', async () => {
    const t = await pending();
    for (let i = 0; i < 5; i++) expect((await t.verify('000000x')).status).toBe(400);
    expect((await t.verify(await code())).status).toBe(429);
  });

  it('o código de reserva vale uma vez e fica no histórico', async () => {
    const t = await pending();
    const backup = 'abcde-fghjk';
    await env.DB.prepare('UPDATE mfa SET codigos = ? WHERE funcionario_id = ?')
      .bind(JSON.stringify([await sha256(normalizeCode(backup))]), t.user.id)
      .run();
    expect((await t.verify(backup)).status).toBe(204);
    const second = await t.enter();
    expect((await t.verify(backup, second.cookie)).status).toBe(400);
    const row = await env.DB.prepare(`SELECT antes, depois FROM historico WHERE org_id = ? AND acao = 'mfa_codigo'`)
      .bind(t.org)
      .first();
    expect(row).toEqual({ antes: null, depois: null });
  });
});
```

- [ ] **Step 5: ver falhar** com `npm test -w apps/api -- mfa`. Esperado: FAIL (login responde 204 e `/auth/mfa/verificar` responde 404).

- [ ] **Step 6: mover o limite de tentativas** para `apps/api/src/attempts.ts`, parametrizando o máximo, e apagar o trecho correspondente de `auth.ts`

```ts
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
```

Em `auth.ts`, a chamada do IP passa a ser `attemptStatement(db, ipKey, { unless: userKey })`.

- [ ] **Step 7: tipos.** Em `packages/regras/src/tipos.ts`, dentro de `Me`:

```ts
  mfa_ativo?: boolean;
  /** Perfil ou delegação exige MFA e ele ainda não foi ativado. */
  ativar_mfa?: boolean;
  /** Entrou com a senha e falta o código. */
  mfa_pendente?: boolean;
```

Em `apps/api/src/env.ts`:

```ts
export interface Env {
  DB: D1Database;
  MFA_KEY: string;
}

export interface Session extends Me {
  org_id: string;
  token_hash: string;
  mfa_ativo: boolean;
  mfa_pendente: boolean;
  /** Setores recebidos por delegação que vale hoje, cada um com o titular. */
  delegados: Record<string, string>;
}
```

- [ ] **Step 8: sessão pendente em `auth.ts`.** Exportar o cookie:

```ts
export const DAYS_30 = 30 * 24 * 60 * 60;
const PENDING = 5 * 60;

export function setSessionCookie(c: Context<AppContext>, token: string, seconds = DAYS_30): void {
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: seconds });
}
```

(`import type { Context } from 'hono';`)

Na consulta da sessão, acrescentar às colunas:

```sql
s.mfa_pendente,
EXISTS (SELECT 1 FROM mfa m WHERE m.funcionario_id = f.id AND m.org_id = f.org_id AND m.ativado_em IS NOT NULL) AS mfa_ativo,
```

`SessionRow` passa a omitir também `mfa_ativo` e `mfa_pendente` de `Session`, declarando os dois como `number`. O middleware vira uma fábrica:

```ts
const sessionGuard = (allowPending: boolean) =>
  createMiddleware<AppContext>(async (c, next) => {
    // ...consulta como hoje...
    const { delegacoes, fuso, trocar_senha, mfa_ativo, mfa_pendente, ...user } = row;
    if (mfa_pendente && !allowPending) throw new HTTPException(401, { message: 'Entre para continuar.' });
    // ...delegados como hoje...
    c.set('session', {
      ...user, trocar_senha: !!trocar_senha, mfa_ativo: !!mfa_ativo, mfa_pendente: !!mfa_pendente, token_hash: hash, delegados,
    });
    await next();
  });

export const requireSession = sessionGuard(false);
/** Para quem ainda está com o código por informar: só `eu`, `logout` e a conferência. */
export const requireAnySession = sessionGuard(true);
```

`/logout` e `/eu` passam a usar `requireAnySession`, e `/eu` devolve:

```ts
.get('/eu', requireAnySession, (c) => {
  const { id, nome, matricula, perfil, trocar_senha, delegados, mfa_ativo, mfa_pendente } = c.get('session');
  const substitui = Object.keys(delegados).length > 0;
  const ativar_mfa = !mfa_ativo && (perfil !== 'funcionario' || substitui);
  return c.json({ id, nome, matricula, perfil, trocar_senha, substitui, mfa_ativo, ativar_mfa, mfa_pendente });
})
```

No `/login`, a leitura da pessoa passa a ser:

```ts
db
  .prepare(
    `SELECT f.id, f.org_id, f.senha_hash,
       EXISTS (SELECT 1 FROM mfa m WHERE m.funcionario_id = f.id AND m.org_id = f.org_id AND m.ativado_em IS NOT NULL) AS mfa
     FROM funcionarios f WHERE f.matricula = ? AND f.ativo = 1`,
  )
  .bind(matricula),
```

e o fim da rota:

```ts
const seconds = user.mfa ? PENDING : DAYS_30;
// ...no batch, o INSERT da sessão ganha a coluna mfa_pendente:
db
  .prepare(
    'INSERT INTO sessoes (token_hash, org_id, funcionario_id, expira_em, criado_em, atualizado_em, mfa_pendente) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
  .bind(await sha256(token), user.org_id, user.id, Date.now() + seconds * 1000, stamp, stamp, user.mfa ? 1 : 0),
// ...
setSessionCookie(c, token, seconds);
return user.mfa ? c.json({ mfa: true }) : c.body(null, 204);
```

(o tipo de `user` ganha `mfa: number`)

- [ ] **Step 9: a rota de conferência**, `apps/api/src/mfa.ts`

```ts
import { Reader } from '@qqerescala/regras';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { attemptStatement, blockIfLimit, checkAttempt } from './attempts.ts';
import { DAYS_30, requireAnySession, setSessionCookie } from './auth.ts';
import { now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { newToken, sha256 } from './security.ts';
import { decryptSecret, matchStep, normalizeCode } from './totp.ts';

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

export const mfa = new Hono<AppContext>().post('/verificar', requireAnySession, async (c) => {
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
});
```

`historyIfChanged` vem logo depois do `INSERT` da sessão: `changes()` ali vale o resultado desse `INSERT`, que só acontece quando o código foi gasto.

Em `apps/api/src/index.ts`: `import { mfa } from './mfa.ts';` e `app.route('/auth/mfa', mfa);` logo depois de `app.route('/auth', auth);`.

- [ ] **Step 10: medir as idas ao D1.** Em `apps/api/test/consultas.test.ts`, substituir o teste do login (importar `MFA_SECRET` dos helpers e `totpCode, totpStep` de `../src/totp.ts`):

```ts
  it('login: 2 (tentativas com o usuário, depois a sessão); código do MFA: 3', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'admin');
    const ok = await measure('POST', '/auth/login', { body: { matricula: user.matricula, senha: PASSWORD }, ip });
    expect([ok.status, ok.trips]).toEqual([200, 2]);
    const codigo = await totpCode(MFA_SECRET, totpStep());
    const verified = await measure('POST', '/auth/mfa/verificar', { cookie: ok.cookie, body: { codigo }, ip });
    expect([verified.status, verified.trips]).toEqual([204, 3]);
    const wrong = await measure('POST', '/auth/login', { body: { matricula: user.matricula, senha: 'x' }, ip });
    expect([wrong.status, wrong.trips]).toEqual([401, 2]);
  });
```

- [ ] **Step 11: ver passar** com `npm test` e `npm run typecheck`. Esperado: tudo PASS.

- [ ] **Step 12: chave local.** Se a raiz não tiver `.dev.vars` com `MFA_KEY`, acrescentar a linha (o arquivo é ignorado pelo Git):

```bash
node -e "console.log('MFA_KEY=' + require('crypto').randomBytes(32).toString('base64'))" >> .dev.vars
```

- [ ] **Step 13: commit.** `CHANGELOG.md`, em Adicionado: `- Login com código do autenticador para quem tem MFA ativo, com código de reserva de uso único.`

```bash
git add packages/db/migrations/0006_mfa.sql apps/api packages/regras/src/tipos.ts CHANGELOG.md
git commit -m "feat: pede o código do autenticador no login"
```

---

### Task 3: ativar, desativar, zerar e obrigar a gestão

**Files:**
- Modify: `apps/api/src/mfa.ts`, `apps/api/src/auth.ts` (`requireManager`, `requireRole`), `apps/api/src/funcionarios.ts` (rota `/:id/mfa/zerar`), `apps/api/test/delegacao.test.ts:8-13`, `apps/api/test/consultas.test.ts`, `package.json`
- Create: `packages/db/scripts/zerar-mfa.ts`
- Test: `apps/api/test/mfa.test.ts`

**Interfaces:**
- Consumes: `mfa`, `readWithAttempt`, `matchCode`, `wrongCode`, `spend`, `historyIfChanged`, `attemptKey` (Task 2); `newSecret`, `otpauthUri`, `encryptSecret`, `newBackupCodes` (Task 1).
- Produces:
  - `POST /api/auth/mfa/iniciar` → `200 { chave: string, uri: string }`
  - `POST /api/auth/mfa/ativar {codigo}` → `200 { codigos: string[] }`
  - `POST /api/auth/mfa/desativar {codigo}` → `204`
  - `POST /api/funcionarios/:id/mfa/zerar` → `204`
  - `npm run zerar-mfa -- MATRICULA [--remote]`

- [ ] **Step 1: testes que falham.** Acrescentar a `apps/api/test/mfa.test.ts` (importar `decryptSecret` de `../src/totp.ts` e `login, seedSession` dos helpers):

```ts
async function without(perfil: 'admin' | 'gestor' | 'funcionario') {
  const { org, ip } = await seedOrg();
  const user = await seedUser(org, perfil, false, false);
  const cookie = await login(user.matricula, ip);
  const post = (path: string, body: object = {}, as = cookie) =>
    call(`/auth/mfa/${path}`, { method: 'POST', cookie: as, body });
  return { org, ip, user, cookie, post };
}

async function activate(t: Awaited<ReturnType<typeof without>>) {
  const started = await json<{ chave: string; uri: string }>(await t.post('iniciar'));
  const res = await t.post('ativar', { codigo: await totpCode(started.chave, totpStep()) });
  return { ...started, res };
}

describe('ativação', () => {
  it('gestão sem MFA não passa de nenhuma rota com perfil', async () => {
    for (const perfil of ['admin', 'gestor'] as const) {
      const t = await without(perfil);
      expect(await json(await call('/auth/eu', { cookie: t.cookie }))).toMatchObject({ ativar_mfa: true });
      for (const path of ['/minha-escala', '/funcionarios', '/setores', '/escalas/2027-01']) {
        expect([path, (await call(path, { cookie: t.cookie })).status]).toEqual([path, 403]);
      }
    }
  });

  it('funcionário não é obrigado', async () => {
    const t = await without('funcionario');
    expect(await json(await call('/auth/eu', { cookie: t.cookie }))).toMatchObject({ ativar_mfa: false });
    expect((await call('/minha-escala', { cookie: t.cookie })).status).toBe(200);
  });

  it('ativa, libera o app, encerra as outras sessões e não guarda o segredo às claras', async () => {
    const t = await without('admin');
    const other = await login(t.user.matricula, t.ip);
    const done = await activate(t);
    expect(done.res.status).toBe(200);
    expect((await json<{ codigos: string[] }>(done.res)).codigos).toHaveLength(8);
    expect(done.uri).toContain(`secret=${done.chave}`);
    expect((await call('/funcionarios', { cookie: t.cookie })).status).toBe(200);
    expect((await call('/auth/eu', { cookie: other })).status).toBe(401);
    const row = await env.DB.prepare('SELECT segredo, codigos FROM mfa WHERE funcionario_id = ?').bind(t.user.id).first();
    expect(String(row?.['segredo'])).not.toContain(done.chave);
    expect((await t.post('iniciar')).status).toBe(409);
  });

  it('exige a senha inicial trocada antes', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'gestor', true, false);
    const cookie = await login(user.matricula, ip);
    expect((await call('/auth/mfa/iniciar', { method: 'POST', cookie, body: {} })).status).toBe(403);
  });

  it('só quem não é obrigado desativa, com um código válido', async () => {
    const employee = await without('funcionario');
    const done = await activate(employee);
    const [backup] = (await json<{ codigos: string[] }>(done.res)).codigos;
    expect((await employee.post('desativar', { codigo: '000000' })).status).toBe(400);
    expect((await employee.post('desativar', { codigo: backup })).status).toBe(204);
    expect(await env.DB.prepare('SELECT 1 FROM mfa WHERE funcionario_id = ?').bind(employee.user.id).first()).toBeNull();

    const admin = await without('admin');
    const [code] = (await json<{ codigos: string[] }>((await activate(admin)).res)).codigos;
    expect((await admin.post('desativar', { codigo: code })).status).toBe(403);
  });
});

describe('zerar pelo administrador', () => {
  it('apaga o MFA e as sessões da pessoa, nunca o próprio nem o de outra organização', async () => {
    const admin = await seedSession('admin');
    const target = await seedUser(admin.org, 'gestor');
    const targetCookie = await login(target.matricula, admin.ip);
    const reset = (id: string, cookie = admin.cookie) =>
      call(`/funcionarios/${id}/mfa/zerar`, { method: 'POST', cookie, body: {} });
    expect((await reset(admin.user.id)).status).toBe(400);
    expect((await reset(target.id, (await seedSession('admin')).cookie)).status).toBe(404);
    expect((await reset(target.id)).status).toBe(204);
    expect((await call('/auth/eu', { cookie: targetCookie })).status).toBe(401);
    expect(await env.DB.prepare('SELECT 1 FROM mfa WHERE funcionario_id = ?').bind(target.id).first()).toBeNull();
  });
});
```

Em `apps/api/test/delegacao.test.ts`, importar `enableMfa` e, em `setup`, depois de `const substitute = …`:

```ts
  await enableMfa(s.org, stand.id);
```

e acrescentar o teste:

```ts
  it('o substituto sem MFA não entra na gestão, mas continua vendo a própria escala', async () => {
    const s = await setup();
    await s.delegate();
    await env.DB.prepare('DELETE FROM mfa WHERE funcionario_id = ?').bind(s.stand.id).run();
    expect((await s.month()).status).toBe(403);
    expect((await call('/minha-escala', { cookie: s.substitute })).status).toBe(200);
    expect(await json(await call('/auth/eu', { cookie: s.substitute }))).toMatchObject({ ativar_mfa: true });
  });
```

- [ ] **Step 2: ver falhar** com `npm test -w apps/api -- mfa delegacao`. Esperado: FAIL (rotas 404; gestão sem MFA recebe 200).

- [ ] **Step 3: obrigatoriedade em `auth.ts`**

```ts
const needsMfa = () => new HTTPException(403, { message: 'Ative a verificação em duas etapas para continuar.' });
```

Em `requireManager`, depois da conferência de permissão: `if (!session.mfa_ativo) throw needsMfa();`.
Em `requireRole`, depois da conferência do perfil: `if (session.perfil !== 'funcionario' && !session.mfa_ativo) throw needsMfa();`.

- [ ] **Step 4: rotas em `mfa.ts`.** Importar `requireSession`, `encryptSecret, newBackupCodes, newSecret, otpauthUri` e encadear depois de `/verificar`:

```ts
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
```

- [ ] **Step 5: zerar em `funcionarios.ts`**, depois da rota `/:id/senha` (importar `HTTPException` de `hono/http-exception`)

```ts
funcionarios.post('/:id/mfa/zerar', requireRole('admin'), async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  if (id === session.id) throw new HTTPException(400, { message: 'Peça a outro administrador ou use um código de reserva.' });
  const [person] = await read(db, session, id);
  if (!person) throw notFound();
  const stamp = now();
  await db.batch([
    db.prepare('DELETE FROM mfa WHERE funcionario_id = ? AND org_id = ?').bind(id, session.org_id),
    db.prepare('DELETE FROM sessoes WHERE funcionario_id = ? AND org_id = ?').bind(id, session.org_id),
    db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(`mfa:${id}`),
    db
      .prepare(
        `INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, criado_em, atualizado_em)
         VALUES (?, ?, ?, 'funcionarios', ?, 'mfa_zerar', ?, ?)`,
      )
      .bind(newId(), session.org_id, session.id, id, stamp, stamp),
  ]);
  return c.body(null, 204);
});
```

- [ ] **Step 6: script de terminal**, `packages/db/scripts/zerar-mfa.ts`

```ts
// Zera o MFA de uma pessoa, para o administrador único sem celular e sem códigos.
// Uso, na raiz: npm run zerar-mfa -- MATRICULA [--remote]
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const target = args.includes('--remote') ? '--remote' : '--local';
const matricula = args.find((a) => !a.startsWith('--'))?.trim().toUpperCase() ?? '';
// Só letras e números entram no texto do SQL.
if (!/^[A-Z0-9]{3,10}$/.test(matricula)) throw new Error('Informe a matrícula: npm run zerar-mfa -- AS482');

const person = `(SELECT id FROM funcionarios WHERE matricula = '${matricula}')`;
const sql = `
INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, criado_em, atualizado_em)
  SELECT lower(hex(randomblob(16))), org_id, 'terminal', 'funcionarios', id, 'mfa_zerar',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM funcionarios WHERE matricula = '${matricula}';
DELETE FROM mfa WHERE funcionario_id = ${person};
DELETE FROM sessoes WHERE funcionario_id = ${person};
`;

const root = fileURLToPath(new URL('../../..', import.meta.url));
execFileSync(
  process.execPath,
  [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', 'DB', target, '--yes', '--command', sql],
  { cwd: root, stdio: 'inherit' },
);
```

Em `package.json` (raiz), depois de `criar-admin`: `"zerar-mfa": "node packages/db/scripts/zerar-mfa.ts",`

- [ ] **Step 7: idas ao D1.** Acrescentar a `consultas.test.ts`:

```ts
  it('MFA: iniciar em 2; ativar, desativar e zerar em 3', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'funcionario');
    const cookie = await login(user.matricula, ip);
    const started = await measure('POST', '/auth/mfa/iniciar', { cookie, body: {} });
    expect([started.status, started.trips]).toEqual([200, 2]);
    const codigo = await totpCode(String(started.data['chave']), totpStep());
    const activated = await measure('POST', '/auth/mfa/ativar', { cookie, body: { codigo } });
    expect([activated.status, activated.trips]).toEqual([200, 3]);
    const [backup] = activated.data['codigos'] as string[];
    const disabled = await measure('POST', '/auth/mfa/desativar', { cookie, body: { codigo: backup } });
    expect([disabled.status, disabled.trips]).toEqual([204, 3]);

    const admin = await seedSession('admin');
    const target = await seedUser(admin.org, 'gestor');
    const reset = await measure('POST', `/funcionarios/${target.id}/mfa/zerar`, { cookie: admin.cookie, body: {} });
    expect([reset.status, reset.trips]).toEqual([204, 3]);
  });
```

(importar `login` dos helpers)

- [ ] **Step 8: ver passar** com `npm test` e `npm run typecheck`. Se algum teste antigo cair em 403 por uma conta de gestão criada sem passar por `seedUser`, chamar `enableMfa(org, id)` nesse teste.

- [ ] **Step 9: commit.** `CHANGELOG.md`, em Adicionado: `- Ativação do MFA, obrigatória para administrador, gestor e substituto; o administrador zera o de outra pessoa, e há o comando zerar-mfa.`

```bash
git add apps/api packages/db/scripts/zerar-mfa.ts package.json CHANGELOG.md
git commit -m "feat: exige a verificação em duas etapas da gestão"
```

---

### Task 4: telas do MFA

**Files:**
- Create: `apps/web/src/app/pages/code.ts`, `apps/web/src/app/pages/two-step.ts`
- Modify: `apps/web/src/app/core/guard.ts`, `apps/web/src/app/core/guard.spec.ts`, `apps/web/src/app/core/session.ts`, `apps/web/src/app/app.routes.ts`, `apps/web/src/app/pages/password.ts`, `apps/web/src/app/registry/registry-page.ts`, `apps/web/src/app/registry/registry-page.html`, `apps/web/src/styles.css`, `apps/web/package.json`

**Interfaces:**
- Consumes: as rotas das Tasks 2 e 3 e os campos `mfa_pendente`, `mfa_ativo`, `ativar_mfa` de `Me`.
- Produces: rotas `/codigo` e `/verificacao`; `Session.refresh(): Promise<void>`.

- [ ] **Step 1: testes do guard**, acrescentar a `guard.spec.ts`

```ts
  it('prende no código enquanto a sessão está pendente', () => {
    expect(redirectFor(me({ mfa_pendente: true }), '')).toBe('/codigo');
    expect(redirectFor(me({ mfa_pendente: true }), 'codigo')).toBeNull();
    expect(redirectFor(me(), 'codigo')).toBe('/');
  });
  it('leva a gestão sem MFA à ativação, depois da troca de senha', () => {
    const manager = me({ perfil: 'gestor', ativar_mfa: true });
    expect(redirectFor(manager, '')).toBe('/verificacao');
    expect(redirectFor(manager, 'verificacao')).toBeNull();
    expect(redirectFor(manager, 'senha')).toBeNull();
    expect(redirectFor({ ...manager, trocar_senha: true }, 'verificacao')).toBe('/senha');
  });
  it('o substituto sem MFA só é desviado nas telas de gestão', () => {
    const substitute = me({ substitui: true, ativar_mfa: true });
    expect(redirectFor(substitute, '')).toBeNull();
    expect(redirectFor(substitute, 'escala', ['admin', 'gestor'], true)).toBe('/verificacao');
  });
```

- [ ] **Step 2: ver falhar** com `npm test -w apps/web`. Esperado: os 3 testes novos FAIL.

- [ ] **Step 3: guard**

```ts
export function redirectFor(me: Me | null, path: string, roles?: readonly Role[], delegable = false): string | null {
  if (!me) return '/entrar';
  if (me.mfa_pendente) return path === 'codigo' ? null : '/codigo';
  if (path === 'codigo') return '/';
  if (me.trocar_senha && path !== 'senha') return '/senha';
  if (me.ativar_mfa && me.perfil !== 'funcionario' && path !== 'verificacao' && path !== 'senha') return '/verificacao';
  if (roles && !roles.includes(me.perfil)) {
    if (!(delegable && me.substitui)) return '/';
    if (me.ativar_mfa) return '/verificacao';
  }
  return null;
}
```

Em `session.ts`, acrescentar e usar em `login` e `changePassword` no lugar de `this.me.set(undefined); await this.load();`:

```ts
  /** Relê quem está na sessão depois de algo que muda o que ela pode fazer. */
  async refresh(): Promise<void> {
    this.me.set(undefined);
    await this.load();
  }
```

`login` não muda o resto: com MFA, o `/eu` devolve `mfa_pendente` e o guard leva a `/codigo`.

- [ ] **Step 4: tela do código**, `pages/code.ts`

```ts
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Session, toFailure } from '../core/session';

@Component({
  selector: 'app-code',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Verificação em duas etapas</h1>
      <form class="card" (submit)="submit($event, codigo.value)">
        <label>Código do autenticador ou de reserva
          <input #codigo name="codigo" autocomplete="one-time-code" autocapitalize="none" required />
        </label>
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        <button class="primary" type="submit" [disabled]="busy()">Confirmar</button>
        <button type="button" (click)="leave()">Sair</button>
        <p>Sem o celular e sem códigos de reserva? Fale com o administrador.</p>
      </form>
    </main>
  `,
})
export class Code {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly error = signal('');
  readonly busy = signal(false);

  async submit(event: Event, codigo: string): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.http.post('/api/auth/mfa/verificar', { codigo }));
      await this.session.refresh();
      await this.router.navigateByUrl('/');
    } catch (failure) {
      this.error.set(toFailure(failure).erro);
    } finally {
      this.busy.set(false);
    }
  }

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
```

O interceptor `unauthorized` já leva ao login se os 5 minutos vencerem (401 em `/mfa/verificar`).

- [ ] **Step 5: dependência do QR** com `npm install qrcode-generator@^2 -w apps/web`.

- [ ] **Step 6: tela de ativação**, `pages/two-step.ts`

```ts
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import qrcode from 'qrcode-generator';
import { firstValueFrom } from 'rxjs';
import { Session, toFailure } from '../core/session';

interface Setup {
  chave: string;
  uri: string;
  image: string;
}

@Component({
  selector: 'app-two-step',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Verificação em duas etapas</h1>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

      @if (codes().length) {
        <div class="card warn" role="alert">
          <p>Guarde estes códigos de reserva. Cada um vale uma vez e eles não serão exibidos de novo.</p>
          <ul class="codes">@for (code of codes(); track code) { <li>{{ code }}</li> }</ul>
          <button class="primary" type="button" (click)="finish()">Já guardei</button>
        </div>
      } @else if (session.me()?.mfa_ativo) {
        <p class="ok">A verificação em duas etapas está ativa.</p>
        @if (session.me()?.perfil === 'funcionario' && !session.me()?.substitui) {
          <form class="card" (submit)="disable($event, off.value)">
            <label>Código para desativar <input #off autocomplete="one-time-code" autocapitalize="none" required /></label>
            <button type="submit" [disabled]="busy()">Desativar</button>
          </form>
        }
        <a routerLink="/">Voltar ao início</a>
      } @else if (setup(); as s) {
        <form class="card" (submit)="activate($event, codigo.value)">
          <p>Leia o QR code no aplicativo autenticador ou digite a chave.</p>
          <img class="qr" [src]="s.image" alt="QR code para o aplicativo autenticador" width="200" height="200" />
          <p class="key">{{ s.chave }}</p>
          <a [href]="s.uri">Abrir no autenticador deste aparelho</a>
          <label>Código de 6 dígitos <input #codigo inputmode="numeric" autocomplete="one-time-code" required /></label>
          <button class="primary" type="submit" [disabled]="busy()">Ativar</button>
        </form>
      } @else {
        <div class="card">
          @if (session.me()?.ativar_mfa) { <p class="warn">Seu perfil exige esta verificação para continuar.</p> }
          <p>Além da senha, o login pede um código do aplicativo autenticador no celular.</p>
          <button class="primary" type="button" [disabled]="busy()" (click)="start()">Começar</button>
          <button type="button" (click)="leave()">Sair</button>
        </div>
      }
    </main>
  `,
})
export class TwoStep {
  readonly session = inject(Session);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  readonly setup = signal<Setup | null>(null);
  readonly codes = signal<string[]>([]);
  readonly error = signal('');
  readonly busy = signal(false);

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await action();
    } catch (failure) {
      this.error.set(toFailure(failure).erro);
    } finally {
      this.busy.set(false);
    }
  }

  start(): Promise<void> {
    return this.run(async () => {
      const { chave, uri } = await firstValueFrom(this.http.post<{ chave: string; uri: string }>('/api/auth/mfa/iniciar', {}));
      const qr = qrcode(0, 'M');
      qr.addData(uri);
      qr.make();
      // GIF em data: é o que a CSP (`img-src 'self' data:`) e o sanitizador do Angular aceitam.
      this.setup.set({ chave, uri, image: qr.createDataURL(4, 8) });
    });
  }

  activate(event: Event, codigo: string): Promise<void> {
    event.preventDefault();
    return this.run(async () => {
      const result = await firstValueFrom(this.http.post<{ codigos: string[] }>('/api/auth/mfa/ativar', { codigo }));
      this.codes.set(result.codigos);
    });
  }

  disable(event: Event, codigo: string): Promise<void> {
    event.preventDefault();
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/auth/mfa/desativar', { codigo }));
      this.setup.set(null);
      await this.session.refresh();
    });
  }

  async finish(): Promise<void> {
    await this.session.refresh();
    this.codes.set([]);
    await this.router.navigateByUrl('/');
  }

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
```

Em `styles.css`, depois de `.warn`:

```css
.qr { justify-self: center; image-rendering: pixelated; }
.key { font-family: monospace; overflow-wrap: anywhere; user-select: all; margin: 0; }
.codes { columns: 2; font-family: monospace; font-size: 18px; margin: 0; }
```

- [ ] **Step 7: rotas e links.** Em `app.routes.ts`, junto da rota `senha`:

```ts
  { path: 'codigo', canActivate: [guard], loadComponent: () => import('./pages/code').then((m) => m.Code) },
  { path: 'verificacao', canActivate: [guard], loadComponent: () => import('./pages/two-step').then((m) => m.TwoStep) },
```

Em `password.ts`, importar `RouterLink` (`imports: [RouterLink]`) e, depois do `</form>`:

```html
      @if (!session.me()?.trocar_senha) { <a class="item" routerLink="/verificacao">Verificação em duas etapas</a> }
```

- [ ] **Step 8: zerar em Funcionários.** Em `registry-page.ts`:

```ts
  readonly notice = signal('');

  async resetMfa(model: Row): Promise<void> {
    if (!confirm(`Zerar a verificação em duas etapas de ${String(model['nome'])}? As sessões dessa pessoa serão encerradas.`)) return;
    this.failure.set(null);
    this.notice.set('');
    try {
      await firstValueFrom(this.http.post(`/api/funcionarios/${model['id']}/mfa/zerar`, {}));
      this.model.set(null);
      this.notice.set('Verificação em duas etapas zerada.');
    } catch (error) {
      this.failure.set(toFailure(error));
    }
  }
```

e `this.notice.set('');` dentro de `load()`. No HTML, depois do botão "Gerar nova senha":

```html
          @if (m['id'] !== myId()) { <button type="button" (click)="resetMfa(m)">Zerar verificação em duas etapas</button> }
```

com `readonly myId = computed(() => this.session.me()?.id);` no componente, e abaixo do `<h1>`:

```html
  @if (notice()) { <p class="ok" role="status">{{ notice() }}</p> }
```

- [ ] **Step 9: ver passar** com `npm test`, `npm run typecheck` e `npm run build`. Conferir na saída do build que `two-step` é um chunk separado e que o bundle inicial não cresceu mais que 2 kB.

- [ ] **Step 10: roteiro no navegador** (`npm run db:local`, `npm run dev`), em 390 px e 1440 px: criar admin, entrar, trocar a senha, ativar com um autenticador (ou gerar o código com `totpCode` num script no scratchpad), sair, entrar com o código, entrar com um código de reserva, zerar um gestor. Conferir no console que a CSP não bloqueia o QR. Anotar no `docs/checklist/ux.md` e `docs/checklist/performance.md` o que foi medido e o que não foi (celular real).

- [ ] **Step 11: commit.** `CHANGELOG.md`, em Adicionado: `- Telas do código e da ativação da verificação em duas etapas, e a ação de zerar em Funcionários.`

```bash
git add apps/web package-lock.json docs/checklist CHANGELOG.md
git commit -m "feat: ativa e confere a verificação em duas etapas no app"
```

---

### Task 5: limite por IP e limitador dos Workers

**Files:**
- Create: `apps/api/src/rate-limit.ts`, `apps/api/test/limite.test.ts`
- Modify: `apps/api/src/auth.ts`, `apps/api/src/mfa.ts`, `apps/api/src/consulta.ts:59`, `apps/api/src/env.ts`, `wrangler.jsonc`, `apps/api/test/auth.test.ts`

**Interfaces:**
- Consumes: `attemptStatement`, `checkAttempt`, `blockIfLimit` (Task 2).
- Produces: `rateLimit(binding: 'LIMITE_PUBLICO' | 'LIMITE_LOGIN')`; `Env.LIMITE_PUBLICO`, `Env.LIMITE_LOGIN`.

- [ ] **Step 1: testes que falham.** Em `auth.test.ts`, substituir o teste "bloqueia o IP após 5 erros" por:

```ts
  it('o IP aguenta 49 erros e bloqueia no 50º', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'funcionario');
    // Semeia os 48 primeiros: 50 pedidos seguidos esbarrariam no limitador de 30 por minuto.
    await env.DB.prepare(
      `INSERT INTO tentativas_login (chave, falhas, janela_inicio, criado_em, atualizado_em) VALUES (?, 48, ?, '', '')`,
    )
      .bind(`ip:${ip}`, Date.now())
      .run();
    expect((await attempt('XX001', 'errada', ip)).status).toBe(401);
    expect((await attempt(user.matricula, PASSWORD, ip)).status).toBe(204);
    expect((await attempt('XX002', 'errada', ip)).status).toBe(401);
    expect((await attempt(user.matricula, PASSWORD, ip)).status).toBe(429);
  });
```

Criar `apps/api/test/limite.test.ts`:

```ts
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import app from '../src/index.ts';

const full = { limit: async () => ({ success: false }) };

describe('limite de taxa', () => {
  it('responde 429 no link de leitura, no login e no código', async () => {
    const binding = { ...env, LIMITE_PUBLICO: full, LIMITE_LOGIN: full };
    const post = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };
    expect((await app.request('/api/publica/x', {}, binding)).status).toBe(429);
    expect((await app.request('/api/auth/login', post, binding)).status).toBe(429);
    expect((await app.request('/api/auth/mfa/verificar', post, binding)).status).toBe(429);
  });

  it('os limitadores estão configurados', () => {
    expect(typeof env.LIMITE_PUBLICO.limit).toBe('function');
    expect(typeof env.LIMITE_LOGIN.limit).toBe('function');
  });
});
```

Em `apps/api/test/env.d.ts`: `LIMITE_PUBLICO: RateLimit;` e `LIMITE_LOGIN: RateLimit;`.

- [ ] **Step 2: ver falhar** com `npm test -w apps/api -- auth limite`.

- [ ] **Step 3: implementar.** `wrangler.jsonc`, depois de `d1_databases`:

```jsonc
  // Por IP e por datacenter; o bloqueio exato de senha continua no D1.
  "ratelimits": [
    { "name": "LIMITE_PUBLICO", "namespace_id": "1001", "simple": { "limit": 60, "period": 60 } },
    { "name": "LIMITE_LOGIN", "namespace_id": "1002", "simple": { "limit": 30, "period": 60 } }
  ]
```

Em `env.ts`: `LIMITE_PUBLICO: RateLimit;` e `LIMITE_LOGIN: RateLimit;`.

`apps/api/src/rate-limit.ts`:

```ts
import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import type { AppContext } from './env.ts';

export const rateLimit = (binding: 'LIMITE_PUBLICO' | 'LIMITE_LOGIN') =>
  createMiddleware<AppContext>(async (c, next) => {
    const { success } = await c.env[binding].limit({ key: c.req.header('CF-Connecting-IP') ?? 'local' });
    if (!success) throw new HTTPException(429, { message: 'Muitos pedidos. Aguarde um minuto.' });
    await next();
  });
```

Aplicar: `.post('/login', rateLimit('LIMITE_LOGIN'), …)` em `auth.ts`; `.post('/verificar', rateLimit('LIMITE_LOGIN'), requireAnySession, …)` em `mfa.ts`; `.get('/:token', rateLimit('LIMITE_PUBLICO'), …)` em `consulta.ts`.

Em `auth.ts`, o IP passa a ter limite próprio:

```ts
const MAX_IP_FAILURES = 50;
// ...
checkAttempt(byUser);
checkAttempt(byIp, MAX_IP_FAILURES);
// ...
await db.batch([blockIfLimit(db, userKey), blockIfLimit(db, ipKey, MAX_IP_FAILURES)]);
```

O `unless` do IP continua olhando a matrícula com o máximo padrão (5).

- [ ] **Step 4: ver passar** com `npm test` e `npm run typecheck`.

- [ ] **Step 5: commit.** `CHANGELOG.md`, em Alterado: `- O limite de erros por IP sobe de 5 para 50; o link de leitura, o login e o código ganham limite de pedidos por minuto.`

```bash
git add apps/api wrangler.jsonc CHANGELOG.md
git commit -m "feat: limita pedidos por IP sem travar a equipe"
```

---

### Task 6: Turnstile no login

**Files:**
- Create: `apps/api/src/turnstile.ts`, `apps/api/test/turnstile.test.ts`, `apps/web/src/app/core/turnstile.ts`
- Modify: `apps/api/src/auth.ts`, `apps/api/src/env.ts`, `apps/web/src/app/pages/login.ts`, `apps/web/src/app/core/session.ts`, `apps/web/src/app/core/session.spec.ts`, `apps/web/public/_headers`

**Interfaces:**
- Produces: `checkTurnstile(env, token, ip): Promise<void>`; `GET /api/auth/configuracao` → `{ turnstile: string | null }`; `Session.login(matricula, senha, turnstile?)`; `renderTurnstile(element, sitekey, onToken): Promise<() => void>` (devolve a função que reinicia o desafio).

- [ ] **Step 1: teste que falha**, `apps/api/test/turnstile.test.ts`

```ts
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import app from '../src/index.ts';
import { PASSWORD, seedOrg, seedUser } from './helpers.ts';

const protectedEnv = { ...env, TURNSTILE_SECRET: 'segredo', TURNSTILE_SITE_KEY: 'publica' };

async function attempt(turnstile?: string) {
  const { org, ip } = await seedOrg();
  const user = await seedUser(org, 'funcionario');
  return app.request(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
      body: JSON.stringify({ matricula: user.matricula, senha: PASSWORD, turnstile }),
    },
    protectedEnv,
  );
}

const cloudflare = (answer: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(answer));

afterEach(() => vi.unstubAllGlobals());

describe('Turnstile', () => {
  it('informa a chave pública só quando está ligado', async () => {
    const on = await app.request('/api/auth/configuracao', {}, protectedEnv);
    expect(await on.json()).toEqual({ turnstile: 'publica' });
    const off = await app.request('/api/auth/configuracao', {}, env);
    expect(await off.json()).toEqual({ turnstile: null });
  });

  it('deixa entrar com o token aceito', async () => {
    cloudflare(async () => Response.json({ success: true }));
    expect((await attempt('token')).status).toBe(204);
  });

  it('recusa sem token, com token recusado e com o serviço fora', async () => {
    cloudflare(async () => Response.json({ success: false }));
    expect((await attempt()).status).toBe(400);
    expect((await attempt('token')).status).toBe(400);
    cloudflare(async () => {
      throw new DOMException('timeout', 'TimeoutError');
    });
    expect((await attempt('token')).status).toBe(503);
  });
});
```

- [ ] **Step 2: ver falhar** com `npm test -w apps/api -- turnstile`.

- [ ] **Step 3: Worker.** Em `env.ts`: `TURNSTILE_SECRET?: string;` e `TURNSTILE_SITE_KEY?: string;`.

`apps/api/src/turnstile.ts`:

```ts
import { HTTPException } from 'hono/http-exception';
import type { Env } from './env.ts';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Sem `TURNSTILE_SECRET` não há o que conferir. Na dúvida, recusa. */
export async function checkTurnstile(env: Env, token: string, ip: string): Promise<void> {
  if (!env.TURNSTILE_SECRET) return;
  const refused = new HTTPException(400, { message: 'Não deu para confirmar que você não é um robô. Tente de novo.' });
  if (!token || token.length > 2048) throw refused;
  let success = false;
  try {
    const res = await fetch(SITEVERIFY, {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(String(res.status));
    success = ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    throw new HTTPException(503, { message: 'A verificação está indisponível. Tente de novo em instantes.' });
  }
  if (!success) throw refused;
}
```

Em `auth.ts`, a rota:

```ts
  .get('/configuracao', (c) =>
    c.json({ turnstile: c.env.TURNSTILE_SECRET ? (c.env.TURNSTILE_SITE_KEY ?? null) : null }),
  )
```

e, no `/login`, guardar o corpo e conferir antes de qualquer consulta:

```ts
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const r = new Reader(body);
    // ...matricula, senha, r.done()...
    const ip = c.req.header('CF-Connecting-IP') ?? 'local';
    await checkTurnstile(c.env, typeof body?.['turnstile'] === 'string' ? body['turnstile'] : '', ip);
    const ipKey = `ip:${ip}`;
```

- [ ] **Step 4: ver passar** com `npm test -w apps/api`.

- [ ] **Step 5: app.** `core/turnstile.ts`:

```ts
interface Turnstile {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
}

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function load(): Promise<Turnstile> {
  const ready = () => (window as unknown as { turnstile?: Turnstile }).turnstile;
  const current = ready();
  if (current) return Promise.resolve(current);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SRC;
    script.async = true;
    script.onload = () => resolve(ready()!);
    script.onerror = () => {
      script.remove();
      reject(new Error('turnstile'));
    };
    document.head.append(script);
  });
}

/** Desenha o desafio e devolve a função que o reinicia (cada token vale uma vez). */
export async function renderTurnstile(
  element: HTMLElement,
  sitekey: string,
  onToken: (token: string) => void,
): Promise<() => void> {
  const turnstile = await load();
  const id = turnstile.render(element, { sitekey, callback: onToken, 'expired-callback': () => onToken('') });
  return () => {
    onToken('');
    turnstile.reset(id);
  };
}
```

`Session.login(matricula, senha, turnstile = '')` envia `{ matricula, senha, ...(turnstile ? { turnstile } : {}) }`. O teste existente em `session.spec.ts` não muda.

Em `login.ts`, acrescentar `<div #challenge></div>` antes do botão, importar `afterNextRender`, `ElementRef` e `viewChild` (Angular), `HttpClient`, `firstValueFrom` e `renderTurnstile`, e:

```ts
  private readonly http = inject(HttpClient);
  private readonly challenge = viewChild.required<ElementRef<HTMLElement>>('challenge');
  private token = '';
  private reset: (() => void) | undefined;

  constructor() {
    afterNextRender(() => void this.protect());
  }

  /** Sem chave configurada (ou sem conexão) o login segue sem o desafio; o Worker decide. */
  private async protect(): Promise<void> {
    try {
      const { turnstile } = await firstValueFrom(this.http.get<{ turnstile: string | null }>('/api/auth/configuracao'));
      if (turnstile) {
        this.reset = await renderTurnstile(this.challenge().nativeElement, turnstile, (token) => (this.token = token));
      }
    } catch {
      this.error.set('Não foi possível carregar a verificação. Confira a conexão e recarregue a página.');
    }
  }
```

No `submit`, `await this.session.login(matricula.trim(), senha, this.token);` e, no `catch`, `this.reset?.();`.

- [ ] **Step 6: CSP.** Em `apps/web/public/_headers`:

```
  Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'
```

- [ ] **Step 7: ver passar** com `npm test`, `npm run typecheck` e `npm run build`. Conferir no navegador, com as chaves de teste públicas do Turnstile no `.dev.vars` (`TURNSTILE_SITE_KEY=1x00000000000000000000AA`, `TURNSTILE_SECRET=1x0000000000000000000000000000000AA`), que o desafio aparece e o login funciona sem erro de CSP; depois **remover as duas linhas**. Essa conferência acessa `challenges.cloudflare.com`.

- [ ] **Step 8: commit.** `CHANGELOG.md`, em Adicionado: `- Turnstile no login, ligado quando as chaves estão configuradas.`

```bash
git add apps/api apps/web CHANGELOG.md
git commit -m "feat: confere o Turnstile no login"
```

---

### Task 7: cada rota com o seu guarda

**Files:**
- Test: `apps/api/test/rotas.test.ts`

**Interfaces:**
- Consumes: `seedSession`, `seedOrg`, `seedUser`, `login`; `app.routes` do Hono.

- [ ] **Step 1: escrever o teste**

```ts
import { describe, expect, it } from 'vitest';
import app from '../src/index.ts';
import { call, login, seedOrg, seedSession, seedUser } from './helpers.ts';

/** Sem sessão por desenho. */
const PUBLIC = ['POST /api/auth/login', 'GET /api/auth/configuracao', 'GET /api/publica/:token'];
/** Qualquer pessoa com sessão, sobre a própria conta. */
const OWN = [
  'GET /api/auth/eu', 'POST /api/auth/logout', 'POST /api/auth/senha', 'GET /api/minha-escala',
  'POST /api/auth/mfa/verificar', 'POST /api/auth/mfa/iniciar', 'POST /api/auth/mfa/ativar', 'POST /api/auth/mfa/desativar',
];
/** Gestão: o funcionário e a gestão sem MFA são recusados. */
const MANAGEMENT = [
  'GET /api/funcionarios', 'GET /api/funcionarios/:id', 'POST /api/funcionarios', 'PUT /api/funcionarios/:id',
  'POST /api/funcionarios/:id/senha', 'POST /api/funcionarios/:id/mfa/zerar',
  ...['setores', 'turnos', 'regimes', 'coberturas', 'feriados'].flatMap((r) => [
    `GET /api/${r}`, `POST /api/${r}`, `PUT /api/${r}/:id`,
  ]),
  'GET /api/indisponibilidades', 'POST /api/indisponibilidades', 'PUT /api/indisponibilidades/:id',
  'GET /api/delegacoes', 'POST /api/delegacoes', 'POST /api/delegacoes/:id/revogar',
  'GET /api/escalas/:mes', 'POST /api/escalas', 'POST /api/escalas/:mes/publicar', 'POST /api/escalas/:mes/link',
  'POST /api/escalas/:mes/bloqueio', 'PUT /api/escalas/:mes/celula', 'POST /api/escalas/:mes/falta',
  'GET /api/escalas/:mes/candidatos', 'POST /api/escalas/:mes/cobrir', 'GET /api/escalas/:mes/excecoes',
  'POST /api/escalas/:mes/excecoes/:id/desfazer', 'POST /api/escalas/:mes/fechar', 'POST /api/escalas/:mes/lote',
  'GET /api/escalas/:mes/exportar.csv',
];

function request(route: string, cookie?: string) {
  const [method, path] = route.split(' ');
  const url = path.slice('/api'.length).replace(':mes', '2027-01').replace(/:\w+/g, 'x');
  return call(url, { method, cookie, body: method === 'GET' ? undefined : {} });
}

const registered = () => [
  ...new Set(
    app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path.replace(/\/$/, '')}`),
  ),
];

describe('guardas das rotas', () => {
  it('toda rota registrada está classificada', () => {
    expect(registered().sort()).toEqual([...PUBLIC, ...OWN, ...MANAGEMENT].sort());
  });

  it('sem sessão, só as públicas respondem', async () => {
    for (const route of [...OWN, ...MANAGEMENT]) expect([route, (await request(route)).status]).toEqual([route, 401]);
  });

  it('funcionário e gestão sem MFA não passam na gestão', async () => {
    const employee = await seedSession('funcionario');
    const { org, ip } = await seedOrg();
    const unprotected = await login((await seedUser(org, 'gestor', false, false)).matricula, ip);
    for (const route of MANAGEMENT) {
      expect([route, (await request(route, employee.cookie)).status]).toEqual([route, 403]);
      expect([route, (await request(route, unprotected)).status]).toEqual([route, 403]);
    }
  });
});
```

- [ ] **Step 2: rodar** com `npm test -w apps/api -- rotas`. Se "toda rota registrada está classificada" falhar, classificar a rota que sobrou conforme o guarda dela no código (ou tirar da lista a que não existe) e, se uma rota de gestão responder algo diferente de 403, corrigir o guarda em `src/`, não o teste.

- [ ] **Step 3: provar que o teste pega erro:** tirar temporariamente uma linha de `MANAGEMENT`, ver o primeiro teste falhar e devolver a linha.

- [ ] **Step 4: commit.** `CHANGELOG.md`, em Adicionado: `- Teste que exige guarda em toda rota e falha quando surge uma rota nova sem classificação.`

```bash
git add apps/api/test/rotas.test.ts CHANGELOG.md
git commit -m "test: confere o guarda de cada rota"
```

---

### Task 8: segredos, build e dependências

**Files:**
- Create: `.gitleaks.toml`, `.githooks/pre-commit`, `.github/dependabot.yml`, `scripts/verificar-build.mjs`
- Modify: `package.json`

- [ ] **Step 1: script de conferência**, `scripts/verificar-build.mjs`

```js
// Falha se a pasta publicada tiver mapa de código, arquivo de ambiente ou algo com cara de chave.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../apps/web/dist/web/browser/', import.meta.url));
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

const FORBIDDEN_NAMES = /(\.map|\.pem|\.key)$|(^|[\\/])\.(env|dev\.vars)/;
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /eyJ[\w-]{10,}\.eyJ[\w-]{10,}\./,
  /AKIA[0-9A-Z]{16}/,
  /sk_(live|test)_[0-9a-zA-Z]{16,}/,
  /MFA_KEY|TURNSTILE_SECRET/,
];

const problems = walk(root).flatMap((path) => {
  const name = relative(root, path);
  if (FORBIDDEN_NAMES.test(name)) return [`${name}: arquivo que não deve ser publicado`];
  const text = readFileSync(path, 'latin1');
  return SECRETS.filter((pattern) => pattern.test(text)).map((pattern) => `${name}: parece conter ${pattern}`);
});

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Build sem mapas nem segredos.');
```

Em `package.json`: `"verificar-build": "node scripts/verificar-build.mjs",` e `"deploy": "npm run build && npm run verificar-build && wrangler deploy"`.

- [ ] **Step 2: provar** com `npm run build`, `npm run verificar-build` (esperado: sucesso); depois criar `apps/web/dist/web/browser/teste.js.map`, rodar de novo (esperado: saída 1 citando o arquivo) e apagar esse arquivo.

- [ ] **Step 3: gitleaks.** `.gitleaks.toml`:

```toml
[extend]
useDefault = true
```

`.githooks/pre-commit`:

```sh
#!/bin/sh
if ! command -v gitleaks >/dev/null 2>&1; then
  echo "AVISO: gitleaks não instalado; o commit segue sem a varredura de segredos." >&2
  exit 0
fi
exec gitleaks git --pre-commit --staged --redact
```

Ativar neste clone: `git config core.hooksPath .githooks` e `git update-index --add --chmod=+x .githooks/pre-commit`.

- [ ] **Step 4: perguntar ao usuário** se pode instalar o `gitleaks` (por exemplo `winget install gitleaks`). Com o aval, varrer o histórico: `gitleaks git --redact`. Esperado: `no leaks found`. Sem o aval, registrar a varredura como pendente em `docs/pendencias.md`.

- [ ] **Step 5: Dependabot**, `.github/dependabot.yml`

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
    open-pull-requests-limit: 5
```

- [ ] **Step 6: commit.** `CHANGELOG.md`, em Adicionado: `- Conferência de segredos no commit e no build, e atualização semanal de dependências pelo Dependabot.`

```bash
git add .gitleaks.toml .githooks .github/dependabot.yml scripts/verificar-build.mjs package.json CHANGELOG.md
git commit -m "chore: confere segredos no commit e no build"
```

---

### Task 9: checklist, documentação e guia de homologação

**Files:**
- Modify: `docs/checklist/seguranca.md`, `README.md`, `docs/arquitetura.md`, `docs/pendencias.md`, `CHANGELOG.md`

- [ ] **Step 1: README.** Em "Como rodar", antes de `npm run dev`, explicar a `MFA_KEY` no `.dev.vars` (comando `node -e` da Task 2) e que administrador e gestor precisam de um aplicativo autenticador. Acrescentar a seção:

```markdown
## Homologação

1. `npx wrangler d1 create qqerescala` e gravar o `database_id` no `wrangler.jsonc`.
2. Segredos: `npx wrangler secret put MFA_KEY` (32 bytes em base64; guarde uma cópia, pois sem ela ninguém passa pelo MFA) e `npx wrangler secret put TURNSTILE_SECRET`.
3. Criar o widget no painel do Turnstile e pôr a chave pública em `vars.TURNSTILE_SITE_KEY` no `wrangler.jsonc`. **Sem as duas chaves o login funciona sem proteção contra robôs.**
4. `npx wrangler d1 migrations apply DB --remote`.
5. Antes do deploy: `npm test`, `npm run typecheck` e, para auditar as dependências, `npm audit --registry=https://registry.npmjs.org` (envia a lista de pacotes e versões ao npm).
6. `npm run deploy` (confere o build antes de publicar).
7. `npm run criar-admin -- "Nome" --remote`.
8. No painel da Cloudflare, ligar **Always Use HTTPS**.
9. Conferir: `curl -I` mostra os cabeçalhos; `http://` redireciona; o desafio aparece no login; o link de leitura responde 429 acima de 60 pedidos por minuto; tempo de CPU do login dentro do plano.
```

Incluir a spec e o plano na tabela de documentos e, em "O que já dá para fazer", a verificação em duas etapas.

- [ ] **Step 2: arquitetura.** Em `docs/arquitetura.md`: na seção Autenticação, o fluxo de sessão pendente, TOTP, códigos de reserva, obrigatoriedade, Turnstile e os limites (5 por matrícula, 50 por IP, 60 e 30 por minuto); na tabela de API, as seis rotas novas; em Dados, a tabela `mfa` e `sessoes.mfa_pendente`.

- [ ] **Step 3: checklist.** Em `docs/checklist/seguranca.md`: três perfis mais o leitor por link; atualizar 1.1, 1.3, 1.7, 1.9, 1.13 e as práticas 1, 2, 6, 11, 12, 18 e 20; marcar `[x]` só no que tiver evidência desta entrega (citar o teste ou o comando); o que depende do ambiente publicado fica **A verificar**. Atualizar o resumo (seção 4).

- [ ] **Step 4: pendências.** Remover de `docs/pendencias.md` o que foi resolvido (checklist com dois perfis; MFA, Turnstile e taxa; bloqueio por IP; limite de `/api/publica`; recuperação de senha no que o MFA cobre) e registrar o que sobrou: LGPD, aprovação de troca, conferências no ambiente publicado, `gitleaks` se não instalado, `npm audit`, celular real.

- [ ] **Step 5: conferir** com `npm run build`, `npm test`, `npm run typecheck` e `npm run verificar-build`.

- [ ] **Step 6: commit.** `CHANGELOG.md`, em Documentação: `- Arquitetura, README (guia de homologação), checklist de segurança e pendências atualizados com a segurança pré-homologação.`

```bash
git add docs README.md CHANGELOG.md
git commit -m "docs: documenta a segurança antes da homologação"
```
