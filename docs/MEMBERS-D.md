# Integrantes — Incremento D: gestão financeira e isenções

> Estado atual em 04/12/2026: as três decisões antes pendentes foram ratificadas e implementadas em D8–D10. As seções anteriores são histórico preservado; o complemento ao final substitui seus bloqueios provisórios. Validação e liberação permanecem limitadas ao escopo isolado.

Estado atual da consolidação D4–D7: **em revisão, não concluída**. As regras do registro original abaixo são históricas quando substituídas pela ratificação de 01/12/2026 e pelos esclarecimentos posteriores. Não há autorização de aplicação remota ou início de E.

## Escopo e estado

Branch: `feat/members-financial`, criada a partir de C `5d1c4346d57dd57c4f1bf9f5547302b34a7bbedb`. A/B/C e suas evidências foram preservados. Incremento E não iniciado.

O executor local permaneceu indisponível. Seu worktree não pôde ser inspecionado e não foi alterado. Edição feita pela integração GitHub com commits descendentes e ref condicionada ao HEAD esperado, sem force push. Verificação em GitHub Actions, PostgreSQL descartável sem portas/rede e navegador local ao runner.

Migration preparada: `20261130184730_member_financial.sql`, nome gerado por Supabase CLI no workflow 46487959511. Não altera migrations anteriores, não faz seed/backfill, não modifica registros existentes nem constitui obrigações ao instalar. Requer A/B/C; L não é dependência. Nenhuma migration foi aplicada remotamente nesta entrega.

## Regras financeiras — ratificação pendente nesta revisão

O PR original e o registro anterior trataram as três regras abaixo como confirmadas. Esse registro é histórico: conforme a revisão complementar solicitada, cada regra permanece pendente de ratificação expressa do responsável pelo produto nesta revisão. A implementação existente foi preservada, sem nova habilitação ou alteração automática:

- Mensalidade integral somente quando modalidade mensalista e participação estiverem vigentes no primeiro dia da competência, sem pró-rata.
- Avulso/convidado somente para presença confirmada em partida concluída.
- Vencimento por partida informado explicitamente pelo gestor.

A constituição é sempre manual. A entrega restringe mensalidade à competência corrente e partidas ao dia corrente no fuso do grupo, sem geração retroativa automática. Não há cron, envio de cobrança, pagamento, PIX, multas ou cancelamento automático de débito. Backfill manual de competências/partidas anteriores não foi disponibilizado.

## D1 — Configurações e modelagem

Reutilizados group_pricing_policies para mensalidade/avulso, member_billing_terms e member_participation_periods de A/B, match_attendance e occasional_attendance de C. Modalidade independe de papel; novas admissões/retornos continuam Avulso pelo fluxo B, sem backfill de classificações legadas.

Seis tabelas privadas novas:

- guest_prices: valor independente em centavos, vigência [início,fim), exclusão GiST contra sobreposição, apenas owner escreve. Nenhum preço casual antigo é copiado.
- financial_obligations: valor original, tipo, competência ou partida/participação, período e classificação aplicáveis, política original, vencimento, autor e horário.
- financial_exemptions: isenções totais futuras por beneficiário/modalidade/período, vigência, autor, motivo opcional e revogação auditada.
- obligation_waivers: aplicação única de isenção total à obrigação, referenciando a concessão de período quando aplicável.
- finance_receipts: idempotência por ator/request, vinculada ao hash de operação/grupo/payload.
- finance_audit: histórico de operações, responsável, horário e referência.

Valores são inteiros em centavos. Não há cálculo financeiro em ponto flutuante. O parser da interface converte partes decimal/inteira sem parseFloat e limita ao integer do PostgreSQL. Zero só existe quando explicitamente configurado.

Chaves compostas garantem o grupo de preços, classificação, período e participação. Novas uniques em tabelas existentes suportam essas FKs, sem reescrever dados. Instalação desses índices/constraints pode exigir locks: revisar volume e janela antes de eventual aplicação hospedada.

## Segurança e permissões

As seis tabelas têm RLS e zero grants de cliente, inclusive service_role; nenhuma policy permissiva. A exposição é pela RPC pública finance_command SECURITY INVOKER e implementação privada SECURITY DEFINER de app_executor NOLOGIN/NOBYPASSRLS, search_path vazio, identidade e papel ativos verificados. Sem novos grants em auth ou leitura de auth.users.

- Owner: configura/encerra preços, administra obrigações e isenções, consulta o financeiro do grupo.
- Admin: administra obrigações/isenções/modalidades permitidas por B; não altera preço, vencimento mensal ou vigência de políticas.
- Player ativo: somente suas modalidades, obrigações e isenções autorizadas; sem lista administrativa, notas de gestão ou auditoria de outros integrantes.
- Guest, inativo, externo e anon: sem acesso ao financeiro privado.
- Identidade associada de C: obrigação continua no beneficiário original; um perfil definitivo só consulta esse histórico quando tiver vínculo permanente ativo autorizado no grupo.

Financeiro não concede papéis nem admissões. Server Actions usam getUser e loadManagedGroup, validam datas/IDs/valores e obtêm o grupo no servidor. Configuração ausente falha fechada. Erros upstream não são exibidos; resposta nula ou sem ID persistido não produz sucesso.

Escritas por partida bloqueiam partida antes do grupo. Outras operações bloqueiam somente o grupo. Papéis são revalidados depois da espera; recibos nunca substituem autorização. Históricos de obrigações, aplicações de isenção, auditoria e recibos recusam UPDATE/DELETE, inclusive por triggers append-only. Não há API de exclusão financeira.

## D2 — Constituição e isenções

Mensalidade exige período atualmente ativo que cubra o primeiro dia, classificação monthly aplicável e política explícita habilitada. Sem preço/modalidade não há obrigação. Vencimento 29/30/31 é limitado ao último dia do mês. Há unicidade por grupo/jogador/competência, inclusive entre retornos.

Avulso exige confirmação permanente, período ativo na data de serviço e modalidade casual. Convidado usa a participação ocasional original e guest_prices, independentemente de associação posterior. Unicidade por participação impede nova cobrança em retry ou consolidação de identidade. Valor/vencimento originais nunca são reescritos.

Isenções por período abrangem somente fatos futuros e ficam vinculadas ao período de participação de integrantes. Retorno cria novo período e não herda isenções antigas. Para convidados, o escopo é a identidade original no grupo. Isenção individual de uma obrigação é integral e não altera o preço global. Não há desconto parcial.

Revogação encerra efeitos futuros da concessão; aplicações já registradas permanecem isentas. Isenta e pendente são estados distintos; não existe operação de baixa de pagamento. Inativação bloqueia nova constituição recorrente/futura para o integrante, preservando obrigações anteriores.

Políticas são encerradas em operação independente e depois cadastradas com nova vigência. Não há substituição automática. Modalidades continuam sendo alteradas em Integrantes pelo comando transacional de B, com início futuro e histórico preservado. A fonte mensal primeiro seleciona a classificação prioritária do período e só depois verifica se é mensal; não pode recuperar uma modalidade mensal legada por ter ignorado a atual Avulso. A interface diferencia períodos de participação e registros legados, e o filtro administrativo inclui o histórico associado sem duplicar obrigações.

## D3 — Interface

- /groups/[slug]/finance: gestão para owner/admin, consulta própria para player.
- /groups/[slug]/settings/finance: reutiliza o painel D quando a RPC estiver disponível; mantém configuração anterior enquanto D não estiver instalada, sem duplicar regras de persistência.
- Página do grupo oferece acesso ao financeiro.
- /dev/finance-preview: demonstração explicitamente sintética, apenas fora de production e com FINANCE_UI_DEMO=1; gravações desabilitadas.

Painel inclui preços, vigências, modalidades, constituição manual, filtros por integrante/modalidade/competência/situação, isenções e auditoria. Preserva componentes/tokens BoraFute, mensagens acessíveis e layouts responsivos. Datas de isenção são capturadas no fuso do dispositivo com indicação explícita, convertidas a ISO e validadas no servidor; competência/dia da partida usam o fuso do grupo.

Tipos em src/types/database.finance.types.ts foram gerados oficialmente pela CLI a partir do esquema descartável. Isso não afirma paridade com o banco hospedado.

## Evidências de verificação

Referência de código/visual/snapshot: [46494510446](https://github.com/renaribeiro24/aplicativo-futebol/actions/runs/46494510446), commit 0a2f0f28558ffb1d1f38d913289d645fc30b83aa, SUCCESS. A revisão final de formatação/documentação repete o workflow no SHA entregue; o PR identifica essa execução. Não atribuir a um novo commit os resultados históricos.

- 37 verificações SQL de D sem L e 37 com L, usando papéis PostgreSQL authenticated/anon e claims sintéticas.
- Cinco cenários concorrentes: obrigação por participação, isenção individual, vigências de preço, retry de concessão e gestor rebaixado durante espera.
- Associação de identidade seguida de admissão preserva valor/beneficiário original e uma obrigação.
- Erro transacional reverte obrigação, recibo e auditoria.
- Fingerprint comprova que instalação/rollback preservam registros anteriores e não geram obrigações.
- Regressões B (52 verificações) e C (36) repetidas após D; A, L e etapas anteriores também executadas pelo runner. Hashes de fixtures na repetição são isolados dos dados sintéticos concorrentes, sem modificar testes originais.
- 613 testes unitários; lint, typecheck e build aprovados na referência.
- Formatação dos arquivos revisados deve passar obrigatoriamente no CI final. A formatação global mantém duas pendências documentais anteriores em STAGE0032.md e STAGE0032-UI-CHECKLIST.md, fora do escopo.
- Interface D: quatro combinações (desktop/celular, claro/escuro), cinco cenas cada (owner/admin/player/vazio/preparação), total 20 PASS na referência. Verificados filtros, controles por perfil, ausência de dados de outros integrantes na cena player, overflow, erros de página e requisições inesperadas.
- Capturas e report.json com GITHUB_SHA no artefato isolated-finance-d-ui. A demonstração não comprova persistência autenticada; submissões são bloqueadas e somente GET local é permitido.

O cenário mensal adicional restaura os dados exclusivamente sintéticos do runner em outra base descartável: pré-DDL, dados de teste com participação anterior ao mês, pós-DDL com todas as constraints/triggers/ACLs/ownership. Só então testa a API SQL autenticada, competência única, consulta própria, valor original, clamp, recusa retroativa e imutabilidade. Não desabilita guards do produto, não expõe data de teste na API e não modifica a base de origem. A prova passou na execução de referência e é repetida no CI final. Também confirma que uma classificação legada mensal não substitui uma classificação Avulso explícita do período atual.

Ambiente de referência: PostgreSQL 17.6 pinado por digest, Node 24.22.3, npm 11.19.1, Next 16.4.6, Playwright 1.62.1 temporário. Nenhuma dependência da aplicação adicionada/atualizada por D.

## Dependências e limites

Inventário histórico de B/C preservado. Referência atual: 14 alertas dev (13 moderados, 1 alto), zero em npm audit --omit=dev. Alto: body-parser anterior a 2.4.0; moderados nas cadeias shadcn/ts-morph/minimatch, typescript-eslint, fast-uri, hono e @hono/node-server. Há correções disponíveis, mas atualização indiscriminada não faz parte de D. Mitigação: ferramentas isoladas, sem servidores dev públicos/entradas não confiáveis. Não há aceite automático de riscos nem audit fix --force.

NÃO EXECUTADOS: JWT real, HTTP Data API, SSR autenticado hospedado, Supabase completo/advisors e testes de dados produtivos. SQL com claims não equivale a Auth real. Backup/recuperação produtivo não foi consultado nem comprovado; o snapshot é somente prova de restauração sintética.

Pendências para homologação integrada: paridade e aplicação autorizada das dependências A/B/C/D (L continua independente), pilha Auth/PostgREST, sessões reais por perfil, navegação autenticada e avaliação humana completa de acessibilidade. Não publicar o código dependente antes de plano de rollout compatível.

Questões não ativadas: backfill manual anterior ao dia/competência atuais, ausência/desistência/cancelamento e eventual tratamento financeiro, baixa de pagamentos, multas, pró-rata, gateways e cobranças externas. Listagem de obrigações ainda não é paginada; auditoria recente é limitada a 100 entradas. Avaliar volume/paginação antes de uso público.

## Plano posterior e recuperação

1. Revisar PR Draft D para feat/members-guests-history e CI completo no SHA entregue.
2. Homologar em pilha Supabase isolada com JWTs reais e Data API, sem credenciais de produção.
3. Revisar compatibilidade de schema, Advisors, backup verificável, plano de recuperação e locks dos novos índices antes de pedir autorização remota específica.
4. Aplicação futura deve ser transacional, sem seed, e acompanhada de conferência de objetos/grants/RLS e ausência de obrigações geradas.
5. Falha durante migration reverte DDL atomicamente, validado no runner. Após registros financeiros, não apagar tabelas para reverter: preferir correção futura revisada e recuperação de backup comprovado.
6. Nenhuma limpeza automática, rotina financeira remota, migração remota, e-mail real, merge ou deploy é autorizado por este documento. develop/main e infraestrutura produtiva permanecem preservadas.

Parecer: entrega de desenvolvimento isolado para revisão; não representa homologação hospedada, autorização de aplicação, merge, produção ou início do Incremento E.

## Revisão complementar de D — 30/11/2026

Estado de referência: e3f300af3d355f24f361c8e4fd25e86a760d67d6, PR #5 Draft. Esta revisão não encerra D, não inicia E e não altera migrations anteriores nem ambientes hospedados.

### Ratificações de produto pendentes

1. Mensalidade integral condicionada à modalidade mensalista e participação vigentes no primeiro dia da competência, sem pró-rata: PENDENTE DE RATIFICAÇÃO nesta revisão.
2. Avulso/convidado condicionado à confirmação em partida concluída: PENDENTE DE RATIFICAÇÃO nesta revisão.
3. Vencimento por partida informado explicitamente pelo gestor: PENDENTE DE RATIFICAÇÃO nesta revisão.

O código já existente continua representando essas regras; documentar o estado pendente não altera seu comportamento. A limitação adicional de constituição manual no dia da partida e na competência corrente permanece explícita. Não há backfill, rotina automática, baixa de pagamentos ou ativação retroativa autorizada.

### Comparação de vigências

Ambas as estruturas exigem datas finitas, intervalo [início,fim) com fim estritamente posterior ao início, unicidade de vigência por grupo e exclusão GiST contra sobreposição. Inserção retroativa é recusada no fuso do grupo.

group_pricing_policies reutiliza o trigger guard_group_configuration (B) e grants de colunas/RLS existentes; valores iniciados não são reescritos, histórico encerrado é imutável. guest_prices é privada, sem CRUD de cliente; o comando limita cadastro e encerramento futuro. Políticas futuras do modelo público têm possibilidades de edição legadas mais amplas que a API privada de convidados. Esta assimetria não foi ampliada ou removida por iniciativa própria.

price delega a inserção às constraints/trigger do modelo existente. guest_price valida início finito e não retroativo antes da inserção e usa suas constraints. Ambos recusam sobreposição e permitem adjacência pelo fim exclusivo.

close_guest_price exige data explícita, finita, futura e posterior ao início; recusa novo encerramento de uma política que já tem fim. close_price exige política aberta e o trigger bloqueia retroatividade/intervalos inválidos, mas NÃO exige data de fim no comando original.

### Falha reproduzida e correção proposta

Defeito técnico: close_price com until=null ou sem until atualiza a linha mantendo effective_until=null e retorna ID como sucesso; também cria recibo/auditoria de encerramento sem encerramento real. Isso não cria uma vigência retroativa, mas é confirmação indevida e diverge de close_guest_price.

Proposta concreta em docs/proposals/member-financial-close-price.sql: exigir fim explícito, finito e estritamente futuro antes do UPDATE. Mesmo corpo/signature/owner/ACLs, mesmos locks, autorização e recibos; as alterações limitam-se à validação do encerramento e à atualização da data de referência após esperas por locks nas quatro operações de preços. Não altera preços, obrigações, pró-rata, modalidades ou regras de geração.

A validação estrutural também ocorre antes da consulta do recibo: um recibo antigo de falso sucesso com fim nulo não pode continuar reproduzindo a confirmação indevida. Replays válidos continuam idempotentes e não reexecutam gravação. Há fixture sintética específica para esse caso.

A inspeção também encontrou uma assimetria temporal: o trigger de group_pricing_policies consulta o dia novamente ao gravar, enquanto guest_prices usa o dia calculado antes da espera do advisory lock. A proposta renova a referência temporal após essa espera, mantendo os mesmos critérios de não retroatividade. A passagem real de meia-noite durante contenção NÃO foi executada; os testes cobrem os limites de datas normais e a inspeção do ponto de revalidação, sem alegar prova exaustiva de relógio.

A proposta NÃO é migration e NÃO é integrada permanentemente à implementação. O runner a avalia apenas em transação descartável e reverte o corpo da função; verifica hash, proprietário e grants após rollback. Uma eventual integração deverá ser preparada como NOVA migration após revisão, sem editar D ou migrations anteriores. A falha permanece na implementação original até essa integração; CI de diagnóstico não significa falha resolvida no produto.

### Privacidade e significado dos estados

Jogadores ativos veem tarifas gerais do próprio grupo conforme a autorização/RLS preexistentes, incluindo histórico de preços compartilhados. Isso não equivale a autorização para valores individuais de terceiros. A revisão não presume nova política que esconda ou amplie tarifas gerais; restrição adicional exigiria decisão de produto e revisão de compatibilidade da Data API pública.

Modalidades, obrigações e isenções individuais são limitadas à própria identidade autorizada; notas/atores administrativos, elenco de gestão, participações elegíveis de terceiros e auditoria não são expostos ao jogador. Outro grupo, convidado e inativo continuam bloqueados. A revisão inclui prova direta de RLS em group_pricing_policies e recusa das tabelas privadas, além da projeção RPC.

pending significa obrigação constituída sem isenção aplicada no modelo atual, NÃO necessariamente inadimplência. Pode ter vencimento futuro. Não há operação de baixa nem estado de pagamento confirmado; isenção total não é pagamento.

### Verificação e limites

O executor permanece indisponível; worktree local não foi lido nem alterado. Testes por GitHub Actions em PostgreSQL descartável, sem rede/portas, usuários sintéticos e papéis SQL authenticated/anon. Não são JWT real, Data API hospedada ou SSR autenticado.

A suíte complementar reproduz a falha original explicitamente como KNOWN DEFECT, testa a proposta revertida, cobre início/fim retroativo, nulo, infinito, intervalo vazio, sobreposição, adjacência e novo encerramento. Confere persistência de fins válidos, proteção por papel e fingerprint das obrigações já constituídas.

O SHA/CI da revisão deve ser identificado no relatório e no PR. Não considerar as observações KNOWN DEFECT como aprovação funcional do comportamento original. D permanece aberto por ratificação e integração da correção proposta; nenhuma autorização remota, merge, deploy ou E está implícita.

### Resultado da primeira rodada complementar

A execução 46502696880 reproduziu o defeito e aprovou a proposta em PostgreSQL isolado nas duas bases: 78 verificações na observação original e 79 na proposta por base. O workflow dessa rodada parou exclusivamente na formatação dos dois scripts alterados; não é CI final aprovado. A rodada final inclui ainda testes de imutabilidade e intervalos invertidos e deve ser identificada no PR/relatório.

As regras financeiras listadas acima continuam pendentes de ratificação. A proposta permanece fora de supabase/migrations, e o comportamento original de D não é considerado corrigido pela execução dos testes.

## Consolidação autorizada em 01/12/2026 — D4–D7 em andamento

A instrução definitiva substitui o encerramento anterior: integra a correção técnica e autoriza ciclos por grupo e Receitas Avulsas independentes de obrigações. Preservam-se os registros anteriores como histórico.

Ratificado: corrigir close_price; substituir corte fixo por corte configurável inclusivo de todo o dia; owner/admin configuram datas, mas somente owner altera valores; receitas efetivamente recebidas sem vínculo obrigatório com jogador, sem quitação de obrigações.

As decisões operacionais de vencimento coincidente com corte e de constituição após inativação foram apresentadas ao responsável antes de ativação. Em resposta, o responsável esclareceu que a modalidade pode ser alterada a qualquer momento: a elegibilidade de mensalidade será determinada pelo corte. Isso requer revisão auditada de modalidade, preservando os registros anteriores e sem recalcular obrigações.

Não há migrations remotas, dados reais, merge, deploy ou Incremento E autorizados. O executor local segue indisponível; o worktree não foi alterado. Testes via Actions isolado.

## D4–D7 — implementação isolada e nova definição de modalidade (01/12/2026)

As regras históricas acima foram substituídas, no que indicado, pela instrução definitiva. A modalidade pode ser alterada a qualquer momento; a data de corte define a primeira mensalidade. Uma alteração para hoje produz evento na hora efetiva do registro, no relógio do banco. Uma data futura é resolvida à meia-noite do grupo. Não se permite retroagir esse evento nem recalcular obrigações existentes.

### Migrations novas, somente preparadas

Nomes gerados oficialmente pela Supabase CLI no workflow 46673063667:

- `20261201145653_member_financial_close_price_fix.sql`: integra a correção antes avaliada como proposta. Rejeita fim ausente/nulo/infinito antes de consultar recibo; preserva replay válido. Renova relógio depois da espera de advisory lock e também após a gravação de preço/encerramento, antes de recibo/auditoria, cobrindo esperas posteriores de linha/índice com rollback em caso de passagem de data.
- `20261201145655_member_financial_cycles.sql`: versões imutáveis de datas por competência; ciclos e coortes consolidados; revisões de modalidade. Mantém os termos e obrigações antigos, sem preenchimento automático.
- `20261201145656_member_financial_extra_revenues.sql`: receitas recebidas independentes, positivas em centavos, sem jogador obrigatório, somente gestores.

Migrations A/B/C/D originais não foram editadas. Nenhuma aplicação remota foi realizada.

### Modelagem e permissões

`financial_cycle_settings` registra corte, vencimento, competência inicial, revisão, fuso, responsável e horário. A escolha é determinística pela competência/revisão; mudanças normais começam em competências futuras. A configuração inicial da competência corrente só é permitida sem ciclo/obrigação anterior e sem reabrir corte legado já encerrado.

`financial_mode_events` é um diário imutável associado ao período de participação. A projeção considera termos legados válidos e as revisões posteriores; não encerra ou reescreve termos históricos. Ordenação sequencial resolve eventos com relógios iguais. Admissão/retorno de B continua iniciando Avulso em novo período.

`financial_cycles` preserva corte, fechamento local, vencimento, fuso, política e valor. A coorte em `financial_cycle_members` preserva período e fonte da modalidade. A obrigação referencia essa fotografia. A unicidade anterior grupo/jogador/competência permanece, inclusive após mudanças futuras. A resolução de dias 29–31 limita ao último dia real do mês. A elegibilidade é avaliada no último instante do corte, e a consolidação somente após a meia-noite seguinte.

Owner/admin alteram datas/modalidades, consolidam ciclos e registram receitas; somente owner altera preços. O comando de datas rejeita campos de preço/habilitação. Novos helpers privados não têm EXECUTE de cliente; as RPCs públicas e os grants anteriores permanecem. RLS fecha as tabelas privadas. Não há novas permissões em Auth.

### Receitas e correções

`extra_revenues` registra descrição, centavos positivos, recebimento não futuro, categoria, observação, referência opcional ao integrante do mesmo grupo, responsável e horário. A mesma requisição tem um único resultado; uma nova requisição intencional continua sendo novo lançamento, pois receitas iguais podem ser legítimas.

Não altera obrigação, modalidade, isenção, participação, crédito ou pagamento. Listagem administrativa paginada soma exatamente todas as linhas do filtro, retornando centavos como texto e formatando via BigInt; o total NÃO é saldo de caixa. Jogadores não têm acesso às receitas. Não há edição ou exclusão.

Proposta ainda NÃO ativada: correção por evento compensatório que referencia o lançamento original, motivo, autor, horário e chave idempotente, sem apagar o original. Valores, efeitos e autorização de estorno exigem decisão específica antes de implementação.

### Evidências intermediárias e limites

No SHA `2a2e75af55753c9e417f95f9d28d2fab0714e019`, workflow 46681708743:

- lint, typecheck, 627 testes unitários e build passaram;
- regressões SQL anteriores, D4 (86 por base) e D5/D6 (45 por base) passaram nas bases com/sem L;
- o executor novo de calendário não conseguiu inicializar PostgreSQL com relógio congelado; essa prova NÃO passou e está em correção;
- formatação e nova matriz visual ainda aguardam a rodada final.

O novo teste de calendário usa somente cópias de dados sintéticos do PostgreSQL descartável, restaura constraints/triggers/grants antes de operar como authenticated e controla o relógio do processo com libfaketime. Não altera relógio do host, não adiciona bypass à aplicação, não possui URL remota nem portas de banco. É infraestrutura de teste, não JWT real ou Data API hospedada.

Pendências de produto: vencimento igual ao corte resolvido e constituição depois de inativação ainda aguardam decisão específica. Até lá, vencimento coincidente bloqueia consolidação (sem prazo presumido), e a restrição anterior contra constituir nova obrigação para período inativo/retornado é preservada. Obrigações já registradas não são canceladas. Não há backfill: mensalidades só na competência corrente e avulsos/convidados somente em partidas elegíveis do dia corrente. Não há baixa de pagamentos; pending não implica inadimplência.

Auditoria intermediária: 15 alertas no desenvolvimento (1 crítico cross-spawn, 1 alto body-parser, 13 moderados nas cadeias shadcn/TypeScript ESLint/Hono), zero em `npm audit --omit=dev`. Há correções indicadas pelo registry, mas nenhuma atualização indiscriminada foi aplicada. Mitigações: ferramentas somente em checkout confiável e CI descartável sem segredos, credenciais de checkout não persistidas e permissões de conteúdo somente leitura. Aceite residual não é presumido; revisar versões corrigidas em manutenção dedicada antes de uso com entradas não confiáveis.

D permanece em andamento; não é parecer final de aprovação nem autorização de implantação. JWT real, Data API hospedada, SSR autenticado e transição real de meia-noite sob contenção não foram homologados.

### Restrição adicional identificada — corte no fim do mês

Se o corte for o último dia (inclusive após ajuste de fevereiro/meses curtos), o fechamento inclusivo só ocorre no mês seguinte. A restrição preservada de constituição na competência corrente impede então constituir a competência do corte. Foi solicitada decisão expressa sobre uma janela limitada após o fechamento e até o próximo corte, sem liberar competências antigas. Essa ampliação NÃO foi ativada nem tratada como backfill autorizado. Os casos permanecem bloqueados até decisão do produto.

A modalidade também renova a referência temporal após adquirir o lock do integrante: se a data selecionada passou durante a espera, a operação é recusada em vez de registrar uma alteração retroativa.

### Rodada intermediária 46683542712

SHA `9caf8b9b8d33d79cad70eacf7774ee1e248e31a6`: lint, typecheck, 627 testes e build passaram. A interface financeira passou 4 matrizes/20 cenas; localização, Integrantes e histórico esportivo também passaram suas demonstrações isoladas. Screenshots e relatórios ficam nos artefatos do workflow, inclusive `isolated-finance-d-ui` (`work/finance-ui`). Não são testes de persistência ou autenticação hospedada.

A rodada não é CI final aprovado: PostgreSQL com relógio controlado encerrou durante a inicialização e a formatação de três scripts precisava ajuste. O teste mantém essa falha explícita; não foi removido nem convertido em PASS. A inicialização foi separada da execução sob relógio controlado e a próxima rodada preserva logs do contêiner encerrado para diagnóstico.

A referência opcional de uma Receita Avulsa está limitada, nesta implementação, a integrante permanente do mesmo grupo, inclusive histórico/inativo. Pessoas externas ou convidados ocasionais podem contribuir sem vínculo obrigatório no lançamento; não se cria associação automática de identidade. Ampliação dessa referência depende de modelagem específica.

As tarifas gerais continuam compartilhadas com os integrantes ativos conforme as permissões anteriores; históricos individuais, atores administrativos e receitas permanecem restritos. A leitura administrativa de receitas não se confunde com demonstrativo coletivo para jogadores.

### Inventário atualizado de dependências

O alerta crítico atual é [cross-spawn / execução de batch no Windows](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), distinto dos avisos históricos do relatório B. O advisory indica correção fora de `>=7.0.0 <7.1.0`. O CI e a implantação Vercel usam Linux, reduzindo esse vetor específico, mas isso não elimina risco no desenvolvimento Windows nem significa aceite automático.

| Pacote/cadeia                                                                                      | Severidade atual     | Alcance e correção indicada                                                                                                                                               |
| -------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cross-spawn                                                                                        | Crítica              | ESLint/execa/SDK MCP de ferramentas; avaliar 7.1.0 ou superior fora da faixa afetada, sem override incompatível. Não executar batch com entrada não confiável no Windows. |
| body-parser                                                                                        | Alta                 | Express do SDK de ferramentas; correção indicada em 2.4.0. Não expor servidores dessas ferramentas a entradas externas.                                                   |
| @hono/node-server                                                                                  | Moderada             | SDK MCP de desenvolvimento; versão corrigida indicada 2.1.6.                                                                                                              |
| hono                                                                                               | Moderada             | SDK MCP de desenvolvimento; versão corrigida indicada 4.13.16.                                                                                                            |
| @ts-morph/common, ts-morph, minimatch, shadcn                                                      | Moderada (4 pacotes) | Geração/análise de código e CLI; npm indica shadcn 4.23.1 como caminho de correção. Validar o lock resolvido e o funcionamento da CLI antes de atualizar.                 |
| @typescript-eslint/eslint-plugin, parser, type-utils, typescript-estree, utils e typescript-eslint | Moderada (6 pacotes) | Cadeia de eslint-config-next, análise estática de código; atualização compatível indicada pelo npm, a resolver e testar em manutenção dedicada.                           |
| fast-uri                                                                                           | Moderada             | AJV das ferramentas; atualizar fora da faixa afetada indicada no JSON do audit, sem presumir compatibilidade de override.                                                 |

Os 15 pacotes afetados estão marcados dev no lock inspecionado e o inventário omitindo dev retorna zero. Não são importados pelos novos módulos de aplicação. Isso não torna a cadeia de build segura por definição: CLI/lint devem operar apenas em checkout e entradas confiáveis, com CI descartável, sem segredos e sem credenciais persistidas. Rever antes de integração/publicação, ao usar Windows ou entradas não confiáveis, e a cada manutenção de dependências. Nenhuma dependência foi atualizada nesta consolidação; nenhum risco residual foi aceito em nome do responsável.

### Observação da rodada 46685995033

A análise SQL identificou corrupção textual na geração de um patch contendo expressão regular, antes de sua aplicação ao banco descartável. O patch foi refeito a partir das três migrations válidas do SHA `9caf8b9`, usando substituição literal segura. As migrations originais A/B/C/D e os bancos remotos continuam preservados. A revalidação de preços também ocorre após recibo/auditoria para cobrir esperas internas posteriores à gravação.

O resultado final deve ser conferido no workflow do SHA entregue. Aprovações de rodadas anteriores não substituem esse resultado.

## Evidência consolidada isolada — rodada 46687459014

No SHA `1a9375b21e437910cdf4a8d004919da8387792d8`, a etapa Database-first passou integralmente. Também passaram lint, typecheck, 627 testes unitários, build e as demonstrações de interface. O workflow dessa rodada falhou exclusivamente na formatação deste documento; não é apresentado como CI final verde.

SQL de D4 integrado: 89 verificações por base, com e sem L. SQL de D5/D6: 48 verificações por base, incluindo uma matriz agregada de 15 combinações de calendário. Regressões A/B/C e anteriores passaram. As contagens são por suíte, sem somar casos repetidos de regressão como novas funcionalidades.

Concorrência complementar: 5 verificações de versão otimista de datas, retry de receita, retry de modalidade, rollback e independência das obrigações. O calendário controlado passou 19 checkpoints, incluindo espera de duas sessões comprovada em pg_stat_activity, fechamento concorrente com alteração posterior ao corte, constituição única por dois gestores e rollback da mensalidade.

As três fases de relógio de processo foram 10/12/2026 às 23:59:59 no fuso de São Paulo, 20/12/2026 e 16/01/2027. O teste comprovou:

- Modalidades iniciadas em 02/12, 09/12 e no último segundo de 10/12 participam de dezembro.
- Inícios em 11/12, 18/12 e 28/12 não produzem mensalidade de dezembro e participam de janeiro.
- O ciclo não pode ser consolidado antes do fim inclusivo do corte.
- Mudanças futuras de datas, preço e modalidade preservam as obrigações anteriores.
- Receita e modalidade não constituem nem quitam dívida automaticamente.

R$ 80 em dezembro e a mudança futura para R$ 90 em janeiro são exclusivamente fixtures sintéticas para testar a preservação dos valores; não são padrões do aplicativo. A última fase também alterou o corte futuro para 15 e o vencimento para 20, comprovando transição sem duplicação de competência.

Interface: 4 matrizes (desktop/celular, claro/escuro), 20 cenas financeiras aprovadas, com capturas e relatório no artefato isolated-finance-d-ui. Localização, Integrantes e histórico esportivo também passaram suas verificações visuais isoladas. Gravações ficaram desabilitadas nessas demonstrações.

A precisão da entrada no teste de calendário foi de um segundo; o snapshot do serviço financeiro foi verificado no último microssegundo do dia. Não foi forçada uma passagem real de meia-noite enquanto uma sessão aguardava lock. Isso permanece como limitação específica, sem confundir as fases de relógio congelado com essa prova.

### Parecer para revisão de D

D4 está integrado e D5/D6 estão implementados e validados nos cenários isolados acima. **O Incremento D ampliado permanece aberto**, aguardando as três decisões de produto registradas (vencimento coincidente, inativação após o corte e janela para corte no fim do mês), revisão dos riscos residuais e a confirmação do CI do SHA final publicado.

Sem JWT real, Data API hospedada ou SSR autenticado homologados para D. Nenhuma migration remota, dados reais, Resend, Auth hospedado, DNS, Production, merge, develop/main ou Incremento E foi alterado/iniciado por esta execução.

## Complemento de retorno, partidas e autorização — 01/12/2026

A rodada 46735435103, SHA `4fb6f4135d2f509c03d56fa9ca9cf7df18e1b2fc`, passou banco isolado, lint, typecheck, 634 testes unitários, build e as quatro suítes visuais. O resultado global ainda era falha exclusivamente pela formatação de dois testes. As verificações abaixo não são apresentadas como homologação hospedada.

A suíte SQL de D5/D6 passou 56 verificações em cada base, com/sem L, incluindo regressões posteriores à instalação do diário de modalidades: classificação vigente na partida, impossibilidade de cobrar como Avulso uma participação ocorrida como Mensalista, cobrança em partida posterior à alteração para Avulso, referência ao evento correto, preços independentes de Avulso/convidado, idempotência e ausência de admissão permanente por cobrança ocasional.

O calendário controlado passou 29 checkpoints. Além das datas, concorrência e rollback anteriores, comprovou inativação pelo status real suspended (Inativo), bloqueio financeiro inclusive de ex-administrador, recusa de reativação direta, retorno por novo convite individual manual e aceite, novo período com papel player e modalidade casual, preservação da identidade/dívida anterior e unicidade da competência.

Uma revisão futura de modalidade e uma isenção do período encerrado permaneceram no histórico, mas não foram reaplicadas ao retorno. Após uma nova alteração explícita para Mensalista depois do corte de janeiro, a primeira mensalidade do novo período foi constituída em fevereiro, sem herdar a isenção antiga. A dívida de dezembro permaneceu intacta. São fixtures sintéticas; nenhum usuário hospedado foi criado ou alterado.

As projeções e telas agora identificam revisões e isenções de períodos encerrados, evitando que seu histórico pareça uma configuração ativa do novo período. Os registros originais continuam preservados. O diário ordena revisões simultâneas por sequência, sem duplicar modalidade efetiva ou eventos.

Preços possuem verificação explícita de Proprietário no Server Action, além da autoridade final no banco; um papel owner enviado no formulário não substitui o papel lido do servidor. Administradores continuam autorizados a configurar datas, modalidades e receitas, sem alterar valores.

O resumo financeiro apresenta obrigações registradas, pendentes e isentas. Gestores também consultam o total de receitas avulsas do período filtrado, identificado como distinto de saldo de caixa. Para jogadores, os dados e contadores são exclusivamente individuais; receitas administrativas não são carregadas.

### Compatibilidade e limites preservados

Classificações antigas não são reescritas para permitir a alteração atual: as projeções RPC combinam os registros antigos e o diário auditado. Leitores legados diretos de member_billing_terms devem adotar a projeção canônica antes de uma implantação futura desse modelo. A aplicação remota depende de avaliação coordenada de esquema/aplicação; não está autorizada por esta entrega.

Os números de npm audit referem-se ao lockfile desta branch: 15 avisos de desenvolvimento e zero em omit=dev. Não são um diagnóstico da versão publicada no domínio, que não foi atualizada. Nenhum pacote foi atualizado indiscriminadamente e não há aceite presumido dos riscos.

A falha visual esportiva de uma rodada anterior registrou uma requisição inesperada sem caminho, portanto sua causa histórica não foi recuperada. O executor ganhou diagnóstico sanitizado de método, tipo e caminho local, sem query, headers ou payload. A lista de requisições permitidas não foi ampliada; as rodadas seguintes passaram.

Não houve Supabase Auth/JWT real, Data API HTTP ou SSR autenticado hospedado de D. Advisors oficiais do Supabase não foram executados sobre esse novo esquema; a revisão isolada de RLS, funções, grants e integridade não substitui esses serviços. A passagem de meia-noite durante espera continua uma limitação explicitamente não exercitada.

D permanece em revisão pelas decisões de vencimento coincidente, constituição após inativação e janela para corte no fim do mês. Elas não foram ativadas por omissão de resposta. As restrições de não executar migrações remotas, e-mails, merge, Production ou E permanecem integrais.

## Consolidação para revisão — 01/12/2026

A rodada 46737671641, no SHA `95b45262789880721d0d5867f7b4f7860cc92517`, aprovou a revisão de banco isolado, lint, typecheck, 634 testes unitários, build e as quatro suítes visuais. A falha global restringiu-se à formatação de três arquivos de interface e teste; o commit de consolidação aplica o resultado canônico do Prettier. O resultado definitivo deve ser consultado no CI do SHA final indicado no PR #5, sem atribuir sucesso antecipadamente.

A interface apresenta a data de corte salva em cada mensalidade, sem inferi-la da configuração atual ou alterar obrigações anteriores. A demonstração visual testa esse dado para gestor e jogador, com registros claramente sintéticos e persistência desabilitada. A matriz financeira cobre cinco cenas por combinação de desktop/celular e claro/escuro, incluindo Proprietário, Administrador, Jogador, vazio e preparação do esquema.

A entrega permanece exclusivamente em `feat/members-financial`, com PR #5 em Draft para `feat/members-guests-history`. As três migrations novas não foram aplicadas remotamente. Os resultados SQL usam sessões autenticadas por claims isoladas e não comprovam JWT real, Data API ou SSR hospedado. As decisões pendentes e os riscos de dependências descritos acima impedem declarar o Incremento D encerrado automaticamente. Não iniciar E.

## D8–D10 — Ratificação e conclusão complementar de 04/12/2026

As três decisões pendentes de 01/12 foram expressamente aprovadas pelo responsável em 04/12. Os bloqueios descritos nas seções históricas anteriores são substituídos nesta revisão:

- O vencimento é a primeira ocorrência resolvida do dia configurado estritamente posterior ao corte efetivo. Igualdade, inclusive por ajuste de mês curto, desloca para o mês seguinte.
- A elegibilidade pertence ao fechamento inclusivo do corte e ao período original. Inativação posterior ou retorno não eliminam essa obrigação histórica, não reativam o integrante e não restauram privilégios/isenções no novo período.
- Constituição manual em intervalo [fechamento do corte, fechamento do próximo corte), com configuração própria da competência seguinte. Não é backfill irrestrito; Avulsos/convidados continuam limitados às partidas elegíveis do dia corrente.

Migration incremental: `20261204184023_member_financial_cycle_completion.sql`, nome gerado pela CLI instalada 2.121.0 no CI 47399990908. Nenhuma migration anterior foi editada. Apenas funções privadas são acrescentadas/substituídas; sem DML de inicialização, reescrita de históricos, recebimentos ou mensalidades automáticos.

### Arquitetura e preservação

O plano consulta primeiro o ciclo consolidado imutável. Uma janela utiliza esse fechamento original e o plano/snapshot da competência seguinte, respeitando mudanças futuras de corte. A consolidação e a constituição verificam o relógio após aquisição de locks; o trigger valida a origem e a janela, e a operação revalida depois de recibo/auditoria para rollback integral se a janela terminar durante uma espera interna.

A mensalidade referencia a coorte do corte e seu período original mesmo quando ele já foi encerrado. Replays exatos de operações concluídas preservam o resultado fora da janela; requisições novas precisam estar na janela e não podem duplicar grupo/jogador/competência. Payload alterado não reaproveita recibo.

A interface apresenta competências com janela aberta, corte, vencimento, limites, participantes e período histórico, obrigação já constituída e indicação de inativação posterior. Vencimento passado é informado antes da confirmação e preservado, sem juros, multas, quitação ou classificação automática de inadimplência. Receita avulsa continua independente de todas as obrigações.

### Método de validação e rastreabilidade

A rodada 47402140814 (SHA b450777b997044eba5da6e858e3a3db55e157abc) aprovou o banco isolado, 639 unitários, lint, typecheck, build e as quatro suítes visuais. Sua única falha foi a formatação do novo executor; a consolidação aplica o resultado canônico do Prettier. A rodada final deve corresponder ao SHA indicado no PR #5.

Foram aprovados nessa rodada 47 checkpoints novos de calendário/concorrência, além dos 29 anteriores. As duas travessias de limite foram reproduzidas com requisições realmente bloqueadas no grupo, avanço de um segundo no relógio exclusivamente do processo PostgreSQL e liberação do lock: abertura exata permitiu a operação; fim exclusivo rejeitou comandos sem persistir efeitos. Isso substitui a limitação anterior para esse cenário controlado, sem equivaler a um teste hospedado ou à passagem natural do relógio de uma máquina produtiva.

As suítes anteriores de A/B/C/D e D4/D5/D6 são preservadas, com os contratos substituídos exercitados antes da migration complementar. Depois de D8, o teste SQL adicional verifica calendário/ACLs e recebeu regressões com sessões anon/authenticated de owner/admin/player/guest/terceiro/inativo, nas bases com e sem L. Claims SQL isoladas não são JWTs emitidos pelo Auth. As contagens definitivas e links de execução estão no PR #5 e no relatório de entrega do mesmo SHA.

Fingerprints comparam grupos, integrantes, períodos, termos, revisões, ciclos, obrigações, isenções aplicadas, receitas, recibos e auditoria antes/depois da aplicação e de um rollback de DDL forçado. A combinação sem L também preserva obrigações e receitas sintéticas previamente constituídas. Nenhuma migration cria mensalidades, receitas ou históricos automaticamente.

Interface financeira: quatro combinações (desktop/celular, claro/escuro), cinco cenas em cada uma, inclusive competência anterior selecionada, integrante inativado após o corte, aviso de vencimento original passado, campos administrativos ausentes para jogador e persistência desabilitada nas demonstrações. Evidências ficam no artefato isolated-finance-d-ui. A formatação dos arquivos revisados deve passar; a checagem global mantém duas pendências preexistentes em docs/STAGE0032.md e docs/STAGE0032-UI-CHECKLIST.md, toleradas pelo workflow e não apresentadas como corrigidas.

O executor Cloud continua sem shell disponível; a edição usa a integração GitHub com atualização de ref condicionada ao HEAD esperado. Validação em PostgreSQL descartável/Actions, sem conexões ao projeto hospedado. Nenhum worktree local inacessível foi descartado. JWT real, Data API hospedada, SSR autenticado hospedado e Advisors oficiais não são comprovados por claims SQL isoladas.

A migração de leitores legados de member_billing_terms para a projeção canônica continua necessária antes de implantação coordenada. Nenhum aceite dos riscos de dependências está implícito. PR #5 deve permanecer Draft; sem aplicação remota, merge, produção ou Incremento E.

### Auditoria e manutenção controlada — 04/12/2026

A nova auditoria mantém 15 alertas de desenvolvimento (1 crítico, 1 alto, 13 moderados) e zero no conjunto npm audit --omit=dev desta branch. Não é uma avaliação do código publicado no domínio e não existe aceite automático do risco.

- cross-spawn 7.0.6: crítico, dois advisories de injeção em batch/argumentos no Windows (GHSA-ghv9-86vm-4v8m e GHSA-m6qr-m48x-3xhh). Caminhos: ESLint; shadcn → execa; shadcn/@shadcn-registry → dotenvx → execa; shadcn → SDK MCP. Os ranges ^7.0.3/^7.0.5/^7.0.6 comportam a candidata corrigida 7.1.0 sem override. A atualização ainda exige validação real.
- body-parser 2.3.0: alto, DoS por bytes após corpo comprimido (GHSA-27r3-jxmh-p828). Caminho shadcn → @modelcontextprotocol/sdk → express 5.3.0 → body-parser. O range ^2.3.0 comporta a candidata 2.4.0, sujeita a validação.
- Os 13 moderados permanecem inventariados nas cadeias de ferramentas anteriormente documentadas. Nenhuma dependência ou lockfile foi alterado nesta conclusão.

Plano: manutenção dedicada antes de usar essas ferramentas com entrada não confiável ou de qualquer liberação produtiva; consultar versões/engines no registry, preparar alteração pontual de lockfile sem force/overrides, executar npm ci, auditorias, regressões completas e testes específicos Windows para spawn/argumentos e HTTP comprimido para Express/SDK. Se uma correção exigir atualização de ferramenta principal, apresentar impacto separadamente. Manter CI Linux descartável, checkout sem credenciais persistidas, permissões de conteúdo apenas leitura, ferramentas não expostas publicamente e nenhum secret produtivo nos testes. A mitigação Linux reduz o vetor Windows, sem eliminar o risco nem dispensar revisão.

### Parecer para revisão final

As três decisões financeiras estão ratificadas; não existe mais pendência funcional de aprovação daqueles bloqueios provisórios. A conclusão técnica desta entrega depende do CI final no SHA publicado e permanece limitada ao desenvolvimento isolado. O PR #5 continua Draft para revisão do responsável.

Continuam pendentes a validação hospedada com JWT real/Data API/SSR e os Advisors, a coordenação dos leitores legados e o tratamento/decisão dos riscos de ferramentas. Nenhuma autorização de aplicação remota, produção, merge ou Incremento E decorre deste parecer.

### Resultados complementares conferidos

A rodada 47403451955, SHA d57161a419b6c9b1065dfcc6b06ed3da78e4608e, aprovou 25 verificações SQL adicionais com L e 82 sem L (56 de D5/D6, 25 adicionais e uma comparação de preservação). Os papéis foram exercitados em sessões SQL anon/authenticated após a migration complementar. Também passaram 47 checkpoints novos de calendário/concorrência/rollback, as 29 regressões anteriores, 639 unitários, lint, typecheck, build e as quatro suítes visuais. A única falha global foi a formatação documental, corrigida na consolidação.

A demonstração visual alinha a competência anterior ainda aberta ao próximo corte de dezembro, distingue a mensalidade histórica já constituída e mostra a configuração futura de janeiro. Todos os dados são sintéticos, sem gravação. As 20 cenas financeiras devem ser novamente aprovadas no CI do commit final informado no PR #5; não substituem persistência hospedada.

Parecer limitado: implementação complementar apta para revisão final após o CI verde do SHA entregue. JWT real, Data API hospedada, SSR autenticado hospedado, Advisors, migração coordenada de leitores legados e riscos de ferramentas continuam pendentes para as etapas autorizadas correspondentes. Não há autorização de implantação, merge ou Incremento E.
