import { z } from "zod";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import type { ActiveContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";

// Sprint 08 - Resolver server-side de ocupacao, localizacao e movimentacao
//
// Responsabilidade:
// Resolver, para o hospital ATIVO do usuario autenticado, o mapa de ocupacao
// de leitos (unidade -> setor -> leito, LIVRE/OCUPADO), a localizacao atual e
// o historico de movimentacoes de um episodio, e a lista de leitos ativos
// disponiveis para atribuicao/transferencia. A autorizacao vem em duas
// camadas: o gate semantico canReadBedOccupancy/canManageBedOccupancy decide
// allowed/denied no servidor, e o RLS da Sprint 08 e a barreira final em
// cada consulta (SECURITY INVOKER por construcao).
//
// Principio central:
// leito cadastrado != leito ocupado; episodio != ocupacao; movimentacao !=
// evolucao clinica. "OCUPADO"/"LIVRE" e SEMPRE derivado da presenca/ausencia
// de uma linha ativa (ended_at is null) em bed_occupancies, nunca lido de
// hospital_beds.status (que continua significando apenas active/inactive).
//
// Origem unica do hospital:
// O hospital vem EXCLUSIVAMENTE de resolveActiveHospitalCapabilities().
// Nenhuma funcao aqui recebe hospitalId/organizationId por argumento, le
// cookie, navegador, URL, query string ou form data.
//
// Exposicao minima:
// O nome do paciente em um leito ocupado so aparece se a linha de
// hospital_patients tambem for visivel sob RLS (patients.read); se nao for,
// o LEFT JOIN simplesmente nao traz o nome e o leito aparece "OCUPADO" sem
// identificacao - nunca um erro que revele a distincao. management_ref de
// leito so e exposto a quem possui canManageBedOccupancy (necessario para
// montar os seletores de atribuicao/transferencia); leitores recebem null.

const OPAQUE_REF_PATTERN = /^[0-9a-f]{32}$/;

export type BedStatus = "LIVRE" | "OCUPADO";

export type OccupancyMapBed = {
  code: string;
  displayName: string;
  status: BedStatus;
  patientDisplayName: string | null;
  episodeRef: string | null;
  since: string | null;
};

export type OccupancyMapSector = {
  code: string;
  displayName: string;
  beds: OccupancyMapBed[];
};

export type OccupancyMapUnit = {
  code: string;
  displayName: string;
  sectors: OccupancyMapSector[];
};

export type OccupancyMapResult =
  | { status: "allowed"; context: ActiveContext; canManage: boolean; units: OccupancyMapUnit[] }
  | { status: "denied"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

const unitRowSchema = z
  .object({
    id: z.uuid(),
    code: z.string().min(1),
    display_name: z.string().min(1),
  })
  .strict();

const sectorRowSchema = z
  .object({
    id: z.uuid(),
    unit_id: z.uuid(),
    code: z.string().min(1),
    display_name: z.string().min(1),
  })
  .strict();

const activeBedRowSchema = z
  .object({
    id: z.uuid(),
    sector_id: z.uuid(),
    code: z.string().min(1),
    display_name: z.string().min(1),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
  })
  .strict();

const activeOccupancyRowSchema = z
  .object({
    bed_id: z.uuid(),
    episode_id: z.uuid(),
    started_at: z.string(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
  })
  .strict();

const episodePatientRowSchema = z
  .object({
    id: z.uuid(),
    patient_id: z.uuid(),
  })
  .strict();

const patientNameRowSchema = z
  .object({
    id: z.uuid(),
    full_name: z.string().min(1),
  })
  .strict();

export async function resolveHospitalOccupancyMap(): Promise<OccupancyMapResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadBedOccupancy) {
    return { status: "denied", context: result.context };
  }

  const canManage = result.capabilities.canManageBedOccupancy;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const [unitsQuery, sectorsQuery, bedsQuery, occupanciesQuery] = await Promise.all([
    supabase
      .from("hospital_units")
      .select("id, code, display_name")
      .eq("hospital_id", hospitalId)
      .eq("status", "active")
      .order("display_name", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("hospital_sectors")
      .select("id, unit_id, code, display_name")
      .eq("hospital_id", hospitalId)
      .eq("status", "active")
      .order("display_name", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("hospital_beds")
      .select("id, sector_id, code, display_name, management_ref")
      .eq("hospital_id", hospitalId)
      .eq("status", "active")
      .order("code", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("bed_occupancies")
      .select("bed_id, episode_id, started_at, management_ref")
      .eq("hospital_id", hospitalId)
      .is("ended_at", null),
  ]);

  if (
    unitsQuery.error ||
    sectorsQuery.error ||
    bedsQuery.error ||
    occupanciesQuery.error
  ) {
    return { status: "error" };
  }

  const parsedUnits = z.array(unitRowSchema).safeParse(unitsQuery.data);
  const parsedSectors = z.array(sectorRowSchema).safeParse(sectorsQuery.data);
  const parsedBeds = z.array(activeBedRowSchema).safeParse(bedsQuery.data);
  const parsedOccupancies = z
    .array(activeOccupancyRowSchema)
    .safeParse(occupanciesQuery.data);

  if (
    !parsedUnits.success ||
    !parsedSectors.success ||
    !parsedBeds.success ||
    !parsedOccupancies.success
  ) {
    return { status: "error" };
  }

  const occupancyByBedId = new Map(
    parsedOccupancies.data.map((row) => [row.bed_id, row]),
  );

  let patientNameByPatientId = new Map<string, string>();

  if (parsedOccupancies.data.length > 0) {
    const episodeIds = parsedOccupancies.data.map((row) => row.episode_id);

    const episodesQuery = await supabase
      .from("care_episodes")
      .select("id, patient_id")
      .eq("hospital_id", hospitalId)
      .in("id", episodeIds);

    if (episodesQuery.error) {
      return { status: "error" };
    }

    const parsedEpisodePatients = z
      .array(episodePatientRowSchema)
      .safeParse(episodesQuery.data);

    if (!parsedEpisodePatients.success) {
      return { status: "error" };
    }

    const patientIdByEpisodeId = new Map(
      parsedEpisodePatients.data.map((row) => [row.id, row.patient_id]),
    );

    const patientIds = [...new Set(parsedEpisodePatients.data.map((row) => row.patient_id))];

    if (patientIds.length > 0) {
      const patientsQuery = await supabase
        .from("hospital_patients")
        .select("id, full_name")
        .eq("hospital_id", hospitalId)
        .in("id", patientIds);

      if (patientsQuery.error) {
        return { status: "error" };
      }

      const parsedPatients = z.array(patientNameRowSchema).safeParse(patientsQuery.data);

      if (!parsedPatients.success) {
        return { status: "error" };
      }

      const nameByPatientId = new Map(
        parsedPatients.data.map((row) => [row.id, row.full_name]),
      );

      const byEpisode = new Map<string, string>();
      for (const [episodeId, patientId] of patientIdByEpisodeId) {
        const name = nameByPatientId.get(patientId);
        if (name) {
          byEpisode.set(episodeId, name);
        }
      }
      patientNameByPatientId = byEpisode;
    }
  }

  const exposeRef = (ref: string): string | null => (canManage ? ref : null);

  const bedsBySector = new Map<string, OccupancyMapBed[]>();
  for (const bed of parsedBeds.data) {
    const occupancy = occupancyByBedId.get(bed.id);
    const list = bedsBySector.get(bed.sector_id) ?? [];
    list.push({
      code: bed.code,
      displayName: bed.display_name,
      status: occupancy ? "OCUPADO" : "LIVRE",
      patientDisplayName: occupancy
        ? patientNameByPatientId.get(occupancy.episode_id) ?? null
        : null,
      episodeRef: occupancy ? exposeRef(occupancy.management_ref) : null,
      since: occupancy ? occupancy.started_at : null,
    });
    bedsBySector.set(bed.sector_id, list);
  }

  const sectorsByUnit = new Map<string, OccupancyMapSector[]>();
  for (const sector of parsedSectors.data) {
    const list = sectorsByUnit.get(sector.unit_id) ?? [];
    list.push({
      code: sector.code,
      displayName: sector.display_name,
      beds: bedsBySector.get(sector.id) ?? [],
    });
    sectorsByUnit.set(sector.unit_id, list);
  }

  const units: OccupancyMapUnit[] = parsedUnits.data.map((unit) => ({
    code: unit.code,
    displayName: unit.display_name,
    sectors: sectorsByUnit.get(unit.id) ?? [],
  }));

  return { status: "allowed", context: result.context, canManage, units };
}

// === Localizacao e historico de um episodio ===================================

export type BedLocation = {
  managementRef: string;
  bedCode: string;
  bedDisplayName: string;
  sectorDisplayName: string;
  unitDisplayName: string;
  startedAt: string;
  endedAt: string | null;
};

export type EpisodeOccupancyResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      current: BedLocation | null;
      history: BedLocation[];
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

const occupancyHistoryRowSchema = z
  .object({
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    started_at: z.string(),
    ended_at: z.string().nullable(),
    bed_id: z.uuid(),
  })
  .strict();

const bedDetailRowSchema = z
  .object({
    id: z.uuid(),
    code: z.string().min(1),
    display_name: z.string().min(1),
    sector_id: z.uuid(),
  })
  .strict();

async function resolveEpisodeInternalId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  episodeRef: string,
): Promise<string | null> {
  if (!OPAQUE_REF_PATTERN.test(episodeRef)) {
    return null;
  }

  const episodeQuery = await supabase
    .from("care_episodes")
    .select("id")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", episodeRef)
    .maybeSingle();

  if (episodeQuery.error || !episodeQuery.data) {
    return null;
  }

  return episodeQuery.data.id;
}

export async function resolveEpisodeOccupancy(
  episodeRef: string,
): Promise<EpisodeOccupancyResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadBedOccupancy) {
    return { status: "denied", context: result.context };
  }

  const canManage = result.capabilities.canManageBedOccupancy;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const episodeId = await resolveEpisodeInternalId(supabase, hospitalId, episodeRef);

  if (episodeId === null) {
    return { status: "episode_not_found", context: result.context };
  }

  const occupanciesQuery = await supabase
    .from("bed_occupancies")
    .select("management_ref, started_at, ended_at, bed_id")
    .eq("hospital_id", hospitalId)
    .eq("episode_id", episodeId)
    .order("started_at", { ascending: false })
    .order("id", { ascending: false });

  if (occupanciesQuery.error) {
    return { status: "error" };
  }

  const parsedOccupancies = z
    .array(occupancyHistoryRowSchema)
    .safeParse(occupanciesQuery.data);

  if (!parsedOccupancies.success) {
    return { status: "error" };
  }

  if (parsedOccupancies.data.length === 0) {
    return { status: "allowed", context: result.context, canManage, current: null, history: [] };
  }

  const bedIds = [...new Set(parsedOccupancies.data.map((row) => row.bed_id))];

  const bedsQuery = await supabase
    .from("hospital_beds")
    .select("id, code, display_name, sector_id")
    .eq("hospital_id", hospitalId)
    .in("id", bedIds);

  if (bedsQuery.error) {
    return { status: "error" };
  }

  const parsedBeds = z.array(bedDetailRowSchema).safeParse(bedsQuery.data);

  if (!parsedBeds.success) {
    return { status: "error" };
  }

  const sectorIds = [...new Set(parsedBeds.data.map((row) => row.sector_id))];

  const sectorsQuery = await supabase
    .from("hospital_sectors")
    .select("id, unit_id, display_name")
    .eq("hospital_id", hospitalId)
    .in("id", sectorIds);

  if (sectorsQuery.error) {
    return { status: "error" };
  }

  const parsedSectors = z
    .array(
      z
        .object({
          id: z.uuid(),
          unit_id: z.uuid(),
          display_name: z.string().min(1),
        })
        .strict(),
    )
    .safeParse(sectorsQuery.data);

  if (!parsedSectors.success) {
    return { status: "error" };
  }

  const unitIds = [...new Set(parsedSectors.data.map((row) => row.unit_id))];

  const unitsQuery = await supabase
    .from("hospital_units")
    .select("id, display_name")
    .eq("hospital_id", hospitalId)
    .in("id", unitIds);

  if (unitsQuery.error) {
    return { status: "error" };
  }

  const parsedUnits = z
    .array(z.object({ id: z.uuid(), display_name: z.string().min(1) }).strict())
    .safeParse(unitsQuery.data);

  if (!parsedUnits.success) {
    return { status: "error" };
  }

  const unitNameById = new Map(parsedUnits.data.map((row) => [row.id, row.display_name]));
  const sectorById = new Map(parsedSectors.data.map((row) => [row.id, row]));
  const bedById = new Map(parsedBeds.data.map((row) => [row.id, row]));

  const history: BedLocation[] = parsedOccupancies.data.map((row) => {
    const bed = bedById.get(row.bed_id);
    const sector = bed ? sectorById.get(bed.sector_id) : undefined;
    const unitDisplayName = sector ? unitNameById.get(sector.unit_id) ?? "" : "";

    return {
      managementRef: row.management_ref,
      bedCode: bed?.code ?? "",
      bedDisplayName: bed?.display_name ?? "",
      sectorDisplayName: sector?.display_name ?? "",
      unitDisplayName,
      startedAt: row.started_at,
      endedAt: row.ended_at,
    };
  });

  const current = history.find((entry) => entry.endedAt === null) ?? null;

  return { status: "allowed", context: result.context, canManage, current, history };
}

// === Leitos ativos disponiveis para atribuicao/transferencia ==================

export type AvailableBed = {
  managementRef: string;
  code: string;
  displayName: string;
  sectorDisplayName: string;
  unitDisplayName: string;
};

export type AvailableBedsResult =
  | { status: "allowed"; context: ActiveContext; beds: AvailableBed[] }
  | { status: "denied"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveHospitalAvailableBeds(): Promise<AvailableBedsResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canManageBedOccupancy) {
    return { status: "denied", context: result.context };
  }

  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const [bedsQuery, occupanciesQuery, sectorsQuery, unitsQuery] = await Promise.all([
    supabase
      .from("hospital_beds")
      .select("id, sector_id, code, display_name, management_ref")
      .eq("hospital_id", hospitalId)
      .eq("status", "active")
      .order("code", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("bed_occupancies")
      .select("bed_id")
      .eq("hospital_id", hospitalId)
      .is("ended_at", null),
    supabase
      .from("hospital_sectors")
      .select("id, unit_id, display_name")
      .eq("hospital_id", hospitalId)
      .eq("status", "active"),
    supabase
      .from("hospital_units")
      .select("id, display_name")
      .eq("hospital_id", hospitalId)
      .eq("status", "active"),
  ]);

  if (
    bedsQuery.error ||
    occupanciesQuery.error ||
    sectorsQuery.error ||
    unitsQuery.error
  ) {
    return { status: "error" };
  }

  const parsedBeds = z.array(activeBedRowSchema).safeParse(bedsQuery.data);
  const parsedOccupancies = z
    .array(z.object({ bed_id: z.uuid() }).strict())
    .safeParse(occupanciesQuery.data);
  const parsedSectors = z
    .array(z.object({ id: z.uuid(), unit_id: z.uuid(), display_name: z.string().min(1) }).strict())
    .safeParse(sectorsQuery.data);
  const parsedUnits = z
    .array(z.object({ id: z.uuid(), display_name: z.string().min(1) }).strict())
    .safeParse(unitsQuery.data);

  if (
    !parsedBeds.success ||
    !parsedOccupancies.success ||
    !parsedSectors.success ||
    !parsedUnits.success
  ) {
    return { status: "error" };
  }

  const occupiedBedIds = new Set(parsedOccupancies.data.map((row) => row.bed_id));
  const unitNameById = new Map(parsedUnits.data.map((row) => [row.id, row.display_name]));
  const sectorById = new Map(parsedSectors.data.map((row) => [row.id, row]));

  const beds: AvailableBed[] = parsedBeds.data
    .filter((bed) => !occupiedBedIds.has(bed.id))
    .map((bed) => {
      const sector = sectorById.get(bed.sector_id);
      return {
        managementRef: bed.management_ref,
        code: bed.code,
        displayName: bed.display_name,
        sectorDisplayName: sector?.display_name ?? "",
        unitDisplayName: sector ? unitNameById.get(sector.unit_id) ?? "" : "",
      };
    });

  return { status: "allowed", context: result.context, beds };
}
