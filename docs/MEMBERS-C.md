# Integrantes — Incremento C: convidados por partida e histórico esportivo

## Estado e base

Implementação para revisão isolada na branch `feat/members-guests-history`, preservando B `568cbf44af698938303d85e8cec3ba658ec95236` e A. A branch existente não foi recriada. Nenhuma alteração em develop/main, aplicação remota, merge, envio real de e-mail ou deploy produtivo foi executado. Incremento D não iniciado.

O executor local permaneceu indisponível na retomada. Seu worktree não pôde ser inspecionado e não foi alterado. A edição foi feita pela integração GitHub, com commits descendentes e atualização da ref condicionada ao HEAD esperado; a validação utilizou GitHub Actions e PostgreSQL descartável. Não se presume ausência de trabalho recuperável naquele executor.

## C1 — Participação ocasional

Migration preparada: `supabase/migrations/20261130175605_member_guests_history.sql`. O nome foi gerado oficialmente por Supabase CLI no workflow 46478690905. Não altera migrations anteriores. Requer A/B; validada com e sem L.

As tabelas privadas sport_codes, occasional_attendance, sport_invitations, sport_identity_links, sport_event_roots, sport_revisions, sport_receipts e sport_audit têm RLS e nenhum acesso direto concedido a clientes. A RPC pública sport_command é SECURITY INVOKER; sua implementação privada SECURITY DEFINER usa app_executor, search_path vazio, validação de identidade, grupo, papel ativo e payload limitado. Não acrescenta acesso ao schema Auth: reutiliza a ponte de e-mail confirmado de B.

Cadastro rápido cria identidade sem conta (user_id explicitamente null), escopo do grupo e participação somente na partida. Reuso de histórico exige seleção explícita no mesmo grupo. Convite de conta usa um código funcional gerado voluntariamente pela própria conta e compartilhado com o gestor: não é UUID de Auth, diretório de e-mails ou credencial de sessão. O destinatário aceita explicitamente em /participations. GET não aceita convites. Nenhum serviço externo, nova chave ou envio de e-mail é necessário.

Convidado acessa somente sua caixa de convites, com informações mínimas da partida; local é informado após aceite. Não ganha elenco, contatos, configurações, outras partidas ou group_members. Quem já tem vínculo permanente, inclusive inativo, deve usar os fluxos de B; C não fornece retorno alternativo.

match_attendance permanece para integrantes permanentes. Trigger compartilhado considera presenças permanentes e ocasionais, identidade consolidada e capacidade. Operações por partida bloqueiam partida antes do grupo; autorização é reavaliada após espera. Recibos por ator/request e hash de payload tornam retries idempotentes. Cancelamento/restauração exigem justificativa; restauração usa o registro original, revalida capacidade e não restaura eventos anulados automaticamente. Cancelamento com eventos válidos exige corrigir os eventos primeiro.

O caminho legado add_guest_once não cria novos convidados permanentes após C. Replays de recibos anteriores continuam funcionando; registros antigos são preservados. Esta mudança exige implantação coordenada de código e migration, não liberação isolada de SQL no ambiente hospedado.

## C2 — Histórico esportivo

Eventos de gol/assistência têm raiz e revisões append-only, autoria, horário, justificativa e versão esperada. Correção não apaga o original. Retry concorrente cria um evento; correções concorrentes têm um vencedor. Contagem usa somente a revisão válida mais recente.

Partidas disputadas contam confirmações em jogos explicitamente concluídos, sem inventar resultados antigos. Eventos de partidas canceladas ficam auditados mas não entram nos totais. A interface distingue ausência de eventos registrados de estatísticas históricas conhecidas. Não há geração automática de partidas.

## C3 — Identidade e interface

Associação é exclusiva de owner/admin, por seleção explícita da origem do próprio grupo e código da conta definitiva. Registra ator, data e motivo. Vínculo vigente único, versão esperada e verificação de participações conflitantes impedem associação duplicada. Correção encerra vínculo anterior e cria outro auditável, sem copiar eventos. Estatísticas usam identidade canônica; admissão posterior por B não duplica os eventos.

Rotas: /groups/[slug]/matches, /groups/[slug]/matches/[match], /groups/[slug]/guests e /participations. Histórico administrativo restrito a gestores; apresentação esportiva autorizada para integrantes ativos. Dashboard e página do grupo apontam aos novos fluxos. Server Actions validam campos, autenticam usuário e obtêm o grupo no servidor; não confiam em papel ou grupo enviados pelo formulário. Respostas de erro, nulas ou malformadas não geram sucesso. Request id só muda após sucesso confirmado.

Tipos da RPC foram gerados pela CLI a partir do esquema isolado em src/types/database.sports.types.ts. Não se afirma paridade com o banco hospedado.

## Evidências isoladas

Execução de referência: [46482820306](https://github.com/renaribeiro24/aplicativo-futebol/actions/runs/46482820306), commit `1fc2d7b7231a71d9cadb9f35827b25f8e0c53624`. A revisão final de documentação e formatação deve repetir o workflow no commit publicado; seu SHA é obtido diretamente no checkout/relatórios do Actions, sem atribuir ao commit final o resultado histórico.

- SQL C sobre baseline de oito migrations + A/B, sem L: 36 verificações PASS.
- SQL C com L + A/B: 36 verificações PASS.
- Concorrência C: 7 cenários PASS.
- Regressões anteriores, A/B/L: PASS no mesmo workflow.
- Rollback DDL, definição legada e preservação de registros: PASS.
- Unitários: 582 PASS, 40 arquivos.
- Lint, typecheck e build: PASS.
- Interface C: 4 combinações, 20 cenários PASS.
- Demonstrações herdadas de localização e B: PASS.
- JWT real / HTTP Data API / SSR autenticado hospedado: NÃO EXECUTADOS.

Concorrência: última vaga permanente/ocasional com rollback; cadastro repetido; aceite repetido sem admissão permanente; evento repetido; correção versionada; vínculo de identidade concorrente; administrador autorizado e gestor rebaixado durante espera recusado.

SQL utiliza sessões de papéis PostgreSQL com claims sintéticas, não JWT real. PostgreSQL descartável 17.6, Node 24.22.3, npm 11.19.1, Next.js 16.4.6 e Playwright 1.62.1 no runner. Nenhuma dependência da aplicação foi adicionada ou atualizada por C.

A demonstração /dev/sports-preview requer SPORT_UI_DEMO=1 e ambiente não production. Fixtures visuais identificadas como sintéticas, submissões desabilitadas e navegador limitado a GET local; não comprovam persistência autenticada. Screenshots e report.json (com GITHUB_SHA) ficam no artefato isolated-sports-c-ui do workflow. Cobertura: desktop/celular × claro/escuro, cadastro/reuso/convite/restauração, eventos/correção, associação, jogador sem ações administrativas e caixa de convites. Sem overflow horizontal, erros de página ou requisições inesperadas nos cenários automatizados.

## Dependências e limitações

Inventário histórico de B preservado em MEMBERS-B-DEPENDENCIES.md. Auditoria atual: 14 alertas de desenvolvimento (13 moderados, 1 alto), zero em npm audit --omit=dev. Alto: body-parser abaixo de 2.4.0. Moderados: cadeias shadcn/ts-morph/minimatch, typescript-eslint, fast-uri, hono e @hono/node-server. Atualizações disponíveis exigem trabalho específico com regressão; C não usa audit fix --force nem presume aceite de risco. Mitigação: ferramentas isoladas, sem exposição de servidores de desenvolvimento nem execução de entradas não confiáveis.

Formatação estrita dos arquivos revisados é obrigatória no workflow final. A verificação global ainda registra duas pendências documentais preexistentes em STAGE0032.md e STAGE0032-UI-CHECKLIST.md, mantidas fora do escopo. Isso não deve ser descrito como aprovação global de formatação.

Sem teste de JWT real, PostgREST hospedado, SSR autenticado hospedado ou Advisor remoto nesta entrega. Leituras de histórico ainda não têm paginação; avaliar volume e limites antes de liberação pública. Conferência humana visual/acessibilidade completa continua recomendada além das verificações de navegador.

## Plano de homologação e recuperação

1. Revisar PR Draft de C para feat/members-management e execução completa no SHA final.
2. Em pilha Supabase descartável, aplicar dependências aprovadas e C, gerar tipos, executar Auth real, Data API e SSR com contas sintéticas de todos os papéis; verificar claims, grants e paridade.
3. Revisar catálogo, Advisors, backup verificável e compatibilidade legada antes de solicitar autorização separada para qualquer aplicação hospedada.
4. Não liberar interfaces dependentes de C antes de esquema compatível. Ambientes sem RPC apresentam funcionalidade em preparação, sem falsa persistência.
5. Transação de migration falha integralmente em erro. Os testes comprovam rollback em banco descartável; não há down migration destrutiva autorizada. Após dados reais, preferir correção futura revisada e recuperação de backup validado, nunca exclusão automática de históricos.
6. Preservar A/B e L; não aplicar nenhuma migration remotamente nesta entrega.

Parecer: implementação preparada e validada para revisão de desenvolvimento isolado. Não equivale a homologação hospedada nem autoriza merge, produção ou Incremento D.
