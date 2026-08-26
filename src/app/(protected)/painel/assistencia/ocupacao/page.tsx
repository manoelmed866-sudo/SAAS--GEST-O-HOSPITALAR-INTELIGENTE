import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";
import { requirePortalAccess } from "@/lib/auth/access";
import { resolveHospitalOccupancyMap } from "@/lib/auth/bed-occupancy";

// Sprint 08 - Mapa de ocupacao do hospital ativo
//
// A pagina aplica requirePortalAccess() (gate institucional) e delega TUDO a
// resolveHospitalOccupancyMap(): contexto ativo, capacidade de leitura
// (canReadBedOccupancy), capacidade de gestao (canManageBedOccupancy) e a
// leitura sob RLS. Somente unidades/setores/leitos ATIVOS aparecem no mapa;
// leito estrutural inativo nao e uma vaga disponivel nem ocupada.
//
// Fronteira: leito cadastrado != leito ocupado. "LIVRE"/"OCUPADO" e sempre
// derivado de bed_occupancies, nunca de hospital_beds.status. Nenhum nome de
// paciente na URL.

export const dynamic = "force-dynamic";

export default async function OccupancyMapPage() {
  await requirePortalAccess();
  const result = await resolveHospitalOccupancyMap();

  if (result.status === "allowed") {
    const hasAnyBed = result.units.some((unit) =>
      unit.sectors.some((sector) => sector.beds.length > 0),
    );

    return (
      <section className="state-page" aria-labelledby="occupancy-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="occupancy-title">Ocupação de leitos</h1>
          <p>{result.context.hospitalDisplayName}</p>

          {!hasAnyBed ? (
            <p>Nenhum leito ativo cadastrado para este hospital.</p>
          ) : (
            result.units.map((unit) => (
              <div key={unit.code}>
                <h2>{unit.displayName}</h2>
                {unit.sectors
                  .filter((sector) => sector.beds.length > 0)
                  .map((sector) => (
                    <div key={sector.code}>
                      <h3>{sector.displayName}</h3>
                      <ul className="referral-list">
                        {sector.beds.map((bed) => (
                          <li className="referral-item" key={bed.code}>
                            <p className="referral-item__name">{bed.displayName}</p>
                            <p>{bed.status}</p>
                            {bed.status === "OCUPADO" ? (
                              <>
                                {bed.patientDisplayName !== null ? (
                                  <p>Paciente: {bed.patientDisplayName}</p>
                                ) : null}
                                {bed.since !== null ? (
                                  <p>
                                    Desde: {new Date(bed.since).toLocaleString("pt-BR")}
                                  </p>
                                ) : null}
                              </>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
              </div>
            ))
          )}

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
      <section className="state-page" aria-labelledby="occupancy-denied-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="occupancy-denied-title">Sem permissão para visualizar a ocupação</h1>
          <p>Sua conta não está autorizada a acessar a ocupação de leitos desta unidade.</p>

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
      <section className="state-page" aria-labelledby="occupancy-absent-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="occupancy-absent-title">Selecione um hospital</h1>
          <p>Selecione a unidade em que você irá trabalhar para acessar a ocupação de leitos.</p>

          <div className="state-actions">
            <Link className="button button--secondary" href="/painel/selecionar-contexto">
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
      <section className="state-page" aria-labelledby="occupancy-invalid-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="occupancy-invalid-title">Selecione novamente o hospital</h1>
          <p>
            O contexto do hospital não está mais disponível. Selecione novamente a
            unidade para continuar.
          </p>

          <div className="state-actions">
            <Link className="button button--secondary" href="/painel/selecionar-contexto">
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
    <section className="state-page" aria-labelledby="occupancy-error-title">
      <div className="state-panel">
        <p className="eyebrow">Assistência</p>
        <h1 id="occupancy-error-title">Não foi possível carregar a ocupação</h1>
        <p>Ocorreu uma falha temporária. Tente novamente em instantes.</p>

        <div className="state-actions">
          <Link className="button" href="/painel/assistencia/ocupacao">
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
