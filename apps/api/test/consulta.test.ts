import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { link, scheduleScenario } from './cenario.ts';
import { call, json, login, seedSector, seedUser } from './helpers.ts';

type Mine = { publicada: boolean; meus: unknown[]; colegas: { nome: string }[] };

async function ready(month = '2099-01') {
  const s = await scheduleScenario(month);
  await s.put(s.cookie, null, s.entry);
  const person = await login(s.person.matricula, s.ip);
  const mine = async (cookie = person) => json<Mine>(await call(`/minha-escala?mes=${month}`, { cookie }));
  const publish = () => s.post('publicar', s.cookie, { setor_id: s.sector, confirmar_avisos: true });
  return { ...s, personCookie: person, mine, publish };
}

describe('minha escala', () => {
  it('não mostra rascunho e mostra depois de publicada', async () => {
    const s = await ready();
    expect(await s.mine()).toMatchObject({ publicada: false, meus: [], colegas: [] });
    await s.publish();
    expect(await s.mine()).toMatchObject({
      publicada: true,
      meus: [{ data: s.day, turno_id: s.shift, setor_id: s.sector }],
    });
  });

  it('mostra os colegas só dos setores da pessoa', async () => {
    const s = await ready();
    await s.publish();
    const colleague = await seedUser(s.org, 'funcionario');
    await link(s.org, colleague.id, s.sector);
    const colleagueCookie = await login(colleague.matricula, s.ip);
    expect((await s.mine(colleagueCookie)).colegas).toEqual([expect.objectContaining({ nome: 'Pessoa funcionario' })]);

    const outsider = await seedUser(s.org, 'funcionario');
    await link(s.org, outsider.id, await seedSector(s.org));
    const outsiderCookie = await login(outsider.matricula, s.ip);
    expect(await s.mine(outsiderCookie)).toMatchObject({ publicada: false, meus: [], colegas: [] });
  });
});

describe('link de leitura', () => {
  const make = async (s: Awaited<ReturnType<typeof ready>>, cookie = s.cookie) =>
    s.post('link', cookie, { setor_id: s.sector });

  it('só existe para setor publicado e gerido', async () => {
    const s = await ready();
    expect((await make(s)).status).toBe(409);
    await s.publish();
    expect((await make(s, s.personCookie)).status).toBe(403);
    expect((await make(s)).status).toBe(201);
  });

  it('mostra nome e turno sem login; gerar outro ou revogar cancela o anterior', async () => {
    const s = await ready();
    await s.publish();
    const { token: first } = await json<{ token: string }>(await make(s));
    const view = await call(`/publica/${first}`);
    expect(view.status).toBe(200);
    expect(view.headers.get('x-robots-tag')).toBe('noindex');
    const body = await json(view);
    expect(body).toMatchObject({ ano_mes: '2099-01', itens: [{ data: s.day, turno_id: s.shift }] });
    expect(JSON.stringify(body)).not.toContain(s.person.matricula);

    const { token: second } = await json<{ token: string }>(await make(s));
    expect((await call(`/publica/${first}`)).status).toBe(404);
    expect((await call(`/publica/${second}`)).status).toBe(200);
    expect((await s.post('link', s.cookie, { setor_id: s.sector, revogar: true })).status).toBe(204);
    expect((await call(`/publica/${second}`)).status).toBe(404);
  });

  it('para de funcionar 31 dias depois do fim do mês', async () => {
    const s = await ready('2020-01');
    await env.DB.prepare(
      `INSERT INTO escala_setores (org_id, escala_id, setor_id, status, versao, criado_em, atualizado_em)
       SELECT org_id, id, ?, 'publicada', 1, criado_em, criado_em FROM escalas WHERE org_id = ?`,
    ).bind(s.sector, s.org).run();
    const { token } = await json<{ token: string }>(await make(s));
    expect((await call(`/publica/${token}`)).status).toBe(404);
  });
});
