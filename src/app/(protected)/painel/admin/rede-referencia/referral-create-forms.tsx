"use client";

import { useActionState } from "react";
import {
  type ReferralMutationState,
  createCommunicationChannelAction,
  createExternalFacilityAction,
  createReferralPathwayAction,
} from "./actions";

// Sprint 06 - Formularios cliente da rede de referencia institucional
//
// Cada formulario envia SOMENTE campos de cadastro (codigo, nome, localidade,
// descricao), valores de enums fechados (tipo de unidade, meio do canal,
// direcao e tipo de fluxo) e, quando ha vinculo, a referencia opaca (32 hex) da
// unidade externa ou do canal escolhido. Nenhum hospitalId, organizationId,
// UUID, papel ou permissao trafega pelo navegador. As opcoes de vinculo vem
// prontas do servidor (apenas itens ativos) e sao orientacao de interface: as
// Server Actions e o RLS revalidam tudo no servidor.

export type ReferralLinkOption = {
  label: string;
  managementRef: string;
};

const INITIAL_STATE: ReferralMutationState = { status: "idle" };

// Rotulos legiveis dos enums fechados. O valor enviado e sempre o codigo do
// enum; o rotulo existe apenas para leitura humana.
const FACILITY_KIND_OPTIONS: { value: string; label: string }[] = [
  { value: "hospital", label: "Hospital" },
  { value: "emergency_unit", label: "Unidade de urgência/emergência" },
  { value: "primary_care", label: "Atenção primária" },
  { value: "specialty_clinic", label: "Ambulatório de especialidades" },
  { value: "diagnostic_service", label: "Serviço de diagnóstico" },
  { value: "regulation_center", label: "Central de regulação" },
  { value: "transport_service", label: "Serviço de transporte" },
  { value: "other", label: "Outro" },
];

const MEDIUM_OPTIONS: { value: string; label: string }[] = [
  { value: "phone", label: "Telefone" },
  { value: "radio", label: "Rádio" },
  { value: "email", label: "E-mail" },
  { value: "messaging", label: "Mensageria" },
  { value: "information_system", label: "Sistema de informação" },
  { value: "regulation_platform", label: "Plataforma de regulação" },
  { value: "in_person", label: "Presencial" },
  { value: "other", label: "Outro" },
];

const DIRECTION_OPTIONS: { value: string; label: string }[] = [
  { value: "outbound", label: "Enviado pelo hospital" },
  { value: "inbound", label: "Recebido pelo hospital" },
];

const FLOW_KIND_OPTIONS: { value: string; label: string }[] = [
  { value: "referral", label: "Encaminhamento" },
  { value: "transfer", label: "Transferência" },
  { value: "return", label: "Retorno" },
];

function MutationMessage({ state }: { state: ReferralMutationState }) {
  if (state.status === "idle") {
    return null;
  }

  return (
    <p aria-live="polite" role="status">
      {state.message}
    </p>
  );
}

export function CreateExternalFacilityForm() {
  const [state, formAction, isPending] = useActionState(
    createExternalFacilityAction,
    INITIAL_STATE,
  );

  return (
    <form action={formAction} className="referral-form">
      <h3>Nova unidade de referência</h3>
      <label>
        Código
        <input
          disabled={isPending}
          maxLength={60}
          name="code"
          required
          type="text"
        />
      </label>
      <label>
        Nome
        <input
          disabled={isPending}
          maxLength={120}
          name="displayName"
          required
          type="text"
        />
      </label>
      <label>
        Tipo
        <select
          defaultValue=""
          disabled={isPending}
          name="facilityKind"
          required
        >
          <option disabled value="">
            Selecione o tipo
          </option>
          {FACILITY_KIND_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Localidade (opcional)
        <input
          disabled={isPending}
          maxLength={120}
          name="locality"
          type="text"
        />
      </label>
      <button className="button" disabled={isPending} type="submit">
        Criar unidade de referência
      </button>
      <MutationMessage state={state} />
    </form>
  );
}

export function CreateCommunicationChannelForm() {
  const [state, formAction, isPending] = useActionState(
    createCommunicationChannelAction,
    INITIAL_STATE,
  );

  return (
    <form action={formAction} className="referral-form">
      <h3>Novo canal de comunicação</h3>
      <label>
        Código
        <input
          disabled={isPending}
          maxLength={60}
          name="code"
          required
          type="text"
        />
      </label>
      <label>
        Nome
        <input
          disabled={isPending}
          maxLength={120}
          name="displayName"
          required
          type="text"
        />
      </label>
      <label>
        Meio
        <select defaultValue="" disabled={isPending} name="medium" required>
          <option disabled value="">
            Selecione o meio
          </option>
          {MEDIUM_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Descrição (opcional)
        <input
          disabled={isPending}
          maxLength={500}
          name="description"
          type="text"
        />
      </label>
      <button className="button" disabled={isPending} type="submit">
        Criar canal
      </button>
      <MutationMessage state={state} />
    </form>
  );
}

export function CreateReferralPathwayForm({
  facilityOptions,
  channelOptions,
}: {
  facilityOptions: ReferralLinkOption[];
  channelOptions: ReferralLinkOption[];
}) {
  const [state, formAction, isPending] = useActionState(
    createReferralPathwayAction,
    INITIAL_STATE,
  );

  if (facilityOptions.length === 0 || channelOptions.length === 0) {
    return (
      <div className="referral-form">
        <h3>Novo fluxo</h3>
        <p>
          Cadastre ao menos uma unidade de referência ativa e um canal de
          comunicação ativo antes de configurar fluxos.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="referral-form">
      <h3>Novo fluxo</h3>
      <label>
        Unidade de referência
        <select
          defaultValue=""
          disabled={isPending}
          name="facilityRef"
          required
        >
          <option disabled value="">
            Selecione a unidade de referência
          </option>
          {facilityOptions.map((option) => (
            <option key={option.managementRef} value={option.managementRef}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Canal de comunicação
        <select defaultValue="" disabled={isPending} name="channelRef" required>
          <option disabled value="">
            Selecione o canal
          </option>
          {channelOptions.map((option) => (
            <option key={option.managementRef} value={option.managementRef}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Direção
        <select defaultValue="" disabled={isPending} name="direction" required>
          <option disabled value="">
            Selecione a direção
          </option>
          {DIRECTION_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Tipo de fluxo
        <select defaultValue="" disabled={isPending} name="flowKind" required>
          <option disabled value="">
            Selecione o tipo de fluxo
          </option>
          {FLOW_KIND_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Código
        <input
          disabled={isPending}
          maxLength={60}
          name="code"
          required
          type="text"
        />
      </label>
      <label>
        Nome
        <input
          disabled={isPending}
          maxLength={120}
          name="displayName"
          required
          type="text"
        />
      </label>
      <button className="button" disabled={isPending} type="submit">
        Criar fluxo
      </button>
      <MutationMessage state={state} />
    </form>
  );
}
