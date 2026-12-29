import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../src/security.ts';
import { normalizeCode, totpCode, totpStep } from '../src/totp.ts';
import { MFA_SECRET, PASSWORD, call, json, login, seedOrg, seedSession, seedUser } from './helpers.ts';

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
    expect((await call('/minha-escala?mes=2027-01', { cookie: t.cookie })).status).toBe(200);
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
