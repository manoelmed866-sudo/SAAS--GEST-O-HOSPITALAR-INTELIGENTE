import { z } from "zod";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import type { ActiveContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";

// Sprint 11 / 11B - Resolver server-side de exames laboratoriais e resultados
//
// Responsabilidade:
// Resolver, para o hospital ATIVO do usuario autenticado, as solicitacoes de
// exame de um episodio (com seus itens e resultados), uma solicitacao
// especifica, os resultados mais recentes (para o Resumo Clinico) e o
// historico de auditoria completo - tudo DERIVADO exclusivamente de
// public.laboratory_orders / laboratory_order_items / laboratory_results /
// laboratory_result_components (append-only). Nenhuma interpretacao
// clinica: nenhum calculo de faixa normal, nenhuma inferencia de gravidade,
// nenhum alerta.
//
// Principio central (Sprint 11B):
// EXAME SOLICITADO (laboratory_order_items) != ANALITO/COMPONENTE.
// RESULTADO (laboratory_results) = VERSAO/CABECALHO seriado; nunca o valor em
// si. COMPONENTE (laboratory_result_components) = valor clinico individual,
// snapshot IMUTAVEL daquela versao. 1 componente = exame simples; N
// componentes = painel (hemograma, gasometria) - mesmo modelo, nunca dois
// modelos paralelos. Resultados registrados ANTES desta sprint (sem linha em
// laboratory_result_components, apenas os campos escalares legados do
// cabecalho) sao lidos como um UNICO componente sintetico derivado desses
// campos legados - a UI nunca precisa distinguir "resultado antigo" de
// "resultado novo com 1 componente".
//
// PRELIMINAR -> FINAL (finalization) != FINAL -> FINAL CORRIGIDO
// (correction): dois mecanismos de supersessao distintos, nunca confundidos.
// O campo legado corrects_result_id (Sprint 11 nucleo) permanece compativel
// na leitura (sempre tratado como "correction") mas nunca mais gravado - a
// escrita usa exclusivamente supersedes_result_id/supersession_reason.
//
// AUDIT HISTORY != SERIE CLINICA EFETIVA: todo resultado (original,
// finalizacao ou correcao) permanece preservado e consultavel (auditoria).
// Um resultado que foi substituido - por finalizacao OU por correcao, pelo
// mecanismo novo OU pelo legado - deixou de ser fonte do valor clinico
// vigente. `effectiveResults`/`resolveEffectiveLaboratoryResults`/
// `resolveLatestLaboratoryResults` usam exclusivamente resultados nao
// substituidos por uma versao posterior.
//
// Origem unica do hospital:
// O hospital vem EXCLUSIVAMENTE de resolveActiveHospitalCapabilities().
// Nenhuma funcao aqui recebe hospitalId/organizationId por argumento, le
// cookie, navegador, URL, query string ou form data. Nenhum dado clinico em
// log.

const OPAQUE_REF_PATTERN = /^[0-9a-f]{32}$/;

export type LaboratoryOrderStatus = "requested" | "collected" | "partially_resulted" | "resulted" | "cancelled";

export type LaboratorySupersessionReason = "finalization" | "correction";

export type LaboratoryResultComponent = {
  managementRef: string;
  localCode: string | null;
  componentName: string;
  resultType: "numeric" | "text";
  numericValue: number | null;
  textValue: string | null;
  unit: string | null;
  referenceRangeText: string | null;
  sourceFlag: string | null;
  sortOrder: number;
};

export type LaboratoryResult = {
  managementRef: string;
  // Snapshot IMUTAVEL desta versao: 1 componente = exame simples, N
  // componentes = painel. Resultados legados (sem linha propria em
  // laboratory_result_components) aparecem aqui como um unico componente
  // sintetico, derivado dos campos escalares do cabecalho.
  components: LaboratoryResultComponent[];
  status: "preliminary" | "final";
  resultedAt: string;
  createdAt: string;
  reportedByDisplayName: string | null;
  // Mecanismo de supersessao NOVO (este resultado supera outro).
  supersedesResultRef: string | null;
  supersedesResultResultedAt: string | null;
  supersessionReason: LaboratorySupersessionReason | null;
  // Mecanismo LEGADO (Sprint 11 nucleo) - somente leitura, nunca mais gravado.
  legacyCorrectsResultRef: string | null;
  legacyCorrectsResultResultedAt: string | null;
  // Este resultado foi substituido por uma versao posterior (finalizacao ou
  // correcao, novo mecanismo ou legado)? Auditoria != serie efetiva.
  supersededBy: { managementRef: string; resultedAt: string; reason: LaboratorySupersessionReason } | null;
};

export type LaboratoryOrderItem = {
  managementRef: string;
  examName: string;
  localCode: string | null;
  specimenType: string | null;
  // Historico de AUDITORIA do item (mais recente primeiro): toda versao,
  // original, finalizacao ou correcao, mesmo ja substituida.
  results: LaboratoryResult[];
  // Serie EFETIVA do item (mais recente primeiro): exclui versoes
  // substituidas por uma versao posterior.
  effectiveResults: LaboratoryResult[];
  latestResult: LaboratoryResult | null;
};

export type LaboratoryOrder = {
  managementRef: string;
  status: LaboratoryOrderStatus;
  requestedAt: string;
  requestedByDisplayName: string | null;
  collectedAt: string | null;
  collectedByDisplayName: string | null;
  items: LaboratoryOrderItem[];
};

const orderRowSchema = z
  .object({
    id: z.uuid(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    status: z.enum(["requested", "collected", "partially_resulted", "resulted", "cancelled"]),
    requested_at: z.string(),
    requested_by: z.uuid().nullable(),
    collected_at: z.string().nullable(),
    collected_by: z.uuid().nullable(),
  })
  .strict();

const itemRowSchema = z
  .object({
    id: z.uuid(),
    order_id: z.uuid(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    exam_name: z.string(),
    local_code: z.string().nullable(),
    specimen_type: z.string().nullable(),
  })
  .strict();

const resultRowSchema = z
  .object({
    id: z.uuid(),
    order_item_id: z.uuid(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    // Campos legados (cabecalho escalar, Sprint 11 nucleo). Sempre null em
    // resultados criados a partir da Sprint 11B - o valor clinico vive
    // exclusivamente em laboratory_result_components.
    result_type: z.enum(["numeric", "text"]).nullable(),
    numeric_value: z.number().nullable(),
    text_value: z.string().nullable(),
    unit: z.string().nullable(),
    reference_range_text: z.string().nullable(),
    source_flag: z.string().nullable(),
    status: z.enum(["preliminary", "final"]),
    resulted_at: z.string(),
    created_at: z.string(),
    reported_by: z.uuid().nullable(),
    corrects_result_id: z.uuid().nullable(),
    supersedes_result_id: z.uuid().nullable(),
    supersession_reason: z.enum(["finalization", "correction"]).nullable(),
  })
  .strict();

const componentRowSchema = z
  .object({
    id: z.uuid(),
    result_id: z.uuid(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    local_code: z.string().nullable(),
    component_name: z.string(),
    result_type: z.enum(["numeric", "text"]),
    numeric_value: z.number().nullable(),
    text_value: z.string().nullable(),
    unit: z.string().nullable(),
    reference_range_text: z.string().nullable(),
    source_flag: z.string().nullable(),
    sort_order: z.number(),
  })
  .strict();

const profileRowSchema = z
  .object({
    id: z.uuid(),
    display_name: z.string(),
  })
  .strict();

async function loadDisplayNames(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ids: (string | null)[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => id !== null)));

  if (uniqueIds.length === 0) {
    return new Map();
  }

  const profilesQuery = await supabase.from("profiles").select("id, display_name").in("id", uniqueIds);

  if (profilesQuery.error) {
    return new Map();
  }

  const parsed = z.array(profileRowSchema).safeParse(profilesQuery.data);

  if (!parsed.success) {
    return new Map();
  }

  return new Map(parsed.data.map((profile) => [profile.id, profile.display_name]));
}

async function resolveEpisodeInternal(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  episodeRef: string,
): Promise<{ id: string; status: "open" | "closed" } | null> {
  if (!OPAQUE_REF_PATTERN.test(episodeRef)) {
    return null;
  }

  const episodeQuery = await supabase
    .from("care_episodes")
    .select("id, status")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", episodeRef)
    .maybeSingle();

  if (episodeQuery.error || !episodeQuery.data) {
    return null;
  }

  return { id: episodeQuery.data.id, status: episodeQuery.data.status as "open" | "closed" };
}

// Carrega, para um episodio, todas as solicitacoes (mais recente primeiro),
// cada uma ja com seus itens e o historico de resultados de cada item
// (auditoria + serie efetiva), com os componentes de cada resultado
// resolvidos a partir de quatro lotes (sem N+1 por linha).
async function loadEpisodeOrders(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  episodeId: string,
): Promise<LaboratoryOrder[] | null> {
  const ordersQuery = await supabase
    .from("laboratory_orders")
    .select("id, management_ref, status, requested_at, requested_by, collected_at, collected_by")
    .eq("hospital_id", hospitalId)
    .eq("episode_id", episodeId)
    .order("requested_at", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (ordersQuery.error) {
    return null;
  }

  const parsedOrders = z.array(orderRowSchema).safeParse(ordersQuery.data);

  if (!parsedOrders.success) {
    return null;
  }

  const orders = parsedOrders.data;

  if (orders.length === 0) {
    return [];
  }

  const orderIds = orders.map((order) => order.id);

  const itemsQuery = await supabase
    .from("laboratory_order_items")
    .select("id, order_id, management_ref, exam_name, local_code, specimen_type")
    .in("order_id", orderIds)
    .order("created_at", { ascending: true });

  if (itemsQuery.error) {
    return null;
  }

  const parsedItems = z.array(itemRowSchema).safeParse(itemsQuery.data);

  if (!parsedItems.success) {
    return null;
  }

  const items = parsedItems.data;
  const itemIds = items.map((item) => item.id);
  const itemNameById = new Map(items.map((item) => [item.id, item.exam_name]));

  const resultsQuery =
    itemIds.length === 0
      ? { data: [], error: null }
      : await supabase
          .from("laboratory_results")
          .select(
            "id, order_item_id, management_ref, result_type, numeric_value, text_value, unit, reference_range_text, source_flag, status, resulted_at, created_at, reported_by, corrects_result_id, supersedes_result_id, supersession_reason",
          )
          .in("order_item_id", itemIds)
          .order("resulted_at", { ascending: true })
          .order("created_at", { ascending: true })
          .order("id", { ascending: true });

  if (resultsQuery.error) {
    return null;
  }

  const parsedResults = z.array(resultRowSchema).safeParse(resultsQuery.data);

  if (!parsedResults.success) {
    return null;
  }

  const results = parsedResults.data;
  const resultIds = results.map((row) => row.id);

  const componentsQuery =
    resultIds.length === 0
      ? { data: [], error: null }
      : await supabase
          .from("laboratory_result_components")
          .select(
            "id, result_id, management_ref, local_code, component_name, result_type, numeric_value, text_value, unit, reference_range_text, source_flag, sort_order",
          )
          .in("result_id", resultIds)
          .order("sort_order", { ascending: true });

  if (componentsQuery.error) {
    return null;
  }

  const parsedComponents = z.array(componentRowSchema).safeParse(componentsQuery.data);

  if (!parsedComponents.success) {
    return null;
  }

  const componentsByResult = new Map<string, LaboratoryResultComponent[]>();
  for (const row of parsedComponents.data) {
    const list = componentsByResult.get(row.result_id) ?? [];
    list.push({
      managementRef: row.management_ref,
      localCode: row.local_code,
      componentName: row.component_name,
      resultType: row.result_type,
      numericValue: row.numeric_value,
      textValue: row.text_value,
      unit: row.unit,
      referenceRangeText: row.reference_range_text,
      sourceFlag: row.source_flag,
      sortOrder: row.sort_order,
    });
    componentsByResult.set(row.result_id, list);
  }

  const resultById = new Map(results.map((row) => [row.id, row]));

  // Um resultado foi substituido quando OUTRO resultado o declara como
  // predecessor - pelo mecanismo novo (supersedes_result_id, com motivo
  // explicito) ou pelo legado (corrects_result_id, sempre tratado como
  // "correction", unico motivo que existia antes desta sprint).
  const supersededByMap = new Map<string, { managementRef: string; resultedAt: string; reason: LaboratorySupersessionReason }>();
  for (const row of results) {
    if (row.supersedes_result_id !== null && row.supersession_reason !== null) {
      supersededByMap.set(row.supersedes_result_id, {
        managementRef: row.management_ref,
        resultedAt: row.resulted_at,
        reason: row.supersession_reason,
      });
    } else if (row.corrects_result_id !== null) {
      supersededByMap.set(row.corrects_result_id, {
        managementRef: row.management_ref,
        resultedAt: row.resulted_at,
        reason: "correction",
      });
    }
  }

  const displayNames = await loadDisplayNames(supabase, [
    ...orders.map((order) => order.requested_by),
    ...orders.map((order) => order.collected_by),
    ...results.map((row) => row.reported_by),
  ]);

  const toResult = (row: z.infer<typeof resultRowSchema>): LaboratoryResult => {
    const legacyCorrectedRow = row.corrects_result_id !== null ? resultById.get(row.corrects_result_id) : undefined;
    const supersededRow = row.supersedes_result_id !== null ? resultById.get(row.supersedes_result_id) : undefined;
    const realComponents = componentsByResult.get(row.id);
    const examName = itemNameById.get(row.order_item_id) ?? "";

    // Resultado legado (Sprint 11 nucleo): nenhuma linha propria em
    // laboratory_result_components, mas o cabecalho ainda carrega o valor
    // escalar. Sintetiza um unico componente equivalente para que a UI
    // nunca precise distinguir "antigo" de "novo com 1 componente".
    const components: LaboratoryResultComponent[] =
      realComponents ??
      (row.result_type !== null
        ? [
            {
              managementRef: row.management_ref,
              localCode: null,
              componentName: examName,
              resultType: row.result_type,
              numericValue: row.numeric_value,
              textValue: row.text_value,
              unit: row.unit,
              referenceRangeText: row.reference_range_text,
              sourceFlag: row.source_flag,
              sortOrder: 0,
            },
          ]
        : []);

    return {
      managementRef: row.management_ref,
      components,
      status: row.status,
      resultedAt: row.resulted_at,
      createdAt: row.created_at,
      reportedByDisplayName: row.reported_by !== null ? (displayNames.get(row.reported_by) ?? null) : null,
      supersedesResultRef: supersededRow?.management_ref ?? null,
      supersedesResultResultedAt: supersededRow?.resulted_at ?? null,
      supersessionReason: row.supersession_reason,
      legacyCorrectsResultRef: legacyCorrectedRow?.management_ref ?? null,
      legacyCorrectsResultResultedAt: legacyCorrectedRow?.resulted_at ?? null,
      supersededBy: supersededByMap.get(row.id) ?? null,
    };
  };

  const resultsByItemChronological = new Map<string, LaboratoryResult[]>();
  for (const row of results) {
    const list = resultsByItemChronological.get(row.order_item_id) ?? [];
    list.push(toResult(row));
    resultsByItemChronological.set(row.order_item_id, list);
  }

  const itemsByOrder = new Map<string, LaboratoryOrderItem[]>();
  for (const item of items) {
    const chronological = resultsByItemChronological.get(item.id) ?? [];
    const auditHistory = [...chronological].reverse();
    const effective = [...chronological.filter((result) => result.supersededBy === null)].reverse();

    const laboratoryItem: LaboratoryOrderItem = {
      managementRef: item.management_ref,
      examName: item.exam_name,
      localCode: item.local_code,
      specimenType: item.specimen_type,
      results: auditHistory,
      effectiveResults: effective,
      latestResult: effective[0] ?? null,
    };

    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(laboratoryItem);
    itemsByOrder.set(item.order_id, list);
  }

  return orders.map((order) => ({
    managementRef: order.management_ref,
    status: order.status,
    requestedAt: order.requested_at,
    requestedByDisplayName: order.requested_by !== null ? (displayNames.get(order.requested_by) ?? null) : null,
    collectedAt: order.collected_at,
    collectedByDisplayName: order.collected_by !== null ? (displayNames.get(order.collected_by) ?? null) : null,
    items: itemsByOrder.get(order.id) ?? [],
  }));
}

// === Todas as solicitacoes de um episodio (tela "Resultados de exames") ======

export type EpisodeLaboratoryOrdersResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      episodeStatus: "open" | "closed";
      orders: LaboratoryOrder[];
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveEpisodeLaboratoryOrders(episodeRef: string): Promise<EpisodeLaboratoryOrdersResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadLaboratoryExams) {
    return { status: "denied", context: result.context };
  }

  const canManage = result.capabilities.canManageLaboratoryExams;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const episode = await resolveEpisodeInternal(supabase, hospitalId, episodeRef);

  if (episode === null) {
    return { status: "episode_not_found", context: result.context };
  }

  const orders = await loadEpisodeOrders(supabase, hospitalId, episode.id);

  if (orders === null) {
    return { status: "error" };
  }

  return { status: "allowed", context: result.context, canManage, episodeStatus: episode.status, orders };
}

// === Uma solicitacao especifica (tela de detalhe) =============================

export type LaboratoryOrderDetailResult =
  | { status: "allowed"; context: ActiveContext; canManage: boolean; episodeRef: string; episodeStatus: "open" | "closed"; order: LaboratoryOrder }
  | { status: "denied"; context: ActiveContext }
  | { status: "not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveLaboratoryOrder(orderRef: string): Promise<LaboratoryOrderDetailResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadLaboratoryExams) {
    return { status: "denied", context: result.context };
  }

  if (!OPAQUE_REF_PATTERN.test(orderRef)) {
    return { status: "not_found", context: result.context };
  }

  const canManage = result.capabilities.canManageLaboratoryExams;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const orderQuery = await supabase
    .from("laboratory_orders")
    .select("episode_id")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", orderRef)
    .maybeSingle();

  if (orderQuery.error) {
    return { status: "error" };
  }

  if (!orderQuery.data) {
    return { status: "not_found", context: result.context };
  }

  const episodeQuery = await supabase
    .from("care_episodes")
    .select("management_ref, status")
    .eq("hospital_id", hospitalId)
    .eq("id", orderQuery.data.episode_id)
    .maybeSingle();

  if (episodeQuery.error || !episodeQuery.data) {
    return { status: "error" };
  }

  const orders = await loadEpisodeOrders(supabase, hospitalId, orderQuery.data.episode_id);

  if (orders === null) {
    return { status: "error" };
  }

  const order = orders.find((entry) => entry.managementRef === orderRef);

  if (order === undefined) {
    return { status: "not_found", context: result.context };
  }

  return {
    status: "allowed",
    context: result.context,
    canManage,
    episodeRef: episodeQuery.data.management_ref,
    episodeStatus: episodeQuery.data.status as "open" | "closed",
    order,
  };
}

// === Resultados efetivos mais recentes (Resumo Clinico) =======================

export type LaboratoryResultSummaryEntry = {
  examName: string;
  result: LaboratoryResult;
};

export type LatestLaboratoryResultsResult =
  | { status: "allowed"; context: ActiveContext; entries: LaboratoryResultSummaryEntry[] }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

const DEFAULT_SUMMARY_LIMIT = 5;

export async function resolveLatestLaboratoryResults(
  episodeRef: string,
  limit: number = DEFAULT_SUMMARY_LIMIT,
): Promise<LatestLaboratoryResultsResult> {
  const effective = await resolveEffectiveLaboratoryResults(episodeRef);

  if (effective.status !== "allowed") {
    return effective;
  }

  return { status: "allowed", context: effective.context, entries: effective.entries.slice(0, limit) };
}

// === Serie clinica EFETIVA completa do episodio (mais recente primeiro) =======

export type EffectiveLaboratoryResultsResult =
  | { status: "allowed"; context: ActiveContext; entries: LaboratoryResultSummaryEntry[] }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveEffectiveLaboratoryResults(episodeRef: string): Promise<EffectiveLaboratoryResultsResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadLaboratoryExams) {
    return { status: "denied", context: result.context };
  }

  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const episode = await resolveEpisodeInternal(supabase, hospitalId, episodeRef);

  if (episode === null) {
    return { status: "episode_not_found", context: result.context };
  }

  const orders = await loadEpisodeOrders(supabase, hospitalId, episode.id);

  if (orders === null) {
    return { status: "error" };
  }

  const entries: LaboratoryResultSummaryEntry[] = orders
    .flatMap((order) => order.items.map((item) => ({ examName: item.examName, result: item.latestResult })))
    .filter((entry): entry is LaboratoryResultSummaryEntry => entry.result !== null)
    .sort((a, b) => new Date(b.result.resultedAt).getTime() - new Date(a.result.resultedAt).getTime());

  return { status: "allowed", context: result.context, entries };
}

// === Historico de AUDITORIA completo do episodio (Linha do tempo) =============

export type LaboratoryResultHistoryEntry = {
  examName: string;
  orderRef: string;
  result: LaboratoryResult;
};

export type LaboratoryResultHistoryResult =
  | { status: "allowed"; context: ActiveContext; entries: LaboratoryResultHistoryEntry[] }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveLaboratoryResultHistory(episodeRef: string): Promise<LaboratoryResultHistoryResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadLaboratoryExams) {
    return { status: "denied", context: result.context };
  }

  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const episode = await resolveEpisodeInternal(supabase, hospitalId, episodeRef);

  if (episode === null) {
    return { status: "episode_not_found", context: result.context };
  }

  const orders = await loadEpisodeOrders(supabase, hospitalId, episode.id);

  if (orders === null) {
    return { status: "error" };
  }

  const entries: LaboratoryResultHistoryEntry[] = orders
    .flatMap((order) =>
      order.items.flatMap((item) =>
        item.results.map((result) => ({ examName: item.examName, orderRef: order.managementRef, result })),
      ),
    )
    .sort((a, b) => new Date(b.result.resultedAt).getTime() - new Date(a.result.resultedAt).getTime());

  return { status: "allowed", context: result.context, entries };
}
