import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import app from '../src/index.ts';
import { totpCode, totpStep } from '../src/totp.ts';
import { MFA_SECRET, PASSWORD, login, seedOrg, seedSector, seedSession, seedUser } from './helpers.ts';

/** Conta as idas ao D1: cada `first`, `all`, `run` ou `batch` é uma viagem. */
function counter(real: D1Database) {
  let trips = 0;
  const originals = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, key) {
        if (key === 'bind') return (...values: unknown[]) => wrap(target.bind(...values));
        const value = Reflect.get(target, key) as unknown;
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          trips++;
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    originals.set(proxy, statement);
    return proxy;
  };
  const DB = {
    prepare: (sql: string) => wrap(real.prepare(sql)),
    batch: (statements: D1PreparedStatement[]) => {
      trips++;
      return real.batch(statements.map((s) => originals.get(s) ?? s));
    },
  } as unknown as D1Database;
  return { DB, trips: () => trips };
}

async function measure(method: string, path: string, { cookie = '', body = undefined as unknown, ip = 'consultas' } = {}) {
  const db = counter(env.DB);
  const headers: Record<string, string> = { Cookie: cookie, 'CF-Connecting-IP': ip };
  if (method !== 'GET') headers['Content-Type'] = 'application/json';
  const res = await app.request(
    `/api${path}`,
    { method, headers, body: body === undefined ? undefined : JSON.stringify(body) },
    { ...env, DB: db.DB },
  );
  const data = res.status === 204 ? {} : ((await res.json()) as Record<string, unknown>);
  return { status: res.status, trips: db.trips(), data, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
}

describe('idas ao banco por requisição', () => {
  it('login: 2 (tentativas com o usuário, depois a sessão); código do MFA: 3', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'admin');
    const ok = await measure('POST', '/auth/login', { body: { matricula: user.matricula, senha: PASSWORD }, ip });
    expect([ok.status, ok.trips]).toEqual([200, 2]);
    const codigo = await totpCode(MFA_SECRET, totpStep());
    const verified = await measure('POST', '/auth/mfa/verificar', { cookie: ok.cookie, body: { codigo }, ip });
    expect([verified.status, verified.trips]).toEqual([204, 3]);
    const wrong = await measure('POST', '/auth/login', { body: { matricula: user.matricula, senha: 'x' }, ip });
    expect([wrong.status, wrong.trips]).toEqual([401, 2]);
  });

  it('leituras: sessão e mais uma', async () => {
    const { cookie } = await seedSession('admin');
    for (const path of ['/setores', '/regimes', '/coberturas', '/feriados', '/funcionarios', '/indisponibilidades']) {
      const res = await measure('GET', path, { cookie });
      expect([path, res.status, res.trips]).toEqual([path, 200, 2]);
    }
  });

  it('gravações de cadastro: sessão, conferências e gravação', async () => {
    const { cookie, org } = await seedSession('admin');
    const sector = await seedSector(org);
    const created = await measure('POST', '/setores', { cookie, body: { nome: 'A', cor: 'verde' } });
    expect([created.status, created.trips]).toEqual([201, 3]);
    const edited = await measure('PUT', `/setores/${created.data['id']}`, {
      cookie, body: { nome: 'B', cor: 'azul', atualizado_em: created.data['atualizado_em'] },
    });
    expect([edited.status, edited.trips]).toEqual([200, 3]);

    const person = {
      nome: 'Ana Souza', funcao: 'Técnica', perfil: 'gestor', fim_de_semana: 'sim',
      vinculos: [{ setor_id: sector, principal: true }], setores_geridos: [sector],
    };
    const made = await measure('POST', '/funcionarios', { cookie, body: person });
    expect([made.status, made.trips]).toEqual([201, 4]); // mais uma para achar a matrícula livre
    const changed = await measure('PUT', `/funcionarios/${made.data['id']}`, {
      cookie, body: { ...person, funcao: 'Enfermeira', atualizado_em: made.data['atualizado_em'] },
    });
    expect([changed.status, changed.trips]).toEqual([200, 3]);

    const absence = {
      funcionario_id: made.data['id'], tipo: 'folga', data_ini: '2027-01-04', data_fim: '2027-01-04', status: 'aprovada',
    };
    const asked = await measure('POST', '/indisponibilidades', { cookie, body: absence });
    expect([asked.status, asked.trips]).toEqual([201, 3]);
    const decided = await measure('PUT', `/indisponibilidades/${asked.data['id']}`, {
      cookie, body: { ...absence, status: 'recusada', atualizado_em: asked.data['atualizado_em'] },
    });
    expect([decided.status, decided.trips]).toEqual([200, 3]);
  });

  it('escala: ler o mês em 2 e gravar a célula em 3, inclusive com conflito', async () => {
    const { cookie, org } = await seedSession('admin');
    const sector = await seedSector(org);
    const person = await measure('POST', '/funcionarios', {
      cookie,
      body: {
        nome: 'Bia Lima', funcao: 'Técnica', perfil: 'funcionario', fim_de_semana: 'sim',
        vinculos: [{ setor_id: sector, principal: true }],
      },
    });
    const shift = await measure('POST', '/turnos', {
      cookie, body: { codigo: 'M', nome: 'Manhã', inicio: '07:00', fim: '13:00', cor: 'azul' },
    });
    const created = await measure('POST', '/escalas', { cookie, body: { ano_mes: '2027-03' } });
    expect([created.status, created.trips]).toEqual([201, 2]);
    const month = await measure('GET', '/escalas/2027-03', { cookie });
    expect([month.status, month.trips]).toEqual([200, 2]);

    const cell = {
      funcionario_id: person.data['id'], data: '2027-03-01', visto: null,
      alocacoes: [{ turno_id: shift.data['id'], setor_id: sector }],
    };
    const publication = { setor_id: sector, confirmar_avisos: true };
    const published = await measure('POST', '/escalas/2027-03/publicar', { cookie, body: publication });
    expect(published.trips).toBeLessThanOrEqual(3);
    const linked = await measure('POST', '/escalas/2027-03/link', { cookie, body: { setor_id: sector } });
    expect([linked.status, linked.trips]).toEqual([201, 3]);
    const view = await measure('GET', `/publica/${linked.data['token']}`);
    expect([view.status, view.trips]).toEqual([200, 1]);
    const mine = await measure('GET', '/minha-escala?mes=2027-03', { cookie });
    expect([mine.status, mine.trips]).toEqual([200, 2]);
    const onDay = { funcionario_id: person.data['id'], data: '2027-03-02', turno_id: shift.data['id'] };
    const candidates = await measure('GET', `/escalas/2027-03/candidatos?data=2027-03-02&turno_id=${onDay.turno_id}&setor_id=${sector}`, { cookie });
    expect([candidates.status, candidates.trips]).toEqual([200, 2]);
    const covered = await measure('POST', '/escalas/2027-03/cobrir', { cookie, body: { ...onDay, setor_id: sector } });
    expect([covered.status, covered.trips]).toEqual([200, 3]);
    const absent = await measure('POST', '/escalas/2027-03/falta', { cookie, body: onDay });
    expect([absent.status, absent.trips]).toEqual([200, 3]);
    const history = await measure('GET', '/escalas/2027-03/excecoes', { cookie });
    expect([history.status, history.trips]).toEqual([200, 2]);
    const last = (history.data['excecoes'] as { id: string }[])[0].id;
    const undone = await measure('POST', `/escalas/2027-03/excecoes/${last}/desfazer`, { cookie, body: {} });
    expect([undone.status, undone.trips]).toEqual([200, 3]);
    const delegations = await measure('GET', '/delegacoes', { cookie });
    expect([delegations.status, delegations.trips]).toEqual([200, 2]);
    const other = await measure('POST', '/setores', { cookie, body: { nome: 'Lote', cor: 'azul' } });
    const linkedBody = {
      nome: 'Caio Reis', funcao: 'Técnico', perfil: 'funcionario', fim_de_semana: 'sim',
      vinculos: [{ setor_id: other.data['id'], principal: true }],
    };
    const third = await measure('POST', '/funcionarios', { cookie, body: linkedBody });
    const batch = await measure('POST', '/escalas/2027-03/lote', {
      cookie,
      body: {
        setor_id: other.data['id'], origem: 'sugerida',
        itens: [{ funcionario_id: third.data['id'], data: '2027-03-10', turno_id: shift.data['id'] }],
      },
    });
    expect([batch.status, batch.trips]).toEqual([200, 3]);
    const lock = { funcionario_id: person.data['id'], data: '2027-03-01' };
    const locked = await measure('POST', '/escalas/2027-03/bloqueio', { cookie, body: lock });
    expect([locked.status, locked.trips]).toEqual([204, 2]);
    const freed = await measure('POST', '/escalas/2027-03/bloqueio', { cookie, body: { ...lock, soltar: true } });
    expect([freed.status, freed.trips]).toEqual([204, 2]);
    const saved = await measure('PUT', '/escalas/2027-03/celula', { cookie, body: cell });
    expect([saved.status, saved.trips]).toEqual([200, 3]);
    const stale = await measure('PUT', '/escalas/2027-03/celula', { cookie, body: cell });
    expect([stale.status, stale.trips]).toEqual([409, 2]);
    expect(stale.data['celula']).toMatchObject({
      atualizado_em: saved.data['atualizado_em'],
      alocacoes: [expect.objectContaining({ turno_id: shift.data['id'] })],
    });
  });

  it('MFA: iniciar em 2; ativar, desativar e zerar em 3', async () => {
    const { org, ip } = await seedOrg();
    const user = await seedUser(org, 'funcionario');
    const cookie = await login(user.matricula, ip);
    const started = await measure('POST', '/auth/mfa/iniciar', { cookie, body: {} });
    expect([started.status, started.trips]).toEqual([200, 2]);
    const codigo = await totpCode(String(started.data['chave']), totpStep());
    const activated = await measure('POST', '/auth/mfa/ativar', { cookie, body: { codigo } });
    expect([activated.status, activated.trips]).toEqual([200, 3]);
    const [backup] = activated.data['codigos'] as string[];
    const disabled = await measure('POST', '/auth/mfa/desativar', { cookie, body: { codigo: backup } });
    expect([disabled.status, disabled.trips]).toEqual([204, 3]);

    const admin = await seedSession('admin');
    const target = await seedUser(admin.org, 'gestor');
    const reset = await measure('POST', `/funcionarios/${target.id}/mfa/zerar`, { cookie: admin.cookie, body: {} });
    expect([reset.status, reset.trips]).toEqual([204, 3]);
  });
});
