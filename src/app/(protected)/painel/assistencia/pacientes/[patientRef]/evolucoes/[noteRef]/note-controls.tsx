"use client";

import { useActionState, useState } from "react";
import {
  type ClinicalMutationState,
  createClinicalNoteAddendumAction,
  finalizeClinicalNoteAction,
  updateClinicalNoteDraftAction,
} from "../../../actions";

// Sprint 07 - Controles cliente da evolucao clinica (rascunho, finalizacao,
// adendo)
//
// Envia SOMENTE noteRef/patientRef (referencias opacas) e o conteudo do
// campo correspondente. Nenhum hospitalId, organizationId, UUID, papel ou
// permissao trafega pelo navegador. Finalizacao exige confirmacao explicita
// inline: "Após finalizar, o conteúdo original não poderá ser alterado.
// Correções deverão ser registradas por adendo."

const INITIAL_STATE: ClinicalMutationState = { status: "idle" };

function MutationMessage({ state }: { state: ClinicalMutationState }) {
  if (state.status === "idle") {
    return null;
  }

  return (
    <p aria-live="polite" role="status">
      {state.message}
    </p>
  );
}

export function UpdateDraftForm({
  noteRef,
  format,
  content,
  subjective,
  objective,
  assessment,
  plan,
}: {
  noteRef: string;
  format: "free_text" | "soap";
  content: string | null;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
}) {
  const [state, formAction, isPending] = useActionState(
    updateClinicalNoteDraftAction,
    INITIAL_STATE,
  );

  return (
    <form action={formAction} className="referral-form">
      <input name="noteRef" type="hidden" value={noteRef} />
      <input name="format" type="hidden" value={format} />
      {format === "free_text" ? (
        <label>
          Conteúdo da evolução
          <textarea
            defaultValue={content ?? ""}
            disabled={isPending}
            maxLength={20000}
            name="content"
            rows={6}
          />
        </label>
      ) : (
        <>
          <label>
            Subjetivo
            <textarea
              defaultValue={subjective ?? ""}
              disabled={isPending}
              maxLength={20000}
              name="subjective"
              rows={3}
            />
          </label>
          <label>
            Objetivo
            <textarea
              defaultValue={objective ?? ""}
              disabled={isPending}
              maxLength={20000}
              name="objective"
              rows={3}
            />
          </label>
          <label>
            Avaliação
            <textarea
              defaultValue={assessment ?? ""}
              disabled={isPending}
              maxLength={20000}
              name="assessment"
              rows={3}
            />
          </label>
          <label>
            Plano
            <textarea
              defaultValue={plan ?? ""}
              disabled={isPending}
              maxLength={20000}
              name="plan"
              rows={3}
            />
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

export function FinalizeNoteControl({ noteRef }: { noteRef: string }) {
  const [state, formAction, isPending] = useActionState(finalizeClinicalNoteAction, INITIAL_STATE);
  const [isConfirming, setIsConfirming] = useState(false);

  if (!isConfirming) {
    return (
      <div className="referral-item__controls">
        <button
          className="button"
          disabled={isPending}
          onClick={() => setIsConfirming(true)}
          type="button"
        >
          Finalizar evolução
        </button>
        <MutationMessage state={state} />
      </div>
    );
  }

  return (
    <div className="referral-item__controls">
      <form action={formAction} onSubmit={() => setIsConfirming(false)}>
        <input name="noteRef" type="hidden" value={noteRef} />
        <p>
          Após finalizar, o conteúdo original não poderá ser alterado. Correções
          deverão ser registradas por adendo.
        </p>
        <button className="button" disabled={isPending} type="submit">
          Confirmar finalização
        </button>
        <button
          className="button button--secondary"
          disabled={isPending}
          onClick={() => setIsConfirming(false)}
          type="button"
        >
          Cancelar
        </button>
      </form>
      <MutationMessage state={state} />
    </div>
  );
}

export function CreateAddendumForm({
  noteRef,
  patientRef,
}: {
  noteRef: string;
  patientRef: string;
}) {
  const [state, formAction, isPending] = useActionState(
    createClinicalNoteAddendumAction,
    INITIAL_STATE,
  );

  return (
    <form action={formAction} className="referral-form">
      <input name="noteRef" type="hidden" value={noteRef} />
      <input name="patientRef" type="hidden" value={patientRef} />
      <label>
        Adendo / retificação
        <textarea disabled={isPending} maxLength={20000} name="content" required rows={4} />
      </label>
      <button className="button" disabled={isPending} type="submit">
        Adicionar adendo
      </button>
      <MutationMessage state={state} />
    </form>
  );
}
