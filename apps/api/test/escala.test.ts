import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { call, json, login, seedSector, seedSession, seedUser } from './helpers.ts';

interface Cell {
  funcionario_id: string;
  atualizado_em: string;
  alocacoes: { turno_id: string; setor_id: string }[];
}

interface Schedule {
  alocacoes: { funcionario_id: string; data: string }[];
  pessoas: { id: string; setores: string[] }[];
  setores_geridos: string[];
  coberturas: unknown[];
}

async function link(org: string, person: string, sector: string, table = 'vinculos') {
  const stamp = new Date().toISOString();
  const extra = table === 'vinculos' ? ', principal' : '';
  await env.DB.prepare(
    `INSERT INTO ${table} (org_id, funcionario_id, setor_id, criado_em, atualizado_em${extra})
     VALUES (?, ?, ?, ?, ?${extra ? ', 1' : ''})`,
  )
    .bind(org, person, sector, stamp, stamp)
    .run();
}

async function scenario() {
  const admin = await seedSession('admin');
  const { org, ip, cookie } = admin;
  const sector = await seedSector(org);
  const person = await seedUser(org, 'funcionario');
  await link(org, person.id, sector);
  const shift = await json<{ id: string }>(
    await call('/turnos', {
      method: 'POST', cookie,
      body: { codigo: 'M', nome: 'Manhã', inicio: '07:00', fim: '13:00', noturno: false, cor: 'azul' },
    }),
  );
  await call('/escalas', { method: 'POST', cookie, body: { ano_mes: '2027-01' } });

  const manager = await seedUser(org, 'gestor');
  await link(org, manager.id, sector, 'gestores_setor');
  const managerCookie = await login(manager.matricula, ip);

  const put = (as: string, visto: string | null, alocacoes: object[], data = '2027-01-04', who = person.id) =>
    call('/escalas/2027-01/celula', { method: 'PUT', cookie: as, body: { funcionario_id: who, data, visto, alocacoes } });
  const read = async (as: string) => json<Schedule>(await call('/escalas/2027-01', { cookie: as }));
  return { ...admin, sector, person, shift: shift.id, managerCookie, put, read };
}

describe('escala em rascunho', () => {
  it('grava e apaga os turnos de um dia', async () => {
    const t = await scenario();
    const saved = await t.put(t.cookie, null, [{ turno_id: t.shift, setor_id: t.sector }]);
    expect(saved.status).toBe(200);
    const cell = await json<Cell>(saved);
    expect(cell.alocacoes).toEqual([expect.objectContaining({ turno_id: t.shift, setor_id: t.sector })]);
    expect((await t.read(t.cookie)).alocacoes).toHaveLength(1);

    expect((await t.put(t.cookie, cell.atualizado_em, [])).status).toBe(200);
    expect((await t.read(t.cookie)).alocacoes).toHaveLength(0);
  });

  it('responde 409 quando a célula mudou antes', async () => {
    const t = await scenario();
    const entry = [{ turno_id: t.shift, setor_id: t.sector }];
    await t.put(t.cookie, null, entry);
    expect((await t.put(t.managerCookie, null, [])).status).toBe(409);
    expect((await t.read(t.cookie)).alocacoes).toHaveLength(1);
  });

  it('criar o mesmo mês de novo não duplica nem apaga', async () => {
    const t = await scenario();
    await t.put(t.cookie, null, [{ turno_id: t.shift, setor_id: t.sector }]);
    const again = await call('/escalas', { method: 'POST', cookie: t.cookie, body: { ano_mes: '2027-01' } });
    expect((await json<Schedule>(again)).alocacoes).toHaveLength(1);
  });

  it('recusa setor sem vínculo, setor de outro gestor e data fora do mês', async () => {
    const t = await scenario();
    const other = await seedSector(t.org);
    const unlinked = await t.put(t.cookie, null, [{ turno_id: t.shift, setor_id: other }]);
    expect(unlinked.status).toBe(400);
    const foreign = await t.put(t.managerCookie, null, [{ turno_id: t.shift, setor_id: other }]);
    expect(foreign.status).toBe(400);
    expect((await t.put(t.cookie, null, [], '2027-02-01')).status).toBe(400);
  });

  it('o gestor só vê e edita quem é dos setores dele', async () => {
    const t = await scenario();
    const other = await seedSector(t.org);
    const stranger = await seedUser(t.org, 'funcionario');
    await link(t.org, stranger.id, other);
    const schedule = await t.read(t.managerCookie);
    expect(schedule.setores_geridos).toEqual([t.sector]);
    expect(schedule.pessoas.map((p) => p.id)).not.toContain(stranger.id);
    expect((await t.put(t.managerCookie, null, [], '2027-01-04', stranger.id)).status).toBe(404);
  });

  it('não mistura organizações e não abre para funcionário nem sem sessão', async () => {
    const t = await scenario();
    const another = await seedSession('admin');
    expect((await call('/escalas/2027-01', { cookie: another.cookie })).status).toBe(404);
    await call('/escalas', { method: 'POST', cookie: another.cookie, body: { ano_mes: '2027-01' } });
    expect((await t.put(another.cookie, null, [])).status).toBe(400);
    const plain = await login(t.person.matricula, t.ip);
    expect((await call('/escalas/2027-01', { cookie: plain })).status).toBe(403);
    expect((await call('/escalas/2027-01')).status).toBe(401);
  });
});

describe('cadastros de apoio', () => {
  it('cobertura confere setor e turno e não repete a combinação', async () => {
    const t = await scenario();
    const body = { setor_id: t.sector, turno_id: t.shift, tipo_dia: 'util', funcao: '', minimo: 2 };
    expect((await call('/coberturas', { method: 'POST', cookie: t.cookie, body })).status).toBe(201);
    expect((await call('/coberturas', { method: 'POST', cookie: t.cookie, body })).status).toBe(400);
    const foreign = { ...body, setor_id: crypto.randomUUID() };
    expect((await call('/coberturas', { method: 'POST', cookie: t.cookie, body: foreign })).status).toBe(400);
    expect((await call('/coberturas', { method: 'POST', cookie: t.managerCookie, body })).status).toBe(403);
    expect((await t.read(t.managerCookie)).coberturas).toHaveLength(1);
  });

  it('feriado exige data válida', async () => {
    const t = await scenario();
    const body = { data: '2027-02-30', nome: 'Inválido' };
    expect((await call('/feriados', { method: 'POST', cookie: t.cookie, body })).status).toBe(400);
  });

  it('o gestor lança indisponibilidade só para a própria equipe', async () => {
    const t = await scenario();
    const body = {
      funcionario_id: t.person.id, tipo: 'folga', data_ini: '2027-01-10', data_fim: '2027-01-11', status: 'aprovada', obs: '',
    };
    const made = await call('/indisponibilidades', { method: 'POST', cookie: t.managerCookie, body });
    expect(made.status).toBe(201);
    const stranger = await seedUser(t.org, 'funcionario');
    const refused = await call('/indisponibilidades', {
      method: 'POST', cookie: t.managerCookie, body: { ...body, funcionario_id: stranger.id },
    });
    expect(refused.status).toBe(400);
    const inverted = await call('/indisponibilidades', {
      method: 'POST', cookie: t.cookie, body: { ...body, data_fim: '2027-01-01' },
    });
    expect(inverted.status).toBe(400);
  });
});
