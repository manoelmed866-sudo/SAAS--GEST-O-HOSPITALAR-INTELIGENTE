# SPRINT_STATUS.md

## Status das sprints

Este arquivo acompanha o estado macro do plano de desenvolvimento.

As sprints constroem progressivamente a Visao Funcional Completa. A Primeira Versao Operacional sera um recorte integrado e validavel, nao o limite final do produto.

| Etapa | Nome | Status |
| --- | --- | --- |
| Sprint 00 | Documentacao permanente | Concluída |
| Sprint 01 | Fundacao visual e tecnica inicial | Concluída |
| Sprint 02 | Fundacao local do banco e migracoes | Concluída |
| Sprint 03 | Autenticacao, contexto institucional e extensao visual autenticada | Concluída |
| Sprint 04 | Administracao, governanca e design system autenticado inicial | Concluída |
| Sprint 05 | Cadastro institucional hospitalar | Concluída |
| Sprint 06 | Rede de referencia e comunicacao institucional | Concluída funcionalmente (aguardando merge) |
| Sprint 07 | Episodios assistenciais | Concluída |
| Sprint 08 | Mapa do hospital | Concluída |
| Sprint 09 | Workspace assistencial, navegacao clinica e linha do tempo | Concluída |
| Sprint 10 | Sinais vitais e monitorizacao clinica | Concluída (integrada na main) |
| Sprint 11 | Exames laboratoriais e resultados | Concluída (integrada na main) |
| Sprint 12 | Versionamento de protocolos | Pendente |
| Sprint 13 | Execucao de protocolos e historico longitudinal | Pendente |
| Sprint 14 | Gestao clinica e linha do tempo sem automacao decisoria | Pendente |
| Sprint 15 | Exames, diagnostico e evolucoes assistenciais | Pendente |
| Sprint 16 | Medicamentos, insumos e recursos | Pendente |
| Sprint 17 | Operacao hospitalar | Pendente |
| Sprint 18 | Indicadores | Pendente |
| Sprint 19 | Alertas | Pendente |
| Sprint 20 | Auditoria, logs e seguranca ampliada | Pendente |
| Sprint 21 | Testes integrados e hardening | Pendente |
| Sprint 22 | Auditoria interna da versao candidata | Pendente |
| Auditoria Claude | Revisao externa de arquitetura, seguranca e escopo | Pendente |

## Regra de atualizacao

- A Sprint 00 permanece concluida apos validacao documental de Manoel Neto.
- Nenhuma sprint deve ser marcada como concluida sem validacao.
- Nenhuma sprint futura deve ser iniciada sem autorizacao explicita.

## Observacao sobre o modulo Inicio

O modulo Inicio sera a central de comando e apresentacao resumida da plataforma. Ele sera implementado progressivamente durante as sprints dos demais modulos e consolidado na Sprint 20, quando indicadores e alertas estiverem disponiveis.

## Observacao sobre historico, evolucoes e acesso

Historico longitudinal, linha do tempo, evolucoes assistenciais, complementacao, retificacao, matriz de acesso e areas de trabalho por perfil foram documentados na Sprint 00 para implementacao futura. A Sprint 01 foi concluida sem implementar modulos clinicos.

## Observacao sobre Sprint 01

- Todas as validacoes funcionais da fundacao tecnica passaram: lint, typecheck, testes, build, check, pagina inicial HTTP 200 e rota inexistente HTTP 404.
- A Sprint 01 foi concluida com 6 arquivos de teste e 14 testes aprovados.
- Ha ressalva de seguranca transitiva documentada em `KNOWN_ISSUES.md`: CVE-2026-41305 / GHSA-qx2v-qp2m-jg93 em PostCSS abaixo de 8.5.10, via dependencia privada/transitiva do Next.js 16.2.10.
- A Sprint 02 foi realinhada posteriormente para fundacao local do banco e migracoes.

## Observacao sobre Sprint 02

- A Sprint 02 foi concluida apos validacao tecnica.
- A Sprint 02 estabeleceu a fundacao local do banco PostgreSQL por meio do Supabase local e migracoes reproduziveis.
- Docker Desktop 29.6.1 e Docker Compose 5.2.0 foram utilizados na validacao local.
- Supabase CLI 2.109.1 foi instalada como dependencia de desenvolvimento local em versao exata.
- Start e status local foram aprovados.
- A migracao baseline foi aplicada.
- O reset local foi aprovado.
- O lint SQL foi aprovado.
- 1 arquivo SQL e 3 testes pgTAP foram aprovados.
- `src/types/database.types.ts` foi gerado pela Supabase CLI.
- Lint, typecheck, 14 testes da aplicacao, build e check foram aprovados.
- Os servicos locais foram encerrados apos a validacao.
- Nenhuma tabela de dominio foi criada e nenhum dado real foi utilizado.
- O design system permanece como trilha transversal do produto, sem ser removido do planejamento.
- A Sprint 03 permanece sem implementacao funcional.

## Observacao sobre Sprint 03

- A Sprint 03 foi aberta em modo de planejamento tecnico e entrou em execucao pela Sprint 03A.
- O planejamento adota `organization` como nome tecnico canonico e Instituicao como termo principal de interface e documentacao voltada ao usuario.
- O planejamento aprova modelo institucional com organizations, hospitals, profiles, vinculos institucionais, vinculos hospitalares, papeis, permissoes, contexto ativo validado, convites institucionais, confirmacao de e-mail e RLS por padrao.
- Papeis minimos aprovados: `platform_admin`, `organization_admin`, `hospital_admin`, `auditor` e `member`.
- Cadastro publico fica bloqueado na primeira implementacao; usuarios comuns entram por convite institucional.
- Sprint 03A esta concluida: modelo institucional, memberships, papeis, permissoes, funcoes privadas, RLS, grants e testes pgTAP foram implementados.
- Sprint 03A criou 11 tabelas publicas, 4 migracoes, schema privado `app_private`, funcoes booleanas de autorizacao, papeis e permissoes relacionais, RLS nas 11 tabelas, grants minimos, sem `DELETE`, sem politicas para `anon`, sem `platform_admin` semeado e sem trigger em `auth.users`.
- Validacao local da Sprint 03A concluida: `db:reset`, `db:lint`, `db:test`, geracao de tipos, lint, typecheck, testes da aplicacao, build e check completo aprovados.
- Resultado validado da Sprint 03A: 4 arquivos SQL e 70 verificacoes pgTAP aprovadas; 6 arquivos de testes da aplicacao e 14 testes aprovados.
- `src/types/database.types.ts` foi regenerado pela Supabase CLI.
- Supabase local foi encerrado apos a validacao e `docker ps` foi validado sem conteineres em execucao.
- Nenhuma tabela clinica, dado real, dado clinico, usuario real, credencial versionada ou projeto Supabase remoto foi criado.
- Sprint 03B foi concluida e versionada: infraestrutura Supabase SSR, validacao publica de ambiente, clientes tipados, cookies e Proxy de renovacao de sessao.
- Sprint 03B nao implementou login, logout, protecao de rotas, redirecionamentos, convites, usuarios, contexto ativo, APIs de negocio, novas tabelas ou novas migracoes.
- Validacao tecnica da Sprint 03B: lint, typecheck, 11 arquivos de testes, 43 testes, build sem `.env.local` e check completo aprovados.
- Auditorias npm da Sprint 03B mantem apenas a vulnerabilidade moderada ja conhecida de PostCSS via Next.js, sem vulnerabilidade alta ou critica nova.
- Sprint 03C foi implementada e validada localmente: autenticacao por e-mail e senha, logout, rota protegida `/painel`, pagina de acesso negado, redirecionamento seguro e validacao de usuario com perfil/vinculo ativo.
- Sprint 03C nao implementa cadastro publico, convites, recuperacao de senha, confirmacao de e-mail funcional, MFA, contexto institucional ativo, selecao de instituicao, selecao de hospital, novas tabelas, migracoes, APIs de negocio ou modulos clinicos.
- Validacao da Sprint 03C confirmou bloqueio por profile inativo, bloqueio por vinculo invalido, acesso institucional valido e acesso hospitalar valido, todos validados por RLS no banco e no servidor.
- Defeito corrigido na Sprint 03C: a consulta hospitalar em `src/lib/auth/access.ts` embutia `organizations!inner`, cuja leitura e negada por RLS a usuario hospital-only sem papel organizacional, negando indevidamente acesso a `/painel`. A correcao removeu apenas esse embed e o filtro de status de organization associado, sem alterar RLS, migracoes ou ampliar permissoes; a exigencia de organization ativa permanece garantida transitivamente pela funcao de permissao hospitalar.
- Validacao manual end-to-end da Sprint 03C aprovada: usuario hospital-only autenticado chegou a `/painel` sem redirecionamento para `/acesso-negado` e sem tela de erro.
- Resultado validado da Sprint 03C: 76 testes unitarios e 73 verificacoes pgTAP aprovados, incluindo novo teste pgTAP de regressao de acesso hospitalar; lint, typecheck, build, `db:lint` e `db:test` aprovados.
- Vulnerabilidade moderada transitiva ja conhecida de PostCSS via Next.js permanece acompanhada em `KNOWN_ISSUES.md`; `npm audit fix --force` continua proibido por causar downgrade forcado do Next.js.
- Sprint 03D1 concluida como checkpoint independente: inventario server-side de organizations e hospitals autorizados em `src/lib/auth/context.ts`, com o RLS da Sprint 03A como filtro definitivo e Opcao A sem migration.
- Sprint 03D1 nao criou UI, seletor, persistencia de contexto, papeis ativos, migration, RLS, grant, papel ou permissao; usa apenas o cliente Supabase server-side autenticado, sem service role.
- O inventario retorna `{ status: "success", inventory }` ou `{ status: "error" }`, sem dados parciais em erro; usuario hospital-only pode ter `organizations` vazio e `hospitals` preenchido, e `hospitalCount` deriva de `hospitals.length`.
- Resultado validado da Sprint 03D1: 84 testes unitarios e 83 verificacoes pgTAP aprovados; lint, typecheck, build, `db:lint` e `db:test` aprovados, incluindo novo teste pgTAP de inventario de contexto.
- Sprint 03D3 concluida como checkpoint independente: mecanismo seguro de contexto institucional ativo baseado no cookie `ghi_active_context`, com payload minimo `organizationId`, `hospitalId` e `v: 1`, `httpOnly`, `SameSite=Lax`, `Secure` em producao, `path` `/painel` e duracao de 12 horas.
- O cookie e apenas um ponteiro e nunca a fonte de autorizacao: `validateActiveContext` e `resolveActiveContext` revalidam o contexto no servidor sob RLS, consultando `hospitals` com filtros de `id`, `organization_id` e `status = 'active'`, sem service role.
- Definidos quatro estados discriminados `active`, `absent`, `invalid` e `error`: erro tecnico nao apaga automaticamente o contexto, contexto invalido nao e tratado como erro tecnico, e nunca ha contexto parcial. O `logoutAction` limpa o cookie sempre, antes de qualquer redirect ou erro do `signOut`.
- Confirmado sob RLS que papel hospitalar revogado com vinculo ativo e sem papel organizacional retorna 0 linhas, sem exigir correcao em TypeScript, migration ou RLS.
- Resultado validado da Sprint 03D3: 117 testes unitarios e 94 verificacoes pgTAP aprovados; lint, typecheck, build, `db:lint` e `db:test` aprovados. Nenhuma migration criada e nenhuma ampliacao de RLS, grants, roles ou permissions; nenhuma UI ou seletor criado.
- Sprint 03D2 concluida como checkpoint independente: rota protegida `/painel/selecionar-contexto` (Server Component `force-dynamic`) com link de entrada "Selecionar hospital" no painel, seletor visual de contexto e Server Action co-localizada.
- O seletor usa Client Component com `useActionState` e radiogroup, sem selecao automatica mesmo com um unico hospital, exigindo confirmacao explicita; suporta usuario hospital-only com `organizations` vazio sem inventar nome de organizacao.
- A pagina consome `getAuthorizedContextInventory()` sob RLS e renderiza estados distintos de selecao, inventario vazio e falha tecnica; a Server Action valida `organizationId:hospitalId` com Zod, revalida por `validateActiveContext`, grava o cookie apenas quando `active` e redireciona fixo para `/painel`, ignorando `next` do navegador.
- Sprint 03D2 nao criou dashboard contextual nem exibe o hospital ativo no painel; isso fica para a Sprint 03D4, que tambem revisara o texto antigo do painel sobre ainda nao existir contexto ativo.
- Nenhuma migration, RLS, grant, role ou permission foi alterada; nenhum service role, `localStorage` ou `sessionStorage`; nenhuma autorizacao depende do inventario renderizado.
- Validacao manual end-to-end da Sprint 03D2 aprovada com fixture ficticio efemero (removido ao final): login real, rota protegida, dois hospitais autorizados visiveis, hospital de outro tenant oculto, hospital-only funcionando, selecao repetida entre dois hospitais, logout e novo login e troca de contexto aprovados.
- Resultado validado da Sprint 03D2: 157 testes unitarios e 94 verificacoes pgTAP aprovados; lint, typecheck, build, `db:lint` e `db:test` aprovados.
- Sprint 03D4 concluida como checkpoint independente: o painel `/painel` passou a exibir o contexto hospitalar ativo, resolvendo o contexto apos o gate de acesso na ordem `requirePortalAccess()` e depois `resolveActiveContext()`, e renderizando distintamente os quatro estados `active`, `absent`, `invalid` e `error`.
- O tipo `ActiveContext` foi enriquecido com `hospitalCode` e `hospitalDisplayName`; nome e codigo vem exclusivamente da linha de `hospitals` revalidada sob RLS, nunca do cookie. `validateActiveContext` continua com uma unica consulta a `hospitals` (`id, organization_id, code, display_name`), sem segunda consulta e sem join de autorizacao; o cookie `ghi_active_context` permanece minimo, sem persistir nome ou codigo.
- No painel: `active` exibe "Plantao ativo", nome e codigo do hospital e o link "Trocar hospital"; `absent`, `invalid` e `error` sao tratados inline, sem redirect automatico; `error` permanece distinto e nao apaga o cookie; logout permanece em todos os estados; nenhum UUID e exibido e nenhuma organizacao e exigida para usuario hospital-only. O texto antigo do painel sobre ainda nao existir contexto ativo foi corrigido.
- Validacao E2E real da Sprint 03D4 aprovada com fixture ficticio efemero (removido integralmente ao final): login aprovado; estado `absent` aprovado; Hospital Alfa E2E exibido como ativo com nome e codigo corretos; Hospital Gama E2E de outro tenant oculto; troca de Alfa para Beta aprovada, com Alfa deixando de permanecer ativo; logout aprovado; novo login retornou ao estado `absent`. Estados `invalid` e `error` foram validados por testes automatizados, nao forcados manualmente.
- Resultado validado da Sprint 03D4: 176 testes unitarios e 94 verificacoes pgTAP aprovados; lint, typecheck, build, `db:lint` e `db:test` aprovados. Nenhuma migration, RLS, grant, role, permission ou Proxy foi alterada; nenhum modulo clinico foi criado. Decisao registrada como DEC-052.
- Sprint 03D5 concluida como checkpoint de encerramento tecnico da Sprint 03, exclusivamente documental: nao introduziu codigo, teste, migration, capabilities, alteracao de RLS/grants/roles/permissions/cookie/Proxy/paginas. A 03D5 nao tinha escopo oficial previo; os criterios da Sprint 03D ja haviam sido cumpridos por 03D1 a 03D4. Decisao registrada como DEC-053.
- Sprint 03 CONCLUIDA. Subfases concluidas: 03A (modelo institucional e RLS), 03B (clientes Supabase SSR e sessao), 03C (login, logout, rotas protegidas e acesso negado), 03D1 (inventario autorizado), 03D2 (seletor visual de contexto), 03D3 (cookie minimo e revalidacao de contexto), 03D4 (painel contextual com hospital ativo) e 03D5 (checkpoint de encerramento tecnico).
- Resultado consolidado da Sprint 03 no encerramento: 176 testes unitarios e 94 verificacoes pgTAP aprovados; lint, typecheck, build e `db:lint` aprovados; validacoes E2E das etapas 03D2 e 03D4 aprovadas; nenhum segredo versionado; nenhuma pendencia de fixture.
- Pendencias transferidas para a Sprint 04: resolucao de capacidades efetivas com uniao dos escopos de plataforma, organizacao e hospital; capacidades semanticas; gestao de usuarios e vinculos; gestao de papeis e permissoes; convites; interfaces administrativas; workspaces por perfil; design system autenticado; gates de modulos por capacidade.
- Sprint 04 e a proxima etapa e ainda nao foi iniciada; nenhuma capacidade efetiva foi implementada na Sprint 03.

## Observacao sobre Sprint 04

- Sprint 04 EM ANDAMENTO na branch `sprint/04-administracao-governanca` (criada a partir do merge da Sprint 03 na main).
- Sprint 04A CONCLUIDA: contrato SQL de capacidades efetivas do hospital ativo e consumidor server-side TypeScript.
  - Funcao `public.get_effective_hospital_capabilities(uuid)`, `SECURITY INVOKER`, une os tres escopos (plataforma, organizacao e hospital) por OR monotonica e devolve cinco booleanos semanticos: `canReadHospital`, `canReadMemberships`, `canManageMemberships`, `canReadAudit`, `canSwitchContext`.
  - Resolver `resolveActiveHospitalCapabilities()` sem argumentos; o hospital vem apenas do contexto ativo revalidado; validacao Zod estrita com array de tamanho 1; fail-closed em resposta malformada; nenhum codigo cru de permissao exposto. Tipos Supabase regenerados apenas para a nova funcao.
  - Capacidades efetivas disponiveis SOMENTE no servidor; nenhum painel ou interface consome as capacidades ainda; o cookie permanece minimo. Decisao registrada como DEC-054.
- Resultado validado da Sprint 04A: 227 testes unitarios e 115 verificacoes pgTAP aprovados; lint, typecheck, build e `db:lint` aprovados. Nenhuma policy, RLS ou grant de tabela foi alterado; nenhuma interface ou CRUD implementado; nenhum modulo clinico criado.
- Sprint 04B CONCLUIDA: primeiro consumo visual das capacidades entregue, com gate server-side demonstrado.
  - Helper `evaluateHospitalCapability(capability)` em `src/lib/auth/capability-gate.ts`: argumento restrito a `keyof HospitalCapabilities`, resultado discriminado `allowed`/`denied` (com o mesmo `ActiveContext`) e propagacao de `absent`/`invalid`/`error`; sem Supabase direto, sem cookie, sem redirect e sem devolver o mapa completo de capacidades.
  - Painel consome `resolveActiveHospitalCapabilities()` como fonte unica de contexto e capacidades; link "Gerenciar equipe" condicionado somente a `canManageMemberships`; "Trocar hospital" permanece incondicional no estado `active`; estados `active`/`absent`/`invalid`/`error` preservados.
  - Rota administrativa demonstrativa `/painel/admin/equipe` (Server Component `force-dynamic`): `requirePortalAccess()` e depois `evaluateHospitalCapability("canManageMemberships")`, com cinco estados renderizados; acesso direto por URL continua avaliado no servidor; a rota ainda NAO possui CRUD, formulario administrativo ou mutacao (reservados a 04C).
  - E2E assistido aprovado por fluxo HTTP real com sessoes isoladas: `member` sem link e negado por URL direta; `hospital_admin` com link e autorizado; logout validado; fixtures integralmente removidas com contagens finais zeradas.
  - Resultado validado da Sprint 04B: 292 testes unitarios e 115 verificacoes pgTAP aprovados; lint, typecheck, build e `db:lint` aprovados. Nenhuma migration, RPC, RLS, cookie ou Proxy alterado. Decisao registrada como DEC-055.
- Sprint 04C EM ANDAMENTO (administracao real de usuarios e vinculos).
- Sprint 04C.1 CONCLUIDA: listagem somente leitura da equipe do hospital ativo.
  - RPC `public.get_hospital_team(uuid)` SECURITY DEFINER com validacao interna explicita (perfil ativo + `hospital_memberships.read` por escopo hospitalar ou organizacional), fail-closed, sem bypass de platform_admin, sem auth.users, sem e-mail, sem UUID e sem role.code no retorno; EXECUTE somente para authenticated; RLS inalterada. Necessidade comprovada: SECURITY INVOKER herdaria o bloqueio de organization_memberships e nao atenderia ao hospital_admin. Decisao registrada como DEC-056.
  - Resolver `resolveActiveHospitalTeam()` sem argumentos: gate por `canReadMemberships` (denied sem RPC), Zod estrito, lista vazia valida, mesmo `ActiveContext` revalidado.
  - Painel passa a exibir "Ver equipe" por `canReadMemberships` (auditor enxerga; member nao); a pagina `/painel/admin/equipe` lista nome, status traduzido (Ativo/Suspenso/Pendente) e papeis amigaveis, sem CRUD, sem formulario administrativo e sem Server Action de dominio.
  - E2E assistido aprovado com tres perfis isolados: member sem link e negado por URL direta; hospital_auditor e hospital_admin autorizados com a listagem completa (suspended -> Suspenso, pending -> Pendente, revoked ausente); logout validado; fixtures integralmente removidas.
  - Resultado validado da Sprint 04C.1: 330 testes unitarios e 139 verificacoes pgTAP aprovados; lint, typecheck, build e `db:lint` aprovados.
- Sprint 04C.2 CONCLUIDA: suspensao e reativacao de vinculos hospitalares com auditoria transacional.
  - Referencia publica opaca `management_ref` (128 bits) em `hospital_memberships`: o UUID interno nunca trafega em HTML ou FormData; a referencia nao autoriza nada.
  - RPC unica `public.change_hospital_membership_status(uuid, text, text)`, SECURITY DEFINER com `search_path` vazio: autorizacao explicita fail-closed por `hospital_memberships.manage` (escopo hospitalar OU organizacional), lock por hospital, auto-suspensao bloqueada, ultimo administrador ativo protegido (checagem apos o lock), transicoes restritas a `active <-> suspended` (`pending` e `revoked` fora do escopo). Auditoria em `administrative_audit_events` na MESMA transacao, tabela sem nenhum acesso direto da aplicacao e com constraint de consistencia evento/transicao.
  - Hardening RPC-only: `UPDATE (status)` de `authenticated` em `hospital_memberships` revogado e policy `hospital_memberships_update_allowed` removida; a RPC e o unico caminho de alteracao de status. `organization_memberships` e tabelas de papeis intocadas.
  - Interface: `get_hospital_team` com metadados de acao somente para quem gerencia; controles cliente com confirmacao inline antes do envio; Server Action recebe apenas `managementRef` + `requestedStatus`. Nenhuma exclusao, revogacao, alteracao de papel, convite ou criacao de conta.
  - E2E em navegador real (Chromium headless via CDP, 35 verificacoes): member negado; auditor sem controles nem referencias; admin com acoes coerentes; FormData minimo; cancelamento sem mutacao; suspensao/reativacao com auditoria exata (4 eventos, zero inconsistencias); ultimo admin protegido na UI; UPDATE direto via PostgREST negado; logout validado; fixtures removidas com contagens zeradas. Decisao registrada como DEC-057.
  - Resultado validado da Sprint 04C.2: 368 testes unitarios e 198 verificacoes pgTAP aprovados; lint, typecheck, build e `db:lint` aprovados.
- Fechamento da Sprint 04 CONCLUIDO (2026-07-15): gestao de papeis hospitalares existentes por RPC transacional auditada, encerrando funcionalmente Administracao e Governanca. Decisao registrada como DEC-058.
  - Referencia opaca `roles.management_ref` (128 bits): nenhum id de papel, role.code ou permission.code trafega no navegador.
  - Hardening RPC-only de `hospital_membership_roles`: INSERT/UPDATE/DELETE diretos de authenticated revogados e policies de mutacao removidas; SELECT preservado; `organization_membership_roles`, `platform_role_assignments` e catalogos intocados.
  - RPC unica `change_hospital_membership_role` (assign/revoke): manage fail-closed, lock por hospital, anti-enumeracao, reatribuicao sem duplicata, auto-revogacao de hospital_admin bloqueada, ultimo hospital_admin protegido; auditoria estendida (`hospital_role_assigned`/`hospital_role_revoked`, `target_role_id`, constraint de consistencia) na mesma transacao.
  - Interface: `get_hospital_team` com papeis administraveis (manage-only), catalogo via `get_hospital_assignable_roles`, Server Action com refs opacas e componente com confirmacao inline. Auditor segue somente leitura; member sem acesso.
  - DIFERIDOS com registro: administracao de identidade e convites (exigem service_role/Admin API — Sprint propria); vinculo de perfil existente (sem descoberta segura de perfis sob RLS); governanca visual avancada e workspaces (trilha futura, nao bloqueia sprints clinicas).
  - E2E em navegador real (26 verificacoes) aprovado com auditoria exata e fixtures zeradas; PostgREST direto negado.
  - Resultado validado do fechamento: 406 testes unitarios e 265 verificacoes pgTAP; lint, typecheck, build e `db:lint` aprovados.
- Sprint 04 foi INTEGRADA na main por merge `--no-ff` (10e0b12, 2026-07-15); a branch `sprint/04-administracao-governanca` permanece preservada.

## Observacao sobre Sprint 05

- Sprint 05 CONCLUIDA (2026-07-15) na branch `sprint/05-cadastro-institucional`, criada a partir da main pos-merge da Sprint 04; INTEGRADA na main por merge `--no-ff` (f0dc8d3, 2026-07-16); a branch `sprint/05-cadastro-institucional` permanece preservada.
- Objetivo entregue: estrutura institucional do hospital configuravel por instituicao — unidades (`hospital_units`), setores (`hospital_sectors`), leitos (`hospital_beds`) e recursos institucionais (`hospital_resources`) — como configuracao administrativa NAO clinica. Cadastro de recurso nao significa recurso utilizado; ocupacao de leito pertence a Sprint 08 e recursos assistenciais a Sprint 16.
- Modelo multi-tenant garantido no banco: `organization_id`/`hospital_id` obrigatorios com FKs COMPOSTAS para `hospitals(id, organization_id)`; setor pertence a unidade do MESMO hospital e leito a setor do MESMO hospital (FKs compostas); triggers impedem criar filho sob pai inativo; codigo unico por hospital; nenhum DELETE (desativacao logica por status); referencia publica opaca `management_ref` em todas as tabelas (nenhum UUID interno em HTML/FormData).
- Autorizacao: novas permissoes semanticas `hospital_structure.read`/`hospital_structure.manage` (escopos organization e hospital) mapeadas a organization_admin e hospital_admin (gestao) e auditores (leitura); member sem acesso; platform_admin sem bypass. `get_effective_hospital_capabilities` estendida para SETE booleanos (`can_read_structure`, `can_manage_structure`), preservando SECURITY INVOKER. NENHUMA funcao SECURITY DEFINER nova: leituras e mutacoes diretas sob o cliente autenticado com RLS fail-closed e grants minimos como barreira final (DEC-059).
- Aplicacao: resolver `resolveActiveHospitalStructure()` (gate por canReadStructure, hospital exclusivamente do contexto ativo revalidado, aninhamento montado no servidor, referencias opacas somente para gestores, fail-closed); Server Actions de criacao e ativacao/desativacao com Zod estrito e enum fechado; pagina `/painel/admin/estrutura` com estados allowed/vazio/denied/absent/invalid/error e confirmacao explicita inline; painel com link "Estrutura do hospital" condicionado a canReadStructure.
- Resultado validado da Sprint 05: 508 testes unitarios e 341 verificacoes pgTAP aprovados (76 novas no teste 011; testes 001 e suites 04A/04B atualizados legitimamente); lint, typecheck, build e `db:lint` aprovados; E2E em navegador real (Chromium headless via CDP contra build de producao, 28 verificacoes) aprovado com fixtures integralmente removidas e zero orfaos.
- DIFERIDOS com registro (DEC-059): edicao de nome/descricao de itens; trilha de auditoria transacional para mutacoes de estrutura (autoria e timestamps registrados; reavaliacao na Sprint 20); cascata de desativacao; tipologia avancada de leitos/recursos; leitura da estrutura por papeis assistenciais.

## Observacao sobre Sprint 06

- Sprint 06 CONCLUIDA FUNCIONALMENTE (2026-08-17) na branch `sprint/06-rede-referencia-comunicacao`, criada a partir da main pos-merge da Sprint 05; aguardando merge posterior na main.
- Objetivo entregue: rede de referencia e comunicacao institucional configuravel por hospital — unidades de referencia externas (`external_facilities`), canais de comunicacao (`communication_channels`) e fluxos configurados de encaminhamento/transferencia/retorno (`referral_pathways`) — como configuracao administrativa NAO clinica. Fluxo CONFIGURADO nao significa encaminhamento EXECUTADO; canal CONFIGURADO nao significa comunicacao REALIZADA; encaminhamento/transferencia/contrarreferencia reais pertencem as sprints assistenciais (07+) e historico longitudinal a Sprint 13.
- Modelo multi-tenant garantido no banco: `organization_id`/`hospital_id` obrigatorios com FKs COMPOSTAS para `hospitals(id, organization_id)`; unidade e canal de um fluxo pertencem obrigatoriamente ao MESMO hospital do fluxo (FKs compostas adicionais); trigger impede criar ou reativar fluxo apontando para unidade/canal inativos; hardening de integridade (migration incremental) bloqueia desativar unidade/canal com fluxo ativo dependente, sem cascata; nenhum DELETE (desativacao logica por status); referencia publica opaca `management_ref` em todas as tabelas.
- Autorizacao: novas permissoes semanticas `referral_network.read`/`referral_network.manage` (escopos organization e hospital) mapeadas a organization_admin e hospital_admin (gestao) e auditores (leitura); member sem acesso; platform_admin sem bypass. `get_effective_hospital_capabilities` estendida para NOVE booleanos (`can_read_referral_network`, `can_manage_referral_network`), preservando SECURITY INVOKER. NENHUMA funcao SECURITY DEFINER nova (DEC-060).
- Aplicacao: resolver `resolveActiveReferralNetwork()` (gate por canReadReferralNetwork, hospital exclusivamente do contexto ativo revalidado, referencias opacas somente para gestores, fail-closed); Server Actions de criacao e ativacao/desativacao com Zod estrito e enums fechados; pagina `/painel/admin/rede-referencia` com estados allowed/denied/absent/invalid/error e confirmacao explicita inline.
- `management_ref` comprovadamente NAO concede autorizacao: E2E validou UPDATE direto via PostgREST com token real de usuario sem `referral_network.manage`, negado pela RLS mesmo com a referencia opaca correta. A autorizacao real permanece capability + contexto institucional + RLS.
- Resultado validado da Sprint 06: 646 testes unitarios e 443 verificacoes pgTAP aprovados (102 novas no teste 012); lint, typecheck, build e `db:lint` aprovados; E2E em navegador real (Chromium headless via CDP contra build de producao) em duas rodadas — 40/41 na suite ampla e 16/16 na rodada targeted de hardening validada por reload completo — com fixtures de teste integralmente removidas.
- Contaminacao local conhecida e documentada (nao regressao): fixtures E2E preexistentes no banco local (2 organizations, 3 hospitals, 6 profiles ficticios) fazem `000-baseline` e `003-sprint-03a-rls` falharem por contagem; `db:reset` nao foi executado no fechamento para preservar as fixtures reutilizadas pelo E2E.
- DIFERIDOS com registro (DEC-060): edicao de nome/descricao de itens; trilha de auditoria transacional para mutacoes da rede (reavaliacao na Sprint 20); cascata de desativacao; integracao externa de regulacao.
- Sprint 07 NAO foi iniciada.

## Observacao sobre Sprint 07

- Sprint 07 CONCLUIDA (2026-08-26) na branch `sprint/07-paciente-episodios-evolucoes-clinicas`, criada a partir da main pos-merge da Sprint 06; INTEGRADA na main por merge `--no-ff` (d3b8fe5, 2026-08-26); a branch `sprint/07-paciente-episodios-evolucoes-clinicas` permanece preservada.
- Objetivo entregue: nucleo clinico do hospital — cadastro minimo de paciente (`hospital_patients`), episodio assistencial (`care_episodes`) e evolucao clinica com adendos (`clinical_notes`, `clinical_note_addenda`) — preservando Paciente != Episodio != Evolucao != Resumo clinico (visao derivada, sem IA) em todo o modelo. Draft e editavel; finalizado e imutavel a partir do instante da finalizacao, garantido por trigger de banco (nao apenas UI).
- Modelo multi-tenant garantido no banco: FKs compostas em cascata (episodio->paciente do mesmo hospital; evolucao->episodio+paciente+hospital; adendo->evolucao+paciente+episodio+hospital) tornam impossivel, por construcao, uma evolucao ou adendo divergir do paciente/episodio/hospital reais. `closed_at`/`closed_by`/`finalized_at`/`finalized_by` exclusivamente trigger-managed (nunca gravaveis pelo cliente). Nenhum DELETE fisico em nenhuma tabela.
- Autorizacao: tres pares de permissoes semanticas `patients.*`/`care_episodes.*`/`clinical_notes.*` mapeadas a organization_admin/hospital_admin (gestao) e auditores (leitura); member sem acesso; platform_admin sem bypass. `get_effective_hospital_capabilities` estendida para QUINZE booleanos. NENHUMA funcao SECURITY DEFINER nova (DEC-061).
- Resultado validado da Sprint 07: 695 testes unitarios e 533 verificacoes pgTAP (90 novas no teste 013, 100% aprovado); lint, typecheck, build e `db:lint` aprovados; E2E em navegador real (Chromium headless via CDP contra build de producao, 21/21 verificacoes) cobrindo cadastro de paciente, multiplos episodios, evolucao SOAP com rascunho editavel, fechamento bloqueado por pendencia, finalizacao imutavel, adendo e resumo clinico.
- Pendencia registrada: cobertura E2E de RBAC por papel (auditor/member) e isolamento cross-tenant em navegador real ficou de fora desta sprint por falta de autorizacao para redefinir senha dos demais usuarios ficticios; coberta equivalentemente pelo pgTAP 013 (isolamento hospitalar/organizacional, member negado, auditor leitura-apenas, sem bypass de platform_admin).
- DIFERIDOS com registro (DEC-061): RBAC clinico proprio por categoria profissional e validacao de credencial (discipline classifica, nao credencia); edicao de dados do paciente; trilha de auditoria transacional para mutacoes clinicas (reavaliacao na Sprint 20).

## Observacao sobre Sprint 08

- Sprint 08 CONCLUIDA (2026-08-26) na branch `sprint/08-ocupacao-movimentacao-assistencial`, criada a partir da main pos-merge da Sprint 07; INTEGRADA na main por merge `--no-ff` (761c032, 2026-08-26); a branch `sprint/08-ocupacao-movimentacao-assistencial` permanece preservada.
- Objetivo entregue: conexao entre o episodio assistencial (Sprint 07) e a estrutura fisica hospitalar (Sprint 05) atraves da ocupacao de leito (`bed_occupancies`) como fato operacional temporal, preservando Leito cadastrado != leito ocupado, Episodio != ocupacao e Movimentacao != evolucao clinica em todo o modelo. `hospital_beds.status` continua significando apenas active/inactive; LIVRE/OCUPADO e sempre derivado de `bed_occupancies`.
- Modelo multi-tenant garantido no banco: FKs compostas (ocupacao->episodio do mesmo hospital; ocupacao->leito do mesmo hospital) tornam impossivel, por construcao, uma ocupacao divergir do hospital real; dois indices unicos parciais (`where ended_at is null`) garantem que um leito nunca tem duas ocupacoes ativas e que um episodio nunca ocupa dois leitos ativos, e sao o que torna a transferencia atomica. RPC `transfer_episode_bed` (SECURITY INVOKER, nunca DEFINER) encerra a origem e abre o destino numa unica operacao. `ended_by` exclusivamente trigger-managed. Nenhum DELETE fisico.
- Autorizacao: um par de permissoes semanticas `bed_occupancy.read`/`bed_occupancy.manage` mapeado a organization_admin/hospital_admin (gestao) e auditores (leitura); member sem acesso; platform_admin sem bypass. `get_effective_hospital_capabilities` estendida para DEZESSETE booleanos. NENHUMA funcao SECURITY DEFINER nova (DEC-062).
- Resultado validado da Sprint 08: 754 testes unitarios e 588 verificacoes pgTAP (55 novas no teste 014, 100% aprovado); lint, typecheck, build e `db:lint` aprovados; E2E em navegador real (Chromium headless via CDP contra build de producao, 18/18 verificacoes) cobrindo criacao de estrutura minima, atribuicao de leito, mapa e resumo refletindo ocupacao, transferencia atomica e liberacao com historico preservado.
- Pendencia registrada: cobertura E2E de RBAC por papel e isolamento cross-tenant em navegador real ficou de fora desta sprint pela mesma razao da Sprint 07 (senha dos demais usuarios ficticios desconhecida); coberta equivalentemente pelo pgTAP 014.
- DIFERIDOS com registro (DEC-062): encerramento automatico de ocupacao ao fechar o episodio (sem cascata, deliberado); historico de ocupacao por leito (cross-episodio); linha do tempo unificada (Sprint 09).

## Observacao sobre Sprint 09

- Sprint 09 CONCLUIDA (2026-08-26) na branch `sprint/09-workspace-assistencial-linha-tempo`, criada a partir da main pos-merge da Sprint 08; INTEGRADA na main por merge `--no-ff` (5d22281, 2026-08-30); a branch `sprint/09-workspace-assistencial-linha-tempo` permanece preservada.
- Objetivo entregue: primeira arquitetura visual consolidada da plataforma — App Shell (Topbar + GlobalSidebar, `src/components/app-shell/`) para o workspace autenticado e Workspace do Paciente (PatientHeader + PatientSidebar, `src/components/patient-workspace/`) para a navegacao clinica — sem alterar NENHUMA migration, RLS, RBAC, capabilities ou cookie, e sem implementar nenhum dominio clinico novo (exames/imagens/prescricao/pareceres/sinais vitais/documentos permanecem "Em breve", visiveis porem desabilitados, sem link quebrado nem dado falso).
- `src/app/(protected)/layout.tsx` (novo) envolve todas as rotas `/painel/**` com o AppShell, resolvendo capabilities uma unica vez por requisicao SOMENTE para decidir o menu; cada pagina continua chamando `requirePortalAccess()` e seu proprio resolver normalmente, sem nenhum gate removido ou contornado. `ConditionalSiteChrome` (decide por pathname) mantem o cabecalho/rodape de marketing nas rotas publicas e da lugar ao AppShell somente em `/painel/**`, sem mover nenhuma rota.
- Resumo clinico redesenhado como dashboard (blocos ClinicalCard); Evolucoes ganhou filtro por disciplina e agrupamento por data; nova aba Movimentacoes lista o historico de todos os episodios exclusivamente derivado de `bed_occupancies`; nova `ClinicalTimeline` (linha do tempo DERIVADA, nunca fonte da verdade - nenhuma tabela nova) integrada ao Resumo. Nenhuma regra de draft/finalized/addendum ou de ocupacao foi alterada.
- Resultado validado da Sprint 09: 801 testes unitarios aprovados (novas suites `nav-items`, `app-shell`, `patient-workspace`, `clinical-timeline`, `sprint-09-static-security`; nenhuma suite anterior precisou de atualizacao); sem migration nova, pgTAP identico ao da Sprint 08 (588 verificacoes); lint, typecheck, build e `db:lint` aprovados; E2E em navegador real (Chromium headless via CDP contra build de producao, 18/18 verificacoes) cobrindo App Shell, workspace do paciente, modulos futuros desabilitados sem navegacao, Resumo/Evolucoes/Movimentacoes/Episodios.
- DIFERIDOS com registro (DEC-063): eventos de adendo na linha do tempo; linha do tempo cobrindo mais de um episodio; migracao das abas do paciente para rotas proprias; retrofit do componente `AccessState` nas paginas de sprints anteriores.

## Observacao sobre Sprint 11

- **Desvio de roteiro registrado**: o roteiro original desta tabela previa "Protocolos institucionais" para a Sprint 11. Por instrucao explicita do usuario (2026-08-30), a Sprint 11 foi reorientada para "Exames laboratoriais e resultados", dando sequencia direta aos modulos assistenciais do paciente (Sprint 07 episodios -> Sprint 08 ocupacao -> Sprint 09 workspace -> Sprint 10 sinais vitais -> Sprint 11 exames). O tema "Protocolos institucionais" permanece nao entregue e deve ser realocado em planejamento futuro.
- Sprint 11 CONCLUIDA FUNCIONALMENTE (2026-08-30) na branch `sprint/11-exames-laboratoriais-resultados`, criada a partir da main pos-merge da Sprint 10; aguardando merge posterior na main.
- Objetivo entregue: primeiro modulo de exames LABORATORIAIS, ativando "Resultados de exames" na `PatientSidebar` (ate entao "Em breve"). Tres entidades distintas: `laboratory_orders` (solicitacao), `laboratory_order_items` (itens), `laboratory_results` (resultado, append-only). Solicitacao != coleta != resultado; resultado != interpretacao clinica.
- Modelo garantido no banco: FK composta em toda a cadeia order->item->result->correcao, restrita a mesmo paciente/episodio/hospital/organizacao/item; imutabilidade ESTRUTURAL de itens e resultados (`23P08`); solicitacao cancelada imutavel (`23P09`); indice unico parcial em `corrects_result_id` (cadeia linear, bifurcacao rejeitada com `23505`) JA NO NUCLEO da sprint (licao da Sprint 10 incorporada desde o inicio, sem hardening pre-merge posterior).
- Autorizacao: `laboratory_exams.read`/`laboratory_exams.manage` mapeado a organization_admin/hospital_admin (gestao) e auditores (leitura); member sem acesso; platform_admin sem bypass. `get_effective_hospital_capabilities` estendida para VINTE E UM booleanos.
- Resultado validado da Sprint 11: 962 testes unitarios aprovados (novas suites `laboratory-exam-actions`, `laboratory-exams-resolver`, `sprint-11-static-security`); pgTAP novo `016` 100% aprovado; `001`/`011`/`012`/`013` atualizados legitimamente; lint, typecheck, build e `db:lint` aprovados; E2E em navegador real (Chromium headless via CDP contra build de producao, 24/24 verificacoes) cobrindo solicitacao com 3 itens, coleta, resultados, correcao, Resumo Clinico e Linha do Tempo.
- **Bug real de produto encontrado e corrigido via E2E**: `<input type="number">` sem `step` valida como inteiro por padrao (HTML5); um valor decimal (potassio 4,2 mmol/L) bloqueava o submit silenciosamente. Corrigido com `step="any"`; verificacao estatica de regressao adicionada.
- DIFERIDOS com registro (DEC-065): RBAC clinico proprio; imagens/PACS, prescricao, medicamentos, integracao LIS/HL7-FHIR; interpretacao clinica automatica; catalogo nacional de exames.
- **Sprint 11B (hardening clinico, 2026-09-06)**, na MESMA branch: consolida EXAME SOLICITADO != ANALITO/COMPONENTE e RESULTADO (versao/cabecalho) != COMPONENTE (valor individual) via a nova tabela `public.laboratory_result_components` (1 componente = exame simples, N = painel, append-only, FK composta amarrada a resultado/item/solicitacao/hospital/organizacao). Consolida tambem PRELIMINAR->FINAL (`finalization`) != FINAL->FINAL CORRIGIDO (`correction`) via `supersedes_result_id`/`supersession_reason`, substituindo `corrects_result_id` (mantido LEGACY/lido para compatibilidade, nunca mais escrito) para novas gravacoes; anti-bifurcacao e trigger de validacao de predecessor (`enforce_laboratory_result_supersession`) em nivel de banco. Criacao atomica via RPC `create_laboratory_result_with_components` (SECURITY INVOKER). Nenhuma capability nova (seguem VINTE E UM); nenhum dado legado tocado.
- Resultado validado da Sprint 11B: 987 testes unitarios aprovados; pgTAP `016` ampliado no mesmo arquivo (117 verificacoes, 100% aprovado); lint, typecheck, build e `db:lint` aprovados; E2E em navegador real (Chromium headless via CDP contra build de producao, 27/27 verificacoes) cobrindo painel multicomponente (hemograma, 4 componentes), cadeia preliminary->finalization->correction completa (sodio 138->139->140) com badges corretos e resultado efetivo/Resumo Clinico/Linha do Tempo coerentes.
- Contaminacao pre-existente NAO relacionada identificada e removida com aprovacao do usuario (linha ficticia orfa em `administrative_audit_events` de sessao anterior, poluindo pgTAP `009`/`010` do Sprint 04); `db:test` voltou a base de tres falhas conhecidas.
- Sprint 11 (nucleo + hardening) MESCLADA na main via `merge --no-ff` (2026-09-06); validacao pos-merge completa (lint, typecheck, 987 testes, build, `db:lint`, `db:test` com a mesma base de tres falhas conhecidas). Branch `sprint/11-exames-laboratoriais-resultados` preservada. Sprint 12 e UX-01 NAO foram iniciadas.

## Observacao sobre Sprint 10

- Sprint 10 CONCLUIDA (2026-08-30) na branch `sprint/10-sinais-vitais-monitorizacao-clinica`, criada a partir da main pos-merge da Sprint 09; integrada na `main` via merge --no-ff (commit `9cacfc5`) em 2026-08-30.
- Objetivo entregue: primeiro modulo assistencial encaixado no shell permanente da Sprint 09 — sinais vitais estruturados, SERIADOS e APPEND-ONLY (`vital_sign_records`), ativando "Sinais vitais" na `PatientSidebar` (ate entao "Em breve"). Sinal vital != interpretacao clinica; registro != alerta: nenhum limite de normalidade, nenhum alerta, nenhuma IA.
- Modelo garantido no banco: FK composta episodio->paciente+hospital; FK composta SELF-REFERENCIAL de correcao restrita ao MESMO paciente/episodio/hospital; faixas de plausibilidade TECNICA por parametro; "ao menos um parametro" exigido; `recorded_at` (instante clinico, pode ser retrospectivo) sempre distinto de `created_at` (instante de gravacao), com trigger garantindo coerencia com a abertura do episodio e tolerancia de 5 minutos para o futuro. Imutabilidade ESTRUTURAL: `authenticated` sem UPDATE/DELETE (nem por coluna) E trigger bloqueando incondicionalmente qualquer UPDATE/DELETE (`23P07`), mesmo alem dos grants. Correcao e sempre um NOVO registro; o original nunca e alterado ou ocultado.
- Autorizacao: um par de permissoes semanticas `vital_signs.read`/`vital_signs.manage` mapeado a organization_admin/hospital_admin (gestao) e auditores (leitura); member sem acesso; platform_admin sem bypass. `get_effective_hospital_capabilities` estendida para DEZENOVE booleanos. NENHUMA funcao SECURITY DEFINER nova (DEC-064).
- Resultado validado da Sprint 10: 868 testes unitarios aprovados (novas suites `vital-sign-actions` e `sprint-10-static-security`; suites de capacidades/nav-items/app-shell/PatientSidebar atualizadas legitimamente); 66 verificacoes pgTAP novas no teste 015 (100% aprovado); `001`/`011`/`012`/`013` atualizados legitimamente para as novas contagens; lint, typecheck, build e `db:lint` aprovados; E2E em navegador real (Chromium headless via CDP contra build de producao, 18/18 verificacoes) cobrindo registro, historico, tendencias (SVG), correcao com preservacao do original, integracao no Resumo clinico e na Linha do tempo.
- DIFERIDOS com registro (DEC-064): RBAC clinico proprio (physician/nurse/resident); laboratorio, PACS, prescricao, parecer, documentos clinicos (permanecem "Em breve"); interpretacao clinica automatica de qualquer tipo.
- **Hardening pre-merge (2026-08-30, mesmo dia, antes do merge na main)**: AUDIT HISTORY != SERIE CLINICA EFETIVA. Migration incremental `20260830030000_sprint_10_vital_signs_correction_semantics.sql` acrescenta indice unico parcial em `corrects_record_id` (no maximo uma correcao DIRETA por registro; cadeias lineares A→B→C permanecem livres, bifurcacao rejeitada com `23505`). Resolver (`deriveEffectiveChronological`) passa a derivar `latest`/Resumo Clinico/Tendencias EXCLUSIVAMENTE da serie efetiva (registros nao substituidos por correcao posterior) — nunca mais um valor corrigido (ex.: FC 180 → 80) volta a aparecer como leitura vigente ou ponto de tendencia. Ordenacao com desempate deterministico `recorded_at, created_at, id`. Linha do Tempo distingue o evento de AFERICAO (`recorded_at`) do evento de CORRECAO (`created_at`), sem simular uma nova medicao fisiologica no instante da correcao. Resultado: 882 testes unitarios (14 novos), pgTAP 015 com 71 verificacoes (100%), E2E do cenario canonico (FC 180 corrigido para 80) 23/23. DEC-064 ampliada, nao substituida.
- Merge na main: commit `9cacfc5` (parents `5d22281`/`82bfc0b`, 2026-08-30), validado pos-merge (lint/typecheck/882 testes/build/db:lint/db:test, mesma contaminacao preexistente). Branch preservada.

## Observacao sobre Sprint 06 e Sprint 13

A Sprint 06 trata rede de referencia, comunicacao institucional e relacionamentos externos. O historico longitudinal funcional do paciente fica reservado para a Sprint 13.

## Encerramento da Sprint 00

- Validacao documental realizada por Manoel Neto em 2026-07-11.
- Sprint 00 aprovada para encerramento documental.
- Primeiro commit autorizado na branch `sprint/00-documentacao`.
- Todas as demais sprints permanecem pendentes.
- A Sprint 01 foi iniciada posteriormente na branch `sprint/01-fundacao-local` e concluida apos validacao tecnica.
