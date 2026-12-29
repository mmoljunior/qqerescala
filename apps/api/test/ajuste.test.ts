import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { call, json } from './helpers.ts';
import { scheduleScenario } from './cenario.ts';

type Scenario = Awaited<ReturnType<typeof scheduleScenario>>;
type Cell = { atualizado_em: string };

async function publishedCell(month = '2099-01') {
  const t = await scheduleScenario(month);
  const saved = await json<Cell>(await t.put(t.cookie, null, t.entry));
  await t.post('publicar', t.cookie, { setor_id: t.sector, confirmar_avisos: true });
  return { ...t, version: saved.atualizado_em };
}

const rows = async (t: Scenario) =>
  (await env.DB.prepare(
    `SELECT a.excecao_id, a.encerrada_por, e.tipo, e.autor_id FROM alocacoes a
     LEFT JOIN excecoes e ON e.id = COALESCE(a.encerrada_por, a.excecao_id)
     WHERE a.org_id = ? ORDER BY a.criado_em`,
  ).bind(t.org).all<{ excecao_id: string | null; encerrada_por: string | null; tipo: string | null; autor_id: string | null }>()).results;
const count = async (t: Scenario) =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM excecoes WHERE org_id = ?').bind(t.org).first<{ n: number }>())!.n;

describe('ajuste depois de publicada', () => {
  it('encerra a alocação em vez de apagar e registra quem ajustou', async () => {
    const t = await publishedCell();
    expect((await t.put(t.managerCookie, t.version, [])).status).toBe(200);
    const [row] = await rows(t);
    expect(row.tipo).toBe('ajuste');
    expect(row.encerrada_por).not.toBeNull();
    expect(row.autor_id).not.toBeNull();
  });

  it('a alocação criada aponta para o ajuste; salvar sem mudar não cria outro', async () => {
    const t = await publishedCell();
    const removed = await json<Cell>(await t.put(t.cookie, t.version, []));
    const added = await json<Cell>(await t.put(t.cookie, removed.atualizado_em, t.entry));
    expect(await count(t)).toBe(2);
    expect((await rows(t)).filter((r) => !r.encerrada_por && r.excecao_id)).toHaveLength(1);
    await t.put(t.cookie, added.atualizado_em, t.entry);
    expect(await count(t)).toBe(2);
  });

  it('barra o ajuste que cria erro de regra', async () => {
    const t = await publishedCell();
    const other = '2099-01-09';
    await call('/indisponibilidades', {
      method: 'POST', cookie: t.cookie,
      body: { funcionario_id: t.person.id, tipo: 'folga', data_ini: other, data_fim: other, status: 'aprovada' },
    });
    const response = await t.put(t.cookie, null, t.entry, other);
    expect(response.status).toBe(400);
    expect((await json<{ campos: { alocacoes: string } }>(response)).campos.alocacoes).toContain('indisponibilidade');
    expect(await count(t)).toBe(0);
  });

  it('deixa tirar um turno que já estava com erro', async () => {
    const t = await publishedCell();
    await call('/indisponibilidades', {
      method: 'POST', cookie: t.cookie,
      body: { funcionario_id: t.person.id, tipo: 'folga', data_ini: t.day, data_fim: t.day, status: 'aprovada' },
    });
    expect((await t.put(t.cookie, t.version, [])).status).toBe(200);
  });

  it('não altera dia que já passou', async () => {
    const t = await publishedCell('2020-01');
    expect((await t.put(t.cookie, t.version, [])).status).toBe(400);
    expect(await count(t)).toBe(0);
  });
});
