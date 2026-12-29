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
