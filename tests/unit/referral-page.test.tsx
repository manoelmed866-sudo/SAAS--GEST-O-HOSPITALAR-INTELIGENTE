import { render, screen } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  requirePortalAccess: vi.fn(),
  resolveActiveReferralNetwork: vi.fn(),
  logoutAction: vi.fn(),
}));

vi.mock("@/lib/auth/access", () => ({
  requirePortalAccess: mocks.requirePortalAccess,
}));

vi.mock("@/lib/auth/referral-network", () => ({
  resolveActiveReferralNetwork: mocks.resolveActiveReferralNetwork,
}));

vi.mock("@/app/(auth)/actions", () => ({
  loginAction: vi.fn(),
  logoutAction: mocks.logoutAction,
}));

// As actions sao mockadas para que os componentes cliente nao importem
// dependencias de servidor durante o render da pagina.
vi.mock("@/app/(protected)/painel/admin/rede-referencia/actions", () => ({
  createExternalFacilityAction: vi.fn(),
  createCommunicationChannelAction: vi.fn(),
  createReferralPathwayAction: vi.fn(),
  changeReferralStatusAction: vi.fn(),
}));

// Esta suite exercita a pagina /painel/admin/rede-referencia da Sprint 06. A
// decisao allowed/denied, a rede e o indicador de gestao vem exclusivamente de
// resolveActiveReferralNetwork; a pagina nunca consulta capacidades, RPC ou
// tabelas diretamente. O acesso direto a URL continua barrado no servidor mesmo
// sem o link no painel.

const ACTIVE_CONTEXT = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  hospitalId: "22222222-2222-4222-8222-222222222222",
  hospitalCode: "hospital-alfa",
  hospitalDisplayName: "Hospital Alfa",
};

const FACILITY_REF = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1";
const CHANNEL_REF = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2";
const PATHWAY_REF = "ccccccccccccccccccccccccccccccc3";

function makeNetwork(withRefs: boolean) {
  const ref = (value: string) => (withRefs ? value : null);

  return {
    facilities: [
      {
        code: "hospital-regional",
        displayName: "Hospital Regional",
        facilityKind: "hospital" as const,
        locality: "Oriximiná - PA",
        status: "active" as const,
        managementRef: ref(FACILITY_REF),
      },
    ],
    channels: [
      {
        code: "central-regulacao",
        displayName: "Central de Regulação",
        medium: "regulation_platform" as const,
        description: "Canal institucional",
        status: "active" as const,
        managementRef: ref(CHANNEL_REF),
      },
    ],
    pathways: [
      {
        code: "transferencia-uti",
        displayName: "Transferência para UTI",
        direction: "outbound" as const,
        flowKind: "transfer" as const,
        facilityDisplayName: "Hospital Regional",
        channelDisplayName: "Central de Regulação",
        status: "inactive" as const,
        managementRef: ref(PATHWAY_REF),
      },
    ],
  };
}

async function renderPage() {
  const { default: AdminReferralNetworkPage } = await import(
    "@/app/(protected)/painel/admin/rede-referencia/page"
  );

  const { container } = render(await AdminReferralNetworkPage());

  return container;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePortalAccess.mockResolvedValue({ displayName: "Ana" });
});

describe("pagina da rede de referencia - gate institucional", () => {
  it("aplica requirePortalAccess antes de resolver a rede", async () => {
    const order: string[] = [];
    mocks.requirePortalAccess.mockImplementation(async () => {
      order.push("access");
      return { displayName: "Ana" };
    });
    mocks.resolveActiveReferralNetwork.mockImplementation(async () => {
      order.push("resolver");
      return { status: "absent" };
    });

    await renderPage();

    expect(order).toEqual(["access", "resolver"]);
  });
});

describe("pagina da rede de referencia - estado allowed", () => {
  it("gestor ve a rede, os formularios e os controles de status", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({
      status: "allowed",
      context: ACTIVE_CONTEXT,
      canManage: true,
      network: makeNetwork(true),
    });

    await renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Rede de referência e comunicação",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Hospital Alfa")).toBeInTheDocument();
    // O nome aparece na listagem, na descricao do fluxo e na opcao do select de
    // vinculo: todas as ocorrencias sao legitimas.
    expect(screen.getAllByText("Hospital Regional").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Central de Regulação").length).toBeGreaterThan(0);
    expect(screen.getByText("Transferência para UTI")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Nova unidade de referência" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Novo canal de comunicação" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Novo fluxo" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Desativar" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Reativar" })).toBeInTheDocument();
  });

  it("traduz tipo, meio, direcao e fluxo para rotulos legiveis", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({
      status: "allowed",
      context: ACTIVE_CONTEXT,
      canManage: true,
      network: makeNetwork(true),
    });

    const container = await renderPage();
    const html = container.innerHTML;

    // Os rotulos tambem aparecem como opcoes dos formularios do gestor.
    expect(screen.getAllByText("Hospital").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Plataforma de regulação").length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("Transferência").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Enviado pelo hospital").length,
    ).toBeGreaterThan(0);
    // Os codigos crus dos enums nunca aparecem como texto para o usuario.
    expect(html).not.toContain(">regulation_platform<");
    expect(html).not.toContain(">outbound<");
  });

  it("deixa explicito que a tela e configuracao, nao execucao", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({
      status: "allowed",
      context: ACTIVE_CONTEXT,
      canManage: true,
      network: makeNetwork(true),
    });

    await renderPage();

    expect(
      screen.getByText(/não representa um encaminhamento realizado/i),
    ).toBeInTheDocument();
  });

  it("leitor sem gestao nao ve formularios, controles nem referencias opacas", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({
      status: "allowed",
      context: ACTIVE_CONTEXT,
      canManage: false,
      network: makeNetwork(false),
    });

    const container = await renderPage();
    const html = container.innerHTML;

    expect(screen.getByText("Hospital Regional")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 3, name: "Nova unidade de referência" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Desativar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reativar" }),
    ).not.toBeInTheDocument();
    expect(html).not.toContain(FACILITY_REF);
    expect(html).not.toContain(CHANNEL_REF);
    expect(html).not.toContain(PATHWAY_REF);
    expect(html).not.toContain('name="managementRef"');
  });

  it("rede vazia orienta o gestor sem quebrar a pagina", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({
      status: "allowed",
      context: ACTIVE_CONTEXT,
      canManage: true,
      network: { facilities: [], channels: [], pathways: [] },
    });

    await renderPage();

    expect(
      screen.getByText("Nenhuma unidade de referência cadastrada para este hospital."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Nenhum canal de comunicação cadastrado para este hospital."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Nenhum fluxo configurado para este hospital."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Cadastre ao menos uma unidade de referência ativa e um canal de comunicação ativo/i,
      ),
    ).toBeInTheDocument();
  });

  it("nao expoe UUID, e-mail, papel nem codigo de permissao", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({
      status: "allowed",
      context: ACTIVE_CONTEXT,
      canManage: true,
      network: makeNetwork(true),
    });

    const container = await renderPage();
    const html = container.innerHTML;

    expect(html).not.toContain(ACTIVE_CONTEXT.hospitalId);
    expect(html).not.toContain(ACTIVE_CONTEXT.organizationId);
    expect(html).not.toContain("@");
    expect(html).not.toContain("referral_network");
    expect(html).not.toContain("hospital_admin");
    expect(html).not.toContain("canManage");
  });
});

describe("pagina da rede de referencia - demais estados", () => {
  it("denied usa mensagem generica, sem citar permissao interna", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({
      status: "denied",
      context: ACTIVE_CONTEXT,
    });

    const container = await renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Sem permissão para visualizar a rede de referência",
      }),
    ).toBeInTheDocument();
    expect(container.innerHTML).not.toContain("referral_network");
    expect(
      screen.queryByRole("heading", { level: 3, name: "Novo fluxo" }),
    ).not.toBeInTheDocument();
  });

  it("absent orienta a selecionar hospital", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({ status: "absent" });

    await renderPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "Selecione um hospital" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Selecionar hospital" }),
    ).toBeInTheDocument();
  });

  it("invalid orienta a selecionar novamente", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({ status: "invalid" });

    await renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Selecione novamente o hospital",
      }),
    ).toBeInTheDocument();
  });

  it("error oferece nova tentativa", async () => {
    mocks.resolveActiveReferralNetwork.mockResolvedValue({ status: "error" });

    await renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Não foi possível carregar a rede de referência",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Tentar novamente" }),
    ).toBeInTheDocument();
  });

  it.each(["allowed", "denied", "absent", "invalid", "error"])(
    "estado %s sempre oferece logout",
    async (status) => {
      mocks.resolveActiveReferralNetwork.mockResolvedValue(
        status === "allowed"
          ? {
              status,
              context: ACTIVE_CONTEXT,
              canManage: false,
              network: makeNetwork(false),
            }
          : status === "denied"
            ? { status, context: ACTIVE_CONTEXT }
            : { status },
      );

      await renderPage();

      expect(screen.getByRole("button", { name: "Sair" })).toBeInTheDocument();
    },
  );
});
