"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  type HospitalCapabilities,
  resolveActiveHospitalCapabilities,
} from "@/lib/auth/capabilities";
import { createClient } from "@/lib/supabase/server";

// Sprint 07 - Server Actions do nucleo clinico (paciente, episodio, evolucao)
//
// Responsabilidade:
// Cadastrar paciente, abrir/encerrar episodio assistencial, criar/editar
// rascunho/finalizar evolucao clinica e adicionar adendo. O navegador envia
// SOMENTE campos de formulario e referencias opacas (32 hex); hospital e
// organizacao vem EXCLUSIVAMENTE do contexto ativo revalidado no servidor.
// Patient/episode/hospital das evolucoes sao SEMPRE derivados no servidor a
// partir do episodeRef/noteRef, nunca aceitos do cliente. A barreira final e
// o RLS + os triggers de integridade da Sprint 07: as mutacoes sao diretas
// sob o cliente autenticado (SECURITY INVOKER por construcao).
//
// Limites de seguranca:
// - Nenhum hospitalId, organizationId, patientId, episodeId, papel ou
//   permissao vem do navegador; referencias opacas nunca autorizam nada.
// - Sem service_role, sem leitura de auth.users, sem SQL dinamico.
// - Nenhum DELETE em nenhuma tabela.
// - Nenhum erro interno, UUID ou codigo cru vaza em mensagem.

export type ClinicalMutationState =
  | { status: "idle" }
  | { status: "success"; message: string }
  | { status: "denied"; message: string }
  | { status: "blocked"; message: string }
  | { status: "error"; message: string };

const DENIED_MESSAGE = "Sua conta não está autorizada a executar esta ação.";
const CONTEXT_MESSAGE = "Selecione novamente o hospital para continuar.";
const TEMPORARY_ERROR_MESSAGE =
  "Não foi possível concluir a ação agora. Tente novamente.";
const INVALID_INPUT_MESSAGE = "Revise os campos informados e tente novamente.";
const DUPLICATE_RECORD_MESSAGE =
  "Já existe um paciente com este prontuário local neste hospital.";
const LINK_UNAVAILABLE_MESSAGE =
  "O item selecionado não está mais disponível.";
const EPISODE_NOT_OPEN_MESSAGE =
  "Este episódio não está mais aberto para novas evoluções.";
const NOTE_NOT_AVAILABLE_MESSAGE =
  "Esta evolução não está mais disponível para esta ação.";
const NOTE_ALREADY_FINALIZED_MESSAGE =
  "Esta evolução já foi finalizada e não pode mais ser alterada.";
const NOTE_NOT_FINALIZED_FOR_ADDENDUM_MESSAGE =
  "Só é possível adicionar adendo a uma evolução finalizada.";
const EPISODE_PENDING_DRAFTS_MESSAGE =
  "Finalize as evoluções em rascunho antes de encerrar o episódio.";
const EPISODE_NOT_OPEN_FOR_CLOSE_MESSAGE =
  "Este episódio já está encerrado.";

const opaqueRefSchema = z.string().regex(/^[0-9a-f]{32}$/);

const fullNameSchema = z.string().trim().min(1).max(160);
const preferredNameSchema = z
  .string()
  .trim()
  .max(160)
  .transform((value) => (value.length === 0 ? null : value));
const localRecordNumberSchema = z
  .string()
  .trim()
  .max(60)
  .transform((value) => (value.length === 0 ? null : value));
const birthDateSchema = z
  .string()
  .trim()
  .transform((value) => (value.length === 0 ? null : value))
  .refine(
    (value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value),
    "invalid date format",
  )
  .refine((value) => {
    if (value === null) {
      return true;
    }
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.getTime() <= Date.now();
  }, "birth date cannot be in the future");

const disciplineSchema = z.enum([
  "medicine",
  "nursing",
  "physiotherapy",
  "nutrition",
  "psychology",
  "pharmacy",
  "social_work",
  "speech_therapy",
  "occupational_therapy",
  "other",
]);

const noteKindSchema = z.enum([
  "daily_progress",
  "admission_note",
  "reassessment",
  "interconsultation",
  "general_note",
]);

const formatSchema = z.enum(["free_text", "soap"]);

const noteTextFieldSchema = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .transform((value) => (value.length === 0 ? null : value));

const addendumContentSchema = z.string().trim().min(1).max(20000);

function getStringField(formData: FormData, fieldName: string): string {
  const value = formData.get(fieldName);

  return typeof value === "string" ? value : "";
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

type SupabaseMutationError = {
  code?: string | null;
} | null;

// === Paciente =================================================================

export async function createHospitalPatientAction(
  previousState: ClinicalMutationState,
  formData: FormData,
): Promise<ClinicalMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      fullName: fullNameSchema,
      preferredName: preferredNameSchema,
      birthDate: birthDateSchema,
      localRecordNumber: localRecordNumberSchema,
    })
    .safeParse({
      fullName: getStringField(formData, "fullName"),
      preferredName: getStringField(formData, "preferredName"),
      birthDate: getStringField(formData, "birthDate"),
      localRecordNumber: getStringField(formData, "localRecordNumber"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManagePatients);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("hospital_patients")
    .insert({
      organization_id: gate.organizationId,
      hospital_id: gate.hospitalId,
      full_name: parsedInput.data.fullName,
      preferred_name: parsedInput.data.preferredName,
      birth_date: parsedInput.data.birthDate,
      local_record_number: parsedInput.data.localRecordNumber,
    })
    .select("management_ref")
    .single();

  if (error || !data) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "23505") {
      return { status: "blocked", message: DUPLICATE_RECORD_MESSAGE };
    }

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  revalidatePath("/painel/assistencia/pacientes");
  redirect(`/painel/assistencia/pacientes/${data.management_ref}`);
}

// === Episodio assistencial ====================================================

export async function createCareEpisodeAction(
  previousState: ClinicalMutationState,
  formData: FormData,
): Promise<ClinicalMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      patientRef: opaqueRefSchema,
    })
    .safeParse({ patientRef: getStringField(formData, "patientRef") });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageCareEpisodes);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const patientResult = await supabase
    .from("hospital_patients")
    .select("id")
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.patientRef)
    .maybeSingle();

  if (patientResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!patientResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await supabase.from("care_episodes").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    patient_id: patientResult.data.id,
  });

  if (error) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);

  return { status: "success", message: "Episódio aberto com sucesso." };
}

export async function closeCareEpisodeAction(
  previousState: ClinicalMutationState,
  formData: FormData,
): Promise<ClinicalMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      episodeRef: opaqueRefSchema,
      patientRef: opaqueRefSchema,
    })
    .safeParse({
      episodeRef: getStringField(formData, "episodeRef"),
      patientRef: getStringField(formData, "patientRef"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageCareEpisodes);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("care_episodes")
    .update({ status: "closed" })
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.episodeRef)
    .eq("status", "open")
    .select("status");

  if (error) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "23P03") {
      return { status: "blocked", message: EPISODE_PENDING_DRAFTS_MESSAGE };
    }

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!data || data.length === 0) {
    return { status: "blocked", message: EPISODE_NOT_OPEN_FOR_CLOSE_MESSAGE };
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);

  return { status: "success", message: "Episódio encerrado com sucesso." };
}

// === Evolucao clinica ==========================================================

const clinicalNoteInputSchema = z
  .object({
    episodeRef: opaqueRefSchema,
    patientRef: opaqueRefSchema,
    discipline: disciplineSchema,
    noteKind: noteKindSchema,
    format: formatSchema,
    content: noteTextFieldSchema(20000),
    subjective: noteTextFieldSchema(20000),
    objective: noteTextFieldSchema(20000),
    assessment: noteTextFieldSchema(20000),
    plan: noteTextFieldSchema(20000),
  })
  .superRefine((value, ctx) => {
    if (value.format === "free_text") {
      if (value.content === null) {
        ctx.addIssue({ code: "custom", message: "content required", path: ["content"] });
      }
      return;
    }

    if (
      value.subjective === null &&
      value.objective === null &&
      value.assessment === null &&
      value.plan === null
    ) {
      ctx.addIssue({ code: "custom", message: "soap fields required", path: ["subjective"] });
    }
  });

export async function createClinicalNoteAction(
  previousState: ClinicalMutationState,
  formData: FormData,
): Promise<ClinicalMutationState> {
  void previousState;

  const parsedInput = clinicalNoteInputSchema.safeParse({
    episodeRef: getStringField(formData, "episodeRef"),
    patientRef: getStringField(formData, "patientRef"),
    discipline: getStringField(formData, "discipline"),
    noteKind: getStringField(formData, "noteKind"),
    format: getStringField(formData, "format"),
    content: getStringField(formData, "content"),
    subjective: getStringField(formData, "subjective"),
    objective: getStringField(formData, "objective"),
    assessment: getStringField(formData, "assessment"),
    plan: getStringField(formData, "plan"),
  });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageClinicalNotes);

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

  const { data, error } = await supabase
    .from("clinical_notes")
    .insert({
      organization_id: gate.organizationId,
      hospital_id: gate.hospitalId,
      patient_id: episodeResult.data.patient_id,
      episode_id: episodeResult.data.id,
      discipline: parsedInput.data.discipline,
      note_kind: parsedInput.data.noteKind,
      format: parsedInput.data.format,
      content: parsedInput.data.content,
      subjective: parsedInput.data.subjective,
      objective: parsedInput.data.objective,
      assessment: parsedInput.data.assessment,
      plan: parsedInput.data.plan,
    })
    .select("management_ref")
    .single();

  if (error || !data) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "23514" || mutationError?.code === "check_violation") {
      return { status: "blocked", message: EPISODE_NOT_OPEN_MESSAGE };
    }

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);
  redirect(
    `/painel/assistencia/pacientes/${parsedInput.data.patientRef}/evolucoes/${data.management_ref}`,
  );
}

export async function updateClinicalNoteDraftAction(
  previousState: ClinicalMutationState,
  formData: FormData,
): Promise<ClinicalMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      noteRef: opaqueRefSchema,
      format: formatSchema,
      content: noteTextFieldSchema(20000),
      subjective: noteTextFieldSchema(20000),
      objective: noteTextFieldSchema(20000),
      assessment: noteTextFieldSchema(20000),
      plan: noteTextFieldSchema(20000),
    })
    .safeParse({
      noteRef: getStringField(formData, "noteRef"),
      format: getStringField(formData, "format"),
      content: getStringField(formData, "content"),
      subjective: getStringField(formData, "subjective"),
      objective: getStringField(formData, "objective"),
      assessment: getStringField(formData, "assessment"),
      plan: getStringField(formData, "plan"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageClinicalNotes);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const updatePayload =
    parsedInput.data.format === "free_text"
      ? {
          content: parsedInput.data.content,
          subjective: null,
          objective: null,
          assessment: null,
          plan: null,
        }
      : {
          content: null,
          subjective: parsedInput.data.subjective,
          objective: parsedInput.data.objective,
          assessment: parsedInput.data.assessment,
          plan: parsedInput.data.plan,
        };

  const { data, error } = await supabase
    .from("clinical_notes")
    .update(updatePayload)
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.noteRef)
    .eq("status", "draft")
    .select("status");

  if (error) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "23P04") {
      return { status: "blocked", message: NOTE_ALREADY_FINALIZED_MESSAGE };
    }

    if (mutationError?.code === "23514" || mutationError?.code === "check_violation") {
      return { status: "blocked", message: INVALID_INPUT_MESSAGE };
    }

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!data || data.length === 0) {
    return { status: "blocked", message: NOTE_NOT_AVAILABLE_MESSAGE };
  }

  return { status: "success", message: "Rascunho salvo com sucesso." };
}

export async function finalizeClinicalNoteAction(
  previousState: ClinicalMutationState,
  formData: FormData,
): Promise<ClinicalMutationState> {
  void previousState;

  const parsedInput = z
    .object({ noteRef: opaqueRefSchema })
    .safeParse({ noteRef: getStringField(formData, "noteRef") });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageClinicalNotes);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("clinical_notes")
    .update({ status: "finalized" })
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.noteRef)
    .eq("status", "draft")
    .select("status");

  if (error) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!data || data.length === 0) {
    return { status: "blocked", message: NOTE_NOT_AVAILABLE_MESSAGE };
  }

  return { status: "success", message: "Evolução finalizada com sucesso." };
}

export async function createClinicalNoteAddendumAction(
  previousState: ClinicalMutationState,
  formData: FormData,
): Promise<ClinicalMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      noteRef: opaqueRefSchema,
      content: addendumContentSchema,
    })
    .safeParse({
      noteRef: getStringField(formData, "noteRef"),
      content: getStringField(formData, "content"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageClinicalNotes);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const noteResult = await supabase
    .from("clinical_notes")
    .select("id, patient_id, episode_id, status")
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.noteRef)
    .maybeSingle();

  if (noteResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!noteResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  if (noteResult.data.status !== "finalized") {
    return { status: "blocked", message: NOTE_NOT_FINALIZED_FOR_ADDENDUM_MESSAGE };
  }

  const { error } = await supabase.from("clinical_note_addenda").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    patient_id: noteResult.data.patient_id,
    episode_id: noteResult.data.episode_id,
    clinical_note_id: noteResult.data.id,
    content: parsedInput.data.content,
  });

  if (error) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "23514" || mutationError?.code === "check_violation") {
      return { status: "blocked", message: NOTE_NOT_FINALIZED_FOR_ADDENDUM_MESSAGE };
    }

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  revalidatePath(
    `/painel/assistencia/pacientes/${getStringField(formData, "patientRef")}/evolucoes/${parsedInput.data.noteRef}`,
  );

  return { status: "success", message: "Adendo adicionado com sucesso." };
}
