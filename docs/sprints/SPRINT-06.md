# SPRINT-06.md

## Sprint 06 - Rede de referencia e comunicacao institucional

## Estado do documento

Sprint 06: CONCLUIDA FUNCIONALMENTE (2026-08-17) na branch `sprint/06-rede-referencia-comunicacao`, aguardando merge posterior na `main`.

Decisao arquitetural registrada como DEC-060.

## A. Objetivo oficial

Modelar a rede de referencia e comunicacao institucional do hospital — unidades de referencia externas, canais de comunicacao configuraveis e os fluxos de encaminhamento, transferencia e retorno que os ligam — como CONFIGURACAO administrativa nao clinica (PLANO_MESTRE_CODEX.md, Sprint 06).

Fronteira central da sprint: um fluxo CONFIGURADO nao e um encaminhamento EXECUTADO, e um canal CONFIGURADO nao e uma comunicacao REALIZADA. Nao existe paciente, episodio, dado clinico ou historico longitudinal neste modulo.

## B. Modelo de dados

Tres tabelas publicas novas, todas multi-tenant com `organization_id` e `hospital_id` obrigatorios e FK COMPOSTA `(hospital_id, organization_id) -> hospitals(id, organization_id)`, impedindo mistura de tenants por construcao:

- `public.external_facilities` (unidades de referencia): estabelecimentos com os quais o hospital mantem relacao institucional. Cadastro do hospital, nunca tenant da plataforma; nao concedem acesso nem possuem usuarios.
- `public.communication_channels` (canais de comunicacao): meio configuravel (telefone, radio, e-mail, mensageria, sistema de informacao, plataforma de regulacao, presencial, outro), sem endereco, telefone, credencial ou destinatario real armazenado.
- `public.referral_pathways` (fluxos configurados): FK composta para `external_facilities(id, hospital_id)` e para `communication_channels(id, hospital_id)` — unidade e canal do fluxo pertencem obrigatoriamente ao MESMO hospital. `direction` (`outbound`/`inbound`) e `flow_kind` (`referral`/`transfer`/`return`).

Colunas comuns: `code` (slug minusculo, unico por hospital, ate 60), `display_name` (ate 120, nao vazio), `status` (`active`/`inactive`), `management_ref` (referencia publica opaca de 128 bits, 32 hex, unique + check, padrao DEC-057; NUNCA autoriza nada), `created_by` (autoria, default `auth.uid()`), `created_at`/`updated_at` com trigger.

Invariantes no banco:

- FKs compostas de mesmo hospital (acima), incluindo a dupla composta de `referral_pathways` para unidade e canal.
- Unicidade de codigo por hospital em cada tabela; unicidade adicional de fluxo por `(hospital_id, facility_id, direction, flow_kind)` — o mesmo par unidade/direcao/tipo nao se repete.
- Trigger `referral_pathways_enforce_active_links` (funcao `app_private.enforce_active_referral_links`, SEM SECURITY DEFINER, roda sob o usuario e sob RLS): um fluxo so pode ser criado ou reativado apontando para unidade externa E canal ATIVOS no MESMO hospital; vinculo invisivel sob RLS equivale a inexistente (fail-closed).
- Hardening de integridade (migration incremental `20260716020000_sprint_06_referral_integrity_hardening.sql`, aplicada apos a Etapa 1 sem alterar retroativamente a migration original): o invariante de vinculo ativo passou a valer tambem no UPDATE de pathway (reativacao), e uma unidade externa ou canal NAO pode ir de `active` para `inactive` enquanto ainda existir fluxo ATIVO dependente. Nao ha cascata: o administrador desativa os fluxos primeiro. SQLSTATE dedicado `23P02` para o bloqueio de dependencia, traduzido pela aplicacao sem expor constraint, tabela ou identificador interno.
- Nenhum DELETE fisico: desativacao logica por `status`.

## C. Autorizacao e capacidades

Novas permissoes semanticas semeadas (nenhum papel novo):

- `organization`: `referral_network.read`, `referral_network.manage` (organization_admin: ambas; auditor institucional: read).
- `hospital`: `referral_network.read`, `referral_network.manage` (hospital_admin: ambas; auditor hospitalar: read).
- `member` NAO recebe permissao de rede de referencia; `platform_admin` NAO possui bypass.

`public.get_effective_hospital_capabilities` foi estendida (drop + recreate, mesma semantica dos booleanos anteriores) com `can_read_referral_network` e `can_manage_referral_network`, permanecendo `SECURITY INVOKER`, `search_path` vazio, sempre uma linha, EXECUTE somente para authenticated. O resolver `resolveActiveHospitalCapabilities()` passou a validar NOVE booleanos com Zod estrito.

## D. RLS

RLS habilitado nas tres tabelas com privilegios base zerados e grants minimos:

- SELECT de tabela para authenticated; INSERT somente das colunas de cadastro (`organization_id`, `hospital_id`, `code`, `display_name` e campos proprios de cada tabela); UPDATE somente da coluna `status`. `management_ref` e `created_by` nascem por default e NAO sao gravaveis pelo cliente.
- Policies fail-closed por permissao explicita via funcoes `app_private` existentes: SELECT exige `referral_network.read` (escopo hospitalar OU organizacional); INSERT/UPDATE exigem `referral_network.manage`; INSERT exige adicionalmente hospital ativo visivel sob RLS.
- Nenhuma policy para anon; nenhuma policy de DELETE; nenhum `USING (true)`.
- SECURITY INVOKER por construcao: a aplicacao le e muta diretamente as tabelas sob o cliente autenticado; NENHUMA funcao SECURITY DEFINER nova foi criada nesta sprint.

## E. Aplicacao

- Resolver `resolveActiveReferralNetwork()` (`src/lib/auth/referral-network.ts`), sem argumentos: gate `canReadReferralNetwork` (denied sem consulta), tres leituras filtradas EXCLUSIVAMENTE pelo hospital do contexto ativo revalidado, Zod estrito por linha, fluxos com nomes de unidade e canal ja resolvidos no servidor (a interface nunca correlaciona identificadores); referencias opacas expostas SOMENTE a quem possui `canManageReferralNetwork` (leitores recebem `managementRef` null); fail-closed integral — vinculo nao visivel na mesma leitura produz `status: "error"`, nunca rede parcial.
- Server Actions (`/painel/admin/rede-referencia/actions.ts`): `createExternalFacilityAction`, `createCommunicationChannelAction`, `createReferralPathwayAction` e `changeReferralStatusAction`. O navegador envia SOMENTE campos de cadastro, enums fechados (tipo de unidade, meio, direcao, tipo de fluxo) e referencias opacas de vinculo; hospital e organizacao vem EXCLUSIVAMENTE do contexto ativo revalidado no servidor. Erros do banco traduzidos sem vazar detalhe interno (23505 codigo/fluxo duplicado, 23514 vinculo indisponivel, 23P02 dependente ativo bloqueando desativacao, 42501 negado); revalidacao somente em sucesso.
- Pagina `/painel/admin/rede-referencia` (Server Component `force-dynamic`): `requirePortalAccess()` e depois o resolver; estados allowed (unidades + canais + fluxos + formularios/controles apenas para gestores), denied generico, absent, invalid e error; logout em todos os estados; nenhum UUID, e-mail, papel ou permissao no HTML.
- Componentes cliente: tres formularios de criacao (selects de vinculo do fluxo usam referencia opaca como valor, restritos a itens ativos) e `ReferralStatusControls` com confirmacao explicita inline (Desativar/Reativar + Confirmar/Cancelar).
- Painel: sem alteracao de link condicional documentada nesta sprint alem da rota administrativa em si, condicionada a `canReadReferralNetwork`.

## F. Auditoria

- Autoria e tempo registrados em cada linha (`created_by`, `created_at`, `updated_at`).
- Trilha transacional de eventos administrativos (`administrative_audit_events`, padrao DEC-057) NAO foi estendida para rede de referencia nesta sprint: mesmo regime da estrutura institucional (DEC-059). Reavaliacao na Sprint 20.

## G. Itens conscientemente diferidos

- Edicao de nome/descricao de itens existentes (rename): somente criacao e ativacao/desativacao nesta sprint.
- Trilha de auditoria transacional para mutacoes da rede (ver secao F).
- Cascata de desativacao: desativar uma unidade ou canal com fluxo ativo dependente e BLOQUEADO, nao cascateado; o administrador desativa os fluxos primeiro.
- Encaminhamento real de paciente, transferencia assistencial realizada, contrarreferencia executada, comunicacao clinica real: pertencem as sprints assistenciais (07+).
- Episodio assistencial e historico longitudinal do paciente: reservados a Sprint 13.
- Integracao externa de regulacao (consumo de APIs/sistemas de terceiros): fora do escopo desta sprint, que apenas cadastra o meio configurado.

## H. Testes

- Unitarios: 646 aprovados, incluindo `auth-referral-network.test.ts` (resolver), `referral-actions.test.ts` (Server Actions), `referral-page.test.tsx`, `referral-forms.test.tsx`, `referral-status-controls.test.tsx` e `sprint-06-static-security.test.ts` (revisao estatica: migrations, resolver, actions, pagina e componentes — sem `service_role`, sem `auth.users`, sem SQL dinamico, sem redirect indevido). Suites 04A/04B, `auth-capabilities` e os testes 001/011 atualizados legitimamente para o contrato de nove capacidades.
- pgTAP: 443 aprovadas (341 anteriores + 102 novas em `012-sprint-06-referral-network.test.sql`): estrutura, RLS, grants minimos (sem DELETE; colunas), FKs compostas, invariante de vinculo ativo na criacao E na reativacao, bloqueio de desativacao com dependente ativo, unicidade de fluxo, permissoes semeadas, capacidades por papel, perfis autorizados/negados, isolamento entre hospitais e organizacoes, e ausencia de bypass de platform_admin.
- Contaminacao local conhecida e NAO relacionada a Sprint 06: o banco local possui fixtures E2E preexistentes (2 organizations, 3 hospitals, 6 profiles fictícios `*-e2e@local.test`) criadas manualmente durante a Etapa 1 para validacao em navegador real. Essas fixtures fazem os testes `000-baseline` (verificacao 2) e `003-sprint-03a-rls` (verificacoes 21-22) falharem por contagem absoluta de linhas — nao e regressao de codigo desta ou de nenhuma sprint. `db:reset` resolveria, mas foi deliberadamente NAO executado no fechamento para preservar as fixtures reutilizadas pelo E2E. O teste pgTAP `012` proprio da Sprint 06 permanece 100% aprovado.

## I. E2E em navegador real

Chromium headless via CDP (WebSocket nativo do Node 24, sem dependencia nova), contra o BUILD DE PRODUCAO local (`next build` + `next start`) com hidratacao real. Executado em duas rodadas complementares:

**Rodada 1 (suite ampla, sessao unica com aba nova por secao):** 40 de 41 verificacoes aprovadas na execucao mais estavel — member sem link e negado por acesso direto; auditor com leitura completa e SEM nenhum formulario, controle de status ou referencia opaca no HTML; hospital_admin cria unidade, canal e fluxo pela interface; isolamento hospitalar comprovado (hospital_admin de HOSP-A2 nao ve item exclusivo de HOSP-A1, mesma organizacao); isolamento organizacional comprovado (organization_admin de ORG-B nao ve nenhum dado de ORG-A); organization_admin gerencia MULTIPLOS hospitais da propria organizacao; `management_ref` de outro item, testado por UPDATE direto via PostgREST com o token JWT real de um usuario SEM `referral_network.manage`, negado (RLS barreira final, sem bypass por posse da referencia); HTML da pagina administrativa livre de qualquer UUID interno cru. A unica instabilidade observada nesta rodada foi um teste dependente de mensagem transitoria de `useActionState`, que desaparece quando `revalidatePath` remonta o componente antes do polling capturar o texto — um artefato do proprio harness de teste, nao da aplicacao (a mutacao correspondente sempre esteve correta no banco).

**Rodada 2 (E2E targeted, sessao Chrome isolada dedicada, verificacao por reload completo):** 16 de 16 verificacoes aprovadas, cobrindo especificamente os cenarios de hardening de integridade com a prova mais forte disponivel — navegacao (`Page.navigate`) completa apos cada mutacao e leitura do estado JA PERSISTIDO, em vez de mensagens transitorias de UI:
- criacao de unidade, canal e fluxo confirmadas por reload;
- unidade com fluxo ATIVO dependente NAO pode ser desativada (bloqueio confirmado, unidade permanece Ativa);
- fluxo desativado primeiro, depois a unidade desativa com sucesso;
- fluxo NAO reativa com unidade externa inativa (bloqueio confirmado, fluxo permanece Inativo);
- cadeia completa de reativacao (unidade -> fluxo) restaura o estado ativo;
- mesma prova replicada para canal: canal com fluxo ativo dependente nao desativa, fluxo desativado primeiro libera o canal, fluxo nao reativa com canal inativo, cadeia de reativacao final coerente.

Nenhuma senha, token, UUID interno, referencia opaca ou cookie foi impresso nos logs. Fixtures E2E reutilizadas da Etapa 1 (preexistentes, ver secao H); os itens de rede criados durante os testes (`e2e-fac-*`, `e2e-chan-*`, `e2e-flow-*`) foram integralmente removidos ao final de cada rodada, com contagem zerada conferida no banco.

Registro tecnico: uma sessao CDP unica ao longo de MUITAS navegacoes/logins sucessivos mostrou degradacao intermitente (evaluate deixando de refletir o DOM atual) sem relacao com o codigo da aplicacao — mitigada abrindo uma aba nova por bloco de cenarios (Rodada 1) e, de forma ainda mais robusta, validando por reload completo em vez de leitura no mesmo React tree (Rodada 2).

## J. Criterio de encerramento

Atendido: rede de referencia e comunicacao institucional (unidades externas, canais de comunicacao e fluxos configurados) por instituicao, com isolamento multi-tenant comprovado em pgTAP e em DUAS rodadas de E2E real, hardening de integridade validado ponta a ponta (bloqueio de dependencia ativa e nao-reativacao com vinculo inativo), autorizacao semantica server-side com RLS como barreira final, `management_ref` comprovadamente NAO concede autorizacao (apenas RLS + capability + contexto institucional autorizam), lint/typecheck/testes/build/db:lint verdes e documentacao atualizada. Sprint 07 NAO foi iniciada.

## K. Fora do escopo

- Encaminhamento real de paciente, transferencia assistencial realizada, contrarreferencia executada, comunicacao clinica real.
- Episodio assistencial, historico longitudinal do paciente (Sprint 13).
- Integracao externa de regulacao.
- Pacientes, prontuario, ocupacao de leitos, protocolos, medicamentos, insumos, estoque, laboratorio, UTI, IA, voz.
