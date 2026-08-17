import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";
import { requirePortalAccess } from "@/lib/auth/access";
import {
  type CommunicationMedium,
  type ExternalFacilityKind,
  type ReferralDirection,
  type ReferralFlowKind,
  type ReferralItemStatus,
  resolveActiveReferralNetwork,
} from "@/lib/auth/referral-network";
import {
  CreateCommunicationChannelForm,
  CreateExternalFacilityForm,
  CreateReferralPathwayForm,
  type ReferralLinkOption,
} from "./referral-create-forms";
import { ReferralStatusControls } from "./referral-status-controls";

// Sprint 06 - Rede de referencia e comunicacao institucional do hospital ativo
//
// A pagina aplica requirePortalAccess() (gate institucional) e delega TUDO a
// resolveActiveReferralNetwork(): contexto ativo, capacidade de leitura
// (canReadReferralNetwork), capacidade de gestao (canManageReferralNetwork) e a
// leitura sob RLS. A pagina nao cria cliente Supabase, nao chama RPC nem
// tabelas, nao le cookie, URL, query string ou form data, nao redireciona, nao
// usa notFound e nao aceita hospitalId/organizationId.
//
// Fronteira: esta tela CONFIGURA a rede institucional. Um fluxo listado aqui
// nao e um encaminhamento executado e um canal nao e uma comunicacao realizada.
//
// Exposicao minima: nenhum UUID, e-mail, papel, permissao ou capacidade e
// exibido; referencias opacas aparecem apenas em value de campos ocultos e
// selects dos controles de gestao, nunca como texto. Leitores (auditor) veem a
// rede sem nenhum formulario ou controle de mutacao.

export const dynamic = "force-dynamic";

const ITEM_STATUS_LABEL: Record<ReferralItemStatus, string> = {
  active: "Ativo",
  inactive: "Inativo",
};

const FACILITY_KIND_LABEL: Record<ExternalFacilityKind, string> = {
  hospital: "Hospital",
  emergency_unit: "Unidade de urgência/emergência",
  primary_care: "Atenção primária",
  specialty_clinic: "Ambulatório de especialidades",
  diagnostic_service: "Serviço de diagnóstico",
  regulation_center: "Central de regulação",
  transport_service: "Serviço de transporte",
  other: "Outro",
};

const MEDIUM_LABEL: Record<CommunicationMedium, string> = {
  phone: "Telefone",
  radio: "Rádio",
  email: "E-mail",
  messaging: "Mensageria",
  information_system: "Sistema de informação",
  regulation_platform: "Plataforma de regulação",
  in_person: "Presencial",
  other: "Outro",
};

const DIRECTION_LABEL: Record<ReferralDirection, string> = {
  outbound: "Enviado pelo hospital",
  inbound: "Recebido pelo hospital",
};

const FLOW_KIND_LABEL: Record<ReferralFlowKind, string> = {
  referral: "Encaminhamento",
  transfer: "Transferência",
  return: "Retorno",
};

export default async function AdminReferralNetworkPage() {
  await requirePortalAccess();
  const result = await resolveActiveReferralNetwork();

  if (result.status === "allowed") {
    const { network, canManage } = result;

    const facilityOptions: ReferralLinkOption[] = network.facilities
      .filter(
        (facility) =>
          facility.status === "active" && facility.managementRef !== null,
      )
      .map((facility) => ({
        label: facility.displayName,
        managementRef: facility.managementRef as string,
      }));

    const channelOptions: ReferralLinkOption[] = network.channels
      .filter(
        (channel) => channel.status === "active" && channel.managementRef !== null,
      )
      .map((channel) => ({
        label: channel.displayName,
        managementRef: channel.managementRef as string,
      }));

    return (
      <section className="state-page" aria-labelledby="admin-referral-title">
        <div className="state-panel">
          <p className="eyebrow">Administração institucional</p>
          <h1 id="admin-referral-title">Rede de referência e comunicação</h1>
          <p>{result.context.hospitalDisplayName}</p>
          <p>
            Esta é a configuração institucional da rede. Um fluxo configurado
            aqui não representa um encaminhamento realizado.
          </p>

          <h2>Unidades de referência</h2>
          {network.facilities.length === 0 ? (
            <p>Nenhuma unidade de referência cadastrada para este hospital.</p>
          ) : (
            <ul className="referral-list">
              {network.facilities.map((facility) => (
                <li className="referral-item" key={`facility-${facility.code}`}>
                  <span className="referral-item__name">
                    {facility.displayName}
                  </span>{" "}
                  <span className="referral-item__code">({facility.code})</span>{" "}
                  <span className="referral-item__kind">
                    {FACILITY_KIND_LABEL[facility.facilityKind]}
                  </span>{" "}
                  <span className="referral-item__status">
                    {ITEM_STATUS_LABEL[facility.status]}
                  </span>
                  {facility.locality !== null ? (
                    <p className="referral-item__locality">
                      {facility.locality}
                    </p>
                  ) : null}
                  {canManage && facility.managementRef !== null ? (
                    <ReferralStatusControls
                      currentStatus={facility.status}
                      kind="facility"
                      managementRef={facility.managementRef}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <h2>Canais de comunicação</h2>
          {network.channels.length === 0 ? (
            <p>Nenhum canal de comunicação cadastrado para este hospital.</p>
          ) : (
            <ul className="referral-list">
              {network.channels.map((channel) => (
                <li className="referral-item" key={`channel-${channel.code}`}>
                  <span className="referral-item__name">
                    {channel.displayName}
                  </span>{" "}
                  <span className="referral-item__code">({channel.code})</span>{" "}
                  <span className="referral-item__medium">
                    {MEDIUM_LABEL[channel.medium]}
                  </span>{" "}
                  <span className="referral-item__status">
                    {ITEM_STATUS_LABEL[channel.status]}
                  </span>
                  {channel.description !== null ? (
                    <p>{channel.description}</p>
                  ) : null}
                  {canManage && channel.managementRef !== null ? (
                    <ReferralStatusControls
                      currentStatus={channel.status}
                      kind="channel"
                      managementRef={channel.managementRef}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <h2>Fluxos configurados</h2>
          {network.pathways.length === 0 ? (
            <p>Nenhum fluxo configurado para este hospital.</p>
          ) : (
            <ul className="referral-list">
              {network.pathways.map((pathway) => (
                <li className="referral-item" key={`pathway-${pathway.code}`}>
                  <span className="referral-item__name">
                    {pathway.displayName}
                  </span>{" "}
                  <span className="referral-item__code">({pathway.code})</span>{" "}
                  <span className="referral-item__flow">
                    {FLOW_KIND_LABEL[pathway.flowKind]}
                  </span>{" "}
                  <span className="referral-item__direction">
                    {DIRECTION_LABEL[pathway.direction]}
                  </span>{" "}
                  <span className="referral-item__status">
                    {ITEM_STATUS_LABEL[pathway.status]}
                  </span>
                  <p className="referral-item__link">
                    {pathway.facilityDisplayName} · {pathway.channelDisplayName}
                  </p>
                  {canManage && pathway.managementRef !== null ? (
                    <ReferralStatusControls
                      currentStatus={pathway.status}
                      kind="pathway"
                      managementRef={pathway.managementRef}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {canManage ? (
            <>
              <h2>Configurar rede</h2>
              <CreateExternalFacilityForm />
              <CreateCommunicationChannelForm />
              <CreateReferralPathwayForm
                channelOptions={channelOptions}
                facilityOptions={facilityOptions}
              />
            </>
          ) : null}

          <div className="state-actions">
            <Link className="button button--secondary" href="/painel">
              Voltar ao painel
            </Link>
            <form action={logoutAction}>
              <button className="button" type="submit">
                Sair
              </button>
            </form>
          </div>
        </div>
      </section>
    );
  }

  if (result.status === "denied") {
    return (
      <section
        className="state-page"
        aria-labelledby="admin-referral-denied-title"
      >
        <div className="state-panel">
          <p className="eyebrow">Administração institucional</p>
          <h1 id="admin-referral-denied-title">
            Sem permissão para visualizar a rede de referência
          </h1>
          <p>
            Sua conta não está autorizada a acessar a administração desta
            unidade.
          </p>

          <div className="state-actions">
            <Link className="button button--secondary" href="/painel">
              Voltar ao painel
            </Link>
            <form action={logoutAction}>
              <button className="button" type="submit">
                Sair
              </button>
            </form>
          </div>
        </div>
      </section>
    );
  }

  if (result.status === "absent") {
    return (
      <section
        className="state-page"
        aria-labelledby="admin-referral-absent-title"
      >
        <div className="state-panel">
          <p className="eyebrow">Administração institucional</p>
          <h1 id="admin-referral-absent-title">Selecione um hospital</h1>
          <p>
            Selecione a unidade em que você irá trabalhar para acessar a rede de
            referência.
          </p>

          <div className="state-actions">
            <Link
              className="button button--secondary"
              href="/painel/selecionar-contexto"
            >
              Selecionar hospital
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
        </div>
      </section>
    );
  }

  if (result.status === "invalid") {
    return (
      <section
        className="state-page"
        aria-labelledby="admin-referral-invalid-title"
      >
        <div className="state-panel">
          <p className="eyebrow">Administração institucional</p>
          <h1 id="admin-referral-invalid-title">
            Selecione novamente o hospital
          </h1>
          <p>
            O contexto do hospital não está mais disponível. Selecione novamente
            a unidade para continuar.
          </p>

          <div className="state-actions">
            <Link
              className="button button--secondary"
              href="/painel/selecionar-contexto"
            >
              Selecionar outro hospital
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
        </div>
      </section>
    );
  }

  return (
    <section className="state-page" aria-labelledby="admin-referral-error-title">
      <div className="state-panel">
        <p className="eyebrow">Administração institucional</p>
        <h1 id="admin-referral-error-title">
          Não foi possível carregar a rede de referência
        </h1>
        <p>Ocorreu uma falha temporária. Tente novamente em instantes.</p>

        <div className="state-actions">
          <Link className="button" href="/painel/admin/rede-referencia">
            Tentar novamente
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
      </div>
    </section>
  );
}
