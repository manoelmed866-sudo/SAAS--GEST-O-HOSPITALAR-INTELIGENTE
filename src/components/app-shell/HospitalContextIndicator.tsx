import Link from "next/link";
import type { HospitalCapabilitiesResult } from "@/lib/auth/capabilities";

// Sprint 09 - Indicador de contexto hospitalar na Topbar
//
// Puramente apresentacional: recebe o MESMO HospitalCapabilitiesResult ja
// resolvido no servidor pelo layout do workspace (nenhuma consulta propria,
// nenhum cookie lido aqui). Cobre os quatro estados sem inventar dado: em
// "active" mostra nome/codigo do hospital ja revalidados sob RLS; nos demais,
// apenas orienta o usuario a selecionar/reselecionar o hospital.

export function HospitalContextIndicator({
  capabilitiesResult,
}: {
  capabilitiesResult: HospitalCapabilitiesResult;
}) {
  if (capabilitiesResult.status === "active") {
    const { hospitalDisplayName, hospitalCode } = capabilitiesResult.context;

    return (
      <div className="hospital-context-indicator" data-state="active">
        <span className="hospital-context-indicator__label">Hospital ativo</span>
        <span className="hospital-context-indicator__name">{hospitalDisplayName}</span>
        <span className="hospital-context-indicator__code">{hospitalCode}</span>
        <Link className="hospital-context-indicator__switch" href="/painel/selecionar-contexto">
          Trocar hospital
        </Link>
      </div>
    );
  }

  if (capabilitiesResult.status === "absent" || capabilitiesResult.status === "invalid") {
    return (
      <div className="hospital-context-indicator" data-state="pending">
        <Link className="hospital-context-indicator__switch" href="/painel/selecionar-contexto">
          Selecionar hospital
        </Link>
      </div>
    );
  }

  return (
    <div className="hospital-context-indicator" data-state="error">
      <span className="hospital-context-indicator__label">Contexto indisponível</span>
    </div>
  );
}
