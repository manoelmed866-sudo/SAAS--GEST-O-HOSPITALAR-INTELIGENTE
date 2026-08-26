import { z } from "zod";
import { resolveActiveHospitalCapabilities } from "@/lib/auth/capabilities";
import type { ActiveContext } from "@/lib/auth/context";
import { createClient } from "@/lib/supabase/server";

// Sprint 07 - Resolver server-side das evolucoes clinicas de um episodio
//
// Responsabilidade:
// Resolver, para o hospital ATIVO do usuario autenticado, as evolucoes
// clinicas de um episodio (identificado por referencia opaca), o detalhe de
// uma evolucao especifica com seus adendos, e o resumo clinico DERIVADO do
// episodio mais recente de um paciente. Nenhuma interpretacao semantica do
// texto: o resumo apenas agrega e aponta para os proprios registros ja
// existentes (nenhuma IA).
//
// Fronteira da sprint:
// discipline classifica o registro nesta sprint; NAO representa ainda
// validacao formal de conselho profissional ou credencial clinica do
// usuario. Evolucao != resumo clinico: o resumo nunca duplica ou reescreve
// texto de evolucao.
//
// Origem unica do hospital:
// O hospital vem EXCLUSIVAMENTE de resolveActiveHospitalCapabilities().
//
// Autoria exibida:
// O nome do autor (created_by/finalized_by) e lido de public.profiles, cuja
// RLS ja permite a qualquer usuario com hospital_memberships.read visualizar
// colegas do mesmo hospital (mecanismo pre-existente da Sprint 04, reutilizado
// aqui sem nenhuma funcao SECURITY DEFINER nova).

const OPAQUE_REF_PATTERN = /^[0-9a-f]{32}$/;

export type NoteDiscipline =
  | "medicine"
  | "nursing"
  | "physiotherapy"
  | "nutrition"
  | "psychology"
  | "pharmacy"
  | "social_work"
  | "speech_therapy"
  | "occupational_therapy"
  | "other";

export type NoteKind =
  | "daily_progress"
  | "admission_note"
  | "reassessment"
  | "interconsultation"
  | "general_note";

export type NoteFormat = "free_text" | "soap";
export type NoteStatus = "draft" | "finalized";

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
const noteStatusSchema = z.enum(["draft", "finalized"]);

export type ClinicalNoteListItem = {
  managementRef: string;
  discipline: NoteDiscipline;
  noteKind: NoteKind;
  format: NoteFormat;
  status: NoteStatus;
  createdAt: string;
  authorDisplayName: string | null;
  finalizedAt: string | null;
  preview: string | null;
};

export type EpisodeClinicalNotesResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      episodeStatus: "open" | "closed";
      notes: ClinicalNoteListItem[];
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "episode_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export type ClinicalNoteAddendumItem = {
  managementRef: string;
  content: string;
  createdAt: string;
  authorDisplayName: string | null;
};

export type ClinicalNoteDetail = {
  managementRef: string;
  discipline: NoteDiscipline;
  noteKind: NoteKind;
  format: NoteFormat;
  status: NoteStatus;
  content: string | null;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
  createdAt: string;
  authorDisplayName: string | null;
  finalizedAt: string | null;
  finalizedByDisplayName: string | null;
  addenda: ClinicalNoteAddendumItem[];
};

export type ClinicalNoteDetailResult =
  | {
      status: "allowed";
      context: ActiveContext;
      canManage: boolean;
      note: ClinicalNoteDetail;
    }
  | { status: "denied"; context: ActiveContext }
  | { status: "not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

export type ClinicalSummaryEpisode = {
  status: "open" | "closed";
  openedAt: string;
  closedAt: string | null;
};

export type ClinicalSummaryLastNote = {
  managementRef: string;
  createdAt: string;
  authorDisplayName: string | null;
  noteKind: NoteKind;
};

export type ClinicalSummary = {
  currentEpisode: ClinicalSummaryEpisode | null;
  lastMedicineNote: ClinicalSummaryLastNote | null;
  lastNursingNote: ClinicalSummaryLastNote | null;
  lastMultiprofessionalNote: ClinicalSummaryLastNote | null;
  totalFinalized: number;
  medicineFinalizedCount: number;
  nursingFinalizedCount: number;
  multiprofessionalFinalizedCount: number;
  draftCount: number;
};

export type PatientClinicalSummaryResult =
  | { status: "allowed"; context: ActiveContext; summary: ClinicalSummary }
  | { status: "denied"; context: ActiveContext }
  | { status: "patient_not_found"; context: ActiveContext }
  | { status: "absent" }
  | { status: "invalid" }
  | { status: "error" };

const noteRowSchema = z
  .object({
    id: z.uuid(),
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    discipline: disciplineSchema,
    note_kind: noteKindSchema,
    format: formatSchema,
    status: noteStatusSchema,
    content: z.string().nullable(),
    subjective: z.string().nullable(),
    objective: z.string().nullable(),
    assessment: z.string().nullable(),
    plan: z.string().nullable(),
    created_at: z.string(),
    created_by: z.uuid().nullable(),
    finalized_at: z.string().nullable(),
    finalized_by: z.uuid().nullable(),
  })
  .strict();

const notesResponseSchema = z.array(noteRowSchema);

const addendumRowSchema = z
  .object({
    management_ref: z.string().regex(OPAQUE_REF_PATTERN),
    content: z.string().min(1),
    created_at: z.string(),
    created_by: z.uuid().nullable(),
  })
  .strict();

const addendaResponseSchema = z.array(addendumRowSchema);

const profileRowSchema = z
  .object({
    id: z.uuid(),
    display_name: z.string(),
  })
  .strict();

const profilesResponseSchema = z.array(profileRowSchema);

function buildPreview(note: {
  format: NoteFormat;
  content: string | null;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
}): string | null {
  const source =
    note.format === "free_text"
      ? note.content
      : (note.subjective ?? note.objective ?? note.assessment ?? note.plan);

  if (source === null) {
    return null;
  }

  const trimmed = source.trim();

  if (trimmed.length <= 140) {
    return trimmed;
  }

  return `${trimmed.slice(0, 140)}…`;
}

async function loadAuthorNames(
  supabase: Awaited<ReturnType<typeof createClient>>,
  authorIds: string[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(authorIds));

  if (uniqueIds.length === 0) {
    return new Map();
  }

  const profilesQuery = await supabase
    .from("profiles")
    .select("id, display_name")
    .in("id", uniqueIds);

  if (profilesQuery.error) {
    return new Map();
  }

  const parsed = profilesResponseSchema.safeParse(profilesQuery.data);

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

export async function resolveEpisodeClinicalNotes(
  episodeRef: string,
): Promise<EpisodeClinicalNotesResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadClinicalNotes) {
    return { status: "denied", context: result.context };
  }

  const canManage = result.capabilities.canManageClinicalNotes;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const episode = await resolveEpisodeInternal(supabase, hospitalId, episodeRef);

  if (episode === null) {
    return { status: "episode_not_found", context: result.context };
  }

  const notesQuery = await supabase
    .from("clinical_notes")
    .select(
      "id, management_ref, discipline, note_kind, format, status, content, subjective, objective, assessment, plan, created_at, created_by, finalized_at, finalized_by",
    )
    .eq("hospital_id", hospitalId)
    .eq("episode_id", episode.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (notesQuery.error) {
    return { status: "error" };
  }

  const parsedNotes = notesResponseSchema.safeParse(notesQuery.data);

  if (!parsedNotes.success) {
    return { status: "error" };
  }

  const authorNames = await loadAuthorNames(
    supabase,
    parsedNotes.data.map((note) => note.created_by).filter((id): id is string => id !== null),
  );

  const notes: ClinicalNoteListItem[] = parsedNotes.data.map((note) => ({
    managementRef: note.management_ref,
    discipline: note.discipline,
    noteKind: note.note_kind,
    format: note.format,
    status: note.status,
    createdAt: note.created_at,
    authorDisplayName: note.created_by !== null ? (authorNames.get(note.created_by) ?? null) : null,
    finalizedAt: note.finalized_at,
    preview: note.status === "finalized" ? buildPreview(note) : null,
  }));

  return {
    status: "allowed",
    context: result.context,
    canManage,
    episodeStatus: episode.status,
    notes,
  };
}

export async function resolveClinicalNoteDetail(
  noteRef: string,
): Promise<ClinicalNoteDetailResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadClinicalNotes) {
    return { status: "denied", context: result.context };
  }

  if (!OPAQUE_REF_PATTERN.test(noteRef)) {
    return { status: "not_found", context: result.context };
  }

  const canManage = result.capabilities.canManageClinicalNotes;
  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  const noteQuery = await supabase
    .from("clinical_notes")
    .select(
      "id, management_ref, discipline, note_kind, format, status, content, subjective, objective, assessment, plan, created_at, created_by, finalized_at, finalized_by",
    )
    .eq("hospital_id", hospitalId)
    .eq("management_ref", noteRef)
    .maybeSingle();

  if (noteQuery.error) {
    return { status: "error" };
  }

  if (!noteQuery.data) {
    return { status: "not_found", context: result.context };
  }

  const parsedNote = noteRowSchema.safeParse(noteQuery.data);

  if (!parsedNote.success) {
    return { status: "error" };
  }

  const addendaQuery = await supabase
    .from("clinical_note_addenda")
    .select("management_ref, content, created_at, created_by")
    .eq("hospital_id", hospitalId)
    .eq("clinical_note_id", parsedNote.data.id)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (addendaQuery.error) {
    return { status: "error" };
  }

  const parsedAddenda = addendaResponseSchema.safeParse(addendaQuery.data);

  if (!parsedAddenda.success) {
    return { status: "error" };
  }

  const authorIds = [
    parsedNote.data.created_by,
    parsedNote.data.finalized_by,
    ...parsedAddenda.data.map((addendum) => addendum.created_by),
  ].filter((id): id is string => id !== null);

  const authorNames = await loadAuthorNames(supabase, authorIds);

  return {
    status: "allowed",
    context: result.context,
    canManage,
    note: {
      managementRef: parsedNote.data.management_ref,
      discipline: parsedNote.data.discipline,
      noteKind: parsedNote.data.note_kind,
      format: parsedNote.data.format,
      status: parsedNote.data.status,
      content: parsedNote.data.content,
      subjective: parsedNote.data.subjective,
      objective: parsedNote.data.objective,
      assessment: parsedNote.data.assessment,
      plan: parsedNote.data.plan,
      createdAt: parsedNote.data.created_at,
      authorDisplayName:
        parsedNote.data.created_by !== null
          ? (authorNames.get(parsedNote.data.created_by) ?? null)
          : null,
      finalizedAt: parsedNote.data.finalized_at,
      finalizedByDisplayName:
        parsedNote.data.finalized_by !== null
          ? (authorNames.get(parsedNote.data.finalized_by) ?? null)
          : null,
      addenda: parsedAddenda.data.map((addendum) => ({
        managementRef: addendum.management_ref,
        content: addendum.content,
        createdAt: addendum.created_at,
        authorDisplayName:
          addendum.created_by !== null ? (authorNames.get(addendum.created_by) ?? null) : null,
      })),
    },
  };
}

export async function resolvePatientClinicalSummary(
  patientRef: string,
): Promise<PatientClinicalSummaryResult> {
  const result = await resolveActiveHospitalCapabilities();

  if (result.status !== "active") {
    return result;
  }

  if (!result.capabilities.canReadCareEpisodes || !result.capabilities.canReadClinicalNotes) {
    return { status: "denied", context: result.context };
  }

  const hospitalId = result.context.hospitalId;
  const supabase = await createClient();

  if (!OPAQUE_REF_PATTERN.test(patientRef)) {
    return { status: "patient_not_found", context: result.context };
  }

  const patientQuery = await supabase
    .from("hospital_patients")
    .select("id")
    .eq("hospital_id", hospitalId)
    .eq("management_ref", patientRef)
    .maybeSingle();

  if (patientQuery.error) {
    return { status: "error" };
  }

  if (!patientQuery.data) {
    return { status: "patient_not_found", context: result.context };
  }

  const episodesQuery = await supabase
    .from("care_episodes")
    .select("id, status, opened_at, closed_at")
    .eq("hospital_id", hospitalId)
    .eq("patient_id", patientQuery.data.id)
    .order("opened_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1);

  if (episodesQuery.error) {
    return { status: "error" };
  }

  const episodeSchema = z
    .object({
      id: z.uuid(),
      status: z.enum(["open", "closed"]),
      opened_at: z.string(),
      closed_at: z.string().nullable(),
    })
    .strict();

  const parsedEpisodes = z.array(episodeSchema).safeParse(episodesQuery.data);

  if (!parsedEpisodes.success) {
    return { status: "error" };
  }

  const currentEpisodeRow = parsedEpisodes.data[0];

  if (currentEpisodeRow === undefined) {
    return {
      status: "allowed",
      context: result.context,
      summary: {
        currentEpisode: null,
        lastMedicineNote: null,
        lastNursingNote: null,
        lastMultiprofessionalNote: null,
        totalFinalized: 0,
        medicineFinalizedCount: 0,
        nursingFinalizedCount: 0,
        multiprofessionalFinalizedCount: 0,
        draftCount: 0,
      },
    };
  }

  const notesQuery = await supabase
    .from("clinical_notes")
    .select("management_ref, discipline, note_kind, status, created_at, created_by")
    .eq("hospital_id", hospitalId)
    .eq("episode_id", currentEpisodeRow.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (notesQuery.error) {
    return { status: "error" };
  }

  const summaryNoteSchema = z
    .object({
      management_ref: z.string().regex(OPAQUE_REF_PATTERN),
      discipline: disciplineSchema,
      note_kind: noteKindSchema,
      status: noteStatusSchema,
      created_at: z.string(),
      created_by: z.uuid().nullable(),
    })
    .strict();

  const parsedNotes = z.array(summaryNoteSchema).safeParse(notesQuery.data);

  if (!parsedNotes.success) {
    return { status: "error" };
  }

  const authorNames = await loadAuthorNames(
    supabase,
    parsedNotes.data.map((note) => note.created_by).filter((id): id is string => id !== null),
  );

  let lastMedicineNote: ClinicalSummaryLastNote | null = null;
  let lastNursingNote: ClinicalSummaryLastNote | null = null;
  let lastMultiprofessionalNote: ClinicalSummaryLastNote | null = null;
  let medicineFinalizedCount = 0;
  let nursingFinalizedCount = 0;
  let multiprofessionalFinalizedCount = 0;
  let draftCount = 0;

  for (const note of parsedNotes.data) {
    if (note.status === "draft") {
      draftCount += 1;
      continue;
    }

    const asLastNote: ClinicalSummaryLastNote = {
      managementRef: note.management_ref,
      createdAt: note.created_at,
      authorDisplayName: note.created_by !== null ? (authorNames.get(note.created_by) ?? null) : null,
      noteKind: note.note_kind,
    };

    if (note.discipline === "medicine") {
      medicineFinalizedCount += 1;
      lastMedicineNote ??= asLastNote;
    } else if (note.discipline === "nursing") {
      nursingFinalizedCount += 1;
      lastNursingNote ??= asLastNote;
    } else {
      multiprofessionalFinalizedCount += 1;
      lastMultiprofessionalNote ??= asLastNote;
    }
  }

  return {
    status: "allowed",
    context: result.context,
    summary: {
      currentEpisode: {
        status: currentEpisodeRow.status,
        openedAt: currentEpisodeRow.opened_at,
        closedAt: currentEpisodeRow.closed_at,
      },
      lastMedicineNote,
      lastNursingNote,
      lastMultiprofessionalNote,
      totalFinalized: medicineFinalizedCount + nursingFinalizedCount + multiprofessionalFinalizedCount,
      medicineFinalizedCount,
      nursingFinalizedCount,
      multiprofessionalFinalizedCount,
      draftCount,
    },
  };
}
