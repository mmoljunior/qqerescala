# Base (monorepo, login, perfis e cadastros) — Plano de implementação

> **Para quem executa com agentes:** usar `superpowers:subagent-driven-development` (recomendado) ou `superpowers:executing-plans`, tarefa por tarefa. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** entrar no app por matrícula e senha e manter os cadastros de setores, turnos, regimes e funcionários, com três perfis.

**Arquitetura:** um Worker (Hono) atende `/api/*` e serve o PWA Angular como estático; os dados ficam num banco D1. A sessão é gravada no D1 e a autorização é toda decidida no Worker.

**Stack:** Node 24, TypeScript 5.9, Hono 4, Wrangler 4, D1, Vitest 4 com `@cloudflare/vitest-plugin`, Angular 21.

**Desenho:** [base.md](base.md). Ler também [ADR 001](adr-001-escala-sujeita-a-excecoes.md) e [../../CLAUDE.md](../../CLAUDE.md).

> **Sobre o código deste plano:** ele foi executado numa pasta temporária, fora do repositório, em 2026-12-28: typecheck, build, 36 testes e um teste no `wrangler dev` passaram. As telas não foram conferidas no navegador.

## Restrições globais

- Textos de interface, mensagens, commits e documentação em **pt-BR**; identificadores em inglês (tabelas, colunas e campos da API em português, como na especificação).
- TypeScript estrito, **sem `any`**; no front, `signal`/`computed`, `OnPush` e control flow nativo (`@for` com `track`).
- Backend: só `hono` em produção. Nenhuma dependência além das listadas aqui. Sem bibliotecas de UI.
- Toda consulta e escrita filtra por `org_id`; escrita de dados atômica (`db.batch`); consultas sempre com `bind`.
- Cores só por variável CSS; alvo de toque de 44px ou mais; sem emoji; fonte Nunito via `@fontsource`.
- Um commit por tarefa, com entrada no `CHANGELOG.md`, direto na `main`.
- Não integrar com outros apps qqer.

## Ajustes em relação ao desenho

- Login bloqueado responde **429**.
- Nome de setor, código de turno e nome de regime repetidos são conferidos **antes** de gravar. No D1 local desta máquina, o primeiro erro de restrição de cada execução levou cerca de 40 s e devolveu 500.
- `funcionarios` tem também `max_fds_mes` e `escalavel`, que estão na especificação.

## Arquivos

| Caminho | Responsabilidade |
| --- | --- |
| `packages/regras/src/` | tipos, validação de entrada, duração de turno e matrícula, usados pelo Worker e pelo app |
| `packages/db/` | migrations do D1 e o comando do primeiro administrador |
| `apps/api/src/security.ts` | hash de senha, códigos aleatórios |
| `apps/api/src/auth.ts` | login, sessão, limite de tentativas e perfis |
| `apps/api/src/cadastro.ts` e `recursos.ts` | CRUD genérico e a configuração de setores, turnos e regimes |
| `apps/api/src/funcionarios.ts` | funcionários, vínculos, setores do gestor e senha |
| `apps/web/src/app/core/` | sessão, guarda de rota e tratamento de 401 |
| `apps/web/src/app/pages/` | login, troca de senha, menu e início |
| `apps/web/src/app/registry/` | uma tela de cadastro, configurada por campos |

---

## Tarefa 1: monorepo e pacote de regras

**Arquivos:** criar `package.json`, `tsconfig.base.json` e `packages/regras/`.

**Interfaces — produz:** `Reader(body)` com `text`, `oneOf`, `flag`, `int`, `optionalInt`, `time`, `optionalId`, `list`, `fail` e `done()`; `ValidationError.fields`; `shiftDuration(inicio, fim)`; `initials(nome)`; `ROLES`, `WEEKEND`, `REGIME_TYPES`, `COLORS`, `Role` e `Me`.

- [ ] **Passo 1: Criar a raiz do monorepo**

`package.json`:

```json
{
  "name": "qqerescala",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "dev": "wrangler dev",
    "db:local": "wrangler d1 migrations apply DB --local",
    "criar-admin": "node packages/db/scripts/criar-admin.ts",
    "dev:web": "npm run start -w apps/web",
    "build": "npm run build -w apps/web",
    "test": "npm run test --workspaces --if-present",
    "typecheck": "npm run typecheck --workspaces --if-present",
    "deploy": "npm run build && wrangler deploy"
  }
}
```

`tsconfig.base.json`:

```json
{
  "compilerOptions": {
    "target": "es2022",
    "module": "es2022",
    "moduleResolution": "bundler",
    "lib": ["es2022"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "allowImportingTsExtensions": true
  }
}
```

`packages/regras/package.json`:

```json
{
  "name": "@qqerescala/regras",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": { "test": "vitest run", "typecheck": "tsc -p tsconfig.json" },
  "devDependencies": { "typescript": "~5.9.0", "vitest": "^4.1.0" }
}
```

`packages/regras/tsconfig.json`:

```json
{ "extends": "../../tsconfig.base.json", "include": ["src"] }
```

- [ ] **Passo 2: Escrever o teste que falha**

`packages/regras/src/regras.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { Reader, ValidationError, initials, shiftDuration } from './index';

describe('shiftDuration', () => {
  it('calcula turno no mesmo dia', () => {
    expect(shiftDuration('07:00', '13:00')).toEqual({ duracao_min: 360, cruza_meia_noite: 0 });
  });
  it('calcula turno que cruza a meia-noite', () => {
    expect(shiftDuration('19:00', '07:00')).toEqual({ duracao_min: 720, cruza_meia_noite: 1 });
  });
});

describe('initials', () => {
  it('usa primeiro e último nome, sem acentos', () => {
    expect(initials('Lúcia de Souza Ávila')).toBe('LA');
  });
  it('completa quando há um nome só', () => {
    expect(initials('Ana')).toBe('AN');
  });
});

describe('Reader', () => {
  it('junta os erros de todos os campos', () => {
    const r = new Reader({ inicio: '25:00' });
    r.text('nome');
    r.time('inicio');
    expect(() => r.done()).toThrow(ValidationError);
    try {
      r.done();
    } catch (e) {
      expect(Object.keys((e as ValidationError).fields)).toEqual(['nome', 'inicio']);
    }
  });
});
```

- [ ] **Passo 3: Instalar e ver o teste falhar**

Rodar, na raiz:

```bash
npm install
npm test
```

Esperado: FALHA, porque `./index` não existe.

O npm 11 avisa sobre `allow-scripts` de `esbuild` e `workerd`; o aviso não impede os testes.

- [ ] **Passo 4: Implementar**

`packages/regras/src/tipos.ts`:

```ts
export const ROLES = ['admin', 'gestor', 'funcionario'] as const;
export type Role = (typeof ROLES)[number];

export const WEEKEND = ['nao', 'sim', 'alternado'] as const;
export type Weekend = (typeof WEEKEND)[number];

export const REGIME_TYPES = ['jornada', 'plantao'] as const;
export type RegimeType = (typeof REGIME_TYPES)[number];

export const COLORS = ['verde', 'azul', 'dourado', 'areia', 'cinza'] as const;
export type Color = (typeof COLORS)[number];

export interface Me {
  id: string;
  nome: string;
  matricula: string;
  perfil: Role;
  trocar_senha: boolean;
}
```

`packages/regras/src/validacao.ts`:

```ts
export type FieldErrors = Record<string, string>;

export class ValidationError extends Error {
  readonly fields: FieldErrors;
  constructor(fields: FieldErrors) {
    super('Dados inválidos.');
    this.fields = fields;
  }
}

/** Lê só os campos pedidos: o que o cliente enviar a mais é ignorado. */
export class Reader {
  private readonly data: Record<string, unknown>;
  private readonly errors: FieldErrors = {};

  constructor(body: unknown) {
    this.data = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  }

  text(field: string, max = 80): string {
    const value = this.data[field];
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) this.fail(field, 'Preencha este campo.');
    else if (text.length > max) this.fail(field, `Use no máximo ${max} caracteres.`);
    return text;
  }

  oneOf<T extends string>(field: string, options: readonly T[]): T {
    const value = this.data[field];
    if (!options.includes(value as T)) this.fail(field, 'Escolha uma das opções.');
    return value as T;
  }

  flag(field: string, fallback: boolean): number {
    const value = this.data[field];
    if (value === undefined) return fallback ? 1 : 0;
    if (typeof value !== 'boolean' && value !== 0 && value !== 1) this.fail(field, 'Valor inválido.');
    return value ? 1 : 0;
  }

  int(field: string, min: number, max: number): number {
    const value = this.data[field];
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
      this.fail(field, `Informe um número inteiro de ${min} a ${max}.`);
    }
    return value as number;
  }

  optionalInt(field: string, min: number, max: number): number | null {
    const value = this.data[field];
    return value === undefined || value === null || value === '' ? null : this.int(field, min, max);
  }

  time(field: string): string {
    const value = this.data[field];
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      this.fail(field, 'Use o formato HH:MM.');
    }
    return value as string;
  }

  optionalId(field: string): string | null {
    const value = this.data[field];
    return value === undefined || value === null || value === '' ? null : this.text(field, 40);
  }

  list(field: string, max = 50): unknown[] {
    const value = this.data[field] ?? [];
    if (!Array.isArray(value) || value.length > max) {
      this.fail(field, 'Lista inválida.');
      return [];
    }
    return value;
  }

  fail(field: string, message: string): void {
    this.errors[field] ??= message;
  }

  done(): void {
    if (Object.keys(this.errors).length) throw new ValidationError(this.errors);
  }
}
```

`packages/regras/src/turno.ts`:

```ts
const minutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Duração do turno; fim menor ou igual ao início significa que cruza a meia-noite. */
export function shiftDuration(start: string, end: string): { duracao_min: number; cruza_meia_noite: number } {
  const diff = minutes(end) - minutes(start);
  return diff > 0 ? { duracao_min: diff, cruza_meia_noite: 0 } : { duracao_min: diff + 1440, cruza_meia_noite: 1 };
}
```

`packages/regras/src/matricula.ts`:

```ts
/** Iniciais do primeiro e do último nome, sem acentos. */
export function initials(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[^A-Za-z\s]/g, '')
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
  const first = words[0] ?? 'X';
  const last = words.length > 1 ? words[words.length - 1] : first.slice(1);
  return first[0] + (last[0] ?? 'X');
}
```

`packages/regras/src/index.ts`:

```ts
export * from './matricula';
export * from './tipos';
export * from './turno';
export * from './validacao';
```

- [ ] **Passo 5: Ver os testes passarem**

Rodar, na raiz:

```bash
npm test
npm run typecheck
```

Esperado: 5 testes passam; typecheck sem erros.

- [ ] **Passo 6: Registrar no CHANGELOG e commitar**

Em `CHANGELOG.md`, na seção **Não lançado**, sob `### Adicionado` (criar o título se não existir):

```markdown
- Monorepo e pacote `packages/regras` com validação de entrada, duração de turno e matrícula.
```

```bash
git add CHANGELOG.md .gitignore package.json package-lock.json tsconfig.base.json packages/regras
git commit -m "feat: cria o monorepo e o pacote de regras" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 2: banco, Worker e login

**Arquivos:** criar `wrangler.jsonc`, `packages/db/`, `apps/api/`.

**Interfaces — consome:** `Reader`, `Role`, `Me`. **Produz:** `requireSession`, `requireRole(...perfis)`, `Session` (`id`, `org_id`, `perfil`, `token_hash`), `hashPassword`, `randomPassword`, `randomInt`, `now(anterior?)`, `newId`, `historyStatement(db, change)`, `notFound()`, `conflict()`; nos testes, `call`, `login`, `seedOrg`, `seedUser`, `seedSession`, `seedSector`, `json`.

- [ ] **Passo 1: Configurar o Worker e o banco**

`wrangler.jsonc`:

```jsonc
{
  "name": "qqerescala",
  "main": "apps/api/src/index.ts",
  "compatibility_date": "2026-12-01",
  "assets": {
    "directory": "apps/web/dist/web/browser",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "qqerescala",
      "database_id": "00000000-0000-0000-0000-000000000000",
      "migrations_dir": "packages/db/migrations"
    }
  ]
}
```

O `database_id` fica zerado até o primeiro deploy (`wrangler d1 create qqerescala`).

`packages/db/package.json`:

```json
{ "name": "@qqerescala/db", "version": "0.1.0", "private": true, "type": "module" }
```

`packages/db/migrations/0001_base.sql`:

```sql
CREATE TABLE organizacoes (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  fuso TEXT NOT NULL DEFAULT 'America/Fortaleza',
  config TEXT NOT NULL DEFAULT '{}',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE setores (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  nome TEXT NOT NULL,
  cor TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, nome)
);

CREATE TABLE turnos (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  codigo TEXT NOT NULL,
  nome TEXT NOT NULL,
  inicio TEXT NOT NULL,
  fim TEXT NOT NULL,
  duracao_min INTEGER NOT NULL,
  cruza_meia_noite INTEGER NOT NULL,
  noturno INTEGER NOT NULL DEFAULT 0,
  cor TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, codigo)
);

CREATE TABLE regimes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('jornada', 'plantao')),
  horas_dia_min INTEGER,
  max_dia_min INTEGER NOT NULL,
  plantoes_mes INTEGER,
  descanso_min_h INTEGER,
  max_dias_seguidos INTEGER,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, nome)
);

CREATE TABLE regime_turnos (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  regime_id TEXT NOT NULL REFERENCES regimes(id),
  turno_id TEXT NOT NULL REFERENCES turnos(id),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (regime_id, turno_id)
);

CREATE TABLE funcionarios (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  matricula TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  funcao TEXT NOT NULL,
  perfil TEXT NOT NULL CHECK (perfil IN ('admin', 'gestor', 'funcionario')),
  regime_id TEXT REFERENCES regimes(id),
  fim_de_semana TEXT NOT NULL CHECK (fim_de_semana IN ('nao', 'sim', 'alternado')),
  max_fds_mes INTEGER,
  plantoes_mes INTEGER,
  escalavel INTEGER NOT NULL DEFAULT 1,
  senha_hash TEXT NOT NULL,
  trocar_senha INTEGER NOT NULL DEFAULT 1,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX funcionarios_org ON funcionarios (org_id, nome);

CREATE TABLE vinculos (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  principal INTEGER NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (funcionario_id, setor_id)
);
CREATE UNIQUE INDEX vinculos_principal ON vinculos (funcionario_id) WHERE principal = 1;
CREATE INDEX vinculos_setor ON vinculos (org_id, setor_id);

CREATE TABLE gestores_setor (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (funcionario_id, setor_id)
);

CREATE TABLE sessoes (
  token_hash TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  expira_em INTEGER NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX sessoes_funcionario ON sessoes (funcionario_id);

-- org_id vazio: a tentativa acontece antes de saber de qual organização é.
CREATE TABLE tentativas_login (
  chave TEXT PRIMARY KEY,
  org_id TEXT NOT NULL DEFAULT '',
  falhas INTEGER NOT NULL,
  janela_inicio INTEGER NOT NULL,
  bloqueado_ate INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE historico (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  autor_id TEXT NOT NULL,
  entidade TEXT NOT NULL,
  entidade_id TEXT NOT NULL,
  acao TEXT NOT NULL,
  antes TEXT,
  depois TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX historico_entidade ON historico (org_id, entidade, entidade_id);
CREATE TRIGGER historico_sem_update BEFORE UPDATE ON historico BEGIN SELECT RAISE(ABORT, 'historico aceita só inclusão'); END;
CREATE TRIGGER historico_sem_delete BEFORE DELETE ON historico BEGIN SELECT RAISE(ABORT, 'historico aceita só inclusão'); END;
```

- [ ] **Passo 2: Configurar o pacote da API e os testes**

`apps/api/package.json`:

```json
{
  "name": "@qqerescala/api",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": { "test": "vitest run", "typecheck": "tsc -p tsconfig.json" },
  "dependencies": { "@qqerescala/regras": "*", "hono": "^4.0.0" },
  "devDependencies": {
    "@cloudflare/vitest-plugin": "^1.13.0",
    "@cloudflare/workers-types": "^5.0.0",
    "@types/node": "^24.0.0",
    "typescript": "~5.9.0",
    "vitest": "^4.1.0",
    "wrangler": "^4.0.0"
  }
}
```

`apps/api/tsconfig.json`:

```json
{ "extends": "../../tsconfig.base.json", "compilerOptions": { "types": ["@cloudflare/workers-types", "@cloudflare/vitest-plugin/types", "node"] }, "include": ["src", "test", "vitest.config.ts"] }
```

`apps/api/vitest.config.ts`:

```ts
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations(join(import.meta.dirname, '../../packages/db/migrations'));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: '../../wrangler.jsonc' },
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }),
    ],
    test: { setupFiles: ['./test/setup.ts'], testTimeout: 30_000 },
  };
});
```

`apps/api/test/env.d.ts`:

```ts
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
```

`apps/api/test/setup.ts`:

```ts
import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
```

`apps/api/test/helpers.ts`:

```ts
import { env } from 'cloudflare:workers';
import app from '../src/index.ts';
import { hashPassword } from '../src/security.ts';

export const PASSWORD = 'senha-de-teste';

export type Perfil = 'admin' | 'gestor' | 'funcionario';

/** IP próprio por organização de teste, para o limite de um teste não afetar outro. */
export async function seedOrg() {
  const org = crypto.randomUUID();
  const ip = `teste-${org}`;
  const stamp = new Date().toISOString();
  await env.DB.prepare('INSERT INTO organizacoes (id, nome, criado_em, atualizado_em) VALUES (?, ?, ?, ?)')
    .bind(org, 'Organização de teste', stamp, stamp)
    .run();
  return { org, ip };
}

export async function seedUser(org: string, perfil: Perfil, trocar = false) {
  const id = crypto.randomUUID();
  const matricula = 'T' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
  const stamp = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO funcionarios (id, org_id, matricula, nome, funcao, perfil, fim_de_semana, senha_hash, trocar_senha, criado_em, atualizado_em)
     VALUES (?, ?, ?, ?, 'Técnico', ?, 'sim', ?, ?, ?, ?)`,
  )
    .bind(id, org, matricula, `Pessoa ${perfil}`, perfil, await hashPassword(PASSWORD), trocar ? 1 : 0, stamp, stamp)
    .run();
  return { id, matricula };
}

export interface CallOptions {
  method?: string;
  body?: unknown;
  cookie?: string;
  ip?: string;
}

export function call(path: string, { method = 'GET', body, cookie, ip }: CallOptions = {}) {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;
  if (ip) headers['CF-Connecting-IP'] = ip;
  const init = { method, headers, body: body === undefined ? undefined : JSON.stringify(body) };
  return app.request(`/api${path}`, init, env);
}

export async function login(matricula: string, ip: string, senha = PASSWORD): Promise<string> {
  const res = await call('/auth/login', { method: 'POST', body: { matricula, senha }, ip });
  if (res.status !== 204) throw new Error(`login ${res.status}`);
  return res.headers.get('set-cookie')!.split(';')[0];
}

export async function seedSession(perfil: Perfil) {
  const { org, ip } = await seedOrg();
  const user = await seedUser(org, perfil);
  return { org, ip, user, cookie: await login(user.matricula, ip) };
}

export async function seedSector(org: string, nome: string = crypto.randomUUID()): Promise<string> {
  const id = crypto.randomUUID();
  const stamp = new Date().toISOString();
  await env.DB.prepare('INSERT INTO setores (id, org_id, nome, cor, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, org, nome, 'verde', stamp, stamp)
    .run();
  return id;
}

export const json = <T = Record<string, unknown>>(res: Response) => res.json() as Promise<T>;
```

- [ ] **Passo 3: Escrever os testes que falham**

`apps/api/test/auth.test.ts`:

```ts
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import app from '../src/index.ts';
import { PASSWORD, call, json, login, seedOrg, seedSession, seedUser } from './helpers.ts';

const attempt = (matricula: string, senha: string, ip: string) =>
  call('/auth/login', { method: 'POST', body: { matricula, senha }, ip });

describe('login', () => {
  it('cria cookie protegido e identifica a pessoa', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'funcionario');
    const res = await attempt(user.matricula.toLowerCase(), PASSWORD, ip);
    expect(res.status).toBe(204);
    const cookie = res.headers.get('set-cookie')!;
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=2592000']) expect(cookie).toContain(flag);
    const me = await json(await call('/auth/eu', { cookie: cookie.split(';')[0] }));
    expect(me).toMatchObject({ id: user.id, perfil: 'funcionario', trocar_senha: false });
    expect(me).not.toHaveProperty('senha_hash');
  });

  it('dá a mesma resposta para senha errada e matrícula inexistente', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'funcionario');
    const wrong = await attempt(user.matricula, 'errada', ip);
    const unknown = await attempt('ZZ000', 'errada', ip);
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.text()).toBe(await unknown.text());
  });

  it('bloqueia a matrícula após 5 erros, mesmo com a senha certa e de outro IP', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'funcionario');
    for (let i = 0; i < 5; i++) expect((await attempt(user.matricula, 'errada', ip)).status).toBe(401);
    expect((await attempt(user.matricula, PASSWORD, `${ip}-outro`)).status).toBe(429);
  });

  it('bloqueia o IP após 5 erros em matrículas diferentes', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'funcionario');
    for (let i = 0; i < 5; i++) await attempt(`XX00${i}`, 'errada', ip);
    expect((await attempt(user.matricula, PASSWORD, ip)).status).toBe(429);
  });

  it('recusa sessão ausente ou expirada', async () => {
    const { cookie, user } = await seedSession('funcionario');
    expect((await call('/auth/eu')).status).toBe(401);
    await env.DB.prepare('UPDATE sessoes SET expira_em = 0 WHERE funcionario_id = ?').bind(user.id).run();
    expect((await call('/auth/eu', { cookie })).status).toBe(401);
  });

  it('logout encerra a sessão', async () => {
    const { cookie } = await seedSession('funcionario');
    expect((await call('/auth/logout', { method: 'POST', cookie })).status).toBe(204);
    expect((await call('/auth/eu', { cookie })).status).toBe(401);
  });

  it('exige JSON nas gravações', async () => {
    const res = await app.request('/api/auth/login', { method: 'POST', body: 'matricula=a' }, env);
    expect(res.status).toBe(415);
  });
});

describe('troca de senha', () => {
  it('encerra as outras sessões e recusa senha fraca ou igual', async () => {
    const { cookie, user, ip } = await seedSession('funcionario');
    const other = await login(user.matricula, ip);
    for (const nova of ['curta', PASSWORD]) {
      expect((await call('/auth/senha', { method: 'POST', cookie, body: { atual: PASSWORD, nova } })).status).toBe(400);
    }
    await call('/auth/senha', { method: 'POST', cookie, body: { atual: PASSWORD, nova: 'outra-senha-1' } });
    expect((await call('/auth/eu', { cookie: other })).status).toBe(401);
    expect((await call('/auth/eu', { cookie })).status).toBe(200);
  });
});
```

Rodar, na raiz:

```bash
npm install
npm test -w apps/api
```

Esperado: FALHA, porque `../src/index.ts` não existe.

- [ ] **Passo 4: Implementar**

`apps/api/src/security.ts`:

```ts
// Sem sintaxe que o Node não apague sozinho: o script criar-admin importa este arquivo.
const ITERATIONS = 100_000; // teto do PBKDF2 no Workers

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, iterations, salt, expected] = stored.split('$');
  const actual = await derive(password, fromBase64(salt), Number(iterations));
  const target = fromBase64(expected);
  let diff = actual.length ^ target.length;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ target[i];
  return diff === 0;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

export function randomPassword(length = 10): string {
  return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

/** Inteiro uniforme em [0, max). */
export function randomInt(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0] >= limit);
  return buffer[0] % max;
}

export function newToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

export async function sha256(text: string): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}
```

`apps/api/src/env.ts`:

```ts
import type { Me } from '@qqerescala/regras';

export interface Env {
  DB: D1Database;
}

export interface Session extends Me {
  org_id: string;
  token_hash: string;
}

export type AppContext = { Bindings: Env; Variables: { session: Session } };
```

`apps/api/src/db.ts`:

```ts
/** Data e hora ISO; `after` garante que uma nova gravação nunca repete o `atualizado_em` anterior. */
export function now(after?: string): string {
  const time = Math.max(Date.now(), after ? Date.parse(after) + 1 : 0);
  return new Date(time).toISOString();
}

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
```

`apps/api/src/errors.ts`:

```ts
import { ValidationError } from '@qqerescala/regras';
import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { AppContext } from './env.ts';

export const notFound = () => new HTTPException(404, { message: 'Registro não encontrado.' });
export const conflict = () => new HTTPException(409, { message: 'Alguém gravou antes. Recarregue e tente de novo.' });

export const onError: ErrorHandler<AppContext> = (error, c) => {
  if (error instanceof ValidationError) return c.json({ erro: error.message, campos: error.fields }, 400);
  if (error instanceof HTTPException) return c.json({ erro: error.message }, error.status);
  const unique = /UNIQUE constraint failed: \w+\.org_id, \w+\.(\w+)/.exec(error.message);
  if (unique) {
    return c.json({ erro: 'Dados inválidos.', campos: { [unique[1]]: 'Já existe um cadastro com este valor.' } }, 400);
  }
  console.error(error.name); // sem corpo nem dados pessoais no log
  return c.json({ erro: 'Erro interno.' }, 500);
};
```

`apps/api/src/auth.ts`:

```ts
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

/** Conta a tentativa antes de conferir a senha, para pedidos paralelos não furarem o limite. */
async function reserveAttempt(db: D1Database, key: string): Promise<void> {
  const time = Date.now();
  const row = await db
    .prepare(
      `INSERT INTO tentativas_login (chave, falhas, janela_inicio, criado_em, atualizado_em)
       VALUES (?1, 1, ?2, ?3, ?3)
       ON CONFLICT (chave) DO UPDATE SET
         falhas = CASE WHEN bloqueado_ate > ?2 THEN falhas WHEN janela_inicio <= ?2 - ?4 THEN 1 ELSE falhas + 1 END,
         janela_inicio = CASE WHEN bloqueado_ate > ?2 OR janela_inicio > ?2 - ?4 THEN janela_inicio ELSE ?2 END,
         atualizado_em = ?3
       RETURNING falhas, bloqueado_ate`,
    )
    .bind(key, time, now(), WINDOW)
    .first<{ falhas: number; bloqueado_ate: number }>();
  if (row && (row.bloqueado_ate > time || row.falhas > MAX_FAILURES)) {
    throw new HTTPException(429, { message: 'Muitas tentativas. Aguarde 15 minutos.' });
  }
}

const blockIfLimit = (db: D1Database, key: string) =>
  db
    .prepare('UPDATE tentativas_login SET bloqueado_ate = ?2 WHERE chave = ?1 AND falhas >= ?3')
    .bind(key, Date.now() + WINDOW, MAX_FAILURES);

export const requireSession = createMiddleware<AppContext>(async (c, next) => {
  const token = getCookie(c, COOKIE);
  const hash = token ? await sha256(token) : '';
  const row = await c.env.DB.prepare(
    `SELECT f.id, f.org_id, f.nome, f.matricula, f.perfil, f.trocar_senha
     FROM sessoes s JOIN funcionarios f ON f.id = s.funcionario_id AND f.org_id = s.org_id
     WHERE s.token_hash = ? AND s.expira_em > ? AND f.ativo = 1`,
  )
    .bind(hash, Date.now())
    .first<Omit<Session, 'trocar_senha' | 'token_hash'> & { trocar_senha: number }>();
  if (!row) throw new HTTPException(401, { message: 'Entre para continuar.' });
  c.set('session', { ...row, trocar_senha: !!row.trocar_senha, token_hash: hash });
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
    await reserveAttempt(db, userKey);
    await reserveAttempt(db, ipKey);

    const user = await db
      .prepare('SELECT id, org_id, senha_hash FROM funcionarios WHERE matricula = ? AND ativo = 1')
      .bind(matricula)
      .first<{ id: string; org_id: string; senha_hash: string }>();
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
    const { id, nome, matricula, perfil, trocar_senha } = c.get('session');
    return c.json({ id, nome, matricula, perfil, trocar_senha });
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
    await reserveAttempt(db, key);
    const user = await db
      .prepare('SELECT senha_hash, atualizado_em FROM funcionarios WHERE id = ? AND org_id = ?')
      .bind(session.id, session.org_id)
      .first<{ senha_hash: string; atualizado_em: string }>();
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
```

`apps/api/src/index.ts`:

```ts
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { auth } from './auth.ts';
import type { AppContext } from './env.ts';
import { onError } from './errors.ts';

const app = new Hono<AppContext>().basePath('/api');

app.use(secureHeaders({ strictTransportSecurity: 'max-age=31536000; includeSubDomains' }));
app.use(bodyLimit({ maxSize: 16 * 1024 }));
app.use(async (c, next) => {
  // Junto do SameSite=Strict, impede que um formulário de outro site grave dados.
  const writes = c.req.method === 'POST' || c.req.method === 'PUT';
  const json = c.req.header('Content-Type')?.startsWith('application/json');
  if (writes && !json) throw new HTTPException(415, { message: 'Envie os dados em JSON.' });
  await next();
  c.header('Cache-Control', 'no-store');
});

app.route('/auth', auth);
app.notFound((c) => c.json({ erro: 'Rota não encontrada.' }, 404));
app.onError(onError);

export default app;
```

- [ ] **Passo 5: Ver os testes passarem**

Rodar, na raiz:

```bash
npm test
npm run typecheck
```

Esperado: API com 8 testes e regras com 5; typecheck sem erros.

- [ ] **Passo 6: Registrar no CHANGELOG e commitar**

Em `CHANGELOG.md`, na seção **Não lançado**, sob `### Adicionado` (criar o título se não existir):

```markdown
- API com login por matrícula e senha, sessão no D1, limite de tentativas e troca de senha.
```

```bash
git add CHANGELOG.md package-lock.json wrangler.jsonc packages/db apps/api
git commit -m "feat: adiciona login e sessão no Worker" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 3: setores, turnos e regimes

**Arquivos:** criar `apps/api/src/cadastro.ts`, `apps/api/src/recursos.ts` e `apps/api/test/cadastros.test.ts`; alterar `apps/api/src/index.ts`.

**Interfaces — consome:** o que a Tarefa 2 produz. **Produz:** `assertOwned(db, tabela, orgId, ids)`; rotas `GET/POST /api/{setores,turnos,regimes}` e `PUT /api/{...}/:id`, com `atualizado_em` obrigatório no `PUT`; `regimes` recebe e devolve `turnos: string[]`.

- [ ] **Passo 1: Escrever os testes que falham**

`apps/api/test/cadastros.test.ts`:

```ts
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { PASSWORD, call, json, login, seedOrg, seedSector, seedSession, seedUser } from './helpers.ts';

type Row = { id: string; atualizado_em: string; turnos?: string[]; duracao_min?: number };

const regime = (turnos: string[]) => ({ nome: '6h', tipo: 'jornada', horas_dia_min: 360, max_dia_min: 720, turnos });
const night = { codigo: 'n', nome: 'Noite', inicio: '19:00', fim: '07:00', noturno: true, cor: 'verde' };

describe('permissões dos cadastros', () => {
  it.each(['setores', 'turnos', 'regimes'])('%s: sem sessão 401, funcionário 403, gestor só lê', async (name) => {
    expect((await call(`/${name}`)).status).toBe(401);
    const employee = await seedSession('funcionario');
    expect((await call(`/${name}`, { cookie: employee.cookie })).status).toBe(403);
    expect((await call(`/${name}`, { method: 'POST', cookie: employee.cookie, body: {} })).status).toBe(403);
    const manager = await seedSession('gestor');
    expect((await call(`/${name}`, { cookie: manager.cookie })).status).toBe(200);
    expect((await call(`/${name}`, { method: 'POST', cookie: manager.cookie, body: {} })).status).toBe(403);
    expect((await call(`/${name}/x`, { method: 'PUT', cookie: manager.cookie, body: {} })).status).toBe(403);
  });
});

describe('cadastros', () => {
  it('cria, edita, registra histórico e ignora org_id enviado', async () => {
    const { cookie, org } = await seedSession('admin');
    const res = await call('/setores', { method: 'POST', cookie, body: { nome: 'Cirurgia', cor: 'verde', org_id: 'outra' } });
    expect(res.status).toBe(201);
    const row = await json<Row>(res);
    const edited = await call(`/setores/${row.id}`, {
      method: 'PUT', cookie, body: { nome: 'Cirurgia', cor: 'azul', ativo: false, atualizado_em: row.atualizado_em },
    });
    expect(edited.status).toBe(200);
    const saved = await env.DB.prepare('SELECT org_id, ativo FROM setores WHERE id = ?').bind(row.id).first();
    expect(saved).toEqual({ org_id: org, ativo: 0 });
    const { results } = await env.DB.prepare('SELECT acao FROM historico WHERE entidade_id = ? ORDER BY criado_em')
      .bind(row.id)
      .all();
    expect(results.map((h) => h['acao'])).toEqual(['criar', 'editar']);
  });

  it('devolve 409 para gravação sobre dado mais novo, sem histórico', async () => {
    const { cookie } = await seedSession('admin');
    const row = await json<Row>(await call('/setores', { method: 'POST', cookie, body: { nome: 'A', cor: 'verde' } }));
    const body = { nome: 'B', cor: 'verde', atualizado_em: row.atualizado_em };
    expect((await call(`/setores/${row.id}`, { method: 'PUT', cookie, body })).status).toBe(200);
    expect((await call(`/setores/${row.id}`, { method: 'PUT', cookie, body })).status).toBe(409);
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM historico WHERE entidade_id = ?').bind(row.id).first();
    expect(count).toEqual({ n: 2 });
  });

  it('não deixa outra organização ler nem alterar', async () => {
    const a = await seedSession('admin');
    const b = await seedSession('admin');
    const row = await json<Row>(await call('/setores', { method: 'POST', cookie: a.cookie, body: { nome: 'A', cor: 'verde' } }));
    expect(await json<Row[]>(await call('/setores', { cookie: b.cookie }))).toEqual([]);
    const res = await call(`/setores/${row.id}`, {
      method: 'PUT', cookie: b.cookie, body: { nome: 'X', cor: 'verde', atualizado_em: row.atualizado_em },
    });
    expect(res.status).toBe(404);
  });

  it('calcula a duração do turno e liga turnos ao regime', async () => {
    const a = await seedSession('admin');
    const shift = await json<Row>(await call('/turnos', { method: 'POST', cookie: a.cookie, body: night }));
    expect(shift.duracao_min).toBe(720);
    const res = await call('/regimes', { method: 'POST', cookie: a.cookie, body: regime([shift.id]) });
    expect((await json<Row>(res)).turnos).toEqual([shift.id]);
    const b = await seedSession('admin');
    const foreign = await call('/regimes', { method: 'POST', cookie: b.cookie, body: regime([shift.id]) });
    expect(foreign.status).toBe(400);
  });

  it('responde 400 com a mensagem no campo para nome repetido e dados inválidos', async () => {
    const { cookie, org } = await seedSession('admin');
    await seedSector(org, 'Ambulatório');
    const repeated = await call('/setores', { method: 'POST', cookie, body: { nome: 'Ambulatório', cor: 'verde' } });
    expect(repeated.status).toBe(400);
    expect(await json(repeated)).toHaveProperty('campos.nome');
    const invalid = await call('/setores', { method: 'POST', cookie, body: { nome: '', cor: '#fff' } });
    expect(await json(invalid)).toMatchObject({ campos: { nome: expect.any(String), cor: expect.any(String) } });
  });
});

describe('senha inicial', () => {
  it('é obrigatória antes de usar o restante', async () => {
    const { org, ip } = await seedOrg();
    const admin = await seedUser(org, 'admin', true);
    const cookie = await login(admin.matricula, ip);
    expect((await call('/setores', { cookie })).status).toBe(403);
    const res = await call('/auth/senha', { method: 'POST', cookie, body: { atual: PASSWORD, nova: 'outra-senha-1' } });
    expect(res.status).toBe(204);
    expect((await call('/setores', { cookie })).status).toBe(200);
  });
});
```

Rodar, na raiz:

```bash
npm test -w apps/api
```

Esperado: FALHA com 404 nas rotas de cadastro.

- [ ] **Passo 2: Implementar**

`apps/api/src/cadastro.ts`:

```ts
import { Reader } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { historyStatement, newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { conflict, notFound } from './errors.ts';

export type Values = Record<string, string | number | null>;

/** Lista N:N gravada junto do registro (ex.: turnos de um regime). */
export interface Link {
  field: string;
  table: string;
  owner: string;
  target: string;
  targetTable: string;
}

export interface Resource {
  table: 'setores' | 'turnos' | 'regimes';
  columns: readonly string[];
  /** Coluna que não pode repetir dentro da organização. */
  unique: string;
  parse: (r: Reader) => Values;
  link?: Link;
}

/** Todos os ids, sem repetição, existem nesta organização. */
export async function assertOwned(db: D1Database, table: string, orgId: string, ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const marks = ids.map(() => '?').join(',');
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE org_id = ? AND id IN (${marks})`)
    .bind(orgId, ...ids)
    .first<{ n: number }>();
  return row?.n === ids.length;
}

export function cadastro({ table, columns, unique, parse, link }: Resource): Hono<AppContext> {
  const select = `SELECT id, ${columns.join(', ')}, ativo, atualizado_em FROM ${table}`;

  async function read(db: D1Database, session: Session, id?: string) {
    const where = id ? ' WHERE org_id = ? AND id = ?' : ' WHERE org_id = ? ORDER BY nome';
    const { results } = await db
      .prepare(select + where)
      .bind(...(id ? [session.org_id, id] : [session.org_id]))
      .all<Record<string, unknown>>();
    if (link) {
      const links = await db
        .prepare(`SELECT ${link.owner} AS owner, ${link.target} AS target FROM ${link.table} WHERE org_id = ?`)
        .bind(session.org_id)
        .all<{ owner: string; target: string }>();
      for (const row of results) row[link.field] = links.results.filter((l) => l.owner === row['id']).map((l) => l.target);
    }
    return results;
  }

  async function input(db: D1Database, session: Session, body: unknown, id = '') {
    const r = new Reader(body);
    const values: Values = { ...parse(r), ativo: r.flag('ativo', true) };
    const targets = link ? [...new Set(r.list(link.field).filter((v): v is string => typeof v === 'string'))] : [];
    if (link && !(await assertOwned(db, link.targetTable, session.org_id, targets))) r.fail(link.field, 'Item inválido.');
    // Conferido antes de gravar; a restrição UNIQUE do banco continua valendo para gravações simultâneas.
    const repeated = await db
      .prepare(`SELECT 1 AS found FROM ${table} WHERE org_id = ? AND ${unique} = ? AND id <> ?`)
      .bind(session.org_id, values[unique] ?? '', id)
      .first();
    if (repeated) r.fail(unique, 'Já existe um cadastro com este valor.');
    r.done();
    return { values, targets };
  }

  /** As linhas ligadas só mudam se o registro principal foi gravado com este `stamp`. */
  function linkStatements(db: D1Database, session: Session, id: string, targets: string[], stamp: string) {
    if (!link) return [];
    const guard = `EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND org_id = ? AND atualizado_em = ?)`;
    return [
      db.prepare(`DELETE FROM ${link.table} WHERE ${link.owner} = ? AND ${guard}`).bind(id, id, session.org_id, stamp),
      ...targets.map((target) =>
        db
          .prepare(
            `INSERT INTO ${link.table} (org_id, ${link.owner}, ${link.target}, criado_em, atualizado_em)
             SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
          )
          .bind(session.org_id, id, target, stamp, stamp, id, session.org_id, stamp),
      ),
    ];
  }

  const app = new Hono<AppContext>();
  app.use(requireSession);

  app.get('/', requireRole('admin', 'gestor'), async (c) => c.json(await read(c.env.DB, c.get('session'))));

  app.post('/', requireRole('admin'), async (c) => {
    const session = c.get('session');
    const db = c.env.DB;
    const { values, targets } = await input(db, session, await c.req.json().catch(() => null));
    const id = newId();
    const stamp = now();
    const names = Object.keys(values);
    await db.batch([
      db
        .prepare(
          `INSERT INTO ${table} (id, org_id, ${names.join(', ')}, criado_em, atualizado_em)
           VALUES (?, ?, ${names.map(() => '?').join(', ')}, ?, ?)`,
        )
        .bind(id, session.org_id, ...Object.values(values), stamp, stamp),
      ...linkStatements(db, session, id, targets, stamp),
      historyStatement(db, {
        table, id, session, action: 'criar', before: null,
        after: link ? { ...values, [link.field]: targets } : values, stamp,
      }),
    ]);
    return c.json((await read(db, session, id))[0], 201);
  });

  app.put('/:id', requireRole('admin'), async (c) => {
    const session = c.get('session');
    const db = c.env.DB;
    const id = c.req.param('id') ?? '';
    const [before] = await read(db, session, id);
    if (!before) throw notFound();
    const body = (await c.req.json().catch(() => null)) as { atualizado_em?: unknown } | null;
    const { values, targets } = await input(db, session, body, id);
    const seen = String(body?.atualizado_em);
    if (seen !== before['atualizado_em']) throw conflict();
    const stamp = now(seen);
    const names = Object.keys(values);
    const [update] = await db.batch([
      db
        .prepare(
          `UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(', ')}, atualizado_em = ?
           WHERE id = ? AND org_id = ? AND atualizado_em = ?`,
        )
        .bind(...Object.values(values), stamp, id, session.org_id, seen),
      ...linkStatements(db, session, id, targets, stamp),
      historyStatement(db, {
        table, id, session, action: 'editar', before,
        after: link ? { ...values, [link.field]: targets } : values, stamp,
      }),
    ]);
    if (!update.meta.changes) throw conflict();
    return c.json((await read(db, session, id))[0]);
  });

  return app;
}
```

`apps/api/src/recursos.ts`:

```ts
import { COLORS, REGIME_TYPES, shiftDuration } from '@qqerescala/regras';
import { cadastro } from './cadastro.ts';

export const setores = cadastro({
  table: 'setores',
  columns: ['nome', 'cor'],
  unique: 'nome',
  parse: (r) => ({ nome: r.text('nome'), cor: r.oneOf('cor', COLORS) }),
});

export const turnos = cadastro({
  table: 'turnos',
  columns: ['codigo', 'nome', 'inicio', 'fim', 'duracao_min', 'cruza_meia_noite', 'noturno', 'cor'],
  unique: 'codigo',
  parse: (r) => {
    const inicio = r.time('inicio');
    const fim = r.time('fim');
    return {
      codigo: r.text('codigo', 3).toUpperCase(),
      nome: r.text('nome'),
      inicio,
      fim,
      ...shiftDuration(String(inicio), String(fim)),
      noturno: r.flag('noturno', false),
      cor: r.oneOf('cor', COLORS),
    };
  },
});

export const regimes = cadastro({
  table: 'regimes',
  columns: ['nome', 'tipo', 'horas_dia_min', 'max_dia_min', 'plantoes_mes', 'descanso_min_h', 'max_dias_seguidos'],
  unique: 'nome',
  link: { field: 'turnos', table: 'regime_turnos', owner: 'regime_id', target: 'turno_id', targetTable: 'turnos' },
  parse: (r) => {
    const tipo = r.oneOf('tipo', REGIME_TYPES);
    return {
      nome: r.text('nome'),
      tipo,
      horas_dia_min: tipo === 'jornada' ? r.int('horas_dia_min', 60, 1440) : null,
      max_dia_min: r.int('max_dia_min', 60, 1440),
      plantoes_mes: tipo === 'plantao' ? r.int('plantoes_mes', 1, 31) : null,
      descanso_min_h: r.optionalInt('descanso_min_h', 0, 72),
      max_dias_seguidos: r.optionalInt('max_dias_seguidos', 1, 31),
    };
  },
});
```

`apps/api/src/index.ts`:

```ts
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { auth } from './auth.ts';
import type { AppContext } from './env.ts';
import { onError } from './errors.ts';
import { regimes, setores, turnos } from './recursos.ts';

const app = new Hono<AppContext>().basePath('/api');

app.use(secureHeaders({ strictTransportSecurity: 'max-age=31536000; includeSubDomains' }));
app.use(bodyLimit({ maxSize: 16 * 1024 }));
app.use(async (c, next) => {
  // Junto do SameSite=Strict, impede que um formulário de outro site grave dados.
  const writes = c.req.method === 'POST' || c.req.method === 'PUT';
  const json = c.req.header('Content-Type')?.startsWith('application/json');
  if (writes && !json) throw new HTTPException(415, { message: 'Envie os dados em JSON.' });
  await next();
  c.header('Cache-Control', 'no-store');
});

app.route('/auth', auth);
app.route('/setores', setores);
app.route('/turnos', turnos);
app.route('/regimes', regimes);
app.notFound((c) => c.json({ erro: 'Rota não encontrada.' }, 404));
app.onError(onError);

export default app;
```

- [ ] **Passo 3: Ver os testes passarem**

Rodar, na raiz:

```bash
npm test -w apps/api
npm run typecheck
```

Esperado: 17 testes passam; typecheck sem erros.

- [ ] **Passo 4: Registrar no CHANGELOG e commitar**

Em `CHANGELOG.md`, na seção **Não lançado**, sob `### Adicionado` (criar o título se não existir):

```markdown
- Cadastros de setores, turnos e regimes na API, com histórico e controle de concorrência.
```

```bash
git add CHANGELOG.md apps/api
git commit -m "feat: adiciona os cadastros de setores, turnos e regimes" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 4: funcionários

**Arquivos:** criar `apps/api/src/funcionarios.ts` e `apps/api/test/funcionarios.test.ts`; alterar `apps/api/src/index.ts`.

**Interfaces — consome:** `assertOwned`, `requireRole`, `historyStatement`, `hashPassword`, `randomPassword`, `randomInt`, `initials`. **Produz:** `GET/POST /api/funcionarios`, `GET/PUT /api/funcionarios/:id`, `POST /api/funcionarios/:id/senha`; campos `vinculos: {setor_id, principal}[]`, `setores_geridos: string[]` e, só na criação e na nova senha, `senha_inicial`.

- [ ] **Passo 1: Escrever os testes que falham**

`apps/api/test/funcionarios.test.ts`:

```ts
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { call, json, login, seedSector, seedSession, seedUser } from './helpers.ts';

interface Person {
  id: string;
  matricula: string;
  atualizado_em: string;
  senha_inicial: string;
}

const person = (extra: Record<string, unknown> = {}) => ({
  nome: 'Ana Souza', funcao: 'Técnica', perfil: 'funcionario', fim_de_semana: 'alternado', ...extra,
});

async function addSector(table: 'vinculos' | 'gestores_setor', org: string, userId: string, sector: string) {
  const stamp = new Date().toISOString();
  const column = table === 'vinculos' ? 'principal, ' : '';
  const value = table === 'vinculos' ? '1, ' : '';
  await env.DB.prepare(
    `INSERT INTO ${table} (org_id, funcionario_id, setor_id, ${column}criado_em, atualizado_em) VALUES (?, ?, ?, ${value}?, ?)`,
  )
    .bind(org, userId, sector, stamp, stamp)
    .run();
}

describe('funcionários', () => {
  it('gera matrícula e senha inicial, que precisa ser trocada', async () => {
    const { cookie, ip, org } = await seedSession('admin');
    const sector = await seedSector(org);
    const body = person({ vinculos: [{ setor_id: sector, principal: true }], senha_hash: 'x', trocar_senha: false });
    const res = await call('/funcionarios', { method: 'POST', cookie, body });
    expect(res.status).toBe(201);
    const created = await json<Person>(res);
    expect(created.matricula).toMatch(/^AS\d{3}$/);
    const first = await login(created.matricula, ip, created.senha_inicial);
    expect(await json(await call('/auth/eu', { cookie: first }))).toMatchObject({ trocar_senha: true });
    const history = await env.DB.prepare('SELECT depois FROM historico WHERE entidade_id = ?').bind(created.id).first();
    expect(String(history?.['depois'])).not.toContain('pbkdf2');
    expect(String(history?.['depois'])).not.toContain(created.senha_inicial);
  });

  it('exige um setor principal e setores da própria organização', async () => {
    const a = await seedSession('admin');
    const b = await seedSession('admin');
    const own = await seedSector(a.org);
    const foreign = await seedSector(b.org);
    for (const vinculos of [[{ setor_id: own, principal: false }], [{ setor_id: foreign, principal: true }]]) {
      const res = await call('/funcionarios', { method: 'POST', cookie: a.cookie, body: person({ vinculos }) });
      expect(res.status).toBe(400);
    }
  });

  it('mostra ao gestor só as pessoas dos setores dele', async () => {
    const { cookie, org, user } = await seedSession('gestor');
    const mine = await seedSector(org);
    const other = await seedSector(org);
    const inside = await seedUser(org, 'funcionario');
    const outside = await seedUser(org, 'funcionario');
    await addSector('gestores_setor', org, user.id, mine);
    await addSector('vinculos', org, inside.id, mine);
    await addSector('vinculos', org, outside.id, other);
    const list = await json<Person[]>(await call('/funcionarios', { cookie }));
    expect(list.map((p) => p.id)).toEqual([inside.id]);
    expect((await call(`/funcionarios/${outside.id}`, { cookie })).status).toBe(404);
    expect((await call('/funcionarios', { method: 'POST', cookie, body: person() })).status).toBe(403);
  });

  it('recusa o funcionário e quem não tem sessão', async () => {
    const { cookie, user } = await seedSession('funcionario');
    for (const path of ['/funcionarios', `/funcionarios/${user.id}`]) {
      expect((await call(path, { cookie })).status).toBe(403);
      expect((await call(path)).status).toBe(401);
    }
    expect((await call(`/funcionarios/${user.id}/senha`, { method: 'POST', cookie })).status).toBe(403);
  });

  it('não deixa outra organização ler, alterar ou gerar senha', async () => {
    const a = await seedSession('admin');
    const b = await seedSession('admin');
    const target = await seedUser(a.org, 'funcionario');
    expect((await call(`/funcionarios/${target.id}`, { cookie: b.cookie })).status).toBe(404);
    const body = person({ atualizado_em: 'x' });
    expect((await call(`/funcionarios/${target.id}`, { method: 'PUT', cookie: b.cookie, body })).status).toBe(404);
    const reset = await call(`/funcionarios/${target.id}/senha`, { method: 'POST', cookie: b.cookie, body: {} });
    expect(reset.status).toBe(404);
  });

  it('devolve 409 e mantém os vínculos quando o dado é antigo', async () => {
    const { cookie, org } = await seedSession('admin');
    const sector = await seedSector(org);
    const vinculos = [{ setor_id: sector, principal: true }];
    const created = await json<Person>(await call('/funcionarios', { method: 'POST', cookie, body: person({ vinculos }) }));
    const url = `/funcionarios/${created.id}`;
    const body = person({ vinculos, atualizado_em: created.atualizado_em });
    expect((await call(url, { method: 'PUT', cookie, body })).status).toBe(200);
    expect((await call(url, { method: 'PUT', cookie, body: { ...body, vinculos: [] } })).status).toBe(409);
    expect((await json<{ vinculos: unknown[] }>(await call(url, { cookie }))).vinculos).toEqual(vinculos);
  });

  it('não deixa inativar nem rebaixar o último administrador', async () => {
    const { cookie, user } = await seedSession('admin');
    const current = await json<Person>(await call(`/funcionarios/${user.id}`, { cookie }));
    for (const change of [{ perfil: 'gestor' }, { perfil: 'admin', ativo: false }]) {
      const body = person({ ...change, atualizado_em: current.atualizado_em });
      const res = await call(`/funcionarios/${user.id}`, { method: 'PUT', cookie, body });
      expect(res.status).toBe(400);
    }
  });

  it('inativar e gerar nova senha encerram as sessões', async () => {
    const { cookie, org, ip } = await seedSession('admin');
    const target = await seedUser(org, 'funcionario');
    const session = await login(target.matricula, ip);
    const reset = await call(`/funcionarios/${target.id}/senha`, { method: 'POST', cookie, body: {} });
    expect(reset.status).toBe(200);
    expect((await call('/auth/eu', { cookie: session })).status).toBe(401);
    const again = await login(target.matricula, ip, (await json<Person>(reset)).senha_inicial);
    const current = await json<Person>(await call(`/funcionarios/${target.id}`, { cookie }));
    const body = person({ ativo: false, atualizado_em: current.atualizado_em });
    expect((await call(`/funcionarios/${target.id}`, { method: 'PUT', cookie, body })).status).toBe(200);
    expect((await call('/auth/eu', { cookie: again })).status).toBe(401);
  });
});
```

Rodar, na raiz:

```bash
npm test -w apps/api
```

Esperado: FALHA com 404 em `/api/funcionarios`.

- [ ] **Passo 2: Implementar**

`apps/api/src/funcionarios.ts`:

```ts
import { Reader, ROLES, WEEKEND, initials } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { assertOwned } from './cadastro.ts';
import { historyStatement, newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { conflict, notFound } from './errors.ts';
import { hashPassword, randomInt, randomPassword } from './security.ts';

const COLUMNS = [
  'nome', 'funcao', 'perfil', 'regime_id', 'fim_de_semana', 'max_fds_mes', 'plantoes_mes', 'escalavel', 'ativo',
] as const;

interface Vinculo {
  setor_id: string;
  principal: boolean;
}

interface Funcionario {
  id: string;
  matricula: string;
  atualizado_em: string;
  vinculos: Vinculo[];
  setores_geridos: string[];
  [field: string]: unknown;
}

/** O gestor só enxerga quem tem vínculo com um setor que ele administra. */
async function read(db: D1Database, session: Session, id?: string): Promise<Funcionario[]> {
  const where = ['f.org_id = ?1'];
  const binds: string[] = [session.org_id];
  if (session.perfil !== 'admin') {
    binds.push(session.id);
    where.push(`EXISTS (SELECT 1 FROM vinculos v JOIN gestores_setor g ON g.setor_id = v.setor_id AND g.org_id = v.org_id
      WHERE v.funcionario_id = f.id AND v.org_id = f.org_id AND g.funcionario_id = ?${binds.length})`);
  }
  if (id) {
    binds.push(id);
    where.push(`f.id = ?${binds.length}`);
  }
  const [people, links, managed] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT f.id, f.matricula, ${COLUMNS.map((c) => `f.${c}`).join(', ')}, f.atualizado_em
         FROM funcionarios f WHERE ${where.join(' AND ')} ORDER BY f.nome`,
      )
      .bind(...binds),
    db.prepare('SELECT funcionario_id, setor_id, principal FROM vinculos WHERE org_id = ?').bind(session.org_id),
    db.prepare('SELECT funcionario_id, setor_id FROM gestores_setor WHERE org_id = ?').bind(session.org_id),
  ]);
  return people.results.map((p) => ({
    ...(p as unknown as Funcionario),
    vinculos: links.results
      .filter((l) => l['funcionario_id'] === p['id'])
      .map((l) => ({ setor_id: String(l['setor_id']), principal: !!l['principal'] })),
    setores_geridos: managed.results.filter((g) => g['funcionario_id'] === p['id']).map((g) => String(g['setor_id'])),
  }));
}

async function input(db: D1Database, session: Session, body: unknown) {
  const r = new Reader(body);
  const values = {
    nome: r.text('nome'),
    funcao: r.text('funcao'),
    perfil: r.oneOf('perfil', ROLES),
    regime_id: r.optionalId('regime_id'),
    fim_de_semana: r.oneOf('fim_de_semana', WEEKEND),
    max_fds_mes: r.optionalInt('max_fds_mes', 0, 5),
    plantoes_mes: r.optionalInt('plantoes_mes', 1, 31),
    escalavel: r.flag('escalavel', true),
    ativo: r.flag('ativo', true),
  };
  const vinculos = r.list('vinculos').map((v) => {
    const link = (v ?? {}) as Partial<Vinculo>;
    return { setor_id: String(link.setor_id), principal: link.principal === true };
  });
  const managed =
    values.perfil === 'gestor'
      ? [...new Set(r.list('setores_geridos').filter((v): v is string => typeof v === 'string'))]
      : [];

  if (vinculos.length && vinculos.filter((v) => v.principal).length !== 1) r.fail('vinculos', 'Marque um setor principal.');
  const sectors = vinculos.map((v) => v.setor_id);
  if (!(await assertOwned(db, 'setores', session.org_id, sectors))) r.fail('vinculos', 'Setor inválido ou repetido.');
  if (!(await assertOwned(db, 'setores', session.org_id, managed))) r.fail('setores_geridos', 'Setor inválido.');
  if (values.regime_id && !(await assertOwned(db, 'regimes', session.org_id, [values.regime_id]))) {
    r.fail('regime_id', 'Regime inválido.');
  }
  r.done();
  return { values, vinculos, managed };
}

function linkStatements(db: D1Database, session: Session, id: string, vinculos: Vinculo[], managed: string[], stamp: string) {
  const guard = 'EXISTS (SELECT 1 FROM funcionarios WHERE id = ? AND org_id = ? AND atualizado_em = ?)';
  const bound = [id, session.org_id, stamp] as const;
  return [
    db.prepare(`DELETE FROM vinculos WHERE funcionario_id = ? AND ${guard}`).bind(id, ...bound),
    db.prepare(`DELETE FROM gestores_setor WHERE funcionario_id = ? AND ${guard}`).bind(id, ...bound),
    ...vinculos.map((v) =>
      db
        .prepare(
          `INSERT INTO vinculos (org_id, funcionario_id, setor_id, principal, criado_em, atualizado_em)
           SELECT ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(session.org_id, id, v.setor_id, v.principal ? 1 : 0, stamp, stamp, ...bound),
    ),
    ...managed.map((setor) =>
      db
        .prepare(
          `INSERT INTO gestores_setor (org_id, funcionario_id, setor_id, criado_em, atualizado_em)
           SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(session.org_id, id, setor, stamp, stamp, ...bound),
    ),
  ];
}

export const funcionarios = new Hono<AppContext>();
funcionarios.use(requireSession);

funcionarios.get('/', requireRole('admin', 'gestor'), async (c) => c.json(await read(c.env.DB, c.get('session'))));

funcionarios.get('/:id', requireRole('admin', 'gestor'), async (c) => {
  const [person] = await read(c.env.DB, c.get('session'), c.req.param('id') ?? '');
  if (!person) throw notFound();
  return c.json(person);
});

funcionarios.post('/', requireRole('admin'), async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const { values, vinculos, managed } = await input(db, session, await c.req.json().catch(() => null));
  const id = newId();
  const stamp = now();
  const senha = randomPassword();
  const hash = await hashPassword(senha);
  const prefix = initials(values.nome);

  // A matrícula é única no banco: em caso de colisão, sorteia outra.
  for (let attempt = 0; attempt < 20; attempt++) {
    const matricula = prefix + String(randomInt(1000)).padStart(3, '0');
    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO funcionarios (id, org_id, matricula, senha_hash, ${COLUMNS.join(', ')}, criado_em, atualizado_em)
             VALUES (?, ?, ?, ?, ${COLUMNS.map(() => '?').join(', ')}, ?, ?)`,
          )
          .bind(id, session.org_id, matricula, hash, ...COLUMNS.map((k) => values[k]), stamp, stamp),
        ...linkStatements(db, session, id, vinculos, managed, stamp),
        historyStatement(db, {
          table: 'funcionarios', id, session, action: 'criar', before: null,
          after: { matricula, ...values, vinculos, setores_geridos: managed }, stamp,
        }),
      ]);
      return c.json({ ...(await read(db, session, id))[0], senha_inicial: senha }, 201);
    } catch (error) {
      if (!String(error).includes('funcionarios.matricula')) throw error;
    }
  }
  throw new Error('Sem matrícula livre');
});

funcionarios.put('/:id', requireRole('admin'), async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  const [before] = await read(db, session, id);
  if (!before) throw notFound();
  const body = (await c.req.json().catch(() => null)) as { atualizado_em?: unknown } | null;
  const { values, vinculos, managed } = await input(db, session, body);
  if (body?.atualizado_em !== before.atualizado_em) throw conflict();
  const stamp = now(before.atualizado_em);
  const keepsAdmin = values.perfil === 'admin' && values.ativo === 1;

  // A trava do último administrador fica no próprio UPDATE, para valer com gravações simultâneas.
  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE funcionarios SET ${COLUMNS.map((k) => `${k} = ?`).join(', ')}, atualizado_em = ?
         WHERE id = ? AND org_id = ? AND atualizado_em = ?
           AND (? = 1 OR perfil <> 'admin' OR ativo = 0 OR EXISTS (
             SELECT 1 FROM funcionarios o WHERE o.org_id = ? AND o.id <> ? AND o.perfil = 'admin' AND o.ativo = 1))`,
      )
      .bind(
        ...COLUMNS.map((k) => values[k]), stamp, id, session.org_id, before.atualizado_em,
        keepsAdmin ? 1 : 0, session.org_id, id,
      ),
    ...linkStatements(db, session, id, vinculos, managed, stamp),
    db
      .prepare(
        `DELETE FROM sessoes WHERE funcionario_id = ?
         AND EXISTS (SELECT 1 FROM funcionarios WHERE id = ? AND org_id = ? AND atualizado_em = ? AND ativo = 0)`,
      )
      .bind(id, id, session.org_id, stamp),
    historyStatement(db, {
      table: 'funcionarios', id, session, action: 'editar', before,
      after: { ...values, vinculos, setores_geridos: managed }, stamp,
    }),
  ]);

  if (!update.meta.changes) {
    const [current] = await read(db, session, id);
    if (current?.atualizado_em !== before.atualizado_em) throw conflict();
    const r = new Reader({});
    r.fail('perfil', 'Este é o último administrador ativo.');
    r.done();
  }
  return c.json((await read(db, session, id))[0]);
});

funcionarios.post('/:id/senha', requireRole('admin'), async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  const [person] = await read(db, session, id);
  if (!person) throw notFound();
  const senha = randomPassword();
  const stamp = now(person.atualizado_em);
  await db.batch([
    db
      .prepare('UPDATE funcionarios SET senha_hash = ?, trocar_senha = 1, atualizado_em = ? WHERE id = ? AND org_id = ?')
      .bind(await hashPassword(senha), stamp, id, session.org_id),
    db.prepare('DELETE FROM sessoes WHERE funcionario_id = ? AND org_id = ?').bind(id, session.org_id),
    db.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(`m:${person.matricula}`),
    historyStatement(db, { table: 'funcionarios', id, session, action: 'senha', before: null, after: null, stamp }),
  ]);
  return c.json({ senha_inicial: senha });
});
```

`apps/api/src/index.ts`:

```ts
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { auth } from './auth.ts';
import type { AppContext } from './env.ts';
import { onError } from './errors.ts';
import { funcionarios } from './funcionarios.ts';
import { regimes, setores, turnos } from './recursos.ts';

const app = new Hono<AppContext>().basePath('/api');

app.use(secureHeaders({ strictTransportSecurity: 'max-age=31536000; includeSubDomains' }));
app.use(bodyLimit({ maxSize: 16 * 1024 }));
app.use(async (c, next) => {
  // Junto do SameSite=Strict, impede que um formulário de outro site grave dados.
  const writes = c.req.method === 'POST' || c.req.method === 'PUT';
  const json = c.req.header('Content-Type')?.startsWith('application/json');
  if (writes && !json) throw new HTTPException(415, { message: 'Envie os dados em JSON.' });
  await next();
  c.header('Cache-Control', 'no-store');
});

app.route('/auth', auth);
app.route('/funcionarios', funcionarios);
app.route('/setores', setores);
app.route('/turnos', turnos);
app.route('/regimes', regimes);
app.notFound((c) => c.json({ erro: 'Rota não encontrada.' }, 404));
app.onError(onError);

export default app;
```

- [ ] **Passo 3: Ver os testes passarem**

Rodar, na raiz:

```bash
npm test -w apps/api
npm run typecheck
```

Esperado: 25 testes passam; typecheck sem erros.

- [ ] **Passo 4: Registrar no CHANGELOG e commitar**

Em `CHANGELOG.md`, na seção **Não lançado**, sob `### Adicionado` (criar o título se não existir):

```markdown
- Cadastro de funcionários na API, com matrícula automática, senha inicial, vínculos e setores do gestor.
```

```bash
git add CHANGELOG.md apps/api
git commit -m "feat: adiciona o cadastro de funcionários" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 5: primeiro administrador

**Arquivos:** criar `packages/db/scripts/criar-admin.ts`. Os scripts `db:local` e `criar-admin` já estão no `package.json` da raiz.

**Interfaces — consome:** `hashPassword`, `randomPassword`, `randomInt` e `initials`. O Node 24 executa o `.ts` direto, por isso `security.ts` e `matricula.ts` não importam nada.

- [ ] **Passo 1: Implementar**

`packages/db/scripts/criar-admin.ts`:

```ts
// Cria a organização (se faltar) e um administrador com senha inicial aleatória.
// Uso, na raiz: npm run criar-admin -- "Nome Completo" [--remote]
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, randomInt, randomPassword } from '../../../apps/api/src/security.ts';
import { initials } from '../../regras/src/matricula.ts';

const args = process.argv.slice(2);
const target = args.includes('--remote') ? '--remote' : '--local';
const name = args.find((a) => !a.startsWith('--'))?.trim();
if (!name) throw new Error('Informe o nome: npm run criar-admin -- "Nome Completo"');

const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;
const stamp = quote(new Date().toISOString());
const matricula = initials(name) + String(randomInt(1000)).padStart(3, '0');
const senha = randomPassword();
const sql = `
INSERT INTO organizacoes (id, nome, criado_em, atualizado_em)
  SELECT ${quote(randomUUID())}, 'Minha organização', ${stamp}, ${stamp}
  WHERE NOT EXISTS (SELECT 1 FROM organizacoes);
INSERT INTO funcionarios (id, org_id, matricula, nome, funcao, perfil, fim_de_semana, escalavel, senha_hash, trocar_senha, criado_em, atualizado_em)
  SELECT ${quote(randomUUID())}, id, ${quote(matricula)}, ${quote(name)}, 'Administrador', 'admin', 'nao', 0,
    ${quote(await hashPassword(senha))}, 1, ${stamp}, ${stamp}
  FROM organizacoes LIMIT 1;
`;

const root = fileURLToPath(new URL('../../..', import.meta.url));
const file = join(tmpdir(), `criar-admin-${randomUUID()}.sql`);
writeFileSync(file, sql);
try {
  execFileSync(
    process.execPath,
    [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', 'DB', target, '--yes', '--file', file],
    { cwd: root, stdio: 'inherit' },
  );
} finally {
  rmSync(file, { force: true });
}
console.log(`\nMatrícula: ${matricula}\nSenha inicial (anote, não será exibida de novo): ${senha}\n`);
```

- [ ] **Passo 2: Conferir no banco local**

Rodar, na raiz:

```bash
npm run db:local
npm run criar-admin -- "Maria D'Ávila"
```

Esperado: a migration `0001_base.sql` aplicada e, ao fim, a matrícula (`MD` e 3 dígitos) e a senha inicial.

- [ ] **Passo 3: Registrar no CHANGELOG e commitar**

Em `CHANGELOG.md`, na seção **Não lançado**, sob `### Adicionado` (criar o título se não existir):

```markdown
- Comando `npm run criar-admin` para o primeiro administrador.
```

```bash
git add CHANGELOG.md packages/db
git commit -m "feat: adiciona o comando do primeiro administrador" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 6: app, login e navegação

**Arquivos:** criar `apps/web/`.

**Interfaces — consome:** rotas `/api/auth/*`, `Me`, `Role`. **Produz:** `Session` (`me`, `load`, `login`, `changePassword`, `logout`), `toFailure(erro): {erro, campos}`, `guard` e `redirectFor(me, path, roles?)`; classes globais `card`, `item`, `primary`, `row`, `error`, `warn`.

- [ ] **Passo 1: Gerar o projeto**

```bash
cd apps
npx -y @angular/cli@21 new web --defaults --skip-git --skip-install --style=css --ssr=false --zoneless --ai-config=none
cd web
rm -rf .vscode .editorconfig README.md src/app/app.html src/app/app.css src/app/app.spec.ts
cd ../..
```

- [ ] **Passo 2: Substituir a configuração**

`apps/web/package.json`:

```json
{
  "name": "@qqerescala/web",
  "version": "0.1.0",
  "scripts": {
    "start": "ng serve",
    "build": "ng build",
    "test": "ng test --watch=false",
    "typecheck": "ngc -p tsconfig.app.json --noEmit && tsc -p tsconfig.spec.json --noEmit"
  },
  "private": true,
  "dependencies": {
    "@angular/common": "^21.2.0",
    "@angular/compiler": "^21.2.0",
    "@angular/core": "^21.2.0",
    "@angular/forms": "^21.2.0",
    "@angular/platform-browser": "^21.2.0",
    "@angular/router": "^21.2.0",
    "rxjs": "~7.8.0",
    "tslib": "^2.3.0",
    "@fontsource/nunito": "^5.0.0",
    "@qqerescala/regras": "*"
  },
  "devDependencies": {
    "@angular/build": "^21.2.34",
    "@angular/cli": "^21.2.34",
    "@angular/compiler-cli": "^21.2.0",
    "jsdom": "^28.0.0",
    "typescript": "~5.9.2",
    "vitest": "^4.0.8"
  }
}
```

`apps/web/angular.json`:

```json
{
  "$schema": "./node_modules/@angular/cli/lib/config/schema.json",
  "version": 1,
  "cli": {
    "packageManager": "npm"
  },
  "newProjectRoot": "projects",
  "projects": {
    "web": {
      "projectType": "application",
      "schematics": {},
      "root": "",
      "sourceRoot": "src",
      "prefix": "app",
      "architect": {
        "build": {
          "builder": "@angular/build:application",
          "options": {
            "browser": "src/main.ts",
            "tsConfig": "tsconfig.app.json",
            "assets": [
              {
                "glob": "**/*",
                "input": "public"
              }
            ],
            "styles": [
              "src/styles.css"
            ]
          },
          "configurations": {
            "production": {
              "budgets": [
                {
                  "type": "initial",
                  "maximumWarning": "500kB",
                  "maximumError": "1MB"
                },
                {
                  "type": "anyComponentStyle",
                  "maximumWarning": "4kB",
                  "maximumError": "8kB"
                }
              ],
              "outputHashing": "all",
              "optimization": {
                "scripts": true,
                "styles": {
                  "minify": true,
                  "inlineCritical": false
                },
                "fonts": false
              }
            },
            "development": {
              "optimization": false,
              "extractLicenses": false,
              "sourceMap": true
            }
          },
          "defaultConfiguration": "production"
        },
        "serve": {
          "builder": "@angular/build:dev-server",
          "configurations": {
            "production": {
              "buildTarget": "web:build:production"
            },
            "development": {
              "buildTarget": "web:build:development"
            }
          },
          "defaultConfiguration": "development",
          "options": {
            "proxyConfig": "proxy.conf.json"
          }
        },
        "test": {
          "builder": "@angular/build:unit-test"
        }
      }
    }
  }
}
```

`apps/web/tsconfig.json`:

```json
/* To learn more about Typescript configuration file: https://www.typescriptlang.org/docs/handbook/tsconfig-json.html. */
/* To learn more about Angular compiler options: https://angular.dev/reference/configs/angular-compiler-options. */
{
  "compileOnSave": false,
  "compilerOptions": {
    "strict": true,
    "noImplicitOverride": true,
    "noPropertyAccessFromIndexSignature": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "experimentalDecorators": true,
    "importHelpers": true,
    "target": "ES2022",
    "module": "preserve"
  },
  "angularCompilerOptions": {
    "enableI18nLegacyMessageIdFormat": false,
    "strictInjectionParameters": true,
    "strictInputAccessModifiers": true,
    "strictTemplates": true
  },
  "files": [],
  "references": [
    {
      "path": "./tsconfig.app.json"
    },
    {
      "path": "./tsconfig.spec.json"
    }
  ]
}
```

`apps/web/proxy.conf.json`:

```json
{ "/api": { "target": "http://localhost:8787" } }
```

`apps/web/public/_headers` (cabeçalhos dos estáticos, que não passam pelo Worker):

```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Permissions-Policy: camera=(), microphone=(), geolocation=()
```

A `inlineCritical` fica desligada porque o CSS crítico embutido usa um manipulador `onload` que a CSP bloqueia.

- [ ] **Passo 3: Escrever o teste que falha**

`apps/web/src/app/core/guard.spec.ts`:

```ts
import type { Me } from '@qqerescala/regras';
import { redirectFor } from './guard';

const me = (extra: Partial<Me> = {}): Me => ({
  id: '1', nome: 'Ana', matricula: 'AS482', perfil: 'funcionario', trocar_senha: false, ...extra,
});

describe('redirectFor', () => {
  it('manda quem não tem sessão para o login', () => {
    expect(redirectFor(null, '')).toBe('/entrar');
  });
  it('prende na troca de senha enquanto ela for obrigatória', () => {
    expect(redirectFor(me({ trocar_senha: true }), '')).toBe('/senha');
    expect(redirectFor(me({ trocar_senha: true }), 'senha')).toBeNull();
  });
  it('tira o funcionário das telas de cadastro', () => {
    expect(redirectFor(me(), 'cadastros/setores', ['admin', 'gestor'])).toBe('/');
    expect(redirectFor(me({ perfil: 'gestor' }), 'cadastros/setores', ['admin', 'gestor'])).toBeNull();
  });
});
```

Rodar, na raiz:

```bash
npm install
npm test -w apps/web
```

Esperado: FALHA, porque `./guard` não existe.

- [ ] **Passo 4: Implementar**

`apps/web/src/index.html`:

```html
<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Escala da equipe</title>
  <base href="/">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/x-icon" href="favicon.ico">
</head>
<body>
  <app-root></app-root>
</body>
</html>
```

`apps/web/src/styles.css`:

```css
@import '@fontsource/nunito/500.css';
@import '@fontsource/nunito/700.css';
@import '@fontsource/nunito/800.css';

/* Identidade provisória: os únicos hexadecimais do app ficam aqui. */
:root {
  --verde: #1b5e3a;
  --azul: #1f4fa0;
  --dourado: #c9a13b;
  --areia: #faf6ee;
  --tinta: #1d2b24;
  --branco: #ffffff;
  --borda: #e6dfcf;
  --suave: #55645b;
  --ok: #dcefe3;
  --aviso: #fbf1d6;
  --erro: #fbe0dc;
  --erro-texto: #9b2c1f;
}

* { box-sizing: border-box; }
body { margin: 0; background: var(--areia); color: var(--tinta); font: 500 16px/1.4 Nunito, system-ui, sans-serif; }
h1 { font-size: 22px; font-weight: 800; margin: 0; }

header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px; background: var(--verde); color: var(--branco); border-bottom: 4px solid var(--dourado); }
header a, header button { color: var(--branco); background: none; border: 0; }
header a.on { background: var(--branco); color: var(--verde); }
main { max-width: 640px; margin: 0 auto; padding: 16px; display: grid; gap: 12px; }

a, button { font: inherit; font-weight: 800; }
a { color: var(--azul); }
button, .btn, header a, .item { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 14px; border-radius: 12px; text-decoration: none; cursor: pointer; }
button { border: 2px solid var(--azul); background: var(--branco); color: var(--azul); }
button.primary { background: var(--azul); color: var(--branco); }
button:disabled { opacity: .6; cursor: default; }

input, select { width: 100%; min-height: 44px; padding: 0 12px; border: 1.5px solid var(--borda); border-radius: 12px; background: var(--branco); color: var(--tinta); font: inherit; }
input[type='checkbox'], input[type='radio'] { width: 22px; min-height: 22px; accent-color: var(--verde); }
label { display: grid; gap: 4px; font-weight: 700; color: var(--suave); }
label.row, .row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; min-height: 44px; }
fieldset { border: 1px solid var(--borda); border-radius: 12px; display: grid; gap: 4px; }

.card { background: var(--branco); border: 1px solid var(--borda); border-radius: 16px; padding: 14px; display: grid; gap: 12px; }
.item { width: 100%; justify-content: space-between; border: 1px solid var(--borda); background: var(--branco); color: var(--tinta); }
.error { background: var(--erro); color: var(--erro-texto); border-radius: 10px; padding: 8px 12px; margin: 0; }
.ok { background: var(--ok); border-radius: 10px; padding: 8px 12px; margin: 0; }
.warn { background: var(--aviso); border-radius: 10px; padding: 8px 12px; margin: 0; }

@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
```

`apps/web/src/app/app.ts`:

```ts
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<router-outlet />',
})
export class App {}
```

`apps/web/src/app/app.config.ts`:

```ts
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { type ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { unauthorized } from './core/unauthorized';

export const appConfig: ApplicationConfig = {
  providers: [provideBrowserGlobalErrorListeners(), provideHttpClient(withInterceptors([unauthorized])), provideRouter(routes, withComponentInputBinding())],
};
```

`apps/web/src/app/app.routes.ts`:

```ts
import type { Routes } from '@angular/router';
import { guard } from './core/guard';
import { Login } from './pages/login';

export const routes: Routes = [
  { path: 'entrar', component: Login },
  { path: 'senha', canActivate: [guard], loadComponent: () => import('./pages/password').then((m) => m.Password) },
  {
    path: '',
    loadComponent: () => import('./pages/shell').then((m) => m.Shell),
    children: [
      { path: '', canActivate: [guard], loadComponent: () => import('./pages/home').then((m) => m.Home) },
    ],
  },
  { path: '**', redirectTo: '' },
];
```

`apps/web/src/app/core/session.ts`:

```ts
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type { Me } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';

export interface ApiFailure {
  erro: string;
  campos: Record<string, string>;
}

export function toFailure(error: unknown): ApiFailure {
  const body = error instanceof HttpErrorResponse ? (error.error as Partial<ApiFailure> | null) : null;
  return { erro: body?.erro ?? 'Sem conexão. Tente de novo.', campos: body?.campos ?? {} };
}

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly http = inject(HttpClient);
  /** `undefined` enquanto não se sabe; `null` sem sessão. */
  readonly me = signal<Me | null | undefined>(undefined);

  async load(): Promise<Me | null> {
    const current = this.me();
    if (current !== undefined) return current;
    const me = await firstValueFrom(this.http.get<Me>('/api/auth/eu')).catch(() => null);
    this.me.set(me);
    return me;
  }

  async login(matricula: string, senha: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/login', { matricula, senha }));
    this.me.set(undefined);
    await this.load();
  }

  async changePassword(atual: string, nova: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/senha', { atual, nova }));
    this.me.set(undefined);
    await this.load();
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/logout', {}));
    this.me.set(null);
  }
}
```

`apps/web/src/app/core/guard.ts`:

```ts
import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { Me, Role } from '@qqerescala/regras';
import { Session } from './session';

/** Para onde mandar quem não pode ver a rota; `null` libera. A autorização de verdade é do Worker. */
export function redirectFor(me: Me | null, path: string, roles?: readonly Role[]): string | null {
  if (!me) return '/entrar';
  if (me.trocar_senha && path !== 'senha') return '/senha';
  if (roles && !roles.includes(me.perfil)) return '/';
  return null;
}

export const guard: CanActivateFn = async (route) => {
  const router = inject(Router);
  const me = await inject(Session).load();
  const roles = route.data['roles'] as Role[] | undefined;
  const target = redirectFor(me, route.routeConfig?.path ?? '', roles);
  return target ? router.parseUrl(target) : true;
};
```

`apps/web/src/app/core/unauthorized.ts`:

```ts
import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { Session } from './session';

/** Sessão encerrada no meio do uso: volta para o login. */
export const unauthorized: HttpInterceptorFn = (request, next) => {
  const session = inject(Session);
  const router = inject(Router);
  return next(request).pipe(
    catchError((error: unknown) => {
      const expired = error instanceof HttpErrorResponse && error.status === 401;
      if (expired && !/\/api\/auth\/(login|eu)$/.test(request.url)) {
        session.me.set(null);
        void router.navigateByUrl('/entrar');
      }
      return throwError(() => error);
    }),
  );
};
```

`apps/web/src/app/pages/login.ts`:

```ts
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Session, toFailure } from '../core/session';

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Escala da equipe</h1>
      <form class="card" (submit)="submit($event, matricula.value, senha.value)">
        <label>Matrícula <input #matricula name="matricula" autocomplete="username" autocapitalize="characters" required /></label>
        <label>Senha <input #senha name="senha" type="password" autocomplete="current-password" required /></label>
        @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        <button class="primary" type="submit" [disabled]="busy()">Entrar</button>
        <p>Primeiro acesso ou senha esquecida? Fale com a gestão do seu setor.</p>
      </form>
    </main>
  `,
})
export class Login {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly error = signal('');
  readonly busy = signal(false);

  async submit(event: Event, matricula: string, senha: string): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.error.set('');
    try {
      await this.session.login(matricula.trim(), senha);
      await this.router.navigateByUrl('/');
    } catch (failure) {
      this.error.set(toFailure(failure).erro);
    } finally {
      this.busy.set(false);
    }
  }
}
```

`apps/web/src/app/pages/password.ts`:

```ts
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { type ApiFailure, Session, toFailure } from '../core/session';

@Component({
  selector: 'app-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Trocar senha</h1>
      @if (session.me()?.trocar_senha) { <p class="warn">Troque a senha inicial para continuar.</p> }
      <form class="card" (submit)="submit($event, atual.value, nova.value)">
        <label>Senha atual <input #atual type="password" autocomplete="current-password" required /></label>
        @if (failure()?.campos?.['atual']; as message) { <p class="error">{{ message }}</p> }
        <label>Senha nova (8 caracteres ou mais) <input #nova type="password" autocomplete="new-password" required /></label>
        @if (failure()?.campos?.['nova']; as message) { <p class="error">{{ message }}</p> }
        @if (failure(); as f) { <p class="error" role="alert">{{ f.erro }}</p> }
        <button class="primary" type="submit">Salvar senha</button>
        <button type="button" (click)="leave()">Sair</button>
      </form>
    </main>
  `,
})
export class Password {
  readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly failure = signal<ApiFailure | null>(null);

  async submit(event: Event, atual: string, nova: string): Promise<void> {
    event.preventDefault();
    this.failure.set(null);
    try {
      await this.session.changePassword(atual, nova);
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.failure.set(toFailure(error));
    }
  }

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
```

`apps/web/src/app/pages/shell.ts`:

```ts
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Session } from '../core/session';

@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <a routerLink="/">Início</a>
      @if (manages()) {
        @for (link of links; track link.path) {
          <a [routerLink]="link.path" routerLinkActive="on">{{ link.label }}</a>
        }
      }
      <a routerLink="/senha">Senha</a>
      <button type="button" (click)="leave()">Sair</button>
    </header>
    <router-outlet />
  `,
})
export class Shell {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  readonly manages = computed(() => this.session.me()?.perfil !== 'funcionario');
  readonly links = [
    { path: '/cadastros/funcionarios', label: 'Funcionários' },
    { path: '/cadastros/setores', label: 'Setores' },
    { path: '/cadastros/turnos', label: 'Turnos' },
    { path: '/cadastros/regimes', label: 'Regimes' },
  ];

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
```

`apps/web/src/app/pages/home.ts`:

```ts
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Session } from '../core/session';

@Component({
  selector: 'app-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      @if (session.me(); as me) {
        <h1>Olá, {{ me.nome }}</h1>
        <p class="card">
          @if (me.perfil === 'funcionario') { Sua escala aparecerá aqui quando for publicada. }
          @else { Use o menu para os cadastros. A escala do mês chega na próxima etapa. }
        </p>
      }
    </main>
  `,
})
export class Home {
  readonly session = inject(Session);
}
```

- [ ] **Passo 5: Testar e compilar**

Rodar, na raiz:

```bash
npm test -w apps/web
npm run build
npm run typecheck
```

Esperado: 3 testes passam; build em `apps/web/dist/web/browser`; typecheck sem erros.

- [ ] **Passo 6: Conferir no navegador**

Em dois terminais, na raiz: `npm run dev` (porta 8787) e `npm run dev:web` (porta 4200). Em `http://localhost:4200`, a 390px de largura:

1. Entrar com o administrador da Tarefa 5 leva à troca de senha, sem acesso ao resto.
2. Depois da troca, aparece o início com o menu.
3. “Sair” volta ao login; 5 senhas erradas mostram o aviso de bloqueio.
4. O console do navegador não mostra erro de CSP em `http://localhost:8787`.

- [ ] **Passo 7: Registrar no CHANGELOG e commitar**

Em `CHANGELOG.md`, na seção **Não lançado**, sob `### Adicionado` (criar o título se não existir):

```markdown
- App em Angular com login, troca de senha e navegação por perfil.
```

```bash
git add CHANGELOG.md package-lock.json apps/web
git commit -m "feat: adiciona o app com login e navegação" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 7: telas de cadastro

**Arquivos:** criar `apps/web/src/app/registry/`; alterar `apps/web/src/app/app.routes.ts`.

**Interfaces — consome:** `Session`, `toFailure`, `guard` e as rotas das Tarefas 3 e 4.

- [ ] **Passo 1: Escrever o teste que falha**

`apps/web/src/app/registry/model.spec.ts`:

```ts
import { REGISTRIES } from './fields';
import { emptyModel, fromRow, setPrincipal, toPayload, toggleLink } from './model';

describe('modelo do cadastro', () => {
  const { fields } = REGISTRIES.regimes;

  it('converte horas em minutos e vazio em nulo', () => {
    const model = { ...emptyModel(fields), nome: '6h', horas_dia_min: '6', max_dia_min: '12', descanso_min_h: '' };
    expect(toPayload(fields, model)).toMatchObject({ horas_dia_min: 360, max_dia_min: 720, descanso_min_h: null });
  });

  it('volta de minutos para horas e guarda o atualizado_em', () => {
    const model = fromRow(fields, { max_dia_min: 720, horas_dia_min: null, ativo: 1, atualizado_em: 'x' });
    expect(model).toMatchObject({ max_dia_min: 12, horas_dia_min: '', ativo: true });
    expect(toPayload(fields, model)['atualizado_em']).toBe('x');
  });

  it('mantém um único setor principal', () => {
    const one = toggleLink([], 'a');
    expect(one).toEqual([{ setor_id: 'a', principal: true }]);
    const two = toggleLink(one, 'b');
    expect(setPrincipal(two, 'b').filter((l) => l.principal)).toEqual([{ setor_id: 'b', principal: true }]);
    expect(toggleLink(two, 'a')).toEqual([{ setor_id: 'b', principal: true }]);
  });
});
```

Rodar, na raiz:

```bash
npm test -w apps/web
```

Esperado: FALHA, porque `./fields` e `./model` não existem.

- [ ] **Passo 2: Implementar**

`apps/web/src/app/registry/fields.ts`:

```ts
import { COLORS, REGIME_TYPES, ROLES, WEEKEND } from '@qqerescala/regras';

export type Row = Record<string, unknown>;

export interface Option {
  value: string;
  label: string;
}

export interface Field {
  key: string;
  label: string;
  /** `hours`: a tela mostra horas e a API recebe minutos. `links`: setores com um principal. */
  type: 'text' | 'int' | 'hours' | 'time' | 'select' | 'bool' | 'multi' | 'links';
  options?: readonly Option[];
  /** Nome do cadastro que fornece as opções. */
  source?: 'setores' | 'turnos' | 'regimes';
  initial?: unknown;
  when?: (model: Row) => boolean;
}

export interface Registry {
  title: string;
  fields: readonly Field[];
}

const labels: Record<string, string> = {
  verde: 'Verde', azul: 'Azul', dourado: 'Dourado', areia: 'Areia', cinza: 'Cinza',
  admin: 'Administrador', gestor: 'Gestor de setor', funcionario: 'Funcionário',
  nao: 'Não', sim: 'Sim', alternado: 'Alternado',
  jornada: 'Jornada', plantao: 'Plantão',
};
const options = (values: readonly string[]): Option[] => values.map((value) => ({ value, label: labels[value] }));

const name: Field = { key: 'nome', label: 'Nome', type: 'text' };
const color: Field = { key: 'cor', label: 'Cor', type: 'select', options: options(COLORS), initial: 'verde' };

export const REGISTRIES = {
  setores: { title: 'Setores', fields: [name, color] },
  turnos: {
    title: 'Turnos',
    fields: [
      { key: 'codigo', label: 'Código', type: 'text' },
      name,
      { key: 'inicio', label: 'Início', type: 'time' },
      { key: 'fim', label: 'Fim', type: 'time' },
      { key: 'noturno', label: 'Noturno', type: 'bool' },
      color,
    ],
  },
  regimes: {
    title: 'Regimes',
    fields: [
      name,
      { key: 'tipo', label: 'Tipo', type: 'select', options: options(REGIME_TYPES), initial: 'jornada' },
      { key: 'horas_dia_min', label: 'Horas por dia', type: 'hours', when: (m) => m['tipo'] === 'jornada' },
      { key: 'max_dia_min', label: 'Limite de horas por dia', type: 'hours' },
      { key: 'plantoes_mes', label: 'Plantões no mês', type: 'int', when: (m) => m['tipo'] === 'plantao' },
      { key: 'descanso_min_h', label: 'Descanso mínimo (horas)', type: 'int' },
      { key: 'max_dias_seguidos', label: 'Máximo de dias seguidos', type: 'int' },
      { key: 'turnos', label: 'Turnos permitidos', type: 'multi', source: 'turnos' },
    ],
  },
  funcionarios: {
    title: 'Funcionários',
    fields: [
      name,
      { key: 'funcao', label: 'Função', type: 'text' },
      { key: 'perfil', label: 'Perfil', type: 'select', options: options(ROLES), initial: 'funcionario' },
      { key: 'regime_id', label: 'Regime', type: 'select', source: 'regimes' },
      { key: 'fim_de_semana', label: 'Trabalha fim de semana', type: 'select', options: options(WEEKEND), initial: 'sim' },
      {
        key: 'max_fds_mes', label: 'Máximo de fins de semana no mês', type: 'int',
        when: (m) => m['fim_de_semana'] === 'alternado',
      },
      { key: 'plantoes_mes', label: 'Plantões no mês (se diferente do regime)', type: 'int' },
      { key: 'escalavel', label: 'Entra na escala', type: 'bool', initial: true },
      { key: 'vinculos', label: 'Setores onde trabalha', type: 'links', source: 'setores' },
      {
        key: 'setores_geridos', label: 'Setores que administra', type: 'multi', source: 'setores',
        when: (m) => m['perfil'] === 'gestor',
      },
    ],
  },
} satisfies Record<string, Registry>;

export type RegistryName = keyof typeof REGISTRIES;
```

`apps/web/src/app/registry/model.ts`:

```ts
import type { Field, Row } from './fields';

export interface Link {
  setor_id: string;
  principal: boolean;
}

export function emptyModel(fields: readonly Field[]): Row {
  const model: Row = { ativo: true };
  for (const f of fields) {
    model[f.key] = f.initial ?? (f.type === 'multi' || f.type === 'links' ? [] : f.type === 'bool' ? false : '');
  }
  return model;
}

/** Valores de inputs são texto: converte para o que a API espera. */
export function toPayload(fields: readonly Field[], model: Row): Row {
  const payload: Row = { ativo: !!model['ativo'] };
  if (model['atualizado_em']) payload['atualizado_em'] = model['atualizado_em'];
  for (const f of fields) {
    const value = model[f.key];
    if (f.type === 'int' || f.type === 'hours') {
      const empty = value === '' || value === null || value === undefined;
      payload[f.key] = empty ? null : Math.round(Number(value) * (f.type === 'hours' ? 60 : 1));
    } else if (f.type === 'bool') payload[f.key] = !!value;
    else payload[f.key] = value;
  }
  return payload;
}

export function fromRow(fields: readonly Field[], row: Row): Row {
  const model: Row = { ...row, ativo: !!row['ativo'] };
  for (const f of fields) {
    const value = row[f.key];
    if (f.type === 'hours') model[f.key] = value === null ? '' : Number(value) / 60;
    else if (f.type === 'bool') model[f.key] = !!value;
    else model[f.key] = value ?? '';
  }
  return model;
}

export function toggle(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Mantém exatamente um setor principal quando há algum. */
export function toggleLink(links: readonly Link[], sector: string): Link[] {
  const next = links.some((l) => l.setor_id === sector)
    ? links.filter((l) => l.setor_id !== sector)
    : [...links, { setor_id: sector, principal: false }];
  if (next.length && !next.some((l) => l.principal)) return next.map((l, i) => ({ ...l, principal: i === 0 }));
  return next;
}

export function setPrincipal(links: readonly Link[], sector: string): Link[] {
  return links.map((l) => ({ ...l, principal: l.setor_id === sector }));
}
```

`apps/web/src/app/registry/registry-page.ts`:

```ts
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { type ApiFailure, Session, toFailure } from '../core/session';
import { type Field, type Option, REGISTRIES, type RegistryName, type Row } from './fields';
import { type Link, emptyModel, fromRow, setPrincipal, toPayload, toggle, toggleLink } from './model';

@Component({
  selector: 'app-registry-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './registry-page.html',
})
export class RegistryPage {
  /** Vem do `data` da rota. */
  readonly name = input.required<RegistryName>();

  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);

  readonly registry = computed(() => REGISTRIES[this.name()]);
  readonly fields = computed<readonly Field[]>(() => this.registry().fields);
  readonly canEdit = computed(() => this.session.me()?.perfil === 'admin');
  readonly rows = signal<Row[]>([]);
  readonly sources = signal<Record<string, Option[]>>({});
  readonly search = signal('');
  readonly model = signal<Row | null>(null);
  readonly failure = signal<ApiFailure | null>(null);
  readonly busy = signal(false);
  readonly secret = signal<{ matricula: string; senha: string } | null>(null);
  readonly filtered = computed(() => {
    const term = this.search().toLowerCase();
    return this.rows().filter((r) => `${r['nome']} ${r['matricula'] ?? ''}`.toLowerCase().includes(term));
  });

  constructor() {
    // O mesmo componente é reaproveitado entre os cadastros: recarrega quando o nome muda.
    effect(() => {
      this.name();
      untracked(() => void this.load());
    });
  }

  private async load(): Promise<void> {
    this.model.set(null);
    this.secret.set(null);
    this.search.set('');
    this.rows.set([]);
    this.failure.set(null);
    try {
      const names = [...new Set(this.fields().flatMap((f) => (f.source ? [f.source] : [])))];
      const lists = await Promise.all(names.map((n) => this.get(n)));
      this.sources.set(
        Object.fromEntries(
          names.map((n, i) => [n, lists[i].map((r) => ({ value: String(r['id']), label: String(r['nome']) }))]),
        ),
      );
      this.rows.set(await this.get(this.name()));
    } catch (error) {
      this.failure.set(toFailure(error));
    }
  }

  private get(name: string): Promise<Row[]> {
    return firstValueFrom(this.http.get<Row[]>(`/api/${name}`));
  }

  options(field: Field): readonly Option[] {
    return field.options ?? this.sources()[field.source ?? ''] ?? [];
  }

  create(): void {
    this.failure.set(null);
    this.model.set(emptyModel(this.fields()));
  }

  edit(row: Row): void {
    this.failure.set(null);
    this.model.set(fromRow(this.fields(), row));
  }

  set(key: string, value: unknown): void {
    this.model.update((m) => ({ ...m, [key]: value }));
  }

  has(key: string, value: string): boolean {
    return (this.model()?.[key] as string[]).includes(value);
  }

  flip(key: string, value: string): void {
    this.set(key, toggle(this.model()?.[key] as string[], value));
  }

  link(key: string, sector: string): Link | undefined {
    return (this.model()?.[key] as Link[]).find((l) => l.setor_id === sector);
  }

  flipLink(key: string, sector: string): void {
    this.set(key, toggleLink(this.model()?.[key] as Link[], sector));
  }

  principal(key: string, sector: string): void {
    this.set(key, setPrincipal(this.model()?.[key] as Link[], sector));
  }

  async save(event: Event): Promise<void> {
    event.preventDefault();
    const model = this.model();
    if (!model) return;
    this.busy.set(true);
    this.failure.set(null);
    const body = toPayload(this.fields(), model);
    const base = `/api/${this.name()}`;
    try {
      const saved = await firstValueFrom(
        model['id'] ? this.http.put<Row>(`${base}/${model['id']}`, body) : this.http.post<Row>(base, body),
      );
      this.model.set(null);
      this.rows.set(await this.get(this.name()));
      this.reveal(saved);
    } catch (error) {
      this.failure.set(toFailure(error));
    } finally {
      this.busy.set(false);
    }
  }

  async resetPassword(model: Row): Promise<void> {
    this.failure.set(null);
    try {
      const url = `/api/funcionarios/${model['id']}/senha`;
      const result = await firstValueFrom(this.http.post<Row>(url, {}));
      this.model.set(null);
      this.rows.set(await this.get(this.name()));
      this.reveal({ ...result, matricula: model['matricula'] });
    } catch (error) {
      this.failure.set(toFailure(error));
    }
  }

  private reveal(row: Row): void {
    if (row['senha_inicial']) {
      this.secret.set({ matricula: String(row['matricula']), senha: String(row['senha_inicial']) });
    }
  }
}
```

`apps/web/src/app/registry/registry-page.html`:

```html
<main>
  <h1>{{ registry().title }}</h1>

  @if (secret(); as s) {
    <div class="card warn" role="alert">
      <p>Anote agora, a senha não será exibida de novo.</p>
      <p>Matrícula <b>{{ s.matricula }}</b>, senha inicial <b>{{ s.senha }}</b></p>
      <button type="button" (click)="secret.set(null)">Já anotei</button>
    </div>
  }
  @if (failure(); as f) { <p class="error" role="alert">{{ f.erro }}</p> }

  @if (model(); as m) {
    <form class="card" (submit)="save($event)">
      <fieldset [disabled]="!canEdit()">
        @if (m['matricula']) { <p>Matrícula <b>{{ m['matricula'] }}</b></p> }
        @for (field of fields(); track field.key) {
          @if (!field.when || field.when(m)) {
            @switch (field.type) {
              @case ('bool') {
                <label class="row">
                  <input type="checkbox" [checked]="m[field.key]" (change)="set(field.key, $any($event.target).checked)" />
                  {{ field.label }}
                </label>
              }
              @case ('select') {
                <label>{{ field.label }}
                  <select (change)="set(field.key, $any($event.target).value)">
                    @if (field.source) { <option value="" [selected]="!m[field.key]">Nenhum</option> }
                    @for (option of options(field); track option.value) {
                      <option [value]="option.value" [selected]="m[field.key] === option.value">{{ option.label }}</option>
                    }
                  </select>
                </label>
              }
              @case ('multi') {
                <fieldset>
                  <legend>{{ field.label }}</legend>
                  @for (option of options(field); track option.value) {
                    <label class="row">
                      <input type="checkbox" [checked]="has(field.key, option.value)" (change)="flip(field.key, option.value)" />
                      {{ option.label }}
                    </label>
                  }
                </fieldset>
              }
              @case ('links') {
                <fieldset>
                  <legend>{{ field.label }}</legend>
                  @for (option of options(field); track option.value) {
                    <div class="row">
                      <label class="row">
                        <input type="checkbox" [checked]="link(field.key, option.value)" (change)="flipLink(field.key, option.value)" />
                        {{ option.label }}
                      </label>
                      @if (link(field.key, option.value); as l) {
                        <label class="row">
                          <input type="radio" name="principal" [checked]="l.principal" (change)="principal(field.key, option.value)" />
                          principal
                        </label>
                      }
                    </div>
                  }
                </fieldset>
              }
              @default {
                <label>{{ field.label }}
                  <input
                    [type]="field.type === 'time' ? 'time' : field.type === 'text' ? 'text' : 'number'"
                    [attr.step]="field.type === 'hours' ? '0.5' : null"
                    [value]="m[field.key]"
                    (input)="set(field.key, $any($event.target).value)"
                  />
                </label>
              }
            }
            @if (failure()?.campos?.[field.key]; as message) { <p class="error">{{ message }}</p> }
          }
        }
        <label class="row">
          <input type="checkbox" [checked]="m['ativo']" (change)="set('ativo', $any($event.target).checked)" />
          Ativo
        </label>
      </fieldset>

      @if (canEdit()) {
        <button class="primary" type="submit" [disabled]="busy()">Salvar</button>
        @if (name() === 'funcionarios' && m['id']) {
          <button type="button" (click)="resetPassword(m)">Gerar nova senha</button>
        }
      }
      <button type="button" (click)="model.set(null)">Voltar</button>
    </form>
  } @else {
    <label>Buscar <input type="search" [value]="search()" (input)="search.set($any($event.target).value)" /></label>
    @if (canEdit()) { <button class="primary" type="button" (click)="create()">Novo</button> }
    @for (row of filtered(); track row['id']) {
      <button class="item" type="button" (click)="edit(row)">
        <span>{{ row['nome'] }}</span>
        <span>{{ row['matricula'] ?? row['codigo'] }} {{ row['ativo'] ? '' : 'inativo' }}</span>
      </button>
    } @empty {
      <p>Nenhum registro.</p>
    }
  }
</main>
```

`apps/web/src/app/app.routes.ts`:

```ts
import type { Routes } from '@angular/router';
import { guard } from './core/guard';
import { Login } from './pages/login';

const cadastro = (name: string) => ({
  path: `cadastros/${name}`,
  data: { name, roles: ['admin', 'gestor'] },
  canActivate: [guard],
  loadComponent: () => import('./registry/registry-page').then((m) => m.RegistryPage),
});

export const routes: Routes = [
  { path: 'entrar', component: Login },
  { path: 'senha', canActivate: [guard], loadComponent: () => import('./pages/password').then((m) => m.Password) },
  {
    path: '',
    loadComponent: () => import('./pages/shell').then((m) => m.Shell),
    children: [
      { path: '', canActivate: [guard], loadComponent: () => import('./pages/home').then((m) => m.Home) },
      cadastro('funcionarios'),
      cadastro('setores'),
      cadastro('turnos'),
      cadastro('regimes'),
    ],
  },
  { path: '**', redirectTo: '' },
];
```

- [ ] **Passo 3: Testar e compilar**

Rodar, na raiz:

```bash
npm test -w apps/web
npm run build
npm run typecheck
```

Esperado: 6 testes passam; build e typecheck sem erros.

- [ ] **Passo 4: Conferir no navegador, no celular (390px) e no PC**

1. Criar um setor, dois turnos (um 19:00–07:00), um regime com esses turnos e um funcionário vinculado: a matrícula e a senha inicial aparecem uma vez.
2. Repetir o nome do setor mostra a mensagem no campo.
3. Editar o mesmo registro em duas abas: a segunda recebe o aviso de que alguém gravou antes.
4. Como gestor: vê só as pessoas dos seus setores e não há botão de gravar.
5. Como funcionário: não há menu de cadastros.

- [ ] **Passo 5: Registrar no CHANGELOG e commitar**

Em `CHANGELOG.md`, na seção **Não lançado**, sob `### Adicionado` (criar o título se não existir):

```markdown
- Telas de cadastro de funcionários, setores, turnos e regimes.
```

```bash
git add CHANGELOG.md apps/web
git commit -m "feat: adiciona as telas de cadastro" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 8: documentação

**Arquivos:** criar `docs/arquitetura.md`; alterar `README.md`, `CLAUDE.md`, `docs/checklist/seguranca.md`, `docs/pendencias.md` e `CHANGELOG.md`.

- [ ] **Passo 1: criar `docs/arquitetura.md`**

```markdown
# Arquitetura

Um Worker da Cloudflare atende `/api/*` (Hono, em `apps/api`) e serve o PWA (Angular, em `apps/web`) como estático. Os dados ficam num banco D1. `packages/regras` é usado pelos dois lados.

## Autenticação

Matrícula e senha (PBKDF2, 100 mil iterações). A sessão é uma linha em `sessoes`; o cookie `sessao` (`HttpOnly`, `Secure`, `SameSite=Strict`, 30 dias) leva o código e o banco guarda o hash. Cinco erros em 15 minutos, por matrícula ou IP, bloqueiam por 15 minutos.

## Autorização

O Worker tira `org_id` e perfil da sessão. Perfis: `admin` (tudo), `gestor` (lê os cadastros; das pessoas, só as dos setores que administra) e `funcionario` (sem acesso aos cadastros). Com senha por trocar, só as rotas de `auth` respondem.

## API

| Rota | Métodos | Quem |
| --- | --- | --- |
| `/api/auth/login` | POST | aberto |
| `/api/auth/logout`, `/api/auth/senha` | POST | com sessão |
| `/api/auth/eu` | GET | com sessão |
| `/api/setores`, `/api/turnos`, `/api/regimes` | GET; POST e PUT `/:id` | admin grava, gestor lê |
| `/api/funcionarios` | GET, GET `/:id`; POST, PUT `/:id`, POST `/:id/senha` | admin grava, gestor lê |

Gravações exigem `Content-Type: application/json`; o `PUT` envia o `atualizado_em` lido. Erros: `{ "erro": "...", "campos": { } }` com 400, 401, 403, 404, 409, 415 ou 429.

## Dados

Migrations em `packages/db/migrations`. Nada é apagado nos cadastros, só inativado. `historico` aceita apenas inclusão.
```

- [ ] **Passo 2: atualizar o `README.md`**

Trocar o aviso de status por `> Status: **base pronta** (login, perfis e cadastros); a escala vem na próxima etapa. O app é independente: não tem integração com outros apps do grupo qqer e tem banco, login e deploy próprios.` Incluir `docs/arquitetura.md` na tabela de documentação e substituir a seção “Como rodar” por:

```markdown
## Como rodar

Requer Node 24. Os comandos rodam na raiz.

    npm install
    npm run db:local
    npm run criar-admin -- "Seu Nome"
    npm run build
    npm run dev          # API e app em http://localhost:8787
    npm run dev:web      # front com recarga em http://localhost:4200 (com o dev rodando)

Testes e tipos: `npm test` e `npm run typecheck`.
```

Na seção “Estrutura”, retirar os dois “(a criar)”.

- [ ] **Passo 3: atualizar o `CLAUDE.md`**

No título “Comandos”, trocar `(previstos; ainda não há código)` por nada e a frase `Quando o código existir, rodar` por `Rodar`. Acrescentar à tabela as linhas `npm run db:local` (aplica as migrations no banco local) e `npm run criar-admin -- "Nome"` (cria o primeiro administrador).

- [ ] **Passo 4: atualizar o checklist de segurança**

Em `docs/checklist/seguranca.md`, depois de conferir cada teste, trocar para **OK** (e marcar a caixa do que foi testado) os itens 1.1, 1.2, 1.7, 1.8 e 1.14 e as práticas 6, 8, 9, 10, 13, 14 e 18, anotando “nas rotas da base”. A prática 11 continua **Planejado** por causa do MFA. Em 1.1, trocar “Dois perfis” por “Três perfis” e `/api/gestao/*` por `/api/funcionarios`. No topo e no resumo, retirar as frases que dizem não haver código.

- [ ] **Passo 5: atualizar `docs/pendencias.md`**

Marcar o passo “esqueleto do monorepo” como feito (remover) e acrescentar:

```markdown
## Base (pendências da primeira parte)

- Medir o tempo de CPU do PBKDF2 no plano da Cloudflare antes do primeiro deploy.
- MFA para a gestão, Turnstile e regras de taxa na borda: antes da homologação.
- O bloqueio por IP com 5 erros pode atingir uma equipe inteira atrás da mesma rede; rever o limite por IP.
- Conferir em homologação o tempo da primeira violação de restrição do D1 (cerca de 40 s no ambiente local).
- Criar o banco (`wrangler d1 create qqerescala`) e gravar o `database_id` no `wrangler.jsonc`.
- PWA instalável e offline: entram com a tela Minha escala.
```

- [ ] **Passo 6: registrar no CHANGELOG, conferir e commitar**

Em `CHANGELOG.md`, sob `### Documentação`:

```markdown
- `docs/arquitetura.md` criado; README, CLAUDE.md, checklist de segurança e pendências atualizados com a base.
```

```bash
npm run build
npm test
npm run typecheck
git add README.md CLAUDE.md CHANGELOG.md docs
git commit -m "docs: documenta a base do qqerescala" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

Esperado: build sem erros, 36 testes passando e typecheck limpo.

