# SPRINT-11.md

## Sprint 11 - Exames laboratoriais e resultados

## Estado do documento

Sprint 11: CONCLUIDA FUNCIONALMENTE (2026-08-30) na branch `sprint/11-exames-laboratoriais-resultados`, criada a partir da nova `main` pos-merge da Sprint 10, aguardando merge posterior.

Decisão arquitetural registrada como DEC-065.

## A. Objetivo oficial

Introduzir o primeiro módulo de EXAMES LABORATORIAIS no workspace assistencial: solicitação, coleta e resultado como TRÊS fatos distintos e propositalmente separados (nunca colapsados em um único registro). Ativa o item "Resultados de exames" da `PatientSidebar`, até então "Em breve".

Fronteira central: solicitação != coleta != resultado; resultado != interpretação clínica; resultado preliminar != resultado final; resultado corrigido != resultado apagado; valor informado pelo laboratório != valor calculado pelo sistema. Nenhuma IA, nenhum diagnóstico automático, nenhuma conduta automática.

Escopo desta sprint: apenas exames LABORATORIAIS. Imagens/PACS/laudos radiológicos/anatomia patológica/prescrição/medicamentos/integração LIS/HL7-FHIR/interpretação automática/alerta clínico automático ficam fora.

## B. Modelo de dados

Três tabelas (migration `20260830040000_sprint_11_laboratory_exams.sql`):

- **`public.laboratory_orders`** (SOLICITAÇÃO): `status` (`requested`/`collected`/`partially_resulted`/`resulted`/`cancelled`), `requested_at`/`requested_by` (default `auth.uid()`), `collected_at`/`collected_by` (par: ambos nulos ou ambos preenchidos). FK composta `(episode_id, patient_id, hospital_id)` garante coerência com o episódio.
- **`public.laboratory_order_items`** (ITENS): um exame/componente por linha (`exam_name`, `local_code` opcional, `specimen_type` opcional). FK composta garante que o item pertence à MESMA solicitação/hospital/organização.
- **`public.laboratory_results`** (RESULTADO): `result_type` (`numeric`/`text`) com constraint numeric XOR text; `unit`/`reference_range_text`/`source_flag` SEMPRE dado da ORIGEM (laboratório), nunca calculado; `status` (`preliminary`/`final`); `resulted_at` (instante do resultado, distinto de `created_at`); `corrects_result_id` (correção, FK composta self-referencial restrita ao MESMO item/paciente/episódio/hospital).

## C. Imutabilidade em duas camadas (itens e resultados)

1. **Grants**: `authenticated` recebe SELECT+INSERT em `laboratory_order_items`/`laboratory_results` — NUNCA UPDATE, NUNCA DELETE. `laboratory_orders` recebe UPDATE restrito, por coluna, a `status`/`collected_at`/`collected_by` (transição operacional, nunca conteúdo clínico).
2. **Estrutural** (migration de hardening `20260830050000_sprint_11_laboratory_results_hardening.sql`): trigger `block_laboratory_immutable_mutation` bloqueia INCONDICIONALMENTE qualquer UPDATE/DELETE em itens e resultados (SQLSTATE `23P08`), mesmo para owner.

Um resultado corrigido NUNCA é editado: gera-se um NOVO `laboratory_result` com `corrects_result_id`, e o original permanece integralmente preservado.

## D. Invariantes de ciclo de vida

- Nova solicitação só nasce em episódio ABERTO (`enforce_laboratory_order_episode_open`, `check_violation`).
- Solicitação CANCELADA é imutável: nenhuma transição de status posterior (`block_cancelled_laboratory_order_update`, SQLSTATE `23P09`).
- Resultado não pode ser lançado para solicitação cancelada, nem para episódio que deixou de estar aberto (`enforce_laboratory_result_order_state`, `check_violation`).
- `resulted_at` nunca antecede a abertura do episódio nem excede o futuro além de 5 minutos de tolerância técnica (`enforce_laboratory_result_resulted_at_bounds`, `check_violation`) — mesmo padrão da Sprint 10.
- Cadeia de correção linear, nunca bifurcada: índice único parcial em `corrects_result_id` (`where corrects_result_id is not null`) — no máximo uma correção DIRETA por resultado, aplicado desde o início (não como hardening posterior, lição da Sprint 10 já incorporada).

## E. Capacidades e autorização

Par de permissões semânticas `laboratory_exams.read`/`laboratory_exams.manage` (escopos organization e hospital): `organization_admin`/`hospital_admin` gerenciam; auditores leem; `member` sem acesso; `platform_admin` sem bypass — mesmo mapeamento das sprints anteriores. `get_effective_hospital_capabilities` estendida para VINTE E UM booleanos. Nenhum papel clínico próprio (médico/enfermagem/laboratório) criado.

## F. Server-side

`src/lib/auth/laboratory-exams.ts`: cinco funções exportadas, hospital sempre de `resolveActiveHospitalCapabilities()`:

- `resolveEpisodeLaboratoryOrders(episodeRef)`: todas as solicitações de um episódio, com itens e resultados (auditoria + série efetiva).
- `resolveLaboratoryOrder(orderRef)`: uma solicitação específica.
- `resolveLatestLaboratoryResults(episodeRef, limit)`: resultados efetivos mais recentes (Resumo Clínico).
- `resolveLaboratoryResultHistory(episodeRef)`: histórico de auditoria completo (Linha do Tempo).
- `resolveEffectiveLaboratoryResults(episodeRef)`: série clínica efetiva completa.

**AUDIT HISTORY != SÉRIE CLÍNICA EFETIVA desde o início** (lição incorporada da Sprint 10, não deferida para hardening posterior): `deriveEffectiveChronological`-equivalente já embutido em `loadEpisodeOrders`, produzindo `results` (auditoria) e `effectiveResults`/`latestResult` (série efetiva, exclui resultados corrigidos) por item.

`laboratory-exam-actions.ts`: `createLaboratoryOrderAction`, `markLaboratoryOrderCollectedAction`, `cancelLaboratoryOrderAction`, `createLaboratoryResultAction`, `createLaboratoryResultCorrectionAction`. Paciente/episódio/item SEMPRE derivados no servidor a partir de referências opacas; `requested_by`/`reported_by` sempre `auth.uid()`; `collected_by` sempre `auth.getUser()` no servidor (nunca aceito do cliente, já que é uma coluna de UPDATE sem default aplicável).

## G. Workspace visual

Reutiliza `PatientWorkspace`/`PatientSidebar` da Sprint 09/10. "Resultados de exames" sai de `FUTURE_ITEMS` e entra em `ACTIVE_ITEMS` com aba própria (`?tab=exames`); os quatro módulos restantes (imagens, prescrição, pareceres, documentos) continuam "Em breve".

Aba "Resultados de exames": botão "+ Solicitar exame" (formulário com itens dinâmicos, "+ Adicionar item"); filtros Todos/Pendentes/Coletados/Com resultado; lista de solicitações com status, itens, resultado mais recente por item, formulário de novo resultado (numérico ou texto) e histórico de auditoria com badges "Corrigido"/"Correção".

## H. Resumo clínico e Linha do tempo

Resumo clínico ganha o card "Exames recentes" (`resolveEffectiveLaboratoryResults`, limitado a 5), com link "Ver todos os exames". `ClinicalTimeline` ganha o `kind` "lab": eventos "Exame solicitado" (`requested_at`), "Coleta registrada" (`collected_at`), "Resultado preliminar/final" (`resulted_at`, marcado "(corrigido)" quando aplicável) e "Correção de resultado" (`created_at` — instante da correção, preservando no texto a referência ao resultado corrigido). Nenhuma tabela de timeline nova.

## I. Visual, acessibilidade e privacidade

Mesmo design system das Sprints 09/10 (clean, técnico, hospitalar). CSS novo mínimo: `.laboratory-order-item`, `.laboratory-result-value`. Labels reais, unidades sempre visíveis, `aria-current` no menu, status nunca dependente só de cor. Apenas dados fictícios em fixtures/testes; nenhum UUID em URL/HTML/FormData; nenhum hospitalId/organizationId no navegador.

## J. Testes

- Unitários: 962 aprovados, incluindo `laboratory-exam-actions.test.ts` (19 testes: validação técnica, injeção de patientId/hospitalId/requestedBy/collectedBy/reportedBy ignorada, `collected_by` sempre de `auth.getUser()`, episódio fechado bloqueado, numeric/text mutuamente exclusivos, correção resolve `corrects_result_id` no servidor restrito ao mesmo item), `laboratory-exams-resolver.test.ts` (5 testes: cadeia A→B com auditoria/série efetiva mockando o Supabase client) e `sprint-11-static-security.test.ts` (54 verificações: ausência de `service_role`/`auth.users`/SQL dinâmico, grants mínimos, FK composta, imutabilidade estrutural, separação audit/effective, evento de correção no `created_at`, regressão do `step="any"` no campo numérico).
- pgTAP: novo `016-sprint-11-laboratory-exams.test.sql` com verificações de estrutura/privilégios, capacidades por papel, episódio aberto/fechado, numeric XOR text, cadeia de correção A→B→C aceita, bifurcação rejeitada (`23505`), cross-hospital/paciente/episódio/order rejeitados (FK composta), solicitação cancelada imutável (`23P09`) e não recebe resultado, imutabilidade estrutural mesmo como owner (`23P08`), isolamento hospitalar/organizacional. `001`/`011`/`012`/`013` atualizados legitimamente para as novas contagens (24 permissões organization / 21 hospital; 22 colunas de capacidades = 1 argumento + 21 booleanos).
- Contaminação local conhecida, NÃO relacionada à Sprint 11: `000-baseline` (verificação 2) e `003-sprint-03a-rls` (verificações 21-22).

## K. E2E em navegador real

Chromium headless via CDP contra o BUILD DE PRODUÇÃO local. 24 de 24 verificações aprovadas: cadastro de paciente/episódio; menu "Resultados de exames" ativo; solicitação com 3 itens (Hemograma/Sódio/Potássio); coleta; registro de resultados numéricos fictícios (Sódio 138 mmol/L, Potássio 4,2 mmol/L); Resumo Clínico e Linha do Tempo integrados; correção do Sódio (138→139) com badges "Corrigido"/"Correção", série efetiva refletindo 139 em toda a interface; ausência de UUID clínico no HTML.

**Bug real de produto encontrado e corrigido durante o E2E**: o campo `numericValue` (`<input type="number">`) não tinha o atributo `step`, fazendo o HTML5 validar como INTEIRO (`step=1`) por padrão — um valor decimal como "4,2" (potássio) falhava `checkValidity()` e o navegador bloqueava o submit SILENCIOSAMENTE (nenhuma requisição ao servidor, nenhum erro visível), enquanto valores inteiros (ex.: sódio 138) sempre funcionavam. Corrigido com `step="any"`; adicionada verificação estática de regressão.

Fixtures `e2e-s11-*` (pacientes + episódios + solicitações + itens + resultados) removidas ao final; limpeza de `laboratory_results`/`laboratory_order_items` exigiu o mesmo bypass documentado via `session_replication_role`, restrito à limpeza.

## L. Critério de encerramento

Atendido: solicitação/coleta/resultado registrados e apresentados, validados em unitários, revisão estática, pgTAP e E2E real; imutabilidade estrutural comprovada em duas camadas; AUDIT HISTORY != SÉRIE CLÍNICA EFETIVA aplicada desde o núcleo (sem hardening posterior necessário); nenhuma interpretação clínica introduzida; lint/typecheck/testes/build/db:lint/db:test verdes. Sprint 12 NÃO foi iniciada.

## M. Fora do escopo

- Imagens, PACS, laudos radiológicos, anatomia patológica, prescrição, medicamentos, integração LIS, HL7/FHIR.
- RBAC clínico próprio (médico/enfermagem/laboratório) e validação de credencial profissional.
- Interpretação clínica automática de qualquer tipo: faixa de normalidade calculada, alerta, prognóstico, IA. `source_flag`/`reference_range_text` são sempre dado repassado da origem, nunca calculado.
- Catálogo nacional de exames — nomes de exame são texto livre nesta sprint.

## N. Sprint 11B — Hardening clínico do modelo de resultados (2026-09-06)

O núcleo (seções A-M) resolve exames de UM analito. Exames reais multicomponentes (hemograma, gasometria) exigiam consolidar o modelo antes do merge.

### N.1 Novo modelo: componente como snapshot imutável

Migration `20260901010000_sprint_11_laboratory_result_components.sql` cria `public.laboratory_result_components`:

- **EXAME SOLICITADO (`laboratory_order_items`) != ANALITO/COMPONENTE**; **RESULTADO (`laboratory_results`) = VERSÃO/CABEÇALHO** seriado; **COMPONENTE = VALOR CLÍNICO INDIVIDUAL**, snapshot imutável da versão. 1 componente = exame simples; N componentes = painel — o MESMO modelo, nunca dois modelos paralelos.
- FK composta `laboratory_result_components_result_chain_fk` amarra `(result_id, order_item_id, order_id, hospital_id, organization_id)` à MESMA linha declarada pelo resultado — impossível, em nível de banco, um componente "vazar" para outro resultado/item/solicitação/hospital/organização.
- Append-only pela mesma dupla camada já validada nas demais tabelas: grant apenas SELECT/INSERT + trigger estrutural incondicional (`block_laboratory_immutable_mutation`, reaproveitado, `23P08`).
- Compatibilidade retroativa: um resultado gravado pelo núcleo (sem linha em `laboratory_result_components`) é lido pelo resolver como um componente SINTÉTICO derivado dos campos escalares legados do cabeçalho — a UI nunca distingue "resultado antigo" de "resultado novo com 1 componente". `result_type`/`numeric_value`/`text_value`/`unit`/`reference_range_text`/`source_flag` em `laboratory_results` tornam-se LEGACY/DEPRECATED (constraint `laboratory_results_legacy_scalar_consistency` substitui a XOR original, aceitando também o cabeçalho "vazio"). Nenhum dado existente é tocado; a proteção contra novos writes legados é ARQUITETURAL (a RPC de escrita nunca referencia essas colunas), não um `REVOKE` de grant — avaliado e descartado por quebrar a própria compatibilidade de leitura nos cenários de teste que a simulam.

### N.2 Finalization != Correction

Dois novos campos em `laboratory_results`: `supersedes_result_id`/`supersession_reason` (`finalization`|`correction`), substituindo `corrects_result_id` para NOVAS gravações (o campo legado permanece, nunca mais escrito, sempre lido como `correction` para compatibilidade).

- `enforce_laboratory_result_supersession`: finalization exige predecessor `preliminary` e novo resultado `final`; correction exige predecessor `final` e novo resultado `final` — validado em nível de banco (`check_violation`).
- Anti-bifurcação: índice único parcial em `supersedes_result_id`, mesma semântica madura já aplicada a `corrects_result_id`.
- Cadeia validada: A preliminary → B final (finalization) → C final (correction); `auditHistory` preserva A/B/C; `effectiveResult`/`supersededBy` aponta somente para C.

### N.3 Criação atômica

`public.create_laboratory_result_with_components` (SECURITY INVOKER, `set search_path = ''`) grava cabeçalho + N componentes em uma única chamada. Nunca contorna RLS — cada INSERT interno permanece sujeito às policies do usuário chamador; se qualquer inserção falhar, a chamada inteira é revertida (nunca cabeçalho órfão, nunca componente sem cabeçalho). Server Actions (`createLaboratoryResultAction`, a nova `finalizeLaboratoryResultAction`, `createLaboratoryResultCorrectionAction`) chamam exclusivamente essa RPC via um wrapper tipado único (`createLaboratoryResultWithComponents`).

### N.4 Aplicação e UI

- `laboratory-exams.ts`: `LaboratoryResult.components[]` (sempre populado, real ou sintético); `supersededBy: { managementRef, resultedAt, reason }` substitui `isCorrected`.
- `laboratory-exam-controls.tsx`: `ComponentFieldSets` com "+ Adicionar componente" dinâmico (mesma técnica de fieldsets dinâmicos já usada para itens da solicitação); `FinalizeLaboratoryResultControl` novo.
- `page.tsx`: badges distintos por motivo de supersessão — preliminar substituído por finalization mostra "Substituído pelo resultado final" (NUNCA "Corrigido"); final substituído por correction mostra "Corrigido" no antigo e "Correção" no novo. Um RESULT gera um evento na timeline, nunca um evento por componente (`buildLaboratoryTimelineEvents` itera `item.results`, não os componentes).

### N.5 Testes e validação

- Unitários: 987 aprovados (25 adicionados/ajustados nesta etapa: RPC atômica, painel multicomponente, finalização, resolver com componente sintético, static-security da nova migration).
- pgTAP: `016-sprint-11-laboratory-exams.test.sql` ampliado NO MESMO ARQUIVO (117 verificações, 100% aprovado) — não criado um `017` separado, por não haver motivo técnico que justificasse.
- E2E real (Chromium headless via CDP, build de produção): 27/27 verificações — hemograma com 4 componentes; sódio preliminar (138) → finalizado (139) → corrigido (140); badges corretos em cada etapa; resultado efetivo e Resumo Clínico mostrando 140; Linha do Tempo com os três eventos distintos; ausência de UUID clínico.
- Dois bugs de SCRIPT de E2E (não de produto) diagnosticados e corrigidos durante a validação: (1) cliques síncronos em "+ Adicionar componente" sem aguardar o re-render do React; (2) o mesmo truncamento de minuto do `datetime-local` já documentado nas Sprints 10/11 (o formulário de registro de painel não recebia a margem de segurança "+1 minuto" que os demais formulários do script já usavam).
- Contaminação local PRÉ-EXISTENTE e não relacionada (uma linha fictícia órfã em `administrative_audit_events`, remanescente de sessão anterior) identificada, confirmada com o usuário e removida — `db:test` retornou à base documentada de três falhas conhecidas.

### N.6 Critério de encerramento (11B)

Atendido: modelo de componentes e supersessão implementado com integridade relacional total, compatibilidade retroativa comprovada por teste dedicado, criação atômica garantida por RPC SECURITY INVOKER, validado em unitários/pgTAP/E2E real. Nenhuma capability nova; nenhum papel clínico novo; nenhuma interpretação automática introduzida. Sprint 11 (núcleo + hardening) permanece SEM MERGE. Sprint 12 e UX-01 NÃO foram iniciadas.
