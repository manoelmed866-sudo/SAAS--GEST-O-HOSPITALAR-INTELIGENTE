"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  type HospitalCapabilities,
  resolveActiveHospitalCapabilities,
} from "@/lib/auth/capabilities";
import { createClient } from "@/lib/supabase/server";

// Sprint 11 - Server Actions de exames laboratoriais e resultados
//
// Responsabilidade:
// Solicitar exames (com itens), registrar coleta, registrar resultado
// (numerico ou texto) e sua correcao (novo registro que aponta para um
// anterior via corrects_result_id, que permanece integralmente preservado),
// e cancelar uma solicitacao. O navegador envia SOMENTE referencias opacas
// (32 hex) e valores de formulario; patientId, episodeId, orderId, itemId,
// hospitalId, organizationId, requestedBy/collectedBy/reportedBy (sempre
// auth.uid()) SAO SEMPRE derivados no servidor, nunca aceitos do cliente. A
// barreira final e o RLS + os triggers de integridade da Sprint 11 (episodio
// aberto, solicitacao cancelada nao recebe resultado, resulted_at coerente,
// imutabilidade estrutural de itens/resultados).
//
// Limites de seguranca:
// - Nenhum patientId, episodeId, orderId, itemId, hospitalId,
//   organizationId, reportedBy/requestedBy/collectedBy, papel ou permissao
//   vem do navegador; referencias opacas nunca autorizam nada.
// - Sem service_role, sem leitura de auth.users, sem SQL dinamico.
// - Nenhum UPDATE, nenhum DELETE em laboratory_order_items/laboratory_results:
//   correcao e SEMPRE um INSERT de um novo registro.
// - Nenhum erro interno, UUID ou codigo cru vaza em mensagem.
// - Nenhuma interpretacao clinica: a action apenas registra.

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
  "Revise o resultado informado: use um valor coerente com o tipo escolhido e data/hora coerente com o episódio.";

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

// === Registrar resultado (e sua correção) =======================================

const resultedAtSchema = z
  .string()
  .trim()
  .refine((value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value), "invalid datetime")
  .transform((value) => new Date(value))
  .refine((value) => !Number.isNaN(value.getTime()), "invalid datetime")
  .transform((value) => value.toISOString());

const numericResultInputSchema = z.object({
  resultType: z.literal("numeric"),
  numericValue: z
    .string()
    .trim()
    .refine((value) => /^-?\d+(\.\d+)?$/.test(value), "invalid number")
    .transform((value) => Number(value)),
  unit: z
    .string()
    .trim()
    .transform((value) => (value.length === 0 ? null : value)),
});

const textResultInputSchema = z.object({
  resultType: z.literal("text"),
  textValue: z.string().trim().min(1),
});

const resultFieldsSchema = z.object({
  itemRef: opaqueRefSchema,
  orderRef: opaqueRefSchema,
  patientRef: opaqueRefSchema,
  referenceRangeText: z
    .string()
    .trim()
    .transform((value) => (value.length === 0 ? null : value)),
  sourceFlag: z
    .string()
    .trim()
    .transform((value) => (value.length === 0 ? null : value)),
  status: z.enum(["preliminary", "final"]),
  resultedAt: resultedAtSchema,
});

function readResultTypeFields(formData: FormData): { resultType: "numeric" | "text" } & Record<string, string> {
  const resultType = getStringField(formData, "resultType");
  if (resultType === "numeric") {
    return {
      resultType: "numeric",
      numericValue: getStringField(formData, "numericValue"),
      unit: getStringField(formData, "unit"),
    };
  }
  return { resultType: "text", textValue: getStringField(formData, "textValue") };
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

export async function createLaboratoryResultAction(
  previousState: LaboratoryExamMutationState,
  formData: FormData,
): Promise<LaboratoryExamMutationState> {
  void previousState;

  const typeFields = readResultTypeFields(formData);
  const commonFields = {
    itemRef: getStringField(formData, "itemRef"),
    orderRef: getStringField(formData, "orderRef"),
    patientRef: getStringField(formData, "patientRef"),
    referenceRangeText: getStringField(formData, "referenceRangeText"),
    sourceFlag: getStringField(formData, "sourceFlag"),
    status: getStringField(formData, "status"),
    resultedAt: getStringField(formData, "resultedAt"),
  };

  const parsedCommon = resultFieldsSchema.safeParse(commonFields);
  const parsedTyped =
    typeFields.resultType === "numeric"
      ? numericResultInputSchema.safeParse(typeFields)
      : textResultInputSchema.safeParse(typeFields);

  if (!parsedCommon.success || !parsedTyped.success) {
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
    parsedCommon.data.orderRef,
    parsedCommon.data.itemRef,
  );

  if (resolved === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const payload =
    parsedTyped.data.resultType === "numeric"
      ? {
          result_type: "numeric" as const,
          numeric_value: parsedTyped.data.numericValue,
          text_value: null,
          unit: parsedTyped.data.unit,
        }
      : { result_type: "text" as const, numeric_value: null, text_value: parsedTyped.data.textValue, unit: null };

  const { error } = await supabase.from("laboratory_results").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    patient_id: resolved.order.patient_id,
    episode_id: resolved.order.episode_id,
    order_id: resolved.order.id,
    order_item_id: resolved.itemId,
    resulted_at: parsedCommon.data.resultedAt,
    status: parsedCommon.data.status,
    reference_range_text: parsedCommon.data.referenceRangeText,
    source_flag: parsedCommon.data.sourceFlag,
    ...payload,
  });

  if (error) {
    return mapInsertError(error as SupabaseMutationError, RESULT_REJECTED_MESSAGE);
  }

  await updateOrderStatusAfterResult(supabase, resolved.order.id, resolved.order.status);

  revalidatePath(`/painel/assistencia/pacientes/${parsedCommon.data.patientRef}`);

  return { status: "success", message: "Resultado registrado com sucesso." };
}

const correctionResultFieldsSchema = resultFieldsSchema.extend({
  correctsResultRef: opaqueRefSchema,
});

export async function createLaboratoryResultCorrectionAction(
  previousState: LaboratoryExamMutationState,
  formData: FormData,
): Promise<LaboratoryExamMutationState> {
  void previousState;

  const typeFields = readResultTypeFields(formData);
  const commonFields = {
    itemRef: getStringField(formData, "itemRef"),
    orderRef: getStringField(formData, "orderRef"),
    patientRef: getStringField(formData, "patientRef"),
    referenceRangeText: getStringField(formData, "referenceRangeText"),
    sourceFlag: getStringField(formData, "sourceFlag"),
    status: getStringField(formData, "status"),
    resultedAt: getStringField(formData, "resultedAt"),
    correctsResultRef: getStringField(formData, "correctsResultRef"),
  };

  const parsedCommon = correctionResultFieldsSchema.safeParse(commonFields);
  const parsedTyped =
    typeFields.resultType === "numeric"
      ? numericResultInputSchema.safeParse(typeFields)
      : textResultInputSchema.safeParse(typeFields);

  if (!parsedCommon.success || !parsedTyped.success) {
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
    parsedCommon.data.orderRef,
    parsedCommon.data.itemRef,
  );

  if (resolved === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const correctsResult = await supabase
    .from("laboratory_results")
    .select("id")
    .eq("hospital_id", gate.hospitalId)
    .eq("order_item_id", resolved.itemId)
    .eq("management_ref", parsedCommon.data.correctsResultRef)
    .maybeSingle();

  if (correctsResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!correctsResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const payload =
    parsedTyped.data.resultType === "numeric"
      ? {
          result_type: "numeric" as const,
          numeric_value: parsedTyped.data.numericValue,
          text_value: null,
          unit: parsedTyped.data.unit,
        }
      : { result_type: "text" as const, numeric_value: null, text_value: parsedTyped.data.textValue, unit: null };

  const { error } = await supabase.from("laboratory_results").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    patient_id: resolved.order.patient_id,
    episode_id: resolved.order.episode_id,
    order_id: resolved.order.id,
    order_item_id: resolved.itemId,
    resulted_at: parsedCommon.data.resultedAt,
    status: parsedCommon.data.status,
    reference_range_text: parsedCommon.data.referenceRangeText,
    source_flag: parsedCommon.data.sourceFlag,
    corrects_result_id: correctsResult.data.id,
    ...payload,
  });

  if (error) {
    return mapInsertError(error as SupabaseMutationError, RESULT_REJECTED_MESSAGE);
  }

  await updateOrderStatusAfterResult(supabase, resolved.order.id, resolved.order.status);

  revalidatePath(`/painel/assistencia/pacientes/${parsedCommon.data.patientRef}`);

  return { status: "success", message: "Correção de resultado registrada com sucesso." };
}
