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

## Escala (entrega 2.2a)

- Não há como ver nem desfazer um ajuste, e a célula ajustada não é marcada (entrega 2.3).
- O ajuste não confere o descanso com os turnos do mês seguinte.
- Os avisos de um ajuste são confirmados só na tela; o Worker não os exige.
- Quem fecha o navegador sem fechar o editor segura o dia por até 3 minutos.
- Um setor publicado não volta para rascunho.
- UX e performance: conferido no navegador local em 360, 768 e 1440 px, com 60 pessoas e no máximo 3 idas ao D1. Não verificado: celular real, rede lenta, contraste, Lighthouse e Cloudflare.

## Escala (entrega 2.1)

- Promover aviso a erro, e tela para a tolerância de carga e o feriado como fim de semana.
- Cobertura: decidir se um turno D (07–19) conta como M e T.
- Grade sem virtualização de linhas e colunas; com 60 pessoas abre em ~200 ms no ambiente local.
- Editor da célula no celular: conferir com a gestora se a grade basta ou se precisa da visão por dia antes da 2.3.
- Não verificado: contraste, celular real, rede lenta, Lighthouse e `EXPLAIN` das consultas.

## Base (pendências da primeira parte)

- `GET /api/escalas/:mes` lê as pessoas e os vínculos da organização inteira e filtra no Worker; com o porte-alvo é pouco, rever se crescer.

- Medir o tempo de CPU do PBKDF2 no plano da Cloudflare antes do primeiro deploy.
- MFA para a gestão, Turnstile e regras de taxa na borda: antes da homologação.
- O bloqueio por IP com 5 erros pode atingir uma equipe inteira atrás da mesma rede; rever o limite por IP.
- Conferir em homologação o tempo da primeira violação de restrição do D1 (cerca de 40 s no ambiente local).
- Criar o banco (`wrangler d1 create qqerescala`) e gravar o `database_id` no `wrangler.jsonc`.
- Estáticos com nome versionado saem com `max-age=0`: ajustar o cache em `apps/web/public/_headers`.
- PWA instalável e offline: entram com a tela Minha escala.

## Próximos passos sugeridos (do menor para o maior esforço)

1. Confirmar as regras de trocas e férias.
2. Plano e execução da entrega 2.2b (Minha escala, link de leitura e offline) do [desenho da escala](superpowers/specs/2026-12-28-escala-design.md).
3. Entrega 2.3 (falta, remanejamento e delegação).

## Checklists

- Confirmar as metas de performance (LCP, bundle, grade 60×31, p95 da API) na primeira medição real; hoje são propostas.
- Os checklists de UX e performance ainda não têm item marcado: não há código nem telas implementadas.
- A pasta se chama `docs/checklist` (singular), igual ao qqerolimpiada; renomear para `docs/checklists` só se o padrão qqer mudar.
