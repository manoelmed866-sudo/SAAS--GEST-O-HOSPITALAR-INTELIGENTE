import type { BedLocation } from "@/lib/auth/bed-occupancy";
import type { EpisodeStatus } from "@/lib/auth/care-episodes";

// Sprint 09 - Cabecalho do workspace do paciente
//
// Mostra APENAS dados que ja existem no cadastro minimo (Sprint 07) e na
// ocupacao (Sprint 08). Nenhum dado clinico e inventado aqui: sem alergia,
// diagnostico, risco, peso, CNS ou CPF - nenhum desses campos existe no
// modelo de dados desta plataforma.

const EPISODE_STATUS_LABEL: Record<EpisodeStatus, string> = {
  open: "Aberto",
  closed: "Fechado",
};

function formatBirthDate(birthDate: string | null): string | null {
  if (birthDate === null) {
    return null;
  }

  const [year, month, day] = birthDate.split("-");
  return `${day}/${month}/${year}`;
}

function calculateAge(birthDate: string | null): number | null {
  if (birthDate === null) {
    return null;
  }

  const [year, month, day] = birthDate.split("-").map(Number);
  const birth = new Date(Date.UTC(year, month - 1, day));
  const now = new Date();
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const hasHadBirthdayThisYear =
    now.getUTCMonth() > birth.getUTCMonth() ||
    (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() >= birth.getUTCDate());
  if (!hasHadBirthdayThisYear) {
    age -= 1;
  }
  return age;
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("pt-BR");
}

export function PatientHeader({
  patient,
  currentEpisode,
  currentLocation,
}: {
  patient: {
    fullName: string;
    preferredName: string | null;
    birthDate: string | null;
    localRecordNumber: string | null;
  };
  currentEpisode: { status: EpisodeStatus; openedAt: string } | null;
  currentLocation: BedLocation | null;
}) {
  const birthDateLabel = formatBirthDate(patient.birthDate);
  const age = calculateAge(patient.birthDate);

  return (
    <header className="patient-header">
      <h1 className="patient-header__name">{patient.fullName}</h1>
      <div className="patient-header__meta">
        {patient.preferredName !== null ? <span>Nome preferido: {patient.preferredName}</span> : null}
        {birthDateLabel !== null ? (
          <span>
            Nascimento: {birthDateLabel}
            {age !== null ? ` (${age} anos)` : ""}
          </span>
        ) : null}
        {patient.localRecordNumber !== null ? (
          <span>Prontuário local: {patient.localRecordNumber}</span>
        ) : null}
        <span>
          {currentEpisode === null
            ? "Sem episódio assistencial aberto"
            : `${EPISODE_STATUS_LABEL[currentEpisode.status]} desde ${formatDateTime(currentEpisode.openedAt)}`}
        </span>
        <span>
          {currentLocation === null
            ? "Sem leito atribuído"
            : `${currentLocation.unitDisplayName} · ${currentLocation.sectorDisplayName} · ${currentLocation.bedDisplayName}`}
        </span>
      </div>
    </header>
  );
}
