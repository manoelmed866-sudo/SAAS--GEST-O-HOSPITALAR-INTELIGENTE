"use client";

import { useActionState, useState } from "react";
import {
  type ClinicalMutationState,
  closeCareEpisodeAction,
  createCareEpisodeAction,
} from "../actions";

// Sprint 07 - Controles cliente de episodio assistencial
//
// Envia SOMENTE referencias opacas (patientRef/episodeRef). Nenhum
// hospitalId, organizationId, UUID, papel ou permissao trafega pelo
// navegador. Fechamento exige confirmacao explicita inline; nao ha reabertura.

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

export function CreateCareEpisodeForm({ patientRef }: { patientRef: string }) {
  const [state, formAction, isPending] = useActionState(createCareEpisodeAction, INITIAL_STATE);

  return (
    <form action={formAction}>
      <input name="patientRef" type="hidden" value={patientRef} />
      <button className="button button--secondary" disabled={isPending} type="submit">
        + Novo episódio
      </button>
      <MutationMessage state={state} />
    </form>
  );
}

export function EpisodeCloseControl({
  episodeRef,
  patientRef,
}: {
  episodeRef: string;
  patientRef: string;
}) {
  const [state, formAction, isPending] = useActionState(closeCareEpisodeAction, INITIAL_STATE);
  const [isConfirming, setIsConfirming] = useState(false);

  if (!isConfirming) {
    return (
      <div className="referral-item__controls">
        <button
          className="button button--secondary"
          disabled={isPending}
          onClick={() => setIsConfirming(true)}
          type="button"
        >
          Encerrar episódio
        </button>
        <MutationMessage state={state} />
      </div>
    );
  }

  return (
    <div className="referral-item__controls">
      <form action={formAction} onSubmit={() => setIsConfirming(false)}>
        <input name="episodeRef" type="hidden" value={episodeRef} />
        <input name="patientRef" type="hidden" value={patientRef} />
        <p>Após encerrar, o episódio não poderá ser reaberto.</p>
        <button className="button" disabled={isPending} type="submit">
          Confirmar encerramento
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
