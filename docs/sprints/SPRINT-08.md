# SPRINT-08.md

## Sprint 08 - Ocupacao, localizacao e movimentacao assistencial

## Estado do documento

Sprint 08: CONCLUIDA FUNCIONALMENTE (2026-08-26) na branch `sprint/08-ocupacao-movimentacao-assistencial`, aguardando merge posterior na `main`.

Decisao arquitetural registrada como DEC-062.

## A. Objetivo oficial

Conectar o episodio assistencial (Sprint 07) a estrutura fisica hospitalar (Sprint 05) atraves de um fato operacional temporal — a ocupacao de leito — preservando tres distincoes conceituais centrais em todo o modelo, na aplicacao e nos testes:

- Leito cadastrado != leito ocupado: `hospital_beds.status` continua significando exclusivamente `active`/`inactive` (existencia estrutural); "LIVRE"/"OCUPADO" e SEMPRE derivado da presenca/ausencia de uma ocupacao ativa, nunca uma coluna no leito.
- Episodio != ocupacao: um episodio pode existir sem nenhum leito atribuido; nenhuma ocupacao e obrigatoria.
- Movimentacao != evolucao clinica: localizacao e um fato operacional do episodio, nunca inserida no texto de uma evolucao (`clinical_notes` nao foi alterada nesta sprint).

Fronteira central: o historico de ocupacao e a UNICA fonte das movimentacoes exibidas na interface — nenhum texto de movimentacao e digitado ou duplicado manualmente.

## B. Modelo de dados

Uma tabela publica nova, multi-tenant com `organization_id`/`hospital_id` obrigatorios e FK COMPOSTA `(hospital_id, organization_id) -> hospitals(id, organization_id)`:

- `public.bed_occupancies` (ocupacao de leito): FK COMPOSTA para `care_episodes(id, hospital_id)` e FK COMPOSTA para `hospital_beds(id, hospital_id)` — a combinacao das duas garante, em nivel de banco, que episodio e leito pertencem ao MESMO hospital. `started_at` (default `now()`), `ended_at` nulo enquanto ativa (`ended_at >= started_at` quando presente). `assigned_by` (default `auth.uid()`) e `ended_by` — este ultimo NUNCA recebe grant de UPDATE, sendo definido exclusivamente por trigger a partir de `auth.uid()`/`now()` no instante exato da liberacao.
- Dois indices unicos parciais (`where ended_at is null`) sao o mecanismo estrutural central da sprint: `bed_occupancies_bed_active_unique` garante que um leito nunca possui duas ocupacoes ativas simultaneas; `bed_occupancies_episode_active_unique` garante que um episodio nunca ocupa dois leitos ativos simultaneamente. Juntos, tambem sao o que torna a transferencia atomica: a nova ocupacao do mesmo episodio so pode ser inserida depois que a ocupacao de origem for encerrada.
- Mudanca aditiva em tabela pre-existente (sem alterar a migration original): `hospital_beds` recebe a constraint `unique (id, hospital_id)`, no mesmo padrao ja usado por `hospital_units`/`hospital_sectors` desde a Sprint 05 e necessaria para a FK composta acima.

Colunas comuns: `management_ref` (referencia publica opaca de 128 bits, 32 hex, unique + check, padrao DEC-057), `created_at`/`updated_at`. Nenhum DELETE fisico.

Invariantes no banco (migration de hardening `20260826040000`, incremental, aplicada apos o nucleo sem alterar retroativamente a migration original), com SQLSTATEs dedicados:

- `check_violation` (23514, mesmo codigo ja usado nas Sprints 05/06/07 para "vinculo indisponivel") - ocupacao criada fora de episodio aberto (`enforce_bed_occupancy_episode_open`) ou em leito inativo (`enforce_bed_occupancy_bed_active`).
- `23P05` - ocupacao encerrada e imutavel (trigger `block_ended_bed_occupancy_mutation`, bloqueia QUALQUER alteracao posterior a uma linha ja encerrada, incluindo tentativa de reabrir voltando `ended_at` para nulo).
- `23P06` - leito estrutural nao pode ser desativado enquanto ocupado (trigger `block_bed_deactivation_while_occupied`, adicionado sobre `hospital_beds` sem alterar sua migration original).
- Transferencia atomica: `public.transfer_episode_bed(target_episode_id, target_bed_id)` — funcao `SECURITY INVOKER` (nunca `SECURITY DEFINER`), roda inteiramente sob o papel e o RLS do usuario chamador. Encerra a ocupacao ativa do episodio (se houver) e insere a nova ocupacao no leito de destino dentro da mesma transacao de funcao; se nao havia ocupacao anterior, comporta-se como uma atribuicao simples.

## C. Autorizacao e capacidades

Um par de permissoes semanticas semeado (nenhum papel clinico novo — ver secao G):

- `bed_occupancy.read`/`bed_occupancy.manage` (escopos organization e hospital).
- organization_admin e hospital_admin: leitura e gestao. Auditores: somente leitura. `member`: nenhuma permissao de ocupacao. `platform_admin`: sem bypass.

`public.get_effective_hospital_capabilities` estendida (drop + recreate, semantica dos quinze booleanos anteriores preservada) com `can_read_bed_occupancy`, `can_manage_bed_occupancy` — totalizando DEZESSETE booleanos. Permanece `SECURITY INVOKER`, `search_path` vazio, sempre uma linha. O resolver `resolveActiveHospitalCapabilities()` passou a validar dezessete booleanos com Zod estrito.

## D. RLS

RLS habilitado em `bed_occupancies` com privilegios base zerados e grants minimos:

- SELECT de tabela; INSERT de `organization_id`/`hospital_id`/`episode_id`/`bed_id`; UPDATE somente de `ended_at` (`ended_by` nunca recebe grant, exclusivamente trigger-managed; o valor de `ended_at` enviado pelo cliente e sempre substituido por `now()` no servidor).
- Policies fail-closed por permissao explicita via funcoes `app_private` existentes (Sprint 03A); INSERT exige adicionalmente hospital ativo visivel sob RLS. Nenhuma policy para anon; nenhum `USING (true)`; nenhum bypass de `platform_admin`.
- SECURITY INVOKER por construcao, incluindo a RPC de transferencia: NENHUMA funcao SECURITY DEFINER nova foi criada nesta sprint. Comportamento observado e documentado: como os triggers de integridade (que consultam `care_episodes`/`hospital_beds` sob o RLS do chamador) rodam ANTES da checagem RLS de INSERT em `bed_occupancies`, um usuario sem `care_episodes.read`/`hospital_structure.read` recebe `check_violation` (episodio/leito "invisiveis" equivalem a inexistentes) em vez de `42501` — o resultado pratico (mutacao sempre rejeitada) e identico, mesmo principio fail-closed ja usado nas Sprints 05/07.

## E. Aplicacao

- Resolver server-side (`src/lib/auth/bed-occupancy.ts`), gate por capacidade de LEITURA antes de qualquer consulta, Zod estrito por linha, hospital SEMPRE derivado de `resolveActiveHospitalCapabilities()`, fail-closed integral. `management_ref` de leito e exposto apenas a quem possui `canManageBedOccupancy` (necessario para montar os seletores de atribuicao/transferencia); leitores recebem `null` — diferente da Sprint 07, aqui a exposicao segue a capacidade de GESTAO do proprio dominio de ocupacao, nao a de leitura.
- `resolveHospitalOccupancyMap()`: arvore unidade -> setor -> leito (somente itens ATIVOS) com status `LIVRE`/`OCUPADO` derivado de `bed_occupancies`; nome do paciente aparece apenas se a linha de `hospital_patients` tambem for visivel sob RLS ao chamador (sem checagem de permissao adicional na aplicacao: a ausencia de `patients.read` simplesmente nao traz o nome, via LEFT JOIN em memoria).
- `resolveEpisodeOccupancy(episodeRef)`: localizacao atual (ocupacao com `ended_at` nulo) e historico completo do episodio, com nomes de unidade/setor/leito resolvidos.
- `resolveHospitalAvailableBeds()`: leitos ATIVOS sem ocupacao ativa no momento, para os seletores de atribuicao/transferencia.
- Server Actions (`src/app/(protected)/painel/assistencia/ocupacao/actions.ts`): `assignEpisodeToBedAction`, `transferEpisodeBedAction`, `releaseEpisodeBedAction`. Cliente envia SOMENTE `episodeRef`/`bedRef`/`targetBedRef` (referencias opacas); `episodeId`/`bedId` internos SEMPRE resolvidos no servidor, nunca aceitos como UUID do cliente. Hospital/organizacao SEMPRE do gate `requireManage(...)`. A transferencia chama a RPC `transfer_episode_bed` (uma unica operacao atomica), nunca dois statements soltos. Nenhum DELETE. Erros do banco traduzidos sem vazar detalhe interno (23505 leito/episodio ja ocupado, 23514 episodio fechado/leito inativo, 42501 negado).
- Paginas (`force-dynamic`, `requirePortalAccess()` antes do resolver): mapa `/painel/assistencia/ocupacao` (arvore unidade -> setor -> leito com status e, quando ocupado, paciente e horario de inicio). Link "Ocupação" no painel condicionado a `canReadBedOccupancy`. A pagina do paciente (Sprint 07) foi integrada SEM remodelar `clinical_notes`: aba "Resumo clínico" ganhou a secao "Localização atual" (unidade/setor/leito/desde, ou "Sem leito atribuído."); aba "Episódios" ganha, por episodio aberto, a localizacao atual, os controles de atribuir/transferir/liberar (gated por `canManageBedOccupancy`) e o historico de movimentacoes DERIVADO de `bed_occupancies` (nunca texto duplicado manualmente); episodio fechado mostra somente o historico, sem controles.

## F. Auditoria

- Autoria e tempo registrados em cada linha (`assigned_by`/`started_at`, mais `ended_by`/`ended_at` exclusivamente trigger-managed).
- Trilha transacional de eventos administrativos (`administrative_audit_events`) NAO foi estendida a ocupacao nesta sprint: mesmo regime das Sprints 05/06/07 (DEC-059, DEC-060, DEC-061). Reavaliacao na Sprint 20.

## G. Itens conscientemente diferidos ou pendentes

- **RBAC clinico proprio**: esta sprint reutiliza o RBAC institucional existente (organization_admin/hospital_admin gerenciam, auditor le, member nada), mesma limitacao ja registrada na Sprint 07 (DEC-061).
- Encerramento automatico da ocupacao ao fechar o episodio: NAO existe cascata — um episodio pode fechar com uma ocupacao ainda ativa (a liberacao e uma acao operacional independente, deliberadamente sem acoplamento automatico, no mesmo espirito do "sem cascata automatica" da Sprint 07 para rascunhos pendentes).
- Historico de ocupacao cross-episodio por leito (visao "quem ja passou por este leito"): a Sprint 08 expõe o historico por EPISODIO; uma visao por LEITO fica para sprint futura.
- Linha do tempo unificada (evolucoes + movimentacoes no mesmo fluxo cronologico): Sprint 09.
- Alocacao/reserva antecipada de leito, previsao de alta, gestao de limpeza/higienizacao entre ocupacoes: fora do escopo.

## H. Testes

- Unitarios: 754 aprovados (52 arquivos), incluindo `sprint-08-static-security.test.ts` (revisao estatica: migrations, resolver, actions, paginas — sem `service_role`, sem `auth.users`, sem SQL dinamico, sem bypass de platform_admin, grants minimos, SQLSTATEs dedicados, transferencia via RPC) e `bed-occupancy-actions.test.ts` (Server Actions com Supabase mockado: entrada invalida rejeitada antes do gate, capacidade ausente nega antes do banco, hospitalId/organizationId SEMPRE do gate mesmo com tentativa de injecao via FormData, episodeId/bedId sempre resolvidos no servidor, transferencia usa a RPC, erros do banco mapeados sem vazar detalhe interno). Suites 04A/04B, `auth-capabilities` e os testes pgTAP 001/011/012/013 atualizados legitimamente para o contrato de dezessete capacidades.
- pgTAP: 588 verificacoes no total (585 aprovadas; novo `014-sprint-08-bed-occupancy.test.sql` com 55 verificacoes proprias, 100% aprovado): estrutura, RLS, grants minimos (sem DELETE; `ended_by`/`assigned_by`/`bed_id`/`episode_id` sem grant de UPDATE), FKs compostas, os dois indices unicos parciais, episodio aberto aceita leito ativo, episodio fechado e leito inativo rejeitam, um leito nunca possui duas ocupacoes ativas, um episodio nunca ocupa dois leitos ativos, transferencia atomica encerra a origem e abre o destino numa unica operacao com historico preservado, ocupacao encerrada e imutavel, liberacao encerra a ocupacao ativa, leito ocupado nao pode ser desativado, isolamento entre hospitais e organizacoes, capacidades por papel (member negado, auditor leitura, hospital_admin/organization_admin gestao, platform_admin sem bypass), `management_ref` sem autorizacao nao concede acesso.
- Contaminacao local conhecida e NAO relacionada a Sprint 08 (mesma causa documentada nas Sprints 05/06/07): fixtures E2E preexistentes no banco local fazem `000-baseline` (verificacao 2) e `003-sprint-03a-rls` (verificacoes 21-22) falharem por contagem absoluta; `db:reset` resolveria mas foi deliberadamente NAO executado para preservar as fixtures reutilizadas pelo E2E. O teste pgTAP 014 proprio da Sprint 08 permanece 100% aprovado.

## I. E2E em navegador real

Chromium headless via CDP (WebSocket/fetch nativos do Node 24, sem dependencia nova instalada), contra o BUILD DE PRODUCAO local (`next build` + `next start`) com hidratacao real, autenticado como `orgadmin-a-e2e@local.test` (fixture fictícia pre-existente, organization_admin da Instituicao E2E A). 18 de 18 verificacoes aprovadas em sessao unica com reload completo apos cada mutacao relevante:

- login, link "Ocupação" visivel no painel;
- criacao de unidade, setor e dois leitos ativos ficticios pela interface de estrutura institucional (`/painel/admin/estrutura`), fixture minima necessaria para o cenario (as fixtures E2E pre-existentes nao possuiam nenhum leito ativo);
- cadastro de paciente e abertura de episodio; episodio aberto mostra "Sem leito atribuído." antes de qualquer atribuicao;
- atribuicao de leito pela interface; apos reload, o episodio mostra a localizacao correta e o mapa de ocupacao mostra o leito como OCUPADO; o resumo clinico do paciente mostra a localizacao atual;
- transferencia para o segundo leito pela interface; apos reload, a localizacao atual e o novo leito, o mapa mostra o leito de origem LIVRE e o de destino OCUPADO, e o historico de movimentacoes mostra os dois leitos;
- liberacao do leito pela interface; apos reload, o episodio volta a mostrar "Sem leito atribuído.", o mapa mostra ambos os leitos LIVRES, e o historico de movimentacoes permanece preservado (nao e apagado pela liberacao).

Escopo conscientemente reduzido frente ao roteiro completo: os cenarios de seguranca por papel em navegador (auditor leitura-apenas, member negado, isolamento cross-hospital Hospital A2 nao ve ocupacao do A1) NAO foram exercitados em navegador nesta sprint pela mesma razao ja registrada na Sprint 07 — as senhas dos demais usuarios fictícios E2E pre-existentes sao desconhecidas e a instrucao de execucao proibiu redefini-las sem autorizacao explicita adicional. Essa cobertura existe de forma equivalente no pgTAP 014 (isolamento hospitalar e organizacional, member negado, auditor leitura-apenas, ausencia de bypass de platform_admin, todas as 55 verificacoes aprovadas), que exerce exatamente as mesmas policies de RLS que o navegador exerceria.

Fixtures de teste (`e2e-s08-*`: unidade, setor, dois leitos, paciente, episodio, ocupacoes) integralmente removidas ao final, em ordem de FK (ocupacoes -> episodios -> pacientes -> leitos -> setores -> unidades), com contagem zerada conferida no banco; fixtures E2E pre-existentes (hospitais/organizacoes E2E das sprints anteriores) preservadas intactas.

## J. Criterio de encerramento

Atendido: ocupacao de leito com isolamento multi-tenant comprovado em pgTAP e em E2E real como gestor institucional; ciclo de vida completo validado ponta a ponta (atribuicao -> transferencia atomica -> liberacao; leito ocupado nunca aceita segunda ocupacao ativa; leito ocupado nunca e desativado); autorizacao semantica server-side com RLS como barreira final; `management_ref` nunca concede autorizacao; lint/typecheck/testes/build/db:lint verdes. Ressalva: a cobertura E2E de RBAC por papel e de isolamento cross-tenant em navegador real fica registrada como pendente de senha/autorizacao (secao I), coberta equivalentemente por pgTAP — mesma ressalva ja registrada na Sprint 07. Sprint 09 NAO foi iniciada.

## K. Fora do escopo

- Diagnostico, CID, triagem, prescricao, medicamentos, exames, sinais vitais estruturados: inalterado desde a Sprint 07.
- Alta estruturada, transferencia entre hospitais, reserva antecipada de leito, gestao de limpeza/higienizacao.
- Linha do tempo unificada de evolucoes e movimentacoes (Sprint 09); visao de historico de ocupacao por LEITO (cross-episodio).
- RBAC clinico proprio (papeis por categoria profissional e validacao de credencial) — ver secao G.
