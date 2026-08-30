import Link from "next/link";
import { StatusBadge } from "@/components/clinical/StatusBadge";

// Sprint 09 - Navegacao clinica do workspace do paciente
//
// Itens ATIVOS levam a abas ja implementadas (via query string ?tab=, mesma
// URL de sempre - nenhuma rota quebrada). Itens de modulos ainda NAO
// implementados aparecem visiveis porem desabilitados, com badge "Em breve":
// nunca um link quebrado, nunca dado falso, nunca tabela vazia so para
// acender o menu.

export type PatientTab =
  | "resumo"
  | "evolucoes"
  | "sinais-vitais"
  | "exames"
  | "movimentacoes"
  | "episodios"
  | "dados";

const ACTIVE_ITEMS: { key: PatientTab; label: string }[] = [
  { key: "resumo", label: "Resumo clínico" },
  { key: "evolucoes", label: "Evoluções" },
  { key: "sinais-vitais", label: "Sinais vitais" },
  { key: "exames", label: "Resultados de exames" },
  { key: "movimentacoes", label: "Movimentações" },
  { key: "episodios", label: "Episódios" },
  { key: "dados", label: "Dados cadastrais" },
];

const FUTURE_ITEMS = ["Imagens", "Prescrição", "Pareceres", "Documentos"];

export function PatientSidebar({
  patientRef,
  activeTab,
}: {
  patientRef: string;
  activeTab: PatientTab;
}) {
  return (
    <aside aria-label="Navegação clínica do paciente" className="patient-sidebar">
      <ul className="patient-nav__list">
        {ACTIVE_ITEMS.map((item) => (
          <li key={item.key}>
            <Link
              aria-current={activeTab === item.key ? "page" : undefined}
              className="patient-nav__link"
              href={`/painel/assistencia/pacientes/${patientRef}?tab=${item.key}`}
            >
              {item.label}
            </Link>
          </li>
        ))}
        {FUTURE_ITEMS.map((label) => (
          <li key={label}>
            <span aria-disabled="true" className="patient-nav__link--disabled">
              {label}
              <StatusBadge tone="soon">Em breve</StatusBadge>
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
