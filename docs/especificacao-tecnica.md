# qqerescala: especificação técnica inicial

Dec 14, 2026 · @Manoel Marcondes

## Visão geral

O qqerescala monta a escala mensal de uma equipe, dia a dia, distribuindo os funcionários pelos setores conforme carga horária, fins de semana e regras de descanso. Segue o padrão qqer: pequeno, direto ao ponto e sem firulas.

**Problema.** Hoje a escala vive em planilha: cada mudança exige conferir à mão quem está de folga, quem já fechou a carga do mês e se algum setor ficou descoberto.

**Solução.** Uma grade mensal (funcionário × dia) que valida cada alocação na hora, mostra a cobertura por setor e pode sugerir o preenchimento inicial.

**Público-alvo (premissa a confirmar).** Equipes de 5 a 60 funcionários em até 8 setores: unidades de saúde, comércio, serviços e condomínios.

### Princípios

- **Manual primeiro, automático como ajuda.** O gestor sempre tem a última palavra; a sugestão automática só preenche e o gestor ajusta.
- **Regras configuráveis, não legislação embutida.** O sistema não se declara conforme CLT nem estatuto; cada organização define seus limites (descanso mínimo, dias seguidos, etc.).
- **Valida ao digitar.** Conflito aparece na célula, no momento da alocação, e não depois de fechar o mês.
- **Mobile e offline para consulta.** PWA instalável, no padrão qqer; o funcionário abre a própria escala no celular sem conexão.
- **Pronto para várias organizações, rodando com uma.** Todo registro leva `org_id` desde a v1.
- **Infra 100% Cloudflare**, para manter o custo baixo no início.

## Escopo da v1 e perfis de acesso

A v1 entrega o ciclo completo de uma escala mensal: cadastrar, montar, validar, publicar e consultar. Trocas com aprovação, notificações e otimização avançada ficam para depois. O qqerescala é independente: não tem integração, explícita ou implícita, com outros apps do grupo qqer, e tem banco, login e deploy próprios.

| Dentro da v1 | Fora da v1 (v2 em diante) |
| --- | --- |
| Cadastro de setores, turnos e funcionários | Troca de plantão entre funcionários com aprovação |
| Vínculo funcionário × setor e carga horária | Notificação push e lembretes |
| Indisponibilidades (férias, folga pedida, afastamento) | Banco de horas e apuração |
| Grade mensal com validação em tempo real | Folha de pagamento e cálculo de adicionais |
| Cobertura mínima por setor, turno e dia | Solver de otimização (programação por restrições) |
| Sugestão automática simples (preenchimento inicial) | Interface multiorganização (dados já preparados) |
| Publicação da escala e versão somente leitura | Integração com sistemas externos de RH |
| Consulta do funcionário (PWA, offline) | Modelos de escala reaproveitáveis entre unidades |
| Exportação em PDF e CSV, histórico de alterações |  |

### Perfis

| Perfil | O que faz |
| --- | --- |
| Administrador | Configura organização, setores, turnos e regras; cadastra funcionários e gestores; publica e reabre escalas |
| Gestor de setor | Monta e edita a escala dos setores sob sua responsabilidade; aprova indisponibilidades; não altera regras da organização |
| Funcionário | Consulta a própria escala e a do setor (publicada); registra pedido de folga ou indisponibilidade |
| Leitor por link | Abre a escala publicada, somente leitura, por link com token revogável (para colar no grupo da equipe) |

O acesso segue o padrão qqer: login por matrícula (iniciais do nome + 3 dígitos, ex.: MJ482) e senha. O MFA por autenticador é opcional na escala, pois não há registro de ponto a proteger.

## Conceitos do domínio

A escala é um conjunto de alocações: cada uma diz que um funcionário cumpre um turno, em um setor, em um dia. Tudo o mais (regimes, vínculos, indisponibilidades, cobertura) existe para validar essas alocações.

| Conceito | Definição |
| --- | --- |
| Organização | Cliente do sistema. Na v1 há uma só, mas todo registro carrega `org_id`. |
| Setor | Unidade onde se trabalha (ex.: Cirurgia, Ambulatório, Balcão). Tem cobertura mínima por turno e tipo de dia. |
| Turno | Faixa de horário com código curto, início, fim e cor (ex.: M 07–13, T 13–19, D 07–19, N 19–07). Pode cruzar a meia-noite. |
| Regime | Perfil de carga horária que o funcionário cumpre (4h, 6h, 8h, plantão 12x36 etc.). Define turnos permitidos, meta mensal e descanso mínimo. |
| Funcionário | Pessoa escalável, com matrícula, função (ex.: enfermeiro, técnico), regime e a flag de fins de semana. |
| Vínculo | Liga o funcionário a um setor, como principal ou de apoio. Só é possível alocar em setor vinculado. |
| Indisponibilidade | Período em que o funcionário não pode ser alocado: férias, folga pedida, afastamento, outro. |
| Cobertura | Quantidade mínima de pessoas, opcionalmente por função, que um setor exige em cada turno e tipo de dia. |
| Escala | Um mês de uma organização, com status: rascunho, publicada ou fechada. |
| Alocação | Funcionário + dia + turno + setor dentro de uma escala. Um dia sem alocação é folga. |

### Regimes de carga horária

Há dois tipos de regime. **Jornada** tem horas por dia e meta mensal calculada: dias úteis do mês (descontados os feriados cadastrados) × horas por dia. **Plantão** tem meta fixa de plantões por mês e intervalo mínimo entre eles. Os valores abaixo são exemplos editáveis, não regras do sistema.

| Regime (exemplo) | Tipo | Turno típico | Meta mensal | Descanso mínimo entre turnos | Fim de semana |
| --- | --- | --- | --- | --- | --- |
| 4h | Jornada | M ou T (4h) | dias úteis × 4h | 11h | Não |
| 6h | Jornada | M ou T (6h) | dias úteis × 6h | 11h | Conforme flag |
| 8h | Jornada | Dia (8h) | dias úteis × 8h | 11h | Conforme flag |
| Plantão 12x36 | Plantão | D ou N (12h) | nº de plantões informado | 36h | Sim |

A flag **trabalha fins de semana** vale para o funcionário, não para o regime: duas pessoas no mesmo regime podem divergir. Valores possíveis: não, sim, ou alternado (no máximo N fins de semana por mês, configurável).

## Modelo de dados

Banco único D1 (SQLite) na v1. Ids em texto (ULID), datas em `YYYY-MM-DD`, horários em `HH:MM`, e `org_id` em todas as tabelas. Campos de auditoria (`criado_em`, `atualizado_em`) existem em todas e não estão listados.

| Tabela | Campos principais | Observações |
| --- | --- | --- |
| `organizacoes` | id, nome, fuso, config (JSON com limites padrão) | Uma linha na v1 |
| `funcionarios` | id, org_id, matricula (única), nome, funcao, regime_id, fim_de_semana (`nao`/`sim`/`alternado`), max_fds_mes, escalavel, perfil (`admin`/`gestor`/`funcionario`), senha_hash, ativo | Gestor pode ter `escalavel = 0`. Login só se houver senha |
| `setores` | id, org_id, nome, cor, ativo |  |
| `gestores_setor` | funcionario_id, setor_id | Define o que cada gestor pode editar |
| `vinculos` | funcionario_id, setor_id, principal | Chave composta; um principal por funcionário |
| `turnos` | id, org_id, codigo, nome, inicio, fim, duracao_min, cruza_meia_noite, noturno, cor, ativo | `duracao_min` calculada ao salvar |
| `regimes` | id, org_id, nome, tipo (`jornada`/`plantao`), horas_dia_min, plantoes_mes, descanso_min_h, max_dias_seguidos, ativo | Limites nulos = sem restrição |
| `regime_turnos` | regime_id, turno_id | Turnos que o regime pode cumprir |
| `indisponibilidades` | id, funcionario_id, tipo (`ferias`/`folga`/`afastamento`/`outro`), data_ini, data_fim, status (`pendente`/`aprovada`/`recusada`), obs | `obs` não guarda motivo clínico; `afastamento` basta |
| `feriados` | id, org_id, data, nome | Alimenta meta mensal e tipo de dia |
| `coberturas` | id, setor_id, turno_id, tipo_dia (`util`/`sabado`/`domingo`/`feriado`), funcao (opcional), minimo | Sem linha = sem exigência |
| `escalas` | id, org_id, ano_mes, status (`rascunho`/`publicada`/`fechada`), versao, publicada_em, token_leitura | Única por org e mês |
| `alocacoes` | id, escala_id, funcionario_id, data, turno_id, setor_id, origem (`manual`/`sugerida`), travada | Única por escala + funcionário + data + turno |
| `historico` | id, escala_id, funcionario_id (autor), acao, antes, depois (JSON), em | Registro de cada alteração após a publicação |

Relações: funcionário tem um regime e vários vínculos; escala tem muitas alocações; cada alocação aponta para funcionário, turno e setor, e o setor precisa estar entre os vínculos do funcionário.

O campo `travada` marca alocações que a sugestão automática não pode mover. Toda alocação feita à mão nasce travada.

## Regras da escala

Seis regras são **erros** (a célula fica vermelha e a escala não pode ser publicada) e quatro são **avisos** (a célula fica amarela e a publicação pede confirmação). O administrador pode promover um aviso a erro por organização.

| # | Regra | Severidade | Parâmetro |
| --- | --- | --- | --- |
| R1 | Setor da alocação é um dos vínculos do funcionário | Erro | — |
| R2 | Funcionário sem indisponibilidade aprovada no dia | Erro | — |
| R3 | Turno está entre os permitidos do regime | Erro | `regime_turnos` |
| R4 | Dois turnos do mesmo funcionário não se sobrepõem no tempo | Erro | — |
| R5 | Descanso mínimo entre o fim de um turno e o início do seguinte | Erro | `regimes.descanso_min_h` |
| R6 | Fim de semana: quem tem `nao` não trabalha; quem tem `alternado` não passa de `max_fds_mes` | Erro | `funcionarios` |
| R7 | Dias seguidos de trabalho não passam do máximo | Aviso | `regimes.max_dias_seguidos` |
| R8 | Carga mensal dentro da meta, com tolerância | Aviso | `config.tolerancia_h` |
| R9 | Cobertura mínima atendida por setor, turno e dia | Aviso | `coberturas` |
| R10 | Dia sem indisponibilidade pendente para o funcionário | Aviso | — |

### Convenções de cálculo

- **Dia da alocação.** Pertence ao dia em que o turno começa. Um turno N das 19h às 07h de sábado conta como sábado em R6, R7 e R9.
- **Tipo de dia.** Domingo e sábado pelo calendário; feriado cadastrado vale como `feriado` e, por configuração, também como fim de semana em R6.
- **Carga do mês.** Soma de `duracao_min` das alocações com início dentro do mês. Indisponibilidades aprovadas (férias, afastamento) abatem a meta dos dias cobertos.
- **Descanso (R5).** Medido entre o fim real de um turno e o início real do próximo, inclusive na virada do mês (consulta o mês anterior publicado).
- **Onde roda.** As mesmas funções de validação ficam em um pacote compartilhado: o app valida na hora e o servidor repete a validação ao salvar e ao publicar, sem confiar no cliente.

## Geração da escala

O gestor monta o mês por três caminhos que se combinam: lançamento manual, atalhos de preenchimento e sugestão automática. Todos terminam na mesma validação (R1 a R10).

| Caminho | Como funciona |
| --- | --- |
| Manual | Clique na célula (funcionário × dia), escolha turno e setor. Se o funcionário tem um único setor, ele já vem preenchido. |
| Copiar mês anterior | Repete o padrão da semana equivalente (mesmo dia da semana), pulando indisponibilidades e feriados novos. |
| Aplicar padrão | Para plantonistas: informa data inicial e padrão (ex.: 12x36 = um dia sim, um dia não) e o sistema preenche o mês. |
| Sugestão automática | Preenche o que falta para atingir cobertura e meta, sem mexer em alocações travadas. |

### Sugestão automática

Ela é uma heurística gulosa e determinística: o mesmo mês com os mesmos dados gera sempre a mesma sugestão. Nunca cria uma alocação que viole R1 a R6.

1. Parte das alocações travadas e calcula a demanda restante: mínimo da cobertura menos o que já está alocado, por dia, setor, turno e função.
2. Ordena as vagas por escassez: primeiro as que têm menos candidatos elegíveis, depois fins de semana e turnos noturnos.
3. Para cada vaga, filtra os candidatos que não violam nenhum erro e escolhe o de maior pontuação: menor carga já alocada em relação à meta, menos fins de semana trabalhados e menos dias seguidos.
4. Em empate, desempata pela matrícula, para manter o resultado estável.
5. Terminada a cobertura, completa a carga de quem está abaixo da meta, no setor principal, em dias elegíveis.
6. Entrega a sugestão marcada como `sugerida` e um relatório: vagas não cobertas, funcionários fora da meta e avisos restantes.

A sugestão só vale depois que o gestor a aceita: ela aparece como prévia, com opção de aceitar tudo, aceitar por setor ou descartar. Aceita, as células ficam editáveis e destravadas; se o gestor mexer em uma, ela passa a `manual` e travada.

Quando faltar candidato para uma vaga, o relatório diz o motivo (todos de folga, sem descanso suficiente, limite de fim de semana), para o gestor decidir o que ceder. O desempenho deve ser medido já no protótipo, com 60 funcionários × 31 dias, dentro do limite de CPU do Worker.

## Telas e fluxos

A tela central é a **grade mensal**: uma linha por funcionário (agrupadas por setor), uma coluna por dia, e em cada célula o código colorido do turno. O rodapé mostra a cobertura de cada dia e um painel lateral lista erros e avisos; clicar em um item leva à célula.

| Tela | Perfil | Função |
| --- | --- | --- |
| Login | Todos | Matrícula e senha |
| Grade mensal | Administrador, gestor | Montar, validar, sugerir, publicar. Filtros por setor e função; legenda de turnos; rodapé de cobertura |
| Minha escala | Funcionário | Calendário do mês com os próprios turnos, próximo turno em destaque, funciona offline |
| Escala do setor | Funcionário, leitor por link | Grade publicada em somente leitura, visível por setor |
| Indisponibilidades | Funcionário, gestor | Funcionário pede; gestor aprova ou recusa; lista por período |
| Cadastros | Administrador | Funcionários, setores, turnos, regimes, coberturas e feriados |
| Regras e organização | Administrador | Parâmetros (tolerância de carga, severidade dos avisos, prazo de pedidos), paleta de cores, links de leitura |
| Histórico | Administrador, gestor | Alterações feitas depois da publicação: quem, quando, antes e depois |
| Sobre | Todos | Versão do app e CHANGELOG.md, como nos demais apps qqer |

No celular, a grade vira duas visões: **por dia** (lista de quem está em cada setor e turno) e **por pessoa** (a linha do funcionário). A edição completa fica pensada para tela grande; o celular é principalmente para consulta e para pedir indisponibilidade.

### Ciclo mensal

1. O administrador mantém cadastros e feriados atualizados.
2. Funcionários registram indisponibilidades até o prazo de pedidos do mês (parâmetro da organização); gestores aprovam.
3. O gestor cria a escala do mês em rascunho.
4. Preenche por cópia, padrão, sugestão ou à mão, e resolve erros e avisos.
5. Publica: a escala vira a versão 1, fica visível aos funcionários e ao link de leitura.
6. Ajustes depois da publicação geram nova versão e entrada no histórico, e valem só de hoje em diante.
7. No fim do mês, o administrador fecha a escala: nada mais pode ser alterado.

Um funcionário sem alocação em nenhum dia do mês aparece em destaque na grade, para não ficar esquecido.

## Arquitetura e API

O qqerescala roda 100% na Cloudflare: o app (PWA) em Pages, a API em Workers e os dados em um único D1.

![arquitetura · app, Worker, D1 e pacote de regras](imagens/arquitetura.png)

arquitetura · app, Worker, D1 e pacote de regras

O código das regras é o mesmo nos dois lados: o app dá retorno imediato e o Worker decide o que de fato grava.

### Decisões de arquitetura

- **Monorepo** com três pacotes (app, api e regras compartilhadas), seguindo o padrão de repositório do grupo qqer: um commit por etapa, entrada no `CHANGELOG.md` e pendências em `docs/pendencias.md`.
- **Autenticação** por matrícula e senha, sessão em cookie `httpOnly`, hash de senha calculado no Worker com Web Crypto.
- **Offline.** O service worker guarda o app e a última escala publicada. Na v1 a edição da grade exige conexão; consulta não.
- **Concorrência.** Cada gravação de célula envia o `atualizado_em` que o cliente viu. Se outro gestor mudou a célula antes, o Worker responde 409 e o app mostra o valor atual.
- **Índices** em `alocacoes (escala_id, funcionario_id, data)` e `alocacoes (escala_id, data, setor_id, turno_id)`, que sustentam a grade e a cobertura.
- **Exportação.** PDF gerado no navegador (CSS de impressão), sem guardar arquivo no servidor; CSV gerado pelo Worker.
- **Link de leitura.** Token aleatório em `escalas.token_leitura`, revogável, que mostra só nome, setor e turno, sem indisponibilidades.
- **Fuso.** Horários no fuso da organização (`organizacoes.fuso`); datas sem hora.

### API

| Recurso | Métodos | Quem |
| --- | --- | --- |
| `/auth/login`, `/auth/logout` | POST | Todos |
| `/funcionarios`, `/setores`, `/turnos`, `/regimes`, `/coberturas`, `/feriados` | GET, POST, PUT, DELETE (inativa) | Administrador (GET também gestor) |
| `/indisponibilidades` | GET, POST, PUT (aprovar ou recusar) | Funcionário (as próprias), gestor (do setor) |
| `/escalas` | GET, POST (cria o mês) | Administrador, gestor |
| `/escalas/:id/alocacoes` | GET, PUT e DELETE por célula | Gestor do setor, administrador |
| `/escalas/:id/validacao` | GET | Gestor, administrador |
| `/escalas/:id/sugestao` | POST (prévia), POST `/aceitar` | Gestor, administrador |
| `/escalas/:id/publicar`, `/fechar` | POST | Publicar: gestor, administrador. Fechar: administrador |
| `/minha-escala?mes=` | GET | Funcionário |
| `/publica/:token` | GET | Anônimo, somente leitura |
| `/escalas/:id/exportar.csv` | GET | Gestor, administrador |

## Saídas, integração e roadmap

### Saídas

- **Grade mensal em PDF**, pronta para imprimir e afixar no setor, com legenda de turnos.
- **Escala individual em PDF**, a partir de Minha escala.
- **CSV** com uma linha por alocação: data, matrícula, nome, setor, turno, início, fim, horas.
- **Resumo do mês** por funcionário: horas alocadas, meta, fins de semana trabalhados e alertas pendentes.

### Roadmap

As entregas vão da menor para a maior complexidade, e cada uma termina em algo que a equipe já consegue usar.

![roadmap · 4 entregas da v1, 4 gates](imagens/roadmap.png)

roadmap · 4 entregas da v1, 4 gates

Indisponibilidades entram na fase 2 lançadas pelo gestor, porque R2 e R10 dependem delas; o pedido feito pelo próprio funcionário e a aprovação chegam na fase 3.

## Decisões em aberto

A proposta de partida vale até o usuário decidir de outro modo; as três primeiras afetam a lógica das regras e devem ser resolvidas antes da fase 2.

| Decisão | Proposta de partida |
| --- | --- |
| Dois turnos no mesmo dia (ex.: M e T de 4h) são permitidos? Como está escrita, R5 bloquearia M seguido de T por não haver descanso entre eles | R5 vale só entre dias diferentes; no mesmo dia vale um limite de horas por dia (novo parâmetro do regime) |
| O mesmo funcionário pode atuar em dois setores no mesmo dia (manhã em um, tarde em outro)? | Sim, desde que ambos sejam vínculos dele |
| Meta de plantões do 12x36: fixa no regime ou informada por funcionário? | Padrão no regime, com ajuste por funcionário |
| Porte-alvo da v1 | 5 a 60 funcionários e até 8 setores |
| Tolerância de carga (R8) e momento do alerta | Faixa em horas por organização; alerta em tempo real, e pendência vira bloqueio de fechamento |
| Limite padrão de fins de semana para quem é `alternado` | Definido por funcionário; sem padrão global |
| Feriado trabalhado conta como fim de semana em R6? | Configurável por organização, desligado por padrão |
| Quem publica a escala | Gestor do setor e administrador |
| Nome e identidade | qqerescala, logo em monograma no padrão das demais logos do grupo, paleta escolhível nas configurações |
