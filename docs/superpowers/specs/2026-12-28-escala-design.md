# Desenho da escala

Segunda das cinco partes da v1: regras, grade mensal, publicação, consulta, exceções e sugestão. Aprovado em 28/12/2026. Parte da [especificação](../../especificacao-tecnica.md), do [ADR 001](../../analises/adr-001-escala-sujeita-a-excecoes.md) e do que a [base](2026-12-28-base-design.md) já entrega.

## Decisões sobre as exceções

| Exceção | Como funciona |
| --- | --- |
| Remanejamento | Pessoa sem vínculo com o setor cobre um dia e turno, sem mudar o cadastro. Autoriza o gestor do setor que recebe, direto |
| Gestão temporária | Delegação com prazo, feita pelo titular ou pelo administrador. O substituto pode ser um funcionário comum e não repassa a delegação |
| Falta | Lançada pela gestão, sem motivo de saúde, inclusive em dia passado do mês aberto. Não conta como hora trabalhada |
| Troca e permuta | Troca no mesmo dia, permuta entre dias diferentes, no mesmo fluxo (telas e aceite na parte 4) |
| Ajuste | Qualquer outra mudança depois da publicação. Vale de hoje em diante |

A cobertura de uma falta também pode ser lançada em dia passado, porque o registro costuma vir depois do plantão.

## Dados

Abordagem escolhida: **alocações publicadas nunca são alteradas nem apagadas; uma exceção as encerra e cria as novas**. Foram descartadas uma cópia do mês na publicação (o porquê da mudança ficaria só no histórico) e a escala congelada com exceções calculadas por cima (todo cálculo teria de reaplicá-las).

Todas as tabelas têm `org_id`, `criado_em` e `atualizado_em`.

| Tabela | Campos principais |
| --- | --- |
| `escalas` | ano_mes (único na organização), fechada_em |
| `escala_setores` | escala_id, setor_id, status (`rascunho`/`publicada`), versao, publicada_em, token_leitura |
| `alocacoes` | escala_id, funcionario_id, data, turno_id, setor_id, origem, travada, excecao_id (que a criou), encerrada_por (exceção que a encerrou) |
| `excecoes` | escala_id, tipo (`troca`/`permuta`/`falta`/`remanejamento`/`ajuste`), autor_id, em_nome_de_id, observacao, cancelada_em, cancelada_por |
| `delegacoes` | titular_id, substituto_id, inicio, fim, revogada_em |
| `delegacao_setores` | delegacao_id, setor_id |
| `coberturas` | setor_id, turno_id, tipo_dia, funcao (opcional), minimo |
| `feriados` | data, nome |
| `indisponibilidades` | funcionario_id, tipo, data_ini, data_fim, status, obs |
| `celulas` | escala_id, funcionario_id, data: a versão de cada célula |
| `bloqueios` | funcionario_id, data, autor_id, expira_em: quem está com o dia aberto |

- A grade atual é `encerrada_por IS NULL`; a planejada é `excecao_id IS NULL`.
- Um índice único parcial impede duas alocações ativas da mesma pessoa no mesmo dia e turno.
- **Rascunho:** as alocações são editadas e apagadas livremente, sem exceções.
- **Publicada:** toda mudança cria uma exceção. Depois de fechado o mês, nada muda.
- **Desfazer:** a exceção é marcada como cancelada, as alocações que ela criou são encerradas por ela mesma e as anteriores voltam a ficar ativas (`encerrada_por` vazio), com registro no histórico. Se uma exceção posterior depender dela, a posterior é desfeita primeiro. Assim, o filtro da grade atual continua o mesmo.
- **Falta:** a alocação encerrada continua visível como falta, fora das horas e da cobertura.
- **Remanejamento:** só a alocação criada por ele é dispensada da R1.

## Regras

R1 a R10 em `packages/regras`, usadas pelo app e pelo Worker sobre a grade atual. A R11 entra com as férias (parte 5). A R5 vale entre dias diferentes; no mesmo dia vale o limite `max_dia_min` do regime.

Valores de partida: tolerância de carga (R8) em horas, configurável por organização; limite de fins de semana definido por pessoa; feriado não conta como fim de semana, salvo configuração.

Depois de publicada, um erro (R1 a R6) bloqueia a mudança e um aviso (R7 a R10) pede confirmação.

## Permissões

Nos próprios setores; o administrador, em todos.

| Ação | Gestor | Substituto no prazo | Funcionário |
| --- | --- | --- | --- |
| Montar, sugerir e publicar | sim | sim | não |
| Falta, ajuste e remanejamento (recebendo) | sim | sim | não |
| Delegar | sim | não | não |
| Consultar a escala publicada | sim | sim | a própria e a do setor |

Só o administrador fecha o mês. O acesso do substituto é calculado a cada requisição pelas datas da delegação, e cada ação fica no nome dele, com o titular em `em_nome_de_id`.

## Fluxos

- **Publicação por setor:** cada gestor publica o próprio setor, sem expor o rascunho dos outros.
- **Remanejamento:** o gestor abre a vaga e o app lista pessoas de outros setores que não violam R2 a R6, mostrando só nome, função, turno do dia e efeito na cobertura de origem. O gestor de origem vê o registro, e o app avisa se a origem ficar abaixo do mínimo.
- **Falta:** tocar no turno, marcar a falta e, se quiser, cobrir a vaga.
- **Concorrência:** exceção e alocações são gravadas juntas (`db.batch`). Se o dado mudou antes, o Worker responde 409 e o app mostra o valor atual.

## Telas

- **Grade mensal (PC):** pessoa × dia por setor, erros e avisos na célula, cobertura no rodapé. Falta e remanejamento têm letra ou ícone, não só cor.
- **Escala do dia (celular, gestão):** quem está em cada setor e turno, com falta e cobertura em poucos toques.
- **Minha escala (celular):** o mês, o próximo turno em destaque, offline.
- **Cadastros:** coberturas, feriados, indisponibilidades (lançadas pela gestão) e delegações.

## Testes

- Um teste por regra, R1 a R10.
- Desfazer exceção, permissão dentro e fora do prazo, gravação concorrente e isolamento entre setores e organizações.
- Grade com 60 pessoas e 31 dias, medindo o tempo de tela e da API.
- [Checklists de UX](../../checklist/ux.md) e [de performance](../../checklist/performance.md) conferidos no navegador, com o resultado no commit.

## Entregas

| # | Entrega | Pronta quando |
| --- | --- | --- |
| 2.1 | Regras, cadastros de apoio e grade em rascunho | o mês é montado à mão com validação |
| 2.2a | Aviso de dia em edição, publicação por setor e ajuste depois de publicada | a escala é publicada e corrigida |
| 2.2b | Link de leitura, Minha escala e PWA offline | a equipe consulta no celular |
| 2.3 | Falta, remanejamento, desfazer e delegação | as exceções da semana são registradas |
| 2.4 | Sugestão automática, cópia do mês, padrão 12x36, PDF e CSV | o mês é montado mais rápido |

Cada entrega tem plano próprio. A tabela `excecoes` já nasce na 2.1.

## Ajustes na entrega 2.2

Decididos em 29/12/2026.

- O ajuste saiu da 2.3 para a 2.2: sem ele, um setor publicado não poderia ser corrigido.
- Quem abre o dia de uma pessoa o reserva por 3 minutos, e uma segunda pessoa é avisada ao abrir, em vez de só ao salvar. A conferência de versão (409) continua.
- A 2.2 foi dividida em 2.2a e 2.2b, cada uma com plano próprio.

## Ajustes na entrega 2.1

- A tabela `celulas` entrou para a gravação concorrente na mesma célula virar 409.
- Em rascunho o Worker não recusa erro de regra; ele roda `validate` ao publicar (2.2).
- A tolerância de carga (R8) começa em 6 horas, em `organizacoes.config`, ainda sem tela.
- No plantão a meta é uma contagem de plantões, proporcional aos dias disponíveis.
- A cobertura (R9) casa o turno exato: um turno D não conta como M e T.
- Pessoa sem regime não passa por R3, R5, R7 nem R8.
- Promover aviso a erro por organização fica para depois.

## Situação em 29/12/2026

As entregas 2.1 a 2.4 estão implementadas. Os detalhes de cada uma estão nas specs da [2.2b](2026-12-29-escala-2.2b-design.md), [2.3](2026-12-29-escala-2.3-design.md) e [2.4](2026-12-29-escala-2.4-design.md).
