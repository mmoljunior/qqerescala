# qqerescala: especificação técnica inicial

Dec 14, 2026 · @Manoel Marcondes. Revisada em 28/12/2026.

> Os trechos marcados como **(proposta)** vêm do protótipo ou de sugestão técnica e ainda precisam ser confirmados. A lista está em [Decisões em aberto](#decisões-em-aberto).

## Visão geral

O qqerescala monta a escala mensal de uma equipe, dia a dia, distribuindo os funcionários pelos setores conforme carga horária, fins de semana e regras de descanso. Segue o padrão qqer: pequeno, direto ao ponto e sem firulas.

**Problema.** Hoje a escala vive em planilha: cada mudança exige conferir à mão quem está de folga, quem já fechou a carga do mês e se algum setor ficou descoberto.

**Solução.** Uma grade mensal (funcionário × dia) que valida cada alocação na hora, mostra a cobertura por setor e pode sugerir o preenchimento inicial.

**Público-alvo (premissa a confirmar).** Equipes de 5 a 60 funcionários em até 8 setores: unidades de saúde, comércio, serviços e condomínios.

### Princípios

- **Exceção é parte do uso normal.** A escala publicada é o ponto de partida do mês: trocas, faltas e remanejamentos são fluxos principais ([ADR 001](analises/adr-001-escala-sujeita-a-excecoes.md)).
- **Manual primeiro, automático como ajuda.** O gestor sempre tem a última palavra; a sugestão automática só preenche e o gestor ajusta.
- **Regras configuráveis, não legislação embutida.** O sistema não se declara conforme CLT nem estatuto; cada organização define seus limites (descanso mínimo, dias seguidos, etc.).
- **Valida ao digitar.** Conflito aparece na célula, no momento da alocação, e não depois de fechar o mês.
- **Mobile e offline para consulta.** PWA instalável, no padrão qqer; o funcionário abre a própria escala no celular sem conexão.
- **Pronto para várias organizações, rodando com uma.** Todo registro leva `org_id` desde a v1.
- **Infra 100% Cloudflare**, para manter o custo baixo no início.

## Escopo da v1 e perfis de acesso

A v1 entrega o ciclo da escala mensal (cadastrar, montar, validar, publicar e consultar) e tudo o que está no [protótipo](prototipo/), incluindo trocas e controle de férias. O qqerescala é independente: não tem integração, explícita ou implícita, com outros apps do grupo qqer, e tem banco, login e deploy próprios.

| Dentro da v1 | Fora da v1 (v2 em diante) |
| --- | --- |
| Cadastro de setores, turnos, regimes e funcionários | Notificação push e lembretes |
| Vínculo funcionário × setor e carga horária | Banco de horas e apuração |
| Indisponibilidades (folga pedida, afastamento, outro) | Folha de pagamento e cálculo de adicionais |
| Grade mensal com validação em tempo real | Solver de otimização (programação por restrições) |
| Cobertura mínima por setor, turno e dia | Interface multiorganização (dados já preparados) |
| Sugestão automática simples (preenchimento inicial) | Integração com sistemas externos de RH |
| Publicação da escala e versão somente leitura | Modelos de escala reaproveitáveis entre unidades |
| Troca de turno entre colegas, com aprovação |  |
| Férias com períodos aquisitivos e plano anual |  |
| Consulta do funcionário (PWA, offline) |  |
| Exportação em PDF e CSV, histórico de alterações |  |

### Perfis

| Perfil | O que faz |
| --- | --- |
| Administrador | Configura organização, setores, turnos e regras; cadastra funcionários e gestores; publica e reabre escalas |
| Gestor de setor | Monta e edita a escala dos setores sob sua responsabilidade; aprova indisponibilidades; não altera regras da organização |
| Funcionário | Consulta a própria escala e a do setor (publicada); registra pedido de folga ou indisponibilidade |
| Leitor por link | Abre a escala publicada, somente leitura, por link com token revogável (para colar no grupo da equipe) |

O acesso segue o padrão qqer: login por matrícula (iniciais do nome + 3 dígitos, ex.: MJ482) e senha. A senha inicial é trocada no primeiro acesso. O MFA por autenticador é opcional para o funcionário e entra para a gestão antes da homologação. O leitor por link não tem conta e entra junto com a parte de escala.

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

Há dois tipos de regime. **Jornada** tem horas por dia e meta mensal calculada: dias úteis do mês (descontados os feriados cadastrados) × horas por dia. **Plantão** tem um número de plantões por mês definido no regime, que pode ser ajustado na ficha do funcionário, e um intervalo mínimo entre eles. Todo regime tem também um limite de horas por dia. Os valores abaixo são exemplos editáveis, não regras do sistema.

| Regime (exemplo) | Tipo | Turno típico | Meta mensal | Descanso mínimo entre turnos | Fim de semana |
| --- | --- | --- | --- | --- | --- |
| 4h | Jornada | M ou T (4h) | dias úteis × 4h | 11h | Não |
| 6h | Jornada | M ou T (6h) | dias úteis × 6h | 11h | Conforme flag |
| 8h | Jornada | Dia (8h) | dias úteis × 8h | 11h | Conforme flag |
| Plantão 12x36 | Plantão | D ou N (12h) | nº de plantões do regime, com ajuste por pessoa | 36h | Sim |

A flag **trabalha fins de semana** vale para o funcionário, não para o regime: duas pessoas no mesmo regime podem divergir. Valores possíveis: não, sim, ou alternado (no máximo N fins de semana por mês, configurável).

## Modelo de dados

Banco único D1 (SQLite) na v1. O esquema já criado está nas migrations de `packages/db/` e prevalece sobre esta tabela. Ids em texto (ULID), datas em `YYYY-MM-DD`, horários em `HH:MM`, e `org_id` em todas as tabelas. Campos de auditoria (`criado_em`, `atualizado_em`) existem em todas e não estão listados.

| Tabela | Campos principais | Observações |
| --- | --- | --- |
| `organizacoes` | id, nome, fuso, config (JSON com limites padrão) | Uma linha na v1 |
| `funcionarios` | id, org_id, matricula (única), nome, funcao, regime_id, fim_de_semana (`nao`/`sim`/`alternado`), max_fds_mes, plantoes_mes (opcional), admitido_em, escalavel, perfil (`admin`/`gestor`/`funcionario`), senha_hash, trocar_senha, ativo | Gestor pode ter `escalavel = 0`. `plantoes_mes` substitui o do regime. `admitido_em` (**proposta**, ainda não existe no banco) define os períodos aquisitivos |
| `setores` | id, org_id, nome, cor, ativo |  |
| `gestores_setor` | funcionario_id, setor_id | Define o que cada gestor pode editar |
| `vinculos` | funcionario_id, setor_id, principal | Chave composta; um principal por funcionário |
| `turnos` | id, org_id, codigo, nome, inicio, fim, duracao_min, cruza_meia_noite, noturno, cor, ativo | `duracao_min` calculada ao salvar |
| `regimes` | id, org_id, nome, tipo (`jornada`/`plantao`), horas_dia_min, max_dia_min, plantoes_mes, descanso_min_h, max_dias_seguidos, ativo | Limites nulos = sem restrição |
| `regime_turnos` | regime_id, turno_id | Turnos que o regime pode cumprir |
| `indisponibilidades` | id, funcionario_id, tipo (`ferias`/`folga`/`afastamento`/`outro`), data_ini, data_fim, status (`pendente`/`aprovada`/`recusada`), periodo_id (só férias), obs | `obs` não guarda motivo clínico; `afastamento` basta |
| `feriados` | id, org_id, data, nome | Alimenta meta mensal e tipo de dia |
| `coberturas` | id, setor_id, turno_id, tipo_dia (`util`/`sabado`/`domingo`/`feriado`), funcao (opcional), minimo | Sem linha = sem exigência |
| `escalas` | id, org_id, ano_mes, fechada_em | Única por org e mês. A situação é por setor, em `escala_setores` (ver [desenho da escala](superpowers/specs/2026-12-28-escala-design.md)) |
| `alocacoes` | id, escala_id, funcionario_id, data, turno_id, setor_id, origem (`manual`/`sugerida`), travada | Única por escala + funcionário + data + turno |
| `historico` | id, org_id, autor_id, entidade, entidade_id, acao, antes, depois (JSON) | Só inclusão. Na escala, registra cada alteração após a publicação |
| `sessoes` | token_hash, org_id, funcionario_id, expira_em | Sessão revogável, com validade de 30 dias |
| `tentativas_login` | chave (matrícula ou IP), falhas, janela_inicio, bloqueado_ate | 5 erros em 15 minutos bloqueiam |
| `periodos_aquisitivos` **(proposta)** | id, org_id, funcionario_id, inicio, fim, prazo_gozo, dias_direito | Saldo calculado pelas férias aprovadas do período |
| `trocas` **(proposta)** | id, org_id, escala_id, solicitante_id, colega_id, alocacao_solicitante, alocacao_colega, motivo, status | Status: `aguarda_colega`, `aguarda_gestao`, `aprovada`, `recusada`, `cancelada` |

Relações: funcionário tem um regime e vários vínculos; escala tem muitas alocações; cada alocação aponta para funcionário, turno e setor, e o setor precisa estar entre os vínculos do funcionário.

O limite de férias simultâneas fica no setor (`setores.max_ferias_simultaneas`, **proposta**).

O campo `travada` marca alocações que a sugestão automática não pode mover. Toda alocação feita à mão nasce travada.

## Regras da escala

Seis regras são **erros** (a célula fica vermelha e a escala não pode ser publicada) e cinco são **avisos** (a célula fica amarela e a publicação pede confirmação). O administrador pode promover um aviso a erro por organização. O detalhamento da parte de escala está em [analises/escala.md](superpowers/specs/2026-12-28-escala-design.md).

| # | Regra | Severidade | Parâmetro |
| --- | --- | --- | --- |
| R1 | Setor da alocação é um dos vínculos do funcionário | Erro | — |
| R2 | Funcionário sem indisponibilidade aprovada no dia | Erro | — |
| R3 | Turno está entre os permitidos do regime | Erro | `regime_turnos` |
| R4 | Dois turnos do mesmo funcionário não se sobrepõem no tempo, mesmo em setores diferentes | Erro | — |
| R5 | Descanso mínimo entre turnos de dias diferentes; no mesmo dia, limite de horas trabalhadas | Erro | `regimes.descanso_min_h`, `regimes.max_dia_min` |
| R6 | Fim de semana: quem tem `nao` não trabalha; quem tem `alternado` não passa de `max_fds_mes` | Erro | `funcionarios` |
| R7 | Dias seguidos de trabalho não passam do máximo | Aviso | `regimes.max_dias_seguidos` |
| R8 | Carga mensal dentro da meta, com tolerância | Aviso | `config.tolerancia_h` |
| R9 | Cobertura mínima atendida por setor, turno e dia | Aviso | `coberturas` |
| R10 | Dia sem indisponibilidade pendente para o funcionário | Aviso | — |
| R11 | Férias simultâneas no setor dentro do limite | Aviso **(proposta)** | `setores.max_ferias_simultaneas` |

### Convenções de cálculo

- **Dia da alocação.** Pertence ao dia em que o turno começa. Um turno N das 19h às 07h de sábado conta como sábado em R6, R7 e R9.
- **Tipo de dia.** Domingo e sábado pelo calendário; feriado cadastrado vale como `feriado` e, por configuração, também como fim de semana em R6.
- **Carga do mês.** Soma de `duracao_min` das alocações com início dentro do mês. Indisponibilidades aprovadas (férias, afastamento) abatem a meta dos dias cobertos.
- **Descanso (R5).** Entre dias diferentes, medido do fim real de um turno ao início real do próximo, inclusive na virada do mês (consulta o mês anterior publicado). Dois turnos no mesmo dia são permitidos, inclusive em setores diferentes, se a pessoa for vinculada aos dois e a soma das horas couber no limite diário do regime.
- **Onde roda.** As mesmas funções de validação ficam em um pacote compartilhado: o app valida na hora e o servidor repete a validação ao salvar e ao publicar, sem confiar no cliente.

## Geração da escala

O gestor monta o mês por três caminhos que se combinam: lançamento manual, atalhos de preenchimento e sugestão automática. Todos terminam na mesma validação (R1 a R11).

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

## Exceções depois da publicação

A escala publicada muda ao longo do mês ([ADR 001](analises/adr-001-escala-sujeita-a-excecoes.md)). Cobertura e regras são recalculadas a cada alteração, e o planejado continua distinguível do realizado, com autor, data e valor anterior.

| Exceção | Situação |
| --- | --- |
| Troca entre colegas | Descrita em [Trocas](#trocas) |
| Remanejamento entre setores | Permitido sem vínculo como exceção registrada: vale para aquele dia e turno, aparece marcada na grade com quem autorizou, e as demais regras continuam valendo. No planejamento comum a R1 segue bloqueando. Autoriza o gestor do setor que recebe, direto; o gestor de origem vê o registro, e o app avisa se a origem ficar abaixo da cobertura |
| Falta | Lançada pelo gestor ou substituto, sem motivo de saúde; o turno planejado continua visível, marcado como falta, não conta como hora trabalhada e entra no resumo do mês |
| Lançamento retroativo | A falta e a cobertura dela podem ser lançadas em dia passado enquanto o mês não estiver fechado |
| Permuta | Troca de turnos entre dias diferentes; segue o fluxo de [Trocas](#trocas) |

## Trocas

**(proposta)** Regras tiradas do protótipo.

1. O funcionário escolhe um turno seu e um colega. O app lista os colegas com quem a troca é compatível e diz por que os demais não são.
2. A troca é compatível quando: os dois têm a mesma função; não são o mesmo turno no mesmo dia; o setor está entre os vínculos dos dois; nenhuma regra de erro (R1 a R6) passa a ser violada; a cobertura do setor se mantém; e as horas do mês de cada um continuam na meta.
3. O colega aceita ou recusa. Aceita, o pedido vai para a gestão.
4. A gestão vê a verificação das regras e a cobertura antes e depois, e aprova ou recusa.
5. Aprovada, as duas alocações mudam juntas, na mesma gravação, e entram no histórico. A verificação é refeita nesse momento.

O motivo é opcional e não deve informar dado de saúde. Chama-se **troca** quando os dois turnos são no mesmo dia e **permuta** quando são em dias diferentes (um assume o dia do outro). As duas seguem este fluxo. O protótipo só mostra a troca no mesmo dia.

## Férias

**(proposta)** Regras tiradas do protótipo. Os números são exemplos editáveis por organização; o sistema não se declara conforme a CLT ou estatuto.

- **Período aquisitivo:** 12 meses a partir da admissão, com direito a 30 dias.
- **Prazo para gozar:** 12 meses depois do fim do aquisitivo. A gestão vê quem vence nos próximos 90 dias.
- **Fracionamento:** cada período de férias tem 5 dias ou mais e cabe no saldo.
- **Limite do setor (R11):** número máximo de pessoas de férias ao mesmo tempo (no exemplo do protótipo, 2 na Clínica cirúrgica e 1 nos demais). Acima dele o pedido segue com aviso, e a gestão decide.
- **Fluxo:** o funcionário programa, o app confere saldo, prazo, duração e limite e sugere datas sem conflito; a gestão aprova ou recusa. A gestão também registra férias direto.
- **Efeito na escala:** férias aprovadas valem como indisponibilidade (R2) e abatem a meta do mês.
- **Plano anual:** no PC, linha do tempo por setor com férias aprovadas, pedidas e prazos.

## Telas e fluxos

A tela central é a **grade mensal**: uma linha por funcionário (agrupadas por setor), uma coluna por dia, e em cada célula o código colorido do turno. O rodapé mostra a cobertura de cada dia e um painel lateral lista erros e avisos; clicar em um item leva à célula.

| Tela | Perfil | Função |
| --- | --- | --- |
| Login | Todos | Matrícula e senha |
| Grade mensal | Administrador, gestor | Montar, validar, sugerir, publicar. Filtros por setor e função; legenda de turnos; rodapé de cobertura |
| Minha escala | Funcionário | Calendário do mês com os próprios turnos, próximo turno em destaque, funciona offline |
| Escala do setor | Funcionário, leitor por link | Grade publicada em somente leitura, visível por setor |
| Indisponibilidades | Funcionário, gestor | Funcionário pede; gestor aprova ou recusa; lista por período |
| Trocas | Funcionário, gestor | Pedir, aceitar ou recusar e aprovar |
| Férias | Funcionário, gestor | Saldo e períodos, programar, aprovar e plano anual |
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
5. Publica, setor por setor: o setor vira a versão 1 e fica visível aos funcionários e ao link de leitura.
6. Ajustes depois da publicação geram nova versão e entrada no histórico, e valem de hoje em diante. A falta e a cobertura dela são a exceção: podem ser lançadas em dia passado do mês aberto.
7. No fim do mês, o administrador fecha a escala: nada mais pode ser alterado.

Um funcionário sem alocação em nenhum dia do mês aparece em destaque na grade, para não ficar esquecido.

## Arquitetura e API

O qqerescala roda 100% na Cloudflare: um único Worker serve o app (PWA, em Angular 21, via Workers Assets) e a API, e os dados ficam em um único D1. A descrição do que já está construído está em [arquitetura.md](arquitetura.md).

```mermaid
flowchart LR
  subgraph disp["Dispositivo (celular ou PC)"]
    pwa["PWA Angular"] --> cache["Cache offline: app e escala publicada"]
  end
  subgraph cf["Cloudflare"]
    worker["Worker: arquivos do app e /api"] --> d1[("D1")]
  end
  pwa -- "HTTPS /api" --> worker
  worker -- "entrega o app" --> pwa
  regras["packages/regras: R1 a R11 e sugestão"] -.- pwa
  regras -.- worker
```

O código das regras é o mesmo nos dois lados: o app dá retorno imediato e o Worker decide o que de fato grava.

### Decisões de arquitetura

- **Monorepo** com três pacotes (app, api e regras compartilhadas), seguindo o padrão de repositório do grupo qqer: um commit por etapa, entrada no `CHANGELOG.md` e pendências em `docs/pendencias.md`.
- **Autenticação** por matrícula e senha, sessão gravada no D1 (o cookie `HttpOnly` leva um código aleatório e o banco guarda o hash), hash de senha com PBKDF2 via Web Crypto e bloqueio por tentativas (resposta 429).
- **Offline.** O service worker guarda o app e a última escala publicada. Na v1 a edição da grade exige conexão; consulta não.
- **Concorrência.** Cada gravação de célula envia o `atualizado_em` que o cliente viu. Se outro gestor mudou a célula antes, o Worker responde 409 e o app mostra o valor atual.
- **Índices** em `alocacoes (escala_id, funcionario_id, data)` e `alocacoes (escala_id, data, setor_id, turno_id)`, que sustentam a grade e a cobertura.
- **Exportação.** PDF gerado no navegador (CSS de impressão), sem guardar arquivo no servidor; CSV gerado pelo Worker.
- **Link de leitura.** Token aleatório em `escalas.token_leitura`, revogável, que mostra só nome, setor e turno, sem indisponibilidades.
- **Fuso.** Horários no fuso da organização (`organizacoes.fuso`); datas sem hora.

### API

| Recurso | Métodos | Quem |
| --- | --- | --- |
| `/auth/login`, `/auth/logout`, `/auth/eu`, `/auth/senha` | GET, POST | Todos |
| `/funcionarios/:id/senha` | POST (gera nova) | Administrador |
| `/funcionarios`, `/setores`, `/turnos`, `/regimes`, `/coberturas`, `/feriados` | GET, POST, PUT, DELETE (inativa) | Administrador (GET também gestor) |
| `/indisponibilidades` | GET, POST, PUT (aprovar ou recusar) | Funcionário (as próprias), gestor (do setor) |
| `/escalas` | GET, POST (cria o mês) | Administrador, gestor |
| `/escalas/:id/alocacoes` | GET, PUT e DELETE por célula | Gestor do setor, administrador |
| `/escalas/:id/validacao` | GET | Gestor, administrador |
| `/escalas/:id/sugestao` | POST (prévia), POST `/aceitar` | Gestor, administrador |
| `/escalas/:id/publicar`, `/fechar` | POST | Publicar: gestor, administrador. Fechar: administrador |
| `/minha-escala?mes=` | GET | Funcionário |
| `/trocas` **(proposta)** | GET, POST, PUT (aceitar, recusar, aprovar) | Funcionário (as próprias), gestor (do setor) |
| `/ferias` **(proposta)** | GET, POST, PUT (aprovar ou recusar) | Funcionário (as próprias), gestor (do setor) |
| `/publica/:token` | GET | Anônimo, somente leitura |
| `/escalas/:id/exportar.csv` | GET | Gestor, administrador |

## Saídas, integração e roadmap

### Saídas

- **Grade mensal em PDF**, pronta para imprimir e afixar no setor, com legenda de turnos.
- **Escala individual em PDF**, a partir de Minha escala.
- **CSV** com uma linha por alocação: data, matrícula, nome, setor, turno, início, fim, horas.
- **Resumo do mês** por funcionário: horas alocadas, meta, fins de semana trabalhados e alertas pendentes.

### Roadmap

A v1 sai em cinco partes, cada uma com desenho, plano e entrega próprios, terminando em algo que a equipe já consegue usar.

```mermaid
flowchart LR
  a["1 Base: login, perfis e cadastros"] --> b["2 Escala: regras, grade, sugestão, publicação e consulta"]
  b --> c["3 Pedidos: folga e indisponibilidade"]
  c --> d["4 Trocas"]
  d --> e["5 Férias"]
```

| Parte | Pronta quando |
| --- | --- |
| 1 Base (concluída) | o cadastro de uma equipe está completo |
| 2 Escala (implementada; falta o uso real) | um mês real é publicado e a equipe consulta pelo celular |
| 3 Pedidos | a equipe pede folga pelo app e a gestão responde |
| 4 Trocas | uma troca vai do pedido à escala atualizada |
| 5 Férias | o plano anual da equipe está no app |

Na parte 2 as indisponibilidades são lançadas pela gestão, porque R2 e R10 dependem delas; o pedido feito pelo funcionário chega na parte 3.

## Decisões em aberto

### Já decididas (28/12/2026)

| Decisão | Resultado |
| --- | --- |
| Escopo da v1 | Tudo o que está no protótipo, com trocas e férias |
| Dois turnos no mesmo dia | Permitidos; a R5 vale só entre dias diferentes, com limite de horas por dia no regime |
| Dois setores no mesmo dia | Permitidos se os dois forem vínculos da pessoa |
| Meta de plantões do 12x36 | Padrão no regime, com ajuste por funcionário |
| Front e hospedagem | Angular 21 servido pelo mesmo Worker |
| Perfis | Administrador, gestor de setor e funcionário; leitor por link na parte de escala |
| Sessão | Gravada no D1 |
| Remanejamento para setor sem vínculo | Exceção registrada, sem mudar o cadastro |
| Publicação | Por setor, pelo gestor, substituto ou administrador; só o administrador fecha o mês |
| Troca e permuta | Troca no mesmo dia, permuta entre dias diferentes, no mesmo fluxo |
| Falta | Lançada pela gestão, inclusive em dia passado do mês aberto; não conta como hora trabalhada |
| Gestão temporária | Delegação com prazo: o gestor ou o administrador define substituto, setores e datas; o substituto pode ser um funcionário comum, o acesso expira sozinho e cada ação fica no nome dele, em substituição ao titular |
| Quem autoriza o remanejamento | Gestor do setor que recebe, sem aprovação prévia |

### A decidir

A proposta de partida vale até o usuário decidir de outro modo.

| Decisão | Proposta de partida |
| --- | --- |
| Limite de horas por dia de cada regime | Definido no cadastro |
| Troca só entre pessoas da mesma função | Sim, como no protótipo |
| Regras de férias (dias, prazo, fracionamento mínimo) | 30 dias, 12 meses e 5 dias |
| R11 avisa ou bloqueia | Avisa |
| Porte-alvo da v1 | 5 a 60 funcionários e até 8 setores |
| Tolerância de carga (R8) | Faixa em horas por organização |
| Limite padrão de fins de semana para quem é `alternado` | Definido por funcionário; sem padrão global |
| Feriado trabalhado conta como fim de semana em R6? | Configurável por organização, desligado por padrão |
| Nome e identidade | qqerescala, logo em monograma no padrão das demais logos do grupo, paleta escolhível nas configurações |
