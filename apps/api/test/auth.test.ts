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
