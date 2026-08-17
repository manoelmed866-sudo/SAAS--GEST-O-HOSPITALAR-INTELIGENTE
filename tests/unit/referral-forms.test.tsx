import { render, screen } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  useActionState: vi.fn(),
  createExternalFacilityAction: vi.fn(),
  createCommunicationChannelAction: vi.fn(),
  createReferralPathwayAction: vi.fn(),
}));

// Mock apenas useActionState de "react", preservando o restante, no mesmo
// padrao dos demais componentes cliente. As actions sao mockadas para nao
// importar dependencias de servidor.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();

  return { ...actual, useActionState: mocks.useActionState };
});

vi.mock("@/app/(protected)/painel/admin/rede-referencia/actions", () => ({
  createExternalFacilityAction: mocks.createExternalFacilityAction,
  createCommunicationChannelAction: mocks.createCommunicationChannelAction,
  createReferralPathwayAction: mocks.createReferralPathwayAction,
  changeReferralStatusAction: vi.fn(),
}));

const FACILITY_REF = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1";
const CHANNEL_REF = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2";

const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function setActionState(
  state: { status: string; message?: string },
  isPending = false,
) {
  mocks.useActionState.mockReturnValue([state, vi.fn(), isPending]);
}

async function importForms() {
  return import(
    "@/app/(protected)/painel/admin/rede-referencia/referral-create-forms"
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  setActionState({ status: "idle" });
});

describe("CreateExternalFacilityForm", () => {
  it("envia somente code, displayName, facilityKind e locality", async () => {
    const { CreateExternalFacilityForm } = await importForms();
    const { container } = render(<CreateExternalFacilityForm />);

    const names = [...container.querySelectorAll("input, select")].map(
      (input) => input.getAttribute("name"),
    );

    expect(names.sort()).toEqual([
      "code",
      "displayName",
      "facilityKind",
      "locality",
    ]);
    expect(
      screen.getByRole("button", { name: "Criar unidade de referência" }),
    ).toBeInTheDocument();
  });

  it("oferece a tipologia institucional sem exigir valor livre", async () => {
    const { CreateExternalFacilityForm } = await importForms();
    render(<CreateExternalFacilityForm />);

    expect(screen.getByRole("option", { name: "Hospital" })).toHaveAttribute(
      "value",
      "hospital",
    );
    expect(
      screen.getByRole("option", { name: "Central de regulação" }),
    ).toHaveAttribute("value", "regulation_center");
    expect(screen.getByRole("option", { name: "Outro" })).toHaveAttribute(
      "value",
      "other",
    );
  });

  it("exibe mensagem de resultado quando ha estado", async () => {
    setActionState({
      status: "success",
      message: "Unidade de referência criada com sucesso.",
    });
    const { CreateExternalFacilityForm } = await importForms();
    render(<CreateExternalFacilityForm />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Unidade de referência criada com sucesso.",
    );
  });

  it("desabilita os controles enquanto pendente", async () => {
    setActionState({ status: "idle" }, true);
    const { CreateExternalFacilityForm } = await importForms();
    render(<CreateExternalFacilityForm />);

    expect(
      screen.getByRole("button", { name: "Criar unidade de referência" }),
    ).toBeDisabled();
  });
});

describe("CreateCommunicationChannelForm", () => {
  it("envia somente code, displayName, medium e description", async () => {
    const { CreateCommunicationChannelForm } = await importForms();
    const { container } = render(<CreateCommunicationChannelForm />);

    const names = [...container.querySelectorAll("input, select")].map(
      (input) => input.getAttribute("name"),
    );

    expect(names.sort()).toEqual([
      "code",
      "description",
      "displayName",
      "medium",
    ]);
  });

  it("nao se limita a um unico meio de comunicacao", async () => {
    const { CreateCommunicationChannelForm } = await importForms();
    render(<CreateCommunicationChannelForm />);

    for (const label of [
      "Telefone",
      "Rádio",
      "E-mail",
      "Mensageria",
      "Sistema de informação",
      "Plataforma de regulação",
      "Presencial",
      "Outro",
    ]) {
      expect(screen.getByRole("option", { name: label })).toBeInTheDocument();
    }
  });
});

describe("CreateReferralPathwayForm", () => {
  it("sem unidade de referencia ativa orienta a sequencia e nao renderiza formulario", async () => {
    const { CreateReferralPathwayForm } = await importForms();
    const { container } = render(
      <CreateReferralPathwayForm
        channelOptions={[{ label: "Central", managementRef: CHANNEL_REF }]}
        facilityOptions={[]}
      />,
    );

    expect(
      screen.getByText(
        /Cadastre ao menos uma unidade de referência ativa e um canal de comunicação ativo/i,
      ),
    ).toBeInTheDocument();
    expect(container.querySelector("form")).toBeNull();
  });

  it("sem canal ativo orienta a sequencia e nao renderiza formulario", async () => {
    const { CreateReferralPathwayForm } = await importForms();
    const { container } = render(
      <CreateReferralPathwayForm
        channelOptions={[]}
        facilityOptions={[
          { label: "Hospital Regional", managementRef: FACILITY_REF },
        ]}
      />,
    );

    expect(container.querySelector("form")).toBeNull();
  });

  it("usa referencias opacas como valor dos selects de vinculo", async () => {
    const { CreateReferralPathwayForm } = await importForms();
    const { container } = render(
      <CreateReferralPathwayForm
        channelOptions={[
          { label: "Central de Regulação", managementRef: CHANNEL_REF },
        ]}
        facilityOptions={[
          { label: "Hospital Regional", managementRef: FACILITY_REF },
        ]}
      />,
    );

    expect(
      screen.getByRole("option", { name: "Hospital Regional" }),
    ).toHaveAttribute("value", FACILITY_REF);
    expect(
      screen.getByRole("option", { name: "Central de Regulação" }),
    ).toHaveAttribute("value", CHANNEL_REF);

    const names = [...container.querySelectorAll("input, select")].map(
      (input) => input.getAttribute("name"),
    );
    expect(names.sort()).toEqual([
      "channelRef",
      "code",
      "direction",
      "displayName",
      "facilityRef",
      "flowKind",
    ]);
    // Nenhum UUID no HTML do formulario.
    expect(container.innerHTML).not.toMatch(UUID_PATTERN);
  });

  it("oferece exatamente os tres tipos de fluxo oficiais da sprint", async () => {
    const { CreateReferralPathwayForm } = await importForms();
    render(
      <CreateReferralPathwayForm
        channelOptions={[{ label: "Central", managementRef: CHANNEL_REF }]}
        facilityOptions={[
          { label: "Hospital Regional", managementRef: FACILITY_REF },
        ]}
      />,
    );

    expect(
      screen.getByRole("option", { name: "Encaminhamento" }),
    ).toHaveAttribute("value", "referral");
    expect(screen.getByRole("option", { name: "Transferência" })).toHaveAttribute(
      "value",
      "transfer",
    );
    expect(screen.getByRole("option", { name: "Retorno" })).toHaveAttribute(
      "value",
      "return",
    );
    // Nenhum tipo de sprint futura (admissao, alta, chegada) e ofertado aqui.
    expect(screen.queryByRole("option", { name: "Admissão" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Alta" })).toBeNull();
  });

  it("oferece as duas direcoes institucionais", async () => {
    const { CreateReferralPathwayForm } = await importForms();
    render(
      <CreateReferralPathwayForm
        channelOptions={[{ label: "Central", managementRef: CHANNEL_REF }]}
        facilityOptions={[
          { label: "Hospital Regional", managementRef: FACILITY_REF },
        ]}
      />,
    );

    expect(
      screen.getByRole("option", { name: "Enviado pelo hospital" }),
    ).toHaveAttribute("value", "outbound");
    expect(
      screen.getByRole("option", { name: "Recebido pelo hospital" }),
    ).toHaveAttribute("value", "inbound");
  });
});
