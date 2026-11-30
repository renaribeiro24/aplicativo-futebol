# Integrantes — Incremento D: gestão financeira e isenções

## Escopo e estado

Branch: `feat/members-financial`, criada a partir de C `5d1c4346d57dd57c4f1bf9f5547302b34a7bbedb`. A/B/C e suas evidências foram preservados. Incremento E não iniciado.

O executor local permaneceu indisponível. Seu worktree não pôde ser inspecionado e não foi alterado. Edição feita pela integração GitHub com commits descendentes e ref condicionada ao HEAD esperado, sem force push. Verificação em GitHub Actions, PostgreSQL descartável sem portas/rede e navegador local ao runner.

Migration preparada: `20261130184730_member_financial.sql`, nome gerado por Supabase CLI no workflow 46487959511. Não altera migrations anteriores, não faz seed/backfill, não modifica registros existentes nem constitui obrigações ao instalar. Requer A/B/C; L não é dependência. Nenhuma migration foi aplicada remotamente nesta entrega.

## Decisões funcionais aprovadas

O responsável confirmou nesta execução:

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
