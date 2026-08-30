"use client";

import { useActionState, useState } from "react";
import {
  type VitalSignMutationState,
  createVitalSignCorrectionAction,
  createVitalSignRecordAction,
} from "./vital-sign-actions";

// Sprint 10 - Controles cliente de sinais vitais (registro e correcao)
//
// Envia SOMENTE referencias opacas (episodeRef/patientRef/correctsRecordRef)
// e valores de formulario. Nenhum hospitalId, organizationId, UUID, papel ou
// permissao trafega pelo navegador. Registro parcial e permitido (nenhum
// campo e obrigatorio individualmente); a validacao de "ao menos um
// parametro" e feita no servidor/banco. Correcao NUNCA edita: abre um novo
// formulario pre-preenchido apenas como conveniencia visual, que gera um
// NOVO registro ao salvar.

const INITIAL_STATE: VitalSignMutationState = { status: "idle" };

export type VitalSignFormDefaults = {
  recordedAt?: string;
  systolicBp: number | null;
  diastolicBp: number | null;
  meanArterialPressure: number | null;
  heartRate: number | null;
  respiratoryRate: number | null;
  oxygenSaturation: number | null;
  temperature: number | null;
  capillaryGlucose: number | null;
  painScore: number | null;
  glasgowTotal: number | null;
};

function numberToInputValue(value: number | null): string {
  return value === null ? "" : String(value);
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function MutationMessage({ state }: { state: VitalSignMutationState }) {
  if (state.status === "idle") {
    return null;
  }

  return (
    <p aria-live="polite" role="status">
      {state.message}
    </p>
  );
}

function VitalSignFormFields({
  defaults,
  isPending,
}: {
  defaults: VitalSignFormDefaults;
  isPending: boolean;
}) {
  // Preenche a data/hora atual apenas na primeira renderizacao do formulario
  // de NOVO registro (formularios de correcao ja recebem recordedAt via
  // defaults e nao devem ser sobrescritos). Inicializador preguicoso: roda
  // uma unica vez, nunca dentro de um efeito.
  const [recordedAt, setRecordedAt] = useState(
    () => defaults.recordedAt ?? toDatetimeLocalValue(new Date()),
  );

  return (
    <>
      <label>
        Data/hora da aferição
        <input
          disabled={isPending}
          name="recordedAt"
          onChange={(event) => setRecordedAt(event.target.value)}
          required
          type="datetime-local"
          value={recordedAt}
        />
      </label>

      <fieldset>
        <legend>Hemodinâmica</legend>
        <label>
          PAS (mmHg)
          <input
            defaultValue={numberToInputValue(defaults.systolicBp)}
            disabled={isPending}
            inputMode="numeric"
            name="systolicBp"
            type="number"
          />
        </label>
        <label>
          PAD (mmHg)
          <input
            defaultValue={numberToInputValue(defaults.diastolicBp)}
            disabled={isPending}
            inputMode="numeric"
            name="diastolicBp"
            type="number"
          />
        </label>
        <label>
          PAM medida (mmHg)
          <input
            defaultValue={numberToInputValue(defaults.meanArterialPressure)}
            disabled={isPending}
            inputMode="numeric"
            name="meanArterialPressure"
            type="number"
          />
        </label>
        <label>
          FC (bpm)
          <input
            defaultValue={numberToInputValue(defaults.heartRate)}
            disabled={isPending}
            inputMode="numeric"
            name="heartRate"
            type="number"
          />
        </label>
      </fieldset>

      <fieldset>
        <legend>Respiratório</legend>
        <label>
          FR (irpm)
          <input
            defaultValue={numberToInputValue(defaults.respiratoryRate)}
            disabled={isPending}
            inputMode="numeric"
            name="respiratoryRate"
            type="number"
          />
        </label>
        <label>
          SpO₂ (%)
          <input
            defaultValue={numberToInputValue(defaults.oxygenSaturation)}
            disabled={isPending}
            inputMode="decimal"
            name="oxygenSaturation"
            step="0.1"
            type="number"
          />
        </label>
      </fieldset>

      <fieldset>
        <legend>Geral</legend>
        <label>
          Temperatura (°C)
          <input
            defaultValue={numberToInputValue(defaults.temperature)}
            disabled={isPending}
            inputMode="decimal"
            name="temperature"
            step="0.1"
            type="number"
          />
        </label>
        <label>
          Glicemia capilar (mg/dL)
          <input
            defaultValue={numberToInputValue(defaults.capillaryGlucose)}
            disabled={isPending}
            inputMode="numeric"
            name="capillaryGlucose"
            type="number"
          />
        </label>
        <label>
          Dor (0-10)
          <input
            defaultValue={numberToInputValue(defaults.painScore)}
            disabled={isPending}
            inputMode="numeric"
            max={10}
            min={0}
            name="painScore"
            type="number"
          />
        </label>
        <label>
          Glasgow total (3-15)
          <input
            defaultValue={numberToInputValue(defaults.glasgowTotal)}
            disabled={isPending}
            inputMode="numeric"
            max={15}
            min={3}
            name="glasgowTotal"
            type="number"
          />
        </label>
      </fieldset>
    </>
  );
}

const EMPTY_DEFAULTS: VitalSignFormDefaults = {
  systolicBp: null,
  diastolicBp: null,
  meanArterialPressure: null,
  heartRate: null,
  respiratoryRate: null,
  oxygenSaturation: null,
  temperature: null,
  capillaryGlucose: null,
  painScore: null,
  glasgowTotal: null,
};

export function CreateVitalSignForm({
  episodeRef,
  patientRef,
}: {
  episodeRef: string;
  patientRef: string;
}) {
  const [state, formAction, isPending] = useActionState(createVitalSignRecordAction, INITIAL_STATE);

  return (
    <details className="referral-form">
      <summary>+ Registrar sinais vitais</summary>
      <form action={formAction}>
        <input name="episodeRef" type="hidden" value={episodeRef} />
        <input name="patientRef" type="hidden" value={patientRef} />
        <VitalSignFormFields defaults={EMPTY_DEFAULTS} isPending={isPending} />
        <button className="button" disabled={isPending} type="submit">
          Registrar
        </button>
        <MutationMessage state={state} />
      </form>
    </details>
  );
}

export function CorrectVitalSignControl({
  episodeRef,
  patientRef,
  recordRef,
  defaults,
}: {
  episodeRef: string;
  patientRef: string;
  recordRef: string;
  defaults: VitalSignFormDefaults;
}) {
  const [state, formAction, isPending] = useActionState(createVitalSignCorrectionAction, INITIAL_STATE);
  const [isCorrecting, setIsCorrecting] = useState(false);

  if (!isCorrecting) {
    return (
      <div className="referral-item__controls">
        <button
          className="button button--secondary"
          disabled={isPending}
          onClick={() => setIsCorrecting(true)}
          type="button"
        >
          Corrigir registro
        </button>
        <MutationMessage state={state} />
      </div>
    );
  }

  return (
    <form action={formAction} className="referral-form">
      <input name="episodeRef" type="hidden" value={episodeRef} />
      <input name="patientRef" type="hidden" value={patientRef} />
      <input name="correctsRecordRef" type="hidden" value={recordRef} />
      <p>Correção de registro anterior. O registro original é preservado.</p>
      <VitalSignFormFields defaults={defaults} isPending={isPending} />
      <button className="button" disabled={isPending} type="submit">
        Salvar correção
      </button>
      <button
        className="button button--secondary"
        disabled={isPending}
        onClick={() => setIsCorrecting(false)}
        type="button"
      >
        Cancelar
      </button>
      <MutationMessage state={state} />
    </form>
  );
}
