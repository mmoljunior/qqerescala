import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { json } from './helpers.ts';
import { scheduleScenario } from './cenario.ts';

describe('dia em edição', () => {
  it('avisa a segunda pessoa, com o nome de quem está editando', async () => {
    const t = await scheduleScenario();
    expect((await t.lock(t.cookie)).status).toBe(204);
    expect((await t.lock(t.cookie)).status).toBe(204); // a própria pessoa pode abrir de novo
    const second = await t.lock(t.managerCookie);
    expect(second.status).toBe(423);
    expect(await json(second)).toMatchObject({ por: 'Pessoa admin' });
    expect((await t.put(t.managerCookie, null, t.entry)).status).toBe(423);
  });

  it('libera ao fechar, ao salvar e ao vencer', async () => {
    const t = await scheduleScenario();
    await t.lock(t.cookie);
    await t.lock(t.cookie, true);
    expect((await t.lock(t.managerCookie)).status).toBe(204);
    expect((await t.put(t.managerCookie, null, t.entry)).status).toBe(200);
    expect((await t.lock(t.cookie)).status).toBe(204);
    await env.DB.prepare('UPDATE bloqueios SET expira_em = 0 WHERE org_id = ?').bind(t.org).run();
    expect((await t.lock(t.managerCookie)).status).toBe(204);
  });

  it('quem não vê a pessoa não reserva o dia dela', async () => {
    const t = await scheduleScenario();
    const another = await scheduleScenario();
    expect((await t.lock(another.cookie)).status).toBe(404);
  });
});
