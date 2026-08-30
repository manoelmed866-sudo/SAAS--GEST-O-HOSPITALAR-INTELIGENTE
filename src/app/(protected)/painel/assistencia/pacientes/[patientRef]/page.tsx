import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";
import { ClinicalCard } from "@/components/clinical/ClinicalCard";
import { ClinicalSection } from "@/components/clinical/ClinicalSection";
import { type ClinicalTimelineEvent, ClinicalTimeline } from "@/components/clinical/ClinicalTimeline";
import { EmptyState } from "@/components/clinical/EmptyState";
import { StatusBadge } from "@/components/clinical/StatusBadge";
import { PatientHeader } from "@/components/patient-workspace/PatientHeader";
import { type PatientTab, PatientSidebar } from "@/components/patient-workspace/PatientSidebar";
import { PatientWorkspace } from "@/components/patient-workspace/PatientWorkspace";
import { requirePortalAccess } from "@/lib/auth/access";
import {
  type BedLocation,
  resolveEpisodeOccupancy,
  resolveHospitalAvailableBeds,
} from "@/lib/auth/bed-occupancy";
import {
  type EpisodeStatus,
  resolvePatientEpisodes,
} from "@/lib/auth/care-episodes";
import {
  type ClinicalNoteListItem,
  type NoteDiscipline,
  type NoteKind,
  resolveEpisodeClinicalNotes,
  resolvePatientClinicalSummary,
} from "@/lib/auth/clinical-notes";
import { resolveActivePatientDetail } from "@/lib/auth/patients";
import { CreateCareEpisodeForm, EpisodeCloseControl } from "./episode-controls";
import { CreateClinicalNoteForm } from "./clinical-note-form";
import { AssignBedForm, ReleaseBedControl, TransferBedForm } from "./occupancy-controls";

// Sprint 07/08/09 - Workspace do paciente: resumo, evolucoes, movimentacoes,
// episodios e dados
//
// A pagina aplica requirePortalAccess() e delega a resolveActivePatientDetail
// (identidade cadastral), resolvePatientEpisodes (episodios + contagens) e,
// conforme a aba selecionada via ?tab=, aos demais resolvers das Sprints
// 07/08. patientRef e SEMPRE a referencia opaca de 32 hex, nunca o UUID
// interno. Nenhum UUID entra em URL, HTML ou FormData.
//
// Sprint 09 (visual, sem alterar nenhuma regra de autorizacao ou de ciclo de
// vida clinico): a pagina passou a compor PatientWorkspace/PatientHeader/
// PatientSidebar (componentes reutilizaveis de
// src/components/patient-workspace). Abas continuam por query string
// (?tab=), preservando a URL existente (nenhuma rota quebrada); a Sprint
// acrescenta a aba "movimentacoes" (derivada de bed_occupancies, sem tabela
// nova) e uma Linha do Tempo (ClinicalTimeline) no resumo, projetando
// episodio/evolucoes finalizadas/ocupacao do episodio atual - nunca fonte da
// verdade, sempre um espelho do que ja existe nas tabelas reais. Modulos
// ainda nao implementados (exames, imagens, prescricao, pareceres, sinais
// vitais, documentos) aparecem na PatientSidebar como "Em breve", sem link
// funcional e sem dado inventado.

export const dynamic = "force-dynamic";

const NOTE_KIND_LABEL: Record<NoteKind, string> = {
  daily_progress: "Evolução diária",
  admission_note: "Nota de admissão",
  reassessment: "Reavaliação",
  interconsultation: "Interconsulta",
  general_note: "Nota geral",
};

const EPISODE_STATUS_LABEL: Record<EpisodeStatus, string> = {
  open: "Aberto",
  closed: "Fechado",
};

type NoteFilter = "all" | "medicine" | "nursing" | "multi";

const NOTE_FILTERS: { key: NoteFilter; label: string }[] = [
  { key: "all", label: "Todas" },
  { key: "medicine", label: "Médicas" },
  { key: "nursing", label: "Enfermagem" },
  { key: "multi", label: "Multiprofissionais" },
];

function classifyDiscipline(discipline: NoteDiscipline): NoteFilter {
  if (discipline === "medicine") {
    return "medicine";
  }
  if (discipline === "nursing") {
    return "nursing";
  }
  return "multi";
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("pt-BR");
}

function formatBirthDate(birthDate: string | null): string | null {
  if (birthDate === null) {
    return null;
  }

  const [year, month, day] = birthDate.split("-");

  return `${day}/${month}/${year}`;
}

function StateActions({ showSelectContext }: { showSelectContext?: boolean }) {
  return (
    <div className="state-actions">
      {showSelectContext ? (
        <Link className="button button--secondary" href="/painel/selecionar-contexto">
          Selecionar hospital
        </Link>
      ) : null}
      <Link className="button button--secondary" href="/painel/assistencia/pacientes">
        Voltar aos pacientes
      </Link>
      <Link className="button button--secondary" href="/painel">
        Voltar ao painel
      </Link>
      <form action={logoutAction}>
        <button className="button" type="submit">
          Sair
        </button>
      </form>
    </div>
  );
}

export default async function PatientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ patientRef: string }>;
  searchParams: Promise<{ tab?: string; filter?: string }>;
}) {
  await requirePortalAccess();
  const { patientRef } = await params;
  const { tab, filter } = await searchParams;
  const activeTab: PatientTab =
    tab === "evolucoes" || tab === "movimentacoes" || tab === "episodios" || tab === "dados"
      ? tab
      : "resumo";
  const activeFilter: NoteFilter =
    filter === "medicine" || filter === "nursing" || filter === "multi" ? filter : "all";

  const patientResult = await resolveActivePatientDetail(patientRef);

  if (patientResult.status === "denied") {
    return (
      <section className="state-page" aria-labelledby="patient-denied-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-denied-title">Sem permissão para visualizar este paciente</h1>
          <p>Sua conta não está autorizada a acessar o cadastro de pacientes desta unidade.</p>
          <StateActions />
        </div>
      </section>
    );
  }

  if (patientResult.status === "not_found") {
    return (
      <section className="state-page" aria-labelledby="patient-not-found-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-not-found-title">Paciente não encontrado</h1>
          <p>Este paciente não existe ou não está disponível para o hospital ativo.</p>
          <StateActions />
        </div>
      </section>
    );
  }

  if (patientResult.status === "absent") {
    return (
      <section className="state-page" aria-labelledby="patient-absent-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-absent-title">Selecione um hospital</h1>
          <p>Selecione a unidade em que você irá trabalhar para acessar este paciente.</p>
          <StateActions showSelectContext />
        </div>
      </section>
    );
  }

  if (patientResult.status === "invalid") {
    return (
      <section className="state-page" aria-labelledby="patient-invalid-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-invalid-title">Selecione novamente o hospital</h1>
          <p>O contexto do hospital não está mais disponível.</p>
          <StateActions showSelectContext />
        </div>
      </section>
    );
  }

  if (patientResult.status === "error") {
    return (
      <section className="state-page" aria-labelledby="patient-error-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patient-error-title">Não foi possível carregar o paciente</h1>
          <p>Ocorreu uma falha temporária. Tente novamente em instantes.</p>
          <StateActions />
        </div>
      </section>
    );
  }

  const { patient } = patientResult;

  const episodesResult = await resolvePatientEpisodes(patientRef);
  const episodes = episodesResult.status === "allowed" ? episodesResult.episodes : [];
  const canManageEpisodes = episodesResult.status === "allowed" && episodesResult.canManage;
  // "Episodio atual" e o episodio OPEN mais recente (episodes ja vem
  // ordenado por opened_at desc). Se todos os episodios estiverem fechados,
  // nao ha episodio atual: "Sem episodio assistencial aberto." (secao 16 da
  // Sprint 07).
  const currentEpisode = episodes.find((episode) => episode.status === "open") ?? null;

  const currentOccupancyResult =
    currentEpisode !== null ? await resolveEpisodeOccupancy(currentEpisode.managementRef) : null;
  const currentLocation =
    currentOccupancyResult !== null && currentOccupancyResult.status === "allowed"
      ? currentOccupancyResult.current
      : null;

  return (
    <section aria-labelledby="patient-title">
      <p className="eyebrow">Assistência</p>
      <h2 id="patient-title" className="visually-hidden">
        {patient.fullName}
      </h2>

      <PatientWorkspace
        header={
          <PatientHeader currentEpisode={currentEpisode} currentLocation={currentLocation} patient={patient} />
        }
        sidebar={<PatientSidebar activeTab={activeTab} patientRef={patientRef} />}
      >
        {canManageEpisodes ? <CreateCareEpisodeForm patientRef={patientRef} /> : null}

        {activeTab === "resumo"
          ? await renderSummaryTab(patientRef, currentEpisode, currentLocation)
          : null}
        {activeTab === "evolucoes"
          ? await renderNotesTab(patientRef, currentEpisode, activeFilter)
          : null}
        {activeTab === "movimentacoes" ? await renderMovementsTab(episodes) : null}
        {activeTab === "episodios"
          ? await renderEpisodesTab(episodes, patientRef, canManageEpisodes)
          : null}
        {activeTab === "dados" ? renderDataTab(patient) : null}
      </PatientWorkspace>

      <StateActions />
    </section>
  );
}

function renderLocationCard(current: BedLocation | null) {
  return (
    <ClinicalCard title="Localização atual">
      {current === null ? (
        <EmptyState message="Sem leito atribuído." />
      ) : (
        <p>
          {current.unitDisplayName} · {current.sectorDisplayName} · {current.bedDisplayName}
          <br />
          desde {formatDateTime(current.startedAt)}
        </p>
      )}
    </ClinicalCard>
  );
}

function buildOccupancyTimelineEvents(history: BedLocation[]): ClinicalTimelineEvent[] {
  if (history.length === 0) {
    return [];
  }

  // history vem ordenado do mais recente para o mais antigo; percorremos do
  // mais antigo para o mais recente para diferenciar a PRIMEIRA atribuicao
  // das transferencias seguintes (inferido pela propria sequencia temporal,
  // nenhum texto "transferencia" e salvo em banco).
  const chronological = [...history].reverse();
  const events: ClinicalTimelineEvent[] = chronological.map((entry, index) => ({
    id: `occupancy-start-${entry.managementRef}`,
    kind: "occupancy",
    title:
      index === 0
        ? `Leito atribuído: ${entry.bedDisplayName}`
        : `Transferência para ${entry.bedDisplayName}`,
    meta: `${entry.unitDisplayName} · ${entry.sectorDisplayName}`,
    occurredAt: entry.startedAt,
  }));

  const mostRecent = history[0];
  if (mostRecent.endedAt !== null) {
    events.push({
      id: `occupancy-end-${mostRecent.managementRef}`,
      kind: "occupancy",
      title: "Leito liberado",
      meta: `${mostRecent.unitDisplayName} · ${mostRecent.sectorDisplayName} · ${mostRecent.bedDisplayName}`,
      occurredAt: mostRecent.endedAt,
    });
  }

  return events;
}

async function renderSummaryTab(
  patientRef: string,
  currentEpisode: { managementRef: string; status: EpisodeStatus; openedAt: string } | null,
  currentLocation: BedLocation | null,
) {
  const summaryResult = await resolvePatientClinicalSummary(patientRef);

  const timelineEvents: ClinicalTimelineEvent[] = [];

  if (currentEpisode !== null) {
    timelineEvents.push({
      id: `episode-open-${currentEpisode.managementRef}`,
      kind: "episode",
      title: "Episódio aberto",
      occurredAt: currentEpisode.openedAt,
    });

    const occupancyResult = await resolveEpisodeOccupancy(currentEpisode.managementRef);
    if (occupancyResult.status === "allowed") {
      timelineEvents.push(...buildOccupancyTimelineEvents(occupancyResult.history));
    }

    const notesResult = await resolveEpisodeClinicalNotes(currentEpisode.managementRef);
    if (notesResult.status === "allowed") {
      for (const note of notesResult.notes) {
        if (note.status === "finalized" && note.finalizedAt !== null) {
          timelineEvents.push({
            id: `note-${note.managementRef}`,
            kind: "note",
            title: `Evolução finalizada: ${NOTE_KIND_LABEL[note.noteKind]}`,
            meta: note.authorDisplayName ?? undefined,
            occurredAt: note.finalizedAt,
            href: `/painel/assistencia/pacientes/${patientRef}/evolucoes/${note.managementRef}`,
          });
        }
      }
    }
  }

  if (summaryResult.status !== "allowed") {
    return (
      <>
        <div className="clinical-grid">{renderLocationCard(currentLocation)}</div>
        <ClinicalSection title="Linha do tempo">
          <ClinicalTimeline events={timelineEvents} />
        </ClinicalSection>
      </>
    );
  }

  const { summary } = summaryResult;

  if (summary.currentEpisode === null) {
    return (
      <>
        <div className="clinical-grid">{renderLocationCard(currentLocation)}</div>
        <ClinicalSection title="Linha do tempo">
          <ClinicalTimeline events={timelineEvents} />
        </ClinicalSection>
      </>
    );
  }

  const currentSummaryEpisode = summary.currentEpisode;

  return (
    <>
      <div className="clinical-grid">
        <ClinicalCard title="Episódio atual">
          <p>
            <StatusBadge tone={currentSummaryEpisode.status === "open" ? "success" : "neutral"}>
              {EPISODE_STATUS_LABEL[currentSummaryEpisode.status]}
            </StatusBadge>
          </p>
          <p>Aberto em {formatDateTime(currentSummaryEpisode.openedAt)}</p>
        </ClinicalCard>

        {renderLocationCard(currentLocation)}

        <ClinicalCard title="Última evolução médica">
          {summary.lastMedicineNote === null ? (
            <EmptyState message="Nenhuma evolução médica finalizada neste episódio." />
          ) : (
            <p>
              {summary.lastMedicineNote.authorDisplayName ?? "Autor não disponível"}
              <br />
              {formatDateTime(summary.lastMedicineNote.createdAt)} ·{" "}
              {NOTE_KIND_LABEL[summary.lastMedicineNote.noteKind]}
              <br />
              <Link href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastMedicineNote.managementRef}`}>
                Abrir
              </Link>
            </p>
          )}
        </ClinicalCard>

        <ClinicalCard title="Última evolução de enfermagem">
          {summary.lastNursingNote === null ? (
            <EmptyState message="Nenhuma evolução de enfermagem finalizada neste episódio." />
          ) : (
            <p>
              {summary.lastNursingNote.authorDisplayName ?? "Autor não disponível"}
              <br />
              {formatDateTime(summary.lastNursingNote.createdAt)} ·{" "}
              {NOTE_KIND_LABEL[summary.lastNursingNote.noteKind]}
              <br />
              <Link href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastNursingNote.managementRef}`}>
                Abrir
              </Link>
            </p>
          )}
        </ClinicalCard>

        <ClinicalCard title="Última multiprofissional">
          {summary.lastMultiprofessionalNote === null ? (
            <EmptyState message="Nenhuma evolução multiprofissional finalizada neste episódio." />
          ) : (
            <p>
              {summary.lastMultiprofessionalNote.authorDisplayName ?? "Autor não disponível"}
              <br />
              {formatDateTime(summary.lastMultiprofessionalNote.createdAt)} ·{" "}
              {NOTE_KIND_LABEL[summary.lastMultiprofessionalNote.noteKind]}
              <br />
              <Link
                href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastMultiprofessionalNote.managementRef}`}
              >
                Abrir
              </Link>
            </p>
          )}
        </ClinicalCard>

        <ClinicalCard title="Atividade">
          <p>Evoluções finalizadas: {summary.totalFinalized}</p>
          <p>
            Médicas: {summary.medicineFinalizedCount} · Enfermagem: {summary.nursingFinalizedCount} ·
            Multiprofissionais: {summary.multiprofessionalFinalizedCount}
          </p>
          <p>Rascunhos pendentes: {summary.draftCount}</p>
        </ClinicalCard>
      </div>

      <ClinicalSection title="Linha do tempo">
        <ClinicalTimeline events={timelineEvents} />
      </ClinicalSection>
    </>
  );
}

function groupNotesByDate(
  notes: ClinicalNoteListItem[],
): { dateLabel: string; notes: ClinicalNoteListItem[] }[] {
  const groups = new Map<string, ClinicalNoteListItem[]>();

  for (const note of notes) {
    const dateKey = note.createdAt.slice(0, 10);
    const list = groups.get(dateKey) ?? [];
    list.push(note);
    groups.set(dateKey, list);
  }

  const todayKey = new Date().toISOString().slice(0, 10);

  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([dateKey, notesForDate]) => ({
      dateLabel:
        dateKey === todayKey ? "Hoje" : new Date(`${dateKey}T00:00:00`).toLocaleDateString("pt-BR"),
      notes: notesForDate,
    }));
}

async function renderNotesTab(
  patientRef: string,
  currentEpisode: { managementRef: string; status: EpisodeStatus } | null,
  activeFilter: NoteFilter,
) {
  if (currentEpisode === null) {
    return <EmptyState message="Sem episódio assistencial para exibir evoluções." />;
  }

  const notesResult = await resolveEpisodeClinicalNotes(currentEpisode.managementRef);

  if (notesResult.status !== "allowed") {
    return <EmptyState message="Evoluções indisponíveis." />;
  }

  const filteredNotes = notesResult.notes.filter(
    (note) => activeFilter === "all" || classifyDiscipline(note.discipline) === activeFilter,
  );
  const groups = groupNotesByDate(filteredNotes);

  return (
    <>
      <nav aria-label="Filtrar evoluções" className="state-actions">
        {NOTE_FILTERS.map((option) => (
          <Link
            aria-current={activeFilter === option.key ? "page" : undefined}
            className={activeFilter === option.key ? "button" : "button button--secondary"}
            href={`/painel/assistencia/pacientes/${patientRef}?tab=evolucoes&filter=${option.key}`}
            key={option.key}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      {filteredNotes.length === 0 ? (
        <EmptyState message="Nenhuma evolução registrada com este filtro." />
      ) : (
        <div className="clinical-section">
          {groups.map((group) => (
            <div key={group.dateLabel}>
              <h3>{group.dateLabel}</h3>
              <ul className="referral-list">
                {group.notes.map((note) => (
                  <li className="referral-item" key={note.managementRef}>
                    <Link
                      className="referral-item__name"
                      href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${note.managementRef}`}
                    >
                      {NOTE_KIND_LABEL[note.noteKind]}
                    </Link>{" "}
                    <StatusBadge tone={note.status === "draft" ? "warning" : "success"}>
                      {note.status === "draft" ? "Rascunho" : "Finalizada"}
                    </StatusBadge>
                    <p>
                      {formatDateTime(note.createdAt)} · {note.authorDisplayName ?? "Autor não disponível"}
                    </p>
                    {note.preview !== null ? <p>{note.preview}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {notesResult.canManage && notesResult.episodeStatus === "open" ? (
        <>
          <h3>Nova evolução</h3>
          <CreateClinicalNoteForm episodeRef={currentEpisode.managementRef} patientRef={patientRef} />
        </>
      ) : null}
    </>
  );
}

async function renderMovementsTab(
  episodes: { managementRef: string; status: EpisodeStatus }[],
) {
  if (episodes.length === 0) {
    return <EmptyState message="Nenhum episódio assistencial registrado para este paciente." />;
  }

  const allEntries: (BedLocation & { episodeLabel: string })[] = [];

  await Promise.all(
    episodes.map(async (episode, index) => {
      const occupancyResult = await resolveEpisodeOccupancy(episode.managementRef);
      if (occupancyResult.status === "allowed") {
        for (const entry of occupancyResult.history) {
          allEntries.push({ ...entry, episodeLabel: `Episódio ${episodes.length - index}` });
        }
      }
    }),
  );

  if (allEntries.length === 0) {
    return <EmptyState message="Nenhuma movimentação de leito registrada para este paciente." />;
  }

  allEntries.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  return (
    <ul className="referral-list">
      {allEntries.map((entry) => (
        <li className="referral-item" key={entry.managementRef}>
          <span className="referral-item__name">{entry.episodeLabel}</span>
          <p>
            {entry.unitDisplayName} · {entry.sectorDisplayName} · {entry.bedDisplayName}
          </p>
          <p>
            Início: {formatDateTime(entry.startedAt)} · Fim:{" "}
            {entry.endedAt !== null ? formatDateTime(entry.endedAt) : "em curso"}
          </p>
        </li>
      ))}
    </ul>
  );
}

function renderMovementHistory(history: BedLocation[]) {
  if (history.length === 0) {
    return null;
  }

  return (
    <div>
      <h4>Movimentações</h4>
      <ul className="referral-list">
        {history.map((entry) => (
          <li key={entry.managementRef}>
            {entry.unitDisplayName} · {entry.sectorDisplayName} · {entry.bedDisplayName} ·{" "}
            {formatDateTime(entry.startedAt)} até{" "}
            {entry.endedAt !== null ? formatDateTime(entry.endedAt) : "atual"}
          </li>
        ))}
      </ul>
    </div>
  );
}

async function renderEpisodesTab(
  episodes: { managementRef: string; status: EpisodeStatus; openedAt: string; closedAt: string | null; finalizedNoteCount: number; draftNoteCount: number }[],
  patientRef: string,
  canManageEpisodes: boolean,
) {
  if (episodes.length === 0) {
    return <EmptyState message="Nenhum episódio assistencial registrado para este paciente." />;
  }

  const occupancyByEpisodeRef = new Map<
    string,
    { current: BedLocation | null; history: BedLocation[] }
  >();

  await Promise.all(
    episodes.map(async (episode) => {
      const occupancyResult = await resolveEpisodeOccupancy(episode.managementRef);
      if (occupancyResult.status === "allowed") {
        occupancyByEpisodeRef.set(episode.managementRef, {
          current: occupancyResult.current,
          history: occupancyResult.history,
        });
      }
    }),
  );

  const hasOpenEpisodeWithoutBed = episodes.some(
    (episode) =>
      episode.status === "open" &&
      occupancyByEpisodeRef.get(episode.managementRef)?.current == null,
  );
  const hasOpenEpisodeWithBed = episodes.some(
    (episode) =>
      episode.status === "open" &&
      occupancyByEpisodeRef.get(episode.managementRef)?.current != null,
  );

  const availableBedsResult =
    canManageEpisodes && (hasOpenEpisodeWithoutBed || hasOpenEpisodeWithBed)
      ? await resolveHospitalAvailableBeds()
      : null;
  const availableBeds =
    availableBedsResult !== null && availableBedsResult.status === "allowed"
      ? availableBedsResult.beds
      : [];

  return (
    <ul className="referral-list">
      {episodes.map((episode, index) => {
        const occupancy = occupancyByEpisodeRef.get(episode.managementRef);

        return (
          <li className="referral-item" key={episode.managementRef}>
            <span className="referral-item__name">Episódio {episodes.length - index}</span>{" "}
            <StatusBadge tone={episode.status === "open" ? "success" : "neutral"}>
              {EPISODE_STATUS_LABEL[episode.status]}
            </StatusBadge>
            <p>
              {formatDateTime(episode.openedAt)}
              {episode.closedAt !== null ? ` → ${formatDateTime(episode.closedAt)}` : ""}
            </p>
            <p>
              Evoluções finalizadas: {episode.finalizedNoteCount} · rascunhos: {episode.draftNoteCount}
            </p>
            {canManageEpisodes && episode.status === "open" ? (
              <EpisodeCloseControl episodeRef={episode.managementRef} patientRef={patientRef} />
            ) : null}

            {occupancy !== undefined ? (
              <>
                {renderLocationCard(occupancy.current)}
                {episode.status === "open" && canManageEpisodes ? (
                  occupancy.current === null ? (
                    <AssignBedForm
                      availableBeds={availableBeds}
                      episodeRef={episode.managementRef}
                      patientRef={patientRef}
                    />
                  ) : (
                    <>
                      <TransferBedForm
                        availableBeds={availableBeds}
                        episodeRef={episode.managementRef}
                        patientRef={patientRef}
                      />
                      <ReleaseBedControl episodeRef={episode.managementRef} patientRef={patientRef} />
                    </>
                  )
                ) : null}
                {renderMovementHistory(occupancy.history)}
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function renderDataTab(patient: {
  fullName: string;
  preferredName: string | null;
  birthDate: string | null;
  localRecordNumber: string | null;
}) {
  return (
    <ul className="referral-list">
      <li>Nome completo: {patient.fullName}</li>
      {patient.preferredName !== null ? <li>Nome preferido: {patient.preferredName}</li> : null}
      {formatBirthDate(patient.birthDate) !== null ? (
        <li>Data de nascimento: {formatBirthDate(patient.birthDate)}</li>
      ) : null}
      {patient.localRecordNumber !== null ? (
        <li>Prontuário local: {patient.localRecordNumber}</li>
      ) : null}
    </ul>
  );
}
