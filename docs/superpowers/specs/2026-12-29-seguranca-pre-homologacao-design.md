# Segurança antes da homologação

MFA por autenticador, proteção do login contra robôs e abuso, e higiene do repositório e do build. Parte da [especificação](../../especificacao-tecnica.md), do [checklist de segurança](../../checklist/seguranca.md) e das [pendências](../../pendencias.md). Desenho aprovado em 29/12/2026. Os três blocos são independentes e entram em commits separados.

## Decisões

| Tema | Decisão | Alternativa descartada |
| --- | --- | --- |
| Quem é obrigado ao MFA | Administrador, gestor e funcionário substituindo por delegação; opcional para o funcionário | Só o administrador; opcional para todos |
| Login com MFA | Sessão pendente de 5 minutos, que só serve para informar o código | Reenviar matrícula, senha e código |
| Perda do celular | Códigos de reserva, zerar pelo administrador e comando local | Só um dos dois |
| Limite por IP | 50 erros em 15 minutos (a matrícula continua em 5) | Manter 5, que trava uma equipe na mesma rede |
| Robôs | Turnstile só no login, ligado quando há chaves | Turnstile em toda escrita |
| Falha na conferência do Turnstile | Recusa o login | Deixar passar, o que anula a proteção na falha |
| Limite de taxa | Limitador dos Workers, no `wrangler.jsonc` | Regras no painel, que dependem de domínio próprio |

## 1. MFA

### Dados (migration `0006_mfa.sql`)

- Tabela `mfa`: `funcionario_id` (chave), `org_id`, `segredo` (cifrado), `ativado_em` (nulo até confirmar), `ultimo_passo`, `codigos` (JSON com os hashes dos códigos de reserva), `criado_em`, `atualizado_em`.
- `sessoes.mfa_pendente INTEGER NOT NULL DEFAULT 0`.

### Regras

- TOTP (RFC 6238): SHA-1, 6 dígitos, passo de 30 s, aceita um passo para trás e um para a frente. Feito com Web Crypto, sem dependência no Worker.
- Um passo já aceito não vale de novo: a gravação é condicionada a `ultimo_passo` menor, inclusive entre pedidos simultâneos.
- O segredo é cifrado com AES-GCM e a chave `MFA_KEY` (`wrangler secret`; no ambiente local, `.dev.vars`). Sem a chave, as rotas de MFA falham; nada é gravado sem cifra.
- 8 códigos de reserva de uso único, mostrados só na ativação e guardados como SHA-256. Quem gastar todos pede ao administrador que zere o MFA.
- 5 códigos errados em 15 minutos bloqueiam a conferência (`tentativas_login`, chave `mfa:<id>`).
- Não há aparelho confiável: o código é pedido a cada login, e a sessão continua durando 30 dias.

### Rotas

| Rota | Quem chama | Efeito |
| --- | --- | --- |
| `POST /api/auth/login` | qualquer pessoa | Com MFA ativo, cria a sessão pendente e responde `{ "mfa": true }`; sem MFA, responde 204 como hoje |
| `POST /api/auth/mfa/verificar` | sessão pendente | Aceita código TOTP ou de reserva e troca a sessão pendente por uma nova, de 30 dias |
| `POST /api/auth/mfa/iniciar` | sessão sem MFA ativo, com a senha inicial já trocada | Gera o segredo e devolve a chave e o endereço `otpauth://` |
| `POST /api/auth/mfa/ativar` | idem | Confere o primeiro código, ativa, encerra as outras sessões e devolve os códigos de reserva |
| `POST /api/auth/mfa/desativar` | quem não é obrigado | Confere um código e apaga o MFA |
| `POST /api/funcionarios/:id/mfa/zerar` | administrador, sobre outra pessoa | Apaga o MFA e as sessões dela e grava no histórico |

`GET /api/auth/eu` passa a informar `mfa_pendente`, `mfa_ativo` e `ativar_mfa`. Ativação, desativação, uso de código de reserva e zerar gravam no histórico, sem segredo nem código.

`npm run zerar-mfa -- MATRICULA` zera pelo terminal, para o administrador único sem celular e sem códigos.

### Onde a autorização vale

- Uma sessão pendente só alcança `/auth/eu`, `/auth/logout` e `/auth/mfa/verificar`. Nas demais, 401.
- Administrador e gestor sem MFA ativo recebem 403 em toda rota com perfil, inclusive Minha escala. A troca da senha inicial vem antes.
- O funcionário substituto sem MFA recebe 403 só nas rotas de gestão (`requireManager`); Minha escala continua.
- A regra fica em `auth.ts`, junto de `trocar_senha`, sem repetição nas rotas.

### App

- Tela do código, depois do login.
- Tela de ativação, carregada sob demanda: QR code (dependência `qrcode-generator`, só nessa tela), chave para digitar, confirmação do código e lista dos códigos de reserva.
- O guard leva a essas telas, como já faz com a senha inicial.
- Em Funcionários, o administrador ganha a ação de zerar o MFA.

Como a regra vale em todo ambiente, o ambiente local também pede o autenticador ao administrador e ao gestor.

## 2. Login, robôs e limite de taxa

- `tentativas_login`: a chave do IP passa a ter limite próprio de 50; a da matrícula continua em 5.
- **Turnstile:** ligado quando `TURNSTILE_SECRET` existe (com `TURNSTILE_SITE_KEY` como variável pública). `GET /api/auth/configuracao` devolve a chave pública ou `null`. O login envia o token, e o Worker o valida na Cloudflare, com timeout de 5 s, antes de calcular o hash da senha. Token ausente ou recusado, ou serviço sem resposta: o login não acontece e a mensagem pede para tentar de novo.
- O script do Turnstile é carregado só na tela de login. A CSP (`_headers`) libera `https://challenges.cloudflare.com` em `script-src` e `frame-src`; é a única origem externa do app.
- **Limitador dos Workers,** por IP: 60 pedidos por minuto em `/api/publica/:token` e 30 por minuto no login e na conferência do código. Excedido, responde 429. A contagem é por datacenter e aproximada; o bloqueio exato continua no D1.

## 3. Higiene e verificação

- `.gitleaks.toml`, hook de pre-commit versionado e uma varredura do histórico inteiro. Instalar o `gitleaks`, se faltar, pede aval antes.
- Script que roda depois do `npm run build` e falha se a pasta publicada tiver `.map`, `.env` ou algo com formato de chave; o `npm run deploy` passa a chamá-lo.
- `.github/dependabot.yml`, semanal. A auditoria contra o registro público do npm fica documentada como passo antes do deploy: o registro configurado na máquina de desenvolvimento não atende o `npm audit`. Ela envia a lista de pacotes e versões ao npm e só é executada com aval.
- Teste único que percorre todas as rotas da gestão: 401 sem sessão, 403 para funcionário, 403 para gestor sem MFA. Rota nova fora da lista faz o teste falhar.
- Checklist de segurança atualizado para os três perfis e o link de leitura, marcando cada item só com evidência; o que depende do ambiente publicado fica "A verificar".
- `README.md` ganha o guia de homologação: segredos (`MFA_KEY` e Turnstile), migrations, "Always Use HTTPS" e conferências depois do deploy.

## Testes

- **MFA:** vetores da RFC 6238; sessão pendente recusada nas outras rotas; repetição de código; bloqueio; código de reserva usado duas vezes; obrigatoriedade para gestor e substituto; zerar encerra as sessões e não vale sobre si mesmo nem sobre outra organização.
- **Login:** 49 erros do mesmo IP não bloqueiam e o 50º bloqueia; Turnstile ausente, inválido e fora do ar; 429 do limitador.
- **Consultas:** as rotas novas entram em `apps/api/test/consultas.test.ts`, com no máximo 3 idas ao D1.

O Turnstile real, o limitador e o "Always Use HTTPS" só se confirmam no ambiente publicado.

## Fora do escopo

- O deploy.
- Retenção de dados de funcionário desligado (LGPD) e aprovação obrigatória de troca: decisões em aberto.
- Cache dos estáticos, que é pendência de performance.
