# Entrega 2.1: regras, cadastros de apoio e grade em rascunho (plano de implementação)

> **Para quem executa:** use superpowers:executing-plans (nesta sessão) ou superpowers:subagent-driven-development, tarefa por tarefa. Os passos usam caixas (`- [ ]`) para acompanhar.

**Objetivo:** a gestão monta o mês à mão, com as regras R1 a R10 apontando erros e avisos.

**Arquitetura:** as regras são uma função pura, `validate`, em `packages/regras`; o Worker entrega os dados do mês numa só resposta e grava uma célula (pessoa × dia) por vez; o app valida no navegador a cada alteração.

**Stack:** TypeScript 5.9, Hono 4, D1, Angular 21, Vitest 4. Nenhuma dependência nova.

**Desenho:** [escala.md](escala.md). Ler junto.

## Restrições globais

- Textos, mensagens e commits em pt-BR; identificadores em inglês, salvo nomes de tabela e coluna. Sem `any`.
- Toda consulta e escrita filtra por `org_id`; escrita sempre com `db.batch` quando há mais de uma instrução.
- Sem biblioteca de UI e sem emoji; cores só por variável CSS; alvo de toque de 44px; nada informado só por cor.
- Regras de validação só em `packages/regras`.
- Um commit por tarefa, com a entrada no `CHANGELOG.md`.
- Antes de concluir: `npm run build`, `npm test` e `npm run typecheck` na raiz.
- Blocos `diff` se aplicam sobre o commit em que este plano entrou: salve o bloco num arquivo fora do repositório e rode `git apply --whitespace=nowarn arquivo.diff` na raiz.

## Escolhas feitas ao escrever o código

Vão além do desenho ou o ajustam. Mudar qualquer uma é barato antes da execução.

| Escolha | Motivo |
| --- | --- |
| Tabela `celulas`, com a versão de cada pessoa × dia | Sem ela, duas gravações simultâneas na mesma célula não viram 409 |
| Em rascunho o Worker não recusa erro de regra, só dado inválido (setor sem vínculo, turno repetido, setor de outro gestor) | O erro bloqueia a publicação, que chega na 2.2; aí o Worker roda `validate` |
| Tolerância de carga (R8) de 6 horas | Valor de partida, gravável em `organizacoes.config`; ainda sem tela |
| Plantão: a meta é em número de plantões, proporcional aos dias disponíveis, sem tolerância | A meta do regime é uma contagem |
| Cobertura (R9) casa o turno exato | Um turno D não conta como M e T |
| Regime sem pessoa (`regime_id` vazio): sem R3, R5, R7 e R8 | Não há parâmetros para conferir |
| Promover aviso a erro por organização fica para depois | Não há tela de regras nesta entrega |
| No menu, os cadastros ficam só em "Cadastros", também no PC | São sete; não cabem no cabeçalho |

## Arquivos

| Onde | Novo | Alterado |
| --- | --- | --- |
| `packages/regras/src` | `calendario.ts`, `escala.ts`, `escala.test.ts` | `index.ts`, `validacao.ts` |
| `packages/db/migrations` | `0002_escala.sql` | |
| `apps/api/src` | `visibilidade.ts`, `indisponibilidades.ts`, `escalas.ts` | `funcionarios.ts`, `cadastro.ts`, `recursos.ts`, `index.ts` |
| `apps/web/src/app` | `schedule/grid.ts`, `grid.spec.ts`, `schedule-page.ts`, `schedule-page.html` | cadastros genéricos, menu, rotas, `styles.css` |

---

## Tarefa 1: matrícula repetida no cadastro

Defeito da base, achado ao cadastrar 60 pessoas: quando a matrícula sorteada já existe, o D1 local demora cerca de 38 s, a mensagem não traz o nome da coluna e a resposta é 500, sem nova tentativa.

**Arquivos:** `apps/api/src/funcionarios.ts`, `apps/api/test/funcionarios.test.ts`

**Produz:** `freeMatricula(db: D1Database, prefix: string, random?: (max: number) => number): Promise<string>`

- [ ] **Passo 1: escrever o teste**

```diff
diff --git a/apps/api/test/funcionarios.test.ts b/apps/api/test/funcionarios.test.ts
index 1ae40bd..ed5abb7 100644
--- a/apps/api/test/funcionarios.test.ts
+++ b/apps/api/test/funcionarios.test.ts
@@ -1,6 +1,7 @@
 import { env } from 'cloudflare:workers';
 import { describe, expect, it } from 'vitest';
-import { call, json, login, seedSector, seedSession, seedUser } from './helpers.ts';
+import { call, json, login, seedOrg, seedSector, seedSession, seedUser } from './helpers.ts';
+import { freeMatricula } from '../src/funcionarios.ts';
 
 interface Person {
   id: string;
@@ -122,3 +123,13 @@ describe('funcionários', () => {
     expect((await call('/auth/eu', { cookie: again })).status).toBe(401);
   });
 });
+
+describe('matrícula', () => {
+  it('sorteia outra quando a primeira já está em uso', async () => {
+    const { org } = await seedOrg();
+    const taken = await seedUser(org, 'funcionario');
+    await env.DB.prepare('UPDATE funcionarios SET matricula = ? WHERE id = ?').bind('ZZ001', taken.id).run();
+    const numbers = [1, 7];
+    expect(await freeMatricula(env.DB, 'ZZ', () => numbers.shift()!)).toBe('ZZ007');
+  });
+});
```

- [ ] **Passo 2: ver falhar.** `npm test -w apps/api`. Esperado: falha, `freeMatricula` não existe.
- [ ] **Passo 3: implementar**

```diff
diff --git a/apps/api/src/funcionarios.ts b/apps/api/src/funcionarios.ts
index 9b35331..d35ba2e 100644
--- a/apps/api/src/funcionarios.ts
+++ b/apps/api/src/funcionarios.ts
@@ -115,6 +115,16 @@ function linkStatements(db: D1Database, session: Session, id: string, vinculos:
   ];
 }
 
+/** Confere antes de gravar: no D1 local a violação de UNIQUE demora e não chega com o nome da coluna. */
+export async function freeMatricula(db: D1Database, prefix: string, random = randomInt): Promise<string> {
+  for (let attempt = 0; attempt < 20; attempt++) {
+    const matricula = prefix + String(random(1000)).padStart(3, '0');
+    const taken = await db.prepare('SELECT 1 AS found FROM funcionarios WHERE matricula = ?').bind(matricula).first();
+    if (!taken) return matricula;
+  }
+  throw new Error('Sem matrícula livre');
+}
+
 export const funcionarios = new Hono<AppContext>();
 funcionarios.use(requireSession);
 
@@ -138,7 +148,7 @@ funcionarios.post('/', requireRole('admin'), async (c) => {
 
   // A matrícula é única no banco: em caso de colisão, sorteia outra.
   for (let attempt = 0; attempt < 20; attempt++) {
-    const matricula = prefix + String(randomInt(1000)).padStart(3, '0');
+    const matricula = await freeMatricula(db, prefix);
     try {
       await db.batch([
         db
```

- [ ] **Passo 4: ver passar.** `npm test -w apps/api`: 26 testes.
- [ ] **Passo 5: commit**

Antes do commit, acrescentar ao `CHANGELOG.md`, em **Não lançado > Corrigido**:

```markdown
- Cadastrar uma pessoa não falha mais quando a matrícula sorteada já existe.
```

```bash
git add CHANGELOG.md apps/api
git commit -m "fix: confere a matrícula sorteada antes de gravar" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 2: regras R1 a R10

**Arquivos:** `packages/regras/src/{calendario,escala,escala.test}.ts`, `index.ts`, `validacao.ts`

**Produz:**
- `validate(data: ScheduleData): Violation[]`, com `Violation = { regra, severidade, mensagem, funcionario_id?, data?, setor_id? }`
- `monthDays`, `weekday`, `addDays`, `shortDate`, `isDate`, `isMonth`, `dayType`, `DAY_TYPES`, `ABSENCE_TYPES`, `ABSENCE_STATUS`
- `Reader.date(campo)` e `Reader.optionalText(campo, max)`

- [ ] **Passo 1: escrever o teste**

**`packages/regras/src/escala.test.ts`** (arquivo novo)

```ts
import { describe, expect, it } from 'vitest';
import { monthDays } from './calendario';
import { type Allocation, type Person, type RegimeInfo, type ScheduleData, validate } from './escala';

const shift = (id: string, inicio: string, horas: number) => ({ id, codigo: id, inicio, duracao_min: horas * 60 });

const regime: RegimeInfo = {
  id: 'r', tipo: 'jornada', horas_dia_min: 360, max_dia_min: 720, plantoes_mes: null,
  descanso_min_h: 11, max_dias_seguidos: null, turnos: ['M', 'T', 'N', 'D'],
};

const ana: Person = {
  id: 'ana', nome: 'Ana', funcao: 'Técnico', regime_id: 'r', fim_de_semana: 'sim',
  max_fds_mes: null, plantoes_mes: null, escalavel: 1, setores: ['s1'],
};

const at = (data: string, turno_id: string, extra: Partial<Allocation> = {}): Allocation => ({
  funcionario_id: 'ana', data, turno_id, setor_id: 's1', ...extra,
});

function scenario(overrides: Partial<ScheduleData> = {}, person: Partial<Person> = {}, rules: Partial<RegimeInfo> = {}) {
  const data: ScheduleData = {
    ano_mes: '2027-01', tolerancia_h: 6, feriado_fds: false, feriados: [],
    turnos: [shift('M', '07:00', 6), shift('T', '13:00', 6), shift('D', '07:00', 12), shift('N', '19:00', 12)],
    regimes: [{ ...regime, ...rules }], pessoas: [{ ...ana, ...person }],
    alocacoes: [], anteriores: [], indisponibilidades: [], coberturas: [],
    ...overrides,
  };
  return validate(data);
}

/** Só a regra pedida, como `dia` ou mensagem sem dia. */
const days = (found: ReturnType<typeof validate>, rule: string) =>
  found.filter((v) => v.regra === rule).map((v) => v.data);

const absence = (status: 'aprovada' | 'pendente', data_ini: string, data_fim = data_ini) => ({
  funcionario_id: 'ana', tipo: 'folga' as const, data_ini, data_fim, status,
});

describe('regras de erro', () => {
  it('R1: setor sem vínculo, dispensado no remanejamento', () => {
    const found = scenario({
      alocacoes: [at('2027-01-04', 'M', { setor_id: 's2' }), at('2027-01-05', 'M', { setor_id: 's2', remanejado: true })],
    });
    expect(days(found, 'R1')).toEqual(['2027-01-04']);
    expect(found.find((v) => v.regra === 'R1')?.severidade).toBe('erro');
  });

  it('R2: indisponibilidade aprovada no dia', () => {
    const found = scenario({
      alocacoes: [at('2027-01-04', 'M'), at('2027-01-06', 'M')],
      indisponibilidades: [absence('aprovada', '2027-01-04', '2027-01-05')],
    });
    expect(days(found, 'R2')).toEqual(['2027-01-04']);
  });

  it('R3: turno fora do regime', () => {
    expect(days(scenario({ alocacoes: [at('2027-01-04', 'N')] }, {}, { turnos: ['M'] }), 'R3')).toEqual(['2027-01-04']);
  });

  it('R4: turnos sobrepostos, inclusive em setores diferentes', () => {
    const found = scenario({ alocacoes: [at('2027-01-04', 'D'), at('2027-01-04', 'M', { setor_id: 's2' })] }, {
      setores: ['s1', 's2'],
    });
    expect(days(found, 'R4')).toEqual(['2027-01-04']);
  });

  it('R5: descanso entre dias diferentes', () => {
    // N termina 05/01 às 07h e M começa no mesmo horário.
    const found = scenario({ alocacoes: [at('2027-01-04', 'N'), at('2027-01-05', 'M')] });
    expect(days(found, 'R5')).toEqual(['2027-01-05']);
  });

  it('R5: considera o último dia do mês anterior', () => {
    const found = scenario({ anteriores: [at('2026-12-31', 'N')], alocacoes: [at('2027-01-01', 'M')] });
    expect(days(found, 'R5')).toEqual(['2027-01-01']);
  });

  it('R5: M e T no mesmo dia são permitidos até o limite de horas do dia', () => {
    const two = { alocacoes: [at('2027-01-04', 'M'), at('2027-01-04', 'T')] };
    expect(days(scenario(two), 'R5')).toEqual([]);
    expect(days(scenario(two, {}, { max_dia_min: 480 }), 'R5')).toEqual(['2027-01-04']);
  });

  it('R6: quem não trabalha em fim de semana', () => {
    const found = scenario({ alocacoes: [at('2027-01-02', 'M'), at('2027-01-04', 'M')] }, { fim_de_semana: 'nao' });
    expect(days(found, 'R6')).toEqual(['2027-01-02']);
  });

  it('R6: alternado conta fins de semana, não dias', () => {
    const found = scenario(
      { alocacoes: [at('2027-01-02', 'M'), at('2027-01-03', 'M'), at('2027-01-09', 'M')] },
      { fim_de_semana: 'alternado', max_fds_mes: 1 },
    );
    expect(days(found, 'R6')).toEqual(['2027-01-09']);
  });

  it('R6: feriado só conta como fim de semana quando configurado', () => {
    const data = { alocacoes: [at('2027-01-01', 'M')], feriados: ['2027-01-01'] };
    expect(days(scenario(data, { fim_de_semana: 'nao' }), 'R6')).toEqual([]);
    expect(days(scenario({ ...data, feriado_fds: true }, { fim_de_semana: 'nao' }), 'R6')).toEqual(['2027-01-01']);
  });
});

describe('regras de aviso', () => {
  it('R7: dias seguidos, contando o mês anterior', () => {
    const found = scenario(
      { anteriores: [at('2026-12-30', 'M'), at('2026-12-31', 'M')], alocacoes: [at('2027-01-01', 'M')] },
      {}, { max_dias_seguidos: 2 },
    );
    expect(days(found, 'R7')).toEqual(['2027-01-01']);
  });

  it('R8: jornada fora da meta, com feriado e indisponibilidade abatidos', () => {
    // Janeiro de 2027 tem 21 dias de segunda a sexta; com 1 feriado e 1 folga, a meta é 19 × 6h.
    const data = { feriados: ['2027-01-01'], indisponibilidades: [absence('aprovada', '2027-01-04')] };
    expect(scenario(data).find((v) => v.regra === 'R8')?.mensagem).toBe('Ana: 0h de 114h no mês.');
    const worked = monthDays('2027-01').slice(4, 23).map((d) => at(d, 'M'));
    expect(scenario({ ...data, alocacoes: worked }).filter((v) => v.regra === 'R8')).toEqual([]);
  });

  it('R8: plantão compara o número de plantões, com ajuste por pessoa', () => {
    const rules = { tipo: 'plantao' as const, plantoes_mes: 15, descanso_min_h: 36 };
    expect(scenario({}, {}, rules).find((v) => v.regra === 'R8')?.mensagem).toBe('Ana: 0 de 15 plantões no mês.');
    expect(scenario({}, { plantoes_mes: 16 }, rules).find((v) => v.regra === 'R8')?.mensagem).toContain('de 16');
  });

  it('R8: quem não entra na escala não tem meta', () => {
    expect(scenario({}, { escalavel: 0 }).filter((v) => v.regra === 'R8')).toEqual([]);
  });

  it('R9: cobertura mínima por tipo de dia e função', () => {
    const coberturas = [
      { setor_id: 's1', turno_id: 'M', tipo_dia: 'sabado' as const, funcao: null, minimo: 1 },
      { setor_id: 's1', turno_id: 'M', tipo_dia: 'domingo' as const, funcao: 'Enfermeiro', minimo: 1 },
    ];
    const found = scenario({ coberturas, alocacoes: [at('2027-01-02', 'M'), at('2027-01-03', 'M')] });
    expect(days(found, 'R9')).not.toContain('2027-01-02');
    expect(days(found, 'R9')).toContain('2027-01-03');
  });

  it('R10: pedido pendente no dia', () => {
    const found = scenario({
      alocacoes: [at('2027-01-04', 'M')], indisponibilidades: [absence('pendente', '2027-01-04')],
    });
    expect(days(found, 'R10')).toEqual(['2027-01-04']);
    expect(found.find((v) => v.regra === 'R10')?.severidade).toBe('aviso');
  });
});

describe('volume', () => {
  it('valida 60 pessoas em um mês em menos de 200 ms', () => {
    const pessoas = Array.from({ length: 60 }, (_, i) => ({ ...ana, id: `p${i}` }));
    const alocacoes = pessoas.flatMap((p) => monthDays('2027-01').map((d) => at(d, 'M', { funcionario_id: p.id })));
    const coberturas = ['util', 'sabado', 'domingo'].map((tipo_dia) => ({
      setor_id: 's1', turno_id: 'M', tipo_dia: tipo_dia as 'util', funcao: null, minimo: 3,
    }));
    const start = performance.now();
    scenario({ pessoas, alocacoes, coberturas });
    expect(performance.now() - start).toBeLessThan(200);
  });
});
```

- [ ] **Passo 2: ver falhar.** `npm test -w packages/regras`. Esperado: não encontra `./calendario`.
- [ ] **Passo 3: implementar**

**`packages/regras/src/calendario.ts`** (arquivo novo)

```ts
/** Datas sempre em `YYYY-MM-DD`; as contas são em UTC para o fuso do aparelho não mudar o dia. */
const DAY = 86_400_000;

const toTime = (date: string): number => Date.parse(`${date}T00:00:00Z`);

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = toTime(value);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export const isMonth = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Número do dia desde 1970, para medir distâncias. */
export const dayNumber = (date: string): number => toTime(date) / DAY;

export const addDays = (date: string, days: number): string =>
  new Date(toTime(date) + days * DAY).toISOString().slice(0, 10);

/** 0 é domingo e 6 é sábado. */
export const weekday = (date: string): number => new Date(toTime(date)).getUTCDay();

export function monthDays(month: string): string[] {
  const [year, number] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export const DAY_TYPES = ['util', 'sabado', 'domingo', 'feriado'] as const;
export type DayType = (typeof DAY_TYPES)[number];

export function dayType(date: string, holidays: ReadonlySet<string>): DayType {
  if (holidays.has(date)) return 'feriado';
  const day = weekday(date);
  return day === 0 ? 'domingo' : day === 6 ? 'sabado' : 'util';
}

export const shortDate = (date: string): string => `${date.slice(8)}/${date.slice(5, 7)}`;
```

**`packages/regras/src/escala.ts`** (arquivo novo)

```ts
import { addDays, dayNumber, dayType, monthDays, shortDate, weekday } from './calendario';
import type { DayType } from './calendario';
import type { RegimeType, Weekend } from './tipos';

export const ABSENCE_TYPES = ['folga', 'afastamento', 'ferias', 'outro'] as const;
export type AbsenceType = (typeof ABSENCE_TYPES)[number];

export const ABSENCE_STATUS = ['pendente', 'aprovada', 'recusada'] as const;
export type AbsenceStatus = (typeof ABSENCE_STATUS)[number];

export interface ShiftInfo {
  id: string;
  codigo: string;
  inicio: string;
  duracao_min: number;
}

export interface RegimeInfo {
  id: string;
  tipo: RegimeType;
  horas_dia_min: number | null;
  max_dia_min: number;
  plantoes_mes: number | null;
  descanso_min_h: number | null;
  max_dias_seguidos: number | null;
  turnos: string[];
}

export interface Person {
  id: string;
  nome: string;
  funcao: string;
  regime_id: string | null;
  fim_de_semana: Weekend;
  max_fds_mes: number | null;
  plantoes_mes: number | null;
  /** 0: aparece nos cálculos, mas não tem meta. */
  escalavel: number;
  setores: string[];
}

export interface Allocation {
  funcionario_id: string;
  data: string;
  turno_id: string;
  setor_id: string;
  /** Criada por um remanejamento: dispensa a R1. */
  remanejado?: boolean;
}

export interface Absence {
  funcionario_id: string;
  tipo: AbsenceType;
  data_ini: string;
  data_fim: string;
  status: AbsenceStatus;
}

export interface Coverage {
  setor_id: string;
  turno_id: string;
  tipo_dia: DayType;
  funcao: string | null;
  minimo: number;
}

export interface ScheduleData {
  ano_mes: string;
  tolerancia_h: number;
  feriado_fds: boolean;
  feriados: string[];
  turnos: ShiftInfo[];
  regimes: RegimeInfo[];
  pessoas: Person[];
  alocacoes: Allocation[];
  /** Alocações do fim do mês anterior, para descanso e dias seguidos na virada. */
  anteriores: Allocation[];
  indisponibilidades: Absence[];
  coberturas: Coverage[];
}

export type Rule = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9' | 'R10';

export interface Violation {
  regra: Rule;
  severidade: 'erro' | 'aviso';
  mensagem: string;
  funcionario_id?: string;
  data?: string;
  setor_id?: string;
}

const ERRORS: readonly Rule[] = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'];

interface Slot extends Allocation {
  dia: number;
  /** Minutos desde 1970. */
  ini: number;
  fim: number;
}

const covers = (absence: Absence, date: string): boolean => absence.data_ini <= date && date <= absence.data_fim;

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

export function validate(data: ScheduleData): Violation[] {
  const found: Violation[] = [];
  const add = (regra: Rule, mensagem: string, where: Partial<Violation> = {}): void => {
    found.push({ regra, severidade: ERRORS.includes(regra) ? 'erro' : 'aviso', mensagem, ...where });
  };

  const holidays = new Set(data.feriados);
  const shifts = new Map(data.turnos.map((t) => [t.id, t]));
  const regimes = new Map(data.regimes.map((r) => [r.id, r]));
  const days = monthDays(data.ano_mes);
  const first = days[0];
  const absences = groupBy(data.indisponibilidades, (a) => a.funcionario_id);
  const slots = groupBy([...data.anteriores, ...data.alocacoes], (a) => a.funcionario_id);

  for (const person of data.pessoas) {
    const regime = person.regime_id ? regimes.get(person.regime_id) : undefined;
    const mine: Slot[] = (slots.get(person.id) ?? [])
      .flatMap((a) => {
        const shift = shifts.get(a.turno_id);
        if (!shift) return [];
        const dia = dayNumber(a.data);
        const ini = dia * 1440 + Number(shift.inicio.slice(0, 2)) * 60 + Number(shift.inicio.slice(3));
        return [{ ...a, dia, ini, fim: ini + shift.duracao_min }];
      })
      .sort((a, b) => a.ini - b.ini);
    const current = mine.filter((s) => s.data >= first);
    const own = absences.get(person.id) ?? [];
    const approved = own.filter((a) => a.status === 'aprovada');
    const pending = own.filter((a) => a.status === 'pendente');
    const at = (s: Slot): Partial<Violation> => ({ funcionario_id: person.id, data: s.data, setor_id: s.setor_id });
    const who = (s: Slot): string => `${person.nome}, ${shortDate(s.data)}:`;

    for (const s of current) {
      if (!s.remanejado && !person.setores.includes(s.setor_id)) add('R1', `${who(s)} setor sem vínculo.`, at(s));
      if (approved.some((a) => covers(a, s.data))) add('R2', `${who(s)} há indisponibilidade aprovada.`, at(s));
      if (regime && !regime.turnos.includes(s.turno_id)) add('R3', `${who(s)} turno fora do regime.`, at(s));
      if (pending.some((a) => covers(a, s.data))) add('R10', `${who(s)} há pedido pendente.`, at(s));
    }

    checkOverlapAndRest(mine, first, regime, who, at, add);
    if (person.fim_de_semana !== 'sim') checkWeekends(person, current, holidays, data.feriado_fds, who, at, add);
    if (regime?.max_dias_seguidos) checkStreak(mine, first, regime.max_dias_seguidos, who, at, add);
    if (regime && person.escalavel) {
      checkWorkload(person, regime, current, approved, days, holidays, data.tolerancia_h, add);
    }
  }

  checkCoverage(data, days, holidays, add);
  return found;
}

type Add = (regra: Rule, mensagem: string, where?: Partial<Violation>) => void;
type At = (s: Slot) => Partial<Violation>;
type Who = (s: Slot) => string;

/** R4 e R5. `mine` vem ordenado pelo início; só o turno posterior, se for deste mês, é apontado. */
function checkOverlapAndRest(mine: Slot[], first: string, regime: RegimeInfo | undefined, who: Who, at: At, add: Add): void {
  const rest = (regime?.descanso_min_h ?? 0) * 60;
  const perDay = new Map<number, number>();
  let latest: Slot | undefined; // o turno já visto que termina mais tarde
  let previousDayEnd = -Infinity; // fim mais tardio entre os dias anteriores ao atual
  for (const s of mine) {
    if (latest && s.dia !== latest.dia) previousDayEnd = latest.fim;
    const total = (perDay.get(s.dia) ?? 0) + s.fim - s.ini;
    perDay.set(s.dia, total);
    if (s.data >= first) {
      if (latest && s.ini < latest.fim) add('R4', `${who(s)} dois turnos no mesmo horário.`, at(s));
      else if (rest && s.ini - previousDayEnd < rest) add('R5', `${who(s)} descanso menor que ${rest / 60}h.`, at(s));
      if (regime && total > regime.max_dia_min) {
        add('R5', `${who(s)} mais de ${regime.max_dia_min / 60}h no dia.`, at(s));
      }
    }
    if (!latest || s.fim >= latest.fim) latest = s;
  }
}

/** Fim de semana é identificado pelo sábado; feriado em dia útil conta sozinho quando configurado. */
function weekendKey(date: string, holidays: ReadonlySet<string>, holidayCounts: boolean): string | null {
  const day = weekday(date);
  if (day === 6) return date;
  if (day === 0) return addDays(date, -1);
  return holidayCounts && holidays.has(date) ? date : null;
}

function checkWeekends(
  person: Person, current: Slot[], holidays: ReadonlySet<string>, holidayCounts: boolean, who: Who, at: At, add: Add,
): void {
  const worked: string[] = [];
  for (const s of current) {
    const key = weekendKey(s.data, holidays, holidayCounts);
    if (!key) continue;
    if (!worked.includes(key)) worked.push(key);
    if (person.fim_de_semana === 'nao') add('R6', `${who(s)} não trabalha em fim de semana.`, at(s));
    else if (person.max_fds_mes !== null && worked.indexOf(key) >= person.max_fds_mes) {
      add('R6', `${who(s)} passa de ${person.max_fds_mes} fim(ns) de semana no mês.`, at(s));
    }
  }
}

function checkStreak(mine: Slot[], first: string, max: number, who: Who, at: At, add: Add): void {
  let previous = -Infinity;
  let streak = 0;
  for (const s of mine) {
    if (s.dia === previous) continue;
    streak = s.dia === previous + 1 ? streak + 1 : 1;
    previous = s.dia;
    if (streak > max && s.data >= first) add('R7', `${who(s)} ${streak} dias seguidos.`, at(s));
  }
}

/** Meta do mês. Indisponibilidades aprovadas abatem a meta dos dias cobertos. */
export function monthTarget(
  person: Person, regime: RegimeInfo, approved: readonly Absence[], days: readonly string[], holidays: ReadonlySet<string>,
): number {
  const absent = (date: string): boolean => approved.some((a) => covers(a, date));
  if (regime.tipo === 'jornada') {
    const working = days.filter((d) => dayType(d, holidays) === 'util' && !absent(d));
    return working.length * (regime.horas_dia_min ?? 0);
  }
  const shifts = person.plantoes_mes ?? regime.plantoes_mes ?? 0;
  return Math.round((shifts * days.filter((d) => !absent(d)).length) / days.length);
}

function checkWorkload(
  person: Person, regime: RegimeInfo, current: Slot[], approved: Absence[], days: string[],
  holidays: ReadonlySet<string>, tolerance: number, add: Add,
): void {
  const target = monthTarget(person, regime, approved, days, holidays);
  const where = { funcionario_id: person.id };
  if (regime.tipo === 'plantao') {
    if (current.length !== target) add('R8', `${person.nome}: ${current.length} de ${target} plantões no mês.`, where);
    return;
  }
  const worked = current.reduce((sum, s) => sum + s.fim - s.ini, 0);
  if (Math.abs(worked - target) > tolerance * 60) {
    add('R8', `${person.nome}: ${worked / 60}h de ${target / 60}h no mês.`, where);
  }
}

function checkCoverage(data: ScheduleData, days: string[], holidays: ReadonlySet<string>, add: Add): void {
  const functions = new Map(data.pessoas.map((p) => [p.id, p.funcao.toLowerCase()]));
  const present = groupBy(data.alocacoes, (a) => `${a.data}|${a.setor_id}|${a.turno_id}`);
  const codes = new Map(data.turnos.map((t) => [t.id, t.codigo]));
  for (const date of days) {
    const type = dayType(date, holidays);
    for (const c of data.coberturas) {
      if (c.tipo_dia !== type) continue;
      const people = present.get(`${date}|${c.setor_id}|${c.turno_id}`) ?? [];
      const role = c.funcao?.toLowerCase();
      const count = role ? people.filter((a) => functions.get(a.funcionario_id) === role).length : people.length;
      if (count < c.minimo) {
        const what = `turno ${codes.get(c.turno_id) ?? '?'}${c.funcao ? ` (${c.funcao})` : ''}`;
        add('R9', `${shortDate(date)}: ${what} com ${count} de ${c.minimo}.`, { data: date, setor_id: c.setor_id });
      }
    }
  }
}
```

```diff
diff --git a/packages/regras/src/index.ts b/packages/regras/src/index.ts
index a4d82d8..0f20fab 100644
--- a/packages/regras/src/index.ts
+++ b/packages/regras/src/index.ts
@@ -2,3 +2,5 @@ export * from './matricula';
 export * from './tipos';
 export * from './turno';
 export * from './validacao';
+export * from './calendario';
+export * from './escala';
diff --git a/packages/regras/src/validacao.ts b/packages/regras/src/validacao.ts
index 3fb67b9..492ecd3 100644
--- a/packages/regras/src/validacao.ts
+++ b/packages/regras/src/validacao.ts
@@ -1,3 +1,5 @@
+import { isDate } from './calendario';
+
 export type FieldErrors = Record<string, string>;
 
 export class ValidationError extends Error {
@@ -59,6 +61,21 @@ export class Reader {
     return value as string;
   }
 
+  date(field: string): string {
+    const value = this.data[field];
+    if (typeof value !== 'string' || !isDate(value)) {
+      this.fail(field, 'Informe uma data válida.');
+      return '';
+    }
+    return value;
+  }
+
+  /** Texto livre que pode ficar vazio. */
+  optionalText(field: string, max: number): string {
+    const value = this.data[field];
+    return value === undefined || value === null || value === '' ? '' : this.text(field, max);
+  }
+
   optionalId(field: string): string | null {
     const value = this.data[field];
     return value === undefined || value === null || value === '' ? null : this.text(field, 40);
```

- [ ] **Passo 4: ver passar.** `npm test -w packages/regras`: 22 testes. `npm run typecheck`: sem erros.
- [ ] **Passo 5: commit**

Antes do commit, acrescentar ao `CHANGELOG.md`, em **Não lançado > Adicionado**:

```markdown
- Regras R1 a R10 da escala em `packages/regras`, cada uma com teste.
```

```bash
git add CHANGELOG.md packages/regras
git commit -m "feat: adiciona as regras R1 a R10" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 3: banco e API da escala

**Arquivos:** migration `0002`, `apps/api/src/*` e `apps/api/test/escala.test.ts`

**Consome:** `Reader`, `isMonth`, `monthDays`, `addDays`, `DAY_TYPES`, `ABSENCE_TYPES`, `ABSENCE_STATUS` (tarefa 2).

**Produz:**

| Rota (`/api`) | Quem | Resposta |
| --- | --- | --- |
| `GET /coberturas`, `/feriados` | admin, gestor | lista |
| `POST`, `PUT /coberturas`, `/feriados` | admin | registro |
| `GET`, `POST`, `PUT /indisponibilidades` | admin, gestor (própria equipe) | lista ou registro |
| `POST /escalas` `{ ano_mes }` | admin, gestor | dados do mês (201) |
| `GET /escalas/:mes` | admin, gestor | `ScheduleData` mais `id`, `fechada`, `setores`, `setores_geridos`, `celulas`; 404 sem escala |
| `PUT /escalas/:mes/celula` `{ funcionario_id, data, visto, alocacoes: [{ turno_id, setor_id }] }` | admin, gestor | `{ funcionario_id, data, atualizado_em, alocacoes }`; 409 se a célula mudou |

- [ ] **Passo 1: escrever o teste**

**`apps/api/test/escala.test.ts`** (arquivo novo)

```ts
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
```

- [ ] **Passo 2: ver falhar.** `npm test -w apps/api`. Esperado: os 9 testes novos falham com 404.
- [ ] **Passo 3: migration**

**`packages/db/migrations/0002_escala.sql`** (arquivo novo)

```sql
CREATE TABLE coberturas (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  turno_id TEXT NOT NULL REFERENCES turnos(id),
  tipo_dia TEXT NOT NULL CHECK (tipo_dia IN ('util', 'sabado', 'domingo', 'feriado')),
  funcao TEXT NOT NULL DEFAULT '',
  minimo INTEGER NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, setor_id, turno_id, tipo_dia, funcao)
);

CREATE TABLE feriados (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  data TEXT NOT NULL,
  nome TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, data)
);

CREATE TABLE indisponibilidades (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('folga', 'afastamento', 'ferias', 'outro')),
  data_ini TEXT NOT NULL,
  data_fim TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pendente', 'aprovada', 'recusada')),
  obs TEXT NOT NULL DEFAULT '',
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX indisponibilidades_periodo ON indisponibilidades (org_id, data_fim, data_ini);

CREATE TABLE escalas (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  ano_mes TEXT NOT NULL,
  fechada_em TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  UNIQUE (org_id, ano_mes)
);

-- Sem linha, o setor está em rascunho. A publicação chega na entrega 2.2.
CREATE TABLE escala_setores (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  escala_id TEXT NOT NULL REFERENCES escalas(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  status TEXT NOT NULL CHECK (status IN ('rascunho', 'publicada')),
  versao INTEGER NOT NULL DEFAULT 0,
  publicada_em TEXT,
  token_leitura TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (escala_id, setor_id)
);

CREATE TABLE excecoes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  escala_id TEXT NOT NULL REFERENCES escalas(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('troca', 'permuta', 'falta', 'remanejamento', 'ajuste')),
  autor_id TEXT NOT NULL,
  em_nome_de_id TEXT,
  observacao TEXT NOT NULL DEFAULT '',
  cancelada_em TEXT,
  cancelada_por TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);

CREATE TABLE alocacoes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  escala_id TEXT NOT NULL REFERENCES escalas(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  data TEXT NOT NULL,
  turno_id TEXT NOT NULL REFERENCES turnos(id),
  setor_id TEXT NOT NULL REFERENCES setores(id),
  origem TEXT NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'sugerida')),
  travada INTEGER NOT NULL DEFAULT 1,
  excecao_id TEXT REFERENCES excecoes(id),
  encerrada_por TEXT REFERENCES excecoes(id),
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE UNIQUE INDEX alocacoes_ativas ON alocacoes (escala_id, funcionario_id, data, turno_id) WHERE encerrada_por IS NULL;
CREATE INDEX alocacoes_mes ON alocacoes (org_id, data);

-- Versão de cada célula (pessoa × dia), para a gravação concorrente virar 409.
CREATE TABLE celulas (
  org_id TEXT NOT NULL REFERENCES organizacoes(id),
  escala_id TEXT NOT NULL REFERENCES escalas(id),
  funcionario_id TEXT NOT NULL REFERENCES funcionarios(id),
  data TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (escala_id, funcionario_id, data)
);
```

- [ ] **Passo 4: implementar**

**`apps/api/src/visibilidade.ts`** (arquivo novo)

```ts
import type { Session } from './env.ts';

/**
 * Condição "quem eu enxergo": o administrador vê todos; o gestor, quem tem vínculo com um setor dele.
 * Usa os parâmetros `?1` (organização) e `?2` (o valor de `bind`).
 */
export function visiblePeople(session: Session, column: string): { sql: string; bind: string } {
  const sql = `(?2 = '' OR EXISTS (
    SELECT 1 FROM vinculos v JOIN gestores_setor g ON g.setor_id = v.setor_id AND g.org_id = v.org_id
    WHERE v.funcionario_id = ${column} AND v.org_id = ?1 AND g.funcionario_id = ?2))`;
  return { sql, bind: session.perfil === 'admin' ? '' : session.id };
}

/** Setores que a pessoa pode editar. */
export async function managedSectors(db: D1Database, session: Session): Promise<string[]> {
  const query =
    session.perfil === 'admin'
      ? db.prepare('SELECT id FROM setores WHERE org_id = ? AND ativo = 1').bind(session.org_id)
      : db.prepare('SELECT setor_id AS id FROM gestores_setor WHERE org_id = ? AND funcionario_id = ?').bind(session.org_id, session.id);
  const { results } = await query.all<{ id: string }>();
  return results.map((r) => r.id);
}
```

**`apps/api/src/indisponibilidades.ts`** (arquivo novo)

```ts
import { ABSENCE_STATUS, ABSENCE_TYPES, Reader } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { historyStatement, newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { conflict, notFound } from './errors.ts';
import { visiblePeople } from './visibilidade.ts';

const COLUMNS = ['funcionario_id', 'tipo', 'data_ini', 'data_fim', 'status', 'obs', 'ativo'] as const;

/** O gestor só enxerga e altera pedidos de quem trabalha nos setores dele. */
async function read(db: D1Database, session: Session, id?: string): Promise<Record<string, unknown>[]> {
  const visible = visiblePeople(session, 'i.funcionario_id');
  const { results } = await db
    .prepare(
      `SELECT i.id, ${COLUMNS.map((c) => `i.${c}`).join(', ')}, i.atualizado_em, f.nome
       FROM indisponibilidades i JOIN funcionarios f ON f.id = i.funcionario_id AND f.org_id = i.org_id
       WHERE i.org_id = ?1 AND ${visible.sql} ${id ? 'AND i.id = ?3' : ''}
       ORDER BY i.data_ini DESC LIMIT 500`,
    )
    .bind(session.org_id, visible.bind, ...(id ? [id] : []))
    .all<Record<string, unknown>>();
  return results;
}

async function input(db: D1Database, session: Session, body: unknown) {
  const r = new Reader(body);
  const values = {
    funcionario_id: r.text('funcionario_id', 40),
    tipo: r.oneOf('tipo', ABSENCE_TYPES),
    data_ini: r.date('data_ini'),
    data_fim: r.date('data_fim'),
    status: r.oneOf('status', ABSENCE_STATUS),
    obs: r.optionalText('obs', 200),
    ativo: r.flag('ativo', true),
  };
  if (values.data_fim < values.data_ini) r.fail('data_fim', 'O fim é antes do início.');
  const visible = visiblePeople(session, 'f.id');
  const person = await db
    .prepare(`SELECT 1 AS found FROM funcionarios f WHERE f.org_id = ?1 AND ${visible.sql} AND f.id = ?3`)
    .bind(session.org_id, visible.bind, values.funcionario_id)
    .first();
  if (!person) r.fail('funcionario_id', 'Pessoa inválida.');
  r.done();
  return values;
}

export const indisponibilidades = new Hono<AppContext>();
indisponibilidades.use(requireSession, requireRole('admin', 'gestor'));

indisponibilidades.get('/', async (c) => c.json(await read(c.env.DB, c.get('session'))));

indisponibilidades.post('/', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const values = await input(db, session, await c.req.json().catch(() => null));
  const id = newId();
  const stamp = now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO indisponibilidades (id, org_id, ${COLUMNS.join(', ')}, criado_em, atualizado_em)
         VALUES (?, ?, ${COLUMNS.map(() => '?').join(', ')}, ?, ?)`,
      )
      .bind(id, session.org_id, ...COLUMNS.map((k) => values[k]), stamp, stamp),
    historyStatement(db, { table: 'indisponibilidades', id, session, action: 'criar', before: null, after: values, stamp }),
  ]);
  return c.json((await read(db, session, id))[0], 201);
});

indisponibilidades.put('/:id', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const id = c.req.param('id') ?? '';
  const [before] = await read(db, session, id);
  if (!before) throw notFound();
  const body = (await c.req.json().catch(() => null)) as { atualizado_em?: unknown } | null;
  const values = await input(db, session, body);
  const seen = String(body?.atualizado_em);
  if (seen !== before['atualizado_em']) throw conflict();
  const stamp = now(seen);
  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE indisponibilidades SET ${COLUMNS.map((k) => `${k} = ?`).join(', ')}, atualizado_em = ?
         WHERE id = ? AND org_id = ? AND atualizado_em = ?`,
      )
      .bind(...COLUMNS.map((k) => values[k]), stamp, id, session.org_id, seen),
    historyStatement(db, { table: 'indisponibilidades', id, session, action: 'editar', before, after: values, stamp }),
  ]);
  if (!update.meta.changes) throw conflict();
  return c.json((await read(db, session, id))[0]);
});
```

**`apps/api/src/escalas.ts`** (arquivo novo)

```ts
import { Reader, addDays, isMonth, monthDays } from '@qqerescala/regras';
import { Hono } from 'hono';
import { requireRole, requireSession } from './auth.ts';
import { newId, now } from './db.ts';
import type { AppContext, Session } from './env.ts';
import { conflict, notFound } from './errors.ts';
import { managedSectors } from './visibilidade.ts';

type Row = Record<string, unknown>;

const DEFAULT_TOLERANCE_H = 6;

function monthParam(value: string | undefined): string {
  if (!value || !isMonth(value)) throw notFound();
  return value;
}

const findSchedule = (db: D1Database, session: Session, month: string) =>
  db
    .prepare('SELECT id, fechada_em FROM escalas WHERE org_id = ? AND ano_mes = ?')
    .bind(session.org_id, month)
    .first<{ id: string; fechada_em: string | null }>();

/** Tudo o que a grade e as regras precisam para o mês. */
async function load(db: D1Database, session: Session, month: string) {
  const schedule = await findSchedule(db, session, month);
  if (!schedule) throw notFound();
  const days = monthDays(month);
  const [first, last] = [days[0], days[days.length - 1]];
  const org = session.org_id;
  const all = (sql: string, ...binds: (string | number)[]) => db.prepare(sql).bind(...binds);

  const [config, sectors, shifts, regimes, regimeShifts, people, links, allocations, cells, holidays, absences, coverage] =
    (
      await db.batch<Row>([
        all('SELECT config FROM organizacoes WHERE id = ?', org),
        all('SELECT id, nome FROM setores WHERE org_id = ? AND ativo = 1 ORDER BY nome', org),
        all('SELECT id, codigo, nome, inicio, duracao_min, cor, ativo FROM turnos WHERE org_id = ? ORDER BY inicio', org),
        all(
          `SELECT id, tipo, horas_dia_min, max_dia_min, plantoes_mes, descanso_min_h, max_dias_seguidos
           FROM regimes WHERE org_id = ?`,
          org,
        ),
        all('SELECT regime_id, turno_id FROM regime_turnos WHERE org_id = ?', org),
        all(
          `SELECT id, nome, funcao, regime_id, fim_de_semana, max_fds_mes, plantoes_mes, escalavel
           FROM funcionarios WHERE org_id = ? AND ativo = 1 ORDER BY nome`,
          org,
        ),
        all('SELECT funcionario_id, setor_id, principal FROM vinculos WHERE org_id = ?', org),
        all(
          `SELECT a.funcionario_id, a.data, a.turno_id, a.setor_id, e.tipo AS excecao
           FROM alocacoes a LEFT JOIN excecoes e ON e.id = a.excecao_id
           WHERE a.org_id = ? AND a.data BETWEEN ? AND ? AND a.encerrada_por IS NULL`,
          org, addDays(first, -31), last,
        ),
        all('SELECT funcionario_id, data, atualizado_em FROM celulas WHERE org_id = ? AND escala_id = ?', org, schedule.id),
        all('SELECT data FROM feriados WHERE org_id = ? AND ativo = 1 AND data BETWEEN ? AND ?', org, first, last),
        all(
          `SELECT funcionario_id, tipo, data_ini, data_fim, status FROM indisponibilidades
           WHERE org_id = ? AND ativo = 1 AND status <> 'recusada' AND data_fim >= ? AND data_ini <= ?`,
          org, first, last,
        ),
        all(
          'SELECT setor_id, turno_id, tipo_dia, funcao, minimo FROM coberturas WHERE org_id = ? AND ativo = 1',
          org,
        ),
      ])
    ).map((r) => r.results);

  const managed = new Set(await managedSectors(db, session));
  const sectorsOf = (id: unknown) => links.filter((l) => l['funcionario_id'] === id).map((l) => String(l['setor_id']));
  // Entra quem trabalha num setor gerido ou já está alocado nele neste mês.
  const visible = new Set(
    people
      .filter((p) => session.perfil === 'admin' || sectorsOf(p['id']).some((s) => managed.has(s)))
      .map((p) => p['id']),
  );
  for (const a of allocations) if (managed.has(String(a['setor_id']))) visible.add(a['funcionario_id']);
  const mine = (rows: Row[]) => rows.filter((r) => visible.has(r['funcionario_id']));
  const allocation = (a: Row) => ({
    funcionario_id: a['funcionario_id'],
    data: a['data'],
    turno_id: a['turno_id'],
    setor_id: a['setor_id'],
    remanejado: a['excecao'] === 'remanejamento',
  });
  const settings = JSON.parse(String(config[0]?.['config'] ?? '{}')) as { tolerancia_h?: number; feriado_fds?: boolean };

  return {
    id: schedule.id,
    fechada: !!schedule.fechada_em,
    ano_mes: month,
    tolerancia_h: settings.tolerancia_h ?? DEFAULT_TOLERANCE_H,
    feriado_fds: settings.feriado_fds ?? false,
    setores: sectors,
    setores_geridos: [...managed],
    feriados: holidays.map((h) => h['data']),
    turnos: shifts,
    regimes: regimes.map((r) => ({
      ...r,
      turnos: regimeShifts.filter((l) => l['regime_id'] === r['id']).map((l) => l['turno_id']),
    })),
    pessoas: people
      .filter((p) => visible.has(p['id']))
      .map((p) => ({
        ...p,
        setores: sectorsOf(p['id']),
        setor_principal: links.find((l) => l['funcionario_id'] === p['id'] && l['principal'])?.['setor_id'] ?? null,
      })),
    alocacoes: mine(allocations).filter((a) => String(a['data']) >= first).map(allocation),
    anteriores: mine(allocations).filter((a) => String(a['data']) < first).map(allocation),
    celulas: mine(cells),
    indisponibilidades: mine(absences),
    coberturas: coverage
      .filter((c) => managed.has(String(c['setor_id'])))
      .map((c) => ({ ...c, funcao: c['funcao'] || null })),
  };
}

export const escalas = new Hono<AppContext>();
escalas.use(requireSession, requireRole('admin', 'gestor'));

escalas.get('/:mes', async (c) => c.json(await load(c.env.DB, c.get('session'), monthParam(c.req.param('mes')))));

escalas.post('/', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const r = new Reader(await c.req.json().catch(() => null));
  const month = r.text('ano_mes', 7);
  if (!isMonth(month)) r.fail('ano_mes', 'Use o formato AAAA-MM.');
  r.done();
  const stamp = now();
  // Dois gestores criando o mesmo mês ao mesmo tempo recebem a mesma escala.
  await db
    .prepare(
      `INSERT INTO escalas (id, org_id, ano_mes, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (org_id, ano_mes) DO NOTHING`,
    )
    .bind(newId(), session.org_id, month, stamp, stamp)
    .run();
  return c.json(await load(db, session, month), 201);
});

/** Substitui os turnos de uma pessoa num dia, só nos setores que quem grava administra. */
escalas.put('/:mes/celula', async (c) => {
  const session = c.get('session');
  const db = c.env.DB;
  const month = monthParam(c.req.param('mes'));
  const schedule = await findSchedule(db, session, month);
  if (!schedule) throw notFound();
  const body = await c.req.json().catch(() => null);
  const r = new Reader(body);
  const person = r.text('funcionario_id', 40);
  const date = r.date('data');
  if (!date.startsWith(`${month}-`)) r.fail('data', 'Data fora do mês.');
  const seen = (body as { visto?: unknown } | null)?.visto ?? null;
  const entries = r.list('alocacoes', 4).map((v) => {
    const entry = (v ?? {}) as { turno_id?: unknown; setor_id?: unknown };
    return { turno_id: String(entry.turno_id), setor_id: String(entry.setor_id) };
  });

  const managed = await managedSectors(db, session);
  const found = await db
    .prepare('SELECT escalavel FROM funcionarios WHERE id = ? AND org_id = ? AND ativo = 1')
    .bind(person, session.org_id)
    .first<{ escalavel: number }>();
  if (!found) r.fail('funcionario_id', 'Pessoa inválida.');
  else if (!found.escalavel && entries.length) r.fail('funcionario_id', 'Esta pessoa não entra na escala.');

  const links = await db
    .prepare('SELECT setor_id FROM vinculos WHERE funcionario_id = ? AND org_id = ?')
    .bind(person, session.org_id)
    .all<{ setor_id: string }>();
  const linked = new Set(links.results.map((l) => l.setor_id));
  // O gestor só mexe em quem trabalha num setor dele.
  if (session.perfil !== 'admin' && !managed.some((s) => linked.has(s))) throw notFound();

  const shifts = await db
    .prepare('SELECT id FROM turnos WHERE org_id = ? AND ativo = 1')
    .bind(session.org_id)
    .all<{ id: string }>();
  const known = new Set(shifts.results.map((s) => s.id));
  if (entries.some((e) => !known.has(e.turno_id))) r.fail('alocacoes', 'Turno inválido.');
  if (entries.some((e) => !managed.includes(e.setor_id))) r.fail('alocacoes', 'Setor fora da sua gestão.');
  // Em rascunho, alocar sem vínculo é remanejamento, que só existe depois de publicada.
  if (entries.some((e) => !linked.has(e.setor_id))) r.fail('alocacoes', 'A pessoa não tem vínculo com este setor.');
  if (new Set(entries.map((e) => e.turno_id)).size !== entries.length) r.fail('alocacoes', 'Turno repetido no dia.');

  const marks = managed.map(() => '?').join(',') || 'NULL';
  const key = [schedule.id, person, date] as const;
  const other = await db
    .prepare(
      `SELECT turno_id FROM alocacoes WHERE escala_id = ? AND funcionario_id = ? AND data = ?
       AND encerrada_por IS NULL AND setor_id NOT IN (${marks})`,
    )
    .bind(...key, ...managed)
    .all<{ turno_id: string }>();
  if (entries.some((e) => other.results.some((o) => o.turno_id === e.turno_id))) {
    r.fail('alocacoes', 'A pessoa já tem este turno em outro setor.');
  }
  r.done();

  const cell = await db
    .prepare('SELECT atualizado_em FROM celulas WHERE escala_id = ? AND funcionario_id = ? AND data = ?')
    .bind(...key)
    .first<{ atualizado_em: string }>();
  if ((cell?.atualizado_em ?? null) !== seen) throw conflict();
  const stamp = now(cell?.atualizado_em);

  // A primeira instrução só grava se a célula não mudou; as demais dependem do novo carimbo.
  const guard = 'EXISTS (SELECT 1 FROM celulas WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND atualizado_em = ?)';
  const claim = cell
    ? db
        .prepare('UPDATE celulas SET atualizado_em = ? WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND atualizado_em = ?')
        .bind(stamp, ...key, cell.atualizado_em)
    : db
        .prepare(
          `INSERT INTO celulas (org_id, escala_id, funcionario_id, data, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(session.org_id, ...key, stamp, stamp);
  const [claimed] = await db.batch([
    claim,
    db
      .prepare(
        `DELETE FROM alocacoes WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND encerrada_por IS NULL
         AND setor_id IN (${marks}) AND ${guard}`,
      )
      .bind(...key, ...managed, ...key, stamp),
    ...entries.map((e) =>
      db
        .prepare(
          `INSERT INTO alocacoes (id, org_id, escala_id, funcionario_id, data, turno_id, setor_id, criado_em, atualizado_em)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(newId(), session.org_id, ...key, e.turno_id, e.setor_id, stamp, stamp, ...key, stamp),
    ),
  ]);
  if (!claimed.meta.changes) throw conflict();

  const saved = await db
    .prepare(
      `SELECT funcionario_id, data, turno_id, setor_id FROM alocacoes
       WHERE escala_id = ? AND funcionario_id = ? AND data = ? AND encerrada_por IS NULL`,
    )
    .bind(...key)
    .all<Row>();
  return c.json({ funcionario_id: person, data: date, atualizado_em: stamp, alocacoes: saved.results });
});
```

```diff
diff --git a/apps/api/src/cadastro.ts b/apps/api/src/cadastro.ts
index 86ecb23..a776c63 100644
--- a/apps/api/src/cadastro.ts
+++ b/apps/api/src/cadastro.ts
@@ -17,10 +17,13 @@ export interface Link {
 }
 
 export interface Resource {
-  table: 'setores' | 'turnos' | 'regimes';
+  table: 'setores' | 'turnos' | 'regimes' | 'coberturas' | 'feriados';
   columns: readonly string[];
-  /** Coluna que não pode repetir dentro da organização. */
-  unique: string;
+  /** Colunas que, juntas, não repetem dentro da organização; o erro aparece no campo da primeira. */
+  unique: readonly [string, ...string[]];
+  order?: string;
+  /** Colunas que apontam para registros da mesma organização. */
+  refs?: Readonly<Record<string, string>>;
   parse: (r: Reader) => Values;
   link?: Link;
 }
@@ -36,11 +39,11 @@ export async function assertOwned(db: D1Database, table: string, orgId: string,
   return row?.n === ids.length;
 }
 
-export function cadastro({ table, columns, unique, parse, link }: Resource): Hono<AppContext> {
+export function cadastro({ table, columns, unique, order = 'nome', refs = {}, parse, link }: Resource): Hono<AppContext> {
   const select = `SELECT id, ${columns.join(', ')}, ativo, atualizado_em FROM ${table}`;
 
   async function read(db: D1Database, session: Session, id?: string) {
-    const where = id ? ' WHERE org_id = ? AND id = ?' : ' WHERE org_id = ? ORDER BY nome';
+    const where = id ? ' WHERE org_id = ? AND id = ?' : ` WHERE org_id = ? ORDER BY ${order}`;
     const { results } = await db
       .prepare(select + where)
       .bind(...(id ? [session.org_id, id] : [session.org_id]))
@@ -60,12 +63,15 @@ export function cadastro({ table, columns, unique, parse, link }: Resource): Hon
     const values: Values = { ...parse(r), ativo: r.flag('ativo', true) };
     const targets = link ? [...new Set(r.list(link.field).filter((v): v is string => typeof v === 'string'))] : [];
     if (link && !(await assertOwned(db, link.targetTable, session.org_id, targets))) r.fail(link.field, 'Item inválido.');
+    for (const [column, target] of Object.entries(refs)) {
+      if (!(await assertOwned(db, target, session.org_id, [String(values[column])]))) r.fail(column, 'Item inválido.');
+    }
     // Conferido antes de gravar; a restrição UNIQUE do banco continua valendo para gravações simultâneas.
     const repeated = await db
-      .prepare(`SELECT 1 AS found FROM ${table} WHERE org_id = ? AND ${unique} = ? AND id <> ?`)
-      .bind(session.org_id, values[unique] ?? '', id)
+      .prepare(`SELECT 1 AS found FROM ${table} WHERE org_id = ? AND ${unique.map((u) => `${u} = ?`).join(' AND ')} AND id <> ?`)
+      .bind(session.org_id, ...unique.map((u) => values[u] ?? ''), id)
       .first();
-    if (repeated) r.fail(unique, 'Já existe um cadastro com este valor.');
+    if (repeated) r.fail(unique[0], 'Já existe um cadastro com este valor.');
     r.done();
     return { values, targets };
   }
diff --git a/apps/api/src/index.ts b/apps/api/src/index.ts
index ebe8534..0973c8a 100644
--- a/apps/api/src/index.ts
+++ b/apps/api/src/index.ts
@@ -3,10 +3,12 @@ import { bodyLimit } from 'hono/body-limit';
 import { HTTPException } from 'hono/http-exception';
 import { secureHeaders } from 'hono/secure-headers';
 import { auth } from './auth.ts';
+import { escalas } from './escalas.ts';
 import type { AppContext } from './env.ts';
 import { onError } from './errors.ts';
 import { funcionarios } from './funcionarios.ts';
-import { regimes, setores, turnos } from './recursos.ts';
+import { indisponibilidades } from './indisponibilidades.ts';
+import { coberturas, feriados, regimes, setores, turnos } from './recursos.ts';
 
 const app = new Hono<AppContext>().basePath('/api');
 
@@ -26,6 +28,10 @@ app.route('/funcionarios', funcionarios);
 app.route('/setores', setores);
 app.route('/turnos', turnos);
 app.route('/regimes', regimes);
+app.route('/coberturas', coberturas);
+app.route('/feriados', feriados);
+app.route('/indisponibilidades', indisponibilidades);
+app.route('/escalas', escalas);
 app.notFound((c) => c.json({ erro: 'Rota não encontrada.' }, 404));
 app.onError(onError);
 
diff --git a/apps/api/src/recursos.ts b/apps/api/src/recursos.ts
index 5903788..4d86489 100644
--- a/apps/api/src/recursos.ts
+++ b/apps/api/src/recursos.ts
@@ -1,17 +1,17 @@
-import { COLORS, REGIME_TYPES, shiftDuration } from '@qqerescala/regras';
+import { COLORS, DAY_TYPES, REGIME_TYPES, shiftDuration } from '@qqerescala/regras';
 import { cadastro } from './cadastro.ts';
 
 export const setores = cadastro({
   table: 'setores',
   columns: ['nome', 'cor'],
-  unique: 'nome',
+  unique: ['nome'],
   parse: (r) => ({ nome: r.text('nome'), cor: r.oneOf('cor', COLORS) }),
 });
 
 export const turnos = cadastro({
   table: 'turnos',
   columns: ['codigo', 'nome', 'inicio', 'fim', 'duracao_min', 'cruza_meia_noite', 'noturno', 'cor'],
-  unique: 'codigo',
+  unique: ['codigo'],
   parse: (r) => {
     const inicio = r.time('inicio');
     const fim = r.time('fim');
@@ -30,7 +30,7 @@ export const turnos = cadastro({
 export const regimes = cadastro({
   table: 'regimes',
   columns: ['nome', 'tipo', 'horas_dia_min', 'max_dia_min', 'plantoes_mes', 'descanso_min_h', 'max_dias_seguidos'],
-  unique: 'nome',
+  unique: ['nome'],
   link: { field: 'turnos', table: 'regime_turnos', owner: 'regime_id', target: 'turno_id', targetTable: 'turnos' },
   parse: (r) => {
     const tipo = r.oneOf('tipo', REGIME_TYPES);
@@ -45,3 +45,26 @@ export const regimes = cadastro({
     };
   },
 });
+
+export const coberturas = cadastro({
+  table: 'coberturas',
+  columns: ['setor_id', 'turno_id', 'tipo_dia', 'funcao', 'minimo'],
+  unique: ['setor_id', 'turno_id', 'tipo_dia', 'funcao'],
+  order: 'setor_id, tipo_dia, turno_id',
+  refs: { setor_id: 'setores', turno_id: 'turnos' },
+  parse: (r) => ({
+    setor_id: r.text('setor_id', 40),
+    turno_id: r.text('turno_id', 40),
+    tipo_dia: r.oneOf('tipo_dia', DAY_TYPES),
+    funcao: r.optionalText('funcao', 80),
+    minimo: r.int('minimo', 1, 99),
+  }),
+});
+
+export const feriados = cadastro({
+  table: 'feriados',
+  columns: ['data', 'nome'],
+  unique: ['data'],
+  order: 'data',
+  parse: (r) => ({ data: r.date('data'), nome: r.text('nome') }),
+});
```

- [ ] **Passo 5: ver passar.** `npm test -w apps/api`: 35 testes. `npm run typecheck`: sem erros. `npm run db:local`: aplica a `0002`.
- [ ] **Passo 6: commit**

Antes do commit, acrescentar ao `CHANGELOG.md`, em **Não lançado > Adicionado**:

```markdown
- API de coberturas, feriados, indisponibilidades e da escala em rascunho.
```

```bash
git add CHANGELOG.md apps/api packages/db
git commit -m "feat: adiciona a API da escala e os cadastros de apoio" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 4: telas

**Arquivos:** `apps/web/src/**`

**Consome:** as rotas da tarefa 3 e `validate` (tarefa 2).

**Produz:** rota `/escala` e os cadastros `/cadastros/coberturas`, `/feriados` e `/indisponibilidades`.

- [ ] **Passo 1: escrever o teste**

**`apps/web/src/app/schedule/grid.spec.ts`** (arquivo novo)

```ts
import { validate } from '@qqerescala/regras';
import { describe, expect, it } from 'vitest';
import { type Schedule, buildLines, gaps } from './grid';

const person = {
  id: 'ana', nome: 'Ana', funcao: 'Técnico', regime_id: null, fim_de_semana: 'sim' as const,
  max_fds_mes: null, plantoes_mes: null, escalavel: 1, setores: ['s1'],
};

const schedule: Schedule = {
  id: 'e', fechada: false, ano_mes: '2027-01', tolerancia_h: 6, feriado_fds: false, feriados: [],
  setores: [{ id: 's1', nome: 'Clínica' }], setores_geridos: ['s1'], celulas: [],
  turnos: [{ id: 'm', codigo: 'M', inicio: '07:00', duracao_min: 360 }],
  regimes: [], pessoas: [person, { ...person, id: 'bia', nome: 'Bia', setores: ['s2'] }],
  alocacoes: [{ funcionario_id: 'ana', data: '2027-01-04', turno_id: 'm', setor_id: 's1' }],
  anteriores: [],
  indisponibilidades: [{ funcionario_id: 'ana', tipo: 'ferias', data_ini: '2027-01-05', data_fim: '2027-01-05', status: 'aprovada' }],
  coberturas: [{ setor_id: 's1', turno_id: 'm', tipo_dia: 'util', funcao: null, minimo: 1 }],
};

describe('grade', () => {
  it('mostra turno e indisponibilidade, só com quem é do setor', () => {
    const lines = buildLines(schedule, validate(schedule), 's1');
    expect(lines.map((l) => l.nome)).toEqual(['Ana']);
    expect(lines[0].cells[3]).toMatchObject({ text: 'M', state: 'shift', label: 'Ana, 04/01, turno M' });
    expect(lines[0].cells[4]).toMatchObject({ text: 'Fé', state: 'absent' });
  });

  it('marca o erro com texto, não só com cor', () => {
    const wrong: Schedule = {
      ...schedule,
      alocacoes: [{ funcionario_id: 'ana', data: '2027-01-05', turno_id: 'm', setor_id: 's1' }],
    };
    expect(buildLines(wrong, validate(wrong), 's1')[0].cells[4]).toMatchObject({
      text: 'M!', state: 'wrong', label: 'Ana, 05/01, turno M, com erro',
    });
  });

  it('conta as faltas de cobertura por dia', () => {
    const counts = gaps('2027-01', validate(schedule), 's1');
    expect(counts[3]).toBe(0);
    expect(counts[4]).toBe(1);
  });
});
```

- [ ] **Passo 2: ver falhar.** `npm test -w apps/web`. Esperado: não encontra `./grid`.
- [ ] **Passo 3: grade**

**`apps/web/src/app/schedule/grid.ts`** (arquivo novo)

```ts
import { type Allocation, type ScheduleData, type Violation, monthDays, shortDate, weekday } from '@qqerescala/regras';

export interface Sector {
  id: string;
  nome: string;
}

export interface CellVersion {
  funcionario_id: string;
  data: string;
  atualizado_em: string;
}

/** Resposta de `GET /api/escalas/:mes`. */
export interface Schedule extends ScheduleData {
  id: string;
  fechada: boolean;
  setores: Sector[];
  setores_geridos: string[];
  celulas: CellVersion[];
}

export interface Cell {
  date: string;
  weekend: boolean;
  text: string;
  state: '' | 'shift' | 'absent' | 'warned' | 'wrong';
  label: string;
}

export interface Line {
  id: string;
  nome: string;
  cells: Cell[];
}

const ABSENCE = { folga: 'Fo', afastamento: 'Af', ferias: 'Fé', outro: 'Ou' } as const;
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export const key = (person: string, date: string): string => `${person}|${date}`;

/** `weekend` sombreia a coluna: sábado, domingo e feriado. */
export const columns = (month: string, holidays: readonly string[] = []) =>
  monthDays(month).map((date) => ({
    date,
    day: date.slice(8),
    name: holidays.includes(date) ? 'fer' : WEEKDAYS[weekday(date)],
    weekend: weekday(date) % 6 === 0 || holidays.includes(date),
  }));

/** Monta a grade de um setor (vazio: todos), com o pior problema de cada célula. */
export function buildLines(schedule: Schedule, violations: readonly Violation[], sector: string): Line[] {
  const codes = new Map(schedule.turnos.map((t) => [t.id, t.codigo]));
  const allocations = new Map<string, Allocation[]>();
  for (const a of schedule.alocacoes) {
    const k = key(a.funcionario_id, a.data);
    allocations.set(k, [...(allocations.get(k) ?? []), a]);
  }
  const severity = new Map<string, 'erro' | 'aviso'>();
  for (const v of violations) {
    if (!v.funcionario_id || !v.data) continue;
    const k = key(v.funcionario_id, v.data);
    if (severity.get(k) !== 'erro') severity.set(k, v.severidade);
  }
  const days = columns(schedule.ano_mes, schedule.feriados);
  return schedule.pessoas
    .filter(
      (p) =>
        !sector ||
        p.setores.includes(sector) ||
        schedule.alocacoes.some((a) => a.funcionario_id === p.id && a.setor_id === sector),
    )
    .map((person) => ({
      id: person.id,
      nome: person.nome,
      cells: days.map(({ date, weekend }) => {
        const k = key(person.id, date);
        const shifts = (allocations.get(k) ?? []).map((a) => codes.get(a.turno_id) ?? '?');
        const absence = schedule.indisponibilidades.find(
          (i) => i.funcionario_id === person.id && i.status === 'aprovada' && i.data_ini <= date && date <= i.data_fim,
        );
        const problem = severity.get(k);
        const mark = problem === 'erro' ? '!' : problem === 'aviso' ? '?' : '';
        const text = shifts.join(' ') || (absence ? ABSENCE[absence.tipo] : '');
        const state = problem === 'erro' ? 'wrong' : problem ? 'warned' : shifts.length ? 'shift' : absence ? 'absent' : '';
        const what = shifts.length ? `turno ${shifts.join(' e ')}` : absence ? 'indisponível' : 'folga';
        const flag = problem ? `, com ${problem}` : '';
        return { date, weekend, text: text + mark, state, label: `${person.nome}, ${shortDate(date)}, ${what}${flag}` };
      }),
    }));
}

/** Quantas faltas de cobertura há em cada dia, no setor escolhido (vazio: todos). */
export function gaps(month: string, violations: readonly Violation[], sector: string): number[] {
  return monthDays(month).map(
    (date) => violations.filter((v) => v.regra === 'R9' && v.data === date && (!sector || v.setor_id === sector)).length,
  );
}
```

**`apps/web/src/app/schedule/schedule-page.ts`** (arquivo novo)

```ts
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { type Violation, shortDate, validate } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { type ApiFailure, toFailure } from '../core/session';
import { type Schedule, buildLines, columns, gaps, key } from './grid';

interface Entry {
  turno_id: string;
  setor_id: string;
}

interface Editing {
  person: string;
  date: string;
  entries: Entry[];
}

const currentMonth = (): string => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
};

@Component({
  selector: 'app-schedule-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './schedule-page.html',
})
export class SchedulePage {
  private readonly http = inject(HttpClient);

  readonly month = signal(currentMonth());
  readonly sector = signal('');
  readonly schedule = signal<Schedule | null>(null);
  readonly missing = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly failure = signal<ApiFailure | null>(null);
  readonly editing = signal<Editing | null>(null);

  readonly violations = computed<Violation[]>(() => {
    const data = this.schedule();
    return data ? validate(data) : [];
  });
  /** Só os problemas do setor escolhido; os de pessoa aparecem com quem está na grade. */
  readonly shown = computed(() => {
    const people = new Set(this.lines().map((l) => l.id));
    const sector = this.sector();
    return this.violations()
      .filter((v) => (v.funcionario_id ? people.has(v.funcionario_id) : !sector || v.setor_id === sector))
      .sort((a, b) => a.severidade.localeCompare(b.severidade) * -1);
  });
  readonly errors = computed(() => this.shown().filter((v) => v.severidade === 'erro').length);
  readonly days = computed(() => columns(this.month(), this.schedule()?.feriados));
  readonly lines = computed(() => {
    const data = this.schedule();
    return data ? buildLines(data, this.violations(), this.sector()) : [];
  });
  readonly gaps = computed(() => gaps(this.month(), this.violations(), this.sector()));

  readonly editable = computed(() => !!this.schedule() && !this.schedule()!.fechada);
  readonly editor = computed(() => {
    const open = this.editing();
    const data = this.schedule();
    if (!open || !data) return null;
    const person = data.pessoas.find((p) => p.id === open.person)!;
    const regime = data.regimes.find((r) => r.id === person.regime_id);
    return {
      ...open,
      title: `${person.nome}, ${shortDate(open.date)}`,
      shifts: data.turnos.filter((t) => !regime || regime.turnos.includes(t.id) || open.entries.some((e) => e.turno_id === t.id)),
      sectors: data.setores.filter((s) => data.setores_geridos.includes(s.id) && person.setores.includes(s.id)),
      problems: this.violations().filter((v) => v.funcionario_id === open.person && v.data === open.date),
    };
  });

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    const month = this.month();
    this.loading.set(true);
    this.editing.set(null);
    this.failure.set(null);
    this.missing.set(false);
    this.schedule.set(null);
    try {
      const data = await firstValueFrom(this.http.get<Schedule>(`/api/escalas/${month}`));
      if (month === this.month()) this.show(data);
    } catch (error) {
      if (month !== this.month()) return;
      if (error instanceof HttpErrorResponse && error.status === 404) this.missing.set(true);
      else this.failure.set(toFailure(error));
    } finally {
      if (month === this.month()) this.loading.set(false);
    }
  }

  private show(data: Schedule): void {
    this.schedule.set(data);
    if (!data.setores_geridos.includes(this.sector())) this.sector.set(data.setores_geridos[0] ?? '');
  }

  pickMonth(value: string): void {
    if (!value) return;
    this.month.set(value);
    void this.load();
  }

  async create(): Promise<void> {
    this.busy.set(true);
    try {
      this.show(await firstValueFrom(this.http.post<Schedule>('/api/escalas', { ano_mes: this.month() })));
      this.missing.set(false);
    } catch (error) {
      this.failure.set(toFailure(error));
    } finally {
      this.busy.set(false);
    }
  }

  open(person: string, date: string): void {
    const data = this.schedule();
    if (!data || !this.editable()) return;
    this.failure.set(null);
    const entries = data.alocacoes
      .filter((a) => a.funcionario_id === person && a.data === date && data.setores_geridos.includes(a.setor_id))
      .map((a) => ({ turno_id: a.turno_id, setor_id: a.setor_id }));
    this.editing.set({ person, date, entries });
  }

  add(): void {
    const editor = this.editor();
    if (!editor?.shifts.length || !editor.sectors.length) return;
    const sector = editor.sectors.find((s) => s.id === this.sector()) ?? editor.sectors[0];
    const shift = editor.shifts.find((t) => !editor.entries.some((e) => e.turno_id === t.id)) ?? editor.shifts[0];
    this.editing.update((e) => e && { ...e, entries: [...e.entries, { turno_id: shift.id, setor_id: sector.id }] });
  }

  change(index: number, field: keyof Entry, value: string): void {
    this.editing.update(
      (e) => e && { ...e, entries: e.entries.map((entry, i) => (i === index ? { ...entry, [field]: value } : entry)) },
    );
  }

  remove(index: number): void {
    this.editing.update((e) => e && { ...e, entries: e.entries.filter((_, i) => i !== index) });
  }

  async save(event: Event): Promise<void> {
    event.preventDefault();
    const open = this.editing();
    const data = this.schedule();
    if (!open || !data) return;
    this.busy.set(true);
    this.failure.set(null);
    const mine = key(open.person, open.date);
    const version = data.celulas.find((c) => key(c.funcionario_id, c.data) === mine);
    try {
      const saved = await firstValueFrom(
        this.http.put<{ atualizado_em: string; alocacoes: Schedule['alocacoes'] }>(`/api/escalas/${this.month()}/celula`, {
          funcionario_id: open.person,
          data: open.date,
          visto: version?.atualizado_em ?? null,
          alocacoes: open.entries,
        }),
      );
      this.schedule.update(
        (s) =>
          s && {
            ...s,
            alocacoes: [...s.alocacoes.filter((a) => key(a.funcionario_id, a.data) !== mine), ...saved.alocacoes],
            celulas: [
              ...s.celulas.filter((c) => key(c.funcionario_id, c.data) !== mine),
              { funcionario_id: open.person, data: open.date, atualizado_em: saved.atualizado_em },
            ],
          },
      );
      this.editing.set(null);
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409) {
        await this.load();
        this.failure.set({ erro: 'Outra pessoa alterou este dia. A grade foi atualizada: confira e tente de novo.', campos: {} });
      } else this.failure.set(toFailure(error));
    } finally {
      this.busy.set(false);
    }
  }

  /** Setas movem o foco entre as células. */
  move(event: KeyboardEvent): void {
    const steps: Record<string, [number, number]> = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
    };
    const step = steps[event.key];
    const from = (event.target as HTMLElement).dataset;
    if (!step || from['row'] === undefined) return;
    event.preventDefault();
    const selector = `[data-row="${Number(from['row']) + step[0]}"][data-col="${Number(from['col']) + step[1]}"]`;
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>(selector)?.focus();
  }
}
```

**`apps/web/src/app/schedule/schedule-page.html`** (arquivo novo)

```html
<main class="wide">
  <h1>Escala</h1>
  <div class="toolbar">
    <label>Mês <input type="month" [value]="month()" (change)="pickMonth($any($event.target).value)" /></label>
    @if (schedule(); as s) {
      <label>Setor
        <select (change)="sector.set($any($event.target).value)">
          <option value="" [selected]="!sector()">Todos</option>
          @for (option of s.setores; track option.id) {
            @if (s.setores_geridos.includes(option.id)) {
              <option [value]="option.id" [selected]="sector() === option.id">{{ option.nome }}</option>
            }
          }
        </select>
      </label>
      <p role="status">
        {{ errors() }} {{ errors() === 1 ? 'erro' : 'erros' }},
        {{ shown().length - errors() }} {{ shown().length - errors() === 1 ? 'aviso' : 'avisos' }}
      </p>
    }
  </div>

  @if (failure(); as f) { <p class="error" role="alert">{{ f.erro }} {{ f.campos['alocacoes'] }} {{ f.campos['funcionario_id'] }}</p> }
  @if (loading()) { <p role="status">Carregando a escala…</p> }
  @if (missing()) {
    <div class="card">
      <p>Ainda não há escala neste mês.</p>
      <button class="primary" type="button" [disabled]="busy()" (click)="create()">Criar escala</button>
    </div>
  }

  @if (schedule(); as s) {
    @if (lines().length) {
      <div class="grid-box">
        <table class="grid" (keydown)="move($event)">
          <thead>
            <tr>
              <th scope="col">Pessoa</th>
              @for (day of days(); track day.date) {
                <th scope="col" [class.weekend]="day.weekend">{{ day.day }}<br />{{ day.name }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (line of lines(); track line.id; let row = $index) {
              <tr>
                <th scope="row">{{ line.nome }}</th>
                @for (cell of line.cells; track cell.date; let col = $index) {
                  <td [class.weekend]="cell.weekend">
                    <button
                      type="button" [class]="cell.state" [attr.aria-label]="cell.label"
                      [attr.data-row]="row" [attr.data-col]="col" (click)="open(line.id, cell.date)"
                    >{{ cell.text }}</button>
                  </td>
                }
              </tr>
            }
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Faltas de cobertura</th>
              @for (count of gaps(); track $index) { <td>{{ count || '' }}</td> }
            </tr>
          </tfoot>
        </table>
      </div>
    } @else {
      <p>Ninguém vinculado a este setor. Cadastre as pessoas em Cadastros.</p>
    }

    @if (editor(); as e) {
      <form class="card editor" (submit)="save($event)" aria-label="Turnos do dia">
        <b>{{ e.title }}</b>
        @for (problem of e.problems; track $index) {
          <p [class]="problem.severidade === 'erro' ? 'error' : 'warn'">{{ problem.mensagem }}</p>
        }
        @for (entry of e.entries; track $index; let i = $index) {
          <div class="toolbar">
            <label>Turno
              <select (change)="change(i, 'turno_id', $any($event.target).value)">
                @for (shift of e.shifts; track shift.id) {
                  <option [value]="shift.id" [selected]="entry.turno_id === shift.id">{{ shift.codigo }}</option>
                }
              </select>
            </label>
            <label>Setor
              <select (change)="change(i, 'setor_id', $any($event.target).value)">
                @for (option of e.sectors; track option.id) {
                  <option [value]="option.id" [selected]="entry.setor_id === option.id">{{ option.nome }}</option>
                }
              </select>
            </label>
            <button type="button" (click)="remove(i)">Remover</button>
          </div>
        } @empty {
          <p>Folga.</p>
        }
        <div class="toolbar">
          <button type="button" (click)="add()">Adicionar turno</button>
          <button class="primary" type="submit" [disabled]="busy()">Salvar</button>
          <button type="button" (click)="editing.set(null)">Fechar</button>
        </div>
      </form>
    }

    <section class="card">
      <b>Erros e avisos</b>
      <ul class="issues">
        @for (problem of shown().slice(0, 100); track $index) {
          <li>
            @if (problem.funcionario_id && problem.data) {
              <button type="button" [class]="problem.severidade === 'erro' ? 'error' : 'warn'" (click)="open(problem.funcionario_id, problem.data)">
                {{ problem.severidade === 'erro' ? 'Erro:' : 'Aviso:' }} {{ problem.mensagem }}
              </button>
            } @else {
              <p [class]="problem.severidade === 'erro' ? 'error' : 'warn'">
                {{ problem.severidade === 'erro' ? 'Erro:' : 'Aviso:' }} {{ problem.mensagem }}
              </p>
            }
          </li>
        } @empty {
          <li>Nenhum problema.</li>
        }
      </ul>
      @if (shown().length > 100) { <p>Mostrando 100 de {{ shown().length }}. Resolva os primeiros para ver os demais.</p> }
    </section>
  }
</main>
```

- [ ] **Passo 4: cadastros, menu, rota e estilo**

```diff
diff --git a/apps/web/src/app/app.routes.ts b/apps/web/src/app/app.routes.ts
index e14bb9e..95ec912 100644
--- a/apps/web/src/app/app.routes.ts
+++ b/apps/web/src/app/app.routes.ts
@@ -27,6 +27,15 @@ export const routes: Routes = [
       cadastro('setores'),
       cadastro('turnos'),
       cadastro('regimes'),
+      cadastro('coberturas'),
+      cadastro('feriados'),
+      cadastro('indisponibilidades'),
+      {
+        path: 'escala',
+        data: { roles: ['admin', 'gestor'] },
+        canActivate: [guard],
+        loadComponent: () => import('./schedule/schedule-page').then((m) => m.SchedulePage),
+      },
     ],
   },
   { path: '**', redirectTo: '' },
diff --git a/apps/web/src/app/pages/menu.ts b/apps/web/src/app/pages/menu.ts
index e96ffa6..a7209a6 100644
--- a/apps/web/src/app/pages/menu.ts
+++ b/apps/web/src/app/pages/menu.ts
@@ -4,4 +4,7 @@ export const CADASTROS = [
   { path: '/cadastros/setores', label: 'Setores' },
   { path: '/cadastros/turnos', label: 'Turnos' },
   { path: '/cadastros/regimes', label: 'Regimes' },
+  { path: '/cadastros/coberturas', label: 'Coberturas' },
+  { path: '/cadastros/feriados', label: 'Feriados' },
+  { path: '/cadastros/indisponibilidades', label: 'Indisponibilidades' },
 ] as const;
diff --git a/apps/web/src/app/pages/shell.ts b/apps/web/src/app/pages/shell.ts
index 8a3aac2..b1de45f 100644
--- a/apps/web/src/app/pages/shell.ts
+++ b/apps/web/src/app/pages/shell.ts
@@ -1,7 +1,6 @@
 import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
 import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
 import { Session } from '../core/session';
-import { CADASTROS } from './menu';
 
 @Component({
   selector: 'app-shell',
@@ -11,10 +10,8 @@ import { CADASTROS } from './menu';
     <header>
       <a routerLink="/">Início</a>
       @if (manages()) {
-        <a class="narrow" routerLink="/cadastros" routerLinkActive="on">Cadastros</a>
-        @for (link of links; track link.path) {
-          <a class="wide" [routerLink]="link.path" routerLinkActive="on">{{ link.label }}</a>
-        }
+        <a routerLink="/escala" routerLinkActive="on">Escala</a>
+        <a routerLink="/cadastros" routerLinkActive="on">Cadastros</a>
       }
       <a routerLink="/senha">Senha</a>
       <button type="button" (click)="leave()">Sair</button>
@@ -26,7 +23,6 @@ export class Shell {
   private readonly session = inject(Session);
   private readonly router = inject(Router);
   readonly manages = computed(() => this.session.me()?.perfil !== 'funcionario');
-  readonly links = CADASTROS;
 
   async leave(): Promise<void> {
     await this.session.logout();
diff --git a/apps/web/src/app/registry/fields.ts b/apps/web/src/app/registry/fields.ts
index 682d70b..f8acded 100644
--- a/apps/web/src/app/registry/fields.ts
+++ b/apps/web/src/app/registry/fields.ts
@@ -1,4 +1,4 @@
-import { COLORS, REGIME_TYPES, ROLES, WEEKEND } from '@qqerescala/regras';
+import { ABSENCE_STATUS, ABSENCE_TYPES, COLORS, DAY_TYPES, REGIME_TYPES, ROLES, type Role, WEEKEND, shortDate } from '@qqerescala/regras';
 
 export type Row = Record<string, unknown>;
 
@@ -11,10 +11,10 @@ export interface Field {
   key: string;
   label: string;
   /** `hours`: a tela mostra horas e a API recebe minutos. `links`: setores com um principal. */
-  type: 'text' | 'int' | 'hours' | 'time' | 'select' | 'bool' | 'multi' | 'links';
+  type: 'text' | 'int' | 'hours' | 'time' | 'date' | 'select' | 'bool' | 'multi' | 'links';
   options?: readonly Option[];
   /** Nome do cadastro que fornece as opções. */
-  source?: 'setores' | 'turnos' | 'regimes';
+  source?: 'setores' | 'turnos' | 'regimes' | 'funcionarios';
   initial?: unknown;
   when?: (model: Row) => boolean;
 }
@@ -22,6 +22,10 @@ export interface Field {
 export interface Registry {
   title: string;
   fields: readonly Field[];
+  /** Perfis que criam e editam; sem isto, só o administrador. */
+  editors?: readonly Role[];
+  /** Texto e detalhe na lista, para quem não tem nome próprio. */
+  item?: (row: Row, label: (source: string, id: unknown) => string) => [string, string];
 }
 
 const labels: Record<string, string> = {
@@ -29,6 +33,9 @@ const labels: Record<string, string> = {
   admin: 'Administrador', gestor: 'Gestor de setor', funcionario: 'Funcionário',
   nao: 'Não', sim: 'Sim', alternado: 'Alternado',
   jornada: 'Jornada', plantao: 'Plantão',
+  util: 'Dia útil', sabado: 'Sábado', domingo: 'Domingo', feriado: 'Feriado',
+  folga: 'Folga pedida', afastamento: 'Afastamento', ferias: 'Férias', outro: 'Outro',
+  pendente: 'Pendente', aprovada: 'Aprovada', recusada: 'Recusada',
 };
 const options = (values: readonly string[]): Option[] => values.map((value) => ({ value, label: labels[value] }));
 
@@ -82,6 +89,41 @@ export const REGISTRIES = {
       },
     ],
   },
+  coberturas: {
+    title: 'Coberturas',
+    fields: [
+      { key: 'setor_id', label: 'Setor', type: 'select', source: 'setores' },
+      { key: 'turno_id', label: 'Turno', type: 'select', source: 'turnos' },
+      { key: 'tipo_dia', label: 'Tipo de dia', type: 'select', options: options(DAY_TYPES), initial: 'util' },
+      { key: 'funcao', label: 'Só a função (opcional)', type: 'text' },
+      { key: 'minimo', label: 'Mínimo de pessoas', type: 'int' },
+    ],
+    item: (row, label) => [
+      `${label('setores', row['setor_id'])}, ${label('turnos', row['turno_id'])}`,
+      `${labels[String(row['tipo_dia'])]}: ${row['minimo']}${row['funcao'] ? ` ${row['funcao']}` : ''}`,
+    ],
+  },
+  feriados: {
+    title: 'Feriados',
+    fields: [{ key: 'data', label: 'Data', type: 'date' }, name],
+    item: (row) => [String(row['nome']), shortDate(String(row['data'])) + `/${String(row['data']).slice(0, 4)}`],
+  },
+  indisponibilidades: {
+    title: 'Indisponibilidades',
+    editors: ['admin', 'gestor'],
+    fields: [
+      { key: 'funcionario_id', label: 'Pessoa', type: 'select', source: 'funcionarios' },
+      { key: 'tipo', label: 'Tipo', type: 'select', options: options(ABSENCE_TYPES), initial: 'folga' },
+      { key: 'data_ini', label: 'De', type: 'date' },
+      { key: 'data_fim', label: 'Até', type: 'date' },
+      { key: 'status', label: 'Situação', type: 'select', options: options(ABSENCE_STATUS), initial: 'aprovada' },
+      { key: 'obs', label: 'Observação (não informe motivo de saúde)', type: 'text' },
+    ],
+    item: (row) => [
+      String(row['nome']),
+      `${labels[String(row['tipo'])]}, ${shortDate(String(row['data_ini']))} a ${shortDate(String(row['data_fim']))}`,
+    ],
+  },
 } satisfies Record<string, Registry>;
 
 export type RegistryName = keyof typeof REGISTRIES;
diff --git a/apps/web/src/app/registry/registry-page.html b/apps/web/src/app/registry/registry-page.html
index d8dd92c..53bb301 100644
--- a/apps/web/src/app/registry/registry-page.html
+++ b/apps/web/src/app/registry/registry-page.html
@@ -66,7 +66,7 @@
               @default {
                 <label>{{ field.label }}
                   <input
-                    [type]="field.type === 'time' ? 'time' : field.type === 'text' ? 'text' : 'number'"
+                    [type]="field.type === 'int' || field.type === 'hours' ? 'number' : field.type"
                     [attr.step]="field.type === 'hours' ? '0.5' : null"
                     [value]="m[field.key]"
                     (input)="set(field.key, $any($event.target).value)"
@@ -94,10 +94,10 @@
   } @else {
     <label>Buscar <input type="search" [value]="search()" (input)="search.set($any($event.target).value)" /></label>
     @if (canEdit()) { <button class="primary" type="button" (click)="create()">Novo</button> }
-    @for (row of filtered(); track row['id']) {
-      <button class="item" type="button" (click)="edit(row)">
-        <span>{{ row['nome'] }}</span>
-        <span>{{ row['matricula'] ?? row['codigo'] }} {{ row['ativo'] ? '' : 'inativo' }}</span>
+    @for (item of filtered(); track item.row['id']) {
+      <button class="item" type="button" (click)="edit(item.row)">
+        <span>{{ item.title }}</span>
+        <span>{{ item.detail }} {{ item.row['ativo'] ? '' : 'inativo' }}</span>
       </button>
     } @empty {
       <p>Nenhum registro.</p>
diff --git a/apps/web/src/app/registry/registry-page.ts b/apps/web/src/app/registry/registry-page.ts
index 44dec34..72e2eea 100644
--- a/apps/web/src/app/registry/registry-page.ts
+++ b/apps/web/src/app/registry/registry-page.ts
@@ -2,7 +2,7 @@ import { HttpClient } from '@angular/common/http';
 import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
 import { firstValueFrom } from 'rxjs';
 import { type ApiFailure, Session, toFailure } from '../core/session';
-import { type Field, type Option, REGISTRIES, type RegistryName, type Row } from './fields';
+import { type Field, type Option, REGISTRIES, type Registry, type RegistryName, type Row } from './fields';
 import { type Link, emptyModel, fromRow, setPrincipal, toPayload, toggle, toggleLink } from './model';
 
 @Component({
@@ -19,7 +19,11 @@ export class RegistryPage {
 
   readonly registry = computed(() => REGISTRIES[this.name()]);
   readonly fields = computed<readonly Field[]>(() => this.registry().fields);
-  readonly canEdit = computed(() => this.session.me()?.perfil === 'admin');
+  readonly canEdit = computed(() => {
+    const role = this.session.me()?.perfil;
+    const editors: readonly string[] = (this.registry() as Registry).editors ?? ['admin'];
+    return !!role && editors.includes(role);
+  });
   readonly rows = signal<Row[]>([]);
   readonly sources = signal<Record<string, Option[]>>({});
   readonly search = signal('');
@@ -29,7 +33,18 @@ export class RegistryPage {
   readonly secret = signal<{ matricula: string; senha: string } | null>(null);
   readonly filtered = computed(() => {
     const term = this.search().toLowerCase();
-    return this.rows().filter((r) => `${r['nome']} ${r['matricula'] ?? ''}`.toLowerCase().includes(term));
+    return this.items().filter((i) => `${i.title} ${i.detail}`.toLowerCase().includes(term));
+  });
+  private readonly items = computed(() => {
+    const sources = this.sources();
+    const label = (source: string, id: unknown) => sources[source]?.find((o) => o.value === id)?.label ?? '';
+    const item = (this.registry() as Registry).item;
+    return this.rows().map((row) => {
+      const [title, detail] = item
+        ? item(row, label)
+        : [String(row['nome']), String(row['matricula'] ?? row['codigo'] ?? '')];
+      return { row, title, detail };
+    });
   });
 
   constructor() {
diff --git a/apps/web/src/styles.css b/apps/web/src/styles.css
index 853d124..cb5485d 100644
--- a/apps/web/src/styles.css
+++ b/apps/web/src/styles.css
@@ -25,12 +25,6 @@ h1 { font-size: 22px; font-weight: 800; margin: 0; }
 header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px; background: var(--verde); color: var(--branco); border-bottom: 4px solid var(--dourado); }
 header a, header button { color: var(--branco); background: none; border: 0; }
 header a.on { background: var(--branco); color: var(--verde); }
-/* No celular os quatro cadastros não cabem no menu: entram por um item só. */
-header .wide { display: none; }
-@media (min-width: 700px) {
-  header .wide { display: inline-flex; }
-  header .narrow { display: none; }
-}
 main { max-width: 640px; margin: 0 auto; padding: 16px; display: grid; gap: 12px; }
 
 a, button { font: inherit; font-weight: 800; }
@@ -56,4 +50,28 @@ fieldset { border: 1px solid var(--borda); border-radius: 12px; display: grid; g
 .ok { background: var(--ok); border-radius: 10px; padding: 8px 12px; margin: 0; }
 .warn { background: var(--aviso); border-radius: 10px; padding: 8px 12px; margin: 0; }
 
+/* Grade mensal: rola dentro da própria caixa, com a coluna de nomes fixa. */
+main.wide { max-width: none; }
+.toolbar { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; }
+.grid-box { overflow: auto; max-height: 70vh; background: var(--branco); border: 1px solid var(--borda); border-radius: 12px; }
+.grid { border-collapse: separate; border-spacing: 0; font-size: 14px; }
+.grid th, .grid td { border-bottom: 1px solid var(--borda); border-right: 1px solid var(--borda); padding: 0; text-align: center; }
+.grid thead th { position: sticky; top: 0; z-index: 2; background: var(--areia); padding: 4px; }
+.grid tbody th, .grid tfoot th { position: sticky; left: 0; z-index: 1; background: var(--branco); text-align: left; padding: 0 8px; min-width: 140px; }
+.grid thead th:first-child { left: 0; z-index: 3; }
+.grid .weekend { background: var(--borda); }
+.grid button { width: 100%; min-width: 44px; min-height: 44px; padding: 0 4px; border: 0; border-radius: 0; background: transparent; color: var(--tinta); font-size: 14px; }
+.grid button.shift { color: var(--verde); }
+.grid button.absent { background: var(--areia); color: var(--suave); }
+.grid button.warned { background: var(--aviso); }
+.grid button.wrong { background: var(--erro); color: var(--erro-texto); }
+.editor { position: sticky; bottom: 0; z-index: 4; max-height: 60vh; overflow: auto; }
+.issues { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: 320px; overflow: auto; }
+.issues button { width: 100%; justify-content: flex-start; min-height: 44px; text-align: left; border: 0; }
+
+/* Cinco itens precisam caber em 360px. */
+@media (max-width: 420px) {
+  header { gap: 2px; padding: 12px 8px; }
+  header a, header button { padding: 0 8px; }
+}
 @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
```

- [ ] **Passo 5: ver passar.** `npm test -w apps/web`: 9 testes. `npm run build` e `npm run typecheck`: sem erros nem avisos.
- [ ] **Passo 6: conferir no navegador** (`npm run db:local`, `npm run criar-admin -- "Teste Local"`, `npm run dev`), em 360, 768 e 1440 px:
  1. Cadastrar setor, turno, regime, duas pessoas, uma cobertura, um feriado e uma indisponibilidade.
  2. Em Escala, criar o mês, pôr um turno numa célula e recarregar: continua lá.
  3. Turno em dia de indisponibilidade: célula com `!` e erro na lista; clicar no erro abre a célula.
  4. Setas movem o foco entre as células.
  5. Abrir duas abas, gravar a mesma célula nas duas: a segunda avisa e recarrega.
  6. Menu em uma linha em 360px; só a grade rola de lado.
  7. Com 60 pessoas, a grade abre e responde sem demora perceptível.
  8. Nenhum erro no console, fora o 404 de mês sem escala.
  9. Percorrer os [checklists de UX](../checklist/ux.md) e [de performance](../checklist/performance.md) e anotar o resultado na mensagem do commit.
- [ ] **Passo 7: commit**

Antes do commit, acrescentar ao `CHANGELOG.md`, em **Não lançado > Adicionado**:

```markdown
- Tela Escala com a grade mensal em rascunho, erros e avisos, e cadastros de coberturas, feriados e indisponibilidades.
```

```bash
git add CHANGELOG.md apps/web
git commit -m "feat: adiciona a grade mensal e os cadastros de apoio" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```

---

## Tarefa 5: documentação

**Arquivos:** `docs/arquitetura.md`, `docs/analises/escala.md`, `docs/pendencias.md`, `README.md`, `CHANGELOG.md`

- [ ] **Passo 1:** em `docs/arquitetura.md`, acrescentar: as tabelas da `0002`; as rotas da tarefa 3; `validate` em `packages/regras`, usado pelo app; a concorrência por célula (tabela `celulas`, 409); o gestor vê quem é dos setores dele ou está alocado neles.
- [ ] **Passo 2:** em `docs/analises/escala.md`, acrescentar `celulas` à tabela de dados e uma seção "Ajustes na entrega 2.1" com as linhas de "Escolhas feitas ao escrever o código" deste plano.
- [ ] **Passo 3:** no `README.md`, em "Como rodar", dizer que depois de atualizar o código se roda `npm run db:local`; na visão do produto, que a escala já pode ser montada em rascunho.
- [ ] **Passo 4:** em `docs/pendencias.md`, registrar: validação no Worker ao publicar (2.2); promover aviso a erro; tela para a tolerância e o feriado como fim de semana; cobertura de turno D não contar para M e T; o que os checklists não conferirem.
- [ ] **Passo 5:** `npm run build`, `npm test` (22 + 35 + 9) e `npm run typecheck`.
- [ ] **Passo 6: commit**

Antes do commit, acrescentar ao `CHANGELOG.md`, em **Não lançado > Documentação**:

```markdown
- `docs/arquitetura.md`, desenho da escala, README e pendências atualizados com a entrega 2.1.
```

```bash
git add CHANGELOG.md docs README.md
git commit -m "docs: documenta a entrega 2.1" -m "Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>"
```
