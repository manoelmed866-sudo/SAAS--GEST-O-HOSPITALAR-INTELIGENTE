"use client";

import { useActionState, useState } from "react";
import {
  type LaboratoryExamMutationState,
  cancelLaboratoryOrderAction,
  createLaboratoryOrderAction,
  createLaboratoryResultAction,
  createLaboratoryResultCorrectionAction,
  finalizeLaboratoryResultAction,
  markLaboratoryOrderCollectedAction,
} from "./laboratory-exam-actions";

// Sprint 11 / 11B - Controles cliente de exames laboratoriais e resultados
//
// Envia SOMENTE referencias opacas (episodeRef/patientRef/orderRef/itemRef/
// preliminaryResultRef/correctsResultRef) e valores de formulario. Nenhum
// hospitalId, organizationId, UUID, papel ou permissao trafega pelo
// navegador. Um resultado e sempre 1+ componentes (1 = exame simples, N =
// painel) - o mesmo formulario de componentes e reusado em registrar,
// finalizar e corrigir. Finalizacao e correcao NUNCA editam: abrem um novo
// formulario pre-preenchido apenas como conveniencia visual, que gera um
// NOVO registro (cabecalho + componentes) ao salvar.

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

// === Componentes de um resultado (1 = exame simples, N = painel) ===============

export type LaboratoryComponentFormDefaults = {
  componentName: string;
  localCode: string | null;
  resultType: "numeric" | "text";
  numericValue: number | null;
  textValue: string | null;
  unit: string | null;
  referenceRangeText: string | null;
  sourceFlag: string | null;
};

function emptyComponentDefaults(componentName = ""): LaboratoryComponentFormDefaults {
  return {
    componentName,
    localCode: null,
    resultType: "numeric",
    numericValue: null,
    textValue: null,
    unit: null,
    referenceRangeText: null,
    sourceFlag: null,
  };
}

function ComponentFieldSet({
  index,
  defaults,
  isPending,
  showComponentName,
}: {
  index: number;
  defaults: LaboratoryComponentFormDefaults;
  isPending: boolean;
  showComponentName: boolean;
}) {
  const [resultType, setResultType] = useState<"numeric" | "text">(defaults.resultType);

  return (
    <fieldset>
      <legend>{showComponentName ? `Componente ${index + 1}` : "Resultado"}</legend>

      <label>
        {showComponentName ? "Nome do componente" : "Componente"}
        <input
          defaultValue={defaults.componentName}
          disabled={isPending}
          name="componentName"
          required
          type="text"
        />
      </label>

      <label>
        Tipo
        <select
          disabled={isPending}
          name="componentResultType"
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
              name="componentNumericValue"
              required
              step="any"
              type="number"
            />
          </label>
          <label>
            Unidade
            <input defaultValue={defaults.unit ?? ""} disabled={isPending} name="componentUnit" type="text" />
          </label>
        </>
      ) : (
        <label>
          Resultado (texto)
          <textarea defaultValue={defaults.textValue ?? ""} disabled={isPending} name="componentTextValue" required />
        </label>
      )}

      <label>
        Faixa de referência informada pelo laboratório (opcional)
        <input
          defaultValue={defaults.referenceRangeText ?? ""}
          disabled={isPending}
          name="componentReferenceRangeText"
          type="text"
        />
      </label>
      <label>
        Flag informada pelo laboratório (opcional)
        <input
          defaultValue={defaults.sourceFlag ?? ""}
          disabled={isPending}
          name="componentSourceFlag"
          type="text"
        />
      </label>
    </fieldset>
  );
}

function ComponentFieldSets({
  initialDefaults,
  isPending,
}: {
  initialDefaults: LaboratoryComponentFormDefaults[];
  isPending: boolean;
}) {
  const [components, setComponents] = useState(initialDefaults);

  return (
    <>
      {components.map((defaults, index) => (
        <ComponentFieldSet
          defaults={defaults}
          index={index}
          isPending={isPending}
          key={index}
          showComponentName
        />
      ))}
      <button
        className="button button--secondary"
        disabled={isPending}
        onClick={() => setComponents((current) => [...current, emptyComponentDefaults()])}
        type="button"
      >
        + Adicionar componente
      </button>
    </>
  );
}

// === Registrar resultado (primeiro resultado de um item) =======================

export function CreateLaboratoryResultForm({
  orderRef,
  itemRef,
  patientRef,
  examName,
}: {
  orderRef: string;
  itemRef: string;
  patientRef: string;
  examName: string;
}) {
  const [state, formAction, isPending] = useActionState(createLaboratoryResultAction, INITIAL_STATE);
  const [resultedAt] = useState(() => toDatetimeLocalValue(new Date()));

  return (
    <details className="referral-form">
      <summary>+ Registrar resultado</summary>
      <form action={formAction}>
        <input name="orderRef" type="hidden" value={orderRef} />
        <input name="itemRef" type="hidden" value={itemRef} />
        <input name="patientRef" type="hidden" value={patientRef} />

        <label>
          Data/hora do resultado
          <input disabled={isPending} name="resultedAt" required type="datetime-local" defaultValue={resultedAt} />
        </label>
        <label>
          Status
          <select disabled={isPending} name="status" defaultValue="final">
            <option value="preliminary">Preliminar</option>
            <option value="final">Final</option>
          </select>
        </label>

        <ComponentFieldSets initialDefaults={[emptyComponentDefaults(examName)]} isPending={isPending} />

        <button className="button" disabled={isPending} type="submit">
          Registrar
        </button>
        <MutationMessage state={state} />
      </form>
    </details>
  );
}

// === Finalizar resultado preliminar (finalization) ==============================

export function FinalizeLaboratoryResultControl({
  orderRef,
  itemRef,
  patientRef,
  preliminaryResultRef,
  defaults,
}: {
  orderRef: string;
  itemRef: string;
  patientRef: string;
  preliminaryResultRef: string;
  defaults: LaboratoryComponentFormDefaults[];
}) {
  const [state, formAction, isPending] = useActionState(finalizeLaboratoryResultAction, INITIAL_STATE);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [resultedAt] = useState(() => toDatetimeLocalValue(new Date()));

  if (!isFinalizing) {
    return (
      <div className="referral-item__controls">
        <button
          className="button button--secondary"
          disabled={isPending}
          onClick={() => setIsFinalizing(true)}
          type="button"
        >
          Finalizar resultado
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
      <input name="preliminaryResultRef" type="hidden" value={preliminaryResultRef} />
      <p>Finalização do resultado preliminar. O resultado preliminar é preservado.</p>

      <label>
        Data/hora do resultado final
        <input disabled={isPending} name="resultedAt" required type="datetime-local" defaultValue={resultedAt} />
      </label>

      <ComponentFieldSets initialDefaults={defaults} isPending={isPending} />

      <button className="button" disabled={isPending} type="submit">
        Salvar resultado final
      </button>
      <button
        className="button button--secondary"
        disabled={isPending}
        onClick={() => setIsFinalizing(false)}
        type="button"
      >
        Cancelar
      </button>
      <MutationMessage state={state} />
    </form>
  );
}

// === Corrigir resultado final (correction) ======================================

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
  defaults: LaboratoryComponentFormDefaults[];
}) {
  const [state, formAction, isPending] = useActionState(createLaboratoryResultCorrectionAction, INITIAL_STATE);
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [resultedAt] = useState(() => toDatetimeLocalValue(new Date()));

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
      <p>Correção de resultado final anterior. O resultado original é preservado.</p>

      <label>
        Data/hora da correção
        <input disabled={isPending} name="resultedAt" required type="datetime-local" defaultValue={resultedAt} />
      </label>

      <ComponentFieldSets initialDefaults={defaults} isPending={isPending} />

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
