import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { call, json, login, seedOrg, seedSector, seedSession, seedUser } from './helpers.ts';
import { freeMatricula } from '../src/funcionarios.ts';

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

describe('matrícula', () => {
  it('sorteia outra quando a primeira já está em uso', async () => {
    const { org } = await seedOrg();
    const taken = await seedUser(org, 'funcionario');
    await env.DB.prepare('UPDATE funcionarios SET matricula = ? WHERE id = ?').bind('ZZ001', taken.id).run();
    const numbers = [1, 7];
    expect(await freeMatricula(env.DB, 'ZZ', () => numbers.shift()!)).toBe('ZZ007');
  });
});
