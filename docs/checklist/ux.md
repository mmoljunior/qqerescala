# Checklist de UX: as 20 leis

> **Obrigatório em toda tela nova ou alterada**, no celular do funcionário e no painel da gestão (celular e PC). Marque o que se aplica e escreva `N/A: motivo` no que não se aplica. Uma lei que não passa só entra com justificativa na mensagem do commit e uma pendência em [pendencias.md](../pendencias.md).
>
> **Conferir é abrir a tela.** Ler o código não basta. Sem navegador na sessão, o item fica **"não verificado"** no commit e vira pendência.
>
> Base: [Laws of UX](https://lawsofux.com/), no modelo dos checklists do qqerolimpiada e do qqerponto, adaptadas à escala de funcionários. Telas de referência: [protótipo](../prototipo/). Identidade visual: provisória (veja o [CLAUDE.md](../../CLAUDE.md)); quando o manual de identidade existir, ele manda.

## Quem usa e em que situação

| Quem | Situação típica | O que isso exige |
| --- | --- | --- |
| **Funcionário** | No celular, entre turnos ou em pé, com pressa; quer saber "quando eu trabalho?" e pedir troca, folga ou férias | Próximo turno na primeira tela, pedido em poucos toques, nada de jargão |
| **Colega que recebe um pedido de troca** | Vê a notificação ou a lista, decide em segundos | O que muda para ele, com a verificação das regras já feita, e um aceite ou recusa claros |
| **Gestão (a gestora da escala)** | Celular e PC; no fim do mês monta a grade, corrige cobertura e aprova pedidos; medo de publicar com erro | Erros e avisos visíveis na própria célula, publicar com resumo e confirmação, fácil desfazer |

## A. Fazer a pessoa acertar de primeira

1. **Jakob: use o que a pessoa conhece.**
   - [ ] Calendário do mês em semanas (domingo ou segunda conforme o padrão do app, sempre o mesmo); barra inferior no celular e menu lateral no PC; "‹" volta no canto esquerdo.
   - [ ] Datas `dd/mm/aaaa`, horas `07:00`; o mês e o ano sempre à vista; título da tela num único `h1`.
2. **Modelo mental: fale a língua do hospital ou da empresa.**
   - [ ] Sem jargão: "Escala", "Plantão", "Folga", "Troca", "Férias"; nunca `alocacao`, `R5`, `org_id` ou `409` na tela.
   - [ ] Botão diz o que acontece ("Pedir troca", "Aprovar", "Publicar escala"), nunca "Enviar" ou "OK".
   - [ ] Mensagem de regra explica em frase ("Descanso menor que 11 horas entre os plantões"), com o nome da pessoa e o dia.
   - [ ] Concordância ("1 pendência", "2 pendências"); texto sem gênero presumido.
3. **Postel: aceite o que a pessoa digita.**
   - [ ] Matrícula aceita minúsculas, espaços e colagem (`as 482` vira `AS482`); o erro de login é o mesmo para matrícula inexistente e senha errada e diz como proceder.
   - [ ] Datas e intervalos de pedido aceitam o seletor do aparelho; o intervalo invertido é corrigido com aviso, não bloqueado.
4. **Tesler: o sistema carrega a complexidade.**
   - [ ] O sistema faz a verificação das regras R1 a R11 e mostra o resultado; ninguém confere à mão.
   - [ ] A sugestão de preenchimento e a cópia do mês anterior vêm prontas, como prévia que a gestão aceita ou descarta.
   - [ ] No pedido de troca, os colegas elegíveis já vêm filtrados pelas regras.
5. **Occam: a solução mais simples.**
   - [ ] A tela tem uma razão de existir; o funcionário chega ao próximo turno em 0 toques e a um pedido em até 3.

## B. Ver e entender depressa

6. **Proximidade.** [ ] Dia, turno e setor juntos; ações (pedir troca, aprovar) separadas do conteúdo.
7. **Região comum.** [ ] Setores e pendências em cartões com título; no máximo um nível de cartão dentro de cartão.
8. **Similaridade.** [ ] Mesma função, mesma aparência: turnos M, T, D e N sempre com a mesma cor **e a mesma letra**; folga e férias sempre iguais; erro, aviso e ok sempre com ícone ou palavra, nunca só cor.
9. **Prägnanz: forma simples.** [ ] Sem rolagem lateral em 360 px (exceto a grade mensal, que rola dentro da própria caixa, com a coluna de nomes fixa); ícone sempre com texto, exceto "‹" e fechar, com `aria-label`.
10. **Estética-usabilidade.** [ ] Tokens do design system; nenhum texto cortado; estado vazio tem frase e ação ("Nenhuma troca pendente").
11. **Von Restorff.** [ ] Um único destaque por tela: o botão principal em azul. O que exige decisão da gestão (pendências, erros) é a única outra coisa que chama atenção.
12. **Posição serial.** [ ] Ação principal embaixo no celular, ao alcance do polegar; no PC, no canto superior direito da página; nada importante só no meio da lista.

## C. Não sobrecarregar

13. **Carga cognitiva.** [ ] Uma tarefa por tela no celular (ver o dia, pedir troca, pedir folga); a grade mensal mostra só turno e marcas de problema, e o detalhe aparece ao tocar.
14. **Hick: menos escolhas.** [ ] No máximo 5 opções por seletor; pedido de folga com 4 tipos; filtros de setor recolhidos quando houver mais de 5.
15. **Miller.** [ ] Nada a lembrar de uma tela para outra: o pedido de troca já traz o dia e o turno; o contador de horas ("54h de 132h") fica visível ao montar a escala.
16. **Chunking.** [ ] Painel dividido em blocos com nome (cobertura, erros, pendências); o formulário de funcionário (regime, setores, fim de semana) em passos curtos.

## D. Responder e guiar

17. **Doherty: resposta em 400 ms.**
    - [ ] O toque responde na hora (marcar turno, aceitar troca); a validação local aparece sem esperar a rede.
    - [ ] Espera acima de 1 s mostra skeleton ou progresso; sem rede, a tela de consulta continua funcionando e a edição diz que precisa de conexão.
    - [ ] Conflito de edição (409) explica que outra pessoa alterou, mostra o que mudou e oferece recarregar sem perder o que foi digitado.
18. **Fitts: alvo grande e perto.**
    - [ ] Alvos de pelo menos 44 px; "Recusar" longe de "Aprovar"; nada pequeno junto de ação destrutiva.
    - [ ] Na grade do PC, a célula tem pelo menos 28 px de altura e dá para editar pelo teclado.
19. **Meta e Zeigarnik.** [ ] Cobertura do mês ("97%") e pendências sempre visíveis para a gestão; escala em rascunho mostra "Continuar" e quantas lacunas faltam.
20. **Pico-Fim.** [ ] Publicar mostra um resumo claro (quantos erros, avisos e lacunas) e confirma o que foi enviado; aprovar ou recusar um pedido avisa o funcionário com o resultado e o motivo.

## Acessibilidade mínima (vale para todas as leis)

- [ ] Contraste do texto ≥ 4,5:1, inclusive o cinza de folga e o bege de férias; nada informado só por cor (turno tem letra, erro tem ícone e palavra).
- [ ] Nenhum texto abaixo de 14 px; texto principal ≥ 16 px.
- [ ] `<button>` e `<a>` reais; campos com `<label>`; foco visível; `prefers-reduced-motion` respeitado.
- [ ] A grade mensal é uma tabela real, com `th` e `scope`, navegável por setas e Tab, e cada célula tem nome acessível ("Rita Gomes, 12 de janeiro, turno da manhã").
- [ ] Aviso, erro e sucesso em `role="status"` ou `role="alert"`.
- [ ] Sem emoji; sem logo nem nome de organização real na identidade provisória.
- [ ] Texto de observação orienta a não informar motivo de saúde.

## Como conferir

1. **Larguras:** 360 px, 390 px, tablet (768 px) e 1440 px; sem rolagem lateral fora da grade.
2. **Toque:** medir os alvos com `getBoundingClientRect()`.
3. **Estados:** vazio, carregando (Slow 4G), erro (API parada), **offline**, conflito (409) e sucesso.
4. **Volume:** grade com 60 funcionários e 31 dias; lista de pendências com 50 itens.
5. **Teclado:** Tab na ordem de leitura com foco visível, inclusive dentro da grade.
6. **Pessoa de verdade:** um funcionário acha o próprio próximo turno e faz um pedido de troca sem ajuda; uma gestora monta e publica uma escala de teste (critério de aceite da v1).

## Como registrar

Na mensagem do commit: `UX: leis 1–20 conferidas em 360/768/1440 px; N/A: <lei> (motivo); não verificado: <o quê>.`

Erro de UX que escapou e foi corrigido entra na tabela abaixo.

| O que aconteceu | Lei | O que pega |
| --- | --- | --- |
| _(nenhum registrado ainda)_ | | |

## Verificação em duas etapas (29/12/2026)

- Edge headless, com o Worker local: trocar a senha inicial, ativar, entrar com o código e com um código de reserva, errar o código e zerar outra pessoa.
- Ativação em 360, 390 e 1440 px, códigos de reserva e tela do código em 390 px: sem rolagem lateral e sem alvo abaixo de 44 px.
- Não verificado: celular real, leitura do QR code por um autenticador de verdade, iOS, contraste e leitor de tela.
- Login com o Turnstile (chaves de teste) em 360 px: o desafio carrega sob a CSP, sem rolagem lateral.
