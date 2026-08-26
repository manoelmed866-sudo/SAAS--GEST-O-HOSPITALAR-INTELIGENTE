import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export {};

// Sprint 08 - Revisao estatica de seguranca de ocupacao/localizacao/movimentacao
//
// Protege as decisoes da Sprint 08 (ocupacao de leito, localizacao e
// movimentacao assistencial) contra regressao futura, sem alterar
// comportamento. Verifica apenas invariantes de codigo; as garantias
// comportamentais ficam nas suites dedicadas (bed-occupancy-actions.test.ts)
// e no pgTAP 014.

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function stripSqlComments(source: string): string {
  return source.replace(/--.*$/gm, "");
}

function readStrippedTs(relativePath: string): string {
  return stripComments(readFileSync(resolve(process.cwd(), relativePath), "utf8"));
}

function readStrippedSql(relativePath: string): string {
  return stripSqlComments(readFileSync(resolve(process.cwd(), relativePath), "utf8"));
}

const MIGRATION_CORE = "supabase/migrations/20260826030000_sprint_08_bed_occupancy.sql";
const MIGRATION_HARDENING =
  "supabase/migrations/20260826040000_sprint_08_bed_occupancy_hardening.sql";
const OCCUPANCY_RESOLVER = "src/lib/auth/bed-occupancy.ts";
const ACTIONS = "src/app/(protected)/painel/assistencia/ocupacao/actions.ts";
const MAP_PAGE = "src/app/(protected)/painel/assistencia/ocupacao/page.tsx";
const PATIENT_DETAIL_PAGE =
  "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/page.tsx";
const PANEL_PAGE = "src/app/(protected)/painel/page.tsx";

describe("Sprint 08 - migracao SQL: superficie e privilegios", () => {
  const sql = readStrippedSql(MIGRATION_CORE);

  it("nao usa service_role, auth.users ou SQL dinamico", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
    expect(sql).not.toMatch(/execute\s+'/i);
  });

  it("nao cria nenhuma funcao SECURITY DEFINER", () => {
    expect(sql).not.toMatch(/security definer/i);
  });

  it("habilita RLS e zera privilegios base em bed_occupancies", () => {
    expect(sql).toMatch(/alter table public\.bed_occupancies enable row level security/i);
    expect(sql).toMatch(
      /revoke all on table public\.bed_occupancies from public, anon, authenticated/i,
    );
  });

  it("nenhuma tabela recebe grant de DELETE", () => {
    expect(sql).not.toMatch(/grant\s+delete/i);
  });

  it("ended_by nunca recebe grant de UPDATE (exclusivamente trigger-managed)", () => {
    const updateGrants = sql.match(/grant update \([^)]*\) on table public\.\w+/gi) ?? [];
    for (const grant of updateGrants) {
      expect(grant).not.toMatch(/ended_by/);
      expect(grant).not.toMatch(/assigned_by/);
      expect(grant).not.toMatch(/bed_id/);
      expect(grant).not.toMatch(/episode_id/);
    }
  });

  it("nenhuma policy para anon e nenhum bypass de platform_admin", () => {
    expect(sql).not.toMatch(/to\s+anon/i);
    expect(sql).not.toMatch(/platform_admin/);
  });

  it("bed_occupancies possui FK composta para hospitals(id, organization_id)", () => {
    expect(sql).toMatch(
      /constraint bed_occupancies_hospital_organization_fk[\s\S]{0,200}references public\.hospitals\(id, organization_id\)/,
    );
  });

  it("bed_occupancies usa FK composta para o episodio do MESMO hospital", () => {
    expect(sql).toMatch(
      /bed_occupancies_episode_hospital_fk[\s\S]{0,200}references public\.care_episodes\(id, hospital_id\)/,
    );
  });

  it("bed_occupancies usa FK composta para o leito do MESMO hospital", () => {
    expect(sql).toMatch(
      /bed_occupancies_bed_hospital_fk[\s\S]{0,200}references public\.hospital_beds\(id, hospital_id\)/,
    );
  });

  it("adiciona unicidade (id, hospital_id) em hospital_beds sem tocar na migration original", () => {
    expect(sql).toMatch(
      /alter table public\.hospital_beds\s+add constraint hospital_beds_id_hospital_unique unique \(id, hospital_id\)/i,
    );
    expect(sql).not.toMatch(/create table public\.hospital_beds/i);
  });

  it("dois indices unicos parciais garantem no maximo uma ocupacao ativa por leito e por episodio", () => {
    expect(sql).toMatch(
      /create unique index bed_occupancies_bed_active_unique[\s\S]{0,80}where ended_at is null/,
    );
    expect(sql).toMatch(
      /create unique index bed_occupancies_episode_active_unique[\s\S]{0,80}where ended_at is null/,
    );
  });

  it("management_ref e opaco (32 hex) em bed_occupancies", () => {
    const occurrences = sql.match(/management_ref ~ '\^\[0-9a-f\]\{32\}\$'/g) ?? [];
    expect(occurrences.length).toBe(1);
  });

  it("hospital_beds.status continua significando apenas active/inactive: nenhuma coluna de ocupacao no leito", () => {
    expect(sql).not.toMatch(/add column/i);
    expect(sql).not.toMatch(/hospital_beds.*status.*occup/i);
  });

  it("nao duplica nem altera tabelas de sprints anteriores (clinicas/estrutura)", () => {
    for (const forbidden of [
      "create table public.hospital_patients",
      "create table public.care_episodes",
      "create table public.clinical_notes",
      "create table public.hospital_units",
      "create table public.hospital_sectors",
      "create table public.hospital_beds",
    ]) {
      expect(sql).not.toContain(forbidden);
    }
  });

  it("permissoes de ocupacao mapeadas: admin gerencia, auditor le, member nada", () => {
    expect(sql).toMatch(/'organization', 'organization_admin', 'bed_occupancy\.manage'/);
    expect(sql).toMatch(/'hospital', 'hospital_admin', 'bed_occupancy\.manage'/);
    expect(sql).toMatch(/'organization', 'auditor', 'bed_occupancy\.read'/);
    expect(sql).not.toMatch(/'member', 'bed_occupancy\.(read|manage)'/);
  });

  it("get_effective_hospital_capabilities permanece SECURITY INVOKER com search_path vazio", () => {
    const fnBlock = sql.slice(sql.indexOf("create or replace function public.get_effective_hospital_capabilities"));
    expect(fnBlock).toMatch(/security invoker/i);
    expect(fnBlock).toMatch(/set search_path = ''/);
    expect(fnBlock).not.toMatch(/security definer/i);
  });
});

describe("Sprint 08 - migracao de hardening: invariantes e transferencia atomica", () => {
  const sql = readStrippedSql(MIGRATION_HARDENING);

  it("nao usa service_role, auth.users, SQL dinamico ou operacao destrutiva", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/truncate/i);
  });

  it("nenhuma funcao de trigger e SECURITY DEFINER e todas fixam search_path vazio", () => {
    const triggerFunctionBlocks = sql
      .split(/create or replace function app_private\./i)
      .slice(1);
    for (const block of triggerFunctionBlocks) {
      expect(block).toMatch(/set search_path = ''/);
      expect(block).not.toMatch(/security definer/i);
    }
  });

  it("nao altera RLS, policies, grants de tabela ou permissions", () => {
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/alter policy/i);
    expect(sql).not.toMatch(/grant\s+(select|insert|update|delete)\s*\(/i);
    expect(sql).not.toMatch(/insert into public\.permissions/i);
    expect(sql).not.toMatch(/insert into public\.role_permissions/i);
  });

  it("todas as funcoes de integridade vivem em app_private e sao revogadas de todos os papeis", () => {
    const functionNames = [
      "enforce_bed_occupancy_episode_open",
      "enforce_bed_occupancy_bed_active",
      "block_ended_bed_occupancy_mutation",
      "set_bed_occupancy_release_fields",
      "block_bed_deactivation_while_occupied",
    ];
    for (const name of functionNames) {
      expect(sql).toMatch(new RegExp(`create or replace function app_private\\.${name}`));
      expect(sql).toMatch(new RegExp(`revoke all on function app_private\\.${name}\\(\\) from authenticated`));
    }
  });

  it("triggers de integridade sao BEFORE INSERT/UPDATE, sem cascata automatica", () => {
    expect(sql).toMatch(/before insert on public\.bed_occupancies/);
    expect(sql).toMatch(/before update on public\.bed_occupancies/);
    expect(sql).toMatch(/before update on public\.hospital_beds/);
    expect(sql).not.toMatch(/on delete cascade/i);
    expect(sql).not.toMatch(/\bcascade\b/i);
  });

  it("usa SQLSTATEs dedicados sem inspecionar texto de mensagem no proprio banco", () => {
    expect(sql).toMatch(/errcode = '23P05'/);
    expect(sql).toMatch(/errcode = '23P06'/);
  });

  it("transfer_episode_bed e SECURITY INVOKER, roda em plpgsql com search_path vazio e nao usa service_role", () => {
    const fnBlock = sql.slice(sql.indexOf("create or replace function public.transfer_episode_bed"));
    expect(fnBlock).toMatch(/security invoker/i);
    expect(fnBlock).toMatch(/set search_path = ''/);
    expect(fnBlock).not.toMatch(/security definer/i);
    expect(fnBlock).not.toMatch(/service[_-]?role/i);
  });

  it("transfer_episode_bed encerra a ocupacao ativa do episodio antes de inserir a nova", () => {
    const fnBlock = sql.slice(
      sql.indexOf("create or replace function public.transfer_episode_bed"),
      sql.indexOf("revoke all on function public.transfer_episode_bed"),
    );
    const updateIndex = fnBlock.indexOf("update public.bed_occupancies");
    const insertIndex = fnBlock.indexOf("insert into public.bed_occupancies");
    expect(updateIndex).toBeGreaterThan(-1);
    expect(insertIndex).toBeGreaterThan(-1);
    expect(updateIndex).toBeLessThan(insertIndex);
  });

  it("nao permite desativar leito estrutural enquanto ocupado", () => {
    expect(sql).toMatch(/block_bed_deactivation_while_occupied/);
    expect(sql).toMatch(/bed cannot be deactivated while occupied/);
  });
});

describe("Sprint 08 - resolver server-side", () => {
  const resolverSource = readStrippedTs(OCCUPANCY_RESOLVER);

  it("nao usa service_role, auth.users ou le cookie/query string/form data diretamente", () => {
    expect(resolverSource).not.toMatch(/service[_-]?role/i);
    expect(resolverSource).not.toMatch(/auth\.users/);
    expect(resolverSource).not.toMatch(/next\/headers/);
    expect(resolverSource).not.toMatch(/formData|FormData/);
  });

  it("nenhuma funcao exportada aceita hospitalId ou organizationId como argumento", () => {
    const exportedFunctions = resolverSource.match(/export async function \w+\([^)]*\)/g) ?? [];
    for (const signature of exportedFunctions) {
      expect(signature).not.toMatch(/hospitalId/);
      expect(signature).not.toMatch(/organizationId/);
    }
  });

  it("usa resolveActiveHospitalCapabilities como origem do hospital", () => {
    expect(resolverSource).toMatch(/resolveActiveHospitalCapabilities/);
  });

  it("usa schemas Zod estritos (.strict()) para as linhas do banco", () => {
    expect(resolverSource).toMatch(/\.strict\(\)/);
  });

  it("gate por capacidade de leitura precede qualquer consulta a ocupacao", () => {
    expect(resolverSource).toMatch(/canReadBedOccupancy/);
  });

  it("management_ref de leito so e exposto a quem possui canManageBedOccupancy", () => {
    expect(resolverSource).toMatch(/canManage\s*\?\s*ref\s*:\s*null/);
  });

  it("LIVRE\\/OCUPADO deriva de bed_occupancies (ended_at), nunca de hospital_beds.status", () => {
    expect(resolverSource).toMatch(/"OCUPADO"/);
    expect(resolverSource).toMatch(/"LIVRE"/);
    expect(resolverSource).not.toMatch(/bed\.status\s*===\s*"active"\s*\?\s*"OCUPADO"/);
  });
});

describe("Sprint 08 - Server Actions", () => {
  const actions = readStrippedTs(ACTIONS);

  it("declara 'use server' e nao usa service_role, auth.users ou SQL dinamico", () => {
    expect(actions).toMatch(/"use server"/);
    expect(actions).not.toMatch(/service[_-]?role/i);
    expect(actions).not.toMatch(/auth\.users/);
  });

  it("hospital e organizacao vem exclusivamente do gate, nunca de formData", () => {
    expect(actions).not.toMatch(/getStringField\(formData,\s*["'`]hospitalId["'`]\)/);
    expect(actions).not.toMatch(/getStringField\(formData,\s*["'`]organizationId["'`]\)/);
    expect(actions).toMatch(/gate\.hospitalId/);
    expect(actions).toMatch(/gate\.organizationId/);
  });

  it("episodeId/bedId internos sao sempre resolvidos no servidor, nunca aceitos do cliente", () => {
    expect(actions).not.toMatch(/getStringField\(formData,\s*["'`]episodeId["'`]\)/);
    expect(actions).not.toMatch(/getStringField\(formData,\s*["'`]bedId["'`]\)/);
    expect(actions).toMatch(/resolveEpisodeId/);
    expect(actions).toMatch(/resolveBedId/);
  });

  it("toda mutacao chama requireManage antes de tocar no banco", () => {
    const exportedActions = actions.match(/export async function \w+Action\([\s\S]*?\n\}/g) ?? [];
    expect(exportedActions.length).toBe(3);
    for (const action of exportedActions) {
      expect(action).toMatch(/requireManage\(/);
    }
  });

  it("nenhuma acao executa DELETE fisico", () => {
    expect(actions).not.toMatch(/\.delete\(\)/);
  });

  it("referencias opacas sao validadas por formato antes de qualquer consulta", () => {
    expect(actions).toMatch(/opaqueRefSchema = z\.string\(\)\.regex\(\/\^\[0-9a-f\]\{32\}\$\/\)/);
  });

  it("a transferencia usa a RPC transfer_episode_bed (operacao atomica), nunca dois statements soltos", () => {
    expect(actions).toMatch(/\.rpc\(\s*["'`]transfer_episode_bed["'`]/);
  });
});

describe("Sprint 08 - paginas e navegacao", () => {
  const mapPage = readStrippedTs(MAP_PAGE);
  const patientDetailPage = readStrippedTs(PATIENT_DETAIL_PAGE);
  const panel = readStrippedTs(PANEL_PAGE);

  it("o mapa de ocupacao e force-dynamic e aplica requirePortalAccess antes do resolver", () => {
    expect(mapPage).toMatch(/export const dynamic = "force-dynamic"/);
    expect(mapPage).toMatch(/requirePortalAccess/);
  });

  it("o mapa de ocupacao nao acessa Supabase, cookie ou service role diretamente", () => {
    expect(mapPage).not.toMatch(/createClient/);
    expect(mapPage).not.toMatch(/service[_-]?role/i);
    expect(mapPage).not.toMatch(/next\/headers/);
  });

  it("o link de ocupacao no painel e condicionado a canReadBedOccupancy", () => {
    expect(panel).toMatch(/capabilities\.canReadBedOccupancy/);
    expect(panel).toContain("/painel/assistencia/ocupacao");
  });

  it("nenhum nome de paciente e usado como identificador de leito/URL no mapa", () => {
    expect(mapPage).not.toMatch(/params\.\w*[Pp]atient/);
  });

  it("a pagina do paciente integra localizacao atual sem expor UUID interno", () => {
    expect(patientDetailPage).toMatch(/resolveEpisodeOccupancy/);
    expect(patientDetailPage).toMatch(/Localiza(c|ç)(a|ã)o atual/);
  });
});
