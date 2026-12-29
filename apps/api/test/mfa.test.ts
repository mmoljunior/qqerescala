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
