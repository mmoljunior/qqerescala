# Pendências e decisões em aberto

Atualizar a cada tarefa. Itens resolvidos saem daqui e vão para o `CHANGELOG.md` ou para a documentação.

## Especificação × protótipo

- **Férias não estão na especificação.** O protótipo tem 4 telas de férias (Minhas férias, Programar férias, Gestão: férias, PC: plano de férias). Falta incluir na especificação: tabelas de férias e períodos aquisitivos, regras de fracionamento e prazo para gozar, e as telas.
- **Regra R11 (limite de férias simultâneas por setor):** existe como aviso no protótipo, não na especificação. Definir o limite por setor (o protótipo usa 2 na Clínica cirúrgica e 1 nos demais) e se bloqueia ou só avisa.
- **Trocas de plantão** estão como v2 na especificação, mas o protótipo as trata como foco do dia a dia. Decidir se entram na v1 e ajustar o roadmap.
- **Hospedagem do front:** a especificação cita Cloudflare Pages; o padrão qqer usa Workers Assets servidos pelo mesmo Worker. Escolher e confirmar o framework (Angular 21).

## Regras da escala

- **R5 (descanso mínimo) × dois turnos no mesmo dia:** como escrita, bloquearia M seguido de T no mesmo dia. Proposta: R5 vale só entre dias diferentes, com um limite de horas por dia.
- Pessoa em dois setores no mesmo dia.
- Meta dos plantões 12x36.
- Tolerância de carga mensal (R8).
- Limite de fins de semana para o perfil `alternado`.
- Feriado conta como fim de semana?

## Segurança

- Escolher o algoritmo de hash de senha adequado ao Workers e definir a recuperação de senha (ver [checklist](checklist/seguranca.md), item 10 e seção 3).
- Definir retenção e exclusão de dados de funcionário desligado (LGPD) e se toda troca exige aprovação da gestão.

## Produto

- Porte-alvo: 5 a 60 funcionários e até 8 setores.
- Quem publica a escala (apenas a gestora ou também substituta).
- Nome e identidade visual definitivos: o protótipo usa identidade provisória, sem logo.

## Próximos passos sugeridos (do menor para o maior esforço)

1. Incluir férias e R11 na especificação.
2. Criar o esqueleto do monorepo (`apps/web`, `apps/api`, `packages/db`, `packages/regras`) com `npm run build`, `test` e `typecheck`.
3. Pacote `packages/regras` com R1 a R10 e testes.
4. Migrations do D1 (organização, setores, turnos, regimes, funcionários, vínculos, indisponibilidades, escalas, alocações).
5. API de login por matrícula e leitura da escala; depois a tela Minha escala.

## Checklists

- Confirmar as metas de performance (LCP, bundle, grade 60×31, p95 da API) na primeira medição real; hoje são propostas.
- Os checklists de UX e performance ainda não têm item marcado: não há código nem telas implementadas.
- A pasta se chama `docs/checklist` (singular), igual ao qqerolimpiada; renomear para `docs/checklists` só se o padrão qqer mudar.
