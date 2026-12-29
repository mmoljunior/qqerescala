import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { scheduleScenario } from './cenario.ts';
import { call, json } from './helpers.ts';

describe('gravação em lote', () => {
  const setup = async () => {
    const s = await scheduleScenario();
    const item = (day: number) => ({ funcionario_id: s.person.id, data: `2099-01-${String(day).padStart(2, '0')}`, turno_id: s.shift });
    const send = (itens: object[], origem = 'sugerida') => s.post('lote', s.managerCookie, { setor_id: s.sector, origem, itens });
    return { ...s, item, send };
  };

  it('grava tudo numa vez, marcado como sugerido e destravado', async () => {
    const s = await setup();
    const res = await s.send([s.item(1), s.item(2)]);
    expect(res.status).toBe(200);
    expect((await json<{ alocacoes: unknown[]; celulas: unknown[] }>(res)).alocacoes).toHaveLength(2);
    const rows = await env.DB.prepare('SELECT origem, travada FROM alocacoes WHERE org_id = ?').bind(s.org).all();
    expect(rows.results).toEqual([{ origem: 'sugerida', travada: 0 }, { origem: 'sugerida', travada: 0 }]);
  });

  it('não grava nada se um dia já estiver ocupado, repetido ou fora do mês', async () => {
    const s = await setup();
    await s.send([s.item(1)]);
    expect((await s.send([s.item(2), s.item(1)])).status).toBe(409);
    expect((await s.send([s.item(3), s.item(3)])).status).toBe(400);
    expect((await s.send([{ ...s.item(3), data: '2099-02-01' }])).status).toBe(400);
    const month = await json<{ alocacoes: unknown[] }>(await call('/escalas/2099-01', { cookie: s.cookie }));
    expect(month.alocacoes).toHaveLength(1);
  });

  it('recusa setor publicado', async () => {
    const s = await setup();
    await s.post('publicar', s.cookie, { setor_id: s.sector, confirmar_avisos: true });
    expect((await s.send([s.item(1)])).status).toBe(409);
  });

  it('exporta o CSV sem deixar o texto virar fórmula', async () => {
    const s = await setup();
    await env.DB.prepare('UPDATE funcionarios SET nome = ? WHERE id = ?').bind('=1+1', s.person.id).run();
    await s.send([s.item(1)]);
    const res = await call(`/escalas/2099-01/exportar.csv?setor=${s.sector}`, { cookie: s.managerCookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const lines = (await res.text()).trim().split('\r\n');
    expect(lines[0]).toContain('data;matricula;nome;setor;turno;inicio;fim;horas');
    expect(lines[1]).toContain(`01/01/2099;${s.person.matricula};'=1+1;`);
    expect(lines[1]).toContain(';M;07:00;13:00;6');
  });
});
