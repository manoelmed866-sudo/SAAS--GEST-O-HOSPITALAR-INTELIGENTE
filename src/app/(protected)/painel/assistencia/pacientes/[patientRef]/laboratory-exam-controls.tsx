"use client";

import { useActionState, useState } from "react";
import {
  type LaboratoryExamMutationState,
  cancelLaboratoryOrderAction,
  createLaboratoryOrderAction,
  createLaboratoryResultAction,
  createLaboratoryResultCorrectionAction,
  markLaboratoryOrderCollectedAction,
} from "./laboratory-exam-actions";

// Sprint 11 - Controles cliente de exames laboratoriais e resultados
//
// Envia SOMENTE referencias opacas (episodeRef/patientRef/orderRef/itemRef/
// correctsResultRef) e valores de formulario. Nenhum hospitalId,
// organizationId, UUID, papel ou permissao trafega pelo navegador. Correcao
// NUNCA edita: abre um novo formulario pre-preenchido apenas como
// conveniencia visual, que gera um NOVO registro ao salvar.

const INITIAL_STATE: LaboratoryExamMutationState = { status: "idle" };

function MutationMessage({ state }: { state: LaboratoryExamMutationState }) {
  if (state.status === "idle") {
    return null;
  }

  return (
    <p aria-live="polite" role="status">
      {state.message}
    </p>
  );
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// === Solicitar exame (itens dinamicos) ==========================================

export function CreateLaboratoryOrderForm({
  episodeRef,
  patientRef,
}: {
  episodeRef: string;
  patientRef: string;
}) {
  const [state, formAction, isPending] = useActionState(createLaboratoryOrderAction, INITIAL_STATE);
  const [itemCount, setItemCount] = useState(1);

  return (
    <details className="referral-form">
      <summary>+ Solicitar exame</summary>
      <form action={formAction}>
        <input name="episodeRef" type="hidden" value={episodeRef} />
        <input name="patientRef" type="hidden" value={patientRef} />

        {Array.from({ length: itemCount }, (_, index) => (
          <fieldset key={index}>
            <legend>Item {index + 1}</legend>
            <label>
              Nome do exame
              <input disabled={isPending} name="examName" type="text" />
            </label>
            <label>
              Código local (opcional)
              <input disabled={isPending} name="localCode" type="text" />
            </label>
            <label>
              Tipo de amostra (opcional)
              <input disabled={isPending} name="specimenType" type="text" />
            </label>
          </fieldset>
        ))}

        <button
          className="button button--secondary"
          disabled={isPending}
          onClick={() => setItemCount((count) => count + 1)}
          type="button"
        >
          + Adicionar item
        </button>
        <button className="button" disabled={isPending} type="submit">
          Solicitar
        </button>
        <MutationMessage state={state} />
      </form>
    </details>
  );
}

// === Registrar coleta / Cancelar solicitação ====================================

export function MarkOrderCollectedControl({ orderRef, patientRef }: { orderRef: string; patientRef: string }) {
  const [state, formAction, isPending] = useActionState(markLaboratoryOrderCollectedAction, INITIAL_STATE);

  return (
    <form action={formAction} className="referral-item__controls">
      <input name="orderRef" type="hidden" value={orderRef} />
      <input name="patientRef" type="hidden" value={patientRef} />
      <button className="button button--secondary" disabled={isPending} type="submit">
        Registrar coleta
      </button>
      <MutationMessage state={state} />
    </form>
  );
}

export function CancelOrderControl({ orderRef, patientRef }: { orderRef: string; patientRef: string }) {
  const [state, formAction, isPending] = useActionState(cancelLaboratoryOrderAction, INITIAL_STATE);

  return (
    <form action={formAction} className="referral-item__controls">
      <input name="orderRef" type="hidden" value={orderRef} />
      <input name="patientRef" type="hidden" value={patientRef} />
      <button className="button button--secondary" disabled={isPending} type="submit">
        Cancelar solicitação
      </button>
      <MutationMessage state={state} />
    </form>
  );
}

// === Registrar resultado (numérico ou texto) e sua correção ====================

export type LaboratoryResultFormDefaults = {
  resultedAt?: string;
  resultType: "numeric" | "text";
  numericValue: number | null;
  textValue: string | null;
  unit: string | null;
  referenceRangeText: string | null;
  sourceFlag: string | null;
  status: "preliminary" | "final";
};

const EMPTY_RESULT_DEFAULTS: LaboratoryResultFormDefaults = {
  resultType: "numeric",
  numericValue: null,
  textValue: null,
  unit: null,
  referenceRangeText: null,
  sourceFlag: null,
  status: "final",
};

function ResultFormFields({
  defaults,
  isPending,
}: {
  defaults: LaboratoryResultFormDefaults;
  isPending: boolean;
}) {
  const [resultType, setResultType] = useState<"numeric" | "text">(defaults.resultType);
  const [resultedAt] = useState(() => defaults.resultedAt ?? toDatetimeLocalValue(new Date()));

  return (
    <>
      <label>
        Data/hora do resultado
        <input disabled={isPending} name="resultedAt" required type="datetime-local" defaultValue={resultedAt} />
      </label>

      <label>
        Tipo
        <select
          disabled={isPending}
          name="resultType"
          onChange={(event) => setResultType(event.target.value as "numeric" | "text")}
          value={resultType}
        >
          <option value="numeric">Numérico</option>
          <option value="text">Texto</option>
        </select>
      </label>

      {resultType === "numeric" ? (
        <>
          <label>
            Valor
            <input
              defaultValue={defaults.numericValue ?? ""}
              disabled={isPending}
              inputMode="decimal"
              name="numericValue"
              required
              step="any"
              type="number"
            />
          </label>
          <label>
            Unidade
            <input defaultValue={defaults.unit ?? ""} disabled={isPending} name="unit" type="text" />
          </label>
        </>
      ) : (
        <label>
          Resultado (texto)
          <textarea defaultValue={defaults.textValue ?? ""} disabled={isPending} name="textValue" required />
        </label>
      )}

      <label>
        Faixa de referência informada pelo laboratório (opcional)
        <input
          defaultValue={defaults.referenceRangeText ?? ""}
          disabled={isPending}
          name="referenceRangeText"
          type="text"
        />
      </label>
      <label>
        Flag informada pelo laboratório (opcional)
        <input defaultValue={defaults.sourceFlag ?? ""} disabled={isPending} name="sourceFlag" type="text" />
      </label>
      <label>
        Status
        <select disabled={isPending} name="status" defaultValue={defaults.status}>
          <option value="preliminary">Preliminar</option>
          <option value="final">Final</option>
        </select>
      </label>
    </>
  );
}

export function CreateLaboratoryResultForm({
  orderRef,
  itemRef,
  patientRef,
}: {
  orderRef: string;
  itemRef: string;
  patientRef: string;
}) {
  const [state, formAction, isPending] = useActionState(createLaboratoryResultAction, INITIAL_STATE);

  return (
    <details className="referral-form">
      <summary>+ Registrar resultado</summary>
      <form action={formAction}>
        <input name="orderRef" type="hidden" value={orderRef} />
        <input name="itemRef" type="hidden" value={itemRef} />
        <input name="patientRef" type="hidden" value={patientRef} />
        <ResultFormFields defaults={EMPTY_RESULT_DEFAULTS} isPending={isPending} />
        <button className="button" disabled={isPending} type="submit">
          Registrar
        </button>
        <MutationMessage state={state} />
      </form>
    </details>
  );
}

export function CorrectLaboratoryResultControl({
  orderRef,
  itemRef,
  patientRef,
  resultRef,
  defaults,
}: {
  orderRef: string;
  itemRef: string;
  patientRef: string;
  resultRef: string;
  defaults: LaboratoryResultFormDefaults;
}) {
  const [state, formAction, isPending] = useActionState(createLaboratoryResultCorrectionAction, INITIAL_STATE);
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
          Corrigir resultado
        </button>
        <MutationMessage state={state} />
      </div>
    );
  }

  return (
    <form action={formAction} className="referral-form">
      <input name="orderRef" type="hidden" value={orderRef} />
      <input name="itemRef" type="hidden" value={itemRef} />
      <input name="patientRef" type="hidden" value={patientRef} />
      <input name="correctsResultRef" type="hidden" value={resultRef} />
      <p>Correção de resultado anterior. O resultado original é preservado.</p>
      <ResultFormFields defaults={defaults} isPending={isPending} />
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
