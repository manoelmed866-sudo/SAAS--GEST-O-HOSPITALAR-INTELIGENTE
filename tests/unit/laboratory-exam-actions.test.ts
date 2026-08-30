const mocks = vi.hoisted(() => ({
  resolveActiveHospitalCapabilities: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}));

export {};

// Sprint 11 - testes das Server Actions de exames laboratoriais (mocked Supabase)
//
// Cobre: entrada invalida rejeitada antes de qualquer consulta; ausencia de
// capacidade nega antes do banco; hospitalId/organizationId/patientId/
// requestedBy/collectedBy/reportedBy SEMPRE vem do gate/episodio/auth.getUser(),
// mesmo quando o cliente tenta enviar valores no formData (tentativa de
// injecao); episodio fechado bloqueia nova solicitacao; solicitacao
// cancelada/nao encontrada bloqueia coleta e resultado; numeric XOR text;
// correcao resolve corrects_result_id no servidor, restrito ao mesmo item.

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

const EPISODE_ID = "99999999-9999-4999-8999-999999999901";
const PATIENT_ID = "99999999-9999-4999-8999-999999999902";
const ORDER_ID = "99999999-9999-4999-8999-999999999903";
const ITEM_ID = "99999999-9999-4999-8999-999999999904";
const CORRECTS_ID = "99999999-9999-4999-8999-999999999905";
const USER_ID = "99999999-9999-4999-8999-999999999906";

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
      canReadLaboratoryExams: true,
      canManageLaboratoryExams: true,
      ...overrides,
    },
  });
}

function mockDenied() {
  mockCapabilities({ canManageLaboratoryExams: false });
}

function buildForm(fields: Record<string, string | string[]>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const entry of value) {
        formData.append(key, entry);
      }
    } else {
      formData.set(key, value);
    }
  }
  return formData;
}

async function importActions() {
  return import(
    "@/app/(protected)/painel/assistencia/pacientes/[patientRef]/laboratory-exam-actions"
  );
}

function mockSupabaseForOrderCreation({
  episodeFound = true,
  episodeStatus = "open" as "open" | "closed",
  orderInsertError = null as { code?: string } | null,
  itemsInsertError = null as { code?: string } | null,
} = {}) {
  const orderInsertSpy = vi.fn().mockReturnValue({
    select: () => ({
      single: () =>
        Promise.resolve({
          data: orderInsertError ? null : { id: ORDER_ID },
          error: orderInsertError,
        }),
    }),
  });
  const itemsInsertSpy = vi.fn().mockReturnValue(Promise.resolve({ error: itemsInsertError }));

  mocks.createClient.mockResolvedValue({
    from: (table: string) => {
      if (table === "care_episodes") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: episodeFound ? { id: EPISODE_ID, patient_id: PATIENT_ID, status: episodeStatus } : null,
                    error: null,
                  }),
              }),
            }),
          }),
        };
      }
      if (table === "laboratory_orders") {
        return { insert: orderInsertSpy };
      }
      if (table === "laboratory_order_items") {
        return { insert: itemsInsertSpy };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  });

  return { orderInsertSpy, itemsInsertSpy };
}

function mockSupabaseForOrderTransition({
  orderFound = true,
  orderStatus = "requested" as string,
} = {}) {
  const updateSpy = vi.fn().mockReturnValue({ eq: () => Promise.resolve({ error: null }) });

  mocks.createClient.mockResolvedValue({
    auth: {
      getUser: () => Promise.resolve({ data: { user: { id: USER_ID } }, error: null }),
    },
    from: (table: string) => {
      if (table === "laboratory_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: orderFound ? { id: ORDER_ID, status: orderStatus } : null,
                    error: null,
                  }),
              }),
            }),
          }),
          update: updateSpy,
        };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  });

  return { updateSpy };
}

function mockSupabaseForResult({
  orderFound = true,
  orderStatus = "collected" as string,
  itemFound = true,
  correctsFound = true,
  resultInsertError = null as { code?: string } | null,
} = {}) {
  const resultInsertSpy = vi.fn().mockReturnValue(Promise.resolve({ error: resultInsertError }));
  const orderUpdateSpy = vi.fn().mockReturnValue({ eq: () => Promise.resolve({ error: null }) });

  mocks.createClient.mockResolvedValue({
    from: (table: string) => {
      if (table === "laboratory_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: orderFound
                      ? { id: ORDER_ID, patient_id: PATIENT_ID, episode_id: EPISODE_ID, status: orderStatus }
                      : null,
                    error: null,
                  }),
              }),
            }),
          }),
          update: orderUpdateSpy,
        };
      }
      if (table === "laboratory_order_items") {
        return {
          select: (cols: string, options?: { head?: boolean }) => {
            if (options?.head) {
              return { eq: () => Promise.resolve({ count: 1, error: null }) };
            }
            return {
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: () =>
                      Promise.resolve({ data: itemFound ? { id: ITEM_ID } : null, error: null }),
                  }),
                }),
              }),
            };
          },
        };
      }
      if (table === "laboratory_results") {
        return {
          insert: resultInsertSpy,
          select: (cols: string, options?: { head?: boolean }) => {
            if (options?.head) {
              return { eq: () => Promise.resolve({ count: 1, error: null }) };
            }
            if (cols === "order_item_id") {
              return { eq: () => Promise.resolve({ data: [{ order_item_id: ITEM_ID }], error: null }) };
            }
            return {
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: () =>
                      Promise.resolve({ data: correctsFound ? { id: CORRECTS_ID } : null, error: null }),
                  }),
                }),
              }),
            };
          },
        };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  });

  return { resultInsertSpy, orderUpdateSpy };
}

const ORDER_VALID_FIELDS = {
  episodeRef: "a".repeat(32),
  patientRef: "b".repeat(32),
  examName: ["Hemograma", "Sódio"],
  localCode: ["", ""],
  specimenType: ["", ""],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createLaboratoryOrderAction", () => {
  it("rejeita quando nenhum item com nome valido e informado", async () => {
    const { createLaboratoryOrderAction } = await importActions();

    const result = await createLaboratoryOrderAction(
      { status: "idle" },
      buildForm({ ...ORDER_VALID_FIELDS, examName: ["", ""] }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("rejeita referencia mal formada antes do gate", async () => {
    const { createLaboratoryOrderAction } = await importActions();

    const result = await createLaboratoryOrderAction(
      { status: "idle" },
      buildForm({ ...ORDER_VALID_FIELDS, episodeRef: "invalido" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("nega quando canManageLaboratoryExams e falso, sem tocar no banco", async () => {
    mockDenied();
    const { createLaboratoryOrderAction } = await importActions();

    const result = await createLaboratoryOrderAction({ status: "idle" }, buildForm(ORDER_VALID_FIELDS));

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("episodio fechado bloqueia nova solicitacao antes do insert", async () => {
    mockCapabilities();
    const { orderInsertSpy } = mockSupabaseForOrderCreation({ episodeStatus: "closed" });
    const { createLaboratoryOrderAction } = await importActions();

    const result = await createLaboratoryOrderAction({ status: "idle" }, buildForm(ORDER_VALID_FIELDS));

    expect(result.status).toBe("blocked");
    expect(orderInsertSpy).not.toHaveBeenCalled();
  });

  it("cria solicitacao com itens, derivando patient/episode/hospital/organization no servidor", async () => {
    mockCapabilities();
    const { orderInsertSpy, itemsInsertSpy } = mockSupabaseForOrderCreation();
    const { createLaboratoryOrderAction } = await importActions();

    const result = await createLaboratoryOrderAction(
      { status: "idle" },
      buildForm({
        ...ORDER_VALID_FIELDS,
        patientId: "88888888-8888-4888-8888-888888888888",
        hospitalId: "77777777-7777-4777-8777-777777777777",
        requestedBy: "66666666-6666-4666-8666-666666666666",
      }),
    );

    expect(result.status).toBe("success");
    expect(orderInsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        organization_id: GATE_CONTEXT.organizationId,
        hospital_id: GATE_CONTEXT.hospitalId,
        patient_id: PATIENT_ID,
        episode_id: EPISODE_ID,
        status: "requested",
      }),
    );
    const orderPayload = orderInsertSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(orderPayload).not.toHaveProperty("requested_by");
    expect(orderPayload).not.toHaveProperty("id");

    expect(itemsInsertSpy).toHaveBeenCalledWith([
      expect.objectContaining({ order_id: ORDER_ID, exam_name: "Hemograma" }),
      expect.objectContaining({ order_id: ORDER_ID, exam_name: "Sódio" }),
    ]);
  });

  it("erro do banco na criacao da solicitacao e mapeado sem vazar codigo", async () => {
    mockCapabilities();
    mockSupabaseForOrderCreation({ orderInsertError: { code: "23514" } });
    const { createLaboratoryOrderAction } = await importActions();

    const result = await createLaboratoryOrderAction({ status: "idle" }, buildForm(ORDER_VALID_FIELDS));

    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.message).not.toMatch(/23514|check_violation/);
    }
  });
});

describe("markLaboratoryOrderCollectedAction", () => {
  const FIELDS = { orderRef: "c".repeat(32), patientRef: "b".repeat(32) };

  it("registra coleta com collected_by derivado de auth.getUser(), nunca do formData", async () => {
    mockCapabilities();
    const { updateSpy } = mockSupabaseForOrderTransition({ orderStatus: "requested" });
    const { markLaboratoryOrderCollectedAction } = await importActions();

    const result = await markLaboratoryOrderCollectedAction(
      { status: "idle" },
      buildForm({ ...FIELDS, collectedBy: "55555555-5555-4555-8555-555555555555" }),
    );

    expect(result.status).toBe("success");
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "collected", collected_by: USER_ID }),
    );
  });

  it("solicitacao ja coletada nao pode ser coletada novamente", async () => {
    mockCapabilities();
    mockSupabaseForOrderTransition({ orderStatus: "collected" });
    const { markLaboratoryOrderCollectedAction } = await importActions();

    const result = await markLaboratoryOrderCollectedAction({ status: "idle" }, buildForm(FIELDS));

    expect(result.status).toBe("blocked");
  });

  it("solicitacao nao encontrada e bloqueada", async () => {
    mockCapabilities();
    mockSupabaseForOrderTransition({ orderFound: false });
    const { markLaboratoryOrderCollectedAction } = await importActions();

    const result = await markLaboratoryOrderCollectedAction({ status: "idle" }, buildForm(FIELDS));

    expect(result.status).toBe("blocked");
  });
});

describe("cancelLaboratoryOrderAction", () => {
  const FIELDS = { orderRef: "c".repeat(32), patientRef: "b".repeat(32) };

  it("cancela solicitacao requested", async () => {
    mockCapabilities();
    const { updateSpy } = mockSupabaseForOrderTransition({ orderStatus: "requested" });
    const { cancelLaboratoryOrderAction } = await importActions();

    const result = await cancelLaboratoryOrderAction({ status: "idle" }, buildForm(FIELDS));

    expect(result.status).toBe("success");
    expect(updateSpy).toHaveBeenCalledWith({ status: "cancelled" });
  });

  it("solicitacao ja cancelada e bloqueada (idempotencia)", async () => {
    mockCapabilities();
    mockSupabaseForOrderTransition({ orderStatus: "cancelled" });
    const { cancelLaboratoryOrderAction } = await importActions();

    const result = await cancelLaboratoryOrderAction({ status: "idle" }, buildForm(FIELDS));

    expect(result.status).toBe("blocked");
  });
});

const NUMERIC_RESULT_FIELDS = {
  itemRef: "d".repeat(32),
  orderRef: "c".repeat(32),
  patientRef: "b".repeat(32),
  resultType: "numeric",
  numericValue: "138",
  unit: "mmol/L",
  referenceRangeText: "135 - 145 mmol/L",
  sourceFlag: "",
  status: "final",
  resultedAt: "2026-08-30T10:10",
};

const TEXT_RESULT_FIELDS = {
  itemRef: "d".repeat(32),
  orderRef: "c".repeat(32),
  patientRef: "b".repeat(32),
  resultType: "text",
  textValue: "Ausência de hemácias",
  status: "final",
  resultedAt: "2026-08-30T10:10",
};

describe("createLaboratoryResultAction", () => {
  it("registra resultado numerico, nunca aceitando patientId/hospitalId/reportedBy do formData", async () => {
    mockCapabilities();
    const { resultInsertSpy } = mockSupabaseForResult();
    const { createLaboratoryResultAction } = await importActions();

    const result = await createLaboratoryResultAction(
      { status: "idle" },
      buildForm({
        ...NUMERIC_RESULT_FIELDS,
        patientId: "88888888-8888-4888-8888-888888888888",
        hospitalId: "77777777-7777-4777-8777-777777777777",
        reportedBy: "66666666-6666-4666-8666-666666666666",
      }),
    );

    expect(result.status).toBe("success");
    expect(resultInsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        organization_id: GATE_CONTEXT.organizationId,
        hospital_id: GATE_CONTEXT.hospitalId,
        patient_id: PATIENT_ID,
        episode_id: EPISODE_ID,
        order_id: ORDER_ID,
        order_item_id: ITEM_ID,
        result_type: "numeric",
        numeric_value: 138,
        text_value: null,
      }),
    );
    const payload = resultInsertSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(payload).not.toHaveProperty("reported_by");
    expect(payload).not.toHaveProperty("id");
  });

  it("registra resultado em texto, nunca preenchendo numeric_value", async () => {
    mockCapabilities();
    const { resultInsertSpy } = mockSupabaseForResult();
    const { createLaboratoryResultAction } = await importActions();

    const result = await createLaboratoryResultAction({ status: "idle" }, buildForm(TEXT_RESULT_FIELDS));

    expect(result.status).toBe("success");
    expect(resultInsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ result_type: "text", text_value: "Ausência de hemácias", numeric_value: null }),
    );
  });

  it("item nao encontrado na solicitacao e bloqueado", async () => {
    mockCapabilities();
    mockSupabaseForResult({ itemFound: false });
    const { createLaboratoryResultAction } = await importActions();

    const result = await createLaboratoryResultAction({ status: "idle" }, buildForm(NUMERIC_RESULT_FIELDS));

    expect(result.status).toBe("blocked");
  });

  it("check_violation do banco e mapeado para blocked sem vazar codigo", async () => {
    mockCapabilities();
    mockSupabaseForResult({ resultInsertError: { code: "23514" } });
    const { createLaboratoryResultAction } = await importActions();

    const result = await createLaboratoryResultAction({ status: "idle" }, buildForm(NUMERIC_RESULT_FIELDS));

    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.message).not.toMatch(/23514|check_violation/);
    }
  });

  it("nega quando canManageLaboratoryExams e falso, sem tocar no banco", async () => {
    mockDenied();
    const { createLaboratoryResultAction } = await importActions();

    const result = await createLaboratoryResultAction({ status: "idle" }, buildForm(NUMERIC_RESULT_FIELDS));

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});

describe("createLaboratoryResultCorrectionAction", () => {
  const CORRECTION_FIELDS = { ...NUMERIC_RESULT_FIELDS, numericValue: "139", correctsResultRef: "e".repeat(32) };

  it("resolve corrects_result_id no servidor, restrito ao mesmo item", async () => {
    mockCapabilities();
    const { resultInsertSpy } = mockSupabaseForResult();
    const { createLaboratoryResultCorrectionAction } = await importActions();

    const result = await createLaboratoryResultCorrectionAction(
      { status: "idle" },
      buildForm(CORRECTION_FIELDS),
    );

    expect(result.status).toBe("success");
    expect(resultInsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ corrects_result_id: CORRECTS_ID, numeric_value: 139 }),
    );
  });

  it("resultado a corrigir nao encontrado no mesmo item e bloqueado", async () => {
    mockCapabilities();
    mockSupabaseForResult({ correctsFound: false });
    const { createLaboratoryResultCorrectionAction } = await importActions();

    const result = await createLaboratoryResultCorrectionAction(
      { status: "idle" },
      buildForm(CORRECTION_FIELDS),
    );

    expect(result.status).toBe("blocked");
  });

  it("rejeita correctsResultRef mal formado antes do gate", async () => {
    const { createLaboratoryResultCorrectionAction } = await importActions();

    const result = await createLaboratoryResultCorrectionAction(
      { status: "idle" },
      buildForm({ ...CORRECTION_FIELDS, correctsResultRef: "invalido" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });
});
