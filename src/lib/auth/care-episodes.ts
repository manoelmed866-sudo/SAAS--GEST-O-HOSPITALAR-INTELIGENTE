import { z } from "zod";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import type { ActiveContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";

// Sprint 07 - Resolver server-side dos episodios assistenciais de um paciente
//
// Responsabilidade:
// Resolver, para o hospital ATIVO do usuario autenticado, os episodios
// assistenciais de um paciente identificado por referencia opaca (uma
// passagem do paciente pelo hospital: aberto ou fechado). A autorizacao vem
// em duas camadas: o gate semantico canReadCareEpisodes decide
// allowed/denied no servidor, e o RLS da Sprint 07 e a barreira final em
// cada consulta.
//
// Fronteira da sprint:
// Episodio != evolucao. Episodio fechado NAO equivale a alta clinica
// estruturada. Nenhum sector_id/bed_id, diagnostico, CID, triagem,
// prescricao, exame ou sinal vital estruturado.
//
// Origem unica do hospital:
// O hospital vem EXCLUSIVAMENTE de resolveActiveHospitalCapabilities().
// Nenhuma funcao aqui recebe hospitalId/organizationId por argumento, le
// cookie, navegador, URL, query string ou form data.
//
// patientRef -> id interno: a resolucao do paciente por referencia opaca
// roda sob o MESMO RLS de patients.read; se a permissao de leitura de
// pacientes nao existir, a linha e invisivel e o resultado e "patient not
// found", nunca um erro que revele a distincao.

const OPAQUE_REF_PATTERN = /^[0-9a-f]{32}$/;

export type EpisodeStatus = "open" | "closed";

export type EpisodeSummary = {
  managementRef: string;
  status: EpisodeStatus;
  openedAt: string;
  closedAt: string | null;
  finalizedNoteCount: number;
  draftNoteCount: number;
};

export type PatientEpisodesResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      patientId: string;
      episodes: EpisodeSummary[];
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "patient_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

const episodeRowSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(["open", "closed"]),
    opened_at: z.string(),
    closed_at: z.string().nullable(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
  })
  .strict();

const episodesResponseSchema = z.array(episodeRowSchema);

const noteCountRowSchema = z
  .object({
    episode_id: z.uuid(),
    status: z.enum(["draft", "finalized"]),
  })
  .strict();

const noteCountsResponseSchema = z.array(noteCountRowSchema);

// Resolve o id interno do paciente a partir da referencia opaca, sob RLS.
// Nunca exposto ao chamador: usado apenas para filtrar as consultas
// seguintes desta mesma requisicao.
async function resolvePatientInternalId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hospitalId: string,
  patientRef: string,
): Promise<string | null> {
  if (!OPAQUE_REF_PATTERN.test(patientRef)) {
    return null;
  }

  const patientQuery = await supabase
    .from("hospital_patients")
    .select("id")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", patientRef)
    .maybeSingle();

  if (patientQuery.error || !patientQuery.data) {
    return null;
  }

  return patientQuery.data.id;
}

export async function resolvePatientEpisodes(
  patientRef: string,
): Promise<PatientEpisodesResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadCareEpisodes) {
    return { status: "denied", context: result.context };
  }

  const canManage = result.capabilities.canManageCareEpisodes;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const patientId = await resolvePatientInternalId(supabase, hospitalId, patientRef);

  if (patientId === null) {
    return { status: "patient_not_found", context: result.context };
  }

  const episodesQuery = await supabase
    .from("care_episodes")
    .select("id, status, opened_at, closed_at, management_ref")
    .eq("hospital_id", hospitalId)
    .eq("patient_id", patientId)
    .order("opened_at", { ascending: false })
    .order("id", { ascending: false });

  if (episodesQuery.error) {
    return { status: "error" };
  }

  const parsedEpisodes = episodesResponseSchema.safeParse(episodesQuery.data);

  if (!parsedEpisodes.success) {
    return { status: "error" };
  }

  const noteCountsByEpisodeId = new Map<string, { finalized: number; draft: number }>();

  // Contagem de evolucoes por episodio so e possivel quando o usuario tambem
  // enxerga evolucoes; sem clinical_notes.read, as contagens ficam em zero
  // (a RLS ja devolveria lista vazia, entao o resultado e o mesmo).
  if (result.capabilities.canReadClinicalNotes && parsedEpisodes.data.length > 0) {
    const episodeIds = parsedEpisodes.data.map((episode) => episode.id);

    const notesQuery = await supabase
      .from("clinical_notes")
      .select("episode_id, status")
      .eq("hospital_id", hospitalId)
      .in("episode_id", episodeIds);

    if (notesQuery.error) {
      return { status: "error" };
    }

    const parsedNotes = noteCountsResponseSchema.safeParse(notesQuery.data);

    if (!parsedNotes.success) {
      return { status: "error" };
    }

    for (const note of parsedNotes.data) {
      const existing = noteCountsByEpisodeId.get(note.episode_id) ?? {
        finalized: 0,
        draft: 0,
      };

      if (note.status === "finalized") {
        existing.finalized += 1;
      } else {
        existing.draft += 1;
      }

      noteCountsByEpisodeId.set(note.episode_id, existing);
    }
  }

  const episodes: EpisodeSummary[] = parsedEpisodes.data.map((episode) => {
    const counts = noteCountsByEpisodeId.get(episode.id) ?? { finalized: 0, draft: 0 };

    return {
      managementRef: episode.management_ref,
      status: episode.status,
      openedAt: episode.opened_at,
      closedAt: episode.closed_at,
      finalizedNoteCount: counts.finalized,
      draftNoteCount: counts.draft,
    };
  });

  return {
    status: "allowed",
    context: result.context,
    canManage,
    patientId: patientRef,
    episodes,
  };
}
