# SPRINT-09.md

## Sprint 09 - Workspace assistencial, navegação clínica e linha do tempo

## Estado do documento

Sprint 09: CONCLUIDA FUNCIONALMENTE (2026-08-26) na branch `sprint/09-workspace-assistencial-linha-tempo`, aguardando merge posterior na `main`.

Decisão arquitetural registrada como DEC-063.

## A. Objetivo oficial

Introduzir a primeira arquitetura visual consolidada da plataforma — um App Shell (Topbar + GlobalSidebar) para o workspace hospitalar e um Workspace do Paciente (PatientHeader + PatientSidebar) para a navegação clínica — sem alterar NENHUMA regra de RLS, RBAC, capabilities, cookie ou gate server-side já implementada, e sem implementar ainda nenhum domínio clínico novo (exames, imagens, prescrição, pareceres, sinais vitais, documentos). Esta sprint é puramente de encaixe visual: cria a estrutura permanente sobre a qual os próximos módulos assistenciais serão construídos.

Fronteira central: a UI nunca substitui autorização. Todo item de menu condicionado por capacidade é apenas uma DECISÃO DE APRESENTAÇÃO sobre um booleano já resolvido pelo servidor; cada página continua chamando `requirePortalAccess()` e seu próprio resolver exatamente como antes — o layout novo não introduz, remove nem contorna nenhum gate.

## B. App Shell

Componentes novos em `src/components/app-shell/` (nenhuma dependência npm nova):

- `AppShell` (client): único componente com estado de interface (colapso da sidebar desktop, abertura do drawer mobile). Recebe `capabilitiesResult` **já resolvido pelo servidor** via prop — nunca consulta Supabase, cookie ou permissão por conta própria.
- `Topbar`: botão de menu (mobile), marca reduzida, `HospitalContextIndicator`. Não duplica logout nem "voltar ao painel" — esses controles continuam nas páginas, como desde as sprints anteriores.
- `GlobalSidebar`: fixa visualmente à esquerda via `position: sticky` (nunca `fixed`, para não quebrar o fluxo de acessibilidade); recolhível por um botão simples.
- `MobileNavigation`: o mesmo menu como drawer em telas estreitas, fechável por Escape, clique no backdrop ou navegação; usa o atributo `hidden` (não apenas CSS) quando fechado, removendo-o da árvore de acessibilidade.
- `HospitalContextIndicator`: cobre os quatro estados (`active`/`absent`/`invalid`/`error`) sem inventar dado — em `active` mostra nome/código já revalidados sob RLS; nos demais, apenas orienta a selecionar/reselecionar o hospital.
- `nav-items.ts` + `NavList`: fonte única dos itens de navegação (usada por `GlobalSidebar` e `MobileNavigation`, nunca duas listas divergentes). Cada item é opcionalmente gated por uma chave de `HospitalCapabilities`; sem a capacidade, o item simplesmente não aparece — nenhum item "desabilitado" por permissão.

O layout `src/app/(protected)/layout.tsx` envolve todas as rotas `/painel/**` com o `AppShell`, resolvendo `resolveActiveHospitalCapabilities()` uma vez por requisição para decidir o menu. Isso é estritamente informativo: se a resolução no layout divergir da página (ex.: contexto expirou entre as duas chamadas), a página continua sendo a fonte da verdade e renderiza seu próprio estado `denied`/`absent`/`invalid`/`error` normalmente dentro do conteúdo do shell.

Para permitir esse shell dedicado sem duplicar cabeçalho, `src/components/layout/ConditionalSiteChrome.tsx` (client, decide apenas por `pathname`) substituiu a renderização incondicional de `SiteHeader`/`SiteFooter` no layout raiz: rotas `/painel/**` recebem só o `AppShell`; as demais (`/`, `/login`, `/acesso-negado`) continuam com o cabeçalho/rodapé de marketing exatamente como antes. Nenhuma rota foi movida; nenhum import quebrou.

## C. Workspace do paciente

Componentes novos em `src/components/patient-workspace/`:

- `PatientWorkspace`: casca estrutural (cabeçalho acima; sidebar + conteúdo da aba ativa lado a lado abaixo).
- `PatientHeader`: mostra **apenas** dados que já existem no cadastro mínimo (Sprint 07) e na ocupação (Sprint 08) — nome, nome preferido, nascimento/idade quando calculável, prontuário local, episódio aberto/fechado, localização atual. Nunca inventa alergia, diagnóstico, risco, peso, CNS ou CPF — nenhum desses campos existe no modelo de dados desta plataforma.
- `PatientSidebar`: itens ATIVOS (Resumo clínico, Evoluções, Movimentações, Episódios, Dados cadastrais) levam à aba correspondente via `?tab=` — a mesma URL de sempre, nenhuma rota quebrada. Os seis módulos ainda não implementados (Resultados de exames, Imagens, Prescrição, Pareceres, Sinais vitais, Documentos) aparecem **visíveis porém desabilitados**, com badge "Em breve", nunca como link navegável — nenhum dado falso, nenhuma Server Action falsa, nenhuma tabela vazia criada só para acender o menu.

Decisão de rota (seção 5 do roteiro de execução): as URLs existentes foram preservadas integralmente. A aba nova "Movimentações" foi adicionada ao mesmo esquema `?tab=` já usado por resumo/evoluções/episódios/dados, em vez de migrar para rotas próprias (`/pacientes/[patientRef]/resumo` etc.) — a migração estrutural fica para decisão arquitetural posterior, quando justificar o risco de mover rotas já em uso.

## D. Resumo clínico (redesenhado como dashboard)

A aba "Resumo clínico" passou a compor blocos (`ClinicalCard`) em grade: Episódio atual (status, abertura), Localização atual (unidade/setor/leito/desde), Última evolução médica/enfermagem/multiprofissional (autor, data, tipo, link para abrir) e Atividade (evoluções finalizadas por disciplina, rascunhos pendentes). Todo o conteúdo é o MESMO já resolvido por `resolvePatientClinicalSummary`/`resolveEpisodeOccupancy` das Sprints 07/08 — nenhuma IA, nenhum resumo semântico, nenhuma inferência clínica nova.

## E. Evoluções (filtros e agrupamento)

A aba "Evoluções" ganhou filtro por disciplina (Todas / Médicas / Enfermagem / Multiprofissionais, via `?filter=`, aplicado sobre a mesma lista já resolvida por `resolveEpisodeClinicalNotes`) e agrupamento visual por data ("Hoje" ou a data formatada). Rascunho e finalizada usam `StatusBadge` com tom distinto. Nenhuma regra de draft/finalized/addendum foi alterada — apenas a apresentação da mesma lista.

## F. Movimentações (aba nova, derivada)

Nova aba que lista, para TODOS os episódios do paciente, o histórico de ocupação (início, unidade, setor, leito, fim) — exclusivamente derivado de `bed_occupancies` via `resolveEpisodeOccupancy`, chamado uma vez por episódio. Nenhuma tabela nova; nenhum texto de "transferência" salvo em banco — a UI já mostra o histórico bruto (início/fim de cada ocupação), e é a própria sequência temporal que evidencia uma transferência quando há mais de uma linha.

## G. Linha do tempo clínica (ClinicalTimeline)

`src/components/clinical/ClinicalTimeline.tsx`: componente puramente apresentacional que recebe uma lista de eventos já construídos pela página, ordenados do mais recente para o mais antigo. Nenhuma tabela de timeline existe no banco; nenhum evento é inventado. Integrada na aba "Resumo clínico" (não há item próprio na PatientSidebar para ela — o roteiro de execução não listou "Linha do tempo" entre os itens de menu da seção 4, e o resumo é o ponto de entrada natural de uma visão consolidada).

Escopo dos eventos nesta sprint, todos derivados do EPISÓDIO ATUAL (mesmo recorte já usado por `resolvePatientClinicalSummary` desde a Sprint 07):

- **Episódio aberto** (`care_episodes.opened_at`).
- **Leito atribuído** / **Transferência para X** (`bed_occupancies`, primeira ocupação da sequência vs. as seguintes — inferido exclusivamente pela ordem temporal, nunca um texto salvo em banco) e **Leito liberado** quando a ocupação mais recente já está encerrada.
- **Evolução finalizada** (`clinical_notes.finalized_at`), com link direto para a evolução de origem.

Limitação conscientemente registrada: eventos de **adendo criado** (`clinical_note_addenda`) NÃO estão incluídos nesta primeira versão — resolvê-los exigiria uma consulta adicional por evolução (a API atual só expõe adendos no detalhe de UMA evolução, não em lista), o que fica para quando a linha do tempo precisar cobrir múltiplos episódios ou quando um resolver dedicado for justificado por outro consumidor além desta tela.

## H. Visual e tokens

Tokens CSS semânticos adicionados em `src/app/globals.css` (`--surface`, `--surface-muted`, `--border`, `--text`, `--text-muted`, `--accent`, `--success`, `--warning`, `--danger`, como aliases dos tokens visuais já existentes mais os semânticos novos), usados apenas onde há significado real (status de episódio/evolução/ocupação) — nunca decorativos. Nenhum framework novo; CSS puro sobre a base Tailwind já presente. Layout desktop denso com sidebar de 240px (64px recolhida); mobile com drawer full-height. Sem glassmorphism, gradiente decorativo, neon ou sombra excessiva.

## I. Componentes reutilizáveis

`src/components/clinical/`: `ClinicalCard`, `ClinicalSection`, `StatusBadge` (tons `neutral`/`success`/`warning`/`danger`/`soon` — `soon` reservado exclusivamente para "Em breve"), `EmptyState`, `AccessState` (disponível para adoção futura; esta sprint não retrofita os estados de acesso já existentes nas páginas anteriores, por risco/benefício), `ClinicalTimeline`.

## J. Acessibilidade

Navegação por teclado nativa (todos os controles são `<a>`/`<button>` reais); `aria-current="page"` no item ativo da `GlobalSidebar`, `PatientSidebar` e filtro de evoluções; `focus-visible` já herdado do estilo global; drawer mobile com `role="dialog"`, `aria-modal`, fechável por Escape e com `hidden` real quando fechado; módulos futuros marcados com `aria-disabled="true"` (nunca dependem só de cor); labels de botão sempre com texto (`aria-label` explícito quando o conteúdo visível é só um ícone, como o hambúrguer e o toggle de colapso).

## K. Segurança (invariante, não alterada)

Confirmado nesta sprint, sem nenhuma mudança: RLS, RBAC, capabilities, cookie de contexto, `management_ref` e isolamento hospitalar permanecem exatamente como nas Sprints 03A-08. Nenhuma migration foi criada. O `(protected)/layout.tsx` novo **não substitui** `requirePortalAccess()` nem nenhum resolver — cada página continua chamando os dois normalmente; o layout apenas informa o MENU. Nenhum UUID interno passou a trafegar em HTML ou FormData; a referência opaca (`management_ref`) continua sendo o único identificador em URL.

## L. Testes

- Unitários: 801 aprovados (57 arquivos), incluindo `nav-items.test.ts` (filtragem por capability isolada), `app-shell.test.tsx` (menu condicionado, `aria-current`, indicador de contexto nos quatro estados, abertura/fechamento do drawer mobile, colapso da sidebar), `patient-workspace.test.tsx` (PatientHeader nunca mostra campo inventado nem UUID; PatientSidebar marca aba ativa e módulos futuros aparecem desabilitados sem link), `clinical-timeline.test.tsx` (estado vazio, ordenação mais-recente-primeiro, evento com/sem link) e `sprint-09-static-security.test.ts` (nenhum componente novo usa `service_role`/`auth.users`/cookie/Supabase direto; layout não redireciona nem bloqueia; página do paciente continua chamando `requirePortalAccess`; `nav-items` sem código cru de permissão; `ClinicalTimeline` sem mutação). Nenhum teste de sprint anterior precisou de atualização (a mudança de markup preservou os textos/atributos que as suítes anteriores verificavam).
- pgTAP: 588 verificações (585 aprovadas; sem migration nova nesta sprint, suíte idêntica à da Sprint 08).
- Contaminação local conhecida e documentada, NÃO relacionada à Sprint 09 (mesma causa das Sprints 05-08): `000-baseline` (verificação 2) e `003-sprint-03a-rls` (verificações 21-22) falham por contagem absoluta de fixtures E2E preexistentes; `db:reset` deliberadamente NÃO executado para preservá-las.

## M. E2E em navegador real

Chromium headless via CDP (sem dependência nova), contra o BUILD DE PRODUÇÃO local, autenticado como `orgadmin-a-e2e@local.test`. 18 de 18 verificações aprovadas:

- login, App Shell visível no painel (`GlobalSidebar` no DOM, indicador de contexto hospitalar na Topbar);
- navegação para Pacientes via App Shell, cadastro de paciente, abertura do workspace do paciente;
- `PatientHeader` mostra nome e "Sem episódio assistencial aberto" antes da primeira abertura;
- `PatientSidebar` marca "Resumo clínico" como item ativo; os seis módulos futuros aparecem desabilitados com badge "Em breve" (contagem exata) e sem nenhum `<a>` — clicar neles não navega para rota nenhuma;
- após abrir um episódio: Resumo clínico mostra a seção "Linha do tempo" com o evento "Episódio aberto"; Evoluções mostra os quatro filtros; Movimentações carrega (vazio, episódio ainda sem leito); Episódios mostra o episódio recém-criado.

Interrupção registrada durante a execução (não é falha da Sprint 09): o Docker Desktop local parou entre uma pausa da sessão e a retomada, derrubando o Supabase local e travando o login; diagnosticado, o Docker e o `supabase start` foram religados e o E2E prosseguiu normalmente sem nenhuma alteração de código.

Escopo conscientemente reduzido: os mesmos cenários de RBAC por papel e isolamento cross-tenant em navegador real que já ficaram pendentes nas Sprints 07/08 (senha dos demais usuários fictícios desconhecida) continuam pendentes aqui pela mesma razão; esta sprint é puramente visual e não introduz nenhuma superfície de autorização nova para testar.

Fixtures de teste (`e2e-s09-*`: paciente + episódio) integralmente removidas ao final, com contagem zerada conferida no banco.

## N. Critério de encerramento

Atendido: App Shell e Workspace do Paciente entregues e validados em unitários, revisão estática e E2E real; nenhuma regra de RLS/RBAC/capabilities/cookie alterada; nenhum domínio clínico novo implementado (exames/imagens/prescrição/pareceres/sinais vitais/documentos permanecem "Em breve", sem dado falso); lint/typecheck/testes/build/db:lint verdes. Sprint 10 NÃO foi iniciada.

## O. Fora do escopo

- Qualquer domínio real de laboratório, PACS, prescrição, medicamentos, sinais vitais, parecer ou documento clínico — apenas o encaixe visual (item desabilitado) foi criado.
- Migração de rotas do paciente para caminhos próprios (`/pacientes/[patientRef]/resumo` etc.) — preservado o esquema `?tab=` existente.
- Eventos de adendo na linha do tempo (ver seção G) e linha do tempo cobrindo múltiplos episódios.
- Retrofit de `AccessState` nas páginas de sprints anteriores (componente disponível, adoção futura).
