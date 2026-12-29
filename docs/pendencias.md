# Pendências e decisões em aberto

Atualizar a cada tarefa. Itens resolvidos saem daqui e vão para o `CHANGELOG.md` ou para a documentação.

## Regras a confirmar (marcadas como proposta na [especificação](especificacao-tecnica.md))

- **Trocas:** só entre pessoas da mesma função; toda troca passa pela gestão.
- **Férias:** 30 dias por período, 12 meses para gozar, períodos de 5 dias ou mais.
- **R11:** limite de férias simultâneas por setor; a proposta é avisar, não bloquear.
- **Modelo e API de trocas e férias:** tabelas e rotas propostas, a fechar no desenho de cada parte.

## Regras da escala

- Definir o limite de horas por dia de cada regime.

## Segurança

- Ajustar o [checklist de segurança](checklist/seguranca.md), que fala em dois perfis (são três, mais o leitor por link).
- Escolher o algoritmo de hash de senha adequado ao Workers e definir a recuperação de senha (ver [checklist](checklist/seguranca.md), item 10 e seção 3).
- Definir retenção e exclusão de dados de funcionário desligado (LGPD) e se toda troca exige aprovação da gestão.

## Produto

- Porte-alvo: 5 a 60 funcionários e até 8 setores.
- Nome e identidade visual definitivos: o protótipo usa identidade provisória, sem logo.

## Escala (entregas 2.2 a 2.4)

- **Confirmar as escolhas feitas sem consulta** nas specs [2.2b](superpowers/specs/2026-12-29-escala-2.2b-design.md), [2.3](superpowers/specs/2026-12-29-escala-2.3-design.md) e [2.4](superpowers/specs/2026-12-29-escala-2.4-design.md).
- Falta não aparece marcada em Minha escala: o turno só sai do calendário da pessoa.
- Célula ajustada não é marcada na grade (o histórico mostra); o remanejamento e a falta são marcados.
- O ajuste não confere o descanso com os turnos do mês seguinte, e os avisos dele são confirmados só na tela.
- Desfazer uma falta já coberta deixa as duas pessoas no turno.
- Não há como reabrir um mês fechado, e um setor publicado não volta para rascunho.
- Quem fecha o navegador sem fechar o editor segura o dia por até 3 minutos.
- A sugestão dá um turno por dia por pessoa e considera um setor por vez; conferir o resultado num mês real.
- `/api/publica/:token` não tem limite de taxa próprio (o token tem 256 bits); rever na borda com as demais regras.
- O link de leitura mostra nomes completos a quem o tiver; confirmar com a equipe antes de usar (LGPD).
- UX e performance: roteiro no Edge local com 27 itens (telas em 360, 390 e 1440 px, uso sem conexão, impressão). Não verificado: celular real, instalação do PWA, iOS, rede lenta, contraste, Lighthouse e Cloudflare.

## Escala (entrega 2.1)

- Promover aviso a erro, e tela para a tolerância de carga e o feriado como fim de semana.
- Cobertura: decidir se um turno D (07–19) conta como M e T.
- Grade sem virtualização de linhas e colunas; com 60 pessoas abre em ~200 ms no ambiente local.
- Não verificado: contraste, celular real, rede lenta, Lighthouse e `EXPLAIN` das consultas.

## Base (pendências da primeira parte)

- `GET /api/escalas/:mes` lê as pessoas e os vínculos da organização inteira e filtra no Worker; com o porte-alvo é pouco, rever se crescer.

- Medir o tempo de CPU do PBKDF2 no plano da Cloudflare antes do primeiro deploy.
- MFA para a gestão, Turnstile e regras de taxa na borda: antes da homologação.
- O bloqueio por IP com 5 erros pode atingir uma equipe inteira atrás da mesma rede; rever o limite por IP.
- Conferir em homologação o tempo da primeira violação de restrição do D1 (cerca de 40 s no ambiente local).
- Criar o banco (`wrangler d1 create qqerescala`) e gravar o `database_id` no `wrangler.jsonc`.
- Estáticos com nome versionado saem com `max-age=0`: ajustar o cache em `apps/web/public/_headers`.

## Próximos passos sugeridos (do menor para o maior esforço)

1. Usar a escala num mês real no ambiente local e revisar as escolhas das specs.
2. Confirmar as regras de trocas e férias.
3. Segurança antes da homologação (MFA, limite por IP) e o primeiro deploy.
4. Parte 3 da v1: pedidos de folga e indisponibilidade pelo funcionário.

## Checklists

- Confirmar as metas de performance (LCP, bundle, grade 60×31, p95 da API) na primeira medição real; hoje são propostas.
- Os checklists de UX e performance ainda não têm os itens marcados um a um.
- A pasta se chama `docs/checklist` (singular), igual ao qqerolimpiada; renomear para `docs/checklists` só se o padrão qqer mudar.
