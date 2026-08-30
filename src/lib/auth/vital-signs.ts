import { z } from "zod";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import type { ActiveContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";

// Sprint 10 - Resolver server-side de sinais vitais e monitorizacao clinica
//
// Responsabilidade:
// Resolver, para o hospital ATIVO do usuario autenticado, o ultimo conjunto
// de sinais vitais registrado, o historico cronologico completo, um registro
// especifico (para preparar uma correcao) e a serie de valores para
// tendencias - todos DERIVADOS exclusivamente de public.vital_sign_records
// (append-only). Nenhuma interpretacao clinica: nenhuma faixa de
// normalidade, nenhum alerta, nenhum calculo persistido.
//
// Principio central:
// sinal vital != interpretacao clinica; registro != alerta. recorded_at
// (instante CLINICO da afericao, pode ser retrospectivo) e sempre distinto de
// created_at (instante de GRAVACAO no sistema). Uma correcao e SEMPRE um novo
// registro (corrects_record_id) - o original nunca e alterado ou ocultado.
//
// AUDIT HISTORY != SERIE CLINICA EFETIVA (hardening pre-merge da Sprint 10):
// todo registro (original ou correcao) permanece preservado e consultavel
// (auditHistory / "history"). Porem um registro cuja id aparece como
// corrects_record_id de OUTRO registro foi substituido: deixou de ser fonte
// do valor clinico vigente. A serie efetiva (latest / tendencias / resumo)
// e derivada considerando SOMENTE registros que nao foram posteriormente
// corrigidos - nunca representando a correcao como uma mudanca fisiologica
// nova, e nunca deixando um valor superseded alimentar grafico ou resumo.
//
// Origem unica do hospital:
// O hospital vem EXCLUSIVAMENTE de resolveActiveHospitalCapabilities().
// Nenhuma funcao aqui recebe hospitalId/organizationId por argumento, le
// cookie, navegador, URL, query string ou form data.
//
// Autoria exibida:
// O nome de quem registrou (recorded_by) e lido de public.profiles, cuja RLS
// ja permite a qualquer usuario com hospital_memberships.read visualizar
// colegas do mesmo hospital (mecanismo pre-existente da Sprint 04, reutilizado
// aqui sem nenhuma funcao SECURITY DEFINER nova).

const OPAQUE_REF_PATTERN = /^[0-9a-f]{32}$/;

export type VitalSignRecord = {
  managementRef: string;
  recordedAt: string;
  createdAt: string;
  systolicBp: number | null;
  diastolicBp: number | null;
  meanArterialPressure: number | null;
  heartRate: number | null;
  respiratoryRate: number | null;
  oxygenSaturation: number | null;
  temperature: number | null;
  capillaryGlucose: number | null;
  painScore: number | null;
  glasgowTotal: number | null;
  recordedByDisplayName: string | null;
  correctsRecordRef: string | null;
  correctsRecordRecordedAt: string | null;
  isCorrected: boolean;
};

const vitalSignRowSchema = z
  .object({
    id: z.uuid(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    recorded_at: z.string(),
    created_at: z.string(),
    systolic_bp_mm_hg: z.number().nullable(),
    diastolic_bp_mm_hg: z.number().nullable(),
    mean_arterial_pressure_mm_hg: z.number().nullable(),
    heart_rate_bpm: z.number().nullable(),
    respiratory_rate_rpm: z.number().nullable(),
    oxygen_saturation_percent: z.number().nullable(),
    temperature_celsius: z.number().nullable(),
    capillary_glucose_mg_dl: z.number().nullable(),
    pain_score: z.number().nullable(),
    glasgow_total: z.number().nullable(),
    corrects_record_id: z.uuid().nullable(),
    recorded_by: z.uuid().nullable(),
  })
  .strict();

type VitalSignRow = z.infer<typeof vitalSignRowSchema>;

const profileRowSchema = z
  .object({
    id: z.uuid(),
    display_name: z.string(),
  })
  .strict();

async function loadRecorderNames(
  supabase: Awaited<ReturnType<typeof createClient>>,
  recorderIds: string[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(recorderIds));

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

// Carrega, em ordem CRONOLOGICA (mais antigo primeiro), todos os registros de
// um episodio, ja enriquecidos com nome do autor e com o vinculo de
// correcao/corrigido resolvido a partir do proprio lote (sem consulta extra
// por linha).
async function loadEpisodeVitalSignRecords(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  episodeId: string,
): Promise<VitalSignRecord[] | null> {
  const recordsQuery = await supabase
    .from("vital_sign_records")
    .select(
      "id, management_ref, recorded_at, created_at, systolic_bp_mm_hg, diastolic_bp_mm_hg, mean_arterial_pressure_mm_hg, heart_rate_bpm, respiratory_rate_rpm, oxygen_saturation_percent, temperature_celsius, capillary_glucose_mg_dl, pain_score, glasgow_total, corrects_record_id, recorded_by",
    )
    .eq("hospital_id", hospitalId)
    .eq("episode_id", episodeId)
    .order("recorded_at", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (recordsQuery.error) {
    return null;
  }

  const parsedRows = z.array(vitalSignRowSchema).safeParse(recordsQuery.data);

  if (!parsedRows.success) {
    return null;
  }

  const rows = parsedRows.data;

  const rowById = new Map(rows.map((row) => [row.id, row]));
  const correctedIds = new Set(
    rows
      .map((row) => row.corrects_record_id)
      .filter((id): id is string => id !== null),
  );

  const recorderNames = await loadRecorderNames(
    supabase,
    rows.map((row) => row.recorded_by).filter((id): id is string => id !== null),
  );

  const toRecord = (row: VitalSignRow): VitalSignRecord => {
    const correctedRow = row.corrects_record_id !== null ? rowById.get(row.corrects_record_id) : undefined;

    return {
      managementRef: row.management_ref,
      recordedAt: row.recorded_at,
      createdAt: row.created_at,
      systolicBp: row.systolic_bp_mm_hg,
      diastolicBp: row.diastolic_bp_mm_hg,
      meanArterialPressure: row.mean_arterial_pressure_mm_hg,
      heartRate: row.heart_rate_bpm,
      respiratoryRate: row.respiratory_rate_rpm,
      oxygenSaturation: row.oxygen_saturation_percent,
      temperature: row.temperature_celsius,
      capillaryGlucose: row.capillary_glucose_mg_dl,
      painScore: row.pain_score,
      glasgowTotal: row.glasgow_total,
      recordedByDisplayName: row.recorded_by !== null ? (recorderNames.get(row.recorded_by) ?? null) : null,
      correctsRecordRef: correctedRow?.management_ref ?? null,
      correctsRecordRecordedAt: correctedRow?.recorded_at ?? null,
      isCorrected: correctedIds.has(row.id),
    };
  };

  return rows.map(toRecord);
}

// Serie clinica EFETIVA: exclui todo registro que ja foi substituido por uma
// correcao posterior (isCorrected === true). Preserva a ordem cronologica de
// entrada (ascendente por recorded_at/created_at/id). Nunca usada para
// auditoria - somente para "ultimo valor vigente" e para as tendencias, que
// nao podem representar um valor superseded como ponto fisiologico real.
function deriveEffectiveChronological(chronological: VitalSignRecord[]): VitalSignRecord[] {
  return chronological.filter((record) => !record.isCorrected);
}

// === Ultimo conjunto e historico completo de um episodio ======================

export type EpisodeVitalSignsResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      episodeStatus: "open" | "closed";
      // "Ultimo conjunto vigente": SEMPRE derivado de effectiveHistory, nunca
      // de history (audit).
      latest: VitalSignRecord | null;
      // Historico de AUDITORIA completo (originais + correcoes + registros
      // posteriormente corrigidos), mais recente primeiro. Nunca usado para
      // calcular "latest", resumo ou tendencias.
      history: VitalSignRecord[];
      // Serie clinica EFETIVA (registros nao substituidos por correcao
      // posterior), mais recente primeiro.
      effectiveHistory: VitalSignRecord[];
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveEpisodeVitalSigns(episodeRef: string): Promise<EpisodeVitalSignsResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadVitalSigns) {
    return { status: "denied", context: result.context };
  }

  const canManage = result.capabilities.canManageVitalSigns;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const episode = await resolveEpisodeInternal(supabase, hospitalId, episodeRef);

  if (episode === null) {
    return { status: "episode_not_found", context: result.context };
  }

  const chronological = await loadEpisodeVitalSignRecords(supabase, hospitalId, episode.id);

  if (chronological === null) {
    return { status: "error" };
  }

  const history = [...chronological].reverse();
  const effectiveHistory = [...deriveEffectiveChronological(chronological)].reverse();
  const latest = effectiveHistory[0] ?? null;

  return {
    status: "allowed",
    context: result.context,
    canManage,
    episodeStatus: episode.status,
    latest,
    history,
    effectiveHistory,
  };
}

// === Apenas o ultimo conjunto (usado pelo Resumo clinico) =====================

export type LatestVitalSignsResult =
  | { status: "allowed"; context: ActiveContext; latest: VitalSignRecord | null }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveLatestVitalSigns(episodeRef: string): Promise<LatestVitalSignsResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadVitalSigns) {
    return { status: "denied", context: result.context };
  }

  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const episode = await resolveEpisodeInternal(supabase, hospitalId, episodeRef);

  if (episode === null) {
    return { status: "episode_not_found", context: result.context };
  }

  const chronological = await loadEpisodeVitalSignRecords(supabase, hospitalId, episode.id);

  if (chronological === null) {
    return { status: "error" };
  }

  // "Ultimo sinal vital" (usado pelo Resumo clinico) e SEMPRE o mais recente
  // da serie EFETIVA: se o ultimo registro original foi corrigido, mostra a
  // correcao vigente, nunca o valor superseded.
  const effective = deriveEffectiveChronological(chronological);
  const latest = effective[effective.length - 1] ?? null;

  return { status: "allowed", context: result.context, latest };
}

// === Um registro especifico (para preparar uma correcao) ======================

export type VitalSignRecordDetailResult =
  | { status: "allowed"; context: ActiveContext; canManage: boolean; episodeRef: string; record: VitalSignRecord }
  | { status: "denied"; context: ActiveContext }
  | { status: "not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveVitalSignRecord(recordRef: string): Promise<VitalSignRecordDetailResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadVitalSigns) {
    return { status: "denied", context: result.context };
  }

  if (!OPAQUE_REF_PATTERN.test(recordRef)) {
    return { status: "not_found", context: result.context };
  }

  const canManage = result.capabilities.canManageVitalSigns;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const recordQuery = await supabase
    .from("vital_sign_records")
    .select("episode_id, management_ref")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", recordRef)
    .maybeSingle();

  if (recordQuery.error) {
    return { status: "error" };
  }

  if (!recordQuery.data) {
    return { status: "not_found", context: result.context };
  }

  const episodeQuery = await supabase
    .from("care_episodes")
    .select("management_ref")
    .eq("hospital_id", hospitalId)
    .eq("id", recordQuery.data.episode_id)
    .maybeSingle();

  if (episodeQuery.error || !episodeQuery.data) {
    return { status: "error" };
  }

  const chronological = await loadEpisodeVitalSignRecords(supabase, hospitalId, recordQuery.data.episode_id);

  if (chronological === null) {
    return { status: "error" };
  }

  const record = chronological.find((entry) => entry.managementRef === recordRef);

  if (record === undefined) {
    return { status: "not_found", context: result.context };
  }

  return { status: "allowed", context: result.context, canManage, episodeRef: episodeQuery.data.management_ref, record };
}

// === Tendencias (serie cronologica de valores, sem interpretacao) =============

export type VitalSignTrendPoint = {
  recordedAt: string;
  systolicBp: number | null;
  diastolicBp: number | null;
  heartRate: number | null;
  respiratoryRate: number | null;
  oxygenSaturation: number | null;
  temperature: number | null;
  capillaryGlucose: number | null;
};

export type VitalSignTrendsResult =
  | { status: "allowed"; context: ActiveContext; points: VitalSignTrendPoint[] }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export async function resolveVitalSignTrends(episodeRef: string): Promise<VitalSignTrendsResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadVitalSigns) {
    return { status: "denied", context: result.context };
  }

  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const episode = await resolveEpisodeInternal(supabase, hospitalId, episodeRef);

  if (episode === null) {
    return { status: "episode_not_found", context: result.context };
  }

  const chronological = await loadEpisodeVitalSignRecords(supabase, hospitalId, episode.id);

  if (chronological === null) {
    return { status: "error" };
  }

  // Tendencias representam a serie clinica EFETIVA: um registro posteriormente
  // corrigido nunca forma um ponto fisiologico do grafico (evita representar
  // a correcao como se fosse uma variacao real do paciente).
  const effective = deriveEffectiveChronological(chronological);

  const points: VitalSignTrendPoint[] = effective.map((record) => ({
    recordedAt: record.recordedAt,
    systolicBp: record.systolicBp,
    diastolicBp: record.diastolicBp,
    heartRate: record.heartRate,
    respiratoryRate: record.respiratoryRate,
    oxygenSaturation: record.oxygenSaturation,
    temperature: record.temperature,
    capillaryGlucose: record.capillaryGlucose,
  }));

  return { status: "allowed", context: result.context, points };
}
