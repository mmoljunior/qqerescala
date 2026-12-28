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
