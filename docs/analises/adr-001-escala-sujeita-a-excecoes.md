# ADR 001: a escala mensal é um plano sujeito a exceções frequentes

- **Status:** aceito
- **Data:** 2026-12-28

## Contexto

A escala mensal não prevê os acontecimentos da semana, como trocas, permutas e faltas. Eles obrigam a remanejar funcionários entre setores. São exceções que podem acabar sendo frequentes.

## Decisão

Premissa básica do projeto: **exceção é parte do uso normal**. A escala publicada é o ponto de partida do mês, não o retrato final dele. Todo desenho de dados, regras, permissões e telas precisa responder como fica quando há troca, permuta, falta ou remanejamento.

## Consequências

- Alterar a escala depois de publicada é um fluxo principal: precisa ser rápido, inclusive no celular.
- O que foi planejado e o que de fato aconteceu precisam ser distinguíveis, com autor, data e valor anterior.
- Cobertura e regras são recalculadas a cada alteração, e não só na publicação.
- Cada parte da v1 (base, escala, pedidos, trocas e férias) deve dizer no seu desenho como trata as exceções.

## Pontos da especificação que esta premissa afeta (a decidir)

- **Remanejamento × R1:** a regra só permite alocar em setor vinculado à pessoa.
- **Permissão:** o gestor só edita os próprios setores, e um remanejamento envolve dois.
- **Falta:** não existe na especificação nem no protótipo.
- **Registro retroativo:** pela especificação, ajustes após a publicação valem só de hoje em diante, o que impede lançar uma falta de ontem.
- **Permuta × troca:** definir se são a mesma coisa.
