# qqerescala — Padronização do projeto

PWA de escala mensal de funcionários por setor, carga horária e regime (jornada ou plantão). Visão do produto e como rodar estão no [README.md](README.md); a especificação técnica está em [docs/especificacao-tecnica.md](docs/especificacao-tecnica.md) e o protótipo de telas em [docs/prototipo/](docs/prototipo/); este arquivo registra as **convenções** a seguir.

## Independência (regra do grupo qqer)

O qqerescala **não tem integração, explícita ou implícita, com outros apps do grupo qqer**. Banco, login e deploy são próprios. Não importar código, chamar API nem compartilhar dados de outro app qqer; o que for reaproveitado é **copiado**.

## Stack e estrutura (decisões da especificação)

- 100% Cloudflare: PWA, Worker em TypeScript (Hono) e um único banco D1 na v1.
- Preparado para várias organizações: `org_id` em toda tabela, mas a v1 roda com uma só.
- Monorepo com npm workspaces: `npm install` e os comandos rodam **na raiz**.
- Pastas previstas: `apps/web/` (PWA), `apps/api/` (Worker), `packages/db/` (migrations do D1) e `packages/regras/` (validação compartilhada).
- **Regras de validação (R1 a R11) vivem só em `packages/regras/`**: o app usa para dar retorno imediato e o Worker usa de novo ao salvar e ao publicar. Não duplicar regra em componente nem em rota.
- Concorrência por `atualizado_em`: gravação sobre dado mais novo devolve 409.
- Offline só para consulta na v1; a edição da grade exige conexão.
- O front segue o padrão qqer (Angular 21, standalone, signals, `OnPush`) e é servido pelo mesmo Worker da API (Workers Assets), sem Cloudflare Pages.

## Domínio (resumo)

- **Premissa básica ([ADR 001](docs/analises/adr-001-escala-sujeita-a-excecoes.md)):** a escala mensal é um plano sujeito a exceções frequentes (trocas, permutas, faltas e remanejamento entre setores). Todo desenho precisa dizer como as trata.
- **Turnos:** M 07–13, T 13–19, D 07–19, N 19–07.
- **Regime:** jornada (4h, 6h, 8h) ou plantão (12x36); define turnos permitidos e meta mensal.
- **Fim de semana:** por funcionário, `não`, `sim` ou `alternado`.
- **Vínculo a setor:** principal ou apoio.
- **Escala do mês:** cada setor fica em `rascunho` ou `publicada`, e o administrador fecha o mês. Depois de publicada, a alocação não é alterada: uma exceção a encerra e cria a nova ([desenho da escala](docs/superpowers/specs/2026-12-28-escala-design.md)). Só publica sem erros (R1 a R6); avisos (R7 a R11) pedem confirmação.
- **Sugestão de preenchimento:** algoritmo guloso determinístico (vagas mais escassas primeiro; desempate por matrícula). Nunca cria violação R1 a R6 e o resultado aparece como prévia antes de aplicar.
- **Matrícula:** iniciais do nome mais 3 dígitos (ex.: `AS482`); login por matrícula e senha, MFA opcional.

## Documentação

- `README.md`: visão do produto e como rodar. `docs/especificacao-tecnica.md`: especificação inicial. Quando existir, `docs/arquitetura.md` será o **único** documento de arquitetura. `docs/analises/`: análises e ADRs (um arquivo por tema). `docs/superpowers/specs/` e `docs/superpowers/plans/`: desenhos e planos (ver **Specs e planos**). `docs/pendencias.md`: pendências e decisões em aberto, **sempre atualizado**. `docs/prototipo/`: fonte do protótipo de telas. `docs/checklist/seguranca.md`: checklist de segurança (14 ataques e 20 boas práticas), a reler ao mudar login, banco, upload ou hospedagem. `docs/checklist/performance.md`: obrigatório em toda mudança de tela, API ou banco; marcar com evidência medida. `docs/checklist/ux.md`: as 20 leis, obrigatório em toda tela nova ou alterada. `CHANGELOG.md`: histórico.
- Não criar documentos paralelos nem índices duplicados: alterou arquitetura, API ou regras, atualize a documentação correspondente; mudou o que o usuário vê ou como rodar, atualize o `README.md`.
- Todo pedido concluído entra no `CHANGELOG.md`, na seção **Não lançado** (Adicionado, Alterado, Corrigido, Documentação), no mesmo commit do pedido. A cada deploy, a seção vira uma versão datada (`## [0.2.0] - AAAA-MM-DD`). Versionamento: funcionalidade nova sobe o *minor*; **fix, correção, ajuste e correlatos sobem o *patch***; `0.x.x` vale até o primeiro deploy em homologação, depois `1.x.x`. Ao criar a versão, alinhar o `version` dos `package.json` (e do `package-lock.json`).

## Specs e planos (padrão Superpowers)

Funcionalidade nova, subsistema novo ou mudança de interface segue esta ordem, sem pular etapa:

1. **Spec** com a skill `superpowers:brainstorming`, em `docs/superpowers/specs/AAAA-MM-DD-<tema>-design.md`. Aprovada pelo usuário antes do plano. Mudança de desenho numa entrega também passa por aqui.
2. **Plano** com a skill `superpowers:writing-plans`, em `docs/superpowers/plans/AAAA-MM-DD-<entrega>.md`, escrito **antes** do código: cabeçalho com objetivo, arquitetura, stack, spec e restrições globais; por tarefa, arquivos, interfaces (o que consome e produz) e passos pequenos com caixas (teste, ver falhar, implementar, ver passar, commit); sem passo vago nem "TBD".
3. **Execução** com `superpowers:executing-plans` ou `superpowers:subagent-driven-development`.

Ajuste pequeno em fluxo que já existe não pede spec nem plano: o desenho é apresentado na conversa e aprovado antes do código. Os planos anteriores a 29/12/2026 não são reescritos.

## Comandos

| Onde | Comando             | Para quê                                  |
| ---- | ------------------- | ----------------------------------------- |
| raiz | `npm run dev`       | Worker local (API + estáticos)            |
| raiz | `npm run dev:web`   | dev do front, com proxy de `/api`         |
| raiz | `npm run build`     | build de produção do web (gera PWA)       |
| raiz | `npm test`          | testes (`vitest`)                         |
| raiz | `npm run typecheck` | checagem de tipos                         |
| raiz | `npm run deploy`    | build do web + `wrangler deploy`          |
| raiz | `npm run db:local`  | aplica as migrations no banco local       |
| raiz | `npm run criar-admin -- "Nome"` | cria o primeiro administrador |

Rodar `npm run build`, `npm test` e `npm run typecheck` (na raiz) antes de concluir qualquer mudança. As regras R1 a R11 precisam de teste unitário cada uma.

## Fluxo de trabalho (padrão a cada tarefa)

- **Cada etapa de implementação, decisão ou mudança é um commit próprio**, com entrada no `CHANGELOG.md`; nunca misturar tarefas diferentes no mesmo commit.
- Trabalho direto na `main`. Pode fazer **push** do que estiver pronto.
- Ao terminar uma tarefa ou grupo de tarefas e commitar, **sugerir as próximas em ordem crescente de complexidade**, porque o objetivo é entregar funcionalidades.
- Ao concluir, informar: o que foi feito, os arquivos alterados, o que não foi verificado e as **pendências**; registrar as pendências em `docs/pendencias.md`.
- Mensagem do commit em pt-BR, estilo convencional (`feat:`, `fix:`, `docs:`, `style:`, `refactor:`, `test:`, `chore:`), descrevendo só aquela tarefa.

## Código

- Idioma: **português (pt-BR)** em textos de interface, mensagens, commits e documentação. Identificadores de código em inglês.
- TypeScript estrito; sem `any`. Preferir `signal`/`computed` a estado mutável solto.
- Templates com control flow nativo (`@for` com `track`, `@if`), nunca `*ngFor`/`*ngIf`.
- Elementos interativos são `<button>`/`<a>` reais, com `aria-label` quando só há ícone ou número. Nunca `onClick` em `div`/`span`.
- Backend: poucas dependências (Hono em produção; wrangler/vitest só em desenvolvimento) e nenhuma nova sem necessidade; validar entrada da API; escrita de dados sempre atômica (`db.batch`); segredos só por `wrangler secret`/`.dev.vars`, nunca no código.
- Toda consulta e escrita filtra por `org_id`.
- Observação de pedidos (folga, férias, troca) é texto livre: a interface orienta a **não informar motivo de saúde**, e o app não guarda nem exibe diagnóstico.

## Design system — identidade provisória

Usada só até o manual de identidade visual e o padrão de layout do qqerescala serem definidos; depois eles passam a ser a fonte da verdade e esta seção é substituída. Fonte atual: protótipo em `docs/prototipo/`. Os tokens vão em `:root` de `apps/web/src/styles.css`; **usar variáveis CSS, nunca hexadecimais soltos**.

**Cores:** verde profundo `#1B5E3A` (cabeçalho, ação positiva), azul `#1F4FA0` (ação principal, texto branco), dourado `#C9A13B` (detalhe e destaque), areia `#FAF6EE` (fundo), tinta `#1D2B24` (texto). **Turnos:** M azul, T dourado, N verde, folga cinza, férias bege.

**Estados:** ok verde claro, aviso amarelo claro, erro vermelho claro, sempre com texto ou ícone (nunca só cor).

**Tipografia:** *Nunito* (500 a 800), auto-hospedada via `@fontsource` (sem Google Fonts em produção).

**Interação:** alvo de toque ≥ 44px; um botão principal por tela, azul; respeitar `prefers-reduced-motion`. Telas do funcionário são para celular (390px de largura de referência); o painel da gestão serve celular e PC.

**Proibido:** emoji na interface, cores fora da paleta, logo ou nome de organização real no app (a identidade provisória não usa logo).

## Performance (obrigatório)

- Fontes próprias e poucas; estáticos com cache correto (service worker).
- Sem re-render desnecessário (`OnPush`, `track` estável em listas); a grade mensal deve continuar fluida com 60 funcionários e 31 dias.
- Backend: timeout em chamadas externas, sem consultas redundantes; só `/api/*` passa pelo Worker (`run_worker_first`).
- **Mínimo de consultas e de dados, sempre:** as leituras de uma rota vão num único `db.batch` e a gravação em outro; a resposta é montada sem reler o que se acabou de gravar; lê-se só as linhas e colunas usadas. No máximo 3 idas ao D1 por requisição, sessão incluída, conferidas em `apps/api/test/consultas.test.ts` (toda rota nova entra lá). No app, não buscar de novo o que a resposta já trouxe.
- Remover dependências não usadas.

## Não fazer

- Não commitar `node_modules/`, `dist/`, `.angular/`, `.wrangler/`, `.dev.vars` nem `.env`.
- Não adicionar bibliotecas de UI (Material, Bootstrap etc.).
- Não alterar o formato da API/dados sem atualizar a documentação e os testes.
- Não integrar com outros apps qqer.
