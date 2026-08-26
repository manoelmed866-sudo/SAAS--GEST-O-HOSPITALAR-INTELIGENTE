const mocks = vi.hoisted(() => ({
  resolveActiveHospitalCapabilities: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}));

export {};

// Sprint 08 - testes das Server Actions de ocupacao (mocked Supabase)
//
// Cobre: entrada invalida rejeitada antes de qualquer consulta; ausencia de
// capacidade nega antes do banco; hospitalId/organizationId SEMPRE vem do
// gate mesmo quando o cliente tenta enviar valores no formData (tentativa de
// injecao); episodeId/bedId internos sao sempre resolvidos no servidor a
// partir das referencias opacas; transferencia usa a RPC transfer_episode_bed;
// erros do banco mapeados sem vazar detalhe interno.

vi.mock("@/lib/auth/capabilities", () => ({
  resolveActiveHospitalCapabilities: mocks.resolveActiveHospitalCapabilities,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

const GATE_CONTEXT = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  hospitalId: "22222222-2222-4222-8222-222222222222",
  hospitalCode: "hospital-alfa",
  hospitalDisplayName: "Hospital Alfa",
};

function mockCapabilities(overrides: Partial<Record<string, boolean>> = {}) {
  mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
    status: "active",
    context: GATE_CONTEXT,
    capabilities: {
      canReadHospital: true,
      canReadMemberships: true,
      canManageMemberships: true,
      canReadAudit: true,
      canSwitchContext: true,
      canReadStructure: true,
      canManageStructure: true,
      canReadReferralNetwork: true,
      canManageReferralNetwork: true,
      canReadPatients: true,
      canManagePatients: true,
      canReadCareEpisodes: true,
      canManageCareEpisodes: true,
      canReadClinicalNotes: true,
      canManageClinicalNotes: true,
      canReadBedOccupancy: true,
      canManageBedOccupancy: true,
      ...overrides,
    },
  });
}

function mockDenied() {
  mockCapabilities({ canManageBedOccupancy: false });
}

function buildForm(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return formData;
}

async function importActions() {
  return import("@/app/(protected)/painel/assistencia/ocupacao/actions");
}

const EPISODE_ID = "99999999-9999-4999-8999-999999999901";
const RESOLVED_BED_ID = "99999999-9999-4999-8999-999999999902";

// from() dispatcher: care_episodes/hospital_beds resolvem id por management_ref
// (select().eq().eq().maybeSingle()); bed_occupancies recebe o insert/update.
function mockResolvers({
  episodeFound = true,
  bedFound = true,
  insertError = null as { code?: string } | null,
  rpcError = null as { code?: string } | null,
  updateData = [{ id: "occupancy-1" }] as unknown[] | null,
  updateError = null as { code?: string } | null,
} = {}) {
  const insertSpy = vi.fn().mockReturnValue(
    Promise.resolve({ data: insertError ? null : { id: "new-occupancy" }, error: insertError }),
  );
  const rpcSpy = vi.fn().mockResolvedValue({ data: rpcError ? null : {}, error: rpcError });
  const updateSelectSpy = vi.fn().mockResolvedValue({ data: updateData, error: updateError });

  mocks.createClient.mockResolvedValue({
    from: (table: string) => {
      if (table === "care_episodes") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: episodeFound ? { id: EPISODE_ID } : null,
                    error: null,
                  }),
              }),
            }),
          }),
        };
      }
      if (table === "hospital_beds") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: bedFound ? { id: RESOLVED_BED_ID } : null,
                    error: null,
                  }),
              }),
            }),
          }),
        };
      }
      if (table === "bed_occupancies") {
        return {
          insert: insertSpy,
          update: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  select: updateSelectSpy,
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table: ${table}`);
    },
    rpc: rpcSpy,
  });

  return { insertSpy, rpcSpy, updateSelectSpy };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("assignEpisodeToBedAction", () => {
  it("rejeita referencia mal formada antes do gate", async () => {
    const { assignEpisodeToBedAction } = await importActions();

    const result = await assignEpisodeToBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "invalido", bedRef: "a".repeat(32), patientRef: "b".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("nega quando canManageBedOccupancy e falso, sem tocar no banco", async () => {
    mockDenied();
    const { assignEpisodeToBedAction } = await importActions();

    const result = await assignEpisodeToBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), bedRef: "b".repeat(32), patientRef: "c".repeat(32) }),
    );

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("ignora hospitalId/organizationId enviados no formData e usa somente o gate (tentativa de injecao)", async () => {
    mockCapabilities();
    const { insertSpy } = mockResolvers();
    const { assignEpisodeToBedAction } = await importActions();

    await assignEpisodeToBedAction(
      { status: "idle" },
      buildForm({
        episodeRef: "a".repeat(32),
        bedRef: "b".repeat(32),
        patientRef: "c".repeat(32),
        hospitalId: "99999999-9999-4999-8999-999999999999",
        organizationId: "88888888-8888-4888-8888-888888888888",
      }),
    );

    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        hospital_id: GATE_CONTEXT.hospitalId,
        organization_id: GATE_CONTEXT.organizationId,
        episode_id: EPISODE_ID,
        bed_id: RESOLVED_BED_ID,
      }),
    );
  });

  it("referencia de episodio inexistente produz blocked sem enumerar motivo", async () => {
    mockCapabilities();
    mockResolvers({ episodeFound: false });
    const { assignEpisodeToBedAction } = await importActions();

    const result = await assignEpisodeToBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), bedRef: "b".repeat(32), patientRef: "c".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
  });

  it("mapeia 23505 (leito/episodio ja ocupado) para mensagem amigavel especifica", async () => {
    mockCapabilities();
    mockResolvers({ insertError: { code: "23505" } });
    const { assignEpisodeToBedAction } = await importActions();

    const result = await assignEpisodeToBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), bedRef: "b".repeat(32), patientRef: "c".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.message).toMatch(/ocupa/i);
    }
  });

  it("mapeia 23514/check_violation (episodio fechado ou leito inativo) para mensagem amigavel", async () => {
    mockCapabilities();
    mockResolvers({ insertError: { code: "23514" } });
    const { assignEpisodeToBedAction } = await importActions();

    const result = await assignEpisodeToBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), bedRef: "b".repeat(32), patientRef: "c".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.message).toMatch(/aberto|ativo/i);
    }
  });

  it("mapeia 42501 para denied sem vazar detalhe interno", async () => {
    mockCapabilities();
    mockResolvers({ insertError: { code: "42501" } });
    const { assignEpisodeToBedAction } = await importActions();

    const result = await assignEpisodeToBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), bedRef: "b".repeat(32), patientRef: "c".repeat(32) }),
    );

    expect(result.status).toBe("denied");
  });
});

describe("transferEpisodeBedAction", () => {
  it("rejeita referencia mal formada antes do gate", async () => {
    const { transferEpisodeBedAction } = await importActions();

    const result = await transferEpisodeBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "invalido", targetBedRef: "a".repeat(32), patientRef: "b".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("nega quando canManageBedOccupancy e falso", async () => {
    mockDenied();
    const { transferEpisodeBedAction } = await importActions();

    const result = await transferEpisodeBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), targetBedRef: "b".repeat(32), patientRef: "c".repeat(32) }),
    );

    expect(result.status).toBe("denied");
  });

  it("chama a RPC transfer_episode_bed com episodeId/bedId internos resolvidos no servidor (nunca UUID do cliente)", async () => {
    mockCapabilities();
    const { rpcSpy } = mockResolvers();
    const { transferEpisodeBedAction } = await importActions();

    await transferEpisodeBedAction(
      { status: "idle" },
      buildForm({
        episodeRef: "a".repeat(32),
        targetBedRef: "b".repeat(32),
        patientRef: "c".repeat(32),
      }),
    );

    expect(rpcSpy).toHaveBeenCalledWith("transfer_episode_bed", {
      target_episode_id: EPISODE_ID,
      target_bed_id: RESOLVED_BED_ID,
    });
  });

  it("mapeia 23505 (destino ja ocupado) para mensagem amigavel especifica", async () => {
    mockCapabilities();
    mockResolvers({ rpcError: { code: "23505" } });
    const { transferEpisodeBedAction } = await importActions();

    const result = await transferEpisodeBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), targetBedRef: "b".repeat(32), patientRef: "c".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
  });
});

describe("releaseEpisodeBedAction", () => {
  it("rejeita referencia mal formada antes do gate", async () => {
    const { releaseEpisodeBedAction } = await importActions();

    const result = await releaseEpisodeBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "invalido", patientRef: "b".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("nega quando canManageBedOccupancy e falso", async () => {
    mockDenied();
    const { releaseEpisodeBedAction } = await importActions();

    const result = await releaseEpisodeBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), patientRef: "b".repeat(32) }),
    );

    expect(result.status).toBe("denied");
  });

  it("zero linhas afetadas (sem ocupacao ativa) retorna blocked sem enumerar motivo", async () => {
    mockCapabilities();
    mockResolvers({ updateData: [] });
    const { releaseEpisodeBedAction } = await importActions();

    const result = await releaseEpisodeBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), patientRef: "b".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
  });

  it("libera com sucesso quando ha ocupacao ativa", async () => {
    mockCapabilities();
    mockResolvers({ updateData: [{ id: "occupancy-1" }] });
    const { releaseEpisodeBedAction } = await importActions();

    const result = await releaseEpisodeBedAction(
      { status: "idle" },
      buildForm({ episodeRef: "a".repeat(32), patientRef: "b".repeat(32) }),
    );

    expect(result.status).toBe("success");
  });
});
