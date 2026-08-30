import Link from "next/link";
import { EmptyState } from "./EmptyState";

// Sprint 09 - Linha do tempo clinica (PROJECAO, nunca fonte da verdade)
//
// Puramente apresentacional: recebe eventos JA construidos pela pagina a
// partir das fontes reais (care_episodes, clinical_notes,
// clinical_note_addenda, bed_occupancies). Nenhuma tabela de timeline existe
// no banco; nenhum evento e inventado aqui. Cada evento aponta, quando
// aplicavel, para a origem real via `href` (evolucao, por exemplo). Ordem:
// mais recente primeiro.

export type ClinicalTimelineEventKind = "episode" | "note" | "addendum" | "occupancy" | "vitals" | "lab";

export type ClinicalTimelineEvent = {
  id: string;
  kind: ClinicalTimelineEventKind;
  title: string;
  meta?: string;
  occurredAt: string;
  href?: string;
};

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("pt-BR");
}

export function ClinicalTimeline({ events }: { events: ClinicalTimelineEvent[] }) {
  if (events.length === 0) {
    return <EmptyState message="Nenhum evento registrado ainda para este paciente." />;
  }

  const sorted = [...events].sort(
    (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
  );

  return (
    <ol className="clinical-timeline">
      {sorted.map((event) => (
        <li className="clinical-timeline__item" data-kind={event.kind} key={event.id}>
          <span className="clinical-timeline__time">{formatDateTime(event.occurredAt)}</span>
          <div className="clinical-timeline__body">
            {event.href ? (
              <Link className="clinical-timeline__title" href={event.href}>
                {event.title}
              </Link>
            ) : (
              <p className="clinical-timeline__title">{event.title}</p>
            )}
            {event.meta ? <p className="clinical-timeline__meta">{event.meta}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
