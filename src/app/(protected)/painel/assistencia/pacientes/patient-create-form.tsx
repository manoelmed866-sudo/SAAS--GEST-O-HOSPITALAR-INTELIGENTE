"use client";

import { useActionState } from "react";
import { type ClinicalMutationState, createHospitalPatientAction } from "./actions";

// Sprint 07 - Formulario cliente de cadastro minimo de paciente
//
// Envia SOMENTE campos de cadastro (nome, nome preferido, nascimento,
// prontuario local). Nenhum hospitalId, organizationId, UUID, papel ou
// permissao trafega pelo navegador. Em caso de sucesso, o servidor
// redireciona para a pagina do novo paciente.

const INITIAL_STATE: ClinicalMutationState = { status: "idle" };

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

export function CreateHospitalPatientForm() {
  const [state, formAction, isPending] = useActionState(
    createHospitalPatientAction,
    INITIAL_STATE,
  );

  return (
    <form action={formAction} className="referral-form">
      <label>
        Nome completo
        <input disabled={isPending} maxLength={160} name="fullName" required type="text" />
      </label>
      <label>
        Nome preferido (opcional)
        <input disabled={isPending} maxLength={160} name="preferredName" type="text" />
      </label>
      <label>
        Data de nascimento (opcional)
        <input disabled={isPending} name="birthDate" type="date" />
      </label>
      <label>
        Prontuário local (opcional)
        <input disabled={isPending} maxLength={60} name="localRecordNumber" type="text" />
      </label>
      <button className="button" disabled={isPending} type="submit">
        Cadastrar paciente
      </button>
      <MutationMessage state={state} />
    </form>
  );
}
