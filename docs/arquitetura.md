# Arquitetura

Um Worker da Cloudflare atende `/api/*` (Hono, em `apps/api`) e serve o PWA (Angular, em `apps/web`) como estático. Os dados ficam num banco D1. `packages/regras` é usado pelos dois lados: validação de entrada e, na escala, a função `validate` (R1 a R10), que hoje roda no app a cada alteração.

## Autenticação

Matrícula e senha (PBKDF2, 100 mil iterações). A sessão é uma linha em `sessoes`; o cookie `sessao` (`HttpOnly`, `Secure`, `SameSite=Strict`, 30 dias) leva o código e o banco guarda o hash. Cinco erros em 15 minutos, por matrícula ou IP, bloqueiam por 15 minutos.

## Consultas ao banco

Cada requisição faz no máximo 3 idas ao D1: a sessão, um `batch` de leituras e um `batch` de gravação (o cadastro de pessoa faz uma a mais, para achar a matrícula livre). `POST` e `PUT` devolvem o registro sem relê-lo, e o conflito (409) da escala devolve a célula atual. `apps/api/test/consultas.test.ts` conta as idas.

## Autorização

O Worker tira `org_id` e perfil da sessão. Perfis: `admin` (tudo), `gestor` (lê os cadastros; das pessoas, só as dos setores que administra, ou as alocadas neles no mês; lança indisponibilidades e monta a escala desses setores) e `funcionario` (sem acesso aos cadastros). Com senha por trocar, só as rotas de `auth` respondem.

## API

| Rota | Métodos | Quem |
| --- | --- | --- |
| `/api/auth/login` | POST | aberto |
| `/api/auth/logout`, `/api/auth/senha` | POST | com sessão |
| `/api/auth/eu` | GET | com sessão |
| `/api/setores`, `/api/turnos`, `/api/regimes` | GET; POST e PUT `/:id` | admin grava, gestor lê |
| `/api/funcionarios` | GET, GET `/:id`; POST, PUT `/:id`, POST `/:id/senha` | admin grava, gestor lê |
| `/api/coberturas`, `/api/feriados` | GET; POST e PUT `/:id` | admin grava, gestor lê |
| `/api/indisponibilidades` | GET; POST e PUT `/:id` | admin e gestor (própria equipe) |
| `/api/escalas` | POST `{ ano_mes }`; GET `/:mes` | admin e gestor |
| `/api/escalas/:mes/celula` | PUT | admin e gestor (setores que administra) |

Gravações exigem `Content-Type: application/json`; o `PUT` envia o `atualizado_em` lido. Erros: `{ "erro": "...", "campos": { } }` com 400, 401, 403, 404, 409, 415 ou 429.

## Dados

Migrations em `packages/db/migrations`. Nada é apagado nos cadastros, só inativado. `historico` aceita apenas inclusão.

## Escala

`0002_escala.sql` cria `coberturas`, `feriados`, `indisponibilidades`, `escalas`, `escala_setores`, `alocacoes`, `excecoes` e `celulas`. `GET /api/escalas/:mes` devolve numa resposta tudo o que a grade e as regras usam. A gravação substitui os turnos de uma pessoa num dia; `celulas` guarda a versão de cada pessoa × dia, e quem grava sobre uma versão antiga recebe 409. Em rascunho o Worker recusa só dado inválido; erro de regra fica marcado e vai impedir a publicação (entrega 2.2).
