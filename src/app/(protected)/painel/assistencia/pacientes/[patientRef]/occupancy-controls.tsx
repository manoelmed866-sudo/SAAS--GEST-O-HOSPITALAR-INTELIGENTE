"use client";

import { useActionState, useState } from "react";
import {
  type OccupancyMutationState,
  assignEpisodeToBedAction,
  releaseEpisodeBedAction,
  transferEpisodeBedAction,
} from "../../ocupacao/actions";

// Sprint 08 - Controles cliente de ocupacao de leito (episodio aberto)
//
// Envia SOMENTE referencias opacas (patientRef/episodeRef/bedRef). Nenhum
// hospitalId, organizationId, UUID, papel ou permissao trafega pelo
// navegador. Liberacao exige confirmacao explicita inline.

const INITIAL_STATE: OccupancyMutationState = { status: "idle" };

export type AvailableBedOption = {
  managementRef: string;
  displayName: string;
  sectorDisplayName: string;
  unitDisplayName: string;
};

function MutationMessage({ state }: { state: OccupancyMutationState }) {
  if (state.status === "idle") {
    return null;
  }

  return (
    <p aria-live="polite" role="status">
      {state.message}
    </p>
  );
}

function BedSelect({ beds }: { beds: AvailableBedOption[] }) {
  return (
    <select name="bedRef" required>
      <option value="">Selecione um leito</option>
      {beds.map((bed) => (
        <option key={bed.managementRef} value={bed.managementRef}>
          {bed.unitDisplayName} · {bed.sectorDisplayName} · {bed.displayName}
        </option>
      ))}
    </select>
  );
}

export function AssignBedForm({
  episodeRef,
  patientRef,
  availableBeds,
}: {
  episodeRef: string;
  patientRef: string;
  availableBeds: AvailableBedOption[];
}) {
  const [state, formAction, isPending] = useActionState(assignEpisodeToBedAction, INITIAL_STATE);

  if (availableBeds.length === 0) {
    return <p>Nenhum leito ativo disponível para atribuição no momento.</p>;
  }

  return (
    <form action={formAction}>
      <input name="episodeRef" type="hidden" value={episodeRef} />
      <input name="patientRef" type="hidden" value={patientRef} />
      <label>
        Leito
        <BedSelect beds={availableBeds} />
      </label>
      <button className="button" disabled={isPending} type="submit">
        Atribuir leito
      </button>
      <MutationMessage state={state} />
    </form>
  );
}

export function TransferBedForm({
  episodeRef,
  patientRef,
  availableBeds,
}: {
  episodeRef: string;
  patientRef: string;
  availableBeds: AvailableBedOption[];
}) {
  const [state, formAction, isPending] = useActionState(transferEpisodeBedAction, INITIAL_STATE);

  if (availableBeds.length === 0) {
    return <p>Nenhum outro leito ativo disponível para transferência no momento.</p>;
  }

  return (
    <form action={formAction}>
      <input name="episodeRef" type="hidden" value={episodeRef} />
      <input name="patientRef" type="hidden" value={patientRef} />
      <label>
        Transferir para
        <select name="targetBedRef" required>
          <option value="">Selecione um leito</option>
          {availableBeds.map((bed) => (
            <option key={bed.managementRef} value={bed.managementRef}>
              {bed.unitDisplayName} · {bed.sectorDisplayName} · {bed.displayName}
            </option>
          ))}
        </select>
      </label>
      <button className="button button--secondary" disabled={isPending} type="submit">
        Transferir
      </button>
      <MutationMessage state={state} />
    </form>
  );
}

export function ReleaseBedControl({
  episodeRef,
  patientRef,
}: {
  episodeRef: string;
  patientRef: string;
}) {
  const [state, formAction, isPending] = useActionState(releaseEpisodeBedAction, INITIAL_STATE);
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
          Liberar leito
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
        <p>O leito ficará livre para nova atribuição.</p>
        <button className="button" disabled={isPending} type="submit">
          Confirmar liberação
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
