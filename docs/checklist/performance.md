# Checklist de performance

> **Obrigatório em toda mudança** que mexa em tela, API, banco ou infraestrutura. Marque o que se aplica e escreva `N/A: motivo` no que não se aplica. Um item que não passa só entra com justificativa na mensagem do commit e uma pendência em [pendencias.md](../pendencias.md).
>
> **Marcar exige evidência**: número, comando ou print («bundle inicial 212 kB», «grade de 60×31 abre em 1,3 s», «`EXPLAIN` usa o índice»). «Conferido» sozinho não conta. Sem como medir, o item fica **«não medido»** e vira pendência.
>
> Base: checklists de performance do qqerolimpiada e do qqerponto e a lista «31 pedidos» (seção 8), adaptados à escala. Stack prevista: PWA (Angular 21, a confirmar), Worker Hono e D1; veja o [CLAUDE.md](../../CLAUDE.md).

## 0. Metas (propostas, a confirmar na primeira medição)

Celular intermediário, **4G lenta** (Lighthouse «Mobile»); no PC, rede comum.

| Onde | Métrica | Meta |
| --- | --- | --- |
| PWA | LCP | ≤ 2,0 s |
| PWA | INP (resposta ao toque) | ≤ 200 ms |
| PWA | CLS | ≤ 0,05 |
| PWA | Bundle inicial | aviso 300 kB / erro 350 kB sem compressão; ≤ 90 kB transferido |
| PWA | Segunda abertura (service worker) | ≤ 1,0 s, mostrando a escala em cache sem rede |
| Rota sob demanda | Tamanho | ≤ 100 kB (funcionário) / ≤ 150 kB (gestão) |
| Grade mensal | Abrir com 60 funcionários × 31 dias, depois de chegar os dados | ≤ 1,5 s |
| Grade mensal | Editar uma célula e ver a validação (R1 a R10) | ≤ 100 ms; rolagem a 60 fps |
| API | p95 de resposta (leitura e gravação simples) | ≤ 300 ms |
| API | Publicar (validação completa de 60 × 31) | p95 ≤ 1,5 s |
| API | Sugestão de preenchimento (60 × 31) | ≤ 3 s |
| API | Consultas ao D1 por requisição | ≤ 5 |

> O caminho crítico do **funcionário** é abrir «Minha escala» e pedir uma troca; o da **gestão** é abrir a grade, editar e publicar. Uma regressão ali vale mais do que dez nas telas de cadastro.

## 1. Frontend e experiência percebida

- [ ] Skeleton no formato do conteúdo (calendário, lista), nunca tela branca ou spinner sozinho; nada «pula» ao carregar.
- [ ] «Minha escala» abre pelo que já está no aparelho e atualiza em segundo plano; a validação das regras roda no aparelho, sem esperar a rede.
- [ ] Atualização otimista no aceite, na recusa e no pedido de troca; reverte com aviso se o servidor recusar.
- [ ] `OnPush`, `signal`/`computed`, `@for` com `track` estável (id da alocação, nunca o índice).
- [ ] Rotas com carregamento sob demanda; o painel da gestão e a grade não vão no pacote da primeira tela do funcionário.
- [ ] A grade mensal **virtualiza** linhas e colunas fora da tela, recalcula só a linha e o dia afetados ao editar e não reconstrói a tabela inteira.
- [ ] Listas longas (pendências, funcionários) paginadas na API; acima de ~200 itens visíveis, virtualizar.
- [ ] Debounce de 300 ms em busca de funcionário.
- [ ] Uma requisição por recurso ao abrir a tela (aba Network); voltar em menos de 60 s reaproveita o que veio.
- [ ] Trocar de mês ou de setor mantém o resto da tela à vista e já busca o mês vizinho.

## 2. Fontes e estáticos

- [ ] Nunito auto-hospedada, subset latino, só os pesos usados, `font-display: swap`, preload da principal.
- [ ] Ícones em SVG; nenhuma fonte de ícones; sem imagens pesadas (o app quase não usa).
- [ ] Estáticos com hash no nome e `Cache-Control: public, max-age=31536000, immutable`; `index.html` e `ngsw.json` sem cache longo.
- [ ] Estáticos por Workers Assets (CDN da Cloudflare).

## 3. JavaScript e bundle

- [ ] Budgets do `angular.json` com os valores da seção 0; o build falha acima do erro (citar o tamanho).
- [ ] Sem biblioteca de UI nem de calendário; datas com `Intl` e `Date`; dependência nova justificada no commit.
- [ ] O pacote de regras (`packages/regras`) é TypeScript puro, sem dependências, e roda igual no app e no Worker; medir o custo de executar R1 a R10 sobre o mês inteiro.
- [ ] `npx depcheck` antes de cada release.
- [ ] Nenhum script de terceiros.

## 4. API e backend (Worker Hono)

- [ ] Entrada validada; resposta só com o que a tela usa (o funcionário não recebe o mês inteiro da organização).
- [ ] Listagens paginadas (padrão 25, máximo 100); a grade e a escala do mês vêm em **uma** resposta.
- [ ] Sem chamadas duplicadas; requisições independentes em paralelo (`Promise.all`).
- [ ] Timeout de 10 s em chamada externa (e-mail, se houver), com mensagem clara.
- [ ] Trabalho lento (fechamento do mês, exportação, resumos) em tarefa agendada, fora da resposta HTTP.
- [ ] Respostas por usuário com `Cache-Control: no-store`.
- [ ] Edições da grade em lote: salvar várias alocações numa só requisição, com checagem de `atualizado_em`.
- [ ] A sugestão de preenchimento e a validação completa rodam dentro do limite de CPU do plano (medir com 60 × 31) e, se estourar, passam para tarefa assíncrona.
- [ ] CPU do login (hash de senha) dentro do limite do plano (medir).

## 5. Banco (D1) e cache

- [ ] Sem N+1: a grade do mês é uma consulta de alocações com `JOIN` em funcionários e turnos, não uma consulta por pessoa.
- [ ] Índice para cada consulta frequente, na mesma migration (`EXPLAIN QUERY PLAN` citado). Candidatos: `(org_id, escala_id, data)`, `(org_id, funcionario_id, data)`, `(org_id, status)` em pedidos.
- [ ] Só as colunas usadas; nada de `SELECT *` em listagem.
- [ ] Várias escritas em `db.batch()`.
- [ ] Catálogo (setores, turnos, regimes) com cache: muda pouco.
- [ ] Indicadores do painel (cobertura, horas) calculados no servidor e guardados quando ficarem lentos.
- [ ] Latência do D1 a partir do Brasil medida; avaliar Smart Placement.

## 6. Entrega e infraestrutura

- [ ] Só `/api/*` passa pelo Worker (`run_worker_first`).
- [ ] Brotli nas respostas de texto (`content-encoding: br`).
- [ ] Service worker: shell e a escala do próprio funcionário em cache para consulta offline; respostas de outras pessoas e da gestão nunca no cache do service worker; limpar o cache ao sair.

## 7. Medição

- [ ] Lighthouse «Mobile» em Minha escala, Pedir troca e Grade mensal a cada release; Lighthouse CI que falha acima das metas.
- [ ] Teste em celular Android intermediário com rede lenta (CPU 4x) antes do release.
- [ ] Teste de volume: seed com 60 funcionários, 8 setores e 12 meses.
- [ ] Logs com `request_id`, sem dados pessoais; tempo de resposta e erros por rota (tracing dos Workers).
- [ ] Medição de usuários reais (RUM) **só se** for sem rastreador de terceiros e sem identificar o funcionário.

## 8. Os «31 pedidos» nesta stack

| Nº | Pedido | Onde está |
| --- | --- | --- |
| 01 | Skeleton | 1 |
| 02 | WebP/AVIF e `srcset` | N/A: o app quase não usa imagens (2) |
| 03 | Sem chamadas duplicadas | 1 e 4 |
| 04 | Debounce na busca | 1 |
| 05 | Paginar a API | 4 |
| 06 | CDN | 2 |
| 07 | Fila para tarefas lentas | 4 |
| 08 | Sem N+1 | 5 |
| 09 | Brotli ou Gzip | 6 |
| 10 | Cache no Redis | Não há Redis: cache da CDN, KV se precisar (5) |
| 11 | Remover dependências | 3 |
| 12 | Timeout externo | 4 |
| 13 | Streaming da IA | N/A: não há IA; a sugestão é um algoritmo determinístico |
| 14 | Atualização otimista | 1 |
| 15 | Lazy loading de imagens | N/A: sem imagens relevantes |
| 16 | Requisições em paralelo | 4 |
| 17 | Índices | 5 |
| 18 | OpenTelemetry | 7 |
| 19 | Servidor perto do banco | 5 |
| 20 | SSR ou SSG | N/A: app logado, sem SEO. Rever se houver página pública |
| 21 | Scripts de terceiros depois | N/A: não há scripts de terceiros (3) |
| 22 | JavaScript dividido por página | 1 |
| 23 | Virtualizar listas | 1 (a grade mensal é o caso principal) |
| 24 | Só as colunas necessárias | 5 |
| 25 | Pool de conexões | N/A: o D1 não usa conexão TCP |
| 26 | Evitar re-render | 1 |
| 27 | Cache no navegador | 2 e 6 |
| 28 | Load balancer | N/A: os Workers já distribuem |
| 29 | Fontes próprias, poucos pesos | 2 |
| 30 | Monitorar usuários reais | 7, com a restrição de privacidade |
| 31 | Testar em celular e rede lenta | 7 |

## Como registrar

Na mensagem do commit: `Performance: <o que foi medido e o resultado>; não medido: <o quê>.`

## Verificação em duas etapas (29/12/2026)

- Bundle inicial: 267,54 kB sem compressão e 73,79 kB transferidos (`npm run build`), dentro das metas.
- Tela de ativação, com a biblioteca do QR code, carregada sob demanda: 25,45 kB (8,35 kB transferidos). Tela do código: 1,74 kB.
- D1: código do login em 3 idas; iniciar em 2; ativar, desativar e zerar em 3 (`apps/api/test/consultas.test.ts`).
- Não medido: rede lenta, celular real e tempo de CPU na Cloudflare.
- Com o Turnstile no login: bundle inicial de 271,89 kB (75,13 kB transferidos). O script dele só é baixado na tela de login e quando há chave.
