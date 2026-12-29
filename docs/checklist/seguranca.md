# Checklist de segurança

Lista de verificação com **14 ataques comuns** e **20 boas práticas**, no modelo do qqercolecao, cruzada com o desenho atual do **qqerescala**. Complementa a [especificação técnica](../especificacao-tecnica.md) e as [convenções](../../CLAUDE.md).

> **Como foi preenchido:** a base (login, perfis e cadastros) está implementada. **OK** vale para as rotas da base, com teste automatizado ou conferência local; nada foi verificado em ambiente publicado. Os demais status vêm da especificação e do `CLAUDE.md`. Reler o checklist ao mudar a arquitetura (login, banco, upload, hospedagem).

**Legenda de status**

| Status | Significado |
| --- | --- |
| **Planejado** | A defesa já está decidida na especificação ou no `CLAUDE.md`, mas não existe código |
| **A implementar** | Falta definir ou construir a proteção |
| **N/A na v1** | O recurso não existe na v1; o item passa a valer se ele for criado |
| **A verificar** | Depende de execução, ambiente ou hospedagem |
| **OK** | Defesa presente no código e confirmada (nenhum item está assim ainda) |

**Contexto que define os status:** o app tem **vários usuários e papéis** (administrador, gestor de setor e funcionário, mais o leitor por link, sem conta), dados de pessoas (nome, matrícula, turnos, pedidos), login por matrícula e senha, com MFA obrigatório para a gestão, banco D1 único com `org_id` em toda tabela, Worker em Hono e PWA. Não há pagamentos, upload nem IA na v1.

---

## 1. Ataques

Marque cada item ao verificar. Os números entre parênteses apontam para as [boas práticas](#2-boas-práticas) que o previnem.

### 1.1 Digitar `/admin`
- **Ataque:** acessar telas e rotas da gestão adivinhando a URL.
- **Verificar:** com a sessão de funcionário, abrir o painel da gestão e chamar `/api/funcionarios`; esperar 403. Sem sessão, esperar 401.
- **Defesa:** papel checado no servidor em toda rota (6); esconder o menu não conta.
- **Neste projeto:** **OK.** Três perfis (administrador, gestor de setor e funcionário), com a autorização no Worker; nas rotas da base, sem sessão responde 401 e o funcionário recebe 403.
- [x] Teste automatizado: cada rota da gestão recusa o funcionário e a gestão sem MFA, e rota nova sem classificação falha (`apps/api/test/rotas.test.ts`).

### 1.2 Mudar o ID na URL (IDOR)
- **Ataque:** trocar o identificador (`/api/trocas/12`, `/api/funcionarios/7`) para ler ou alterar dados de outra pessoa, de outro setor ou de outra organização.
- **Verificar:** com a conta A, tentar ler e alterar pedidos, escalas e perfis da conta B, de outro setor e de outra `org_id`; esperar 403 ou 404.
- **Defesa:** dono do recurso e `org_id` checados no servidor (6), validação das entradas (14).
- **Neste projeto:** **OK.** Nas rotas da base: tudo filtra por `org_id`, o gestor só enxerga pessoas dos setores dele e outra organização recebe 404. É o risco mais crítico; repetir os testes em cada rota nova.
- [x] Teste por rota com duas organizações e dois setores.

### 1.3 Chave de API no navegador
- **Ataque:** extrair chaves do JavaScript, do `localStorage` ou da aba Rede.
- **Verificar:** buscar no build por `key`, `secret`, `token`, `sk_`, `eyJ`; inspecionar o `localStorage` e o cache do service worker.
- **Defesa:** segredos só no servidor (1).
- **Neste projeto:** **OK** no build. Segredos por `wrangler secret` e `.dev.vars`; o cliente não recebe chave secreta (a do Turnstile que vai ao navegador é a pública).
- [x] Busca no build antes de cada deploy: `npm run verificar-build`, chamado pelo `npm run deploy`.

### 1.4 Alterar o preço (horas, turno, status)
- **Ataque:** adulterar valores enviados pelo cliente: horas do mês, turno, status de aprovação, `atualizado_em`.
- **Verificar:** enviar alocação com turno fora do regime, horas calculadas pelo cliente, status `aprovada`, `atualizado_em` no futuro; esperar 400 ou 409.
- **Defesa:** o servidor decide e valida tudo (8, 14), reaplicando R1 a R6 ao salvar e ao publicar.
- **Neste projeto:** **Planejado.** O pacote de regras roda no Worker; horas e cobertura são calculadas lá; o status só muda por rota própria.
- [ ] Testes unitários de R1 a R10 e testes de rota com payload adulterado.

### 1.5 Pedido falso
- **Ataque:** forjar requisições de operações legítimas: aprovar uma troca, aceitar em nome do colega, criar pedido para outra pessoa.
- **Verificar:** como funcionário, chamar a rota de aprovação; aceitar uma troca que não é sua; enviar pedido com `funcionario_id` de outra pessoa; corpo acima do limite; JSON inválido.
- **Defesa:** validação estrita (14), autenticação e autorização (6), limite de tamanho.
- **Neste projeto:** **Planejado.** Aprovar é só da gestão; aceitar é só do colega indicado; o autor do pedido vem da sessão, nunca do corpo.
- [ ] Teste de cada transição de estado de troca, folga e férias.

### 1.6 Pagamento fake
- **Ataque:** marcar algo como pago sem pagar, ou forjar a confirmação de um pagamento.
- **Verificar:** procurar no código rotas, webhooks ou campos de pagamento; esperar nenhum.
- **Defesa:** se um dia houver cobrança: token do webhook em tempo constante, idempotência e conferir o valor com o plano (10, 11).
- **Neste projeto:** **N/A na v1.** Sem pagamentos.

### 1.7 Cupom 100 vezes (força bruta e repetição)
- **Ataque:** repetir uma ação limitada: tentar senhas, enumerar matrículas, disparar pedidos em massa.
- **Verificar:** 100 logins errados seguidos, em várias matrículas; esperar bloqueio. Repetir pedidos de troca.
- **Defesa:** limite de taxa e bloqueio progressivo no servidor (11, 12).
- **Neste projeto:** **OK.** 5 erros em 15 minutos por matrícula (também no código do MFA) e 50 por IP, com o mesmo erro para matrícula inexistente; limitador dos Workers no login, no código e no link de leitura; Turnstile quando configurado.
- [x] Teste de bloqueio após tentativas erradas.

### 1.8 Admin pelo login
- **Ataque:** escalar privilégio pelo cadastro ou login (enviar `papel: "gestor"`).
- **Verificar:** criar ou editar perfil com campos extras (`papel`, `org_id`, `vinculo`); esperar que sejam ignorados.
- **Defesa:** lista fixa de campos aceitos (8), papéis definidos só no servidor (6).
- **Neste projeto:** **OK.** Só o administrador cria e edita funcionários; campos como `senha_hash`, `trocar_senha` e `org_id` enviados pelo cliente são ignorados.
- [x] Teste de cadastro com campos extras.

### 1.9 Descobrir o código
- **Ataque:** ler mapas de depuração, arquivos de configuração ou diretórios expostos.
- **Verificar:** procurar `.map` no build de produção; tentar `/../`, `/%2e%2e/`, `/.env`, `/wrangler.jsonc`.
- **Defesa:** não publicar mapas nem segredos (1, 2); servir só a pasta estática.
- **Neste projeto:** **OK** no build local: sem mapas nem segredos (`npm run verificar-build`). As tentativas de caminho no ambiente publicado ficam **A verificar**.
- [ ] Tentar `/.env`, `/wrangler.jsonc` e `/%2e%2e/` no ambiente publicado.

### 1.10 IA ignorar instruções
- **Ataque:** texto de entrada (ex.: observação de um pedido) que instrui um modelo de linguagem a vazar dados ou agir fora do combinado.
- **Verificar:** procurar chamadas a modelos de linguagem no código; esperar nenhuma.
- **Defesa:** se houver IA no futuro: nenhum dado pessoal no prompt, saída tratada como texto não confiável e revisão humana antes de qualquer efeito (6, 14).
- **Neste projeto:** **N/A na v1.** Sem IA; a sugestão de preenchimento é um algoritmo determinístico.

### 1.11 Script no usuário (XSS)
- **Ataque:** injetar `<script>` ou atributos de evento em texto exibido a outras pessoas.
- **Verificar:** buscar `innerHTML`, `bypassSecurityTrust`, `eval`, `document.write`; enviar `<img src=x onerror=alert(1)>` na observação de um pedido e abrir como gestão.
- **Defesa:** escapar conteúdo (15), validar entradas (14), CSP (18).
- **Neste projeto:** **Planejado.** A observação de pedidos é texto livre e é lida pela gestão (XSS armazenado). Só interpolação do Angular, nunca HTML cru, e limite de tamanho no campo.
- [ ] Teste com payload na observação e CSP conferida no navegador.

### 1.12 Arquivo que não é foto
- **Ataque:** enviar como imagem ou planilha um arquivo executável, SVG com script ou arquivo gigante.
- **Verificar:** procurar rotas de upload; esperar nenhuma. Se houver importação ou foto de perfil: enviar arquivo com extensão falsa e acima do limite.
- **Defesa:** ler o tipo pelos bytes iniciais (nunca pelo `Content-Type`), limitar tamanho, recusar SVG, responder com `nosniff` (16).
- **Neste projeto:** **N/A na v1.** Sem upload. Se houver importação de planilha ou exportação para o contador, passa a valer.

### 1.13 `.env` no Git
- **Ataque:** segredos versionados e vazados pelo repositório ou pelo histórico.
- **Verificar:** `git ls-files | grep -i env`; `git log --all --diff-filter=A --name-only | grep -iE "\.env|\.pem|\.key"`; `gitleaks detect`.
- **Defesa:** `.gitignore` com `.env`, limpar histórico e rotacionar chaves vazadas (2, 1).
- **Neste projeto:** **A verificar.** `.gitignore` com `.env` e `.dev.vars`, `.gitleaks.toml` e hook em `.githooks/`; o `gitleaks` ainda não está instalado e o histórico não foi varrido.
- [ ] Rodar `gitleaks` antes do primeiro push com código.

### 1.14 Consulta no banco
- **Ataque:** SQL injection: entrada do usuário vira parte da consulta.
- **Verificar:** enviar `'; DROP TABLE x; --` e `1 OR 1=1` em parâmetros, filtros e campos de texto; esperar 400 sem efeito.
- **Defesa:** consultas parametrizadas (13), validação (14), permissões mínimas.
- **Neste projeto:** **OK.** Valores sempre por `bind()`; só nomes de tabela e coluna, fixos no código, entram no texto da consulta. Escrita atômica com `db.batch`.
- [x] Revisão de código: nenhuma consulta montada por concatenação.

---

## 2. Boas práticas

| # | Prática | Como verificar | Status | Observação neste projeto |
| --- | --- | --- | --- | --- |
| 1 | Esconder as chaves de API | Buscar segredos no código e no build | **OK** | `wrangler secret` e `.dev.vars`; `npm run verificar-build` |
| 2 | Limpar os segredos do Git | `gitleaks detect`; histórico sem `.env`, `.pem`, `.key` | **A verificar** | Hook pronto; falta instalar o `gitleaks` e varrer o histórico |
| 3 | Usar a chave pública do banco de dados | No cliente, só chave pública | **N/A na v1** | O cliente não acessa o D1; tudo passa pela API |
| 4 | Ativar segurança em nível de linha (RLS) | Com a conta A, tentar ler dados da B | **A implementar** | O D1 não tem RLS: o filtro por `org_id` e por setor é feito em toda consulta, com teste por rota |
| 5 | Criptografar dados sensíveis | TLS em trânsito; cifrar o que for sensível | **Planejado** | TLS da Cloudflare. Nada de saúde: o app não guarda diagnóstico, e a observação orienta a não informar motivo de saúde |
| 6 | Aplicar autenticação no servidor | Chamar a API sem credencial e esperar 401 | **OK** | Sessão por cookie; papel, `org_id` e MFA vêm da sessão (`rotas.test.ts`) |
| 7 | Travar o acesso aos registros de log | Logs sem dados pessoais | **A verificar** | Não logar corpos, senhas nem observações; a tabela `historico` é de auditoria e só a gestão lê |
| 8 | Bloquear a adulteração de campos | Enviar campos extras e valores inválidos | **OK** | Lista fixa de campos por rota (rotas da base) |
| 9 | Proteger os cookies da sessão | `HttpOnly`, `Secure`, `SameSite` | **OK** | `HttpOnly`, `Secure`, `SameSite=Strict`, 30 dias; trocar a senha ou inativar encerra as sessões |
| 10 | Fazer o hash das senhas | Nunca texto puro | **OK** | PBKDF2-SHA-256 com 100 mil iterações e sal por usuário; falta medir o tempo de CPU na Cloudflare |
| 11 | Limitar as tentativas de login | Errar a senha 10 vezes e esperar bloqueio | **OK** | Por matrícula e IP, e MFA obrigatório para a gestão (`auth.test.ts`, `mfa.test.ts`) |
| 12 | Adicionar proteções contra bots | Turnstile e regras de taxa na borda | **A verificar** | Turnstile e limitador no código (`turnstile.test.ts`, `limite.test.ts`); confirmar no ambiente publicado |
| 13 | Parametrizar as queries | Nenhuma consulta por concatenação | **OK** | `prepare().bind()` |
| 14 | Validar todas as entradas | Fuzz nas rotas | **OK** | Rotas da base validam tipos, horários, tamanhos e referências; corpo limitado a 16 KB. Não houve fuzz |
| 15 | Escapar conteúdo do usuário | `encodeURIComponent` e escape de HTML | **Planejado** | Angular escapa as interpolações; sem HTML cru |
| 16 | Restringir o upload de arquivos | Tipo, tamanho, pasta isolada | **N/A na v1** | Sem upload |
| 17 | Enxugar as respostas de API | Só os campos necessários; erros genéricos | **A implementar** | O funcionário não recebe dados de colegas além do turno e do nome; sem observações, matrículas nem pedidos alheios |
| 18 | Adicionar headers de segurança | `curl -I` e conferir | **OK** | Estáticos: CSP (libera só `challenges.cloudflare.com`), nosniff, Referrer-Policy, Permissions-Policy e HSTS (`_headers`); API: nosniff, Referrer-Policy e HSTS |
| 19 | Forçar o HTTPS | `http://` redireciona; HSTS | **Planejado** | Cloudflare; ativar "Always Use HTTPS" |
| 20 | Escanear dependências | `npm audit`; Dependabot | **A verificar** | Dependabot semanal; `npm audit` no registro público antes do deploy (o registro local não atende) |

### Cabeçalhos a adicionar (item 18)

| Cabeçalho | Valor sugerido |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'` (ajustar ao framework do front) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |

---

## 3. Riscos próprios do qqerescala

Itens que o checklist genérico não cobre, por lidar com dados de pessoas e com decisões sobre o trabalho delas.

- [ ] **LGPD:** coletar só nome, matrícula, setor, regime e pedidos. Definir quem é o controlador (a organização), por quanto tempo guardar escalas fechadas e como excluir ou anonimizar um funcionário desligado.
- [ ] **Motivo de saúde:** tipos de pedido como "afastamento" não guardam diagnóstico; a interface orienta a não informar motivo de saúde e a observação só é vista pelo autor e pela gestão.
- [ ] **Visibilidade da escala:** funcionário vê só o turno e o nome dos colegas dos seus setores. Férias dos colegas aparecem só como "de férias", sem pedido nem observação.
- [ ] **Auditoria:** toda publicação, aprovação, recusa e edição de turno grava em `historico` (quem, quando, valor anterior), e esse registro não pode ser alterado pelo app.
- [ ] **Escala publicada e fechada:** edição após a publicação exige a gestão, gera registro e avisa quem foi afetado; mês fechado fica somente leitura no servidor.
- [ ] **Concorrência:** duas pessoas editando a mesma grade; a gravação sobre dado mais novo devolve 409 (`atualizado_em`), sem sobrescrever.
- [ ] **Senha inicial e recuperação:** a gestão cria a conta, a senha inicial é de uso único e a troca é exigida no primeiro acesso. Definir a recuperação de senha sem e-mail obrigatório.
- [ ] **Troca de turno entre colegas:** conferir se a aprovação da gestão é obrigatória em toda troca (decisão em aberto) e se nenhuma troca contorna R1 a R6.
- [ ] **Offline:** o cache do service worker guarda a escala do funcionário no aparelho; ao sair, limpar o cache e a sessão.

---

## 4. Resumo

Estão **OK**: autorização por papel e isolamento (1.1, 1.2), MFA da gestão, limite de tentativas (1.7), campos extras (1.8), consultas parametrizadas (1.14), sessão, hash, validação, cabeçalhos e conferência do build. Falta confirmar no ambiente publicado o Turnstile, o limitador, o HTTPS forçado e os caminhos expostos, e varrer o histórico com o `gitleaks`. Repetir a verificação em cada rota nova.

**Rotina:** rodar `npm audit` antes de cada deploy e reler este checklist ao mudar a arquitetura.
