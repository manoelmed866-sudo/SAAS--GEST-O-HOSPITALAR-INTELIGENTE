"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  type HospitalCapabilities,
  resolveActiveHospitalCapabilities,
} from "@/lib/auth/capabilities";
import { createClient } from "@/lib/supabase/server";

// Sprint 10 - Server Actions de sinais vitais e monitorizacao clinica
//
// Responsabilidade:
// Registrar um novo conjunto de sinais vitais e registrar uma correcao (novo
// registro que aponta para um anterior via corrects_record_id, que permanece
// integralmente preservado). O navegador envia SOMENTE referencias opacas (32
// hex) e valores de formulario; patientId, episodeId, hospitalId,
// organizationId e recorded_by (sempre auth.uid()) SAO SEMPRE derivados no
// servidor, nunca aceitos do cliente. A barreira final e o RLS + os triggers
// de integridade da Sprint 10 (episodio aberto, recorded_at coerente,
// imutabilidade estrutural).
//
// Limites de seguranca:
// - Nenhum patientId, episodeId, hospitalId, organizationId, recordedBy, papel
//   ou permissao vem do navegador; referencias opacas nunca autorizam nada.
// - Sem service_role, sem leitura de auth.users, sem SQL dinamico.
// - Nenhum UPDATE, nenhum DELETE em vital_sign_records: correcao e SEMPRE um
//   INSERT de um novo registro.
// - Nenhum erro interno, UUID ou codigo cru vaza em mensagem.
// - Nenhuma interpretacao clinica, nenhum alerta: a action apenas registra.

export type VitalSignMutationState =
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
const EPISODE_NOT_OPEN_MESSAGE = "Este episódio não está aberto para novos registros de sinais vitais.";
const RECORD_REJECTED_MESSAGE =
  "Revise os valores informados: use ao menos um parâmetro, dentro dos limites aceitos, com data/hora coerente com o episódio.";

const opaqueRefSchema = z.string().regex(/^[0-9a-f]{32}$/);

function getStringField(formData: FormData, fieldName: string): string {
  const value = formData.get(fieldName);

  return typeof value === "string" ? value : "";
}

function optionalIntFieldSchema() {
  return z
    .string()
    .trim()
    .transform((value) => (value.length === 0 ? null : value))
    .refine((value) => value === null || /^-?\d+$/.test(value), "invalid integer")
    .transform((value) => (value === null ? null : Number(value)));
}

function optionalDecimalFieldSchema() {
  return z
    .string()
    .trim()
    .transform((value) => (value.length === 0 ? null : value))
    .refine((value) => value === null || /^-?\d+(\.\d+)?$/.test(value), "invalid decimal")
    .transform((value) => (value === null ? null : Number(value)));
}

const recordedAtSchema = z
  .string()
  .trim()
  .refine((value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value), "invalid datetime")
  .transform((value) => new Date(value))
  .refine((value) => !Number.isNaN(value.getTime()), "invalid datetime")
  .transform((value) => value.toISOString());

const vitalSignFieldsSchema = {
  recordedAt: recordedAtSchema,
  systolicBp: optionalIntFieldSchema(),
  diastolicBp: optionalIntFieldSchema(),
  meanArterialPressure: optionalIntFieldSchema(),
  heartRate: optionalIntFieldSchema(),
  respiratoryRate: optionalIntFieldSchema(),
  oxygenSaturation: optionalDecimalFieldSchema(),
  temperature: optionalDecimalFieldSchema(),
  capillaryGlucose: optionalIntFieldSchema(),
  painScore: optionalIntFieldSchema(),
  glasgowTotal: optionalIntFieldSchema(),
};

function readVitalSignFormFields(formData: FormData) {
  return {
    recordedAt: getStringField(formData, "recordedAt"),
    systolicBp: getStringField(formData, "systolicBp"),
    diastolicBp: getStringField(formData, "diastolicBp"),
    meanArterialPressure: getStringField(formData, "meanArterialPressure"),
    heartRate: getStringField(formData, "heartRate"),
    respiratoryRate: getStringField(formData, "respiratoryRate"),
    oxygenSaturation: getStringField(formData, "oxygenSaturation"),
    temperature: getStringField(formData, "temperature"),
    capillaryGlucose: getStringField(formData, "capillaryGlucose"),
    painScore: getStringField(formData, "painScore"),
    glasgowTotal: getStringField(formData, "glasgowTotal"),
  };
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

function mapInsertError(error: SupabaseMutationError): VitalSignMutationState {
  if (error?.code === "23514" || error?.code === "check_violation") {
    return { status: "blocked", message: RECORD_REJECTED_MESSAGE };
  }

  if (error?.code === "23503") {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  if (error?.code === "42501") {
    return { status: "denied", message: DENIED_MESSAGE };
  }

  return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
}

const createInputSchema = z.object({
  episodeRef: opaqueRefSchema,
  patientRef: opaqueRefSchema,
  ...vitalSignFieldsSchema,
});

export async function createVitalSignRecordAction(
  previousState: VitalSignMutationState,
  formData: FormData,
): Promise<VitalSignMutationState> {
  void previousState;

  const parsedInput = createInputSchema.safeParse({
    episodeRef: getStringField(formData, "episodeRef"),
    patientRef: getStringField(formData, "patientRef"),
    ...readVitalSignFormFields(formData),
  });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageVitalSigns);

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

  const { error } = await supabase.from("vital_sign_records").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    patient_id: episodeResult.data.patient_id,
    episode_id: episodeResult.data.id,
    recorded_at: parsedInput.data.recordedAt,
    systolic_bp_mm_hg: parsedInput.data.systolicBp,
    diastolic_bp_mm_hg: parsedInput.data.diastolicBp,
    mean_arterial_pressure_mm_hg: parsedInput.data.meanArterialPressure,
    heart_rate_bpm: parsedInput.data.heartRate,
    respiratory_rate_rpm: parsedInput.data.respiratoryRate,
    oxygen_saturation_percent: parsedInput.data.oxygenSaturation,
    temperature_celsius: parsedInput.data.temperature,
    capillary_glucose_mg_dl: parsedInput.data.capillaryGlucose,
    pain_score: parsedInput.data.painScore,
    glasgow_total: parsedInput.data.glasgowTotal,
  });

  if (error) {
    return mapInsertError(error as SupabaseMutationError);
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);

  return { status: "success", message: "Sinais vitais registrados com sucesso." };
}

const correctionInputSchema = z.object({
  episodeRef: opaqueRefSchema,
  patientRef: opaqueRefSchema,
  correctsRecordRef: opaqueRefSchema,
  ...vitalSignFieldsSchema,
});

export async function createVitalSignCorrectionAction(
  previousState: VitalSignMutationState,
  formData: FormData,
): Promise<VitalSignMutationState> {
  void previousState;

  const parsedInput = correctionInputSchema.safeParse({
    episodeRef: getStringField(formData, "episodeRef"),
    patientRef: getStringField(formData, "patientRef"),
    correctsRecordRef: getStringField(formData, "correctsRecordRef"),
    ...readVitalSignFormFields(formData),
  });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageVitalSigns);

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

  const correctsResult = await supabase
    .from("vital_sign_records")
    .select("id")
    .eq("hospital_id", gate.hospitalId)
    .eq("episode_id", episodeResult.data.id)
    .eq("management_ref", parsedInput.data.correctsRecordRef)
    .maybeSingle();

  if (correctsResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!correctsResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await supabase.from("vital_sign_records").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    patient_id: episodeResult.data.patient_id,
    episode_id: episodeResult.data.id,
    recorded_at: parsedInput.data.recordedAt,
    systolic_bp_mm_hg: parsedInput.data.systolicBp,
    diastolic_bp_mm_hg: parsedInput.data.diastolicBp,
    mean_arterial_pressure_mm_hg: parsedInput.data.meanArterialPressure,
    heart_rate_bpm: parsedInput.data.heartRate,
    respiratory_rate_rpm: parsedInput.data.respiratoryRate,
    oxygen_saturation_percent: parsedInput.data.oxygenSaturation,
    temperature_celsius: parsedInput.data.temperature,
    capillary_glucose_mg_dl: parsedInput.data.capillaryGlucose,
    pain_score: parsedInput.data.painScore,
    glasgow_total: parsedInput.data.glasgowTotal,
    corrects_record_id: correctsResult.data.id,
  });

  if (error) {
    return mapInsertError(error as SupabaseMutationError);
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);

  return { status: "success", message: "Correção registrada com sucesso." };
}
