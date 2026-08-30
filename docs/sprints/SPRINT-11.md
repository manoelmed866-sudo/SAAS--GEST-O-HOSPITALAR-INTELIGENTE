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
