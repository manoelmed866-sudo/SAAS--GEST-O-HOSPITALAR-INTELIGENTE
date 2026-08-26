"use client";

import { useActionState, useState } from "react";
import { type ClinicalMutationState, createClinicalNoteAction } from "../actions";

// Sprint 07 - Formulario cliente de nova evolucao clinica
//
// Envia episodeRef/patientRef (referencias opacas), disciplina, tipo,
// formato e o conteudo (texto livre OU campos SOAP, conforme o formato
// escolhido). Nenhum hospitalId, organizationId, UUID, papel ou permissao
// trafega pelo navegador. Ao salvar, a evolucao nasce em rascunho; a
// finalizacao acontece na pagina de visualizacao da evolucao, com
// confirmacao explicita, pois e irreversivel.

const INITIAL_STATE: ClinicalMutationState = { status: "idle" };

const DISCIPLINE_OPTIONS: { value: string; label: string }[] = [
  { value: "medicine", label: "Medicina" },
  { value: "nursing", label: "Enfermagem" },
  { value: "physiotherapy", label: "Fisioterapia" },
  { value: "nutrition", label: "Nutrição" },
  { value: "psychology", label: "Psicologia" },
  { value: "pharmacy", label: "Farmácia" },
  { value: "social_work", label: "Serviço social" },
  { value: "speech_therapy", label: "Fonoaudiologia" },
  { value: "occupational_therapy", label: "Terapia ocupacional" },
  { value: "other", label: "Outra" },
];

const NOTE_KIND_OPTIONS: { value: string; label: string }[] = [
  { value: "daily_progress", label: "Evolução diária" },
  { value: "admission_note", label: "Nota de admissão" },
  { value: "reassessment", label: "Reavaliação" },
  { value: "interconsultation", label: "Interconsulta" },
  { value: "general_note", label: "Nota geral" },
];

function MutationMessage({ state }: { state: ClinicalMutationState }) {
  if (state.status === "idle" || state.status === "success") {
    return null;
  }

  return (
    <p aria-live="polite" role="status">
      {state.message}
    </p>
  );
}

export function CreateClinicalNoteForm({
  episodeRef,
  patientRef,
}: {
  episodeRef: string;
  patientRef: string;
}) {
  const [state, formAction, isPending] = useActionState(createClinicalNoteAction, INITIAL_STATE);
  const [format, setFormat] = useState<"free_text" | "soap">("free_text");

  return (
    <form action={formAction} className="referral-form">
      <input name="episodeRef" type="hidden" value={episodeRef} />
      <input name="patientRef" type="hidden" value={patientRef} />
      <label>
        Disciplina
        <select defaultValue="" disabled={isPending} name="discipline" required>
          <option disabled value="">
            Selecione a disciplina
          </option>
          {DISCIPLINE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Tipo de registro
        <select defaultValue="" disabled={isPending} name="noteKind" required>
          <option disabled value="">
            Selecione o tipo
          </option>
          {NOTE_KIND_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Formato
        <select
          disabled={isPending}
          name="format"
          onChange={(event) => setFormat(event.target.value as "free_text" | "soap")}
          value={format}
        >
          <option value="free_text">Texto livre</option>
          <option value="soap">SOAP</option>
        </select>
      </label>

      {format === "free_text" ? (
        <label>
          Conteúdo da evolução
          <textarea disabled={isPending} maxLength={20000} name="content" rows={6} />
        </label>
      ) : (
        <>
          <label>
            Subjetivo
            <textarea disabled={isPending} maxLength={20000} name="subjective" rows={3} />
          </label>
          <label>
            Objetivo
            <textarea disabled={isPending} maxLength={20000} name="objective" rows={3} />
          </label>
          <label>
            Avaliação
            <textarea disabled={isPending} maxLength={20000} name="assessment" rows={3} />
          </label>
          <label>
            Plano
            <textarea disabled={isPending} maxLength={20000} name="plan" rows={3} />
          </label>
        </>
      )}

      <button className="button" disabled={isPending} type="submit">
        Salvar rascunho
      </button>
      <MutationMessage state={state} />
    </form>
  );
}
