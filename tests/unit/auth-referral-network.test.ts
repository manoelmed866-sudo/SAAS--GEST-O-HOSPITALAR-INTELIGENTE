const mocks = vi.hoisted(() => ({
  resolveActiveHospitalCapabilities: vi.fn(),
  createClient: vi.fn(),
  from: vi.fn(),
}));

export {};

// Esta suite mocka resolveActiveHospitalCapabilities (que ja revalida o
// contexto sob RLS) e o cliente Supabase server-side. Ela cobre a ORQUESTRACAO
// do resolver da rede de referencia: gate por canReadReferralNetwork, resolucao
// dos nomes de unidade externa e canal em cada fluxo, exposicao de referencias
// opacas somente para quem gerencia e o comportamento fail-closed. O RLS real e
// comprovado pelo teste pgTAP 012 da Sprint 06.

vi.mock("@/lib/auth/capabilities", () => ({
  resolveActiveHospitalCapabilities: mocks.resolveActiveHospitalCapabilities,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

const ACTIVE_CONTEXT = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  hospitalId: "22222222-2222-4222-8222-222222222222",
  hospitalCode: "hospital-alfa",
  hospitalDisplayName: "Hospital Alfa",
};

const FACILITY_ID = "33333333-3333-4333-8333-333333333331";
const CHANNEL_ID = "44444444-4444-4444-8444-444444444441";

const FACILITY_REF = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1";
const CHANNEL_REF = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2";
const PATHWAY_REF = "ccccccccccccccccccccccccccccccc3";

const FACILITY_ROW = {
  id: FACILITY_ID,
  code: "hospital-regional",
  display_name: "Hospital Regional",
  facility_kind: "hospital" as const,
  locality: "Oriximiná - PA",
  status: "active" as const,
  management_ref: FACILITY_REF,
};

const CHANNEL_ROW = {
  id: CHANNEL_ID,
  code: "central-regulacao",
  display_name: "Central de Regulação",
  medium: "regulation_platform" as const,
  description: "Canal institucional de regulação",
  status: "active" as const,
  management_ref: CHANNEL_REF,
};

const PATHWAY_ROW = {
  facility_id: FACILITY_ID,
  channel_id: CHANNEL_ID,
  code: "transferencia-alta-complexidade",
  display_name: "Transferência de alta complexidade",
  direction: "outbound" as const,
  flow_kind: "transfer" as const,
  status: "inactive" as const,
  management_ref: PATHWAY_REF,
};

type QueryResponse = { data: unknown; error: unknown };

type RecordedQuery = {
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  order: ReturnType<typeof vi.fn>;
};

const recordedQueries = new Map<string, RecordedQuery>();

function configureTables(responses: Record<string, QueryResponse>) {
  recordedQueries.clear();
  mocks.from.mockImplementation((table: string) => {
    const response = responses[table] ?? { data: [], error: null };
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      order: vi.fn(() => builder),
      then: (
        onFulfilled: (value: QueryResponse) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(response).then(onFulfilled, onRejected),
    };
    recordedQueries.set(table, {
      select: builder.select,
      eq: builder.eq,
      order: builder.order,
    });
    return builder;
  });
  mocks.createClient.mockResolvedValue({ from: mocks.from });
}

function mockCapabilities(overrides: {
  canReadReferralNetwork: boolean;
  canManageReferralNetwork: boolean;
}) {
  mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
    status: "active",
    context: ACTIVE_CONTEXT,
    capabilities: {
      canReadHospital: true,
      canReadMemberships: false,
      canManageMemberships: false,
      canReadAudit: false,
      canSwitchContext: true,
      canReadStructure: false,
      canManageStructure: false,
      ...overrides,
    },
  });
}

const FULL_RESPONSES = {
  external_facilities: { data: [FACILITY_ROW], error: null },
  communication_channels: { data: [CHANNEL_ROW], error: null },
  referral_pathways: { data: [PATHWAY_ROW], error: null },
};

async function importResolver() {
  const mod = await import("@/lib/auth/referral-network");

  return mod.resolveActiveReferralNetwork;
}

describe("resolveActiveReferralNetwork - propagacao e gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("propaga absent sem tocar no banco", async () => {
    mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
      status: "absent",
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "absent" });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("propaga invalid sem tocar no banco", async () => {
    mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
      status: "invalid",
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "invalid" });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("propaga error sem tocar no banco", async () => {
    mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
      status: "error",
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("nega sem canReadReferralNetwork, preservando o contexto e sem consulta", async () => {
    mockCapabilities({
      canReadReferralNetwork: false,
      canManageReferralNetwork: false,
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({
      status: "denied",
      context: ACTIVE_CONTEXT,
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("canManageStructure nao concede leitura da rede de referencia", async () => {
    mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
      status: "active",
      context: ACTIVE_CONTEXT,
      capabilities: {
        canReadHospital: true,
        canReadMemberships: true,
        canManageMemberships: true,
        canReadAudit: true,
        canSwitchContext: true,
        canReadStructure: true,
        canManageStructure: true,
        canReadReferralNetwork: false,
        canManageReferralNetwork: false,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({
      status: "denied",
      context: ACTIVE_CONTEXT,
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("o resolver nao aceita argumentos externos", async () => {
    const resolve = await importResolver();

    expect(resolve.length).toBe(0);
  });
});

describe("resolveActiveReferralNetwork - caminho allowed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("monta unidades, canais e fluxos com os vinculos resolvidos por nome", async () => {
    mockCapabilities({
      canReadReferralNetwork: true,
      canManageReferralNetwork: true,
    });
    configureTables(FULL_RESPONSES);
    const resolve = await importResolver();

    const result = await resolve();

    expect(result).toEqual({
      status: "allowed",
      context: ACTIVE_CONTEXT,
      canManage: true,
      network: {
        facilities: [
          {
            code: "hospital-regional",
            displayName: "Hospital Regional",
            facilityKind: "hospital",
            locality: "Oriximiná - PA",
            status: "active",
            managementRef: FACILITY_REF,
          },
        ],
        channels: [
          {
            code: "central-regulacao",
            displayName: "Central de Regulação",
            medium: "regulation_platform",
            description: "Canal institucional de regulação",
            status: "active",
            managementRef: CHANNEL_REF,
          },
        ],
        pathways: [
          {
            code: "transferencia-alta-complexidade",
            displayName: "Transferência de alta complexidade",
            direction: "outbound",
            flowKind: "transfer",
            facilityDisplayName: "Hospital Regional",
            channelDisplayName: "Central de Regulação",
            status: "inactive",
            managementRef: PATHWAY_REF,
          },
        ],
      },
    });
  });

  it("nenhum UUID interno aparece no resultado", async () => {
    mockCapabilities({
      canReadReferralNetwork: true,
      canManageReferralNetwork: true,
    });
    configureTables(FULL_RESPONSES);
    const resolve = await importResolver();

    const result = await resolve();
    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain(FACILITY_ID);
    expect(serialized).not.toContain(CHANNEL_ID);
  });

  it("leitor sem gestao recebe referencias nulas e canManage false", async () => {
    mockCapabilities({
      canReadReferralNetwork: true,
      canManageReferralNetwork: false,
    });
    configureTables(FULL_RESPONSES);
    const resolve = await importResolver();

    const result = await resolve();

    if (result.status !== "allowed") {
      throw new Error("esperava status allowed");
    }
    expect(result.canManage).toBe(false);
    expect(result.network.facilities[0].managementRef).toBeNull();
    expect(result.network.channels[0].managementRef).toBeNull();
    expect(result.network.pathways[0].managementRef).toBeNull();

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(FACILITY_REF);
    expect(serialized).not.toContain(CHANNEL_REF);
    expect(serialized).not.toContain(PATHWAY_REF);
  });

  it("todas as consultas filtram pelo hospital do contexto ativo", async () => {
    mockCapabilities({
      canReadReferralNetwork: true,
      canManageReferralNetwork: true,
    });
    configureTables(FULL_RESPONSES);
    const resolve = await importResolver();

    await resolve();

    for (const table of [
      "external_facilities",
      "communication_channels",
      "referral_pathways",
    ]) {
      const query = recordedQueries.get(table);
      expect(query).toBeDefined();
      expect(query?.eq).toHaveBeenCalledWith(
        "hospital_id",
        ACTIVE_CONTEXT.hospitalId,
      );
    }
  });

  it("nenhuma consulta e feita a tabelas de estrutura ou de paciente", async () => {
    mockCapabilities({
      canReadReferralNetwork: true,
      canManageReferralNetwork: true,
    });
    configureTables(FULL_RESPONSES);
    const resolve = await importResolver();

    await resolve();

    const queriedTables = [...recordedQueries.keys()];
    expect(queriedTables).toEqual([
      "external_facilities",
      "communication_channels",
      "referral_pathways",
    ]);
  });

  it("rede vazia e um resultado valido", async () => {
    mockCapabilities({
      canReadReferralNetwork: true,
      canManageReferralNetwork: false,
    });
    configureTables({});
    const resolve = await importResolver();

    const result = await resolve();

    expect(result).toEqual({
      status: "allowed",
      context: ACTIVE_CONTEXT,
      canManage: false,
      network: { facilities: [], channels: [], pathways: [] },
    });
  });
});

describe("resolveActiveReferralNetwork - fail-closed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCapabilities({
      canReadReferralNetwork: true,
      canManageReferralNetwork: true,
    });
  });

  it.each([
    "external_facilities",
    "communication_channels",
    "referral_pathways",
  ])("retorna error quando a consulta de %s falha", async (table) => {
    configureTables({
      ...FULL_RESPONSES,
      [table]: { data: null, error: { message: "falha" } },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("retorna error quando o fluxo aponta para unidade externa invisivel", async () => {
    configureTables({
      ...FULL_RESPONSES,
      referral_pathways: {
        data: [
          {
            ...PATHWAY_ROW,
            facility_id: "99999999-9999-4999-8999-999999999999",
          },
        ],
        error: null,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("retorna error quando o fluxo aponta para canal invisivel", async () => {
    configureTables({
      ...FULL_RESPONSES,
      referral_pathways: {
        data: [
          {
            ...PATHWAY_ROW,
            channel_id: "99999999-9999-4999-8999-999999999999",
          },
        ],
        error: null,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("retorna error quando uma linha tem propriedade inesperada", async () => {
    configureTables({
      ...FULL_RESPONSES,
      external_facilities: {
        data: [{ ...FACILITY_ROW, secret_column: "x" }],
        error: null,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("retorna error quando o status esta fora do enum fechado", async () => {
    configureTables({
      ...FULL_RESPONSES,
      communication_channels: {
        data: [{ ...CHANNEL_ROW, status: "archived" }],
        error: null,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("retorna error quando o tipo da unidade externa esta fora do enum fechado", async () => {
    configureTables({
      ...FULL_RESPONSES,
      external_facilities: {
        data: [{ ...FACILITY_ROW, facility_kind: "spaceship" }],
        error: null,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("retorna error quando o tipo de fluxo esta fora do enum fechado", async () => {
    configureTables({
      ...FULL_RESPONSES,
      referral_pathways: {
        data: [{ ...PATHWAY_ROW, flow_kind: "admission" }],
        error: null,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("retorna error quando a direcao esta fora do enum fechado", async () => {
    configureTables({
      ...FULL_RESPONSES,
      referral_pathways: {
        data: [{ ...PATHWAY_ROW, direction: "sideways" }],
        error: null,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("retorna error quando a referencia opaca nao tem 32 hex", async () => {
    configureTables({
      ...FULL_RESPONSES,
      external_facilities: {
        data: [{ ...FACILITY_ROW, management_ref: "not-a-ref" }],
        error: null,
      },
    });
    const resolve = await importResolver();

    expect(await resolve()).toEqual({ status: "error" });
  });

  it("nunca devolve rede parcial em resposta malformada", async () => {
    configureTables({
      ...FULL_RESPONSES,
      communication_channels: {
        data: [{ ...CHANNEL_ROW, display_name: null }],
        error: null,
      },
    });
    const resolve = await importResolver();

    const result = await resolve();

    expect(result).toEqual({ status: "error" });
    expect(result).not.toHaveProperty("network");
  });
});
