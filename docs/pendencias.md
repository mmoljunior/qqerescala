# Pendências e decisões em aberto

Atualizar a cada tarefa. Itens resolvidos saem daqui e vão para o `CHANGELOG.md` ou para a documentação.

## Especificação × protótipo

- **Férias não estão na especificação.** O protótipo tem 4 telas de férias (Minhas férias, Programar férias, Gestão: férias, PC: plano de férias). Falta incluir na especificação: tabelas de férias e períodos aquisitivos, regras de fracionamento e prazo para gozar, e as telas.
- **Regra R11 (limite de férias simultâneas por setor):** existe como aviso no protótipo, não na especificação. Definir o limite por setor (o protótipo usa 2 na Clínica cirúrgica e 1 nos demais) e se bloqueia ou só avisa.
- **Escopo da v1 (decidido em 2026-12-28):** a v1 inclui tudo o que está no protótipo, com trocas e controle de férias com períodos aquisitivos. Falta levar para a especificação: escopo, roadmap, modelo de dados, API e telas.
- **Troca entre funções diferentes:** o protótipo bloqueia (técnico com enfermeira), mas nenhuma regra de R1 a R10 prevê isso.
- **Perfis (decidido em 2026-12-28):** a base tem administrador, gestor de setor e funcionário; o leitor por link entra na parte de escala. Falta ajustar o checklist de segurança, que fala em dois perfis.
- **Modelo de dados incompleto:** faltam sessões, tentativas de login, trocas, férias, períodos aquisitivos e o campo de troca obrigatória da senha inicial. Várias tabelas não listam `org_id`, que é exigido em todas.
- **Front e hospedagem (decidido em 2026-12-28):** Angular 21 servido pelo mesmo Worker (Workers Assets). Falta corrigir a especificação, que cita Cloudflare Pages.
- **Diagramas da especificação:** são imagens (`docs/imagens/`) sem fonte editável; o de arquitetura mostra Pages e o de roadmap deixa as trocas para depois da v1. Refazer ao atualizar o texto.

## Exceções da semana ([ADR 001](analises/adr-001-escala-sujeita-a-excecoes.md))

- Remanejamento para setor sem vínculo: a R1 bloqueia. Decidir se vira exceção autorizada, aviso ou exige vínculo de apoio.
- Quem autoriza o remanejamento entre setores de gestores diferentes.
- Falta: como registrar, quem registra e o efeito nas horas do mês. Não há na especificação nem no protótipo.
- Lançamento retroativo, hoje vedado pela especificação.
- Definir se permuta e troca são a mesma coisa.

## Regras da escala

- **R5 e dois turnos no mesmo dia (decidido em 2026-12-28):** é permitido; a R5 vale só entre dias diferentes e cada regime ganha um limite de horas por dia. Falta levar para a especificação e definir o limite de cada regime.
- **Dois setores no mesmo dia (decidido em 2026-12-28):** é permitido se a pessoa for vinculada aos dois; R1 e R4 já cobrem. Falta levar para a especificação.
- **Meta dos plantões 12x36 (decidido em 2026-12-28):** padrão no regime, com ajuste por funcionário. Falta levar para a especificação, incluindo o campo na ficha do funcionário.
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

## Base (pendências da primeira parte)

- Medir o tempo de CPU do PBKDF2 no plano da Cloudflare antes do primeiro deploy.
- MFA para a gestão, Turnstile e regras de taxa na borda: antes da homologação.
- O bloqueio por IP com 5 erros pode atingir uma equipe inteira atrás da mesma rede; rever o limite por IP.
- Conferir em homologação o tempo da primeira violação de restrição do D1 (cerca de 40 s no ambiente local).
- Criar o banco (`wrangler d1 create qqerescala`) e gravar o `database_id` no `wrangler.jsonc`.
- Estáticos com nome versionado saem com `max-age=0`: ajustar o cache em `apps/web/public/_headers`.
- PWA instalável e offline: entram com a tela Minha escala.
- Telas: no celular o menu ocupa duas linhas e a marca "principal" do setor aparece numa linha separada.
- Definir o limite de horas por dia de cada regime (campo do cadastro).

## Próximos passos sugeridos (do menor para o maior esforço)

1. Incluir férias, R11 e trocas na especificação.
2. Pacote `packages/regras` com R1 a R10 e testes.
3. Parte de escala: desenho, migrations, grade, publicação e tela Minha escala.

## Checklists

- Confirmar as metas de performance (LCP, bundle, grade 60×31, p95 da API) na primeira medição real; hoje são propostas.
- Os checklists de UX e performance ainda não têm item marcado: não há código nem telas implementadas.
- A pasta se chama `docs/checklist` (singular), igual ao qqerolimpiada; renomear para `docs/checklists` só se o padrão qqer mudar.
