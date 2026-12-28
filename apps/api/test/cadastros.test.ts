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
