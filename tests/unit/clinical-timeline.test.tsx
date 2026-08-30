import { render, screen } from "@testing-library/react";
import { ClinicalTimeline } from "@/components/clinical/ClinicalTimeline";

// Sprint 09 - ClinicalTimeline (projecao derivada, nunca fonte da verdade)
//
// Cobre: estado vazio sem inventar evento; ordenacao mais recente primeiro;
// eventos com href viram link para a origem real; eventos sem href
// permanecem texto simples (nao um link quebrado para lugar nenhum).

describe("ClinicalTimeline", () => {
  it("estado vazio nao inventa nenhum evento", () => {
    render(<ClinicalTimeline events={[]} />);

    expect(screen.getByText(/Nenhum evento registrado/)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("ordena do evento mais recente para o mais antigo", () => {
    render(
      <ClinicalTimeline
        events={[
          { id: "1", kind: "episode", title: "Episódio aberto", occurredAt: "2026-08-20T08:00:00.000Z" },
          { id: "2", kind: "note", title: "Evolução finalizada", occurredAt: "2026-08-21T08:00:00.000Z" },
          { id: "3", kind: "occupancy", title: "Leito atribuído", occurredAt: "2026-08-20T12:00:00.000Z" },
        ]}
      />,
    );

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Evolução finalizada");
    expect(items[1]).toHaveTextContent("Leito atribuído");
    expect(items[2]).toHaveTextContent("Episódio aberto");
  });

  it("evento com href renderiza como link para a origem real", () => {
    render(
      <ClinicalTimeline
        events={[
          {
            id: "1",
            kind: "note",
            title: "Evolução finalizada: Evolução diária",
            occurredAt: "2026-08-20T08:00:00.000Z",
            href: "/painel/assistencia/pacientes/aaaa/evolucoes/bbbb",
          },
        ]}
      />,
    );

    expect(screen.getByRole("link", { name: "Evolução finalizada: Evolução diária" })).toHaveAttribute(
      "href",
      "/painel/assistencia/pacientes/aaaa/evolucoes/bbbb",
    );
  });

  it("evento sem href nao vira link", () => {
    render(
      <ClinicalTimeline
        events={[{ id: "1", kind: "occupancy", title: "Leito liberado", occurredAt: "2026-08-20T08:00:00.000Z" }]}
      />,
    );

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("Leito liberado")).toBeInTheDocument();
  });
});
