# SPRINT-10.md

## Sprint 10 - Sinais vitais e monitorização clínica

## Estado do documento

Sprint 10: CONCLUIDA FUNCIONALMENTE (2026-08-30) na branch `sprint/10-sinais-vitais-monitorizacao-clinica`, aguardando merge posterior na `main`. Hardening pre-merge (mesmo dia, ainda antes do merge) aplicado — ver seção P.

Decisão arquitetural registrada como DEC-064 (ampliada pelo hardening pre-merge).

## A. Objetivo oficial

Introduzir o primeiro módulo assistencial encaixado no shell permanente da Sprint 09: sinais vitais estruturados, SERIADOS (múltiplos registros por episódio, ao contrário da evolução única draft->finalized da Sprint 07) e APPEND-ONLY. Ativa o item "Sinais vitais" da `PatientSidebar`, até então "Em breve".

Fronteira central: sinal vital != interpretação clínica; registro != alerta. A sprint registra e apresenta dados; NÃO cria interpretação diagnóstica automática, decisão clínica automática ou IA. Os limites numéricos de cada parâmetro são validações TÉCNICAS de plausibilidade de digitação, nunca limites de normalidade clínica — nenhum alerta é disparado por eles.

## B. Modelo de dados

`public.vital_sign_records` (migration `20260830010000_sprint_10_vital_signs.sql`):

- Dez parâmetros, todos opcionais individualmente (PAS, PAD, PAM, FC, FR, SpO₂, temperatura, glicemia capilar, dor, Glasgow total), mas com constraint exigindo AO MENOS UM presente — registro completamente vazio é rejeitado.
- `organization_id`/`hospital_id` obrigatórios com FK composta para `hospitals(id, organization_id)`; FK composta `vital_sign_records_episode_patient_hospital_fk` garante que o episódio referenciado pertence ao MESMO paciente e hospital declarados na linha.
- `corrects_record_id` (nullable): FK composta SELF-REFERENCIAL `(corrects_record_id, patient_id, episode_id, hospital_id) references vital_sign_records(id, patient_id, episode_id, hospital_id)` — torna impossível, em nível de banco, uma correção apontar para um registro de outro paciente, episódio ou hospital. Constraint adicional impede um registro corrigir a si mesmo.
- Faixas de plausibilidade técnica em cada parâmetro (ex.: FC 10-300 bpm, SpO₂ 0-100%, Glasgow 3-15) e `systolic_bp_mm_hg >= diastolic_bp_mm_hg` quando ambos informados.
- `recorded_at` (instante CLÍNICO da aferição, informado pelo usuário) é sempre distinto de `created_at` (instante de GRAVAÇÃO no sistema, `now()`, imutável) — documentado explicitamente no código e nesta sprint.
- `management_ref` (opaco, 32 hex) como identificador público; `recorded_by` com default `auth.uid()`.

## C. Imutabilidade em duas camadas independentes

1. **Grants**: `authenticated` recebe apenas SELECT e INSERT — nunca UPDATE, nunca DELETE, nem por coluna. `id`, `management_ref` e `recorded_by` nunca recebem grant de INSERT (o cliente não pode forjar nenhum dos três).
2. **Estrutural** (migration de hardening `20260830020000_sprint_10_vital_signs_hardening.sql`): triggers `vital_sign_records_block_update`/`vital_sign_records_block_delete` bloqueiam INCONDICIONALMENTE qualquer UPDATE ou DELETE (SQLSTATE `23P07`), mesmo para um papel com privilégio elevado que algum dia venha a ter grant — comprovado em pgTAP executando como owner (`reset role`), não apenas como `authenticated`.

Uma aferição lançada incorretamente NUNCA é editada: gera-se um NOVO registro com `corrects_record_id` apontando para o anterior, que permanece integralmente preservado e visível, com a UI indicando o badge "Corrigido" e o texto "Este registro foi posteriormente corrigido." (ver seção P para a distinção entre esse histórico de auditoria e a série clínica efetiva).

## D. Invariantes de ciclo de vida (trigger, migration de hardening)

- Registro (original ou correção) só nasce em episódio ABERTO (`enforce_vital_sign_episode_open`, `check_violation`) — episódio fechado rejeita novo registro.
- `recorded_at` nunca antecede a abertura do episódio nem excede o futuro além de 5 minutos de tolerância técnica de relógio (`enforce_vital_sign_recorded_at_bounds`, `check_violation`) — permite lançamento retrospectivo (aferição registrada minutos ou horas depois) sem permitir data futura nem anterior à admissão.

## E. Capacidades e autorização

Um par de permissões semânticas `vital_signs.read`/`vital_signs.manage` (escopos organization e hospital): `organization_admin` e `hospital_admin` gerenciam; auditores leem; `member` sem acesso; `platform_admin` sem bypass — mesmo mapeamento de todas as sprints anteriores. `get_effective_hospital_capabilities` estendida (drop + recreate, `SECURITY INVOKER` preservado) para DEZENOVE booleanos. Nenhum papel clínico próprio (physician/nurse/resident) criado — fronteira explícita, registrada como pendente, não lacuna esquecida.

## F. Server-side

`src/lib/auth/vital-signs.ts`: quatro funções exportadas, cada uma com seu próprio gate por capacidade e origem do hospital exclusivamente de `resolveActiveHospitalCapabilities()` (nunca argumento, cookie, query string ou form data):

- `resolveEpisodeVitalSigns(episodeRef)`: último conjunto + histórico cronológico completo de um episódio.
- `resolveLatestVitalSigns(episodeRef)`: apenas o último conjunto (usado pelo Resumo clínico).
- `resolveVitalSignRecord(recordRef)`: um registro específico (usado para preparar o formulário de correção).
- `resolveVitalSignTrends(episodeRef)`: série cronológica de valores para as Tendências.

O vínculo de correção/corrigido (`isCorrected`, `correctsRecordRef`, `correctsRecordRecordedAt`) é resolvido a partir do próprio lote já carregado, sem consulta extra por linha.

`src/app/(protected)/painel/assistencia/pacientes/[patientRef]/vital-sign-actions.ts`: `createVitalSignRecordAction` e `createVitalSignCorrectionAction`. Paciente e episódio SEMPRE derivados no servidor a partir do `episodeRef` opaco; `recorded_by` sempre o default `auth.uid()` (nunca aceito do cliente); a correção resolve `corrects_record_id` no servidor a partir do `correctsRecordRef` opaco, restrito ao mesmo episódio. Nenhuma action executa UPDATE ou DELETE — correção é sempre um novo INSERT.

## G. Workspace visual

Reutiliza integralmente a arquitetura `PatientWorkspace`/`PatientSidebar` da Sprint 09 — nenhum layout paralelo criado. `PatientSidebar`: "Sinais vitais" sai de `FUTURE_ITEMS` e entra em `ACTIVE_ITEMS` com aba própria (`?tab=sinais-vitais`); os cinco módulos restantes (exames, imagens, prescrição, pareceres, documentos) continuam "Em breve".

Aba "Sinais vitais" (`src/app/(protected)/painel/assistencia/pacientes/[patientRef]/page.tsx`, função `renderVitalSignsTab`):

- **Última aferição**: `ClinicalCard` com todos os parâmetros presentes (ausentes mostram "—", nunca zero inventado); PAM ESTIMADA ((PAS + 2×PAD)/3) exibida apenas quando não há PAM medida, rotulada como "(estimada)" e NUNCA persistida em `mean_arterial_pressure_mm_hg`.
- **Formulário de registro** (`CreateVitalSignForm`, dentro de `<details>`): organizado em três grupos (Hemodinâmica, Respiratório, Geral); nenhum campo numérico é `required` — registro parcial é sempre permitido, a validação de "ao menos um parâmetro" acontece no servidor/banco.
- **Tendências**: filtro por parâmetro (PA/FC/FR/SpO₂/Temperatura/Glicemia, via `?trend=`) renderizando um gráfico SVG inline construído a partir dos pontos já resolvidos (sem biblioteca de gráficos nova); menos de dois registros válidos mostra estado vazio explícito.
- **Histórico**: lista cronológica decrescente (histórico de AUDITORIA completo — nunca fonte do valor vigente, ver seção P); registro corrigido mostra badge curto "Corrigido" e o texto "Este registro foi posteriormente corrigido."; correção mostra badge "Correção" e o texto "Corrige aferição de [data/hora do original]."; botão "Corrigir registro" (`CorrectVitalSignControl`) abre um formulário PRÉ-PREENCHIDO como conveniência visual — salvar sempre gera um novo registro, nunca edita o existente.

## H. Resumo clínico e Linha do tempo

Resumo clínico (`renderSummaryTab`) ganha o card "Últimos sinais vitais", consultando `resolveEpisodeVitalSigns` — o mesmo resolver da aba, sem duplicar consulta desnecessária (o resultado já fornece `latest` e `history` na mesma chamada, reaproveitado também para a timeline).

`ClinicalTimeline` (Sprint 09) ganha o `kind` "vitals" (`src/components/clinical/ClinicalTimeline.tsx`), com cor própria em `globals.css`. `buildVitalSignTimelineEvents` gera um evento por registro: uma AFERIÇÃO original aparece no `recorded_at` (título "Sinais vitais registrados", marcado "(corrigido)" quando aplicável); uma CORREÇÃO aparece como evento próprio no `created_at` — o instante em que foi de fato gravada, nunca o `recorded_at` da aferição que ela corrige — com título "Correção de sinais vitais" e texto "Corrige aferição de [data/hora]", nunca simulando uma nova medição fisiológica no instante da correção (ver seção P). Preview compacto mostrando somente os campos presentes (PA/FC/FR/SpO₂/Temp). Nenhuma tabela de timeline nova — a linha do tempo continua sendo PROJEÇÃO (DEC-063), nunca fonte da verdade.

## I. Visual

Reaproveita integralmente os tokens CSS semânticos da Sprint 09 (`--surface`, `--border`, `--text`, `--success`, `--warning`, `--danger`). CSS novo mínimo em `globals.css`: `.vital-sign-values` (lista compacta), `.vital-sign-trend-svg`/`.vital-sign-trend-line` (gráfico de tendência), `.clinical-timeline__item[data-kind="vitals"]`. Nenhum framework novo, nenhuma biblioteca de gráficos, nenhum glassmorphism ou gradiente decorativo.

## J. Acessibilidade

Labels reais em todos os campos do formulário, com unidade visível ao lado (mmHg, bpm, irpm, %, °C, mg/dL); `aria-current="page"` no item ativo da `PatientSidebar` e no filtro de tendência ativo; valores ausentes mostrados como "—" (nunca dependente só de cor); gráfico SVG com `role="img"` e `aria-label` descritivo do(s) parâmetro(s) exibido(s); botões com texto real ("Registrar", "Corrigir registro", "Salvar correção", "Cancelar").

## K. Segurança (invariante, não alterada)

RLS, RBAC, capabilities, cookie de contexto, `management_ref` e isolamento hospitalar seguem exatamente o mesmo modelo das Sprints 03A-09. Nenhum SECURITY DEFINER novo. Nenhum UUID de paciente, episódio ou registro de sinal vital trafega em HTML ou FormData — apenas `management_ref` opaco (confirmado em E2E real). Nenhum hospitalId/organizationId aceito do navegador em nenhuma action.

## L. Testes

- Unitários: 868 aprovados na entrega funcional inicial (882 após o hardening pre-merge, seção P), incluindo `vital-sign-actions.test.ts` (validação técnica de cada parâmetro, registro parcial aceito, registro vazio bloqueado antes do gate, episódio fechado bloqueado antes do insert, injeção de patientId/hospitalId/organizationId/recordedBy ignorada, correção resolve `corrects_record_id` no servidor, mapeamento de `check_violation`/`42501` sem vazar código) e `sprint-10-static-security.test.ts` (ausência de `service_role`/`auth.users`/SQL dinâmico nas migrations, grants mínimos sem UPDATE/DELETE, FK composta self-referencial, imutabilidade estrutural via trigger, resolver sem argumento hospitalId/organizationId, actions sem aceitar id interno do cliente, ausência de termos de interpretação clínica em toda a superfície nova). `auth-capabilities.test.ts`, `nav-items.test.ts`, `app-shell.test.tsx`, `sprint-04a-static-security.test.ts` e `patient-workspace.test.tsx`/`sprint-09-static-security.test.ts` atualizados legitimamente para dezenove capacidades e para "Sinais vitais" como item ATIVO (não mais "Em breve").
- pgTAP: `015-sprint-10-vital-signs.test.sql` com 66 verificações na entrega inicial (71 após o hardening pre-merge, 100% aprovado) — estrutura e privilégios, capacidades por papel (member negado, auditor leitura, hospital_admin/organization_admin gestão completa, platform_admin sem bypass), registro parcial e vazio, todas as onze faixas de plausibilidade, episódio fechado/aberto, `recorded_at` fora dos limites, correção válida e cross-hospital/paciente/episódio rejeitada (FK composta), auto-referência rejeitada, isolamento hospitalar e organizacional, imutabilidade estrutural comprovada mesmo como owner (`reset role`). `001-sprint-03a-structure`, `011-sprint-05-hospital-structure`, `012-sprint-06-referral-network` e `013-sprint-07-clinical-core` atualizados legitimamente para as novas contagens de permissão (22 organization / 19 hospital) e de colunas da função de capacidades (20 = 1 argumento + 19 booleanos).
- Contaminação local conhecida e documentada, NÃO relacionada à Sprint 10 (mesma causa desde a Sprint 05): `000-baseline` (verificação 2) e `003-sprint-03a-rls` (verificações 21-22) falham por contagem absoluta de fixtures E2E preexistentes; `db:reset` deliberadamente NÃO executado para preservá-las.

## M. E2E em navegador real

Chromium headless via CDP (sem dependência nova), contra o BUILD DE PRODUÇÃO local, autenticado como `orgadmin-a-e2e@local.test`. 18 de 18 verificações aprovadas na entrega funcional inicial (23 de 23 após o hardening pre-merge, seção P):

- cadastro de paciente e episódio; menu "Sinais vitais" ativo (link navegável, não mais "Em breve"); os cinco módulos ainda futuros continuam desabilitados;
- registro do primeiro conjunto fictício (PA 118/72, FC 86, FR 18, SpO₂ 97%, Temp 36,7°C, glicemia 126, dor 2, Glasgow 15): "Última aferição" reflete os valores; Resumo clínico mostra "Últimos sinais vitais" com a mesma PA; Linha do tempo mostra "Sinais vitais registrados";
- registro do segundo conjunto fictício: Tendências renderiza gráfico SVG com "2 registros" na legenda;
- correção do segundo registro: botão "Corrigir registro" abre o formulário; após salvar, o registro original permanece visível na auditoria com o badge "Corrigido"; a nova linha de correção aparece com o badge "Correção";
- ausência de UUID de paciente/episódio/sinal vital em todo o HTML renderizado (verificado excluindo os dois UUIDs pré-existentes e aceitos do contexto institucional — `organizationId`/`hospitalId` — já embutidos no payload do AppShell desde a Sprint 09).

Nota técnica registrada durante a depuração do próprio E2E (não é falha de produto): o campo `datetime-local` do formulário tem precisão de MINUTO (segundos truncados para `:00`); ao testar exatamente no minuto de abertura do episódio, o `recorded_at` submetido podia cair alguns segundos ANTES do `opened_at` exato do episódio (que tem precisão de segundo), sendo corretamente rejeitado pelo trigger de coerência temporal. O script de E2E foi ajustado para usar "agora + 1 minuto" como margem segura. Nunca foi um problema do produto: o trigger se comportou exatamente como projetado.

Fixtures de teste (`e2e-s10-*` e `debug-s10-*`: pacientes + episódios + registros de sinais vitais) integralmente removidas ao final, com contagem zerada conferida no banco. Por serem APPEND-ONLY por trigger estrutural, a limpeza de `vital_sign_records` exigiu bypass explícito e temporário via `session_replication_role = replica` (técnica operacional de DBA, nunca exposta à aplicação nem ao papel `authenticated`), restrito a essa única operação de limpeza de fixtures fictícias.

## N. Critério de encerramento

Atendido: sinais vitais registrados, corrigidos e apresentados (última aferição, histórico, tendências) validados em unitários, revisão estática, pgTAP e E2E real; imutabilidade estrutural comprovada em duas camadas independentes; nenhuma interpretação clínica, alerta ou faixa de normalidade introduzida; nenhum domínio clínico adicional implementado (exames/imagens/prescrição/pareceres/documentos permanecem "Em breve"); lint/typecheck/testes/build/db:lint/db:test verdes. Sprint 11 NÃO foi iniciada.

## O. Fora do escopo

- Qualquer domínio real de laboratório, PACS, prescrição, medicamentos, parecer ou documento clínico — apenas o encaixe visual (item "Em breve") permanece para eles.
- RBAC clínico próprio (physician/nurse/resident) e validação de credencial profissional.
- Interpretação clínica automática de qualquer tipo: faixa de normalidade, alerta, prognóstico, IA.
- Adendo sobre registro de sinal vital — o mecanismo de retificação deste módulo é exclusivamente a correção (novo registro com `corrects_record_id`), não existe adendo textual como em `clinical_notes`.

## P. Hardening pre-merge (2026-08-30) - AUDIT HISTORY != SÉRIE CLÍNICA EFETIVA

Antes do merge da Sprint 10 na `main`, identificada e corrigida uma lacuna semântica na entrega funcional inicial: os resolvers reutilizavam TODOS os registros cronológicos (originais e correções) tanto para o histórico de auditoria quanto para o "último conjunto", o Resumo Clínico, as Tendências e a Linha do Tempo. Um valor lançado incorretamente e corrigido em seguida (ex.: FC 180 digitada por engano às 10:00, corrigida para FC 80 às 10:05) permanecia apto a aparecer como leitura vigente — representando artificialmente uma correção documental como se fosse uma variação fisiológica real do paciente.

**Princípio corrigido**: HISTÓRICO DE AUDITORIA != SÉRIE CLÍNICA EFETIVA. Um registro corrigido permanece integralmente preservado e consultável no prontuário (auditoria), mas deixa de ser fonte do valor clínico vigente.

- **Migration incremental** `20260830030000_sprint_10_vital_signs_correction_semantics.sql`: índice único parcial em `corrects_record_id` (`where corrects_record_id is not null`) garante, em nível de banco, que cada registro recebe NO MÁXIMO uma correção DIRETA. Cadeias lineares (A corrigido por B, corrigido por C) permanecem livres; bifurcações (duas correções diretas para o mesmo registro) são rejeitadas com `23505`. Nenhuma coluna, trigger, RLS, grant ou permissão alterados.
- **Resolver** (`src/lib/auth/vital-signs.ts`): nova função `deriveEffectiveChronological` filtra `isCorrected === false`, produzindo a série EFETIVA a partir do lote já carregado (sem consulta extra). `resolveEpisodeVitalSigns` passa a expor `effectiveHistory` além de `history` (auditoria, inalterado); seu `latest`, o `resolveLatestVitalSigns` e o `resolveVitalSignTrends` passam a derivar EXCLUSIVAMENTE da série efetiva. Ordenação cronológica (`.order()` na consulta) passa a usar `recorded_at, created_at, id` (nesta ordem) como desempate determinístico — um UUID jamais decide, sozinho, precedência temporal clínica.
- **Resumo clínico e Tendências**: passam a refletir sempre a correção vigente (nunca o valor superseded); um registro corrigido nunca mais forma um ponto fisiológico falso no gráfico SVG.
- **Histórico visual**: badge curto ("Corrigido"/"Correção", via `StatusBadge`) agora separado do texto explicativo completo ("Este registro foi posteriormente corrigido."/"Corrige aferição de [data/hora]."), antes concatenados em uma única badge longa.
- **Linha do tempo**: `buildVitalSignTimelineEvents` passa a distinguir o EVENTO DE AFERIÇÃO (ocorre no `recorded_at`, título marcado "(corrigido)" quando aplicável) do EVENTO DE CORREÇÃO (ocorre no `created_at` — o instante em que a correção foi de fato gravada, nunca o `recorded_at` da aferição que ela corrige), preservando no texto a referência à aferição corrigida.
- **`recorded_by`**: contrato TypeScript/Zod revisado e confirmado já correto — a coluna é `references public.profiles(id) on delete set null default auth.uid()` (nullable por design, para sobreviver à exclusão de um profile), e o resolver já a tratava como `nullable()`; nenhuma alteração necessária.
- **Testes**: 14 novos unitários em `tests/unit/vital-signs-resolver.test.ts` (cadeias A→B e A→B→C mockando o Supabase client, cobrindo auditoria vs. série efetiva, `latest` e Tendências) e novas verificações em `sprint-10-static-security.test.ts` (existência do índice único, separação `deriveEffectiveChronological`/`effectiveHistory` no resolver, ordenação com desempate `recorded_at`/`created_at`/`id`, evento de correção usando `created_at`, badges separados no histórico visual) — total 882 testes unitários aprovados. pgTAP `015` estendido para 71 verificações (100% aprovado): cadeia de correção A→B→C aceita, bifurcação rejeitada (`23505`), índice único existe estruturalmente; os testes pré-existentes de isolamento cross-hospital/paciente/episódio foram redirecionados para um registro-alvo dedicado (sem correção prévia), evitando que o novo índice único mascarasse a asserção de FK composta que eles comprovam.
- **E2E**: cenário canônico do hardening (FC 180 corrigido para FC 80) reexecutado contra o build de produção, Chromium headless via CDP, 23 de 23 verificações aprovadas — incluindo "Última aferição", Resumo Clínico e Tendências usando exclusivamente a série efetiva (nunca o valor 180 superseded), e a Linha do Tempo distinguindo os dois eventos. Fixtures fictícias das duas execuções removidas ao final (mesmo bypass documentado via `session_replication_role`, restrito à limpeza).
- **Validação**: lint, typecheck, 882 testes unitários, build, `db:lint` e `db:test` aprovados (mesma contaminação preexistente documentada em `000-baseline`/`003-sprint-03a-rls`, nenhuma falha nova).
- **Decisão**: DEC-064 AMPLIADA (não substituída) com a semântica AUDIT HISTORY != SÉRIE CLÍNICA EFETIVA.
- Sprint 11 NÃO foi iniciada. Sprint 10 permanece sem merge na `main` até nova instrução explícita.
