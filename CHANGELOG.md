# Changelog

Todas as mudanças relevantes do projeto. Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

**Versões:** `0.x.x` cobre o desenvolvimento até o primeiro deploy em homologação; a partir dele, `1.x.x`. Funcionalidade nova sobe o *minor*; fix, correção e ajuste sobem o *patch*.

Atualize este arquivo a cada tarefa concluída, na seção **Não lançado**; a cada deploy, ela vira uma versão (veja o fluxo no [CLAUDE.md](CLAUDE.md)).

## [Não lançado]

### Adicionado

- Cálculo do código do autenticador (TOTP), cifra do segredo e códigos de reserva.
- Login com código do autenticador para quem tem MFA ativo, com código de reserva de uso único.
- Ativação do MFA, obrigatória para administrador, gestor e substituto; o administrador zera o de outra pessoa, e há o comando zerar-mfa.
- Telas do código e da ativação da verificação em duas etapas, e a ação de zerar em Funcionários.
- Turnstile no login, ligado quando as chaves estão configuradas.
- Teste que exige guarda em toda rota e falha quando surge uma rota nova sem classificação.
- Conferência de segredos no commit e no build, e atualização semanal de dependências pelo Dependabot.
- Preencher o setor com prévia, resumo do mês por pessoa, impressão em PDF e download em CSV.
- API de preenchimento em lote e exportação da escala em CSV.
- Cópia do mês anterior, padrão 12x36 e sugestão automática em `packages/regras`.
- Escala do dia com falta e cobertura em poucos toques, histórico com desfazer, fechamento do mês e tela de gestão temporária.
- API de falta, cobertura de vaga com remanejamento, histórico com desfazer e fechamento do mês.
- Gestão temporária: delegação de setores com prazo, com a ação registrada em nome do titular.
- App instalável no celular (PWA), que abre sem conexão.
- Minha escala no início, com próximo turno e consulta sem conexão; link de leitura para a equipe.
- API de Minha escala e do link de leitura de um setor publicado.
- Ajuste da escala publicada, registrado como exceção.
- Publicação da escala por setor, com os erros barrando e os avisos pedindo confirmação.
- Aviso, ao abrir um dia da escala, de que outra pessoa está editando.
- Tela Escala com a grade mensal em rascunho, erros e avisos, e cadastros de coberturas, feriados e indisponibilidades.
- API de coberturas, feriados, indisponibilidades e da escala em rascunho.
- Regras R1 a R10 da escala em `packages/regras`, cada uma com teste.
- Monorepo e pacote `packages/regras` com validação de entrada, duração de turno e matrícula.
- API com login por matrícula e senha, sessão no D1, limite de tentativas e troca de senha.
- Cadastros de setores, turnos e regimes na API, com histórico e controle de concorrência.
- Cadastro de funcionários na API, com matrícula automática, senha inicial, vínculos e setores do gestor.
- Comando `npm run criar-admin` para o primeiro administrador.
- App em Angular com login, troca de senha e navegação por perfil.
- Telas de cadastro de funcionários, setores, turnos e regimes.

### Alterado

- Cada requisição faz no máximo 3 idas ao banco (antes até 10): leituras e gravação em lote, sem reler o que foi gravado.
- Depois de salvar um cadastro, o app atualiza a lista com a resposta, sem buscá-la de novo.
- O limite de erros por IP sobe de 5 para 50; o link de leitura, o login e o código ganham limite de pedidos por minuto.

### Corrigido
- Entrar num aparelho apaga a escala guardada de quem o usou antes.
- Quando outra pessoa grava o mesmo dia, o editor continua aberto com a escolha feita e mostra o que está gravado agora.
- Escala e cadastros mostram o esqueleto do conteúdo enquanto carregam; os cadastros não dizem mais "Nenhum registro" antes da resposta.
- Cadastrar uma pessoa não falha mais quando a matrícula sorteada já existe.
- No celular, o menu cabe em uma linha (os cadastros ficam no item "Cadastros") e a marca "principal" fica ao lado do setor.

### Documentação
- Desenhos das partes 3 (pedidos), 4 (trocas) e 5 (férias), em stand by para implementação futura.
- Pendências do deploy em homologação reunidas numa seção própria.
- Histórico varrido com o `gitleaks`; o segredo de teste da RFC 6238 fica ignorado no `.gitleaksignore`.
- Arquitetura, README (guia de homologação), checklist de segurança e pendências atualizados com a segurança pré-homologação.
- Desenho da segurança antes da homologação: MFA para a gestão, proteção do login e higiene do repositório.
- Plano de implementação da segurança antes da homologação, em 9 tarefas.
- Arquitetura, README, pendências e desenho da escala atualizados com as entregas 2.2b a 2.4.
- Desenhos e planos movidos para `docs/superpowers/`, e o padrão de spec e plano registrado no `CLAUDE.md`.
- `docs/arquitetura.md`, README e pendências atualizados com a entrega 2.2a.
- `docs/superpowers/plans/2026-12-29-escala-2.2a.md`: plano da entrega 2.2a (aviso de dia em edição, publicação por setor e ajuste), com o ajuste trazido para a 2.2.
- `docs/arquitetura.md`, desenho da escala, README e pendências atualizados com a entrega 2.1.
- `docs/superpowers/plans/2026-12-28-escala-2.1.md`: plano de implementação da entrega 2.1.
- `docs/superpowers/specs/2026-12-28-escala-design.md`: desenho da parte de escala, com publicação por setor e exceções registradas.
- Decidido: remanejamento para setor sem vínculo é uma exceção registrada, autorizada pelo gestor do setor que recebe.
- Decidido: gestão temporária por delegação com prazo.
- Decidido: falta lançada pela gestão, inclusive retroativa no mês aberto, sem contar como hora trabalhada.
- Decidido: troca é no mesmo dia e permuta entre dias diferentes, no mesmo fluxo.
- Especificação revisada com as decisões de 28/12/2026, o ADR 001 e as regras de trocas, férias e R11 (marcadas como proposta); diagramas refeitos em Mermaid, no próprio texto.
- `docs/arquitetura.md` criado; README, CLAUDE.md, checklist de segurança e pendências atualizados com a base.
- `docs/superpowers/plans/2026-12-28-base.md`: plano de implementação da base; `base.md` passa a citar o 429.
- A especificação técnica passou de `.docx` para Markdown (`docs/especificacao-tecnica.md`, diagramas em `docs/imagens/`), sem mudança de conteúdo.
- `docs/superpowers/specs/2026-12-28-base-design.md`: como a base se relaciona com o ADR 001.
- ADR 001: a escala mensal é um plano sujeito a exceções frequentes. Premissa citada no `CLAUDE.md`, pontos em aberto em `docs/pendencias.md`.
- `docs/superpowers/specs/2026-12-28-base-design.md`: desenho da primeira parte da v1 (monorepo, login, perfis e cadastros).
- Decisão: a base tem os perfis administrador, gestor de setor e funcionário; o leitor por link entra na parte de escala.
- Decisão: front em Angular 21 servido pelo mesmo Worker da API. `CLAUDE.md` e `README.md` atualizados.
- Decisão: a meta mensal do plantão 12x36 é um padrão do regime, com ajuste por funcionário.
- Decisão: a mesma pessoa pode atuar em dois setores no mesmo dia, desde que vinculada aos dois.
- Decisão: dois turnos no mesmo dia são permitidos; a R5 vale só entre dias diferentes e o regime passa a ter limite de horas por dia.
- Decisão: a v1 inclui tudo o que está no protótipo, com trocas e férias. `docs/pendencias.md` atualizado com a decisão e com lacunas entre especificação, protótipo e checklist.
- `docs/checklist/performance.md` e `docs/checklist/ux.md`: checklists de performance (metas, grade 60×31, API, D1, 31 pedidos) e de UX (20 leis) no modelo do qqerolimpiada e do qqerponto; `seguranca.md` ganhou Ataque, Verificar e Defesa nos itens 1.6, 1.10 e 1.12.
- `docs/checklist/seguranca.md`: checklist de segurança no modelo do qqercolecao (14 ataques, 20 boas práticas e riscos próprios do qqerescala), com status planejado, pois ainda não há código.
- Estrutura inicial do repositório: `README.md`, `CLAUDE.md` (convenções no padrão qqer) e `.gitignore`.
- Pasta `docs/` com a especificação técnica inicial (`especificacao-tecnica.docx`), a fonte do protótipo de telas (`prototipo/`, 15 telas, incluindo o controle de férias) e `pendencias.md`.
