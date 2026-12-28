# Pendências e decisões em aberto

Atualizar a cada tarefa. Itens resolvidos saem daqui e vão para o `CHANGELOG.md` ou para a documentação.

## Regras a confirmar (marcadas como proposta na [especificação](especificacao-tecnica.md))

- **Trocas:** só entre pessoas da mesma função; só entre turnos do mesmo dia; toda troca passa pela gestão.
- **Férias:** 30 dias por período, 12 meses para gozar, períodos de 5 dias ou mais.
- **R11:** limite de férias simultâneas por setor; a proposta é avisar, não bloquear.
- **Modelo e API de trocas e férias:** tabelas e rotas propostas, a fechar no desenho de cada parte.

## Exceções da semana ([ADR 001](analises/adr-001-escala-sujeita-a-excecoes.md))

- Remanejamento para setor sem vínculo: a R1 bloqueia. Decidir se vira exceção autorizada, aviso ou exige vínculo de apoio.
- Quem autoriza o remanejamento entre setores de gestores diferentes.
- Falta: como registrar, quem registra e o efeito nas horas do mês. Não há na especificação nem no protótipo.
- Lançamento retroativo, hoje vedado pela especificação.
- Definir se permuta e troca são a mesma coisa.

## Regras da escala

- Definir o limite de horas por dia de cada regime.
- Tolerância de carga mensal (R8).
- Limite de fins de semana para o perfil `alternado`.
- Feriado conta como fim de semana?

## Segurança

- Ajustar o [checklist de segurança](checklist/seguranca.md), que fala em dois perfis (são três, mais o leitor por link).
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

## Próximos passos sugeridos (do menor para o maior esforço)

1. Confirmar as regras de trocas e férias.
2. Pacote `packages/regras` com R1 a R11 e testes.
3. Parte de escala: desenho, migrations, grade, publicação e tela Minha escala.

## Checklists

- Confirmar as metas de performance (LCP, bundle, grade 60×31, p95 da API) na primeira medição real; hoje são propostas.
- Os checklists de UX e performance ainda não têm item marcado: não há código nem telas implementadas.
- A pasta se chama `docs/checklist` (singular), igual ao qqerolimpiada; renomear para `docs/checklists` só se o padrão qqer mudar.
