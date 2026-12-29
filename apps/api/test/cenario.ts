import { env } from 'cloudflare:workers';
import { call, json, login, seedSector, seedSession, seedUser } from './helpers.ts';

export async function link(org: string, person: string, sector: string, table = 'vinculos') {
  const stamp = new Date().toISOString();
  const extra = table === 'vinculos' ? ', principal' : '';
  await env.DB.prepare(
    `INSERT INTO ${table} (org_id, funcionario_id, setor_id, criado_em, atualizado_em${extra})
     VALUES (?, ?, ?, ?, ?${extra ? ', 1' : ''})`,
  )
    .bind(org, person, sector, stamp, stamp)
    .run();
}

/** Administrador, gestor, um setor, uma pessoa, o turno M e a escala do mês criada. */
export async function scheduleScenario(month = '2099-01') {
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
  await call('/escalas', { method: 'POST', cookie, body: { ano_mes: month } });
  const manager = await seedUser(org, 'gestor');
  await link(org, manager.id, sector, 'gestores_setor');
  const managerCookie = await login(manager.matricula, ip);

  const day = `${month}-05`;
  const entry = [{ turno_id: shift.id, setor_id: sector }];
  const post = (path: string, as: string, body: object) => call(`/escalas/${month}/${path}`, { method: 'POST', cookie: as, body });
  return {
    ...admin, month, day, sector, person, entry, shift: shift.id, managerCookie, post,
    put: (as: string, visto: string | null, alocacoes: object[], data = day) =>
      call(`/escalas/${month}/celula`, { method: 'PUT', cookie: as, body: { funcionario_id: person.id, data, visto, alocacoes } }),
    lock: (as: string, soltar = false) => post('bloqueio', as, { funcionario_id: person.id, data: day, soltar }),
  };
}
