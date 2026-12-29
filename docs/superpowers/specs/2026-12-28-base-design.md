# Desenho da base

Primeira das cinco partes da v1: monorepo, login, perfis e cadastros. Aprovado em conversa em 2026-12-28; plano de implementação em [base-plano.md](../plans/2026-12-28-base.md).

## Contexto

A v1 inclui tudo o que está no protótipo e é entregue em partes, cada uma com desenho, plano e entrega próprios:

1. **Base** (este documento).
2. **Escala:** regras R1 a R10, grade mensal, sugestão, publicação, Minha escala e link de leitura.
3. **Pedidos:** folga e indisponibilidade, com aprovação.
4. **Trocas:** pedido, aceite do colega e aprovação da gestão.
5. **Férias:** períodos aquisitivos, saldo, plano anual e R11.

**Fora desta parte:** escala, pedidos, trocas, férias, offline e deploy.

## Exceções ([ADR 001](../../analises/adr-001-escala-sujeita-a-excecoes.md))

A base não aloca ninguém, então não trata trocas, faltas nem remanejamento. Ela fornece o que essas exceções vão usar: vínculos principal e de apoio, setores de cada gestor e `historico`. Quem pode remanejar entre setores é decidido na parte de escala.

## Estrutura

Monorepo com npm workspaces. O Angular 21 é servido pelo mesmo Worker da API (Workers Assets); só `/api/*` passa pelo código do Worker.

| Pasta | Conteúdo na base |
| --- | --- |
| `apps/web` | Angular 21: login, troca de senha e cadastros |
| `apps/api` | Worker com Hono: autenticação, permissões e cadastros |
| `packages/db` | migrations do D1 |
| `packages/regras` | esqueleto e tipos compartilhados; R1 a R10 ficam para a parte de escala |

Cada parte cria as próprias tabelas em novas migrations.

## Sessão

Sessão gravada no D1: o cookie leva um código aleatório e o banco guarda só o hash dele. Permite encerrar a sessão na hora (senha trocada ou funcionário desativado), ao custo de uma consulta por requisição. JWT foi descartado porque revogar antes de expirar exigiria uma lista no banco; Cloudflare Access, porque não autentica por matrícula e senha.

Em cada requisição, o Worker lê o cookie, carrega a sessão e tira dela o `org_id`, o perfil e os setores. O que o cliente enviar sobre isso é ignorado.

## Dados

Todas as tabelas têm `org_id`, `criado_em` e `atualizado_em`. Nada é apagado nos cadastros, só inativado.

| Tabela | Para quê |
| --- | --- |
| `organizacoes` | nome, fuso e configurações (aqui o `org_id` é o próprio `id`) |
| `funcionarios` | matrícula (única), nome, função, perfil, regime, fim de semana, meta de plantões própria, hash da senha, troca obrigatória e ativo |
| `setores`, `vinculos`, `gestores_setor` | setores, onde cada pessoa trabalha (principal ou apoio) e o que cada gestor administra |
| `turnos`, `regimes`, `regime_turnos` | turnos e regimes, com limite de horas por dia e padrão de plantões no mês |
| `sessoes` | hash do código, funcionário e validade |
| `tentativas_login` | contagem por matrícula e por IP |
| `historico` | quem alterou o quê, com valor anterior e novo (nunca senha nem hash) |

Feriados, coberturas, indisponibilidades e a escala entram nas partes seguintes.

## Login e segurança

- **Perfis:** administrador, gestor de setor e funcionário.
- **Conta:** o administrador cadastra a pessoa; o sistema gera a matrícula (iniciais e 3 dígitos) e uma senha inicial, exibida uma vez. Enquanto a senha não for trocada, a sessão só permite trocá-la ou sair.
- **Senha esquecida:** o administrador gera outra, sem depender de e-mail.
- **Tentativas:** 5 erros em 15 minutos, por matrícula ou por IP, bloqueiam o login por 15 minutos. A mensagem de erro não revela se a matrícula existe.
- **Cookie:** `HttpOnly`, `Secure`, `SameSite=Strict`, validade de 30 dias a partir do login. Trocar a senha ou desativar a pessoa encerra as sessões.
- **Hash da senha:** PBKDF2 com sal por pessoa. O Workers limita a 100 mil iterações, abaixo do recomendado hoje, então a proteção depende também do bloqueio de tentativas. Medir o tempo de CPU no plano da Cloudflare antes de fixar.
- **Primeiro administrador:** criado por comando local, sem senha fixa no código. O último administrador ativo não pode ser inativado nem rebaixado.
- **MFA:** fora da primeira entrega da base; entra antes da homologação.

## API

| Rotas (sob `/api`) | Quem |
| --- | --- |
| `auth/login`, `auth/logout`, `auth/eu`, `auth/senha` | quem tem conta (o login é aberto) |
| `funcionarios`, `setores`, `turnos`, `regimes`: criar, editar e inativar | administrador |
| as mesmas, só leitura | gestor, vendo apenas as pessoas dos setores dele |
| `funcionarios/:id/senha` (gerar nova) | administrador |

O funcionário não acessa os cadastros.

**Erros:** 400 para entrada inválida (mensagem em português junto do campo), 401 sem sessão, 403 sem permissão, 404 para registro de outra organização ou fora do alcance do gestor, 409 quando alguém gravou antes (`atualizado_em`), 429 para login bloqueado.

## Telas

Login, troca de senha, início com navegação conforme o perfil e os quatro cadastros. O protótipo não tem telas de cadastro: elas seguem a identidade dele, com lista, busca e formulário, usáveis no celular e no PC.

## Testes

- Cada rota com os três perfis e sem sessão.
- Isolamento entre duas organizações e entre setores.
- Bloqueio após tentativas erradas, expiração e encerramento de sessão.
- Campos extras, como `perfil` em rota que não o aceita ou `org_id`, ignorados.
- Antes de concluir: `npm run build`, `npm test` e `npm run typecheck`.
