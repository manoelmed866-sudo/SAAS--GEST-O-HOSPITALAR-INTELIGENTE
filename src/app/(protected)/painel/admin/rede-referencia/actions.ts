"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import { createClient } from "@/lib/supabase/server";

// Sprint 06 - Server Actions da rede de referencia e comunicacao institucional
//
// Responsabilidade:
// Criar unidades de referencia externas, canais de comunicacao e fluxos
// configurados (encaminhamento, transferencia e retorno) do hospital ATIVO, e
// alternar o status (ativo/inativo) de itens existentes. O navegador envia
// SOMENTE campos de formulario (codigo, nome, tipo, meio, localidade,
// descricao), enums fechados e referencias opacas (32 hex); o hospital e a
// organizacao vem EXCLUSIVAMENTE do contexto ativo revalidado no servidor. A
// barreira final e o RLS da Sprint 06: as mutacoes sao diretas sob o cliente
// autenticado (SECURITY INVOKER por construcao) e as policies fail-closed
// exigem referral_network.manage.
//
// Fronteira da sprint:
// Estas acoes CONFIGURAM a rede institucional. Nenhuma delas encaminha,
// transfere ou comunica algo sobre um paciente: nao existe paciente, episodio
// ou dado clinico aqui.
//
// Limites de seguranca:
// - Nenhum hospitalId, organizationId, UUID, papel ou permissao vem do
//   navegador; referencias opacas nunca autorizam nada.
// - Sem service_role, sem leitura de auth.users, sem redirect.
// - Nenhum DELETE: desativacao logica por status.
// - Nenhum erro interno, UUID ou codigo cru vaza em mensagem.

export type ReferralMutationState =
  | { status: "idle" }
  | { status: "success"; message: string }
  | { status: "denied"; message: string }
  | { status: "blocked"; message: string }
  | { status: "error"; message: string };

const DENIED_MESSAGE = "Sua conta não está autorizada a executar esta ação.";
const CONTEXT_MESSAGE = "Selecione novamente o hospital para continuar.";
const TEMPORARY_ERROR_MESSAGE =
  "Não foi possível concluir a ação agora. Tente novamente.";
const INVALID_INPUT_MESSAGE =
  "Revise os campos informados: use código com letras minúsculas, números e hifens.";
const DUPLICATE_CODE_MESSAGE =
  "Já existe um item com este código neste hospital.";
const DUPLICATE_FLOW_MESSAGE =
  "Já existe um fluxo com esta unidade, direção e tipo neste hospital.";
const LINK_UNAVAILABLE_MESSAGE =
  "O item de vínculo selecionado não está mais disponível.";
const STATUS_UNAVAILABLE_MESSAGE =
  "O item não está mais disponível para esta ação.";
// O banco bloqueia desativar uma unidade externa ou um canal que ainda tenha
// fluxo ativo dependente (nao ha cascata: o administrador desativa os fluxos
// primeiro). A mensagem descreve a acao necessaria sem citar constraint,
// SQLSTATE, tabela ou identificador interno.
const ACTIVE_DEPENDENTS_MESSAGE =
  "Desative primeiro os fluxos ativos vinculados a este item.";

// Codigo institucional: slug minusculo, mesmo formato validado pelo banco.
const codeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(60);

const displayNameSchema = z.string().trim().min(1).max(120);

const opaqueRefSchema = z.string().regex(/^[0-9a-f]{32}$/);

const optionalTextSchema = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .transform((value) => (value.length === 0 ? null : value));

// Enums fechados espelhando exatamente os checks do banco: o cliente nunca
// envia valor livre para tipo, meio, direcao ou tipo de fluxo.
const facilityKindSchema = z.enum([
  "hospital",
  "emergency_unit",
  "primary_care",
  "specialty_clinic",
  "diagnostic_service",
  "regulation_center",
  "transport_service",
  "other",
]);

const mediumSchema = z.enum([
  "phone",
  "radio",
  "email",
  "messaging",
  "information_system",
  "regulation_platform",
  "in_person",
  "other",
]);

const directionSchema = z.enum(["outbound", "inbound"]);

const flowKindSchema = z.enum(["referral", "transfer", "return"]);

function getStringField(formData: FormData, fieldName: string): string {
  const value = formData.get(fieldName);

  return typeof value === "string" ? value : "";
}

type ManageGate =
  | {
      status: "allowed";
      organizationId: string;
      hospitalId: string;
    }
  | { status: "denied"; message: string }
  | { status: "error"; message: string };

// Gate comum: contexto ativo revalidado + canManageReferralNetwork. A RLS
// revalida tudo novamente no banco; este gate apenas evita mutacoes obviamente
// negadas e produz mensagens amigaveis.
async function requireManageReferralNetwork(): Promise<ManageGate> {
  const capabilities = await resolveActiveHospitalCapabilities();

  if (capabilities.status === "error") {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (capabilities.status !== "active") {
    return { status: "error", message: CONTEXT_MESSAGE };
  }

  if (!capabilities.capabilities.canManageReferralNetwork) {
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
  message?: string | null;
} | null;

// Traducao fail-closed de erros do banco: unicidade vira mensagem de codigo (ou
// de fluxo) duplicado; violacao de check (inclui vinculo inativo) e RLS negada
// viram mensagens genericas sem detalhe interno.
function mapInsertError(error: SupabaseMutationError): ReferralMutationState {
  if (error?.code === "23505") {
    // Distingue as duas unicidades sem expor detalhe interno: o nome da
    // constraint de fluxo e conhecido pelo servidor, nunca pelo cliente.
    const isFlowDuplicate =
      typeof error.message === "string" &&
      error.message.includes("referral_pathways_flow_unique");

    return {
      status: "blocked",
      message: isFlowDuplicate ? DUPLICATE_FLOW_MESSAGE : DUPLICATE_CODE_MESSAGE,
    };
  }

  if (error?.code === "23514") {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  if (error?.code === "42501") {
    return { status: "denied", message: DENIED_MESSAGE };
  }

  return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
}

export async function createExternalFacilityAction(
  previousState: ReferralMutationState,
  formData: FormData,
): Promise<ReferralMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      code: codeSchema,
      displayName: displayNameSchema,
      facilityKind: facilityKindSchema,
      locality: optionalTextSchema(120),
    })
    .safeParse({
      code: getStringField(formData, "code"),
      displayName: getStringField(formData, "displayName"),
      facilityKind: getStringField(formData, "facilityKind"),
      locality: getStringField(formData, "locality"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManageReferralNetwork();

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("external_facilities").insert({
    // O hospital e a organizacao vem EXCLUSIVAMENTE do contexto ativo.
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    code: parsedInput.data.code,
    display_name: parsedInput.data.displayName,
    facility_kind: parsedInput.data.facilityKind,
    locality: parsedInput.data.locality,
  });

  if (error) {
    return mapInsertError(error);
  }

  revalidatePath("/painel/admin/rede-referencia");

  return { status: "success", message: "Unidade de referência criada com sucesso." };
}

export async function createCommunicationChannelAction(
  previousState: ReferralMutationState,
  formData: FormData,
): Promise<ReferralMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      code: codeSchema,
      displayName: displayNameSchema,
      medium: mediumSchema,
      description: optionalTextSchema(500),
    })
    .safeParse({
      code: getStringField(formData, "code"),
      displayName: getStringField(formData, "displayName"),
      medium: getStringField(formData, "medium"),
      description: getStringField(formData, "description"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManageReferralNetwork();

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("communication_channels").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    code: parsedInput.data.code,
    display_name: parsedInput.data.displayName,
    medium: parsedInput.data.medium,
    description: parsedInput.data.description,
  });

  if (error) {
    return mapInsertError(error);
  }

  revalidatePath("/painel/admin/rede-referencia");

  return { status: "success", message: "Canal de comunicação criado com sucesso." };
}

export async function createReferralPathwayAction(
  previousState: ReferralMutationState,
  formData: FormData,
): Promise<ReferralMutationState> {
  void previousState;

  const parsedInput = z
    .object({
      facilityRef: opaqueRefSchema,
      channelRef: opaqueRefSchema,
      direction: directionSchema,
      flowKind: flowKindSchema,
      code: codeSchema,
      displayName: displayNameSchema,
    })
    .safeParse({
      facilityRef: getStringField(formData, "facilityRef"),
      channelRef: getStringField(formData, "channelRef"),
      direction: getStringField(formData, "direction"),
      flowKind: getStringField(formData, "flowKind"),
      code: getStringField(formData, "code"),
      displayName: getStringField(formData, "displayName"),
    });

  if (!parsedInput.success) {
    return { status: "blocked", message: INVALID_INPUT_MESSAGE };
  }

  const gate = await requireManageReferralNetwork();

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  // Resolve a unidade externa pela referencia opaca, restrita ao hospital ativo
  // e sob RLS; inexistente, de outro hospital ou inativa recebem a MESMA
  // resposta. O trigger do banco garante o invariante mesmo em corrida.
  const facilityResult = await supabase
    .from("external_facilities")
    .select("id")
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.facilityRef)
    .eq("status", "active")
    .maybeSingle();

  if (facilityResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!facilityResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const channelResult = await supabase
    .from("communication_channels")
    .select("id")
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.channelRef)
    .eq("status", "active")
    .maybeSingle();

  if (channelResult.error) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!channelResult.data) {
    return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
  }

  const { error } = await supabase.from("referral_pathways").insert({
    organization_id: gate.organizationId,
    hospital_id: gate.hospitalId,
    facility_id: facilityResult.data.id,
    channel_id: channelResult.data.id,
    direction: parsedInput.data.direction,
    flow_kind: parsedInput.data.flowKind,
    code: parsedInput.data.code,
    display_name: parsedInput.data.displayName,
  });

  if (error) {
    return mapInsertError(error);
  }

  revalidatePath("/painel/admin/rede-referencia");

  return { status: "success", message: "Fluxo configurado com sucesso." };
}

// Enum fechado dos tipos de item: o cliente nunca envia nome de tabela.
const referralKindSchema = z.enum(["facility", "channel", "pathway"]);

type ReferralKind = z.infer<typeof referralKindSchema>;

const REFERRAL_TABLE: Record<
  ReferralKind,
  "external_facilities" | "communication_channels" | "referral_pathways"
> = {
  facility: "external_facilities",
  channel: "communication_channels",
  pathway: "referral_pathways",
};

const statusInputSchema = z.object({
  kind: referralKindSchema,
  managementRef: opaqueRefSchema,
  requestedStatus: z.enum(["active", "inactive"]),
});

export async function changeReferralStatusAction(
  previousState: ReferralMutationState,
  formData: FormData,
): Promise<ReferralMutationState> {
  void previousState;

  const parsedInput = statusInputSchema.safeParse({
    kind: getStringField(formData, "kind"),
    managementRef: getStringField(formData, "managementRef"),
    requestedStatus: getStringField(formData, "requestedStatus"),
  });

  if (!parsedInput.success) {
    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  const gate = await requireManageReferralNetwork();

  if (gate.status !== "allowed") {
    return { status: gate.status, message: gate.message };
  }

  const supabase = await createClient();

  // UPDATE restrito ao hospital ativo e a referencia opaca, sob RLS. Item
  // inexistente, de outro hospital ou sem autorizacao produzem a MESMA
  // resposta (zero linhas), sem enumeracao.
  const { data, error } = await supabase
    .from(REFERRAL_TABLE[parsedInput.data.kind])
    .update({ status: parsedInput.data.requestedStatus })
    .eq("hospital_id", gate.hospitalId)
    .eq("management_ref", parsedInput.data.managementRef)
    .neq("status", parsedInput.data.requestedStatus)
    .select("status");

  if (error) {
    // 23P02: pai com fluxo ativo dependente (nao ha cascata).
    if (error.code === "23P02") {
      return { status: "blocked", message: ACTIVE_DEPENDENTS_MESSAGE };
    }

    // 23514: reativacao de fluxo cujo vinculo (unidade externa ou canal) esta
    // inativo. Mesma resposta generica ja usada na criacao.
    if (error.code === "23514") {
      return { status: "blocked", message: LINK_UNAVAILABLE_MESSAGE };
    }

    return { status: "error", message: TEMPORARY_ERROR_MESSAGE };
  }

  if (!data || data.length === 0) {
    return { status: "blocked", message: STATUS_UNAVAILABLE_MESSAGE };
  }

  revalidatePath("/painel/admin/rede-referencia");

  return {
    status: "success",
    message:
      parsedInput.data.requestedStatus === "inactive"
        ? "Item desativado com sucesso."
        : "Item reativado com sucesso.",
  };
}
