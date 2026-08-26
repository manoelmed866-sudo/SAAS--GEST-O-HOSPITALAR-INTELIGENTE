import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export {};

// Sprint 06 - Revisao estatica de seguranca e arquitetura
//
// Protege a rede de referencia e comunicacao institucional: a migration das
// tres tabelas (RLS fail-closed, grants minimos, sem DELETE, sem SECURITY
// DEFINER novo), o resolver server-side, as Server Actions, a pagina e os
// componentes cliente. Os testes leem os arquivos como texto, removem
// comentarios antes das buscas e restringem cada verificacao ao corpo
// relevante. Nenhum conteudo integral de arquivo, segredo ou valor de ambiente
// e impresso.

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function stripSqlComments(source: string): string {
  return source.replace(/--.*$/gm, "");
}

function readRaw(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), relativePath), "utf8");
}

function readStripped(relativePath: string): string {
  return stripComments(readRaw(relativePath));
}

function readStrippedSql(relativePath: string): string {
  return stripSqlComments(readRaw(relativePath));
}

function countMatches(source: string, pattern: RegExp): number {
  return (source.match(pattern) ?? []).length;
}

const MIGRATION =
  "supabase/migrations/20260716010000_sprint_06_referral_network.sql";
// Hardening incremental: a migration original ja foi aplicada e nao e alterada
// retroativamente; a integridade referencial permanente vive neste arquivo.
const HARDENING_MIGRATION =
  "supabase/migrations/20260716020000_sprint_06_referral_integrity_hardening.sql";
const RESOLVER = "src/lib/auth/referral-network.ts";
const CAPABILITIES = "src/lib/auth/capabilities.ts";
const ACTIONS = "src/app/(protected)/painel/admin/rede-referencia/actions.ts";
const PAGE = "src/app/(protected)/painel/admin/rede-referencia/page.tsx";
const FORMS =
  "src/app/(protected)/painel/admin/rede-referencia/referral-create-forms.tsx";
const CONTROLS =
  "src/app/(protected)/painel/admin/rede-referencia/referral-status-controls.tsx";
const PANEL = "src/app/(protected)/painel/page.tsx";

const REFERRAL_TABLES = [
  "external_facilities",
  "communication_channels",
  "referral_pathways",
];

describe("Sprint 06 - migration SQL: superficie e privilegios", () => {
  const sql = readStrippedSql(MIGRATION);
  // Trecho exclusivo de RLS/grants/policies: exclui a funcao de capacidades, que
  // legitimamente cita as permissoes de outros dominios ao compor seus booleanos.
  const rlsSection = sql.slice(
    sql.indexOf("alter table public.external_facilities enable row level security"),
    sql.indexOf("drop function public.get_effective_hospital_capabilities"),
  );

  it("nao usa service_role, auth.users, SQL dinamico nem db reset", () => {
    expect(sql).not.toMatch(/service_role/i);
    expect(sql).not.toMatch(/auth\.users/i);
    expect(sql).not.toMatch(/\bexecute\s+format\b/i);
    expect(sql).not.toMatch(/drop\s+table/i);
    expect(sql).not.toMatch(/truncate/i);
  });

  it("nenhuma funcao nova e SECURITY DEFINER; a funcao publica e SECURITY INVOKER", () => {
    expect(sql).not.toMatch(/security definer/i);
    expect(sql).toMatch(/security invoker/i);
    // Toda funcao criada fixa search_path vazio.
    expect(countMatches(sql, /set search_path\s*=\s*''/gi)).toBe(
      countMatches(sql, /create or replace function/gi),
    );
  });

  it("habilita RLS e zera privilegios base nas tres tabelas", () => {
    for (const table of REFERRAL_TABLES) {
      expect(sql).toMatch(
        new RegExp(
          `alter table public\\.${table} enable row level security`,
          "i",
        ),
      );
      expect(sql).toMatch(
        new RegExp(
          `revoke all on table public\\.${table} from public, anon, authenticated`,
          "i",
        ),
      );
    }
  });

  it("concede apenas SELECT, INSERT de cadastro e UPDATE de status", () => {
    for (const table of REFERRAL_TABLES) {
      expect(sql).toMatch(
        new RegExp(`grant select on table public\\.${table} to authenticated`, "i"),
      );
      expect(sql).toMatch(
        new RegExp(
          `grant update \\(status\\) on table public\\.${table} to authenticated`,
          "i",
        ),
      );
    }
    // Nenhum DELETE e nenhum grant amplo.
    expect(sql).not.toMatch(/grant delete/i);
    expect(sql).not.toMatch(/grant all/i);
    expect(sql).not.toMatch(/for delete/i);
  });

  it("status, management_ref e created_by nunca sao gravaveis pelo cliente", () => {
    const insertGrants = sql.match(/grant insert \(([^)]*)\)/gi) ?? [];
    expect(insertGrants).toHaveLength(REFERRAL_TABLES.length);
    for (const grant of insertGrants) {
      expect(grant).not.toMatch(/\bstatus\b/i);
      expect(grant).not.toMatch(/management_ref/i);
      expect(grant).not.toMatch(/created_by/i);
    }
    // UPDATE e restrito a status: nenhuma outra coluna e concedida.
    const updateGrants = sql.match(/grant update \(([^)]*)\)/gi) ?? [];
    expect(updateGrants).toHaveLength(REFERRAL_TABLES.length);
    for (const grant of updateGrants) {
      expect(grant).toMatch(/\(status\)/i);
    }
  });

  it("nenhuma policy para anon e nenhuma policy permissiva", () => {
    expect(sql).not.toMatch(/to anon/i);
    expect(sql).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(sql).not.toMatch(/with check\s*\(\s*true\s*\)/i);
    // Toda policy criada e restrita a authenticated.
    expect(countMatches(sql, /create policy/gi)).toBe(
      countMatches(sql, /^\s*to authenticated\s*$/gim),
    );
  });

  it("policies exigem a permissao semantica correta em cada operacao", () => {
    for (const table of REFERRAL_TABLES) {
      expect(sql).toMatch(
        new RegExp(`create policy ${table}_select_allowed`, "i"),
      );
      expect(sql).toMatch(
        new RegExp(`create policy ${table}_insert_manage`, "i"),
      );
      expect(sql).toMatch(
        new RegExp(`create policy ${table}_update_manage`, "i"),
      );
    }
    // Leitura por read; mutacao por manage, nos dois escopos.
    expect(countMatches(sql, /'referral_network\.read'/g)).toBeGreaterThanOrEqual(
      REFERRAL_TABLES.length * 2,
    );
    expect(
      countMatches(sql, /'referral_network\.manage'/g),
    ).toBeGreaterThanOrEqual(REFERRAL_TABLES.length * 2);
    // Nenhuma policy delega a permissao de outro dominio.
    expect(rlsSection).not.toMatch(/hospital_structure\.(read|manage)/);
  });

  it("INSERT exige hospital ativo e coerente com a organizacao", () => {
    expect(countMatches(rlsSection, /and h\.status = 'active'/gi)).toBe(
      REFERRAL_TABLES.length,
    );
    expect(
      countMatches(rlsSection, /and h\.organization_id = organization_id/gi),
    ).toBe(REFERRAL_TABLES.length);
  });

  it("nenhum papel novo e nenhum bypass de platform_admin", () => {
    expect(sql).not.toMatch(/insert into public\.roles/i);
    const mappings = sql.match(/\('(organization|hospital)', '[a-z_]+',/gi) ?? [];
    for (const mapping of mappings) {
      expect(mapping).not.toMatch(/platform_admin/i);
    }
    // member nao recebe permissao de rede de referencia.
    expect(sql).not.toMatch(/'member', 'referral_network/i);
  });

  it("toda linha e multi-tenant com FK composta para o hospital", () => {
    for (const table of REFERRAL_TABLES) {
      expect(sql).toMatch(
        new RegExp(`constraint ${table}_hospital_organization_fk`, "i"),
      );
    }
    expect(countMatches(sql, /references public\.hospitals\(id, organization_id\)/gi)).toBe(
      REFERRAL_TABLES.length,
    );
    // Os vinculos do fluxo tambem sao compostos com hospital_id.
    expect(sql).toMatch(
      /foreign key \(facility_id, hospital_id\)\s*references public\.external_facilities\(id, hospital_id\)/i,
    );
    expect(sql).toMatch(
      /foreign key \(channel_id, hospital_id\)\s*references public\.communication_channels\(id, hospital_id\)/i,
    );
  });

  it("referencias publicas sao opacas de 128 bits e unicas", () => {
    expect(
      countMatches(sql, /encode\(extensions\.gen_random_bytes\(16\), 'hex'\)/g),
    ).toBe(REFERRAL_TABLES.length);
    for (const table of REFERRAL_TABLES) {
      expect(sql).toMatch(
        new RegExp(`constraint ${table}_management_ref_unique unique \\(management_ref\\)`, "i"),
      );
      expect(sql).toMatch(
        new RegExp(`constraint ${table}_management_ref_format`, "i"),
      );
    }
  });

  it("nao cria tabela clinica nem vinculo com paciente ou episodio", () => {
    const createdTables = (
      sql.match(/create table public\.([a-z_]+)/gi) ?? []
    ).map((match) => match.replace(/create table public\./i, ""));
    expect(createdTables.sort()).toEqual([...REFERRAL_TABLES].sort());

    for (const forbidden of [
      "patient",
      "episode",
      "encounter",
      "diagnosis",
      "prescription",
      "evolution",
      "triage",
      "occupancy",
    ]) {
      expect(sql.toLowerCase()).not.toContain(`${forbidden}_id`);
      expect(sql.toLowerCase()).not.toMatch(
        new RegExp(`create table public\\.${forbidden}`, "i"),
      );
    }
  });

  it("nao duplica as entidades de estrutura da Sprint 05", () => {
    for (const table of [
      "hospital_units",
      "hospital_sectors",
      "hospital_beds",
      "hospital_resources",
    ]) {
      expect(sql).not.toMatch(new RegExp(`create table public\\.${table}`, "i"));
      expect(sql).not.toMatch(new RegExp(`alter table public\\.${table}`, "i"));
      expect(sql).not.toMatch(new RegExp(`drop policy .*${table}`, "i"));
    }
  });

  it("os tipos de fluxo sao exatamente os oficiais da sprint", () => {
    expect(sql).toMatch(
      /flow_kind in \('referral', 'transfer', 'return'\)/i,
    );
    expect(sql).toMatch(/direction in \('outbound', 'inbound'\)/i);
  });
});

describe("Sprint 06 - capacidades efetivas", () => {
  const sql = readStrippedSql(MIGRATION);
  const capabilities = readStripped(CAPABILITIES);

  it("a funcao publica permanece SECURITY INVOKER e restrita a authenticated", () => {
    expect(sql).toMatch(
      /create or replace function public\.get_effective_hospital_capabilities/i,
    );
    expect(sql).toMatch(
      /revoke execute on function public\.get_effective_hospital_capabilities\(uuid\) from anon/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.get_effective_hospital_capabilities\(uuid\) to authenticated/i,
    );
    expect(sql).not.toMatch(/to public;/i);
  });

  it("as novas capacidades derivam somente das permissoes da sprint", () => {
    expect(sql).toMatch(
      /scope in \('organization', 'hospital'\) and code = 'referral_network\.read'\s*\), false\) as can_read_referral_network/i,
    );
    expect(sql).toMatch(
      /scope in \('organization', 'hospital'\) and code = 'referral_network\.manage'\s*\), false\) as can_manage_referral_network/i,
    );
  });

  it("o schema do resolver de capacidades e estrito e ainda valida os dois booleanos da Sprint 06", () => {
    expect(capabilities).toMatch(/\.strict\(\)/);
    const booleans = capabilities.match(/can_[a-z_]+: z\.boolean\(\)/g) ?? [];
    // A partir da Sprint 07 o schema cresce para quinze booleanos (seis novos
    // do nucleo clinico); esta suite verifica apenas que os dois desta sprint
    // continuam presentes, sem fixar o total (fixado em
    // sprint-04a-static-security.test.ts, que evolui a cada sprint).
    expect(booleans.length).toBeGreaterThanOrEqual(9);
    expect(capabilities).toContain("can_read_referral_network: z.boolean()");
    expect(capabilities).toContain("can_manage_referral_network: z.boolean()");
  });
});

describe("Sprint 06 - resolver server-side", () => {
  const resolver = readStripped(RESOLVER);

  it("nao usa service_role, auth.users, cookie nem redirect", () => {
    expect(resolver).not.toMatch(/service_role/i);
    expect(resolver).not.toMatch(/auth\.users/i);
    expect(resolver).not.toMatch(/SUPABASE_SERVICE/i);
    expect(resolver).not.toMatch(/\bcookies\b/);
    expect(resolver).not.toMatch(/\bredirect\b/);
    expect(resolver).not.toMatch(/notFound/);
  });

  it("nao aceita hospitalId nem organizationId como argumento", () => {
    expect(resolver).toMatch(
      /export async function resolveActiveReferralNetwork\(\)/,
    );
    expect(resolver).not.toMatch(
      /resolveActiveReferralNetwork\(\s*[a-z]/i,
    );
  });

  it("o hospital vem exclusivamente do contexto ativo revalidado", () => {
    expect(resolver).toContain("resolveActiveHospitalCapabilities()");
    expect(resolver).toContain("result.context.hospitalId");
    // Todas as leituras filtram pelo hospital do contexto.
    expect(countMatches(resolver, /\.eq\("hospital_id", hospitalId\)/g)).toBe(3);
  });

  it("o gate de leitura precede qualquer consulta", () => {
    const gateIndex = resolver.indexOf("canReadReferralNetwork");
    const clientIndex = resolver.indexOf("createClient()");
    expect(gateIndex).toBeGreaterThan(-1);
    expect(clientIndex).toBeGreaterThan(gateIndex);
  });

  it("le somente as tres tabelas da sprint", () => {
    const reads = (resolver.match(/\.from\("([a-z_]+)"\)/g) ?? []).map((match) =>
      match.replace(/\.from\("|"\)/g, ""),
    );
    expect(reads.sort()).toEqual([...REFERRAL_TABLES].sort());
  });

  it("nenhum UUID entra no contrato de saida e refs so para gestores", () => {
    expect(resolver).toContain(
      "const exposeRef = (ref: string): string | null => (canManage ? ref : null);",
    );
    // Os tipos publicos nao possuem campo de id.
    const publicTypes = resolver.slice(
      resolver.indexOf("export type ExternalFacility ="),
      resolver.indexOf("export type ReferralNetworkResult"),
    );
    expect(publicTypes).not.toMatch(/^\s+id:/m);
    expect(publicTypes).not.toMatch(/facilityId|channelId|hospitalId/);
  });

  it("valida cada linha com Zod estrito", () => {
    expect(countMatches(resolver, /\.strict\(\)/g)).toBe(3);
    expect(resolver).toContain("safeParse");
  });
});

describe("Sprint 06 - Server Actions", () => {
  const actions = readStripped(ACTIONS);

  it("declara use server e nao usa service_role, auth.users nem redirect", () => {
    expect(readRaw(ACTIONS).startsWith('"use server";')).toBe(true);
    expect(actions).not.toMatch(/service_role/i);
    expect(actions).not.toMatch(/auth\.users/i);
    expect(actions).not.toMatch(/\bredirect\b/);
    expect(actions).not.toMatch(/\bcookies\b/);
  });

  it("o hospital e a organizacao vem somente do gate de contexto ativo", () => {
    expect(actions).toContain("resolveActiveHospitalCapabilities()");
    expect(countMatches(actions, /organization_id: gate\.organizationId/g)).toBe(3);
    expect(countMatches(actions, /hospital_id: gate\.hospitalId/g)).toBe(3);
    // Nenhum identificador institucional e lido do FormData.
    expect(actions).not.toMatch(/getStringField\(formData, "hospitalId"\)/);
    expect(actions).not.toMatch(/getStringField\(formData, "organizationId"\)/);
    expect(actions).not.toMatch(/getStringField\(formData, "role"\)/);
    expect(actions).not.toMatch(/getStringField\(formData, "permission"\)/);
  });

  it("toda mutacao passa pelo gate de gestao", () => {
    expect(countMatches(actions, /await requireManageReferralNetwork\(\)/g)).toBe(4);
    expect(actions).toContain("capabilities.capabilities.canManageReferralNetwork");
    // O gate nao consulta papel nem codigo de permissao crus.
    expect(actions).not.toMatch(/role\.code|permission\.code|isAdmin/);
  });

  it("o cliente nunca envia nome de tabela: o tipo e enum fechado", () => {
    expect(actions).toContain(
      'const referralKindSchema = z.enum(["facility", "channel", "pathway"]);',
    );
    expect(actions).toContain("REFERRAL_TABLE[parsedInput.data.kind]");
    expect(actions).not.toMatch(/\.from\(getStringField/);
    expect(actions).not.toMatch(/\.from\(formData/);
  });

  it("referencias opacas sao validadas como 32 hex", () => {
    expect(actions).toContain(
      "const opaqueRefSchema = z.string().regex(/^[0-9a-f]{32}$/);",
    );
  });

  it("nenhum DELETE fisico existe", () => {
    expect(actions).not.toMatch(/\.delete\(\)/);
    expect(actions).not.toMatch(/\.remove\(/);
  });

  it("a mutacao de status atualiza somente a coluna status", () => {
    expect(actions).toContain(
      ".update({ status: parsedInput.data.requestedStatus })",
    );
    expect(countMatches(actions, /\.update\(/g)).toBe(1);
  });

  it("revalida somente em sucesso", () => {
    expect(countMatches(actions, /revalidatePath\(/g)).toBe(4);
    // Nenhuma revalidacao antes de um retorno de erro/denied/blocked.
    const beforeErrorReturn = actions.split("revalidatePath(");
    for (const segment of beforeErrorReturn.slice(1)) {
      const nextReturn = segment.slice(0, segment.indexOf("}"));
      expect(nextReturn).not.toMatch(/status: "(denied|blocked|error)"/);
    }
  });

  it("mensagens nao vazam detalhe interno do banco", () => {
    const messages =
      actions.match(/const [A-Z_]+_MESSAGE =\s*[\s\S]*?;/g) ?? [];
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) {
      expect(message).not.toMatch(/23505|23514|42501|postgres|constraint/i);
    }
  });

  it("nao toca em tabelas de estrutura, paciente ou episodio", () => {
    const tables = (actions.match(/\.from\("([a-z_]+)"\)/g) ?? []).map((match) =>
      match.replace(/\.from\("|"\)/g, ""),
    );
    expect([...new Set(tables)].sort()).toEqual([...REFERRAL_TABLES].sort());
  });
});

describe("Sprint 06 - pagina e componentes cliente", () => {
  const page = readStripped(PAGE);
  const forms = readStripped(FORMS);
  const controls = readStripped(CONTROLS);
  const panel = readStripped(PANEL);

  it("a pagina e dinamica e aplica o gate institucional antes do resolver", () => {
    expect(page).toContain('export const dynamic = "force-dynamic";');
    const accessIndex = page.indexOf("await requirePortalAccess()");
    const resolverIndex = page.indexOf("await resolveActiveReferralNetwork()");
    expect(accessIndex).toBeGreaterThan(-1);
    expect(resolverIndex).toBeGreaterThan(accessIndex);
  });

  it("a pagina nao consulta banco, cookie nem capacidades diretamente", () => {
    expect(page).not.toMatch(/createClient/);
    expect(page).not.toMatch(/\.from\(/);
    expect(page).not.toMatch(/\.rpc\(/);
    expect(page).not.toMatch(/\bcookies\b/);
    expect(page).not.toMatch(/resolveActiveHospitalCapabilities/);
    expect(page).not.toMatch(/searchParams|params/);
  });

  it("a pagina cobre todos os estados do resolver", () => {
    for (const state of ["allowed", "denied", "absent", "invalid"]) {
      expect(page).toContain(`result.status === "${state}"`);
    }
    expect(countMatches(page, /logoutAction/g)).toBeGreaterThanOrEqual(5);
  });

  it("formularios e controles so aparecem para quem gerencia", () => {
    expect(page).toContain("canManage ? (");
    expect(countMatches(page, /canManage && [a-z]+\.managementRef !== null/g)).toBe(3);
  });

  it("os componentes cliente nao recebem nem enviam identificadores institucionais", () => {
    for (const source of [forms, controls]) {
      expect(source).not.toMatch(/hospitalId|organizationId/);
      expect(source).not.toMatch(/role\.code|permission\.code|isAdmin/);
      expect(source).not.toMatch(/service_role/i);
      expect(source).not.toMatch(/createClient/);
    }
    // O controle de status envia exatamente tres campos ocultos.
    const hiddenFields =
      controls.match(/name="([a-zA-Z]+)" type="hidden"/g) ?? [];
    expect(hiddenFields).toHaveLength(3);
    expect(controls).toContain('name="kind" type="hidden"');
    expect(controls).toContain('name="managementRef" type="hidden"');
    expect(controls).toContain('name="requestedStatus" type="hidden"');
  });

  it("a mutacao de status exige confirmacao explicita", () => {
    expect(controls).toContain("isConfirming");
    expect(controls).toContain("Confirmar desativação");
    expect(controls).toContain("Cancelar");
  });

  it("o painel condiciona o link somente a capacidade de leitura da rede", () => {
    expect(panel).toContain(
      "context.capabilities.canReadReferralNetwork ? (",
    );
    expect(panel).toContain('href="/painel/admin/rede-referencia"');
    expect(panel).not.toMatch(/canManageReferralNetwork/);
  });
});

describe("Sprint 06 - migration incremental de integridade referencial", () => {
  const sql = readStrippedSql(HARDENING_MIGRATION);
  const actions = readStripped(ACTIONS);

  it("nao usa service_role, auth.users, SQL dinamico nem operacao destrutiva", () => {
    expect(sql).not.toMatch(/service_role/i);
    expect(sql).not.toMatch(/auth\.users/i);
    expect(sql).not.toMatch(/\bexecute\s+format\b/i);
    expect(sql).not.toMatch(/drop\s+(table|policy|trigger)/i);
    expect(sql).not.toMatch(/truncate/i);
    expect(sql).not.toMatch(/delete\s+from/i);
  });

  it("nenhuma funcao e SECURITY DEFINER e toda funcao fixa search_path vazio", () => {
    expect(sql).not.toMatch(/security definer/i);
    expect(countMatches(sql, /set search_path\s*=\s*''/gi)).toBe(
      countMatches(sql, /create or replace function/gi),
    );
  });

  it("nao altera RLS, policies, grants, permissoes nem cria RPC publica", () => {
    expect(sql).not.toMatch(/create\s+policy/i);
    expect(sql).not.toMatch(/alter\s+policy/i);
    expect(sql).not.toMatch(/row level security/i);
    expect(sql).not.toMatch(/^\s*grant\b/im);
    expect(sql).not.toMatch(/into\s+public\.(permissions|role_permissions)/i);
    expect(sql).not.toMatch(/create or replace function\s+public\./i);
    expect(sql).not.toMatch(/alter\s+table/i);
  });

  it("as tres funcoes de integridade vivem em app_private e sao revogadas", () => {
    for (const fn of [
      "enforce_active_referral_links",
      "block_facility_deactivation_with_active_pathways",
      "block_channel_deactivation_with_active_pathways",
    ]) {
      expect(sql).toContain(`create or replace function app_private.${fn}()`);
      for (const role of ["public", "anon", "authenticated"]) {
        expect(sql).toContain(
          `revoke all on function app_private.${fn}() from ${role};`,
        );
      }
    }
  });

  it("os tres triggers sao BEFORE UPDATE e nao ha cascata de desativacao", () => {
    expect(sql).toMatch(
      /create trigger referral_pathways_enforce_active_links_on_update\s+before update on public\.referral_pathways/i,
    );
    expect(sql).toMatch(
      /create trigger external_facilities_block_deactivation_with_active_pathways\s+before update on public\.external_facilities/i,
    );
    expect(sql).toMatch(
      /create trigger communication_channels_block_deactivation_with_active_pathways\s+before update on public\.communication_channels/i,
    );
    // Nenhum trigger propaga status: as funcoes apenas leem e levantam excecao.
    expect(sql).not.toMatch(/update\s+public\.referral_pathways\s+set/i);
    expect(sql).not.toMatch(/\bcascade\b/i);
  });

  it("a acao de status traduz o SQLSTATE dedicado sem inspecionar mensagem", () => {
    expect(sql).toContain("errcode = '23P02'");
    expect(actions).toContain('error.code === "23P02"');
    expect(actions).toContain(
      "Desative primeiro os fluxos ativos vinculados a este item.",
    );
    // Dentro da acao de status, a traducao depende SOMENTE do SQLSTATE: nenhum
    // texto de mensagem do banco e inspecionado (o caso de unicidade na
    // criacao permanece como esta, fora do escopo deste hardening).
    const statusActionBody = actions.slice(
      actions.indexOf("export async function changeReferralStatusAction"),
    );
    expect(statusActionBody).not.toMatch(/error\.message/);
    expect(statusActionBody).not.toMatch(/\.includes\(/);
  });
});
