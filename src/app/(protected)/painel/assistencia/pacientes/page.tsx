import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";
import { requirePortalAccess } from "@/lib/auth/access";
import { resolveActivePatients } from "@/lib/auth/patients";
import { CreateHospitalPatientForm } from "./patient-create-form";

// Sprint 07 - Lista de pacientes do hospital ativo
//
// A pagina aplica requirePortalAccess() (gate institucional) e delega TUDO a
// resolveActivePatients(): contexto ativo, capacidade de leitura
// (canReadPatients), capacidade de gestao (canManagePatients) e a leitura
// sob RLS. Busca por nome/prontuario local e feita via query string ?q=,
// repassada ao resolver server-side; nenhum estado de busca vive no cliente.
//
// Fronteira: cadastro MINIMO. Nenhum CPF, CNS, RG, telefone, endereco,
// convenio ou documento nacional e coletado ou exibido.

export const dynamic = "force-dynamic";

function formatBirthDate(birthDate: string | null): string | null {
  if (birthDate === null) {
    return null;
  }

  const [year, month, day] = birthDate.split("-");

  return `${day}/${month}/${year}`;
}

export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requirePortalAccess();
  const { q } = await searchParams;
  const search = typeof q === "string" ? q : "";
  const result = await resolveActivePatients(search.length > 0 ? search : undefined);

  if (result.status === "allowed") {
    return (
      <section className="state-page" aria-labelledby="patients-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patients-title">Pacientes</h1>
          <p>{result.context.hospitalDisplayName}</p>

          <form className="referral-form" method="get">
            <label>
              Buscar por nome ou prontuário local
              <input defaultValue={search} maxLength={160} name="q" type="text" />
            </label>
            <button className="button" type="submit">
              Buscar
            </button>
          </form>

          {result.patients.length === 0 ? (
            <p>
              {search.length > 0
                ? "Nenhum paciente encontrado para esta busca."
                : "Nenhum paciente cadastrado para este hospital."}
            </p>
          ) : (
            <ul className="referral-list">
              {result.patients.map((patient) => (
                <li className="referral-item" key={patient.managementRef}>
                  <Link
                    className="referral-item__name"
                    href={`/painel/assistencia/pacientes/${patient.managementRef}`}
                  >
                    {patient.fullName}
                  </Link>
                  {patient.preferredName !== null ? (
                    <span> ({patient.preferredName})</span>
                  ) : null}
                  {formatBirthDate(patient.birthDate) !== null ? (
                    <p>Nascimento: {formatBirthDate(patient.birthDate)}</p>
                  ) : null}
                  {patient.localRecordNumber !== null ? (
                    <p>Prontuário local: {patient.localRecordNumber}</p>
                  ) : null}
                  <p>
                    Episódios: {patient.episodeCount}
                    {patient.lastEpisodeOpenedAt !== null
                      ? ` · Último episódio em ${new Date(patient.lastEpisodeOpenedAt).toLocaleDateString("pt-BR")}`
                      : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {result.canManage ? (
            <>
              <h2>Novo paciente</h2>
              <CreateHospitalPatientForm />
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
      <section className="state-page" aria-labelledby="patients-denied-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patients-denied-title">Sem permissão para visualizar pacientes</h1>
          <p>Sua conta não está autorizada a acessar o cadastro de pacientes desta unidade.</p>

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
      <section className="state-page" aria-labelledby="patients-absent-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patients-absent-title">Selecione um hospital</h1>
          <p>Selecione a unidade em que você irá trabalhar para acessar os pacientes.</p>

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
      <section className="state-page" aria-labelledby="patients-invalid-title">
        <div className="state-panel">
          <p className="eyebrow">Assistência</p>
          <h1 id="patients-invalid-title">Selecione novamente o hospital</h1>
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
    <section className="state-page" aria-labelledby="patients-error-title">
      <div className="state-panel">
        <p className="eyebrow">Assistência</p>
        <h1 id="patients-error-title">Não foi possível carregar os pacientes</h1>
        <p>Ocorreu uma falha temporária. Tente novamente em instantes.</p>

        <div className="state-actions">
          <Link className="button" href="/painel/assistencia/pacientes">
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
