# Parte 3: pedidos de folga e indisponibilidade

**Situação:** em stand by. Desenho feito em 29/12/2026; a implementação fica para depois, sem plano nem código. Antes de planejar, revisar as [escolhas a confirmar](#escolhas-a-confirmar) e conferir o desenho contra o código da época.

Parte da [especificação](../../especificacao-tecnica.md) (parte 3 do roadmap). O funcionário pede folga pelo app e a gestão responde. Hoje só a gestão lança indisponibilidades, e as regras já tratam as aprovadas (R2, erro) e as pendentes (R10, aviso).

## Decisões do usuário

| Tema | Decisão | Alternativa descartada |
| --- | --- | --- |
| Tipos que o funcionário pede | `folga` e `outro` (indisponibilidade). Afastamento e férias são lançados pela gestão nesta parte | Incluir afastamento; só folga |
| Dia de escala já publicada | O pedido é aceito e sinalizado; aprovar encerra o turno como exceção | Aprovar sem mexer na escala; recusar o envio |
| Prazo de pedidos | Entra, e avisa: fora do prazo o pedido é aceito e marcado | Bloquear; não ter prazo |
| Cancelamento | O próprio funcionário cancela só enquanto está pendente | Cancelar também o aprovado; não cancelar |
| Quem responde | Gestor de qualquer setor em que a pessoa tem vínculo, administrador e substituto por delegação; a primeira resposta vale | Sem o substituto; só o setor principal |

## Exceções da semana (ADR 001)

Um pedido para escala publicada é uma exceção: não apaga nada. A aprovação encerra os turnos do período a partir de hoje, cria a exceção e deixa a vaga aberta para cobrir na **Escala do dia**. Em rascunho, o turno continua na grade, marcado com R2, e barra a publicação.

## Dados (migration nova)

- `indisponibilidades` ganha: `pedido_pelo_app` (0 ou 1), `fora_do_prazo` (0 ou 1), `respondido_por`, `respondido_em`, `resposta` (texto curto, opcional).
- Cancelar usa o `ativo = 0` que já existe; o `CHECK` de `status` não muda.
- `excecoes` ganha `indisponibilidade_id`. O tipo gravado é `ajuste`, para não recriar a tabela.
- Prazo em `organizacoes.config`: `prazo_pedidos_dia` (1 a 28, ou nulo para sem prazo). O pedido está fora do prazo quando é feito depois desse dia do mês anterior ao de `data_ini`, no fuso da organização.

## Rotas

| Rota | Quem | Efeito |
| --- | --- | --- |
| `GET /api/meus-pedidos` | com sessão | Os próprios pedidos, mais recentes primeiro |
| `POST /api/meus-pedidos` | com sessão | Cria pendente. Autor vem da sessão; `tipo` só `folga` ou `outro`; período a partir de hoje |
| `POST /api/meus-pedidos/:id/cancelar` | autor | Só pendente |
| `GET /api/pedidos` | gestão e substituto | Pendentes de quem a pessoa enxerga, com o aviso de prazo e os turnos publicados atingidos |
| `POST /api/pedidos/:id/responder` | gestão e substituto | `{ status, resposta?, atualizado_em, confirmar }` |
| `GET` e `PUT /api/organizacao` | administrador | Parâmetros da organização |

- Se aprovar encerra turnos publicados e `confirmar` não veio, a resposta é 409 com a lista; o app mostra e pede confirmação, como na publicação.
- Ninguém responde o próprio pedido, exceto o administrador.
- Resposta concorrente: a segunda recebe 409.
- Mês fechado não muda; pedido inteiro em mês fechado não é aprovado.
- **Desfazer** a exceção no histórico reativa os turnos e devolve o pedido para pendente.
- Toda escrita grava no histórico, e cada rota faz no máximo 3 idas ao D1.
- As rotas novas entram em `rotas.test.ts` com o seu guarda.

## Telas

- **Meus pedidos** (celular): lista com a situação de cada um, botão principal **Pedir folga**, período de um dia ou intervalo, observação opcional com a orientação de não informar motivo de saúde. Avisa antes de enviar quando o dia já foi publicado ou o prazo passou.
- **Pedidos** (gestão): fila de pendentes, com pessoa, período, avisos e, quando houver, os turnos que a aprovação vai encerrar. O início mostra quantos aguardam resposta.
- **Organização** (administrador): dia limite dos pedidos.
- Não há notificação por e-mail nem push: a pessoa vê a resposta ao abrir o app.

## Privacidade

A observação é vista só pelo autor e pela gestão. Os colegas não veem pedidos; a escala só deixa de mostrar o turno.

## Testes

Funcionário só vê e cancela os próprios; tipo não permitido é recusado; prazo no limite e um dia depois; aprovar em publicado encerra e abre vaga; aprovar em rascunho gera R2; desfazer volta a pendente; substituto responde; ninguém responde o próprio; duas organizações e dois setores; contagem de idas ao D1.

## Escolhas a confirmar

- O gestor não responde o próprio pedido; o administrador pode, para não travar quando há um só.
- Desfazer a exceção devolve o pedido para pendente, em vez de deixá-lo aprovado.
- Uma resposta curta, opcional, acompanha a recusa ou a aprovação.
- O funcionário não pede datas passadas.
