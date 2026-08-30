const mocks = vi.hoisted(() => ({
  resolveActiveHospitalCapabilities: vi.fn(),
  createClient: vi.fn(),
}));

export {};

// Sprint 10 (hardening pre-merge) - testes do resolver: AUDIT HISTORY !=
// SERIE CLINICA EFETIVA
//
// Cobre a distincao central deste hardening: um registro de sinal vital
// corrigido permanece preservado e consultavel no historico de auditoria,
// mas deixa de alimentar o valor "vigente" (latest/resumo/tendencias). Uma
// cadeia de correcoes A -> B -> C mantem A e B auditaveis e isCorrected, com
// somente C compondo a serie efetiva.

vi.mock("@/lib/auth/capabilities", () => ({
  resolveActiveHospitalCapabilities: mocks.resolveActiveHospitalCapabilities,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

const HOSPITAL_ID = "22222222-2222-4222-8222-222222222222";
const EPISODE_ID = "99999999-9999-4999-8999-999999999901";
const EPISODE_REF = "e".repeat(32);

const A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const A_REF = "a".repeat(32);
const B_REF = "b".repeat(32);
const C_REF = "c".repeat(32);

function baseRow(overrides: Record<string, unknown>) {
  return {
    id: null,
    management_ref: null,
    recorded_at: null,
    created_at: null,
    systolic_bp_mm_hg: null,
    diastolic_bp_mm_hg: null,
    mean_arterial_pressure_mm_hg: null,
    heart_rate_bpm: null,
    respiratory_rate_rpm: null,
    oxygen_saturation_percent: null,
    temperature_celsius: null,
    capillary_glucose_mg_dl: null,
    pain_score: null,
    glasgow_total: null,
    corrects_record_id: null,
    recorded_by: null,
    ...overrides,
  };
}

// Cadeia A -> B -> C: A registrado incorretamente (FC 180), B corrige A (FC
// 80), C corrige B (FC 75). Ordem cronologica ascendente (a mesma que a
// query real produz via order(recorded_at, created_at, id)).
const CHAIN_ROWS = [
  baseRow({
    id: A_ID,
    management_ref: A_REF,
    recorded_at: "2026-08-30T10:00:00.000Z",
    created_at: "2026-08-30T10:00:05.000Z",
    heart_rate_bpm: 180,
    corrects_record_id: null,
  }),
  baseRow({
    id: B_ID,
    management_ref: B_REF,
    recorded_at: "2026-08-30T10:05:00.000Z",
    created_at: "2026-08-30T10:05:05.000Z",
    heart_rate_bpm: 80,
    corrects_record_id: A_ID,
  }),
  baseRow({
    id: C_ID,
    management_ref: C_REF,
    recorded_at: "2026-08-30T10:10:00.000Z",
    created_at: "2026-08-30T10:10:05.000Z",
    heart_rate_bpm: 75,
    corrects_record_id: B_ID,
  }),
];

function mockSupabase(rows: ReturnType<typeof baseRow>[], episodeStatus: "open" | "closed" = "open") {
  mocks.createClient.mockResolvedValue({
    from: (table: string) => {
      if (table === "vital_sign_records") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  order: () => ({
                    order: () => Promise.resolve({ data: rows, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "care_episodes") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({ data: { id: EPISODE_ID, status: episodeStatus }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "profiles") {
        return { select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }) };
      }
      throw new Error(`unexpected table: ${table}`);
    },
  });
}

function mockCapabilities(overrides: Partial<Record<string, boolean>> = {}) {
  mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
    status: "active",
    context: { organizationId: "org-1", hospitalId: HOSPITAL_ID, hospitalCode: "h1", hospitalDisplayName: "H1" },
    capabilities: { canReadVitalSigns: true, canManageVitalSigns: true, ...overrides },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveEpisodeVitalSigns - auditHistory vs effectiveHistory", () => {
  it("registro unico sem correcao: e o proprio efetivo e o latest", async () => {
    mockCapabilities();
    mockSupabase([CHAIN_ROWS[0]]);
    const { resolveEpisodeVitalSigns } = await import("@/lib/auth/vital-signs");

    const result = await resolveEpisodeVitalSigns(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    expect(result.history).toHaveLength(1);
    expect(result.effectiveHistory).toHaveLength(1);
    expect(result.history[0].isCorrected).toBe(false);
    expect(result.latest?.managementRef).toBe(A_REF);
  });

  it("cadeia A -> B: A auditavel e isCorrected, B efetivo, latest = B", async () => {
    mockCapabilities();
    mockSupabase(CHAIN_ROWS.slice(0, 2));
    const { resolveEpisodeVitalSigns } = await import("@/lib/auth/vital-signs");

    const result = await resolveEpisodeVitalSigns(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    expect(result.history).toHaveLength(2);
    expect(result.effectiveHistory).toHaveLength(1);
    expect(result.effectiveHistory[0].managementRef).toBe(B_REF);
    expect(result.latest?.managementRef).toBe(B_REF);
    expect(result.latest?.heartRate).toBe(80);

    const auditA = result.history.find((record) => record.managementRef === A_REF);
    expect(auditA?.isCorrected).toBe(true);
  });

  it("cadeia A -> B -> C: A e B auditaveis, somente C e efetivo, latest = C", async () => {
    mockCapabilities();
    mockSupabase(CHAIN_ROWS);
    const { resolveEpisodeVitalSigns } = await import("@/lib/auth/vital-signs");

    const result = await resolveEpisodeVitalSigns(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    expect(result.history).toHaveLength(3);
    expect(result.effectiveHistory).toHaveLength(1);
    expect(result.effectiveHistory[0].managementRef).toBe(C_REF);
    expect(result.latest?.managementRef).toBe(C_REF);
    expect(result.latest?.heartRate).toBe(75);

    const auditA = result.history.find((record) => record.managementRef === A_REF);
    const auditB = result.history.find((record) => record.managementRef === B_REF);
    expect(auditA?.isCorrected).toBe(true);
    expect(auditB?.isCorrected).toBe(true);

    const effectiveRefs = result.effectiveHistory.map((record) => record.managementRef);
    expect(effectiveRefs).not.toContain(A_REF);
    expect(effectiveRefs).not.toContain(B_REF);
  });
});

describe("resolveLatestVitalSigns - usa exclusivamente a serie efetiva", () => {
  it("com A -> B -> C, o ultimo valor vigente e C (nunca A ou B)", async () => {
    mockCapabilities();
    mockSupabase(CHAIN_ROWS);
    const { resolveLatestVitalSigns } = await import("@/lib/auth/vital-signs");

    const result = await resolveLatestVitalSigns(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    expect(result.latest?.managementRef).toBe(C_REF);
    expect(result.latest?.heartRate).toBe(75);
  });
});

describe("resolveVitalSignTrends - exclui registros posteriormente corrigidos", () => {
  it("com A -> B -> C, os pontos da tendencia contem somente C (FC 75)", async () => {
    mockCapabilities();
    mockSupabase(CHAIN_ROWS);
    const { resolveVitalSignTrends } = await import("@/lib/auth/vital-signs");

    const result = await resolveVitalSignTrends(EPISODE_REF);

    expect(result.status).toBe("allowed");
    if (result.status !== "allowed") return;
    expect(result.points).toHaveLength(1);
    expect(result.points[0].heartRate).toBe(75);
    const heartRates = result.points.map((point) => point.heartRate);
    expect(heartRates).not.toContain(180);
    expect(heartRates).not.toContain(80);
  });
});
