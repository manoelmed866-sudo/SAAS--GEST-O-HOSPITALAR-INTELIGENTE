import { z } from "zod";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import type { ActiveContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";

// Sprint 07 - Resolver server-side do cadastro minimo de pacientes
//
// Responsabilidade:
// Resolver, para o hospital ATIVO do usuario autenticado, a lista de
// pacientes cadastrados (busca por nome/prontuario local incluida) e o
// cadastro de um paciente especifico identificado por referencia opaca. A
// autorizacao vem em duas camadas: o gate semantico canReadPatients decide
// allowed/denied no servidor, e o RLS da Sprint 07 e a barreira final em cada
// consulta (SECURITY INVOKER por construcao: leituras diretas sob o cliente
// autenticado, sem service role).
//
// Fronteira da sprint:
// Cadastro MINIMO. Nenhum CPF, CNS, RG, telefone, endereco, e-mail pessoal,
// convenio, nome da mae, documento nacional ou fotografia. Nenhuma
// deduplicacao nacional/inter-hospitalar.
//
// Origem unica do hospital:
// O hospital vem EXCLUSIVAMENTE de resolveActiveHospitalCapabilities(), que
// ja revalida o contexto sob RLS. Nenhuma funcao aqui recebe hospitalId ou
// organizationId por argumento, le cookie, navegador, URL, query string ou
// form data, redireciona ou chama notFound.
//
// Exposicao da referencia opaca:
// Diferente da rede de referencia (Sprint 06), a referencia opaca do paciente
// e exposta a QUALQUER leitor autorizado (nao apenas a quem gerencia): ela e
// o identificador estavel usado para navegar ate a pagina do paciente, uma
// necessidade de LEITURA (auditor tambem precisa abrir a pagina do
// paciente), nao apenas de mutacao. A referencia nunca concede autorizacao
// por si so: toda consulta downstream permanece sob RLS.
//
// Fail-closed:
// Erro de qualquer consulta ou linha malformada resulta em status "error".
// Lista vazia e um resultado valido ("allowed" com lista vazia).

const OPAQUE_REF_PATTERN = /^[0-9a-f]{32}$/;

export type PatientSummary = {
  managementRef: string;
  fullName: string;
  preferredName: string | null;
  birthDate: string | null;
  localRecordNumber: string | null;
  episodeCount: number;
  lastEpisodeOpenedAt: string | null;
};

export type PatientListResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      patients: PatientSummary[];
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export type PatientDetail = {
  managementRef: string;
  fullName: string;
  preferredName: string | null;
  birthDate: string | null;
  localRecordNumber: string | null;
};

export type PatientDetailResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      patient: PatientDetail;
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

const patientRowSchema = z
  .object({
    id: z.uuid(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    full_name: z.string().min(1),
    preferred_name: z.string().min(1).nullable(),
    birth_date: z.string().nullable(),
    local_record_number: z.string().min(1).nullable(),
  })
  .strict();

const patientsResponseSchema = z.array(patientRowSchema);

const episodeRowForPatientSchema = z
  .object({
    patient_id: z.uuid(),
    opened_at: z.string(),
  })
  .strict();

const episodesForPatientResponseSchema = z.array(episodeRowForPatientSchema);

// Consulta ilimitada e depois filtrada em memoria: o volume por hospital e
// pequeno nesta sprint e evita construir strings de filtro OR a partir de
// texto do usuario (PostgREST .or() interpreta virgula/parenteses como
// sintaxe de filtro).
const MAX_PATIENTS_PER_QUERY = 500;

function matchesSearch(patient: { fullName: string; localRecordNumber: string | null }, search: string): boolean {
  const needle = search.trim().toLowerCase();

  if (needle.length === 0) {
    return true;
  }

  if (patient.fullName.toLowerCase().includes(needle)) {
    return true;
  }

  return patient.localRecordNumber !== null && patient.localRecordNumber.toLowerCase().includes(needle);
}

export async function resolveActivePatients(search?: string): Promise<PatientListResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadPatients) {
    return { status: "denied", context: result.context };
  }

  const canManage = result.capabilities.canManagePatients;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const patientsQuery = await supabase
    .from("hospital_patients")
    .select("id, management_ref, full_name, preferred_name, birth_date, local_record_number")
    .eq("hospital_id", hospitalId)
    .order("full_name", { ascending: true })
    .order("id", { ascending: true })
    .limit(MAX_PATIENTS_PER_QUERY);

  if (patientsQuery.error) {
    return { status: "error" };
  }

  const parsedPatients = patientsResponseSchema.safeParse(patientsQuery.data);

  if (!parsedPatients.success) {
    return { status: "error" };
  }

  const episodesQuery = await supabase
    .from("care_episodes")
    .select("patient_id, opened_at")
    .eq("hospital_id", hospitalId);

  if (episodesQuery.error) {
    return { status: "error" };
  }

  const parsedEpisodes = episodesForPatientResponseSchema.safeParse(episodesQuery.data);

  if (!parsedEpisodes.success) {
    return { status: "error" };
  }

  const episodeStatsByPatientId = new Map<string, { count: number; lastOpenedAt: string }>();

  for (const episode of parsedEpisodes.data) {
    const existing = episodeStatsByPatientId.get(episode.patient_id);

    if (!existing) {
      episodeStatsByPatientId.set(episode.patient_id, {
        count: 1,
        lastOpenedAt: episode.opened_at,
      });
      continue;
    }

    existing.count += 1;

    if (episode.opened_at > existing.lastOpenedAt) {
      existing.lastOpenedAt = episode.opened_at;
    }
  }

  const patients: PatientSummary[] = parsedPatients.data
    .map((patient) => {
      const stats = episodeStatsByPatientId.get(patient.id);

      return {
        managementRef: patient.management_ref,
        fullName: patient.full_name,
        preferredName: patient.preferred_name,
        birthDate: patient.birth_date,
        localRecordNumber: patient.local_record_number,
        episodeCount: stats?.count ?? 0,
        lastEpisodeOpenedAt: stats?.lastOpenedAt ?? null,
      };
    })
    .filter((patient) => (search === undefined ? true : matchesSearch(patient, search)));

  return {
    status: "allowed",
    context: result.context,
    canManage,
    patients,
  };
}

export async function resolveActivePatientDetail(
  patientRef: string,
): Promise<PatientDetailResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadPatients) {
    return { status: "denied", context: result.context };
  }

  if (!OPAQUE_REF_PATTERN.test(patientRef)) {
    return { status: "not_found", context: result.context };
  }

  const canManage = result.capabilities.canManagePatients;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const patientQuery = await supabase
    .from("hospital_patients")
    .select("id, management_ref, full_name, preferred_name, birth_date, local_record_number")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", patientRef)
    .maybeSingle();

  if (patientQuery.error) {
    return { status: "error" };
  }

  if (!patientQuery.data) {
    return { status: "not_found", context: result.context };
  }

  const parsedPatient = patientRowSchema.safeParse(patientQuery.data);

  if (!parsedPatient.success) {
    return { status: "error" };
  }

  return {
    status: "allowed",
    context: result.context,
    canManage,
    patient: {
      managementRef: parsedPatient.data.management_ref,
      fullName: parsedPatient.data.full_name,
      preferredName: parsedPatient.data.preferred_name,
      birthDate: parsedPatient.data.birth_date,
      localRecordNumber: parsedPatient.data.local_record_number,
    },
  };
}
