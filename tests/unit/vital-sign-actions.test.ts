const mocks = vi.hoisted(() => ({
  resolveActiveHospitalCapabilities: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}));

export {};

// Sprint 10 - testes das Server Actions de sinais vitais (mocked Supabase)
//
// Cobre: entrada invalida rejeitada antes de qualquer consulta; ausencia de
// capacidade nega antes do banco; hospitalId/organizationId/patientId/
// recordedBy SEMPRE vem do gate/episodio, mesmo quando o cliente tenta
// enviar valores no formData (tentativa de injecao); episodio fechado
// bloqueia novo registro; registro parcial e permitido (nenhum campo
// obrigatorio individualmente); check_violation do banco (episodio fechado,
// nenhum parametro, recorded_at fora dos limites) mapeado sem vazar detalhe
// interno; correcao resolve corrects_record_id no servidor a partir da
// referencia opaca, restrito ao mesmo episodio.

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
      canReadVitalSigns: true,
      canManageVitalSigns: true,
      ...overrides,
    },
  });
}

function mockDenied() {
  mockCapabilities({ canManageVitalSigns: false });
}

function buildForm(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return formData;
}

async function importActions() {
  return import(
    "@/app/(protected)/painel/assistencia/pacientes/[patientRef]/vital-sign-actions"
  );
}

const EPISODE_ID = "99999999-9999-4999-8999-999999999901";
const PATIENT_ID = "99999999-9999-4999-8999-999999999902";
const CORRECTS_ID = "99999999-9999-4999-8999-999999999903";

function mockResolvers({
  episodeFound = true,
  episodeStatus = "open" as "open" | "closed",
  correctsFound = true,
  insertError = null as { code?: string } | null,
} = {}) {
  const insertSpy = vi
    .fn()
    .mockReturnValue(Promise.resolve({ data: insertError ? null : {}, error: insertError }));

  mocks.createClient.mockResolvedValue({
    from: (table: string) => {
      if (table === "care_episodes") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: episodeFound
                      ? { id: EPISODE_ID, patient_id: PATIENT_ID, status: episodeStatus }
                      : null,
                    error: null,
                  }),
              }),
            }),
          }),
        };
      }
      if (table === "vital_sign_records") {
        return {
          insert: insertSpy,
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: correctsFound ? { id: CORRECTS_ID } : null,
                      error: null,
                    }),
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  });

  return { insertSpy };
}

const VALID_FIELDS = {
  episodeRef: "a".repeat(32),
  patientRef: "b".repeat(32),
  recordedAt: "2026-08-30T10:10",
  systolicBp: "118",
  diastolicBp: "72",
  meanArterialPressure: "",
  heartRate: "86",
  respiratoryRate: "18",
  oxygenSaturation: "97",
  temperature: "36.7",
  capillaryGlucose: "126",
  painScore: "2",
  glasgowTotal: "15",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createVitalSignRecordAction", () => {
  it("rejeita referencia mal formada antes do gate", async () => {
    const { createVitalSignRecordAction } = await importActions();

    const result = await createVitalSignRecordAction(
      { status: "idle" },
      buildForm({ ...VALID_FIELDS, episodeRef: "invalido" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("rejeita data/hora mal formada antes do gate", async () => {
    const { createVitalSignRecordAction } = await importActions();

    const result = await createVitalSignRecordAction(
      { status: "idle" },
      buildForm({ ...VALID_FIELDS, recordedAt: "30/08/2026" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("rejeita valor nao-numerico em campo numerico antes do gate", async () => {
    const { createVitalSignRecordAction } = await importActions();

    const result = await createVitalSignRecordAction(
      { status: "idle" },
      buildForm({ ...VALID_FIELDS, heartRate: "abc" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("aceita registro totalmente parcial (somente um parametro preenchido)", async () => {
    mockCapabilities();
    const { insertSpy } = mockResolvers();
    const { createVitalSignRecordAction } = await importActions();

    const partial = {
      episodeRef: "a".repeat(32),
      patientRef: "b".repeat(32),
      recordedAt: "2026-08-30T10:10",
      systolicBp: "",
      diastolicBp: "",
      meanArterialPressure: "",
      heartRate: "",
      respiratoryRate: "",
      oxygenSaturation: "",
      temperature: "",
      capillaryGlucose: "126",
      painScore: "",
      glasgowTotal: "",
    };

    const result = await createVitalSignRecordAction({ status: "idle" }, buildForm(partial));

    expect(result.status).toBe("success");
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ capillary_glucose_mg_dl: 126, systolic_bp_mm_hg: null }),
    );
  });

  it("nega quando canManageVitalSigns e falso, sem tocar no banco", async () => {
    mockDenied();
    const { createVitalSignRecordAction } = await importActions();

    const result = await createVitalSignRecordAction({ status: "idle" }, buildForm(VALID_FIELDS));

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("episodio nao encontrado (referencia obsoleta) e bloqueado", async () => {
    mockCapabilities();
    mockResolvers({ episodeFound: false });
    const { createVitalSignRecordAction } = await importActions();

    const result = await createVitalSignRecordAction({ status: "idle" }, buildForm(VALID_FIELDS));

    expect(result.status).toBe("blocked");
  });

  it("episodio fechado bloqueia novo registro antes mesmo do insert", async () => {
    mockCapabilities();
    const { insertSpy } = mockResolvers({ episodeStatus: "closed" });
    const { createVitalSignRecordAction } = await importActions();

    const result = await createVitalSignRecordAction({ status: "idle" }, buildForm(VALID_FIELDS));

    expect(result.status).toBe("blocked");
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("ignora patientId/hospitalId/organizationId/recordedBy enviados no formData (tentativa de injecao)", async () => {
    mockCapabilities();
    const { insertSpy } = mockResolvers();
    const { createVitalSignRecordAction } = await importActions();

    await createVitalSignRecordAction(
      { status: "idle" },
      buildForm({
        ...VALID_FIELDS,
        patientId: "99999999-9999-4999-8999-999999999999",
        hospitalId: "88888888-8888-4888-8888-888888888888",
        organizationId: "77777777-7777-4777-8777-777777777777",
        recordedBy: "66666666-6666-4666-8666-666666666666",
      }),
    );

    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        organization_id: GATE_CONTEXT.organizationId,
        hospital_id: GATE_CONTEXT.hospitalId,
        patient_id: PATIENT_ID,
        episode_id: EPISODE_ID,
      }),
    );
    const insertedPayload = insertSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(insertedPayload).not.toHaveProperty("recorded_by");
    expect(insertedPayload).not.toHaveProperty("id");
  });

  it("check_violation do banco (nenhum parametro, episodio fechado ou recorded_at invalido) e mapeado para blocked sem vazar codigo", async () => {
    mockCapabilities();
    mockResolvers({ insertError: { code: "23514" } });
    const { createVitalSignRecordAction } = await importActions();

    const result = await createVitalSignRecordAction({ status: "idle" }, buildForm(VALID_FIELDS));

    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.message).not.toMatch(/23514|check_violation/);
    }
  });

  it("42501 do banco e mapeado para denied", async () => {
    mockCapabilities();
    mockResolvers({ insertError: { code: "42501" } });
    const { createVitalSignRecordAction } = await importActions();

    const result = await createVitalSignRecordAction({ status: "idle" }, buildForm(VALID_FIELDS));

    expect(result.status).toBe("denied");
  });
});

describe("createVitalSignCorrectionAction", () => {
  const CORRECTION_FIELDS = { ...VALID_FIELDS, correctsRecordRef: "c".repeat(32) };

  it("rejeita correctsRecordRef mal formado antes do gate", async () => {
    const { createVitalSignCorrectionAction } = await importActions();

    const result = await createVitalSignCorrectionAction(
      { status: "idle" },
      buildForm({ ...CORRECTION_FIELDS, correctsRecordRef: "invalido" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("registro a corrigir nao encontrado no mesmo episodio e bloqueado", async () => {
    mockCapabilities();
    mockResolvers({ correctsFound: false });
    const { createVitalSignCorrectionAction } = await importActions();

    const result = await createVitalSignCorrectionAction(
      { status: "idle" },
      buildForm(CORRECTION_FIELDS),
    );

    expect(result.status).toBe("blocked");
  });

  it("resolve corrects_record_id no servidor e inclui no insert", async () => {
    mockCapabilities();
    const { insertSpy } = mockResolvers();
    const { createVitalSignCorrectionAction } = await importActions();

    const result = await createVitalSignCorrectionAction(
      { status: "idle" },
      buildForm(CORRECTION_FIELDS),
    );

    expect(result.status).toBe("success");
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ corrects_record_id: CORRECTS_ID }),
    );
  });

  it("episodio fechado bloqueia correcao antes mesmo de resolver o registro original", async () => {
    mockCapabilities();
    const { insertSpy } = mockResolvers({ episodeStatus: "closed" });
    const { createVitalSignCorrectionAction } = await importActions();

    const result = await createVitalSignCorrectionAction(
      { status: "idle" },
      buildForm(CORRECTION_FIELDS),
    );

    expect(result.status).toBe("blocked");
    expect(insertSpy).not.toHaveBeenCalled();
  });
});
