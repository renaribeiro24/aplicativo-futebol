# Integrantes — Incremento D: gestão financeira e isenções

## Preparação e diagnóstico

Base obrigatória preservada: C 5d1c4346d57dd57c4f1bf9f5547302b34a7bbedb. Branch feat/members-financial criada a partir dessa base. Executor local indisponível; worktree inacessível não modificado. Edição via integração GitHub e verificação em Actions isolado, sem conexões a banco remoto.

Reutilizar member_billing_terms, períodos de participação de A/B, preços mensais/avulsos de group_pricing_policies, presenças permanentes e occasional_attendance de C. Preço de convidado precisa de vigência própria: não copiar casual_amount_cents automaticamente. Valores em centavos, sem defaults.

Regras aprovadas em resposta do responsável nesta execução: mensalidade integral quando período ativo e modalidade monthly cobrem o primeiro dia da competência, sem pró-rata; avulso/convidado por confirmação em partida concluída; vencimento por partida explicitamente informado pelo gestor. Constituição somente manual, sem rotinas ou débitos retroativos automáticos. Sem baixa de pagamento, multas, cobrança externa ou cancelamento automático.

Entrega em preparação. Nenhuma migration aplicada remotamente; nenhum envio real, deploy, merge ou alteração em develop/main. Incremento E não iniciado.
