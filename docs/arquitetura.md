# Arquitetura

Um Worker da Cloudflare atende `/api/*` (Hono, em `apps/api`) e serve o PWA (Angular, em `apps/web`) como estático. Os dados ficam num banco D1. `packages/regras` é usado pelos dois lados.

## Autenticação

Matrícula e senha (PBKDF2, 100 mil iterações). A sessão é uma linha em `sessoes`; o cookie `sessao` (`HttpOnly`, `Secure`, `SameSite=Strict`, 30 dias) leva o código e o banco guarda o hash. Cinco erros em 15 minutos, por matrícula ou IP, bloqueiam por 15 minutos.

## Autorização

O Worker tira `org_id` e perfil da sessão. Perfis: `admin` (tudo), `gestor` (lê os cadastros; das pessoas, só as dos setores que administra) e `funcionario` (sem acesso aos cadastros). Com senha por trocar, só as rotas de `auth` respondem.

## API

| Rota | Métodos | Quem |
| --- | --- | --- |
| `/api/auth/login` | POST | aberto |
| `/api/auth/logout`, `/api/auth/senha` | POST | com sessão |
| `/api/auth/eu` | GET | com sessão |
| `/api/setores`, `/api/turnos`, `/api/regimes` | GET; POST e PUT `/:id` | admin grava, gestor lê |
| `/api/funcionarios` | GET, GET `/:id`; POST, PUT `/:id`, POST `/:id/senha` | admin grava, gestor lê |

Gravações exigem `Content-Type: application/json`; o `PUT` envia o `atualizado_em` lido. Erros: `{ "erro": "...", "campos": { } }` com 400, 401, 403, 404, 409, 415 ou 429.

## Dados

Migrations em `packages/db/migrations`. Nada é apagado nos cadastros, só inativado. `historico` aceita apenas inclusão.
