import { render, screen } from "@testing-library/react";
import { PatientHeader } from "@/components/patient-workspace/PatientHeader";
import { PatientSidebar } from "@/components/patient-workspace/PatientSidebar";

// Sprint 09 - PatientHeader e PatientSidebar
//
// Cobre: cabecalho mostra somente dados que existem no modelo (nunca
// alergia/diagnostico/risco/peso/CNS/CPF, que nem existem como campo);
// sidebar marca a aba ativa, os itens de modulos futuros aparecem
// desabilitados com badge "Em breve" e nunca como link navegavel.

describe("PatientHeader", () => {
  const BASE_PATIENT = {
    fullName: "Paciente Ficticio",
    preferredName: null,
    birthDate: null,
    localRecordNumber: null,
  };

  it("mostra o nome do paciente", () => {
    render(<PatientHeader currentEpisode={null} currentLocation={null} patient={BASE_PATIENT} />);

    expect(screen.getByRole("heading", { name: "Paciente Ficticio" })).toBeInTheDocument();
  });

  it("sem episódio aberto, mostra a mensagem correspondente (nunca inventa episódio)", () => {
    render(<PatientHeader currentEpisode={null} currentLocation={null} patient={BASE_PATIENT} />);

    expect(screen.getByText("Sem episódio assistencial aberto")).toBeInTheDocument();
  });

  it("com episódio aberto, mostra status e data (sem inventar diagnóstico ou alergia)", () => {
    render(
      <PatientHeader
        currentEpisode={{ status: "open", openedAt: "2026-08-20T10:00:00.000Z" }}
        currentLocation={null}
        patient={BASE_PATIENT}
      />,
    );

    expect(screen.getByText(/Aberto desde/)).toBeInTheDocument();
    expect(screen.queryByText(/alergia/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/diagn/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\bCPF\b/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\bCNS\b/)).not.toBeInTheDocument();
  });

  it("sem leito atribuído, mostra a mensagem correspondente", () => {
    render(<PatientHeader currentEpisode={null} currentLocation={null} patient={BASE_PATIENT} />);

    expect(screen.getByText("Sem leito atribuído")).toBeInTheDocument();
  });

  it("com leito atribuído, mostra unidade/setor/leito (dado real derivado)", () => {
    render(
      <PatientHeader
        currentEpisode={null}
        currentLocation={{
          managementRef: "a".repeat(32),
          bedCode: "leito-01",
          bedDisplayName: "Leito 01",
          sectorDisplayName: "Setor A",
          unitDisplayName: "Unidade A",
          startedAt: "2026-08-20T10:00:00.000Z",
          endedAt: null,
        }}
        patient={BASE_PATIENT}
      />,
    );

    expect(screen.getByText(/Unidade A · Setor A · Leito 01/)).toBeInTheDocument();
  });

  it("nunca inclui UUID na saída renderizada", () => {
    const { container } = render(
      <PatientHeader
        currentEpisode={{ status: "open", openedAt: "2026-08-20T10:00:00.000Z" }}
        currentLocation={null}
        patient={{ ...BASE_PATIENT, localRecordNumber: "rec-001" }}
      />,
    );

    expect(container.innerHTML).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/,
    );
  });
});

describe("PatientSidebar", () => {
  it("marca a aba ativa com aria-current='page'", () => {
    render(<PatientSidebar activeTab="evolucoes" patientRef={"a".repeat(32)} />);

    expect(screen.getByRole("link", { name: "Evoluções" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Resumo clínico" })).not.toHaveAttribute("aria-current");
  });

  it("itens ativos apontam para a referência opaca do paciente, nunca UUID", () => {
    const ref = "b".repeat(32);
    render(<PatientSidebar activeTab="resumo" patientRef={ref} />);

    expect(screen.getByRole("link", { name: "Movimentações" })).toHaveAttribute(
      "href",
      `/painel/assistencia/pacientes/${ref}?tab=movimentacoes`,
    );
  });

  it("módulos futuros aparecem com badge 'Em breve' e não são links", () => {
    render(<PatientSidebar activeTab="resumo" patientRef={"c".repeat(32)} />);

    for (const label of ["Imagens", "Prescrição", "Pareceres", "Documentos"]) {
      const item = screen.getByText(label).closest("span");
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item?.querySelector("a")).toBeNull();
    }

    expect(screen.getAllByText("Em breve")).toHaveLength(4);
  });

  it("não há nenhum link <a> para os módulos futuros em toda a sidebar", () => {
    render(<PatientSidebar activeTab="resumo" patientRef={"d".repeat(32)} />);

    const allLinkNames = screen.getAllByRole("link").map((link) => link.textContent);
    for (const label of ["Imagens", "Prescrição", "Pareceres", "Documentos"]) {
      expect(allLinkNames).not.toContain(label);
    }
  });

  it("'Sinais vitais' agora é item ATIVO, com link para a referência opaca do paciente", () => {
    const ref = "e".repeat(32);
    render(<PatientSidebar activeTab="resumo" patientRef={ref} />);

    expect(screen.getByRole("link", { name: "Sinais vitais" })).toHaveAttribute(
      "href",
      `/painel/assistencia/pacientes/${ref}?tab=sinais-vitais`,
    );
  });

  it("'Resultados de exames' agora é item ATIVO, com link para a referência opaca do paciente", () => {
    const ref = "f".repeat(32);
    render(<PatientSidebar activeTab="resumo" patientRef={ref} />);

    expect(screen.getByRole("link", { name: "Resultados de exames" })).toHaveAttribute(
      "href",
      `/painel/assistencia/pacientes/${ref}?tab=exames`,
    );
  });
});
