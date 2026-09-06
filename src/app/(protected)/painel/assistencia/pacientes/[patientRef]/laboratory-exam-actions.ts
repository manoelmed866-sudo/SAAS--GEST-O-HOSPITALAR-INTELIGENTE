"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  type HospitalCapabilities,
  resolveActiveHospitalCapabilities,
} from "@/lib/auth/capabilities";
import { createClient } from "@/lib/supabase/server";

// Sprint 11 / 11B - Server Actions de exames laboratoriais e resultados
//
// Responsabilidade:
// Solicitar exames (com itens), registrar coleta, registrar o primeiro
// resultado de um item (numerico e/ou texto, um ou varios componentes),
// finalizar um resultado preliminar (finalization) e corrigir um resultado
// final (correction) - e cancelar uma solicitacao. O navegador envia SOMENTE
// referencias opacas (32 hex) e valores de formulario; patientId, episodeId,
// orderId, itemId, hospitalId, organizationId, requestedBy/collectedBy SAO
// SEMPRE derivados no servidor, nunca aceitos do cliente. A criacao de um
// resultado (cabecalho + componentes) e SEMPRE atomica via a funcao
// public.create_laboratory_result_with_components (SECURITY INVOKER - RLS
// continua a unica barreira de autorizacao, a funcao apenas garante que
// nunca existe cabecalho sem componente nem componente sem cabecalho).
//
// FINALIZATION (preliminar -> final) != CORRECTION (final -> final
// corrigido): dois mecanismos distintos, nunca confundidos. Nenhum dos dois
// EDITA o resultado anterior - ambos criam um NOVO registro que APONTA para
// o anterior via supersedes_result_id/supersession_reason; o resultado
// anterior permanece integralmente preservado (auditoria).
//
// Limites de seguranca:
// - Nenhum patientId, episodeId, orderId, itemId, hospitalId,
//   organizationId, resultId, papel ou permissao vem do navegador;
//   referencias opacas nunca autorizam nada.
// - Sem service_role, sem leitura de auth.users, sem SQL dinamico.
// - Nenhum UPDATE, nenhum DELETE em laboratory_order_items/laboratory_results/
//   laboratory_result_components: finalizacao e correcao sao SEMPRE um novo
//   registro.
// - Nenhum erro interno, UUID ou codigo cru vaza em mensagem.
// - Nenhuma interpretacao clinica: a action apenas registra o que foi
//   informado (reference_range_text/source_flag sao SEMPRE dado da origem).

export type LaboratoryExamMutationState =
  | { status: "idle" }
  | { status: "success"; message: string }
  | { status: "denied"; message: string }
  | { status: "blocked"; message: string }
  | { status: "error"; message: string };

const DENIED_MESSAGE = "Sua conta não está autorizada a executar esta ação.";
const CONTEXT_MESSAGE = "Selecione novamente o hospital para continuar.";
const TEMPORARY_ERROR_MESSAGE = "Não foi possível concluir a ação agora. Tente novamente.";
const INVALID_INPUT_MESSAGE = "Revise os campos informados e tente novamente.";
const LINK_UNAVAILABLE_MESSAGE = "O item selecionado não está mais disponível.";
const EPISODE_NOT_OPEN_MESSAGE = "Este episódio não está aberto para novas solicitações de exame.";
const ORDER_REJECTED_MESSAGE =
  "Revise os itens informados: pelo menos um exame com nome válido, dentro dos limites aceitos.";
const RESULT_REJECTED_MESSAGE =
  "Revise o resultado informado: cada componente precisa de um valor coerente com o tipo escolhido, e a data/hora precisa ser coerente com o episódio.";

const opaqueRefSchema = z.string().regex(/^[0-9a-f]{32}$/);

function getStringField(formData: FormData, fieldName: string): string {
  const value = formData.get(fieldName);
  return typeof value === "string" ? value : "";
}

function getStringListField(formData: FormData, fieldName: string): string[] {
  return formData.getAll(fieldName).filter((value): value is string => typeof value === "string");
}

type ManageGate =
  | { status: "allowed"; organizationId: string; hospitalId: string }
  | { status: "denied"; message: string }
  | { status: "error"; message: string };

async function requireManage(
  hasCapability: (capabilities: HospitalCapabilities) => boolean,
): Promise<ManageGate> {
  const capabilities = await resolveActiveHospitalCapabilities();

  if (capabilities.status === "error") {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (capabilities.status !== "active") {
    return { status: "error", message: CONTEXT_MESSAGE };
  }

  if (!hasCapability(capabilities.capabilities)) {
    return { status: "denied", message: DENIED_MESSAGE };
  }

  return {
    status: "allowed",
    organizationId: capabilities.context.organizationId,
    hospitalId: capabilities.context.hospitalId,
  };
}

type SupabaseMutationError = { code?: string | null } | null;

function mapInsertError(error: SupabaseMutationError, rejectedMessage: string): LaboratoryExamMutationState {
  if (error?.code === "23514" || error?.code === "check_violation") {
    return { status: "blocked", message: rejectedMessage };
  }

  if (error?.code === "23503" || error?.code === "23505" || error?.code === "23P09") {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  if (error?.code === "42501") {
    return { status: "denied", message: DENIED_MESSAGE };
  }

  return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
}

// === Solicitar exame (com itens) ================================================

const orderItemSchema = z.object({
  examName: z.string().trim().min(1).max(200),
  localCode: z
    .string()
    .trim()
    .transform((value) => (value.length === 0 ? null : value)),
  specimenType: z
    .string()
    .trim()
    .transform((value) => (value.length === 0 ? null : value)),
});

const createOrderInputSchema = z.object({
  episodeRef: opaqueRefSchema,
  patientRef: opaqueRefSchema,
  items: z.array(orderItemSchema).min(1),
});

export async function createLaboratoryOrderAction(
  previousState: LaboratoryExamMutationState,
  formData: FormData,
): Promise<LaboratoryExamMutationState> {
  void previousState;

  const examNames = getStringListField(formData, "examName");
  const localCodes = getStringListField(formData, "localCode");
  const specimenTypes = getStringListField(formData, "specimenType");

  const items = examNames
    .map((examName, index) => ({
      examName,
      localCode: localCodes[index] ?? "",
      specimenType: specimenTypes[index] ?? "",
    }))
    .filter((item) => item.examName.trim().length > 0);

  const parsedInput = createOrderInputSchema.safeParse({
    episodeRef: getStringField(formData, "episodeRef"),
    patientRef: getStringField(formData, "patientRef"),
    items,
  });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageLaboratoryExams);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const episodeResult = await supabase
    .from("care_episodes")
    .select("id, patient_id, status")
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.episodeRef)
    .maybeSingle();

  if (episodeResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!episodeResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  if (episodeResult.data.status !== "open") {
    return { status: "blocked", message: EPISODE_NOT_OPEN_MESSAGE };
  }

  const orderInsert = await supabase
    .from("laboratory_orders")
    .insert({
      organization_id: gate.organizationId,
      hospital_id: gate.hospitalId,
      patient_id: episodeResult.data.patient_id,
      episode_id: episodeResult.data.id,
      status: "requested",
    })
    .select("id")
    .single();

  if (orderInsert.error || !orderInsert.data) {
    return mapInsertError(orderInsert.error as SupabaseMutationError, ORDER_REJECTED_MESSAGE);
  }

  const itemsInsert = await supabase.from("laboratory_order_items").insert(
    parsedInput.data.items.map((item) => ({
      organization_id: gate.organizationId,
      hospital_id: gate.hospitalId,
      order_id: orderInsert.data.id,
      exam_name: item.examName,
      local_code: item.localCode,
      specimen_type: item.specimenType,
    })),
  );

  if (itemsInsert.error) {
    return mapInsertError(itemsInsert.error as SupabaseMutationError, ORDER_REJECTED_MESSAGE);
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);

  return { status: "success", message: "Exame solicitado com sucesso." };
}

// === Registrar coleta ============================================================

const orderRefInputSchema = z.object({
  orderRef: opaqueRefSchema,
  patientRef: opaqueRefSchema,
});

export async function markLaboratoryOrderCollectedAction(
  previousState: LaboratoryExamMutationState,
  formData: FormData,
): Promise<LaboratoryExamMutationState> {
  void previousState;

  const parsedInput = orderRefInputSchema.safeParse({
    orderRef: getStringField(formData, "orderRef"),
    patientRef: getStringField(formData, "patientRef"),
  });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageLaboratoryExams);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const userResult = await supabase.auth.getUser();

  if (userResult.error || !userResult.data.user) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  const orderResult = await supabase
    .from("laboratory_orders")
    .select("id, status")
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.orderRef)
    .maybeSingle();

  if (orderResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!orderResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  if (orderResult.data.status !== "requested") {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await supabase
    .from("laboratory_orders")
    .update({
      status: "collected",
      collected_at: new Date().toISOString(),
      collected_by: userResult.data.user.id,
    })
    .eq("id", orderResult.data.id);

  if (error) {
    return mapInsertError(error as SupabaseMutationError, ORDER_REJECTED_MESSAGE);
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);

  return { status: "success", message: "Coleta registrada com sucesso." };
}

// === Cancelar solicitação ========================================================

export async function cancelLaboratoryOrderAction(
  previousState: LaboratoryExamMutationState,
  formData: FormData,
): Promise<LaboratoryExamMutationState> {
  void previousState;

  const parsedInput = orderRefInputSchema.safeParse({
    orderRef: getStringField(formData, "orderRef"),
    patientRef: getStringField(formData, "patientRef"),
  });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageLaboratoryExams);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const orderResult = await supabase
    .from("laboratory_orders")
    .select("id, status")
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.orderRef)
    .maybeSingle();

  if (orderResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!orderResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  if (orderResult.data.status === "cancelled") {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await supabase
    .from("laboratory_orders")
    .update({ status: "cancelled" })
    .eq("id", orderResult.data.id);

  if (error) {
    return mapInsertError(error as SupabaseMutationError, ORDER_REJECTED_MESSAGE);
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);

  return { status: "success", message: "Solicitação cancelada." };
}

// === Componentes de um resultado (1 = exame simples, N = painel) ===============

const resultedAtSchema = z
  .string()
  .trim()
  .refine((value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value), "invalid datetime")
  .transform((value) => new Date(value))
  .refine((value) => !Number.isNaN(value.getTime()), "invalid datetime")
  .transform((value) => value.toISOString());

const componentInputSchema = z
  .object({
    componentName: z.string().trim().min(1).max(200),
    localCode: z
      .string()
      .trim()
      .transform((value) => (value.length === 0 ? null : value)),
    resultType: z.enum(["numeric", "text"]),
    numericValue: z.string().trim(),
    textValue: z.string().trim(),
    unit: z
      .string()
      .trim()
      .transform((value) => (value.length === 0 ? null : value)),
    referenceRangeText: z
      .string()
      .trim()
      .transform((value) => (value.length === 0 ? null : value)),
    sourceFlag: z
      .string()
      .trim()
      .transform((value) => (value.length === 0 ? null : value)),
  })
  .superRefine((value, ctx) => {
    if (value.resultType === "numeric" && !/^-?\d+(\.\d+)?$/.test(value.numericValue)) {
      ctx.addIssue({ code: "custom", message: "invalid number", path: ["numericValue"] });
    }
    if (value.resultType === "text" && value.textValue.length === 0) {
      ctx.addIssue({ code: "custom", message: "invalid text", path: ["textValue"] });
    }
  });

type ComponentInput = z.infer<typeof componentInputSchema>;

function readComponentInputs(formData: FormData): unknown[] {
  const names = getStringListField(formData, "componentName");
  const localCodes = getStringListField(formData, "componentLocalCode");
  const resultTypes = getStringListField(formData, "componentResultType");
  const numericValues = getStringListField(formData, "componentNumericValue");
  const textValues = getStringListField(formData, "componentTextValue");
  const units = getStringListField(formData, "componentUnit");
  const referenceRanges = getStringListField(formData, "componentReferenceRangeText");
  const sourceFlags = getStringListField(formData, "componentSourceFlag");

  return names
    .map((componentName, index) => ({
      componentName,
      localCode: localCodes[index] ?? "",
      resultType: resultTypes[index] === "text" ? "text" : "numeric",
      numericValue: numericValues[index] ?? "",
      textValue: textValues[index] ?? "",
      unit: units[index] ?? "",
      referenceRangeText: referenceRanges[index] ?? "",
      sourceFlag: sourceFlags[index] ?? "",
    }))
    .filter((component) => component.componentName.trim().length > 0);
}

// Payload em formato compativel com o parametro jsonb da RPC
// create_laboratory_result_with_components (chaves em camelCase, mesmas lidas
// pela funcao via ->>'chave').
function toRpcComponents(components: ComponentInput[]) {
  return components.map((component, index) => ({
    componentName: component.componentName,
    localCode: component.localCode,
    resultType: component.resultType,
    numericValue: component.resultType === "numeric" ? Number(component.numericValue) : null,
    textValue: component.resultType === "text" ? component.textValue : null,
    unit: component.unit,
    referenceRangeText: component.referenceRangeText,
    sourceFlag: component.sourceFlag,
    sortOrder: index,
  }));
}

async function resolveOrderAndItem(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  orderRef: string,
  itemRef: string,
) {
  const orderResult = await supabase
    .from("laboratory_orders")
    .select("id, patient_id, episode_id, status")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", orderRef)
    .maybeSingle();

  if (orderResult.error || !orderResult.data) {
    return null;
  }

  const itemResult = await supabase
    .from("laboratory_order_items")
    .select("id")
    .eq("hospital_id", hospitalId)
    .eq("order_id", orderResult.data.id)
    .eq("management_ref", itemRef)
    .maybeSingle();

  if (itemResult.error || !itemResult.data) {
    return null;
  }

  return { order: orderResult.data, itemId: itemResult.data.id };
}

async function resolveResultId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  itemId: string,
  resultRef: string,
): Promise<{ id: string; status: "preliminary" | "final" } | null> {
  const result = await supabase
    .from("laboratory_results")
    .select("id, status")
    .eq("hospital_id", hospitalId)
    .eq("order_item_id", itemId)
    .eq("management_ref", resultRef)
    .maybeSingle();

  if (result.error || !result.data) {
    return null;
  }

  return { id: result.data.id, status: result.data.status as "preliminary" | "final" };
}

// A funcao gen types nao marca uuid/text de parametros de RPC como
// nullable (mesmo aceitando NULL em runtime) - este wrapper tipa a chamada
// com a assinatura real da funcao SQL (supersedes_result_id/
// supersession_reason sao explicitamente nullable) em um unico lugar,
// evitado repetir `as never` em cada action.
type CreateLaboratoryResultRpcArgs = {
  p_organization_id: string;
  p_hospital_id: string;
  p_patient_id: string;
  p_episode_id: string;
  p_order_id: string;
  p_order_item_id: string;
  p_status: "preliminary" | "final";
  p_resulted_at: string;
  p_supersedes_result_id: string | null;
  p_supersession_reason: "finalization" | "correction" | null;
  p_components: ReturnType<typeof toRpcComponents>;
};

async function createLaboratoryResultWithComponents(
  supabase: Awaited<ReturnType<typeof createClient>>,
  args: CreateLaboratoryResultRpcArgs,
) {
  return supabase.rpc("create_laboratory_result_with_components", args as never);
}

async function updateOrderStatusAfterResult(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orderId: string,
  currentStatus: string,
) {
  if (currentStatus === "cancelled" || currentStatus === "resulted") {
    return;
  }

  const [itemsCount, resultedItemsCount] = await Promise.all([
    supabase.from("laboratory_order_items").select("id", { count: "exact", head: true }).eq("order_id", orderId),
    supabase
      .from("laboratory_results")
      .select("order_item_id", { count: "exact", head: true })
      .eq("order_id", orderId),
  ]);

  const totalItems = itemsCount.count ?? 0;
  const hasAnyResult = (resultedItemsCount.count ?? 0) > 0;

  if (!hasAnyResult || totalItems === 0) {
    return;
  }

  const distinctItemsQuery = await supabase.from("laboratory_results").select("order_item_id").eq("order_id", orderId);
  const distinctItems = new Set((distinctItemsQuery.data ?? []).map((row) => row.order_item_id as string));

  const nextStatus = distinctItems.size >= totalItems ? "resulted" : "partially_resulted";

  await supabase.from("laboratory_orders").update({ status: nextStatus }).eq("id", orderId);
}

// === Registrar resultado (1 ou N componentes) ===================================

const createResultHeaderSchema = z.object({
  itemRef: opaqueRefSchema,
  orderRef: opaqueRefSchema,
  patientRef: opaqueRefSchema,
  status: z.enum(["preliminary", "final"]),
  resultedAt: resultedAtSchema,
});

export async function createLaboratoryResultAction(
  previousState: LaboratoryExamMutationState,
  formData: FormData,
): Promise<LaboratoryExamMutationState> {
  void previousState;

  const parsedHeader = createResultHeaderSchema.safeParse({
    itemRef: getStringField(formData, "itemRef"),
    orderRef: getStringField(formData, "orderRef"),
    patientRef: getStringField(formData, "patientRef"),
    status: getStringField(formData, "status"),
    resultedAt: getStringField(formData, "resultedAt"),
  });
  const parsedComponents = z.array(componentInputSchema).min(1).safeParse(readComponentInputs(formData));

  if (!parsedHeader.success || !parsedComponents.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageLaboratoryExams);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const resolved = await resolveOrderAndItem(
    supabase,
    gate.hospitalId,
    parsedHeader.data.orderRef,
    parsedHeader.data.itemRef,
  );

  if (resolved === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await createLaboratoryResultWithComponents(supabase, {
    p_organization_id: gate.organizationId,
    p_hospital_id: gate.hospitalId,
    p_patient_id: resolved.order.patient_id,
    p_episode_id: resolved.order.episode_id,
    p_order_id: resolved.order.id,
    p_order_item_id: resolved.itemId,
    p_status: parsedHeader.data.status,
    p_resulted_at: parsedHeader.data.resultedAt,
    p_supersedes_result_id: null,
    p_supersession_reason: null,
    p_components: toRpcComponents(parsedComponents.data),
  });

  if (error) {
    return mapInsertError(error as SupabaseMutationError, RESULT_REJECTED_MESSAGE);
  }

  await updateOrderStatusAfterResult(supabase, resolved.order.id, resolved.order.status);

  revalidatePath(`/painel/assistencia/pacientes/${parsedHeader.data.patientRef}`);

  return { status: "success", message: "Resultado registrado com sucesso." };
}

// === Finalizar resultado preliminar (finalization: preliminary -> final) ======

const finalizeResultHeaderSchema = z.object({
  itemRef: opaqueRefSchema,
  orderRef: opaqueRefSchema,
  patientRef: opaqueRefSchema,
  preliminaryResultRef: opaqueRefSchema,
  resultedAt: resultedAtSchema,
});

export async function finalizeLaboratoryResultAction(
  previousState: LaboratoryExamMutationState,
  formData: FormData,
): Promise<LaboratoryExamMutationState> {
  void previousState;

  const parsedHeader = finalizeResultHeaderSchema.safeParse({
    itemRef: getStringField(formData, "itemRef"),
    orderRef: getStringField(formData, "orderRef"),
    patientRef: getStringField(formData, "patientRef"),
    preliminaryResultRef: getStringField(formData, "preliminaryResultRef"),
    resultedAt: getStringField(formData, "resultedAt"),
  });
  const parsedComponents = z.array(componentInputSchema).min(1).safeParse(readComponentInputs(formData));

  if (!parsedHeader.success || !parsedComponents.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageLaboratoryExams);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const resolved = await resolveOrderAndItem(
    supabase,
    gate.hospitalId,
    parsedHeader.data.orderRef,
    parsedHeader.data.itemRef,
  );

  if (resolved === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const preliminary = await resolveResultId(
    supabase,
    gate.hospitalId,
    resolved.itemId,
    parsedHeader.data.preliminaryResultRef,
  );

  if (preliminary === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await createLaboratoryResultWithComponents(supabase, {
    p_organization_id: gate.organizationId,
    p_hospital_id: gate.hospitalId,
    p_patient_id: resolved.order.patient_id,
    p_episode_id: resolved.order.episode_id,
    p_order_id: resolved.order.id,
    p_order_item_id: resolved.itemId,
    p_status: "final",
    p_resulted_at: parsedHeader.data.resultedAt,
    p_supersedes_result_id: preliminary.id,
    p_supersession_reason: "finalization",
    p_components: toRpcComponents(parsedComponents.data),
  });

  if (error) {
    return mapInsertError(error as SupabaseMutationError, RESULT_REJECTED_MESSAGE);
  }

  await updateOrderStatusAfterResult(supabase, resolved.order.id, resolved.order.status);

  revalidatePath(`/painel/assistencia/pacientes/${parsedHeader.data.patientRef}`);

  return { status: "success", message: "Resultado finalizado com sucesso." };
}

// === Corrigir resultado final (correction: final -> final corrigido) ==========

const correctionResultHeaderSchema = z.object({
  itemRef: opaqueRefSchema,
  orderRef: opaqueRefSchema,
  patientRef: opaqueRefSchema,
  correctsResultRef: opaqueRefSchema,
  resultedAt: resultedAtSchema,
});

export async function createLaboratoryResultCorrectionAction(
  previousState: LaboratoryExamMutationState,
  formData: FormData,
): Promise<LaboratoryExamMutationState> {
  void previousState;

  const parsedHeader = correctionResultHeaderSchema.safeParse({
    itemRef: getStringField(formData, "itemRef"),
    orderRef: getStringField(formData, "orderRef"),
    patientRef: getStringField(formData, "patientRef"),
    correctsResultRef: getStringField(formData, "correctsResultRef"),
    resultedAt: getStringField(formData, "resultedAt"),
  });
  const parsedComponents = z.array(componentInputSchema).min(1).safeParse(readComponentInputs(formData));

  if (!parsedHeader.success || !parsedComponents.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageLaboratoryExams);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const resolved = await resolveOrderAndItem(
    supabase,
    gate.hospitalId,
    parsedHeader.data.orderRef,
    parsedHeader.data.itemRef,
  );

  if (resolved === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const predecessor = await resolveResultId(
    supabase,
    gate.hospitalId,
    resolved.itemId,
    parsedHeader.data.correctsResultRef,
  );

  if (predecessor === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await createLaboratoryResultWithComponents(supabase, {
    p_organization_id: gate.organizationId,
    p_hospital_id: gate.hospitalId,
    p_patient_id: resolved.order.patient_id,
    p_episode_id: resolved.order.episode_id,
    p_order_id: resolved.order.id,
    p_order_item_id: resolved.itemId,
    p_status: "final",
    p_resulted_at: parsedHeader.data.resultedAt,
    p_supersedes_result_id: predecessor.id,
    p_supersession_reason: "correction",
    p_components: toRpcComponents(parsedComponents.data),
  });

  if (error) {
    return mapInsertError(error as SupabaseMutationError, RESULT_REJECTED_MESSAGE);
  }

  await updateOrderStatusAfterResult(supabase, resolved.order.id, resolved.order.status);

  revalidatePath(`/painel/assistencia/pacientes/${parsedHeader.data.patientRef}`);

  return { status: "success", message: "Correção de resultado registrada com sucesso." };
}
