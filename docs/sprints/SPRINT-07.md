# SPRINT-07.md

## Sprint 07 - Paciente, episodio assistencial e evolucoes clinicas

## Estado do documento

Sprint 07: CONCLUIDA FUNCIONALMENTE (2026-08-26) na branch `sprint/07-paciente-episodios-evolucoes-clinicas`, aguardando merge posterior na `main`.

Decisao arquitetural registrada como DEC-061.

## A. Objetivo oficial

Modelar o nucleo clinico do hospital — cadastro minimo de paciente, episodio assistencial (uma passagem do paciente pelo hospital) e evolucao clinica (registro profissional pertencente a um episodio, com ciclo de vida rascunho -> finalizada) — preservando quatro distincoes conceituais centrais em todo o modelo, na aplicacao e nos testes:

- Paciente != Episodio: o paciente e o cadastro longitudinal da pessoa; o episodio e uma passagem assistencial especifica.
- Episodio != Evolucao: a evolucao pertence a um episodio, nunca o substitui.
- Resumo clinico = visao DERIVADA: nunca um texto digitado que duplica evolucoes ja registradas; nenhuma IA, nenhuma interpretacao semantica.
- Rascunho != registro finalizado: rascunho e editavel; finalizado e IMUTAVEL a partir do instante da finalizacao. Correcao pertence a um adendo append-only, nunca a uma reescrita silenciosa.

Fronteira central da sprint: episodio fechado nao equivale a alta clinica estruturada; prescricao modelo nao equivale a prescricao realizada; protocolo disponivel nao equivale a protocolo executado (nenhum desses tres existe ainda nesta sprint).

## B. Modelo de dados

Quatro tabelas publicas novas, todas multi-tenant com `organization_id`/`hospital_id` obrigatorios e FK COMPOSTA `(hospital_id, organization_id) -> hospitals(id, organization_id)`:

- `public.hospital_patients` (cadastro MINIMO de paciente, pertence diretamente ao hospital): `full_name`, `preferred_name` opcional, `birth_date` opcional (nunca no futuro), `local_record_number` opcional e unico por hospital quando preenchido (indice unico parcial). Sem CPF, CNS, RG, telefone, endereco, e-mail pessoal, convenio, nome da mae, documento nacional ou fotografia. Sem coluna `status`: nenhuma acao de edicao ou desativacao existe nesta sprint.
- `public.care_episodes` (episodio assistencial): FK COMPOSTA para `hospital_patients(id, hospital_id)` — o paciente do episodio pertence obrigatoriamente ao MESMO hospital. `status` `open`/`closed` (nasce `open`); `opened_at`/`opened_by` (default) e `closed_at`/`closed_by` — estes dois ultimos NUNCA recebem grant de UPDATE, sendo definidos exclusivamente por trigger a partir de `auth.uid()`/`now()` no instante exato da transicao. Multiplos episodios por paciente sao permitidos; nenhuma regra impoe um unico episodio aberto por vez.
- `public.clinical_notes` (evolucao clinica): FK COMPOSTA TRIPLA `(episode_id, patient_id, hospital_id) -> care_episodes(id, patient_id, hospital_id)` — impossivel, em nivel de banco, criar uma evolucao cujo `patient_id` divirja do paciente real do episodio. `discipline` (dez valores: medicine, nursing, physiotherapy, nutrition, psychology, pharmacy, social_work, speech_therapy, occupational_therapy, other), `note_kind` (cinco valores), `format` (`free_text`/`soap`), `status` (`draft`/`finalized`, nasce `draft`). Conteudo condicionado ao formato por `check` (texto livre exige `content`; SOAP exige ao menos um dos quatro campos preenchido; nunca ambos os conjuntos ao mesmo tempo; nunca completamente vazia). `finalized_at`/`finalized_by` seguem o mesmo regime exclusivamente trigger-managed de `closed_at`/`closed_by`.
- `public.clinical_note_addenda` (adendo/retificacao, append-only): FK COMPOSTA QUADRUPLA `(clinical_note_id, patient_id, episode_id, hospital_id) -> clinical_notes(id, patient_id, episode_id, hospital_id)` — o adendo so pode apontar para uma evolucao do MESMO paciente, episodio e hospital declarados. Sem UPDATE, sem DELETE: apenas SELECT e INSERT.

Colunas comuns: `management_ref` (referencia publica opaca de 128 bits, 32 hex, unique + check, padrao DEC-057), `created_by`/`created_at` (autoria), `updated_at` com trigger onde aplicavel. Nenhum DELETE fisico em nenhuma tabela.

Invariantes no banco (migration de hardening `20260826020000`, incremental, aplicada apos o nucleo sem alterar retroativamente a migration original), com SQLSTATEs dedicados para que a aplicacao distinga cada condicao sem inspecionar texto de mensagem:

- `23P02` - episodio fechado nao pode ser reaberto nem alterado (trigger `block_episode_reopen`, bloqueia QUALQUER mutacao posterior a um episodio ja `closed`).
- `23P03` - episodio nao fecha com evolucao(oes) em rascunho pendente (trigger `block_episode_close_with_draft_notes`; sem cascata automatica de finalizacao — o operador finaliza ou remove a pendencia antes de fechar).
- `23P04` - evolucao finalizada e imutavel (trigger `block_finalized_clinical_note_mutation`, bloqueia QUALQUER alteracao posterior a uma linha ja `finalized`, incluindo tentativa de volta a `draft`).
- `check_violation` (23514, mesmo codigo ja usado nas Sprints 05/06 para "vinculo indisponivel") - evolucao criada fora de episodio aberto (`enforce_clinical_note_episode_open`); adendo apontando para evolucao ainda nao finalizada (`enforce_addendum_on_finalized_note`).

## C. Autorizacao e capacidades

Tres pares de permissoes semanticas semeados (nenhum papel novo; nenhum papel clinico proprio como `physician`/`nurse` foi inventado — ver secao G):

- `patients.read`/`patients.manage`, `care_episodes.read`/`care_episodes.manage`, `clinical_notes.read`/`clinical_notes.manage` (escopos organization e hospital).
- organization_admin e hospital_admin: leitura e gestao nos tres pares. Auditores: somente leitura nos tres pares. `member`: nenhuma permissao clinica. `platform_admin`: sem bypass.

`public.get_effective_hospital_capabilities` estendida (drop + recreate, semantica dos nove booleanos anteriores preservada) com `can_read_patients`, `can_manage_patients`, `can_read_care_episodes`, `can_manage_care_episodes`, `can_read_clinical_notes`, `can_manage_clinical_notes` — totalizando QUINZE booleanos. Permanece `SECURITY INVOKER`, `search_path` vazio, sempre uma linha. O resolver `resolveActiveHospitalCapabilities()` passou a validar quinze booleanos com Zod estrito.

## D. RLS

RLS habilitado nas quatro tabelas com privilegios base zerados e grants minimos:

- `hospital_patients`: SELECT de tabela; INSERT das colunas de cadastro; **sem UPDATE** (nenhuma acao de edicao nesta sprint); sem DELETE.
- `care_episodes`: SELECT; INSERT de `organization_id`/`hospital_id`/`patient_id`; UPDATE somente de `status` (`closed_at`/`closed_by` nunca recebem grant, exclusivamente trigger-managed).
- `clinical_notes`: SELECT; INSERT das colunas de cadastro/conteudo; UPDATE de `status` + campos de conteudo (`finalized_at`/`finalized_by` nunca recebem grant, exclusivamente trigger-managed).
- `clinical_note_addenda`: SELECT; INSERT das colunas de cadastro; **sem UPDATE, sem DELETE** (append-only).
- Policies fail-closed por permissao explicita via funcoes `app_private` existentes (Sprint 03A); INSERT exige adicionalmente hospital ativo visivel sob RLS nas duas tabelas de topo (`hospital_patients`, `care_episodes`). Nenhuma policy para anon; nenhum `USING (true)`; nenhum bypass de `platform_admin`.
- SECURITY INVOKER por construcao: a aplicacao le e muta diretamente as tabelas sob o cliente autenticado. NENHUMA funcao SECURITY DEFINER nova foi criada nesta sprint.

## E. Aplicacao

- Resolvers server-side em tres arquivos (`src/lib/auth/patients.ts`, `care-episodes.ts`, `clinical-notes.ts`), cada um com gate por capacidade de LEITURA antes de qualquer consulta, Zod estrito por linha, hospital SEMPRE derivado de `resolveActiveHospitalCapabilities()` (nunca argumento de funcao) e fail-closed integral. Diferente da Sprint 06, a referencia opaca (`managementRef`) e exposta a QUALQUER leitor autorizado (nao somente a quem gerencia): ela e o identificador estavel de NAVEGACAO entre paciente, episodio e evolucao, uma necessidade de leitura (auditor tambem precisa abrir a pagina do paciente), nunca um mecanismo de autorizacao.
- `resolveActivePatients(search?)` / `resolveActivePatientDetail(patientRef)`: lista com contagem de episodios por paciente e busca por nome/prontuario local filtrada em memoria (evita construir filtros `.or()` a partir de texto do usuario).
- `resolvePatientEpisodes(patientRef)`: episodios do paciente com contagem de evolucoes finalizadas/rascunho por episodio.
- `resolveEpisodeClinicalNotes(episodeRef)`, `resolveClinicalNoteDetail(noteRef)`, `resolvePatientClinicalSummary(patientRef)`: evolucoes de um episodio, detalhe de uma evolucao com seus adendos, e resumo clinico DERIVADO do episodio mais recente do paciente (ultima evolucao finalizada por medicina/enfermagem/multiprofissional, contagens, nenhuma reescrita de texto). Nomes de autor lidos de `public.profiles` via RLS pre-existente (`hospital_memberships.read`, mecanismo da Sprint 04, reutilizado sem nenhuma funcao SECURITY DEFINER nova).
- Server Actions (`src/app/(protected)/painel/assistencia/pacientes/actions.ts`): `createHospitalPatientAction`, `createCareEpisodeAction`, `closeCareEpisodeAction`, `createClinicalNoteAction`, `updateClinicalNoteDraftAction`, `finalizeClinicalNoteAction`, `createClinicalNoteAddendumAction`. Hospital/organizacao SEMPRE do gate `requireManage(...)`, nunca do FormData (testado explicitamente contra tentativa de injecao); patient/episode das evolucoes SEMPRE resolvidos no servidor a partir de `episodeRef`/`noteRef`. Nenhum DELETE. Erros do banco traduzidos sem vazar detalhe interno (23505 prontuario duplicado, 23514 vinculo/episodio indisponivel, 23P02/23P03/23P04 mapeados para mensagens amigaveis especificas, 42501 negado).
- Paginas (`force-dynamic`, `requirePortalAccess()` antes do resolver, nenhum acesso direto a Supabase/cookie): lista `/painel/assistencia/pacientes` (busca + criacao); detalhe `/painel/assistencia/pacientes/[patientRef]` com quatro abas por query string (`resumo` padrao, `evolucoes`, `episodios`, `dados`) e "Episodio atual" = o episodio OPEN mais recente (se nenhum estiver aberto, "Sem episodio assistencial aberto", sem exibir um fechado no lugar); `/painel/assistencia/pacientes/[patientRef]/evolucoes/[noteRef]` para visualizar/editar uma evolucao e seus adendos. Link "Pacientes" no painel condicionado a `canReadPatients`.
- Simplificacao de UX deliberada frente ao rascunho inicial da tela: a finalizacao de uma evolucao NOVA acontece em dois passos (salvar rascunho -> abrir a evolucao -> finalizar com confirmacao explicita), em vez de um botao composto "criar e finalizar" na propria tela de criacao — mantém a lista de Server Actions exatamente como enumerada (uma acao por operacao) e preserva a confirmacao textual de irreversibilidade ("Apos finalizar, o conteudo original nao podera ser alterado...") sempre visivel antes de finalizar.

## F. Auditoria

- Autoria e tempo registrados em cada linha (`created_by`/`opened_by`/`created_at`, mais `closed_by`/`closed_at` e `finalized_by`/`finalized_at` exclusivamente trigger-managed).
- Trilha transacional de eventos administrativos (`administrative_audit_events`) NAO foi estendida ao nucleo clinico nesta sprint: mesmo regime das Sprints 05/06 (DEC-059, DEC-060). Reavaliacao na Sprint 20.

## G. Itens conscientemente diferidos ou pendentes

- **RBAC clinico proprio**: esta sprint reutiliza o RBAC institucional existente (organization_admin/hospital_admin gerenciam, auditor le, member nada). Papeis clinicos proprios (`physician`, `nurse`, `physiotherapist`, `nutritionist` etc.) e validacao formal de credencial profissional/conselho ainda NAO existem; `discipline` e apenas uma classificacao do registro, nao uma prova de credenciamento. Consequencia registrada explicitamente: o papel `auditor` passa, a partir desta sprint, a enxergar PII e conteudo clinico real (nome, data de nascimento, texto de evolucao) pela primeira vez no sistema.
- Edicao de nome/nascimento/prontuario do paciente (rename): nenhuma acao de edicao de paciente existe nesta sprint.
- Trilha de auditoria transacional para mutacoes clinicas (ver secao F).
- Sector/leito no episodio, diagnostico, CID, triagem, prescricao, exame, sinal vital estruturado, balanco hidrico, documento medico, assinatura digital: fora do escopo, pertencem a sprints assistenciais futuras.
- Mapa de leitos e ocupacao (Sprint 08); Eventos do Episodio / linha do tempo (Sprint 09); resumo clinico permanece uma visao DERIVADA sem IA, sem voz e sem integracao externa.

## H. Testes

- Unitarios: 695 aprovados (50 arquivos), incluindo `sprint-07-static-security.test.ts` (revisao estatica: migrations, resolvers, actions, paginas — sem `service_role`, sem `auth.users`, sem SQL dinamico, sem bypass de platform_admin, grants minimos, SQLSTATEs dedicados) e `clinical-core-actions.test.ts` (Server Actions com Supabase mockado: entrada invalida rejeitada antes do gate, capacidade ausente nega antes do banco, hospitalId/organizationId SEMPRE do gate mesmo com tentativa de injecao via FormData, erros do banco mapeados sem vazar detalhe interno). Suites 04A/04B/06, `auth-capabilities` e os testes pgTAP 001/011/012 atualizados legitimamente para o contrato de quinze capacidades.
- pgTAP: 533 verificacoes no total (530 aprovadas; novo `013-sprint-07-clinical-core.test.sql` com 90 verificacoes proprias, 100% aprovado): estrutura, RLS, grants minimos (sem DELETE; sem UPDATE em `hospital_patients`/`clinical_note_addenda`; `closed_at`/`closed_by`/`finalized_at`/`finalized_by` sem grant de UPDATE), FK composta tripla e quadrupla, ciclo de vida completo do episodio (abre `open`, fecha uma vez, nunca reabre, nao fecha com rascunho pendente), ciclo de vida completo da evolucao (nasce `draft`, editavel, finaliza com `finalized_at`/`finalized_by` automaticos, imutavel a partir dai, nunca volta a `draft`), adendo somente sobre evolucao finalizada e append-only, isolamento entre hospitais e organizacoes, capacidades por papel (member negado, auditor leitura, hospital_admin/organization_admin gestao, platform_admin sem bypass), `management_ref` sem autorizacao nao concede acesso.
- Contaminacao local conhecida e NAO relacionada a Sprint 07 (mesma causa documentada nas Sprints 05/06): fixtures E2E preexistentes no banco local fazem `000-baseline` (verificacao 2) e `003-sprint-03a-rls` (verificacoes 21-22) falharem por contagem absoluta; `db:reset` resolveria mas foi deliberadamente NAO executado para preservar as fixtures reutilizadas pelo E2E. O teste pgTAP 013 proprio da Sprint 07 permanece 100% aprovado.

## I. E2E em navegador real

Chromium headless via CDP (WebSocket/fetch nativos do Node 24, sem dependencia nova instalada), contra o BUILD DE PRODUCAO local (`next build` + `next start`) com hidratacao real, autenticado como `orgadmin-a-e2e@local.test` (fixture fictícia pre-existente, organization_admin da Instituicao E2E A). 21 de 21 verificacoes aprovadas em sessao unica com reload completo apos cada mutacao relevante:

- login, selecao de contexto institucional (Hospital E2E A1), link "Pacientes" visivel no painel;
- cadastro de paciente pela interface, persistencia apos reload, busca por nome E por prontuario local;
- pagina do paciente sem episodio aberto antes da primeira abertura; abertura de dois episodios (multiplos episodios por paciente confirmados na interface);
- criacao de evolucao medica SOAP como rascunho, persistencia de RASCUNHO apos reload, edicao do rascunho persistida apos reload (valor lido diretamente do campo, nao do texto renderizado);
- fechamento de episodio com rascunho pendente BLOQUEADO com a mensagem amigavel especifica; finalizacao da evolucao com confirmacao explicita; evolucao FINALIZADA apos reload; nenhum formulario de edicao disponivel para evolucao finalizada;
- adendo sobre evolucao finalizada visivel apos reload, com o conteudo original preservado integralmente;
- fechamento do episodio bem-sucedido apos a pendencia resolvida; nenhum controle de reabertura de episodio existe na interface;
- resumo clinico exibindo a evolucao medica finalizada do episodio.

Escopo conscientemente reduzido frente ao roteiro completo (nove cenarios A-I do plano de execucao): os cenarios de enfermagem/multiprofissional (D/E) e a bateria completa de seguranca por papel (auditor somente leitura, member negado, isolamento cross-hospital/cross-organization em navegador) NAO foram exercitados em navegador nesta sprint porque as senhas dos demais usuarios fictícios E2E pre-existentes (`auditor-a1-e2e@local.test`, `member-a1-e2e@local.test`) sao desconhecidas e a instrucao de execucao proibiu redefini-las sem autorizacao explicita adicional. Essa cobertura de RBAC/isolamento existe de forma equivalente — e mais exaustiva — no pgTAP 013 (isolamento hospitalar e organizacional, member negado, auditor leitura-apenas, ausencia de bypass de platform_admin, todas as 90 verificacoes aprovadas), que exerce exatamente as mesmas policies de RLS que o navegador exerceria.

Descoberta e correcao durante a validacao E2E: a primeira implementacao de "episodio atual" escolhia o episodio mais recente por `opened_at` independentemente do status; corrigida para escolher especificamente o episodio ABERTO mais recente (retornando `null` quando nenhum episodio estiver aberto), conforme a secao 16 do roteiro de execucao — o resumo clinico permanece com a semantica original (episodio mais recente, aberto ou fechado), por ser uma visao de continuidade apos o encerramento.

Fixtures de teste (`e2e-s07-*`) integralmente removidas ao final, em ordem de FK (adendos -> evolucoes -> episodios -> pacientes), com contagem zerada conferida no banco.

## J. Criterio de encerramento

Atendido parcialmente com ressalva explicita: nucleo clinico (paciente, episodio, evolucao, adendo) com isolamento multi-tenant comprovado em pgTAP e em E2E real como gestor institucional; ciclo de vida completo validado ponta a ponta (rascunho -> finalizada -> imutavel; open -> closed -> nunca reaberto; fechamento bloqueado por pendencia); autorizacao semantica server-side com RLS como barreira final; `management_ref` nunca concede autorizacao; lint/typecheck/testes/build/db:lint verdes. Ressalva: a cobertura E2E de RBAC por papel (auditor/member) e de isolamento cross-tenant em navegador real fica registrada como pendente de senha/autorizacao (secao I), coberta equivalentemente por pgTAP. Sprint 08 NAO foi iniciada.

## K. Fora do escopo

- CPF, CNS, RG, telefone, endereco, e-mail pessoal, convenio, nome da mae, documento nacional, fotografia.
- Sector/leito no episodio, diagnostico, CID estruturado, triagem, prescricao, medicamentos, administracao medicamentosa, protocolos, exames, laboratorio, imagem, sinais vitais estruturados, balanco hidrico.
- Mapa do hospital e ocupacao de leitos (Sprint 08); Eventos do Episodio e linha do tempo (Sprint 09).
- Transferencia executada, alta estruturada, documentos medicos, assinatura digital, IA clinica, voz, integracoes externas.
- RBAC clinico proprio (papeis por categoria profissional e validacao de credencial) — ver secao G.
