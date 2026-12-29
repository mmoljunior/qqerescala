import { describe, expect, it } from 'vitest';
import { link, scheduleScenario } from './cenario.ts';
import { call, json, login, seedSector, seedUser } from './helpers.ts';

interface Month {
  alocacoes: { funcionario_id: string; setor_id: string; remanejado: boolean }[];
  faltas: { funcionario_id: string }[];
}
interface History {
  excecoes: { id: string; tipo: string; desfeita: boolean; pode_desfazer: boolean }[];
}

async function setup(month = '2099-01') {
  const s = await scheduleScenario(month);
  await s.put(s.cookie, null, s.entry);
  const other = await seedSector(s.org);
  const outsider = await seedUser(s.org, 'funcionario');
  await link(s.org, outsider.id, other);
  await s.post('publicar', s.cookie, { setor_id: s.sector, confirmar_avisos: true });
  const slot = { data: s.day, turno_id: s.shift, setor_id: s.sector };
  const absent = (cookie = s.managerCookie) =>
    s.post('falta', cookie, { funcionario_id: s.person.id, data: s.day, turno_id: s.shift });
  const cover = (person = outsider.id, cookie = s.managerCookie) => s.post('cobrir', cookie, { funcionario_id: person, ...slot });
  const get = (path: string, cookie = s.managerCookie) => call(`/escalas/${month}${path}`, { cookie });
  const history = async () => (await json<History>(await get('/excecoes'))).excecoes;
  const undo = (id: string, cookie = s.managerCookie) => s.post(`excecoes/${id}/desfazer`, cookie, {});
  return { ...s, other, outsider, slot, absent, cover, get, history, undo };
}

describe('falta e cobertura', () => {
  it('a falta tira o turno das horas e continua visível', async () => {
    const s = await setup();
    const res = await s.absent();
    expect(res.status).toBe(200);
    const data = await json<Month>(res);
    expect(data.alocacoes).toEqual([]);
    expect(data.faltas).toEqual([expect.objectContaining({ funcionario_id: s.person.id })]);
    expect((await s.absent()).status).toBe(409);
  });

  it('candidatos incluem quem é de outro setor; cobrir registra o remanejamento', async () => {
    const s = await setup();
    await s.absent();
    const query = `/candidatos?data=${s.day}&turno_id=${s.shift}&setor_id=${s.sector}`;
    const { candidatos } = await json<{ candidatos: { id: string; vinculo: boolean }[] }>(await s.get(query));
    expect(candidatos).toContainEqual(expect.objectContaining({ id: s.outsider.id, vinculo: false }));
    const data = await json<Month>(await s.cover());
    expect(data.alocacoes).toEqual([expect.objectContaining({ funcionario_id: s.outsider.id, remanejado: true })]);
    expect((await s.history()).map((e) => e.tipo)).toEqual(['remanejamento', 'falta']);
    expect((await s.cover()).status).toBe(400);
  });

  it('quem vem de outro setor no mesmo turno sai da origem', async () => {
    const s = await setup();
    await s.absent();
    const put = await call(`/escalas/${s.month}/celula`, {
      method: 'PUT', cookie: s.cookie,
      body: { funcionario_id: s.outsider.id, data: s.day, visto: null, alocacoes: [{ turno_id: s.shift, setor_id: s.other }] },
    });
    expect(put.status).toBe(200);
    const data = await json<Month>(await s.cover(s.outsider.id, s.cookie));
    expect(data.alocacoes).toEqual([expect.objectContaining({ setor_id: s.sector })]);
  });

  it('só o gestor do setor que recebe cobre, e só em setor publicado', async () => {
    const s = await setup();
    const other = await seedUser(s.org, 'gestor');
    await link(s.org, other.id, s.other, 'gestores_setor');
    const cookie = await login(other.matricula, s.ip);
    expect((await s.cover(s.outsider.id, cookie)).status).toBe(404);
    expect((await s.absent(cookie)).status).toBe(404);
  });

  it('em dia passado só cobre quem faltou', async () => {
    const s = await setup('2020-01');
    expect((await s.cover()).status).toBe(400);
    await s.absent();
    expect((await s.cover()).status).toBe(200);
  });
});

describe('desfazer e fechar', () => {
  it('desfaz a falta e o turno volta', async () => {
    const s = await setup();
    await s.absent();
    const [falta] = await s.history();
    const data = await json<Month>(await s.undo(falta.id));
    expect(data.alocacoes).toEqual([expect.objectContaining({ funcionario_id: s.person.id })]);
    expect(data.faltas).toEqual([]);
    expect((await s.undo(falta.id)).status).toBe(409);
    expect((await s.history())[0]).toMatchObject({ desfeita: true, pode_desfazer: false });
  });

  it('não desfaz o que uma mudança posterior usa', async () => {
    const s = await setup();
    await s.absent();
    await s.cover();
    await s.post('falta', s.managerCookie, { funcionario_id: s.outsider.id, data: s.day, turno_id: s.shift });
    const reassignment = (await s.history()).find((e) => e.tipo === 'remanejamento')!;
    expect((await s.undo(reassignment.id)).status).toBe(409);
  });

  it('só o administrador fecha, e mês fechado não muda', async () => {
    const s = await setup();
    expect((await s.post('fechar', s.managerCookie, {})).status).toBe(403);
    expect((await s.post('fechar', s.cookie, {})).status).toBe(200);
    expect((await s.absent()).status).toBe(409);
    expect((await s.cover()).status).toBe(409);
  });
});
