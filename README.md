# qqerescala

PWA para montar e consultar a **escala mensal diária de funcionários**, organizada por setor, carga horária e regime. A gestão monta a escala (com sugestão automática e validação de regras); o funcionário consulta, pede trocas, folgas e férias. Funciona no celular e no PC; a consulta funciona offline.

> Status: **base** (login, perfis e cadastros) e **escala** prontas no ambiente local: grade mensal com as regras R1 a R10, cópia, padrão 12x36 e sugestão, publicação por setor, Minha escala com uso sem conexão, link de leitura, falta e remanejamento, gestão temporária, PDF e CSV. Verificação em duas etapas, Turnstile e limite de taxa prontos. Ainda não publicado na Cloudflare. Faltam pedidos, trocas e férias. O app é independente: não tem integração com outros apps do grupo qqer e tem banco, login e deploy próprios.

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [docs/especificacao-tecnica.md](docs/especificacao-tecnica.md) | Especificação técnica inicial: escopo, perfis, modelo de dados, regras R1 a R11, trocas, férias, geração da escala, telas, arquitetura, API, roadmap e decisões em aberto. O que ainda é proposta está marcado no texto |
| [docs/prototipo/](docs/prototipo/) | Fonte do protótipo de telas (15 telas, identidade visual provisória) |
| [docs/checklist/seguranca.md](docs/checklist/seguranca.md) | Checklist de segurança: 14 ataques e 20 boas práticas, com o status planejado do projeto |
| [docs/analises/adr-001-escala-sujeita-a-excecoes.md](docs/analises/adr-001-escala-sujeita-a-excecoes.md) | Premissa básica: a escala mensal é um plano sujeito a exceções frequentes |
| [docs/superpowers/specs/2026-12-28-base-design.md](docs/superpowers/specs/2026-12-28-base-design.md) | Desenho da primeira parte da v1: monorepo, login, perfis e cadastros |
| [docs/superpowers/specs/2026-12-28-escala-design.md](docs/superpowers/specs/2026-12-28-escala-design.md) | Desenho da parte de escala: exceções, dados, permissões, telas e entregas |
| [docs/checklist/performance.md](docs/checklist/performance.md) | Checklist de performance: metas, grade 60×31, API, D1 e os 31 pedidos |
| [docs/checklist/ux.md](docs/checklist/ux.md) | Checklist de UX: as 20 leis, adaptadas a funcionário e gestão |
| [docs/superpowers/plans/2026-12-28-base.md](docs/superpowers/plans/2026-12-28-base.md) | Plano de implementação da base, em 8 tarefas |
| [docs/superpowers/plans/2026-12-28-escala-2.1.md](docs/superpowers/plans/2026-12-28-escala-2.1.md) | Plano da entrega 2.1: regras, cadastros de apoio e grade em rascunho |
| [docs/superpowers/plans/2026-12-29-escala-2.2a.md](docs/superpowers/plans/2026-12-29-escala-2.2a.md) | Plano da entrega 2.2a: aviso de edição, publicação e ajuste |
| [docs/superpowers/specs/2026-12-29-escala-2.2b-design.md](docs/superpowers/specs/2026-12-29-escala-2.2b-design.md) | Desenho: consulta no celular |
| [docs/superpowers/plans/2026-12-29-escala-2.2b.md](docs/superpowers/plans/2026-12-29-escala-2.2b.md) | Plano: consulta no celular |
| [docs/superpowers/specs/2026-12-29-escala-2.3-design.md](docs/superpowers/specs/2026-12-29-escala-2.3-design.md) | Desenho: exceções da semana |
| [docs/superpowers/plans/2026-12-29-escala-2.3.md](docs/superpowers/plans/2026-12-29-escala-2.3.md) | Plano: exceções da semana |
| [docs/superpowers/specs/2026-12-29-escala-2.4-design.md](docs/superpowers/specs/2026-12-29-escala-2.4-design.md) | Desenho: montar o mês mais rápido |
| [docs/superpowers/plans/2026-12-29-escala-2.4.md](docs/superpowers/plans/2026-12-29-escala-2.4.md) | Plano: montar o mês mais rápido |
| [docs/superpowers/specs/2026-12-29-seguranca-pre-homologacao-design.md](docs/superpowers/specs/2026-12-29-seguranca-pre-homologacao-design.md) | Desenho: segurança antes da homologação |
| [docs/superpowers/plans/2026-12-29-seguranca-pre-homologacao.md](docs/superpowers/plans/2026-12-29-seguranca-pre-homologacao.md) | Plano: segurança antes da homologação |
| [docs/superpowers/specs/2026-12-29-pedidos-design.md](docs/superpowers/specs/2026-12-29-pedidos-design.md) | Desenho da parte 3, pedidos de folga (em stand by) |
| [docs/superpowers/specs/2026-12-29-trocas-design.md](docs/superpowers/specs/2026-12-29-trocas-design.md) | Desenho da parte 4, trocas (em stand by) |
| [docs/superpowers/specs/2026-12-29-ferias-design.md](docs/superpowers/specs/2026-12-29-ferias-design.md) | Desenho da parte 5, férias (em stand by) |
| [docs/arquitetura.md](docs/arquitetura.md) | Arquitetura, autenticação, permissões e API |
| [docs/pendencias.md](docs/pendencias.md) | Pendências e decisões em aberto |
| [CHANGELOG.md](CHANGELOG.md) | Histórico de mudanças |
| [CLAUDE.md](CLAUDE.md) | Convenções de código, design e fluxo de trabalho |

Versões navegáveis no Claude (a da especificação é anterior à revisão de 28/12/2026): [especificação](https://claude.ai/artifact/VEgrHrmdDPrg99FYUem1HE) e [protótipo de telas](https://claude.ai/artifact/Y1JUSmpWhLDguSG27YAaVu). Os arquivos `.dc.html` de `docs/prototipo/` só abrem no canvas de design do Claude, não direto no navegador.

## O que já dá para fazer

- **Segurança:** verificação em duas etapas com aplicativo autenticador, obrigatória para administrador, gestor e substituto, com códigos de reserva.
- **Funcionário:** ver o próximo turno e o mês no início do app, quem mais está no dia, imprimir, e consultar sem conexão. O app pode ser instalado no celular.
- **Gestão:** montar o mês à mão, por cópia, padrão 12x36 ou sugestão; publicar por setor; gerar o link de leitura; na **Escala do dia**, registrar falta e cobrir a vaga; ver e desfazer mudanças; delegar os setores por um período; imprimir, baixar CSV e, o administrador, fechar o mês.

## Funcionalidades previstas

**Funcionário (celular):**
- **Minha escala:** calendário do mês, turno de hoje e horas do mês contra a meta.
- **Escala do dia:** quem trabalha em cada turno, por setor.
- **Trocas:** pedir troca a um colega (ele aceita e a gestão aprova), com verificação automática das regras.
- **Pedidos:** folga e indisponibilidade, com aprovação da gestão.
- **Minhas férias:** saldo por período aquisitivo, prazo para gozar e pedido de férias com aviso de conflito no setor.

**Gestão (celular e PC):**
- **Painel:** cobertura do mês, erros, avisos, pendências e fila de aprovação.
- **Grade mensal:** pessoas por dia, edição de turnos, sugestão de preenchimento, cópia do mês anterior, padrão 12x36 e publicação.
- **Aprovações:** trocas, folgas e férias, com a verificação de cobertura antes e depois.
- **Plano de férias:** quadro anual por pessoa e setor, prazos para gozar e limite de pessoas de férias ao mesmo tempo.

## Conceitos

- **Turnos:** M 07–13, T 13–19, D 07–19, N 19–07.
- **Regimes:** jornada (4h, 6h, 8h) ou plantão (12x36); cada regime define turnos permitidos e meta mensal.
- **Fim de semana:** por funcionário (`não`, `sim`, `alternado`). **Setor:** vínculo principal ou de apoio.
- **Escala do mês:** rascunho, publicada ou fechada.
- **Regras:** R1 a R6 são erros e bloqueiam a publicação; R7 a R10 são avisos. O protótipo traz também o aviso R11 (limite de férias simultâneas por setor), ainda fora da especificação.

## Stack prevista

| Camada | Tecnologia |
| --- | --- |
| Frontend | PWA em Angular 21 (standalone, signals, `OnPush`), servido pelo próprio Worker |
| Backend | Cloudflare Worker em TypeScript (Hono) |
| Dados | D1 (SQLite), um banco na v1; `org_id` em toda tabela |
| Validação | pacote compartilhado de regras, usado no app e no Worker |

100% Cloudflare, para manter o custo baixo.

## Estrutura

```
qqerescala/
├── apps/              # web (PWA) e api (Worker)
├── packages/          # db (migrations) e regras (validação compartilhada)
├── docs/
│   ├── especificacao-tecnica.md
│   ├── pendencias.md
│   ├── checklist/     # checklists de segurança, performance e UX
│   └── prototipo/     # fonte do protótipo de telas
├── CHANGELOG.md
├── CLAUDE.md
└── README.md
```

## Como rodar

Requer Node 24. Os comandos rodam na raiz.

```bash
npm install
npm run db:local                      # cria o banco local
npm run criar-admin -- "Seu Nome"     # mostra a matrícula e a senha inicial
npm run build
npm run dev                           # API e app em http://localhost:8787
npm run dev:web                       # em outro terminal: front com recarga em http://localhost:4200
```

Depois de atualizar o código, rode `npm run db:local` de novo para aplicar as migrations novas.

Testes e tipos: `npm test` e `npm run typecheck`.

Antes do primeiro `npm run dev`, crie a chave que cifra o segredo do autenticador (o arquivo `.dev.vars` não vai para o Git):

```bash
node -e "console.log('MFA_KEY=' + require('crypto').randomBytes(32).toString('base64'))" >> .dev.vars
```

Administrador e gestor precisam de um aplicativo autenticador no celular, também no ambiente local. Quem ficar sem o celular e sem códigos: o administrador zera em Funcionários, ou `npm run zerar-mfa -- MATRICULA`.

Para conferir segredos a cada commit, instale o [gitleaks](https://github.com/gitleaks/gitleaks) e rode `git config core.hooksPath .githooks`.

## Homologação

1. `npx wrangler d1 create qqerescala` e gravar o `database_id` no `wrangler.jsonc`.
2. Segredos: `npx wrangler secret put MFA_KEY` (32 bytes em base64; guarde uma cópia, pois sem ela ninguém passa pela verificação) e `npx wrangler secret put TURNSTILE_SECRET`.
3. Criar o widget no painel do Turnstile e pôr a chave pública em `vars.TURNSTILE_SITE_KEY` no `wrangler.jsonc`. **Sem as duas chaves o login funciona sem proteção contra robôs.**
4. `npx wrangler d1 migrations apply DB --remote`.
5. Antes do deploy: `npm test`, `npm run typecheck` e, para auditar as dependências, `npm audit --registry=https://registry.npmjs.org` (envia a lista de pacotes e versões ao npm).
6. `npm run deploy` (confere o build antes de publicar).
7. `npm run criar-admin -- "Nome" --remote`.
8. No painel da Cloudflare, ligar **Always Use HTTPS**.
9. Conferir: `curl -I` mostra os cabeçalhos; `http://` redireciona; o desafio aparece no login; o link de leitura responde 429 acima de 60 pedidos por minuto; o tempo de CPU do login cabe no plano.

## Limitações e próximos passos

Veja [docs/pendencias.md](docs/pendencias.md).
