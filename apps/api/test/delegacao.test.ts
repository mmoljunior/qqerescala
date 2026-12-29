import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { link, scheduleScenario } from './cenario.ts';
import { call, enableMfa, json, login, seedSector, seedUser } from './helpers.ts';

async function setup() {
  const s = await scheduleScenario();
  const other = await seedSector(s.org);
  const manager = await seedUser(s.org, 'gestor');
  await link(s.org, manager.id, s.sector, 'gestores_setor');
  const gestor = await login(manager.matricula, s.ip);
  const stand = await seedUser(s.org, 'funcionario');
  const substitute = await login(stand.matricula, s.ip);
  await enableMfa(s.org, stand.id);
  const delegate = (cookie = gestor, extra: object = {}) =>
    call('/delegacoes', {
      method: 'POST', cookie,
      body: { substituto_id: stand.id, setores: [s.sector], inicio: '2000-01-01', fim: '2999-12-31', ...extra },
    });
  const month = () => call(`/escalas/${s.month}`, { cookie: substitute });
  return { ...s, other, manager, gestor, stand, substitute, delegate, month };
}

describe('gestão temporária', () => {
  it('o substituto sem MFA não entra na gestão, mas continua vendo a própria escala', async () => {
    const s = await setup();
    await s.delegate();
    await env.DB.prepare('DELETE FROM mfa WHERE funcionario_id = ?').bind(s.stand.id).run();
    expect((await s.month()).status).toBe(403);
    expect((await call('/minha-escala?mes=2027-01', { cookie: s.substitute })).status).toBe(200);
    expect(await json(await call('/auth/eu', { cookie: s.substitute }))).toMatchObject({ ativar_mfa: true });
  });

  it('dá acesso aos setores delegados dentro do prazo e marca em nome de quem', async () => {
    const s = await setup();
    expect((await s.month()).status).toBe(403);
    expect((await s.delegate()).status).toBe(201);
    const data = await json<{ setores_geridos: string[]; pessoas: unknown[] }>(await s.month());
    expect(data.setores_geridos).toEqual([s.sector]);
    expect(data.pessoas.length).toBeGreaterThan(0);
    expect(await json(await call('/auth/eu', { cookie: s.substitute }))).toMatchObject({ substitui: true });

    await s.post('publicar', s.substitute, { setor_id: s.sector, confirmar_avisos: true });
    expect((await s.put(s.substitute, null, s.entry)).status).toBe(200);
    const row = await env.DB.prepare('SELECT autor_id, em_nome_de_id FROM excecoes WHERE org_id = ?').bind(s.org).first();
    expect(row).toEqual({ autor_id: s.stand.id, em_nome_de_id: s.manager.id });
  });

  it('acaba quando o prazo vence ou é revogada, e não é repassada', async () => {
    const s = await setup();
    const made = await json<{ delegacoes: { id: string }[] }>(await s.delegate());
    expect((await s.delegate(s.substitute)).status).toBe(403);
    const id = made.delegacoes[0].id;
    expect((await call(`/delegacoes/${id}/revogar`, { method: 'POST', cookie: s.substitute, body: {} })).status).toBe(403);
    expect((await call(`/delegacoes/${id}/revogar`, { method: 'POST', cookie: s.gestor, body: {} })).status).toBe(200);
    expect((await s.month()).status).toBe(403);
    await s.delegate();
    await env.DB.prepare(`UPDATE delegacoes SET inicio = '2000-01-01', fim = '2000-01-02' WHERE org_id = ?`).bind(s.org).run();
    expect((await s.month()).status).toBe(403);
  });

  it('o gestor só delega os próprios setores e não delega para si', async () => {
    const s = await setup();
    expect((await s.delegate(s.gestor, { setores: [s.other] })).status).toBe(400);
    expect((await s.delegate(s.gestor, { substituto_id: s.manager.id })).status).toBe(400);
    expect((await s.delegate(s.gestor, { inicio: '2000-01-01', fim: '2000-02-01' })).status).toBe(400);
  });

  it('perde o efeito se o titular deixa de gerir o setor', async () => {
    const s = await setup();
    await s.delegate();
    await env.DB.prepare('DELETE FROM gestores_setor WHERE funcionario_id = ?').bind(s.manager.id).run();
    expect((await s.month()).status).toBe(403);
  });
});
