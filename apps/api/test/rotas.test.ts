import { describe, expect, it } from 'vitest';
import app from '../src/index.ts';
import { call, login, seedOrg, seedSession, seedUser } from './helpers.ts';

/** Sem sessão por desenho. */
const PUBLIC = ['POST /api/auth/login', 'GET /api/auth/configuracao', 'GET /api/publica/:token'];
/** Qualquer pessoa com sessão, sobre a própria conta. */
const OWN = [
  'GET /api/auth/eu', 'POST /api/auth/logout', 'POST /api/auth/senha', 'GET /api/minha-escala',
  'POST /api/auth/mfa/verificar', 'POST /api/auth/mfa/iniciar', 'POST /api/auth/mfa/ativar', 'POST /api/auth/mfa/desativar',
];
/** Gestão: o funcionário e a gestão sem MFA são recusados. */
const MANAGEMENT = [
  'GET /api/funcionarios', 'GET /api/funcionarios/:id', 'POST /api/funcionarios', 'PUT /api/funcionarios/:id',
  'POST /api/funcionarios/:id/senha', 'POST /api/funcionarios/:id/mfa/zerar',
  ...['setores', 'turnos', 'regimes', 'coberturas', 'feriados'].flatMap((r) => [
    `GET /api/${r}`, `POST /api/${r}`, `PUT /api/${r}/:id`,
  ]),
  'GET /api/indisponibilidades', 'POST /api/indisponibilidades', 'PUT /api/indisponibilidades/:id',
  'GET /api/delegacoes', 'POST /api/delegacoes', 'POST /api/delegacoes/:id/revogar',
  'GET /api/escalas/:mes', 'POST /api/escalas', 'POST /api/escalas/:mes/publicar', 'POST /api/escalas/:mes/link',
  'POST /api/escalas/:mes/bloqueio', 'PUT /api/escalas/:mes/celula', 'POST /api/escalas/:mes/falta',
  'GET /api/escalas/:mes/candidatos', 'POST /api/escalas/:mes/cobrir', 'GET /api/escalas/:mes/excecoes',
  'POST /api/escalas/:mes/excecoes/:id/desfazer', 'POST /api/escalas/:mes/fechar', 'POST /api/escalas/:mes/lote',
  'GET /api/escalas/:mes/exportar.csv',
];

function request(route: string, cookie?: string) {
  const [method, path] = route.split(' ');
  const url = path.slice('/api'.length).replace(':mes', '2027-01').replace(/:\w+/g, 'x');
  return call(url, { method, cookie, body: method === 'GET' ? undefined : {} });
}

const registered = () => [
  ...new Set(
    app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path.replace(/\/$/, '')}`),
  ),
];

describe('guardas das rotas', () => {
  it('toda rota registrada está classificada', () => {
    expect(registered().sort()).toEqual([...PUBLIC, ...OWN, ...MANAGEMENT].sort());
  });

  it('sem sessão, só as públicas respondem', async () => {
    for (const route of [...OWN, ...MANAGEMENT]) expect([route, (await request(route)).status]).toEqual([route, 401]);
  });

  it('funcionário e gestão sem MFA não passam na gestão', async () => {
    const employee = await seedSession('funcionario');
    const { org, ip } = await seedOrg();
    const unprotected = await login((await seedUser(org, 'gestor', false, false)).matricula, ip);
    for (const route of MANAGEMENT) {
      expect([route, (await request(route, employee.cookie)).status]).toEqual([route, 403]);
      expect([route, (await request(route, unprotected)).status]).toEqual([route, 403]);
    }
  });
});
