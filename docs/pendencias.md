# Pendências e decisões em aberto

Atualizar a cada tarefa. Itens resolvidos saem daqui e vão para o `CHANGELOG.md` ou para a documentação.

## Antes do deploy em homologação

O passo a passo está no [README](../README.md#homologação).

### Antes de publicar

- Rodar `npm audit --registry=https://registry.npmjs.org`.
- Testar a verificação em duas etapas em celular real, lendo o QR code com um autenticador de verdade.
- Verificar em celular real: instalação do PWA, iOS, rede lenta, contraste e Lighthouse.
- Confirmar se a recuperação de senha pela gestão (nova senha inicial) basta.
- Confirmar com a equipe o link de leitura, que mostra nomes completos a quem o tiver (LGPD).
- Ajustar o cache dos estáticos com nome versionado, que saem com `max-age=0` (`apps/web/public/_headers`).
- Criar o banco (`wrangler d1 create qqerescala`) e gravar o `database_id` no `wrangler.jsonc`.
- Gravar os segredos (`MFA_KEY`, guardando uma cópia, e `TURNSTILE_SECRET`), criar o widget do Turnstile e pôr a chave pública no `wrangler.jsonc`.

### Ao publicar, antes de liberar para a equipe

- Ligar "Always Use HTTPS".
- Conferir o Turnstile com as chaves reais, o limitador de pedidos, os cabeçalhos e os caminhos expostos (`/.env`, `/wrangler.jsonc`, `/%2e%2e/`).
- Medir o tempo de CPU do PBKDF2 (login) no plano da Cloudflare.
- Conferir o tempo da primeira violação de restrição do D1 (cerca de 40 s no ambiente local).

## Desenhos em stand by

Partes 3, 4 e 5 desenhadas em 29/12/2026 para implementação futura, sem plano nem código. Antes de implementar, revisar as **escolhas a confirmar** de cada uma:

- [Parte 3: pedidos de folga e indisponibilidade](superpowers/specs/2026-12-29-pedidos-design.md).
- [Parte 4: trocas, permutas e repasses](superpowers/specs/2026-12-29-trocas-design.md).
- [Parte 5: férias](superpowers/specs/2026-12-29-ferias-design.md), que depende da parte 3.

## Regras da escala

- Definir o limite de horas por dia de cada regime.

## Segurança

- Definir retenção e exclusão de dados de funcionário desligado (LGPD) e se toda troca exige aprovação da gestão.

## Produto

- Porte-alvo: 5 a 60 funcionários e até 8 setores.
- Nome e identidade visual definitivos: o protótipo usa identidade provisória, sem logo.

## Escala (entregas 2.2 a 2.4)

- **Confirmar as escolhas feitas sem consulta** nas specs [2.2b](superpowers/specs/2026-12-29-escala-2.2b-design.md), [2.3](superpowers/specs/2026-12-29-escala-2.3-design.md) e [2.4](superpowers/specs/2026-12-29-escala-2.4-design.md).
- Falta não aparece marcada em Minha escala: o turno só sai do calendário da pessoa.
- Célula ajustada não é marcada na grade (o histórico mostra); o remanejamento e a falta são marcados.
- O ajuste não confere o descanso com os turnos do mês seguinte, e os avisos dele são confirmados só na tela.
- Desfazer uma falta já coberta deixa as duas pessoas no turno.
- Não há como reabrir um mês fechado, e um setor publicado não volta para rascunho.
- Quem fecha o navegador sem fechar o editor segura o dia por até 3 minutos.
- A sugestão dá um turno por dia por pessoa e considera um setor por vez; conferir o resultado num mês real.
- UX e performance: roteiro no Edge local com 27 itens (telas em 360, 390 e 1440 px, uso sem conexão, impressão).

## Escala (entrega 2.1)

- Promover aviso a erro, e tela para a tolerância de carga e o feriado como fim de semana.
- Cobertura: decidir se um turno D (07–19) conta como M e T.
- Grade sem virtualização de linhas e colunas; com 60 pessoas abre em ~200 ms no ambiente local.
- Não verificado: `EXPLAIN` das consultas.

## Base (pendências da primeira parte)

- `GET /api/escalas/:mes` lê as pessoas e os vínculos da organização inteira e filtra no Worker; com o porte-alvo é pouco, rever se crescer.


## Próximos passos sugeridos (do menor para o maior esforço)

1. Usar a escala num mês real no ambiente local e revisar as escolhas das specs.
2. O primeiro deploy em homologação, pelo guia do README.
3. Implementar as partes 3, 4 e 5, hoje em stand by.

## Checklists

- Confirmar as metas de performance (LCP, bundle, grade 60×31, p95 da API) na primeira medição real; hoje são propostas.
- Os checklists de UX e performance ainda não têm os itens marcados um a um.
- A pasta se chama `docs/checklist` (singular), igual ao qqerolimpiada; renomear para `docs/checklists` só se o padrão qqer mudar.
