import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";
import { requirePortalAccess } from "@/lib/auth/access";
import {
  type EpisodeStatus,
  resolvePatientEpisodes,
} from "@/lib/auth/care-episodes";
import {
  type NoteKind,
  resolveEpisodeClinicalNotes,
  resolvePatientClinicalSummary,
} from "@/lib/auth/clinical-notes";
import { resolveActivePatientDetail } from "@/lib/auth/patients";
import { CreateCareEpisodeForm, EpisodeCloseControl } from "./episode-controls";
import { CreateClinicalNoteForm } from "./clinical-note-form";

// Sprint 07 - Pagina do paciente: resumo, evolucoes, episodios e dados
//
// A pagina aplica requirePortalAccess() e delega a resolveActivePatientDetail
// (identidade cadastral), resolvePatientEpisodes (episodios + contagens) e,
// conforme a aba selecionada via ?tab=, resolvePatientClinicalSummary ou
// resolveEpisodeClinicalNotes. patientRef e SEMPRE a referencia opaca de 32
// hex, nunca o UUID interno. Nenhum UUID entra em URL, HTML ou FormData.
//
// Abas: resumo (padrao), evolucoes, episodios, dados - via query string,
// sem estado de cliente. Resumo clinico e visao DERIVADA (nenhuma IA,
// nenhum texto reescrito).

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
  searchParams: Promise<{ tab?: string }>;
}) {
  await requirePortalAccess();
  const { patientRef } = await params;
  const { tab } = await searchParams;
  const activeTab = tab === "evolucoes" || tab === "episodios" || tab === "dados" ? tab : "resumo";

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

  const { patient, canManage: canManagePatient } = patientResult;

  const episodesResult = await resolvePatientEpisodes(patientRef);
  const episodes = episodesResult.status === "allowed" ? episodesResult.episodes : [];
  const canManageEpisodes = episodesResult.status === "allowed" && episodesResult.canManage;
  // "Episodio atual" e o episodio OPEN mais recente (episodes ja vem
  // ordenado por opened_at desc). Se todos os episodios estiverem fechados,
  // nao ha episodio atual: "Sem episodio assistencial aberto." (secao 16).
  const currentEpisode = episodes.find((episode) => episode.status === "open") ?? null;

  return (
    <section className="state-page" aria-labelledby="patient-title">
      <div className="state-panel">
        <p className="eyebrow">Assistência</p>
        <h1 id="patient-title">{patient.fullName}</h1>
        {patient.preferredName !== null ? <p>Nome preferido: {patient.preferredName}</p> : null}
        {patient.localRecordNumber !== null ? (
          <p>Prontuário local: {patient.localRecordNumber}</p>
        ) : null}
        {formatBirthDate(patient.birthDate) !== null ? (
          <p>Nascimento: {formatBirthDate(patient.birthDate)}</p>
        ) : null}

        <h2>Episódio atual</h2>
        {currentEpisode === null ? (
          <p>Sem episódio assistencial aberto.</p>
        ) : (
          <p>
            {EPISODE_STATUS_LABEL[currentEpisode.status]} · aberto em{" "}
            {formatDateTime(currentEpisode.openedAt)}
            {currentEpisode.closedAt !== null
              ? ` · encerrado em ${formatDateTime(currentEpisode.closedAt)}`
              : ""}
          </p>
        )}
        {canManageEpisodes ? <CreateCareEpisodeForm patientRef={patientRef} /> : null}

        <nav aria-label="Abas do paciente" className="state-actions">
          <Link
            className={activeTab === "resumo" ? "button" : "button button--secondary"}
            href={`/painel/assistencia/pacientes/${patientRef}?tab=resumo`}
          >
            Resumo clínico
          </Link>
          <Link
            className={activeTab === "evolucoes" ? "button" : "button button--secondary"}
            href={`/painel/assistencia/pacientes/${patientRef}?tab=evolucoes`}
          >
            Evoluções
          </Link>
          <Link
            className={activeTab === "episodios" ? "button" : "button button--secondary"}
            href={`/painel/assistencia/pacientes/${patientRef}?tab=episodios`}
          >
            Episódios
          </Link>
          <Link
            className={activeTab === "dados" ? "button" : "button button--secondary"}
            href={`/painel/assistencia/pacientes/${patientRef}?tab=dados`}
          >
            Dados cadastrais
          </Link>
        </nav>

        {activeTab === "resumo" ? await renderSummaryTab(patientRef) : null}
        {activeTab === "evolucoes"
          ? await renderNotesTab(patientRef, currentEpisode, canManagePatient)
          : null}
        {activeTab === "episodios" ? renderEpisodesTab(episodes, patientRef, canManageEpisodes) : null}
        {activeTab === "dados" ? renderDataTab(patient) : null}

        <StateActions />
      </div>
    </section>
  );
}

async function renderSummaryTab(patientRef: string) {
  const summaryResult = await resolvePatientClinicalSummary(patientRef);

  if (summaryResult.status !== "allowed") {
    return <p>Resumo clínico indisponível.</p>;
  }

  const { summary } = summaryResult;

  if (summary.currentEpisode === null) {
    return <p>Sem episódio assistencial para resumir.</p>;
  }

  return (
    <div>
      <h3>Atividade do episódio</h3>
      <p>
        {EPISODE_STATUS_LABEL[summary.currentEpisode.status]} · aberto em{" "}
        {formatDateTime(summary.currentEpisode.openedAt)}
      </p>
      <p>
        Evoluções finalizadas: {summary.totalFinalized} (médicas: {summary.medicineFinalizedCount},
        enfermagem: {summary.nursingFinalizedCount}, multiprofissionais:{" "}
        {summary.multiprofessionalFinalizedCount}) · rascunhos pendentes: {summary.draftCount}
      </p>

      <h3>Última evolução médica finalizada</h3>
      {summary.lastMedicineNote === null ? (
        <p>Nenhuma evolução médica finalizada neste episódio.</p>
      ) : (
        <p>
          {formatDateTime(summary.lastMedicineNote.createdAt)} ·{" "}
          {summary.lastMedicineNote.authorDisplayName ?? "Autor não disponível"} ·{" "}
          {NOTE_KIND_LABEL[summary.lastMedicineNote.noteKind]} ·{" "}
          <Link href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastMedicineNote.managementRef}`}>
            Visualizar
          </Link>
        </p>
      )}

      <h3>Última evolução de enfermagem finalizada</h3>
      {summary.lastNursingNote === null ? (
        <p>Nenhuma evolução de enfermagem finalizada neste episódio.</p>
      ) : (
        <p>
          {formatDateTime(summary.lastNursingNote.createdAt)} ·{" "}
          {summary.lastNursingNote.authorDisplayName ?? "Autor não disponível"} ·{" "}
          {NOTE_KIND_LABEL[summary.lastNursingNote.noteKind]} ·{" "}
          <Link href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastNursingNote.managementRef}`}>
            Visualizar
          </Link>
        </p>
      )}

      <h3>Última evolução multiprofissional finalizada</h3>
      {summary.lastMultiprofessionalNote === null ? (
        <p>Nenhuma evolução multiprofissional finalizada neste episódio.</p>
      ) : (
        <p>
          {formatDateTime(summary.lastMultiprofessionalNote.createdAt)} ·{" "}
          {summary.lastMultiprofessionalNote.authorDisplayName ?? "Autor não disponível"} ·{" "}
          {NOTE_KIND_LABEL[summary.lastMultiprofessionalNote.noteKind]} ·{" "}
          <Link
            href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${summary.lastMultiprofessionalNote.managementRef}`}
          >
            Visualizar
          </Link>
        </p>
      )}
    </div>
  );
}

async function renderNotesTab(
  patientRef: string,
  currentEpisode: { managementRef: string; status: EpisodeStatus } | null,
  canManagePatient: boolean,
) {
  void canManagePatient;

  if (currentEpisode === null) {
    return <p>Sem episódio assistencial para exibir evoluções.</p>;
  }

  const notesResult = await resolveEpisodeClinicalNotes(currentEpisode.managementRef);

  if (notesResult.status !== "allowed") {
    return <p>Evoluções indisponíveis.</p>;
  }

  return (
    <div>
      {notesResult.notes.length === 0 ? (
        <p>Nenhuma evolução registrada neste episódio.</p>
      ) : (
        <ul className="referral-list">
          {notesResult.notes.map((note) => (
            <li className="referral-item" key={note.managementRef}>
              <Link
                className="referral-item__name"
                href={`/painel/assistencia/pacientes/${patientRef}/evolucoes/${note.managementRef}`}
              >
                {NOTE_KIND_LABEL[note.noteKind]}
              </Link>{" "}
              <span>
                {note.status === "draft" ? "RASCUNHO" : "Finalizada"} ·{" "}
                {formatDateTime(note.createdAt)} · {note.authorDisplayName ?? "Autor não disponível"}
              </span>
              {note.preview !== null ? <p>{note.preview}</p> : null}
            </li>
          ))}
        </ul>
      )}

      {notesResult.canManage && notesResult.episodeStatus === "open" ? (
        <>
          <h3>Nova evolução</h3>
          <CreateClinicalNoteForm episodeRef={currentEpisode.managementRef} patientRef={patientRef} />
        </>
      ) : null}
    </div>
  );
}

function renderEpisodesTab(
  episodes: { managementRef: string; status: EpisodeStatus; openedAt: string; closedAt: string | null; finalizedNoteCount: number; draftNoteCount: number }[],
  patientRef: string,
  canManageEpisodes: boolean,
) {
  if (episodes.length === 0) {
    return <p>Nenhum episódio assistencial registrado para este paciente.</p>;
  }

  return (
    <ul className="referral-list">
      {episodes.map((episode, index) => (
        <li className="referral-item" key={episode.managementRef}>
          <span className="referral-item__name">Episódio {episodes.length - index}</span>{" "}
          <span>{EPISODE_STATUS_LABEL[episode.status]}</span>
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
        </li>
      ))}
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
