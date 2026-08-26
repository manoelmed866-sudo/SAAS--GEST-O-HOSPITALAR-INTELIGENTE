"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  type HospitalCapabilities,
  resolveActiveHospitalCapabilities,
} from "@/lib/auth/capabilities";
import { createClient } from "@/lib/supabase/server";

// Sprint 08 - Server Actions de ocupacao, localizacao e movimentacao
//
// Responsabilidade:
// Atribuir um leito a um episodio aberto, transferir de um leito para outro
// (operacao unica e atomica via RPC SECURITY INVOKER) e liberar um leito. O
// navegador envia SOMENTE referencias opacas (32 hex); hospital, organizacao,
// episodeId e bedId (internos) sao SEMPRE derivados no servidor a partir do
// contexto ativo e das referencias, nunca aceitos do cliente. A barreira
// final e o RLS + os triggers de integridade da Sprint 08.
//
// Limites de seguranca:
// - Nenhum hospitalId, organizationId, episodeId, bedId, papel ou permissao
//   vem do navegador; referencias opacas nunca autorizam nada.
// - Sem service_role, sem leitura de auth.users, sem SQL dinamico.
// - Nenhum DELETE em nenhuma tabela.
// - Nenhum erro interno, UUID ou codigo cru vaza em mensagem.

export type OccupancyMutationState =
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
const LINK_UNAVAILABLE_MESSAGE = "O item selecionado não está mais disponível.";
const EPISODE_OR_BED_UNAVAILABLE_MESSAGE =
  "Este episódio não está aberto ou este leito não está ativo.";
const ALREADY_OCCUPIED_MESSAGE =
  "Este leito ou este episódio já possuem uma ocupação ativa.";
const NO_ACTIVE_OCCUPANCY_MESSAGE =
  "Este episódio não possui leito atribuído no momento.";

const opaqueRefSchema = z.string().regex(/^[0-9a-f]{32}$/);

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

async function resolveEpisodeId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  episodeRef: string,
): Promise<string | null> {
  const episodeResult = await supabase
    .from("care_episodes")
    .select("id")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", episodeRef)
    .maybeSingle();

  if (episodeResult.error || !episodeResult.data) {
    return null;
  }

  return episodeResult.data.id;
}

async function resolveBedId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  bedRef: string,
): Promise<string | null> {
  const bedResult = await supabase
    .from("hospital_beds")
    .select("id")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", bedRef)
    .maybeSingle();

  if (bedResult.error || !bedResult.data) {
    return null;
  }

  return bedResult.data.id;
}

export async function assignEpisodeToBedAction(
  previousState: OccupancyMutationState,
  formData: FormData,
): Promise<OccupancyMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      episodeRef: opaqueRefSchema,
      bedRef: opaqueRefSchema,
      patientRef: opaqueRefSchema,
    })
    .safeParse({
      episodeRef: getStringField(formData, "episodeRef"),
      bedRef: getStringField(formData, "bedRef"),
      patientRef: getStringField(formData, "patientRef"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageBedOccupancy);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const episodeId = await resolveEpisodeId(supabase, gate.hospitalId, parsedInput.data.episodeRef);

  if (episodeId === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const bedId = await resolveBedId(supabase, gate.hospitalId, parsedInput.data.bedRef);

  if (bedId === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await supabase.from("bed_occupancies").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    episode_id: episodeId,
    bed_id: bedId,
  });

  if (error) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "23505") {
      return { status: "blocked", message: ALREADY_OCCUPIED_MESSAGE };
    }

    if (mutationError?.code === "23514" || mutationError?.code === "check_violation") {
      return { status: "blocked", message: EPISODE_OR_BED_UNAVAILABLE_MESSAGE };
    }

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);
  revalidatePath("/painel/assistencia/ocupacao");

  return { status: "success", message: "Leito atribuído com sucesso." };
}

export async function transferEpisodeBedAction(
  previousState: OccupancyMutationState,
  formData: FormData,
): Promise<OccupancyMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      episodeRef: opaqueRefSchema,
      targetBedRef: opaqueRefSchema,
      patientRef: opaqueRefSchema,
    })
    .safeParse({
      episodeRef: getStringField(formData, "episodeRef"),
      targetBedRef: getStringField(formData, "targetBedRef"),
      patientRef: getStringField(formData, "patientRef"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManage((c) => c.canManageBedOccupancy);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const episodeId = await resolveEpisodeId(supabase, gate.hospitalId, parsedInput.data.episodeRef);

  if (episodeId === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const targetBedId = await resolveBedId(supabase, gate.hospitalId, parsedInput.data.targetBedRef);

  if (targetBedId === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await supabase.rpc("transfer_episode_bed", {
    target_episode_id: episodeId,
    target_bed_id: targetBedId,
  });

  if (error) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "23505") {
      return { status: "blocked", message: ALREADY_OCCUPIED_MESSAGE };
    }

    if (mutationError?.code === "23514" || mutationError?.code === "check_violation") {
      return { status: "blocked", message: EPISODE_OR_BED_UNAVAILABLE_MESSAGE };
    }

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);
  revalidatePath("/painel/assistencia/ocupacao");

  return { status: "success", message: "Transferência realizada com sucesso." };
}

export async function releaseEpisodeBedAction(
  previousState: OccupancyMutationState,
  formData: FormData,
): Promise<OccupancyMutationState> {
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

  const gate = await requireManage((c) => c.canManageBedOccupancy);

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  const episodeId = await resolveEpisodeId(supabase, gate.hospitalId, parsedInput.data.episodeRef);

  if (episodeId === null) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { data, error } = await supabase
    .from("bed_occupancies")
    .update({ ended_at: new Date().toISOString() })
    .eq("hospital_id", gate.hospitalId)
    .eq("episode_id", episodeId)
    .is("ended_at", null)
    .select("id");

  if (error) {
    const mutationError = error as SupabaseMutationError;

    if (mutationError?.code === "42501") {
      return { status: "denied", message: DENIED_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!data || data.length === 0) {
    return { status: "blocked", message: NO_ACTIVE_OCCUPANCY_MESSAGE };
  }

  revalidatePath(`/painel/assistencia/pacientes/${parsedInput.data.patientRef}`);
  revalidatePath("/painel/assistencia/ocupacao");

  return { status: "success", message: "Leito liberado com sucesso." };
}
