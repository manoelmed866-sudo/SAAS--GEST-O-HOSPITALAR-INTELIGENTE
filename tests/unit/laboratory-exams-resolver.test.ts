const mocks = vi.hoisted(() => ({
  resolveActiveHospitalCapabilities: vi.fn(),
  createClient: vi.fn(),
}));

export {};

// Sprint 11 - testes do resolver: AUDIT HISTORY != SERIE CLINICA EFETIVA
// (mesma semantica madura da Sprint 10, aplicada desde o inicio a exames
// laboratoriais)
//
// Cobre a distincao central: um resultado corrigido permanece preservado e
// consultavel no historico de auditoria do item, mas deixa de alimentar o
// valor "vigente" (latestResult/resolveEffectiveLaboratoryResults/
// resolveLatestLaboratoryResults).

vi.mock("@/lib/auth/capabilities", () => ({
  resolveActiveHospitalCapabilities: mocks.resolveActiveHospitalCapabilities,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

const HOSPITAL_ID = "22222222-2222-4222-8222-222222222222";
const EPISODE_ID = "99999999-9999-4999-8999-999999999901";
const EPISODE_REF = "e".repeat(32);
const ORDER_ID = "99999999-9999-4999-8999-999999999902";
const ORDER_REF = "c".repeat(32);
const ITEM_ID = "99999999-9999-4999-8999-999999999903";
const ITEM_REF = "d".repeat(32);

const A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const A_REF = "a".repeat(32);
const B_REF = "b".repeat(32);

function chain(finalValue: unknown) {
  const obj: Record<string, unknown> = {
    eq: () => obj,
    in: () => obj,
    order: () => obj,
    maybeSingle: () => Promise.resolve(finalValue),
    then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) =>
      Promise.resolve(finalValue).then(resolve, reject),
  };
  return obj;
}

const ORDER_ROW = {
  id: ORDER_ID,
  management_ref: ORDER_REF,
  status: "collected",
  requested_at: "2026-08-30T09:00:00.000Z",
  requested_by: null,
  collected_at: "2026-08-30T09:30:00.000Z",
  collected_by: null,
};

const ITEM_ROW = {
  id: ITEM_ID,
  order_id: ORDER_ID,
  management_ref: ITEM_REF,
  exam_name: "Sódio",
  local_code: null,
  specimen_type: null,
};

// Cadeia A -> B: A registrado incorretamente (138), B corrige A (139).
const RESULT_ROWS = [
  {
    id: A_ID,
    order_item_id: ITEM_ID,
    management_ref: A_REF,
    result_type: "numeric",
    numeric_value: 138,
    text_value: null,
    unit: "mmol/L",
    reference_range_text: "135 - 145 mmol/L",
    source_flag: null,
    status: "final",
    resulted_at: "2026-08-30T10:00:00.000Z",
    created_at: "2026-08-30T10:00:05.000Z",
    reported_by: null,
    corrects_result_id: null,
    supersedes_result_id: null,
    supersession_reason: null,
  },
  {
    id: B_ID,
    order_item_id: ITEM_ID,
    management_ref: B_REF,
    result_type: "numeric",
    numeric_value: 139,
    text_value: null,
    unit: "mmol/L",
    reference_range_text: "135 - 145 mmol/L",
    source_flag: null,
    status: "final",
    resulted_at: "2026-08-30T10:05:00.000Z",
    created_at: "2026-08-30T10:05:05.000Z",
    reported_by: null,
    corrects_result_id: A_ID,
    supersedes_result_id: null,
    supersession_reason: null,
  },
];

function mockSupabase(resultRows: typeof RESULT_ROWS, episodeStatus: "open" | "closed" = "open") {
  mocks.createClient.mockResolvedValue({
    from: (table: string) => {
      if (table === "care_episodes") {
        return { select: () => chain({ data: { id: EPISODE_ID, status: episodeStatus }, error: null }) };
      }
      if (table === "laboratory_orders") {
        return { select: () => chain({ data: [ORDER_ROW], error: null }) };
      }
      if (table === "laboratory_order_items") {
        return { select: () => chain({ data: [ITEM_ROW], error: null }) };
      }
      if (table === "laboratory_results") {
        return { select: () => chain({ data: resultRows, error: null }) };
      }
      if (table === "laboratory_result_components") {
        return { select: () => chain({ data: [], error: null }) };
      }
      if (table === "profiles") {
        return { select: () => chain({ data: [], error: null }) };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  });
}

function mockCapabilities(overrides: Partial<Record<string, boolean>> = {}) {
  mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
    status: "active",
    context: { organizationId: "org-1", hospitalId: HOSPITAL_ID, hospitalCode: "h1", hospitalDisplayName: "H1" },
    capabilities: { canReadLaboratoryExams: true, canManageLaboratoryExams: true, ...overrides },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveEpisodeLaboratoryOrders - auditoria vs serie efetiva do item", () => {
  it("cadeia A -> B: A auditavel e isCorrected, B efetivo, latestResult = B", async () => {
    mockCapabilities();
    mockSupabase(RESULT_ROWS);
    const { resolveEpisodeLaboratoryOrders } = await import("@/lib/auth/laboratory-exams");

    const result = await resolveEpisodeLaboratoryOrders(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    expect(result.orders).toHaveLength(1);
    const item = result.orders[0].items[0];
    expect(item.results).toHaveLength(2);
    expect(item.effectiveResults).toHaveLength(1);
    expect(item.effectiveResults[0].managementRef).toBe(B_REF);
    expect(item.latestResult?.managementRef).toBe(B_REF);
    expect(item.latestResult?.components[0]?.numericValue).toBe(139);

    const auditA = item.results.find((r) => r.managementRef === A_REF);
    expect(auditA?.supersededBy).not.toBeNull();
    expect(auditA?.supersededBy?.reason).toBe("correction");
    expect(auditA?.components[0]?.numericValue).toBe(138);
  });

  it("resultado unico sem correcao: e o proprio efetivo", async () => {
    mockCapabilities();
    mockSupabase([RESULT_ROWS[0]]);
    const { resolveEpisodeLaboratoryOrders } = await import("@/lib/auth/laboratory-exams");

    const result = await resolveEpisodeLaboratoryOrders(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    const item = result.orders[0].items[0];
    expect(item.results).toHaveLength(1);
    expect(item.effectiveResults).toHaveLength(1);
    expect(item.results[0].supersededBy).toBeNull();
  });

  it("resultado legado (sem linha propria em laboratory_result_components) e lido como 1 componente sintetico", async () => {
    mockCapabilities();
    mockSupabase([RESULT_ROWS[0]]);
    const { resolveEpisodeLaboratoryOrders } = await import("@/lib/auth/laboratory-exams");

    const result = await resolveEpisodeLaboratoryOrders(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    const item = result.orders[0].items[0];
    expect(item.results[0].components).toHaveLength(1);
    expect(item.results[0].components[0].componentName).toBe("Sódio");
    expect(item.results[0].components[0].numericValue).toBe(138);
  });
});

describe("resolveEffectiveLaboratoryResults - usa exclusivamente a serie efetiva", () => {
  it("com A -> B, a entrada efetiva e B (nunca A)", async () => {
    mockCapabilities();
    mockSupabase(RESULT_ROWS);
    const { resolveEffectiveLaboratoryResults } = await import("@/lib/auth/laboratory-exams");

    const result = await resolveEffectiveLaboratoryResults(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].result.components[0]?.numericValue).toBe(139);
    expect(result.entries[0].examName).toBe("Sódio");
  });
});

describe("resolveLatestLaboratoryResults - limita e usa a serie efetiva", () => {
  it("retorna somente o resultado vigente (B), respeitando o limite", async () => {
    mockCapabilities();
    mockSupabase(RESULT_ROWS);
    const { resolveLatestLaboratoryResults } = await import("@/lib/auth/laboratory-exams");

    const result = await resolveLatestLaboratoryResults(EPISODE_REF, 5);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].result.components[0]?.numericValue).toBe(139);
  });
});

describe("gate por capacidade de leitura", () => {
  it("nega quando canReadLaboratoryExams e falso", async () => {
    mockCapabilities({ canReadLaboratoryExams: false });
    mockSupabase(RESULT_ROWS);
    const { resolveEpisodeLaboratoryOrders } = await import("@/lib/auth/laboratory-exams");

    const result = await resolveEpisodeLaboratoryOrders(EPISODE_REF);

    expect(result.status).toBe("denied");
  });
});
