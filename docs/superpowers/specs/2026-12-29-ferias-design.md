# Parte 5: férias

**Situação:** em stand by. Desenho feito em 29/12/2026; a implementação fica para depois, sem plano nem código. Antes de planejar, revisar as [escolhas a confirmar](#escolhas-a-confirmar) e conferir o desenho contra o código da época.

Parte da [especificação](../../especificacao-tecnica.md#férias) (parte 5 do roadmap): o plano anual da equipe está no app. **Depende da [parte 3](2026-12-29-pedidos-design.md),** de onde vêm o pedido, a resposta da gestão e o efeito na escala publicada.

Os números são parâmetros da organização. O app não se declara conforme a CLT nem a estatuto algum.

## Decisões do usuário

| Tema | Decisão | Alternativa descartada |
| --- | --- | --- |
| Regras | 30 dias por período de 12 meses, 12 meses para gozar, parcelas de 5 dias ou mais; editáveis pelo administrador | Outros números |
| Limite do setor (R11) | Avisa, e a gestão decide | Bloquear o pedido |
| Saldo | Períodos calculados pela data de admissão, mais um ajuste inicial com os dias já gozados | Cadastrar períodos à mão; não controlar saldo |

## Saldo

Uma função pura em `packages/regras` recebe a admissão, o ajuste inicial, as férias aprovadas e os parâmetros, e devolve os períodos com direito, usado, saldo e prazo. Os dias são consumidos do período mais antigo para o mais novo. Não há tabela de períodos.

- O funcionário só programa dias de período já completo.
- Saldo vencido não some: aparece destacado para a gestão.
- Sem data de admissão, a pessoa não tem saldo e não pede férias; a gestão ainda pode lançá-las.

## Dados (migration nova)

- `funcionarios`: `admitido_em` e `ferias_gozadas_antes` (dias; padrão 0).
- `setores`: `max_ferias_simultaneas` (nulo para sem limite).
- `organizacoes.config`: `ferias_dias`, `ferias_prazo_meses`, `ferias_parcela_min`.
- As férias continuam em `indisponibilidades`, com `tipo = 'ferias'`.

## Regras e fluxo

- Conferido no pedido e na aprovação: saldo, parcela mínima e período completo (bloqueiam); prazo de gozo e limite do setor (avisam).
- **R11** entra em `validate`, como aviso, contando as férias aprovadas por setor principal em cada dia.
- O app sugere o próximo intervalo sem estouro do limite.
- O funcionário pede em **Meus pedidos** e cancela enquanto está pendente; a gestão aprova, recusa ou lança direto.
- Aprovadas, valem como indisponibilidade (R2) e abatem a meta do mês, como hoje.

## Exceções da semana (ADR 001)

Aprovar férias sobre escala publicada encerra os turnos como na parte 3, com a mesma confirmação e o mesmo desfazer. Encurtar ou remarcar férias aprovadas é ação da gestão e fica no histórico; os turnos encerrados não voltam sozinhos.

## Rotas

| Rota | Quem | Efeito |
| --- | --- | --- |
| `GET /api/ferias/saldo` | com sessão | Os próprios períodos e o saldo |
| `POST /api/meus-pedidos` | com sessão | Passa a aceitar `tipo = 'ferias'` |
| `GET /api/ferias/plano?ano=` | gestão | Aprovadas, pedidas, saldos e prazos por setor |

Admissão, ajuste, limite do setor e parâmetros entram nas rotas de cadastro e em `/api/organizacao`. No máximo 3 idas ao D1 por requisição.

## Telas

- **Minhas férias** (celular): saldo por período, prazo para gozar e **Programar férias**, com o aviso de conflito e a sugestão.
- **Plano de férias** (PC): linha do tempo do ano por setor, aprovadas e pedidas, e a lista de quem vence nos próximos 90 dias.
- Cadastros: admissão e ajuste em Funcionários; limite em Setores.

## Privacidade

O colega vê apenas "de férias" na escala, sem período aquisitivo, saldo nem observação.

## Testes

Cálculo dos períodos (admissão em 29/02, ajuste maior que um período, pessoa com menos de um ano); consumo do mais antigo; parcela mínima; R11 no limite e acima; aprovar em publicado; funcionário não vê saldo alheio; contagem de idas ao D1.

## Escolhas a confirmar

- A parcela pode ser menor que o mínimo quando é todo o saldo que resta.
- Afastamento não suspende nem prorroga o período aquisitivo.
- Não há venda de dias (abono) nem limite de número de parcelas.
- Mudar um parâmetro recalcula também os períodos antigos.
- O limite do setor conta só o setor principal de cada pessoa.
