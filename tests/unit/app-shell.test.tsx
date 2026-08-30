import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppShell } from "@/components/app-shell/AppShell";
import type { HospitalCapabilitiesResult } from "@/lib/auth/capabilities";

const mocks = vi.hoisted(() => ({
  usePathname: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: mocks.usePathname,
}));

// Sprint 09 - AppShell (Topbar + GlobalSidebar + drawer mobile)
//
// Cobre: menu condicionado por capability, item ativo marcado por
// aria-current, indicador de contexto hospitalar por estado, abertura e
// fechamento do drawer mobile, alternancia de colapso da sidebar.

const ACTIVE_CONTEXT = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  hospitalId: "22222222-2222-4222-8222-222222222222",
  hospitalCode: "hospital-alfa",
  hospitalDisplayName: "Hospital Alfa",
};

function buildActiveResult(
  overrides: Partial<Record<string, boolean>> = {},
): HospitalCapabilitiesResult {
  return {
    status: "active",
    context: ACTIVE_CONTEXT,
    capabilities: {
      canReadHospital: true,
      canReadMemberships: false,
      canManageMemberships: false,
      canReadAudit: false,
      canSwitchContext: false,
      canReadStructure: false,
      canManageStructure: false,
      canReadReferralNetwork: false,
      canManageReferralNetwork: false,
      canReadPatients: false,
      canManagePatients: false,
      canReadCareEpisodes: false,
      canManageCareEpisodes: false,
      canReadClinicalNotes: false,
      canManageClinicalNotes: false,
      canReadBedOccupancy: false,
      canManageBedOccupancy: false,
      canReadVitalSigns: false,
      canManageVitalSigns: false,
      canReadLaboratoryExams: false,
      canManageLaboratoryExams: false,
      ...overrides,
    },
  };
}

beforeEach(() => {
  mocks.usePathname.mockReturnValue("/painel");
});

describe("AppShell - menu condicionado por capability", () => {
  it("nao mostra Pacientes nem Ocupação quando as capacidades são falsas", () => {
    render(
      <AppShell appName="Plataforma" capabilitiesResult={buildActiveResult()}>
        <p>conteudo</p>
      </AppShell>,
    );

    expect(screen.queryByRole("link", { name: "Pacientes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ocupação" })).not.toBeInTheDocument();
  });

  it("mostra Pacientes quando canReadPatients é verdadeiro", () => {
    render(
      <AppShell appName="Plataforma" capabilitiesResult={buildActiveResult({ canReadPatients: true })}>
        <p>conteudo</p>
      </AppShell>,
    );

    const links = screen.getAllByRole("link", { name: "Pacientes" });
    expect(links.length).toBeGreaterThan(0);
    expect(links[0]).toHaveAttribute("href", "/painel/assistencia/pacientes");
  });

  it("nao renderiza a seção Administração quando nenhuma capacidade administrativa é verdadeira", () => {
    render(
      <AppShell appName="Plataforma" capabilitiesResult={buildActiveResult()}>
        <p>conteudo</p>
      </AppShell>,
    );

    expect(screen.queryByText("Administração")).not.toBeInTheDocument();
  });

  it("marca o item da rota ativa com aria-current='page'", () => {
    mocks.usePathname.mockReturnValue("/painel");
    render(
      <AppShell appName="Plataforma" capabilitiesResult={buildActiveResult()}>
        <p>conteudo</p>
      </AppShell>,
    );

    const visaoGeralLinks = screen.getAllByRole("link", { name: "Visão geral" });
    expect(visaoGeralLinks[0]).toHaveAttribute("aria-current", "page");
  });
});

describe("AppShell - indicador de contexto hospitalar", () => {
  it("mostra nome e código do hospital ativo", () => {
    render(
      <AppShell appName="Plataforma" capabilitiesResult={buildActiveResult()}>
        <p>conteudo</p>
      </AppShell>,
    );

    expect(screen.getByText("Hospital Alfa")).toBeInTheDocument();
    expect(screen.getByText("hospital-alfa")).toBeInTheDocument();
  });

  it("estado absent mostra convite para selecionar hospital, sem inventar nome", () => {
    render(
      <AppShell appName="Plataforma" capabilitiesResult={{ status: "absent" }}>
        <p>conteudo</p>
      </AppShell>,
    );

    expect(screen.getByRole("link", { name: "Selecionar hospital" })).toBeInTheDocument();
    expect(screen.queryByText("Hospital Alfa")).not.toBeInTheDocument();
  });

  it("estado error não quebra e não mostra dado de hospital", () => {
    render(
      <AppShell appName="Plataforma" capabilitiesResult={{ status: "error" }}>
        <p>conteudo</p>
      </AppShell>,
    );

    expect(screen.getByText("Contexto indisponível")).toBeInTheDocument();
  });
});

describe("AppShell - drawer mobile", () => {
  it("o drawer comeca fechado (hidden) e abre ao clicar no botao de menu", async () => {
    const user = userEvent.setup();
    render(
      <AppShell appName="Plataforma" capabilitiesResult={buildActiveResult({ canReadPatients: true })}>
        <p>conteudo</p>
      </AppShell>,
    );

    const drawer = screen.getByRole("dialog", { name: "Menu de navegação", hidden: true });
    expect(drawer.parentElement).toHaveAttribute("hidden");

    await user.click(screen.getByRole("button", { name: "Abrir menu de navegação" }));

    expect(drawer.parentElement).not.toHaveAttribute("hidden");
  });

  it("fecha o drawer ao clicar em 'Fechar menu de navegação'", async () => {
    const user = userEvent.setup();
    render(
      <AppShell appName="Plataforma" capabilitiesResult={buildActiveResult()}>
        <p>conteudo</p>
      </AppShell>,
    );

    await user.click(screen.getByRole("button", { name: "Abrir menu de navegação" }));
    const drawer = screen.getByRole("dialog", { name: "Menu de navegação" });
    await user.click(within(drawer).getByRole("button", { name: "Fechar menu de navegação" }));

    expect(drawer.parentElement).toHaveAttribute("hidden");
  });
});

describe("AppShell - colapso da sidebar desktop", () => {
  it("alterna aria-expanded ao clicar no botao de colapso", async () => {
    const user = userEvent.setup();
    render(
      <AppShell appName="Plataforma" capabilitiesResult={buildActiveResult()}>
        <p>conteudo</p>
      </AppShell>,
    );

    const toggle = screen.getByRole("button", { name: "Recolher barra lateral" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await user.click(toggle);

    expect(screen.getByRole("button", { name: "Expandir barra lateral" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});
