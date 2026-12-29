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
