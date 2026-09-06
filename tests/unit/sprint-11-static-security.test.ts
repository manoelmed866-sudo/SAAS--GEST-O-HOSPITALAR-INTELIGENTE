import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export {};

// Sprint 11 - Revisao estatica de seguranca de exames laboratoriais e
// resultados
//
// Protege as decisoes da Sprint 11 (solicitacao != coleta != resultado,
// resultado != interpretacao clinica, imutabilidade estrutural de itens e
// resultados, correcao sempre como novo registro, AUDIT HISTORY != SERIE
// CLINICA EFETIVA desde o inicio) contra regressao futura, sem alterar
// comportamento. Verifica apenas invariantes de codigo; as garantias
// comportamentais ficam nas suites dedicadas (laboratory-exam-actions.test.ts,
// laboratory-exams-resolver.test.ts) e no pgTAP 016.

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function stripSqlComments(source: string): string {
  return source.replace(/--.*$/gm, "");
}

function readStrippedTs(relativePath: string): string {
  return stripComments(readFileSync(resolve(process.cwd(), relativePath), "utf8"));
}

function readStrippedSql(relativePath: string): string {
  return stripSqlComments(readFileSync(resolve(process.cwd(), relativePath), "utf8"));
}

const MIGRATION_CORE = "supabase/migrations/20260830040000_sprint_11_laboratory_exams.sql";
const MIGRATION_HARDENING = "supabase/migrations/20260830050000_sprint_11_laboratory_results_hardening.sql";
const RESOLVER = "src/lib/auth/laboratory-exams.ts";
const ACTIONS =
  "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/laboratory-exam-actions.ts";
const CONTROLS =
  "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/laboratory-exam-controls.tsx";
const PATIENT_DETAIL_PAGE = "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/page.tsx";
const PATIENT_SIDEBAR = "src/components/patient-workspace/PatientSidebar.tsx";
const TIMELINE = "src/components/clinical/ClinicalTimeline.tsx";

const CLINICAL_INTERPRETATION_TERMS = [
  /faixa\s+normal/i,
  /faixa\s+cr[ií]tica/i,
  /\balerta\s+cl[ií]nico/i,
  /diagn[oó]stico/i,
  /progn[oó]stico/i,
  /hipercalemia/i,
  /hiponatremia/i,
];

describe("Sprint 11 - migracao SQL (nucleo): tres entidades, append-only e privilegios", () => {
  const sql = readStrippedSql(MIGRATION_CORE);

  it("nao usa service_role, auth.users ou SQL dinamico", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
    expect(sql).not.toMatch(/execute\s+'/i);
  });

  it("nenhuma funcao SECURITY DEFINER e criada", () => {
    expect(sql).not.toMatch(/security definer/i);
  });

  it("habilita RLS nas tres tabelas", () => {
    for (const table of ["laboratory_orders", "laboratory_order_items", "laboratory_results"]) {
      expect(sql).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, "i"));
      expect(sql).toMatch(new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated`, "i"));
    }
  });

  it("laboratory_order_items e laboratory_results NUNCA recebem grant de UPDATE/DELETE", () => {
    const itemsBlock = sql.slice(
      sql.indexOf("grant select on table public.laboratory_order_items"),
      sql.indexOf("grant select on table public.laboratory_results"),
    );
    const resultsBlock = sql.slice(
      sql.indexOf("grant select on table public.laboratory_results"),
      sql.indexOf("drop function public.get_effective_hospital_capabilities"),
    );
    expect(itemsBlock).not.toMatch(/grant update/i);
    expect(itemsBlock).not.toMatch(/grant delete/i);
    expect(resultsBlock).not.toMatch(/grant update/i);
    expect(resultsBlock).not.toMatch(/grant delete/i);
  });

  it("laboratory_orders recebe UPDATE restrito a status/collected_at/collected_by", () => {
    const grantUpdate = sql.match(/grant update \(([^)]*)\) on table public\.laboratory_orders/i);
    expect(grantUpdate).not.toBeNull();
    const columns = grantUpdate?.[1] ?? "";
    expect(columns).toMatch(/status/);
    expect(columns).toMatch(/collected_at/);
    expect(columns).toMatch(/collected_by/);
    expect(columns).not.toMatch(/patient_id/);
    expect(columns).not.toMatch(/organization_id/);
  });

  it("id, management_ref e reported_by nunca recebem grant de INSERT em laboratory_results", () => {
    const insertGrant = sql.match(/grant insert \([^)]*\) on table public\.laboratory_results/i);
    expect(insertGrant).not.toBeNull();
    expect(insertGrant?.[0]).not.toMatch(/reported_by/);
    expect(insertGrant?.[0]).not.toMatch(/management_ref/);
    expect(insertGrant?.[0]).not.toMatch(/\bid\b/);
  });

  it("FK composta garante coerencia entre order/item/result e paciente/episodio/hospital", () => {
    expect(sql).toMatch(/laboratory_order_items_order_hospital_organization_fk/);
    expect(sql).toMatch(/laboratory_results_order_patient_episode_hospital_org_fk/);
    expect(sql).toMatch(/laboratory_results_item_order_hospital_org_fk/);
  });

  it("correcao usa FK composta self-referencial restrita ao mesmo item/paciente/episodio/hospital", () => {
    expect(sql).toMatch(
      /laboratory_results_corrects_result_item_patient_episode_hospital_org_fk[\s\S]{0,300}references public\.laboratory_results\(id, order_item_id, patient_id, episode_id, hospital_id, organization_id\)/,
    );
  });

  it("uma correcao nunca pode apontar para si mesma", () => {
    expect(sql).toMatch(/laboratory_results_corrects_result_not_self/);
  });

  it("numeric XOR text: nunca ambos, nunca nenhum", () => {
    expect(sql).toMatch(/laboratory_results_numeric_xor_text/);
  });

  it("permissoes mapeadas: admin gerencia, auditor le, member nada", () => {
    expect(sql).toMatch(/'organization', 'organization_admin', 'laboratory_exams\.manage'/);
    expect(sql).toMatch(/'hospital', 'hospital_admin', 'laboratory_exams\.manage'/);
    expect(sql).toMatch(/'organization', 'auditor', 'laboratory_exams\.read'/);
    expect(sql).not.toMatch(/'member', 'laboratory_exams\.(read|manage)'/);
  });

  it("get_effective_hospital_capabilities permanece SECURITY INVOKER com search_path vazio", () => {
    const fnBlock = sql.slice(sql.indexOf("create or replace function public.get_effective_hospital_capabilities"));
    expect(fnBlock).toMatch(/security invoker/i);
    expect(fnBlock).toMatch(/set search_path = ''/);
    expect(fnBlock).not.toMatch(/security definer/i);
  });

  it("capacidades efetivas agora retornam vinte e um booleanos (dois novos de exames laboratoriais)", () => {
    const returnsBlock = sql.slice(sql.indexOf("returns table ("), sql.indexOf("language sql"));
    expect((returnsBlock.match(/\bboolean\b/g) ?? []).length).toBe(21);
    expect(returnsBlock).toContain("can_read_laboratory_exams");
    expect(returnsBlock).toContain("can_manage_laboratory_exams");
  });

  it("nao duplica nem altera tabelas de sprints anteriores", () => {
    for (const forbidden of [
      "create table public.hospital_patients",
      "create table public.care_episodes",
      "create table public.vital_sign_records",
    ]) {
      expect(sql).not.toContain(forbidden);
    }
  });

  it("nenhum termo de interpretacao clinica aparece", () => {
    for (const term of CLINICAL_INTERPRETATION_TERMS) {
      expect(sql).not.toMatch(term);
    }
  });
});

describe("Sprint 11 - migracao SQL (hardening): invariantes de ciclo de vida e imutabilidade", () => {
  const sql = readStrippedSql(MIGRATION_HARDENING);

  it("nao usa service_role, auth.users, SQL dinamico ou operacao destrutiva", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
    expect(sql).not.toMatch(/drop table/i);
  });

  it("nenhuma funcao de trigger e SECURITY DEFINER e todas fixam search_path vazio", () => {
    const blocks = sql.split(/create or replace function app_private\./i).slice(1);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block).toMatch(/set search_path = ''/);
      expect(block).not.toMatch(/security definer/i);
    }
  });

  it("nao altera RLS, policies, grants de tabela ou permissions", () => {
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/alter policy/i);
    expect(sql).not.toMatch(/grant\s+(select|insert|update|delete)\s*\(/i);
    expect(sql).not.toMatch(/insert into public\.permissions/i);
  });

  it("solicitacao so nasce em episodio aberto", () => {
    expect(sql).toMatch(/enforce_laboratory_order_episode_open/);
  });

  it("solicitacao cancelada e imutavel (nenhuma transicao de status posterior)", () => {
    expect(sql).toMatch(/block_cancelled_laboratory_order_update/);
    expect(sql).toMatch(/errcode = '23P09'/);
  });

  it("resultado nao pode ser lancado para solicitacao cancelada", () => {
    expect(sql).toMatch(/enforce_laboratory_result_order_state/);
    expect(sql).toMatch(/cancelled laboratory order does not accept new results/);
  });

  it("resulted_at nao aceita futuro alem de tolerancia, nem anteceder a abertura do episodio", () => {
    expect(sql).toMatch(/enforce_laboratory_result_resulted_at_bounds/);
  });

  it("imutabilidade estrutural: itens e resultados nunca aceitam UPDATE/DELETE", () => {
    expect(sql).toMatch(/block_laboratory_immutable_mutation/);
    expect(sql).toMatch(/errcode = '23P08'/);
    expect(sql).toMatch(/before update on public\.laboratory_order_items/);
    expect(sql).toMatch(/before delete on public\.laboratory_order_items/);
    expect(sql).toMatch(/before update on public\.laboratory_results/);
    expect(sql).toMatch(/before delete on public\.laboratory_results/);
  });

  it("cria indice unico parcial em corrects_result_id (no maximo uma correcao direta)", () => {
    expect(sql).toMatch(
      /create unique index laboratory_results_corrects_result_id_unique[\s\S]{0,120}on public\.laboratory_results \(corrects_result_id\)[\s\S]{0,40}where corrects_result_id is not null/i,
    );
  });

  it("todas as funcoes de integridade vivem em app_private e sao revogadas de authenticated", () => {
    for (const name of [
      "enforce_laboratory_order_episode_open",
      "block_cancelled_laboratory_order_update",
      "enforce_laboratory_result_order_state",
      "enforce_laboratory_result_resulted_at_bounds",
      "block_laboratory_immutable_mutation",
    ]) {
      expect(sql).toMatch(new RegExp(`create or replace function app_private\\.${name}`));
      expect(sql).toMatch(new RegExp(`revoke all on function app_private\\.${name}\\(\\) from authenticated`));
    }
  });
});

describe("Sprint 11 - resolver server-side", () => {
  const resolverSource = readStrippedTs(RESOLVER);

  it("nao usa service_role, auth.users ou le cookie/query string/form data diretamente", () => {
    expect(resolverSource).not.toMatch(/service[_-]?role/i);
    expect(resolverSource).not.toMatch(/auth\.users/);
    expect(resolverSource).not.toMatch(/next\/headers/);
    expect(resolverSource).not.toMatch(/formData|FormData/);
  });

  it("nenhuma funcao exportada aceita hospitalId ou organizationId como argumento", () => {
    const exportedFunctions = resolverSource.match(/export async function \w+\([^)]*\)/g) ?? [];
    expect(exportedFunctions.length).toBeGreaterThan(0);
    for (const signature of exportedFunctions) {
      expect(signature).not.toMatch(/hospitalId/);
      expect(signature).not.toMatch(/organizationId/);
    }
  });

  it("usa resolveActiveHospitalCapabilities como origem do hospital e gate por canReadLaboratoryExams", () => {
    expect(resolverSource).toMatch(/resolveActiveHospitalCapabilities/);
    expect(resolverSource).toMatch(/canReadLaboratoryExams/);
  });

  it("usa schemas Zod estritos (.strict()) para as linhas do banco", () => {
    expect(resolverSource).toMatch(/\.strict\(\)/);
  });

  it("expoe as cinco responsabilidades minimas do resolver", () => {
    expect(resolverSource).toMatch(/export async function resolveEpisodeLaboratoryOrders/);
    expect(resolverSource).toMatch(/export async function resolveLaboratoryOrder/);
    expect(resolverSource).toMatch(/export async function resolveLatestLaboratoryResults/);
    expect(resolverSource).toMatch(/export async function resolveLaboratoryResultHistory/);
    expect(resolverSource).toMatch(/export async function resolveEffectiveLaboratoryResults/);
  });

  it("separa explicitamente AUDIT HISTORY (results/history) de SERIE CLINICA EFETIVA (effectiveResults)", () => {
    expect(resolverSource).toMatch(/effectiveResults/);
    expect(resolverSource).toMatch(/supersededBy/);
  });

  it("resultado legado sem componentes proprios e sintetizado como 1 componente (nunca modelo paralelo)", () => {
    expect(resolverSource).toMatch(/componentsByResult/);
    expect(resolverSource).toMatch(/realComponents/);
  });

  it("finalization e correction sao mecanismos distintos, ambos lidos a partir de supersession_reason", () => {
    expect(resolverSource).toMatch(/supersessionReason/);
    expect(resolverSource).toMatch(/"finalization"/);
    expect(resolverSource).toMatch(/"correction"/);
  });

  it("nenhuma interpretacao clinica, alerta ou faixa de normalidade e calculada", () => {
    for (const term of CLINICAL_INTERPRETATION_TERMS) {
      expect(resolverSource).not.toMatch(term);
    }
  });
});

describe("Sprint 11 - Server Actions", () => {
  const actions = readStrippedTs(ACTIONS);

  it("declara 'use server' e nao usa service_role, auth.users ou SQL dinamico", () => {
    expect(actions).toMatch(/"use server"/);
    expect(actions).not.toMatch(/service[_-]?role/i);
    expect(actions).not.toMatch(/auth\.users/);
  });

  it("hospital e organizacao vem exclusivamente do gate, nunca de formData", () => {
    expect(actions).not.toMatch(/getStringField\(formData,\s*["'`]hospitalId["'`]\)/);
    expect(actions).not.toMatch(/getStringField\(formData,\s*["'`]organizationId["'`]\)/);
    expect(actions).toMatch(/gate\.hospitalId/);
    expect(actions).toMatch(/gate\.organizationId/);
  });

  it("patientId, episodeId, orderId, itemId, requestedBy, collectedBy, reportedBy nunca sao aceitos do cliente", () => {
    for (const forbidden of [
      "patientId",
      "episodeId",
      "orderId",
      "itemId",
      "requestedBy",
      "collectedBy",
      "reportedBy",
      "hospitalId",
      "organizationId",
    ]) {
      expect(actions).not.toMatch(new RegExp(`getStringField\\(formData,\\s*["'\`]${forbidden}["'\`]\\)`));
    }
  });

  it("collected_by e sempre derivado de auth.getUser(), nunca escrito a partir do formData", () => {
    expect(actions).toMatch(/auth\.getUser\(\)/);
    expect(actions).toMatch(/collected_by:\s*userResult\.data\.user\.id/);
  });

  it("reported_by nunca e escrito explicitamente no insert (sempre default auth.uid())", () => {
    expect(actions).not.toMatch(/reported_by:/);
  });

  it("nenhuma acao executa UPDATE em laboratory_results ou laboratory_order_items, nem DELETE em nenhuma tabela", () => {
    expect(actions).not.toMatch(/\.delete\(\)/);
    expect(actions).not.toMatch(/from\("laboratory_results"\)\s*\.\s*update/);
    expect(actions).not.toMatch(/from\("laboratory_order_items"\)\s*\.\s*update/);
  });

  it("referencias opacas sao validadas por formato antes de qualquer consulta", () => {
    expect(actions).toMatch(/opaqueRefSchema = z\.string\(\)\.regex\(\/\^\[0-9a-f\]\{32\}\$\/\)/);
  });

  it("toda mutacao chama requireManage antes de tocar no banco", () => {
    const exportedActions = actions.match(/export async function \w+Action\([\s\S]*?\n\}/g) ?? [];
    expect(exportedActions.length).toBe(6);
    for (const action of exportedActions) {
      expect(action).toMatch(/requireManage\(/);
    }
  });

  it("numeric e text sao mutuamente exclusivos por componente (nunca ambos, nunca nenhum)", () => {
    expect(actions).toMatch(/resultType === "numeric"/);
    expect(actions).toMatch(/resultType === "text"/);
    expect(actions).toMatch(/z\.enum\(\["numeric", "text"\]\)/);
  });

  it("a criacao de resultado (registro, finalizacao e correcao) e sempre atomica via a RPC dedicada", () => {
    expect(actions).toMatch(/create_laboratory_result_with_components/);
    expect((actions.match(/createLaboratoryResultWithComponents\(supabase/g) ?? []).length).toBe(3);
  });

  it("finalizacao e correcao resolvem o predecessor no servidor, restrito ao mesmo item", () => {
    expect(actions).toMatch(/preliminaryResultRef/);
    expect(actions).toMatch(/correctsResultRef/);
    expect(actions).toMatch(/resolveResultId\(\s*supabase,\s*gate\.hospitalId,\s*resolved\.itemId/);
  });

  it("finalizacao grava supersession_reason=finalization; correcao grava supersession_reason=correction", () => {
    expect(actions).toMatch(/p_supersession_reason:\s*"finalization"/);
    expect(actions).toMatch(/p_supersession_reason:\s*"correction"/);
  });
});

describe("Sprint 11 - controles cliente (formularios)", () => {
  const controls = readStrippedTs(CONTROLS);

  it("declara 'use client' e envia somente referencias opacas e valores de formulario", () => {
    expect(controls).toMatch(/"use client"/);
    expect(controls).not.toMatch(/hospitalId|organizationId/);
  });

  it("a correcao nunca envia UPDATE: apenas action, referencia opaca e novos valores", () => {
    expect(controls).toMatch(/createLaboratoryResultCorrectionAction/);
    expect(controls).toMatch(/correctsResultRef/);
    expect(controls).not.toMatch(/method=["'`]?put/i);
  });

  it("mensagem explicita de que a correcao preserva o resultado original", () => {
    expect(controls).toMatch(/resultado original.*preservado/i);
  });

  it("o campo numericValue aceita decimais (step diferente do padrao inteiro do HTML5)", () => {
    // Regressao: <input type="number"> sem `step` valida como inteiro
    // (step=1) por padrao; um valor decimal como "4.2" falha
    // checkValidity() e o navegador bloqueia o submit silenciosamente
    // (nenhuma requisicao chega ao servidor, nenhum erro visivel). Exames
    // laboratoriais frequentemente tem valores decimais (ex.: potassio 4.2
    // mmol/L) - o campo precisa aceitar qualquer casa decimal.
    const numericFieldBlock = controls.slice(
      controls.indexOf('name="componentNumericValue"') - 200,
      controls.indexOf('name="componentNumericValue"') + 150,
    );
    expect(numericFieldBlock).toMatch(/step=["'`]any["'`]/);
  });

  it("permite adicionar componentes dinamicamente (painel multicomponente)", () => {
    expect(controls).toMatch(/\+ Adicionar componente/);
    expect(controls).toMatch(/componentName/);
  });

  it("finalizacao envia preliminaryResultRef, nunca edita o resultado preliminar", () => {
    expect(controls).toMatch(/finalizeLaboratoryResultAction/);
    expect(controls).toMatch(/preliminaryResultRef/);
  });
});

describe("Sprint 11 - PatientSidebar: Resultados de exames agora e item ATIVO", () => {
  const sidebar = readStrippedTs(PATIENT_SIDEBAR);

  it("'Resultados de exames' saiu de FUTURE_ITEMS e tem aba propria", () => {
    const futureBlock = sidebar.slice(sidebar.indexOf("FUTURE_ITEMS"), sidebar.indexOf("];", sidebar.indexOf("FUTURE_ITEMS")));
    expect(futureBlock).not.toMatch(/Resultados de exames/);
    expect(sidebar).toMatch(/"exames"/);
  });

  it("os quatro modulos restantes continuam 'Em breve', sem link funcional", () => {
    for (const label of ["Imagens", "Prescrição", "Pareceres", "Documentos"]) {
      expect(sidebar).toContain(label);
    }
  });
});

describe("Sprint 11 - pagina do paciente: integracao visual sem invencao de dado", () => {
  const page = readStrippedTs(PATIENT_DETAIL_PAGE);

  it("a aba de exames usa exclusivamente o resolver de exames laboratoriais", () => {
    expect(page).toMatch(/resolveEpisodeLaboratoryOrders/);
  });

  it("o resumo clinico integra exames recentes sem duplicar a tabela em outro lugar", () => {
    expect(page).toMatch(/Exames recentes/);
    expect(page).toMatch(/resolveEffectiveLaboratoryResults/);
  });

  it("nenhuma interpretacao clinica, alerta ou faixa de normalidade aparece na pagina", () => {
    for (const term of CLINICAL_INTERPRETATION_TERMS) {
      expect(page).not.toMatch(term);
    }
  });

  it("flag de origem e sempre apresentada como dado do laboratorio, nunca como diagnostico", () => {
    if (page.includes("sourceFlag")) {
      expect(page).toMatch(/Flag informada pelo laboratório/);
    }
  });
});

describe("Sprint 11 - ClinicalTimeline: exames como nova fonte de projecao", () => {
  const timeline = readStrippedTs(TIMELINE);

  it("o tipo de evento ganha o kind 'lab', sem criar nenhuma tabela de timeline", () => {
    expect(timeline).toMatch(/"lab"/);
    expect(timeline).not.toMatch(/create table/i);
  });

  it("evento de correcao usa created_at (instante da correcao), nunca resulted_at, como occurredAt", () => {
    const page = readStrippedTs(PATIENT_DETAIL_PAGE);
    const buildFn = page.slice(
      page.indexOf("function buildLaboratoryTimelineEvents"),
      page.indexOf("function renderLaboratoryResultsSummary"),
    );
    expect(buildFn).toMatch(/supersessionReason === "correction"[\s\S]{0,600}occurredAt:\s*result\.createdAt/);
    expect(buildFn).toMatch(/occurredAt:\s*result\.resultedAt/);
  });

  it("um RESULT gera um evento (nunca um evento por componente)", () => {
    const page = readStrippedTs(PATIENT_DETAIL_PAGE);
    const buildFn = page.slice(
      page.indexOf("function buildLaboratoryTimelineEvents"),
      page.indexOf("function renderLaboratoryResultsSummary"),
    );
    expect(buildFn).toMatch(/for \(const result of item\.results\)/);
    expect(buildFn).not.toMatch(/for \(const component of/);
  });
});

describe("Sprint 11B - migracao SQL (hardening clinico): componentes, supersessao e atomicidade", () => {
  const MIGRATION_COMPONENTS = "supabase/migrations/20260901010000_sprint_11_laboratory_result_components.sql";
  const sql = readStrippedSql(MIGRATION_COMPONENTS);

  it("nao usa service_role, auth.users ou SQL dinamico", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
  });

  it("nenhuma funcao e SECURITY DEFINER; a RPC de criacao atomica e SECURITY INVOKER", () => {
    expect(sql).not.toMatch(/security definer/i);
    expect(sql).toMatch(/create_laboratory_result_with_components[\s\S]{0,400}security invoker/);
    expect(sql).toMatch(/set search_path = ''/);
  });

  it("laboratory_result_components: RLS habilitada, fail-closed, sem nova capability", () => {
    expect(sql).toMatch(/alter table public\.laboratory_result_components enable row level security/);
    expect(sql).toMatch(/revoke all on table public\.laboratory_result_components from public, anon, authenticated/);
    expect(sql).toMatch(/laboratory_exams\.read/);
    expect(sql).toMatch(/laboratory_exams\.manage/);
    expect(sql).not.toMatch(/insert into public\.permissions/);
  });

  it("laboratory_result_components e append-only: sem grant de UPDATE/DELETE, com bloqueio estrutural", () => {
    expect(sql).not.toMatch(/grant update/i);
    expect(sql).not.toMatch(/grant delete/i);
    expect(sql).toMatch(/laboratory_result_components_block_update/);
    expect(sql).toMatch(/laboratory_result_components_block_delete/);
    expect(sql).toMatch(/block_laboratory_immutable_mutation/);
  });

  it("componente: numeric XOR text, nunca ambos, nunca nenhum", () => {
    expect(sql).toMatch(/laboratory_result_components_numeric_xor_text/);
  });

  it("FK composta garante que o componente pertence ao mesmo result/item/order/hospital/organization", () => {
    expect(sql).toMatch(/laboratory_result_components_result_chain_fk/);
    expect(sql).toMatch(
      /references public\.laboratory_results\(id, order_item_id, order_id, hospital_id, organization_id\)/,
    );
  });

  it("supersedes_result_id/supersession_reason: par obrigatorio e FK self-referencial pelo mesmo item/paciente/episodio/hospital/organizacao", () => {
    expect(sql).toMatch(/laboratory_results_supersedes_pair/);
    expect(sql).toMatch(/laboratory_results_supersession_reason_valid/);
    expect(sql).toMatch(/laboratory_results_supersedes_not_self/);
    expect(sql).toMatch(
      /laboratory_results_supersedes_item_patient_episode_hospital_org_fk[\s\S]{0,300}references public\.laboratory_results\(id, order_item_id, patient_id, episode_id, hospital_id, organization_id\)/,
    );
  });

  it("anti-bifurcacao: indice unico parcial em supersedes_result_id", () => {
    expect(sql).toMatch(
      /create unique index laboratory_results_supersedes_result_id_unique[\s\S]{0,120}on public\.laboratory_results \(supersedes_result_id\)[\s\S]{0,40}where supersedes_result_id is not null/i,
    );
  });

  it("finalization exige predecessor preliminary; correction exige predecessor final", () => {
    expect(sql).toMatch(/enforce_laboratory_result_supersession/);
    expect(sql).toMatch(/predecessor_status is distinct from 'preliminary'/);
    expect(sql).toMatch(/predecessor_status is distinct from 'final'/);
  });

  it("colunas legadas do cabecalho tornam-se opcionais, com constraint hibrida coerente", () => {
    expect(sql).toMatch(/laboratory_results_legacy_scalar_consistency/);
    expect(sql).toMatch(/alter column result_type drop not null/);
  });

  it("a RPC nunca referencia as colunas legadas do cabecalho no INSERT de laboratory_results", () => {
    const rpcBlock = sql.slice(
      sql.indexOf("create or replace function public.create_laboratory_result_with_components"),
    );
    const headerInsertBlock = rpcBlock.slice(
      rpcBlock.indexOf("insert into public.laboratory_results"),
      rpcBlock.indexOf("returning id into v_result_id"),
    );
    for (const legacyColumn of ["result_type", "numeric_value", "text_value", "unit", "reference_range_text", "source_flag"]) {
      expect(headerInsertBlock).not.toMatch(new RegExp(`\\b${legacyColumn}\\b`));
    }
  });

  it("corrects_result_id legado nao e alterado nem re-escrito por esta migration", () => {
    expect(sql).not.toMatch(/drop column corrects_result_id/i);
    expect(sql).not.toMatch(/update public\.laboratory_results set corrects_result_id/i);
  });

  it("nenhuma tabela de sprints anteriores e alterada estruturalmente alem do necessario (novas colunas/constraints em laboratory_results)", () => {
    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/create table public\.laboratory_orders/i);
  });

  it("nenhum termo de interpretacao clinica aparece", () => {
    for (const term of CLINICAL_INTERPRETATION_TERMS) {
      expect(sql).not.toMatch(term);
    }
  });
});

describe("Sprint 11 - privacidade e ausencia de superficies proibidas", () => {
  const files = [RESOLVER, ACTIONS, CONTROLS];

  it("nenhum arquivo novo referencia service_role, auth.users ou console.log de dado clinico", () => {
    for (const file of files) {
      const source = readStrippedTs(file);
      expect(source).not.toMatch(/service[_-]?role/i);
      expect(source).not.toMatch(/auth\.users/);
      expect(source).not.toMatch(/console\.log/);
    }
  });
});
