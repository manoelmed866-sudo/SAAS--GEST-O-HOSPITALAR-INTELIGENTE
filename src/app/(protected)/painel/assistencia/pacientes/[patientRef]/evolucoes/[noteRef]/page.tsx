import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";
import { requirePortalAccess } from "@/lib/auth/access";
import { type NoteDiscipline, type NoteKind, resolveClinicalNoteDetail } from "@/lib/auth/clinical-notes";
import { CreateAddendumForm, FinalizeNoteControl, UpdateDraftForm } from "./note-controls";

// Sprint 07 - Visualizacao/edicao de uma evolucao clinica
//
// A pagina aplica requirePortalAccess() e delega TUDO a
// resolveClinicalNoteDetail(noteRef): contexto, capacidade e a leitura sob
// RLS. noteRef e SEMPRE a referencia opaca; nenhum UUID interno aparece em
// URL, HTML ou FormData. Nota finalizada e somente leitura + adendos; nota em
// rascunho e editavel + finalizavel.

export const dynamic = "force-dynamic";

const DISCIPLINE_LABEL: Record<NoteDiscipline, string> = {
  medicine: "Medicina",
  nursing: "Enfermagem",
  physiotherapy: "Fisioterapia",
  nutrition: "Nutrição",
  psychology: "Psicologia",
  pharmacy: "Farmácia",
  social_work: "Serviço social",
  speech_therapy: "Fonoaudiologia",
  occupational_therapy: "Terapia ocupacional",
  other: "Outra",
};

const NOTE_KIND_LABEL: Record<NoteKind, string> = {
  daily_progress: "Evolução diária",
  admission_note: "Nota de admissão",
  reassessment: "Reavaliação",
  interconsultation: "Interconsulta",
  general_note: "Nota geral",
};

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("pt-BR");
}

function StateActions({ patientRef }: { patientRef: string }) {
  return (
    <div className="state-actions">
      <Link className="button button--secondary" href={`/painel/assistencia/pacientes/${patientRef}?tab=evolucoes`}>
        Voltar às evoluções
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

export default async function ClinicalNoteDetailPage({
  params,
}: {
  params: Promise<{ patientRef: string; noteRef: string }>;
}) {
  await requirePortalAccess();
  const { patientRef, noteRef } = await params;
  const result = await resolveClinicalNoteDetail(noteRef);

  if (result.status === "denied") {
    return (
      <section className="state-page" aria-labelledby="note-denied-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="note-denied-title">Sem permissão para visualizar esta evolução</h1>
          <StateActions patientRef={patientRef} />
        </div>
      </section>
    );
  }

  if (result.status === "not_found") {
    return (
      <section className="state-page" aria-labelledby="note-not-found-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="note-not-found-title">Evolução não encontrada</h1>
          <StateActions patientRef={patientRef} />
        </div>
      </section>
    );
  }

  if (result.status === "absent" || result.status === "invalid") {
    return (
      <section className="state-page" aria-labelledby="note-context-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="note-context-title">Selecione o hospital para continuar</h1>
          <div className="state-actions">
            <Link className="button button--secondary" href="/painel/selecionar-contexto">
              Selecionar hospital
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (result.status === "error") {
    return (
      <section className="state-page" aria-labelledby="note-error-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="note-error-title">Não foi possível carregar a evolução</h1>
          <p>Ocorreu uma falha temporária. Tente novamente em instantes.</p>
          <StateActions patientRef={patientRef} />
        </div>
      </section>
    );
  }

  const { note, canManage } = result;

  return (
    <section className="state-page" aria-labelledby="note-title">
      <div className="state-panel">
        <p className="eyebrow">Assistência</p>
        <h1 id="note-title">{NOTE_KIND_LABEL[note.noteKind]}</h1>
        <p>
          Disciplina: {DISCIPLINE_LABEL[note.discipline]} · Autor:{" "}
          {note.authorDisplayName ?? "Não disponível"} · Criada em {formatDateTime(note.createdAt)}
        </p>
        {note.status === "finalized" && note.finalizedAt !== null ? (
          <p>
            Finalizada em {formatDateTime(note.finalizedAt)} por{" "}
            {note.finalizedByDisplayName ?? "Não disponível"}
          </p>
        ) : (
          <p>RASCUNHO</p>
        )}

        {note.status === "finalized" ? (
          <div>
            {note.format === "free_text" ? (
              <p>{note.content}</p>
            ) : (
              <>
                {note.subjective !== null ? <p>Subjetivo: {note.subjective}</p> : null}
                {note.objective !== null ? <p>Objetivo: {note.objective}</p> : null}
                {note.assessment !== null ? <p>Avaliação: {note.assessment}</p> : null}
                {note.plan !== null ? <p>Plano: {note.plan}</p> : null}
              </>
            )}
          </div>
        ) : (
          canManage && (
            <>
              <UpdateDraftForm
                assessment={note.assessment}
                content={note.content}
                format={note.format}
                noteRef={note.managementRef}
                objective={note.objective}
                plan={note.plan}
                subjective={note.subjective}
              />
              <FinalizeNoteControl noteRef={note.managementRef} />
            </>
          )
        )}

        <h2>Adendos / retificações</h2>
        {note.addenda.length === 0 ? (
          <p>Nenhum adendo registrado.</p>
        ) : (
          <ul className="referral-list">
            {note.addenda.map((addendum) => (
              <li className="referral-item" key={addendum.managementRef}>
                <p>{addendum.content}</p>
                <p>
                  {formatDateTime(addendum.createdAt)} ·{" "}
                  {addendum.authorDisplayName ?? "Autor não disponível"}
                </p>
              </li>
            ))}
          </ul>
        )}
        {canManage && note.status === "finalized" ? (
          <CreateAddendumForm noteRef={note.managementRef} patientRef={patientRef} />
        ) : null}

        <StateActions patientRef={patientRef} />
      </div>
    </section>
  );
}
