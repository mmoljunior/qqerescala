# Parte 4: trocas, permutas e repasses

**Situação:** em stand by. Desenho feito em 29/12/2026; a implementação fica para depois, sem plano nem código. Antes de planejar, revisar as [escolhas a confirmar](#escolhas-a-confirmar) e conferir o desenho contra o código da época.

Parte da [especificação](../../especificacao-tecnica.md#trocas) (parte 4 do roadmap): uma troca vai do pedido à escala atualizada. Usa a tela e o parâmetro de organização da [parte 3](2026-12-29-pedidos-design.md), mas não depende dos pedidos de folga.

## Decisões do usuário

| Tema | Decisão | Alternativa descartada |
| --- | --- | --- |
| Quem pode trocar | Pessoas da mesma função | Funções diferentes com aviso |
| Aprovação | O colega aceita e a gestão sempre aprova | Valer sem gestão quando não há aviso |
| Repasse | Passar um turno sem receber outro é permitido, com as mesmas regras; a meta de horas avisa, não bloqueia | Só troca e permuta |

## Os três casos

| Caso | O que muda |
| --- | --- |
| Troca | Os dois turnos são no mesmo dia, e cada um assume o do outro |
| Permuta | Os turnos são em dias diferentes |
| Repasse | O colega assume o turno, e nada volta |

## Compatibilidade

Uma proposta só é aceita quando: os dois têm a mesma função; o setor de cada turno está entre os vínculos de quem vai assumi-lo; nenhum erro novo de R1 a R6 aparece para nenhum dos dois; os turnos são de setores publicados, de hoje em diante e de um mês não fechado. A meta de horas (R8) e os demais avisos são mostrados ao colega e à gestão. A conferência é feita no pedido, no aceite e de novo na aprovação, pelas regras de `packages/regras`.

## Fluxo e situações

`aguarda_colega` → `aguarda_gestao` → `aprovada`, com saídas para `recusada` (colega ou gestão) e `cancelada` (quem pediu, antes da aprovação). Um pedido cujo dia passou aparece como vencido e não pode mais ser respondido. Se a escala mudou no meio do caminho, o aceite ou a aprovação responde 409 e explica.

## Exceções da semana (ADR 001)

A aprovação grava num `batch` só: a exceção, o encerramento das alocações antigas, as novas, a versão das células e a situação do pedido. O que foi planejado continua visível, e **Desfazer** no histórico vale como nas demais exceções. Falta ou remanejamento sobre um turno com troca aberta invalida a troca.

## Dados (migration nova)

- `trocas`: id, org_id, escala_id, tipo (`troca`, `permuta`, `repasse`), solicitante_id, colega_id, data, turno e setor de quem pede, os mesmos do colega (nulos no repasse), motivo, situação, quem decidiu e quando, criado_em, atualizado_em.
- `excecoes` ganha `troca_id`. O tipo gravado é `troca` ou `permuta`; o repasse grava `troca`, e o tipo verdadeiro fica em `trocas`.
- Só um pedido aberto por alocação.

## Rotas

| Rota | Quem | Efeito |
| --- | --- | --- |
| `GET /api/trocas` | com sessão | As minhas, as que esperam meu aceite e, para a gestão, a fila de aprovação |
| `GET /api/trocas/colegas` | dono do turno | Colegas compatíveis e, para os demais, o motivo |
| `POST /api/trocas` | dono do turno | Cria o pedido |
| `POST /api/trocas/:id/aceitar` e `/recusar` | colega indicado | Responde |
| `POST /api/trocas/:id/cancelar` | quem pediu | Cancela |
| `POST /api/trocas/:id/decidir` | gestão | `{ aprovar, atualizado_em }` |

Aprova quem gere **todos** os setores envolvidos, ou o administrador, e nunca uma troca da qual participa (o administrador pode). Cada rota faz no máximo 3 idas ao D1 e entra em `rotas.test.ts`.

## Telas

- Em **Minha escala**, cada turno futuro publicado ganha **Pedir troca**: escolher o caso, o turno e o colega, com a lista de compatíveis.
- **Trocas** (celular): o que espera o meu aceite em primeiro lugar, depois os meus pedidos com a situação.
- Fila de aprovação da gestão, com as regras e a cobertura antes e depois.
- Sem notificação por e-mail ou push.

## Privacidade

Quem pede vê só nome e turno dos colegas dos próprios setores, como hoje. O motivo de uma incompatibilidade não revela o tipo de afastamento: diz apenas "indisponível no dia". O motivo do pedido é opcional, orienta a não informar saúde e é visto pelos dois e pela gestão.

## Testes

Os três casos aprovados de ponta a ponta; função diferente, setor sem vínculo, descanso e sobreposição recusados; só o colega aceita; gestão de um só dos setores não aprova; escala alterada entre o aceite e a aprovação; desfazer; duas organizações; contagem de idas ao D1.

## Escolhas a confirmar

- A meta de horas é aviso em todos os casos. A especificação punha "continuar na meta" como condição de compatibilidade.
- A permuta vale só dentro do mesmo mês.
- Aprovar exige gerir todos os setores envolvidos; com gestores diferentes, sobra o administrador.
- Não há pedido aberto a "quem quiser assumir": sempre há um colega indicado.
