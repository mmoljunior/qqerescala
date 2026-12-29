import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { call, json } from './helpers.ts';
import { scheduleScenario } from './cenario.ts';

type Scenario = Awaited<ReturnType<typeof scheduleScenario>>;

const publish = (t: Scenario, as = t.cookie, confirmar_avisos = false) =>
  t.post('publicar', as, { setor_id: t.sector, confirmar_avisos });
const published = async (t: Scenario) =>
  (await json<{ setores_publicados: string[] }>(await call(`/escalas/${t.month}`, { cookie: t.cookie }))).setores_publicados;

describe('publicação por setor', () => {
  it('publica um setor sem problemas e registra no histórico', async () => {
    const t = await scheduleScenario();
    expect(await published(t)).toEqual([]);
    const response = await publish(t, t.managerCookie);
    expect(response.status).toBe(200);
    expect(await published(t)).toEqual([t.sector]);
    const history = await env.DB.prepare("SELECT COUNT(*) AS n FROM historico WHERE org_id = ? AND entidade = 'escala_setores'")
      .bind(t.org)
      .first<{ n: number }>();
    expect(history?.n).toBe(1);
    expect((await publish(t)).status).toBe(409);
  });

  it('aviso pede confirmação', async () => {
    const t = await scheduleScenario();
    await call('/coberturas', {
      method: 'POST', cookie: t.cookie,
      body: { setor_id: t.sector, turno_id: t.shift, tipo_dia: 'util', minimo: 1 },
    });
    const asked = await publish(t);
    expect(asked.status).toBe(409);
    expect((await json<{ avisos: string[] }>(asked)).avisos.length).toBeGreaterThan(0);
    expect((await publish(t, t.cookie, true)).status).toBe(200);
  });

  it('erro barra mesmo com confirmação', async () => {
    const t = await scheduleScenario();
    await t.put(t.cookie, null, t.entry);
    await call('/indisponibilidades', {
      method: 'POST', cookie: t.cookie,
      body: { funcionario_id: t.person.id, tipo: 'folga', data_ini: t.day, data_fim: t.day, status: 'aprovada' },
    });
    expect((await publish(t, t.cookie, true)).status).toBe(422);
    expect(await published(t)).toEqual([]);
  });

  it('gestor de outro setor não publica', async () => {
    const t = await scheduleScenario();
    const another = await scheduleScenario();
    expect((await publish(t, another.managerCookie)).status).toBe(404);
  });
});
