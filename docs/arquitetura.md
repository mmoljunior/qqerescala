# Arquitetura

Um Worker da Cloudflare atende `/api/*` (Hono, em `apps/api`) e serve o PWA (Angular, em `apps/web`) como estático. Os dados ficam num banco D1. `packages/regras` é usado pelos dois lados: validação de entrada e, na escala, a função `validate` (R1 a R10), que roda no app a cada alteração e no Worker ao publicar e ao ajustar.

## Autenticação

Matrícula e senha (PBKDF2, 100 mil iterações). A sessão é uma linha em `sessoes`; o cookie `sessao` (`HttpOnly`, `Secure`, `SameSite=Strict`, 30 dias) leva o código e o banco guarda o hash. Cinco erros em 15 minutos por matrícula, ou 50 pelo mesmo IP, bloqueiam por 15 minutos.

- **Verificação em duas etapas:** TOTP de 6 dígitos (`apps/api/src/totp.ts`, só Web Crypto). Com MFA ativo, o login cria uma sessão pendente de 5 minutos, que só alcança `/auth/eu`, `/auth/logout` e `/auth/mfa/verificar`; o código certo a troca por uma sessão de 30 dias. O segredo fica cifrado com AES-GCM (`MFA_KEY`), um passo aceito não vale de novo e há 8 códigos de reserva de uso único, guardados como hash. Cinco códigos errados bloqueiam por 15 minutos.
- **Obrigatoriedade:** administrador, gestor e funcionário substituindo. Os guardas de `auth.ts` respondem 403 até a ativação; o substituto perde só as telas de gestão.
- **Turnstile:** ligado quando há `TURNSTILE_SECRET`. O Worker confere o token antes de consultar o banco; sem resposta em 5 s, o login é recusado.
- **Limite de taxa:** limitador dos Workers, por IP e por datacenter: 30 pedidos por minuto no login e no código, 60 no link de leitura.

## Consultas ao banco

Cada requisição faz no máximo 3 idas ao D1: a sessão, um `batch` de leituras e um `batch` de gravação (o código errado gasta a terceira no bloqueio; o cadastro de pessoa faz uma a mais, para achar a matrícula livre). `POST` e `PUT` devolvem o registro sem relê-lo, e o conflito (409) da escala devolve a célula atual. `apps/api/test/consultas.test.ts` conta as idas.

## Autorização

O Worker tira `org_id` e perfil da sessão. Quem recebeu uma delegação que vale hoje (`substitui` em `/auth/eu`) usa as rotas de escala só nos setores delegados. Perfis: `admin` (tudo), `gestor` (lê os cadastros; das pessoas, só as dos setores que administra, ou as alocadas neles no mês; lança indisponibilidades e monta a escala desses setores) e `funcionario` (sem acesso aos cadastros). Com senha por trocar, ou sem o MFA obrigatório, só as rotas de `auth` respondem. `apps/api/test/rotas.test.ts` exige que toda rota esteja classificada com o seu guarda.

## API

| Rota | Métodos | Quem |
| --- | --- | --- |
| `/api/auth/login` | POST `{ matricula, senha, turnstile? }`: 204, ou 200 `{ mfa: true }` | aberto |
| `/api/auth/configuracao` | GET: `{ turnstile }` (chave pública ou `null`) | aberto |
| `/api/auth/mfa/verificar` | POST `{ codigo }` | sessão pendente |
| `/api/auth/mfa/iniciar`, `/api/auth/mfa/ativar` | POST | com sessão, senha já trocada |
| `/api/auth/mfa/desativar` | POST `{ codigo }` | quem não é obrigado |
| `/api/funcionarios/:id/mfa/zerar` | POST | admin, sobre outra pessoa |
| `/api/auth/logout`, `/api/auth/senha` | POST | com sessão |
| `/api/auth/eu` | GET | com sessão |
| `/api/setores`, `/api/turnos`, `/api/regimes` | GET; POST e PUT `/:id` | admin grava, gestor lê |
| `/api/funcionarios` | GET, GET `/:id`; POST, PUT `/:id`, POST `/:id/senha` | admin grava, gestor lê |
| `/api/coberturas`, `/api/feriados` | GET; POST e PUT `/:id` | admin grava, gestor lê |
| `/api/indisponibilidades` | GET; POST e PUT `/:id` | admin e gestor (própria equipe) |
| `/api/escalas` | POST `{ ano_mes }`; GET `/:mes` | admin e gestor |
| `/api/escalas/:mes/celula` | PUT | admin e gestor (setores que administra) |
| `/api/escalas/:mes/bloqueio` | POST `{ funcionario_id, data, soltar? }` | admin e gestor |
| `/api/escalas/:mes/publicar` | POST `{ setor_id, confirmar_avisos }` | admin e gestor (setores que administra) |
| `/api/escalas/:mes/link` | POST `{ setor_id, revogar? }` | gestão do setor |
| `/api/escalas/:mes/falta` | POST `{ funcionario_id, data, turno_id }` | gestão do setor |
| `/api/escalas/:mes/candidatos` | GET `?data&turno_id&setor_id` | gestão do setor |
| `/api/escalas/:mes/cobrir` | POST `{ funcionario_id, data, turno_id, setor_id }` | gestão do setor que recebe |
| `/api/escalas/:mes/excecoes` | GET; POST `/:id/desfazer` | gestão dos setores envolvidos |
| `/api/escalas/:mes/lote` | POST `{ setor_id, origem, itens }` | gestão do setor, só em rascunho |
| `/api/escalas/:mes/exportar.csv` | GET `?setor` | gestão |
| `/api/escalas/:mes/fechar` | POST | admin |
| `/api/delegacoes` | GET; POST; POST `/:id/revogar` | admin e gestor |
| `/api/minha-escala` | GET `?mes` | com sessão |
| `/api/publica/:token` | GET | anônimo, só leitura |

Gravações exigem `Content-Type: application/json`; o `PUT` envia o `atualizado_em` lido. Erros: `{ "erro": "...", "campos": { } }` com 400, 401, 403, 404, 409, 415, 422, 423 ou 429.

## Dados

Migrations em `packages/db/migrations`. Nada é apagado nos cadastros, só inativado. `historico` aceita apenas inclusão. `0006_mfa.sql` cria a tabela `mfa` (apagada ao desativar ou zerar) e a coluna `sessoes.mfa_pendente`.

## Escala

`0002_escala.sql` cria `coberturas`, `feriados`, `indisponibilidades`, `escalas`, `escala_setores`, `alocacoes`, `excecoes` e `celulas`. `GET /api/escalas/:mes` devolve numa resposta tudo o que a grade e as regras usam. A gravação substitui os turnos de uma pessoa num dia; `celulas` guarda a versão de cada pessoa × dia, e quem grava sobre uma versão antiga recebe 409. Em rascunho o Worker recusa só dado inválido; erro de regra fica marcado e impede a publicação.

- **Dia em edição:** ao abrir o editor, o app pede o `bloqueio` (tabela `bloqueios`, migration `0003`). Quem chega depois recebe 423 com o nome de quem está editando, e a gravação também responde 423. A reserva vence em 3 minutos e é liberada ao salvar ou fechar. Não há consulta periódica.
- **Publicação:** por setor. O Worker valida com `sectorViolations`: erro responde 422, aviso sem `confirmar_avisos` responde 409. `GET /:mes` devolve `setores_publicados`.
- **Ajuste:** em setor publicado, a gravação não apaga. A exceção `ajuste` encerra a alocação (`encerrada_por`) e cria a nova (`excecao_id`). Só vale de hoje em diante, no fuso da organização; erro novo de R1 a R6 responde 400. Os avisos que a mudança cria são confirmados na tela.
- **Falta, cobertura e desfazer:** `excecoes.ts` lê o mês inteiro num `batch` e grava com a resposta atualizada no outro. A falta encerra a alocação; cobrir cria uma nova (`remanejamento` se não há vínculo) e encerra a de origem no mesmo turno; desfazer encerra o que a exceção criou e reativa o que ela encerrou, e é recusado se uma mudança posterior usa o mesmo lugar. Mês fechado não muda.
- **Gestão temporária:** `0005_delegacoes.sql`. O acesso é calculado junto da sessão, pelas datas no fuso da organização, e só vale enquanto o titular gere o setor. As exceções guardam `em_nome_de_id`.
- **Preenchimento:** `copyPrevious`, `applyPattern` e `suggest` (`packages/regras/src/preenchimento.ts`) rodam no app; `POST /lote` revalida e grava numa instrução, tudo ou nada.

## Consulta e uso sem conexão

`/api/minha-escala` devolve só setores publicados. O link de leitura guarda no banco apenas o hash do token (`escala_setores.token_leitura`) e para de abrir 31 dias depois do fim do mês. No build, `apps/web/scripts/gerar-sw.mjs` gera o `sw.js` com os arquivos publicados; `/api` não passa pelo cache do service worker. O app guarda no aparelho quem entrou e os turnos do mês da própria pessoa, e apaga ao entrar, ao sair e quando a sessão vence.
