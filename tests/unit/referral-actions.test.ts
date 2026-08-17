const mocks = vi.hoisted(() => ({
  resolveActiveHospitalCapabilities: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}));

export {};

// Esta suite cobre as Server Actions da rede de referencia (Sprint 06):
// validacao Zod com enums fechados, gate por canManageReferralNetwork, origem
// exclusiva do hospital no contexto ativo, resolucao de vinculos por referencia
// opaca, traducao fail-closed de erros do banco e revalidacao somente em
// sucesso. O RLS real e comprovado pelo teste pgTAP 012.

vi.mock("@/lib/auth/capabilities", () => ({
  resolveActiveHospitalCapabilities: mocks.resolveActiveHospitalCapabilities,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

const ACTIVE_CONTEXT = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  hospitalId: "22222222-2222-4222-8222-222222222222",
  hospitalCode: "hospital-alfa",
  hospitalDisplayName: "Hospital Alfa",
};

const FACILITY_REF = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1";
const CHANNEL_REF = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2";
const ITEM_REF = "ccccccccccccccccccccccccccccccc3";

const FACILITY_ID = "33333333-3333-4333-8333-333333333331";
const CHANNEL_ID = "44444444-4444-4444-8444-444444444441";

const IDLE = { status: "idle" as const };

function mockManage(canManageReferralNetwork: boolean) {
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
      canReadReferralNetwork: true,
      canManageReferralNetwork,
    },
  });
}

type TableHandlers = {
  insert?: ReturnType<typeof vi.fn>;
  maybeSingleResponse?: { data: unknown; error: unknown };
  updateResponse?: { data: unknown; error: unknown };
  update?: ReturnType<typeof vi.fn>;
  recorded?: Record<string, unknown[][]>;
};

function configureClient(tables: Record<string, TableHandlers>) {
  const fromMock = vi.fn((table: string) => {
    const handlers = tables[table];
    if (!handlers) {
      throw new Error(`tabela inesperada: ${table}`);
    }

    const eqCalls: unknown[][] = [];
    const neqCalls: unknown[][] = [];
    handlers.recorded = { eq: eqCalls, neq: neqCalls };

    const builder = {
      insert: handlers.insert ?? vi.fn(() => Promise.resolve({ error: null })),
      select: vi.fn(() => builder),
      update: vi.fn((payload: unknown) => {
        handlers.update = builder.update;
        void payload;
        return builder;
      }),
      eq: vi.fn((...args: unknown[]) => {
        eqCalls.push(args);
        return builder;
      }),
      neq: vi.fn((...args: unknown[]) => {
        neqCalls.push(args);
        return builder;
      }),
      maybeSingle: vi.fn(() =>
        Promise.resolve(
          handlers.maybeSingleResponse ?? { data: null, error: null },
        ),
      ),
      then: (
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) =>
        Promise.resolve(
          handlers.updateResponse ?? { data: [], error: null },
        ).then(onFulfilled, onRejected),
    };

    return builder;
  });

  mocks.createClient.mockResolvedValue({ from: fromMock });

  return fromMock;
}

function makeFormData(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value);
  }
  return formData;
}

async function importActions() {
  return import("@/app/(protected)/painel/admin/rede-referencia/actions");
}

const VALID_FACILITY_FIELDS = {
  code: "hospital-regional",
  displayName: "Hospital Regional",
  facilityKind: "hospital",
  locality: "Oriximiná - PA",
};

const VALID_CHANNEL_FIELDS = {
  code: "central-regulacao",
  displayName: "Central de Regulação",
  medium: "regulation_platform",
  description: "Canal institucional",
};

const VALID_PATHWAY_FIELDS = {
  facilityRef: FACILITY_REF,
  channelRef: CHANNEL_REF,
  direction: "outbound",
  flowKind: "transfer",
  code: "transferencia-uti",
  displayName: "Transferência para UTI",
};

describe("createExternalFacilityAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("bloqueia codigo invalido antes de qualquer consulta", async () => {
    const { createExternalFacilityAction } = await importActions();

    const result = await createExternalFacilityAction(
      IDLE,
      makeFormData({ ...VALID_FACILITY_FIELDS, code: "Código Inválido" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.resolveActiveHospitalCapabilities).not.toHaveBeenCalled();
  });

  it("bloqueia tipo de unidade fora do enum fechado", async () => {
    const { createExternalFacilityAction } = await importActions();

    const result = await createExternalFacilityAction(
      IDLE,
      makeFormData({ ...VALID_FACILITY_FIELDS, facilityKind: "spaceship" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("nega sem canManageReferralNetwork e nao consulta o banco", async () => {
    mockManage(false);
    const { createExternalFacilityAction } = await importActions();

    const result = await createExternalFacilityAction(
      IDLE,
      makeFormData(VALID_FACILITY_FIELDS),
    );

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("insere usando o hospital e a organizacao do contexto ativo", async () => {
    mockManage(true);
    const insert = vi.fn((payload: Record<string, unknown>) => {
      void payload;
      return Promise.resolve({ error: null });
    });
    configureClient({ external_facilities: { insert } });
    const { createExternalFacilityAction } = await importActions();

    const result = await createExternalFacilityAction(
      IDLE,
      makeFormData(VALID_FACILITY_FIELDS),
    );

    expect(result.status).toBe("success");
    expect(insert).toHaveBeenCalledWith({
      organization_id: ACTIVE_CONTEXT.organizationId,
      hospital_id: ACTIVE_CONTEXT.hospitalId,
      code: "hospital-regional",
      display_name: "Hospital Regional",
      facility_kind: "hospital",
      locality: "Oriximiná - PA",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      "/painel/admin/rede-referencia",
    );
  });

  it("ignora hospitalId e organizationId enviados pelo navegador", async () => {
    mockManage(true);
    const insert = vi.fn((payload: Record<string, unknown>) => {
      void payload;
      return Promise.resolve({ error: null });
    });
    configureClient({ external_facilities: { insert } });
    const { createExternalFacilityAction } = await importActions();

    await createExternalFacilityAction(
      IDLE,
      makeFormData({
        ...VALID_FACILITY_FIELDS,
        hospitalId: "99999999-9999-4999-8999-999999999999",
        organizationId: "88888888-8888-4888-8888-888888888888",
        organization_id: "77777777-7777-4777-8777-777777777777",
        hospital_id: "66666666-6666-4666-8666-666666666666",
        status: "inactive",
        management_ref: "ffffffffffffffffffffffffffffffff",
        created_by: "55555555-5555-4555-8555-555555555555",
      }),
    );

    const payload = insert.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.organization_id).toBe(ACTIVE_CONTEXT.organizationId);
    expect(payload.hospital_id).toBe(ACTIVE_CONTEXT.hospitalId);
    expect(payload).not.toHaveProperty("status");
    expect(payload).not.toHaveProperty("management_ref");
    expect(payload).not.toHaveProperty("created_by");
  });

  it("localidade vazia vira null", async () => {
    mockManage(true);
    const insert = vi.fn((payload: Record<string, unknown>) => {
      void payload;
      return Promise.resolve({ error: null });
    });
    configureClient({ external_facilities: { insert } });
    const { createExternalFacilityAction } = await importActions();

    await createExternalFacilityAction(
      IDLE,
      makeFormData({ ...VALID_FACILITY_FIELDS, locality: "   " }),
    );

    const payload = insert.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.locality).toBeNull();
  });

  it("traduz codigo duplicado sem vazar detalhe interno", async () => {
    mockManage(true);
    const insert = vi.fn(() =>
      Promise.resolve({
        error: { code: "23505", message: "duplicate key value" },
      }),
    );
    configureClient({ external_facilities: { insert } });
    const { createExternalFacilityAction } = await importActions();

    const result = await createExternalFacilityAction(
      IDLE,
      makeFormData(VALID_FACILITY_FIELDS),
    );

    expect(result).toEqual({
      status: "blocked",
      message: "Já existe um item com este código neste hospital.",
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("traduz RLS negada em mensagem generica", async () => {
    mockManage(true);
    const insert = vi.fn(() =>
      Promise.resolve({ error: { code: "42501", message: "denied" } }),
    );
    configureClient({ external_facilities: { insert } });
    const { createExternalFacilityAction } = await importActions();

    const result = await createExternalFacilityAction(
      IDLE,
      makeFormData(VALID_FACILITY_FIELDS),
    );

    expect(result.status).toBe("denied");
    expect(result.status === "denied" ? result.message : "").not.toContain(
      "denied",
    );
  });
});

describe("createCommunicationChannelAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("bloqueia meio fora do enum fechado", async () => {
    const { createCommunicationChannelAction } = await importActions();

    const result = await createCommunicationChannelAction(
      IDLE,
      makeFormData({ ...VALID_CHANNEL_FIELDS, medium: "telepathy" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("nega sem canManageReferralNetwork", async () => {
    mockManage(false);
    const { createCommunicationChannelAction } = await importActions();

    const result = await createCommunicationChannelAction(
      IDLE,
      makeFormData(VALID_CHANNEL_FIELDS),
    );

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("insere o canal com o meio configurado e o contexto ativo", async () => {
    mockManage(true);
    const insert = vi.fn((payload: Record<string, unknown>) => {
      void payload;
      return Promise.resolve({ error: null });
    });
    configureClient({ communication_channels: { insert } });
    const { createCommunicationChannelAction } = await importActions();

    const result = await createCommunicationChannelAction(
      IDLE,
      makeFormData(VALID_CHANNEL_FIELDS),
    );

    expect(result.status).toBe("success");
    expect(insert).toHaveBeenCalledWith({
      organization_id: ACTIVE_CONTEXT.organizationId,
      hospital_id: ACTIVE_CONTEXT.hospitalId,
      code: "central-regulacao",
      display_name: "Central de Regulação",
      medium: "regulation_platform",
      description: "Canal institucional",
    });
  });

  it("descricao vazia vira null", async () => {
    mockManage(true);
    const insert = vi.fn((payload: Record<string, unknown>) => {
      void payload;
      return Promise.resolve({ error: null });
    });
    configureClient({ communication_channels: { insert } });
    const { createCommunicationChannelAction } = await importActions();

    await createCommunicationChannelAction(
      IDLE,
      makeFormData({ ...VALID_CHANNEL_FIELDS, description: "" }),
    );

    const payload = insert.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.description).toBeNull();
  });
});

describe("createReferralPathwayAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("bloqueia referencia opaca malformada antes de consultar", async () => {
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData({ ...VALID_PATHWAY_FIELDS, facilityRef: "nao-e-ref" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("bloqueia tipo de fluxo fora do enum oficial da sprint", async () => {
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData({ ...VALID_PATHWAY_FIELDS, flowKind: "admission" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("bloqueia direcao fora do enum fechado", async () => {
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData({ ...VALID_PATHWAY_FIELDS, direction: "sideways" }),
    );

    expect(result.status).toBe("blocked");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("nega sem canManageReferralNetwork", async () => {
    mockManage(false);
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData(VALID_PATHWAY_FIELDS),
    );

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("resolve os vinculos restritos ao hospital ativo e a itens ativos", async () => {
    mockManage(true);
    const insert = vi.fn((payload: Record<string, unknown>) => {
      void payload;
      return Promise.resolve({ error: null });
    });
    const tables: Record<string, TableHandlers> = {
      external_facilities: {
        maybeSingleResponse: { data: { id: FACILITY_ID }, error: null },
      },
      communication_channels: {
        maybeSingleResponse: { data: { id: CHANNEL_ID }, error: null },
      },
      referral_pathways: { insert },
    };
    configureClient(tables);
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData(VALID_PATHWAY_FIELDS),
    );

    expect(result.status).toBe("success");

    const facilityEq = tables.external_facilities.recorded?.eq ?? [];
    expect(facilityEq).toContainEqual([
      "hospital_id",
      ACTIVE_CONTEXT.hospitalId,
    ]);
    expect(facilityEq).toContainEqual(["management_ref", FACILITY_REF]);
    expect(facilityEq).toContainEqual(["status", "active"]);

    const channelEq = tables.communication_channels.recorded?.eq ?? [];
    expect(channelEq).toContainEqual(["hospital_id", ACTIVE_CONTEXT.hospitalId]);
    expect(channelEq).toContainEqual(["management_ref", CHANNEL_REF]);
    expect(channelEq).toContainEqual(["status", "active"]);

    expect(insert).toHaveBeenCalledWith({
      organization_id: ACTIVE_CONTEXT.organizationId,
      hospital_id: ACTIVE_CONTEXT.hospitalId,
      facility_id: FACILITY_ID,
      channel_id: CHANNEL_ID,
      direction: "outbound",
      flow_kind: "transfer",
      code: "transferencia-uti",
      display_name: "Transferência para UTI",
    });
  });

  it("unidade externa indisponivel produz a mesma resposta de inexistente", async () => {
    mockManage(true);
    configureClient({
      external_facilities: {
        maybeSingleResponse: { data: null, error: null },
      },
    });
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData(VALID_PATHWAY_FIELDS),
    );

    expect(result).toEqual({
      status: "blocked",
      message: "O item de vínculo selecionado não está mais disponível.",
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("canal indisponivel bloqueia sem inserir o fluxo", async () => {
    mockManage(true);
    const insert = vi.fn((payload: Record<string, unknown>) => {
      void payload;
      return Promise.resolve({ error: null });
    });
    configureClient({
      external_facilities: {
        maybeSingleResponse: { data: { id: FACILITY_ID }, error: null },
      },
      communication_channels: {
        maybeSingleResponse: { data: null, error: null },
      },
      referral_pathways: { insert },
    });
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData(VALID_PATHWAY_FIELDS),
    );

    expect(result.status).toBe("blocked");
    expect(insert).not.toHaveBeenCalled();
  });

  it("traduz fluxo duplicado com mensagem propria", async () => {
    mockManage(true);
    const insert = vi.fn(() =>
      Promise.resolve({
        error: {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "referral_pathways_flow_unique"',
        },
      }),
    );
    configureClient({
      external_facilities: {
        maybeSingleResponse: { data: { id: FACILITY_ID }, error: null },
      },
      communication_channels: {
        maybeSingleResponse: { data: { id: CHANNEL_ID }, error: null },
      },
      referral_pathways: { insert },
    });
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData(VALID_PATHWAY_FIELDS),
    );

    expect(result).toEqual({
      status: "blocked",
      message:
        "Já existe um fluxo com esta unidade, direção e tipo neste hospital.",
    });
  });

  it("traduz vinculo inativo detectado pelo trigger", async () => {
    mockManage(true);
    const insert = vi.fn(() =>
      Promise.resolve({
        error: { code: "23514", message: "check_violation" },
      }),
    );
    configureClient({
      external_facilities: {
        maybeSingleResponse: { data: { id: FACILITY_ID }, error: null },
      },
      communication_channels: {
        maybeSingleResponse: { data: { id: CHANNEL_ID }, error: null },
      },
      referral_pathways: { insert },
    });
    const { createReferralPathwayAction } = await importActions();

    const result = await createReferralPathwayAction(
      IDLE,
      makeFormData(VALID_PATHWAY_FIELDS),
    );

    expect(result).toEqual({
      status: "blocked",
      message: "O item de vínculo selecionado não está mais disponível.",
    });
  });
});

describe("changeReferralStatusAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejeita tipo de item fora do enum fechado", async () => {
    const { changeReferralStatusAction } = await importActions();

    const result = await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind: "hospital_units",
        managementRef: ITEM_REF,
        requestedStatus: "inactive",
      }),
    );

    expect(result.status).toBe("error");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("rejeita status solicitado fora do enum fechado", async () => {
    const { changeReferralStatusAction } = await importActions();

    const result = await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind: "facility",
        managementRef: ITEM_REF,
        requestedStatus: "deleted",
      }),
    );

    expect(result.status).toBe("error");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("nega sem canManageReferralNetwork", async () => {
    mockManage(false);
    const { changeReferralStatusAction } = await importActions();

    const result = await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind: "facility",
        managementRef: ITEM_REF,
        requestedStatus: "inactive",
      }),
    );

    expect(result.status).toBe("denied");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it.each([
    ["facility", "external_facilities"],
    ["channel", "communication_channels"],
    ["pathway", "referral_pathways"],
  ])("desativa item do tipo %s na tabela correta", async (kind, table) => {
    mockManage(true);
    const tables: Record<string, TableHandlers> = {
      [table]: { updateResponse: { data: [{ status: "inactive" }], error: null } },
    };
    const fromMock = configureClient(tables);
    const { changeReferralStatusAction } = await importActions();

    const result = await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind,
        managementRef: ITEM_REF,
        requestedStatus: "inactive",
      }),
    );

    expect(result.status).toBe("success");
    expect(fromMock).toHaveBeenCalledWith(table);

    const eqCalls = tables[table].recorded?.eq ?? [];
    expect(eqCalls).toContainEqual(["hospital_id", ACTIVE_CONTEXT.hospitalId]);
    expect(eqCalls).toContainEqual(["management_ref", ITEM_REF]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      "/painel/admin/rede-referencia",
    );
  });

  it("atualiza somente a coluna status", async () => {
    mockManage(true);
    const tables: Record<string, TableHandlers> = {
      external_facilities: {
        updateResponse: { data: [{ status: "inactive" }], error: null },
      },
    };
    configureClient(tables);
    const { changeReferralStatusAction } = await importActions();

    await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind: "facility",
        managementRef: ITEM_REF,
        requestedStatus: "inactive",
      }),
    );

    expect(tables.external_facilities.update).toHaveBeenCalledWith({
      status: "inactive",
    });
  });

  it("zero linhas afetadas bloqueia sem enumerar o item", async () => {
    mockManage(true);
    configureClient({
      external_facilities: { updateResponse: { data: [], error: null } },
    });
    const { changeReferralStatusAction } = await importActions();

    const result = await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind: "facility",
        managementRef: ITEM_REF,
        requestedStatus: "inactive",
      }),
    );

    expect(result).toEqual({
      status: "blocked",
      message: "O item não está mais disponível para esta ação.",
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("erro do banco vira mensagem temporaria sem detalhe interno", async () => {
    mockManage(true);
    configureClient({
      referral_pathways: {
        updateResponse: { data: null, error: { code: "XX000", message: "boom" } },
      },
    });
    const { changeReferralStatusAction } = await importActions();

    const result = await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind: "pathway",
        managementRef: ITEM_REF,
        requestedStatus: "active",
      }),
    );

    expect(result.status).toBe("error");
    expect(result.status === "error" ? result.message : "").not.toContain(
      "boom",
    );
  });

  it.each(["facility", "channel"])(
    "traduz o bloqueio de dependencia ativa do tipo %s em instrucao amigavel",
    async (kind) => {
      mockManage(true);
      const table =
        kind === "facility" ? "external_facilities" : "communication_channels";
      configureClient({
        [table]: {
          updateResponse: {
            data: null,
            error: {
              code: "23P02",
              message:
                'external facility still has active referral pathways (id 3f7c1b2e-0000-4000-8000-000000000001)',
            },
          },
        },
      });
      const { changeReferralStatusAction } = await importActions();

      const result = await changeReferralStatusAction(
        IDLE,
        makeFormData({
          kind,
          managementRef: ITEM_REF,
          requestedStatus: "inactive",
        }),
      );

      expect(result).toEqual({
        status: "blocked",
        message: "Desative primeiro os fluxos ativos vinculados a este item.",
      });
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    },
  );

  it("a mensagem de dependencia ativa nao vaza detalhe interno do banco", async () => {
    mockManage(true);
    configureClient({
      external_facilities: {
        updateResponse: {
          data: null,
          error: {
            code: "23P02",
            message:
              'external facility still has active referral pathways; constraint "referral_pathways_facility_hospital_fk"; id 3f7c1b2e-0000-4000-8000-000000000001',
          },
        },
      },
    });
    const { changeReferralStatusAction } = await importActions();

    const result = await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind: "facility",
        managementRef: ITEM_REF,
        requestedStatus: "inactive",
      }),
    );

    const message = "message" in result ? result.message : "";
    expect(message).not.toMatch(/23P02/i);
    expect(message).not.toMatch(/constraint/i);
    expect(message).not.toMatch(/referral_pathways/i);
    expect(message).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
    expect(message).not.toMatch(/pathway/i);
  });

  it("reativacao de fluxo com vinculo inativo vira mensagem generica de vinculo", async () => {
    mockManage(true);
    configureClient({
      referral_pathways: {
        updateResponse: {
          data: null,
          error: {
            code: "23514",
            message: "referenced communication channel is not active",
          },
        },
      },
    });
    const { changeReferralStatusAction } = await importActions();

    const result = await changeReferralStatusAction(
      IDLE,
      makeFormData({
        kind: "pathway",
        managementRef: ITEM_REF,
        requestedStatus: "active",
      }),
    );

    expect(result).toEqual({
      status: "blocked",
      message: "O item de vínculo selecionado não está mais disponível.",
    });
  });
});
