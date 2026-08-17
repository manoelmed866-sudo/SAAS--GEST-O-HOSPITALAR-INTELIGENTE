import { z } from "zod";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import type { ActiveContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";

// Sprint 06 - Resolver server-side da rede de referencia do hospital ativo
//
// Responsabilidade:
// Resolver, para o hospital ATIVO do usuario autenticado, a rede de referencia
// CONFIGURADA: unidades de referencia externas, canais de comunicacao e os
// fluxos de encaminhamento, transferencia e retorno que ligam ambos. A
// autorizacao vem em duas camadas: o gate semantico canReadReferralNetwork
// decide allowed/denied no servidor, e o RLS da Sprint 06 e a barreira final em
// cada consulta (SECURITY INVOKER por construcao: leituras diretas sob o
// cliente autenticado, sem service role).
//
// Fronteira da sprint:
// Tudo aqui e CONFIGURACAO institucional. Um fluxo configurado nao e um
// encaminhamento executado e um canal configurado nao e uma comunicacao
// realizada; nao existe paciente, episodio, dado clinico ou historico
// longitudinal neste modulo.
//
// Origem unica do hospital:
// O hospital vem EXCLUSIVAMENTE de resolveActiveHospitalCapabilities(), que ja
// revalida o contexto sob RLS. O resolver nao recebe hospitalId ou
// organizationId por argumento, nao le cookie, navegador, URL, query string ou
// form data, nao redireciona e nao chama notFound.
//
// Exposicao minima:
// Nenhum UUID interno entra no contrato de saida: itens sao identificados pela
// referencia publica opaca (32 hex) e apenas quando o usuario possui
// canManageReferralNetwork (leitores recebem managementRef nulo). Os UUIDs sao
// usados apenas para relacionar fluxo -> unidade externa / canal e descartados.
//
// Fail-closed:
// Erro de qualquer consulta ou linha malformada (campo ausente, nulo, tipo
// incorreto ou propriedade extra) resulta em status "error". Nunca ha rede
// parcial nem fallback permissivo. Rede vazia e um resultado valido ("allowed"
// com listas vazias).

export type ReferralItemStatus = "active" | "inactive";

export type ExternalFacilityKind =
  | "hospital"
  | "emergency_unit"
  | "primary_care"
  | "specialty_clinic"
  | "diagnostic_service"
  | "regulation_center"
  | "transport_service"
  | "other";

export type CommunicationMedium =
  | "phone"
  | "radio"
  | "email"
  | "messaging"
  | "information_system"
  | "regulation_platform"
  | "in_person"
  | "other";

export type ReferralDirection = "outbound" | "inbound";

export type ReferralFlowKind = "referral" | "transfer" | "return";

export type ExternalFacility = {
  code: string;
  displayName: string;
  facilityKind: ExternalFacilityKind;
  locality: string | null;
  status: ReferralItemStatus;
  managementRef: string | null;
};

export type CommunicationChannel = {
  code: string;
  displayName: string;
  medium: CommunicationMedium;
  description: string | null;
  status: ReferralItemStatus;
  managementRef: string | null;
};

// O fluxo carrega os NOMES da unidade externa e do canal ja resolvidos no
// servidor: a interface nunca precisa correlacionar identificadores.
export type ReferralPathway = {
  code: string;
  displayName: string;
  direction: ReferralDirection;
  flowKind: ReferralFlowKind;
  facilityDisplayName: string;
  channelDisplayName: string;
  status: ReferralItemStatus;
  managementRef: string | null;
};

export type ReferralNetwork = {
  facilities: ExternalFacility[];
  channels: CommunicationChannel[];
  pathways: ReferralPathway[];
};

export type ReferralNetworkResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      network: ReferralNetwork;
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

const OPAQUE_REF_PATTERN = /^[0-9a-f]{32}$/;

const statusSchema = z.enum(["active", "inactive"]);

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

// Schemas estritos das linhas lidas sob RLS. Os UUIDs (id, facility_id,
// channel_id) sao usados apenas para relacionar as linhas e nunca saem daqui.
const facilityRowSchema = z
  .object({
    id: z.uuid(),
    code: z.string().min(1),
    display_name: z.string().min(1),
    facility_kind: facilityKindSchema,
    locality: z.string().min(1).nullable(),
    status: statusSchema,
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
  })
  .strict();

const channelRowSchema = z
  .object({
    id: z.uuid(),
    code: z.string().min(1),
    display_name: z.string().min(1),
    medium: mediumSchema,
    description: z.string().min(1).nullable(),
    status: statusSchema,
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
  })
  .strict();

const pathwayRowSchema = z
  .object({
    facility_id: z.uuid(),
    channel_id: z.uuid(),
    code: z.string().min(1),
    display_name: z.string().min(1),
    direction: directionSchema,
    flow_kind: flowKindSchema,
    status: statusSchema,
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
  })
  .strict();

const facilitiesResponseSchema = z.array(facilityRowSchema);
const channelsResponseSchema = z.array(channelRowSchema);
const pathwaysResponseSchema = z.array(pathwayRowSchema);

export async function resolveActiveReferralNetwork(): Promise<ReferralNetworkResult> {
  const result = await resolveActiveHospitalCapabilities();

  // absent / invalid / error sao propagados sem tocar no banco.
  if (result.status !== "active") {
    return result;
  }

  // Sem a capacidade de leitura, denied com o mesmo contexto e sem consulta.
  if (!result.capabilities.canReadReferralNetwork) {
    return { status: "denied", context: result.context };
  }

  const canManage = result.capabilities.canManageReferralNetwork;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const facilitiesResult = await supabase
    .from("external_facilities")
    .select(
      "id, code, display_name, facility_kind, locality, status, management_ref",
    )
    .eq("hospital_id", hospitalId)
    .order("display_name", { ascending: true })
    .order("id", { ascending: true });

  if (facilitiesResult.error) {
    return { status: "error" };
  }

  const channelsResult = await supabase
    .from("communication_channels")
    .select("id, code, display_name, medium, description, status, management_ref")
    .eq("hospital_id", hospitalId)
    .order("display_name", { ascending: true })
    .order("id", { ascending: true });

  if (channelsResult.error) {
    return { status: "error" };
  }

  const pathwaysResult = await supabase
    .from("referral_pathways")
    .select(
      "facility_id, channel_id, code, display_name, direction, flow_kind, status, management_ref",
    )
    .eq("hospital_id", hospitalId)
    .order("display_name", { ascending: true })
    .order("id", { ascending: true });

  if (pathwaysResult.error) {
    return { status: "error" };
  }

  const parsedFacilities = facilitiesResponseSchema.safeParse(
    facilitiesResult.data,
  );
  const parsedChannels = channelsResponseSchema.safeParse(channelsResult.data);
  const parsedPathways = pathwaysResponseSchema.safeParse(pathwaysResult.data);

  if (
    !parsedFacilities.success ||
    !parsedChannels.success ||
    !parsedPathways.success
  ) {
    return { status: "error" };
  }

  // Referencias opacas sao expostas SOMENTE a quem gerencia; leitores recebem
  // null. A referencia nunca autoriza nada: as Server Actions revalidam tudo.
  const exposeRef = (ref: string): string | null => (canManage ? ref : null);

  const facilityNameById = new Map<string, string>(
    parsedFacilities.data.map((facility) => [facility.id, facility.display_name]),
  );
  const channelNameById = new Map<string, string>(
    parsedChannels.data.map((channel) => [channel.id, channel.display_name]),
  );

  const pathways: ReferralPathway[] = [];

  for (const pathway of parsedPathways.data) {
    const facilityDisplayName = facilityNameById.get(pathway.facility_id);
    const channelDisplayName = channelNameById.get(pathway.channel_id);

    // Fail-closed: um fluxo cujo vinculo nao esta visivel na mesma leitura sob
    // RLS indica estado incoerente; nao ha rede parcial.
    if (
      facilityDisplayName === undefined ||
      channelDisplayName === undefined
    ) {
      return { status: "error" };
    }

    pathways.push({
      code: pathway.code,
      displayName: pathway.display_name,
      direction: pathway.direction,
      flowKind: pathway.flow_kind,
      facilityDisplayName,
      channelDisplayName,
      status: pathway.status,
      managementRef: exposeRef(pathway.management_ref),
    });
  }

  const facilities: ExternalFacility[] = parsedFacilities.data.map(
    (facility) => ({
      code: facility.code,
      displayName: facility.display_name,
      facilityKind: facility.facility_kind,
      locality: facility.locality,
      status: facility.status,
      managementRef: exposeRef(facility.management_ref),
    }),
  );

  const channels: CommunicationChannel[] = parsedChannels.data.map(
    (channel) => ({
      code: channel.code,
      displayName: channel.display_name,
      medium: channel.medium,
      description: channel.description,
      status: channel.status,
      managementRef: exposeRef(channel.management_ref),
    }),
  );

  return {
    status: "allowed",
    // Devolve o mesmo ActiveContext ja revalidado sob RLS.
    context: result.context,
    canManage,
    network: { facilities, channels, pathways },
  };
}
