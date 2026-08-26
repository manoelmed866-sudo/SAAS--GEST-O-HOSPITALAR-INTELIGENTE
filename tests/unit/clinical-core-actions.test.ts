const mocks = vi.hoisted(() => ({
  resolveActiveHospitalCapabilities: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
}));

export {};

// Sprint 07 - testes das Server Actions do nucleo clinico (mocked Supabase)
//
// Cobre: entrada invalida rejeitada antes de qualquer consulta; ausencia de
// capacidade nega antes do banco; hospitalId/organizationId SEMPRE vem do
// gate mesmo quando o cliente tenta enviar valores no formData (teste de
// tentativa de injecao); erros do banco mapeados sem vazar detalhe interno.

vi.mock("@/lib/auth/capabilities", () => ({
  resolveActiveHospitalCapabilities: mocks.resolveActiveHospitalCapabilities,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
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
      ...overrides,
    },
  });
}

function mockDenied() {
  mocks.resolveActiveHospitalCapabilities.mockResolvedValue({
    status: "active",
    context: GATE_CONTEXT,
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
    },
  });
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
    "@/app/(protected)/painel/assistencia/pacientes/actions"
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createHospitalPatientAction", () => {
  it("rejeita nome vazio antes de qualquer chamada ao gate ou ao banco", async () => {
    const { createHospitalPatientAction } = await importActions();

    const result = await createHospitalPatientAction(
      { status: "idle" },
      buildForm({ fullName: "", preferredName: "", birthDate: "", localRecordNumber: "" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("nega quando canManagePatients e falso, sem tocar no banco", async () => {
    mockDenied();
    const { createHospitalPatientAction } = await importActions();

    const result = await createHospitalPatientAction(
      { status: "idle" },
      buildForm({ fullName: "Paciente Ficticio", preferredName: "", birthDate: "", localRecordNumber: "" }),
    );

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("ignora hospitalId/organizationId enviados no formData e usa somente o gate (tentativa de injecao)", async () => {
    mockCapabilities();
    const insertSpy = vi.fn().mockReturnValue({
      select: () => ({
        single: () =>
          Promise.resolve({ data: { management_ref: "a".repeat(32) }, error: null }),
      }),
    });
    mocks.createClient.mockResolvedValue({
      from: () => ({ insert: insertSpy }),
    });
    const { createHospitalPatientAction } = await importActions();

    await createHospitalPatientAction(
      { status: "idle" },
      buildForm({
        fullName: "Paciente Ficticio",
        preferredName: "",
        birthDate: "",
        localRecordNumber: "",
        hospitalId: "99999999-9999-4999-8999-999999999999",
        organizationId: "88888888-8888-4888-8888-888888888888",
      }),
    );

    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        hospital_id: GATE_CONTEXT.hospitalId,
        organization_id: GATE_CONTEXT.organizationId,
      }),
    );
  });

  it("mapeia violacao de unicidade (23505) para mensagem de duplicidade sem vazar nome de constraint", async () => {
    mockCapabilities();
    mocks.createClient.mockResolvedValue({
      from: () => ({
        insert: () => ({
          select: () => ({
            single: () =>
              Promise.resolve({
                data: null,
                error: { code: "23505", message: "hospital_patients_hospital_record_unique" },
              }),
          }),
        }),
      }),
    });
    const { createHospitalPatientAction } = await importActions();

    const result = await createHospitalPatientAction(
      { status: "idle" },
      buildForm({ fullName: "Paciente Ficticio", preferredName: "", birthDate: "", localRecordNumber: "rec-1" }),
    );

    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.message).not.toMatch(/hospital_patients|constraint|unique/i);
    }
  });
});

describe("createCareEpisodeAction", () => {
  it("rejeita patientRef mal formado antes do gate", async () => {
    const { createCareEpisodeAction } = await importActions();

    const result = await createCareEpisodeAction(
      { status: "idle" },
      buildForm({ patientRef: "nao-e-hex-valido" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("nega quando canManageCareEpisodes e falso", async () => {
    mockDenied();
    const { createCareEpisodeAction } = await importActions();

    const result = await createCareEpisodeAction(
      { status: "idle" },
      buildForm({ patientRef: "a".repeat(32) }),
    );

    expect(result.status).toBe("denied");
  });

  it("referencia de paciente inexistente/outro hospital produz a mesma resposta 'blocked' sem enumeracao", async () => {
    mockCapabilities();
    mocks.createClient.mockResolvedValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: null, error: null }),
            }),
          }),
        }),
      }),
    });
    const { createCareEpisodeAction } = await importActions();

    const result = await createCareEpisodeAction(
      { status: "idle" },
      buildForm({ patientRef: "b".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
  });
});

describe("closeCareEpisodeAction", () => {
  it("mapeia 23P03 (rascunhos pendentes) para mensagem amigavel especifica", async () => {
    mockCapabilities();
    mocks.createClient.mockResolvedValue({
      from: () => ({
        update: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                select: () => Promise.resolve({ data: null, error: { code: "23P03" } }),
              }),
            }),
          }),
        }),
      }),
    });
    const { closeCareEpisodeAction } = await importActions();

    const result = await closeCareEpisodeAction(
      { status: "idle" },
      buildForm({ episodeRef: "c".repeat(32), patientRef: "d".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.message).toMatch(/rascunho/i);
    }
  });

  it("zero linhas afetadas (episodio ja fechado) retorna blocked sem enumerar motivo", async () => {
    mockCapabilities();
    mocks.createClient.mockResolvedValue({
      from: () => ({
        update: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                select: () => Promise.resolve({ data: [], error: null }),
              }),
            }),
          }),
        }),
      }),
    });
    const { closeCareEpisodeAction } = await importActions();

    const result = await closeCareEpisodeAction(
      { status: "idle" },
      buildForm({ episodeRef: "c".repeat(32), patientRef: "d".repeat(32) }),
    );

    expect(result.status).toBe("blocked");
  });
});

describe("createClinicalNoteAction", () => {
  it("rejeita formato soap com todos os campos vazios antes de qualquer consulta", async () => {
    const { createClinicalNoteAction } = await importActions();

    const result = await createClinicalNoteAction(
      { status: "idle" },
      buildForm({
        episodeRef: "e".repeat(32),
        patientRef: "f".repeat(32),
        discipline: "medicine",
        noteKind: "daily_progress",
        format: "soap",
        content: "",
        subjective: "",
        objective: "",
        assessment: "",
        plan: "",
      }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("bloqueia quando o episodio resolvido nao esta open", async () => {
    mockCapabilities();
    mocks.createClient.mockResolvedValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: { id: "episode-uuid", patient_id: "patient-uuid", status: "closed" },
                  error: null,
                }),
            }),
          }),
        }),
      }),
    });
    const { createClinicalNoteAction } = await importActions();

    const result = await createClinicalNoteAction(
      { status: "idle" },
      buildForm({
        episodeRef: "e".repeat(32),
        patientRef: "f".repeat(32),
        discipline: "medicine",
        noteKind: "daily_progress",
        format: "free_text",
        content: "conteudo ficticio",
        subjective: "",
        objective: "",
        assessment: "",
        plan: "",
      }),
    );

    expect(result.status).toBe("blocked");
  });
});

describe("updateClinicalNoteDraftAction e finalizeClinicalNoteAction", () => {
  it("updateClinicalNoteDraftAction: nenhuma linha afetada (nota ja finalizada) retorna blocked", async () => {
    mockCapabilities();
    mocks.createClient.mockResolvedValue({
      from: () => ({
        update: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                select: () => Promise.resolve({ data: [], error: null }),
              }),
            }),
          }),
        }),
      }),
    });
    const { updateClinicalNoteDraftAction } = await importActions();

    const result = await updateClinicalNoteDraftAction(
      { status: "idle" },
      buildForm({
        noteRef: "1".repeat(32),
        format: "free_text",
        content: "novo conteudo",
        subjective: "",
        objective: "",
        assessment: "",
        plan: "",
      }),
    );

    expect(result.status).toBe("blocked");
  });

  it("finalizeClinicalNoteAction: nega sem canManageClinicalNotes", async () => {
    mockDenied();
    const { finalizeClinicalNoteAction } = await importActions();

    const result = await finalizeClinicalNoteAction(
      { status: "idle" },
      buildForm({ noteRef: "2".repeat(32) }),
    );

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});

describe("createClinicalNoteAddendumAction", () => {
  it("bloqueia adendo quando a nota resolvida ainda esta em rascunho", async () => {
    mockCapabilities();
    mocks.createClient.mockResolvedValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: "note-uuid",
                    patient_id: "patient-uuid",
                    episode_id: "episode-uuid",
                    status: "draft",
                  },
                  error: null,
                }),
            }),
          }),
        }),
      }),
    });
    const { createClinicalNoteAddendumAction } = await importActions();

    const result = await createClinicalNoteAddendumAction(
      { status: "idle" },
      buildForm({ noteRef: "3".repeat(32), content: "adendo ficticio" }),
    );

    expect(result.status).toBe("blocked");
  });

  it("rejeita conteudo vazio antes de qualquer consulta", async () => {
    const { createClinicalNoteAddendumAction } = await importActions();

    const result = await createClinicalNoteAddendumAction(
      { status: "idle" },
      buildForm({ noteRef: "3".repeat(32), content: "" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });
});
