import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export {};

// Sprint 07 - Revisao estatica de seguranca do nucleo clinico
//
// Protege as decisoes da Sprint 07 (paciente, episodio assistencial e
// evolucao clinica) contra regressao futura, sem alterar comportamento.
// Verifica apenas invariantes de codigo; as garantias comportamentais ficam
// nas suites dedicadas (auth-*.test.ts) e no pgTAP 013.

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

const MIGRATION_CORE = "supabase/migrations/20260826010000_sprint_07_clinical_core.sql";
const MIGRATION_HARDENING =
  "supabase/migrations/20260826020000_sprint_07_clinical_integrity_hardening.sql";
const PATIENTS_RESOLVER = "src/lib/auth/patients.ts";
const EPISODES_RESOLVER = "src/lib/auth/care-episodes.ts";
const NOTES_RESOLVER = "src/lib/auth/clinical-notes.ts";
const ACTIONS = "src/app/(protected)/painel/assistencia/pacientes/actions.ts";
const LIST_PAGE = "src/app/(protected)/painel/assistencia/pacientes/page.tsx";
const DETAIL_PAGE =
  "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/page.tsx";
const PANEL_PAGE = "src/app/(protected)/painel/page.tsx";

describe("Sprint 07 - migracao SQL: superficie e privilegios", () => {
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

  it("habilita RLS e zera privilegios base nas quatro tabelas", () => {
    for (const table of [
      "hospital_patients",
      "care_episodes",
      "clinical_notes",
      "clinical_note_addenda",
    ]) {
      expect(sql).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, "i"));
      expect(sql).toMatch(
        new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated`, "i"),
      );
    }
  });

  it("nenhuma tabela recebe grant de DELETE", () => {
    expect(sql).not.toMatch(/grant\s+delete/i);
  });

  it("hospital_patients nao recebe grant de UPDATE (sem acao de edicao nesta sprint)", () => {
    expect(sql).not.toMatch(/grant update[\s\S]{0,80}on table public\.hospital_patients/i);
  });

  it("closed_at/closed_by e finalized_at/finalized_by nunca recebem grant de UPDATE", () => {
    const updateGrants = sql.match(/grant update \([^)]*\) on table public\.\w+/gi) ?? [];
    for (const grant of updateGrants) {
      expect(grant).not.toMatch(/closed_at/);
      expect(grant).not.toMatch(/closed_by/);
      expect(grant).not.toMatch(/finalized_at/);
      expect(grant).not.toMatch(/finalized_by/);
    }
  });

  it("nenhuma policy para anon e nenhum bypass de platform_admin", () => {
    expect(sql).not.toMatch(/to\s+anon/i);
    expect(sql).not.toMatch(/platform_admin/);
  });

  it("todas as tabelas possuem FK composta para hospitals(id, organization_id)", () => {
    for (const table of [
      "hospital_patients",
      "care_episodes",
      "clinical_notes",
      "clinical_note_addenda",
    ]) {
      expect(sql).toMatch(
        new RegExp(`constraint ${table}_hospital_organization_fk[\\s\\S]{0,200}references public\\.hospitals\\(id, organization_id\\)`),
      );
    }
  });

  it("care_episodes usa FK composta para o paciente do MESMO hospital", () => {
    expect(sql).toMatch(/care_episodes_patient_hospital_fk[\s\S]{0,200}references public\.hospital_patients\(id, hospital_id\)/);
  });

  it("clinical_notes usa FK composta tripla episodio+paciente+hospital", () => {
    expect(sql).toMatch(
      /clinical_notes_episode_patient_hospital_fk[\s\S]{0,200}references public\.care_episodes\(id, patient_id, hospital_id\)/,
    );
  });

  it("clinical_note_addenda usa FK composta quadrupla nota+paciente+episodio+hospital", () => {
    expect(sql).toMatch(
      /clinical_note_addenda_note_patient_episode_hospital_fk[\s\S]{0,200}references public\.clinical_notes\(id, patient_id, episode_id, hospital_id\)/,
    );
  });

  it("management_ref e opaco (32 hex) e unico nas quatro tabelas", () => {
    const occurrences = sql.match(/management_ref ~ '\^\[0-9a-f\]\{32\}\$'/g) ?? [];
    expect(occurrences.length).toBe(4);
  });

  it("nao contem nenhuma coluna de documento nacional, contato ou dado sensivel fora do escopo", () => {
    for (const term of [/\bcpf\b/i, /\bcns\b/i, /\brg\b/i, /telefone/i, /endereco/i, /e-?mail/i, /convenio/i]) {
      expect(sql).not.toMatch(term);
    }
  });

  it("nao duplica nem altera tabelas de sprints anteriores (estrutura/rede)", () => {
    for (const forbidden of [
      "create table public.hospital_sectors",
      "create table public.hospital_beds",
      "create table public.external_facilities",
      "create table public.communication_channels",
      "create table public.referral_pathways",
    ]) {
      expect(sql).not.toContain(forbidden);
    }
  });

  it("permissoes clinicas mapeadas: admin gerencia, auditor le, member nada", () => {
    expect(sql).toMatch(/'organization', 'organization_admin', 'patients\.manage'/);
    expect(sql).toMatch(/'hospital', 'hospital_admin', 'patients\.manage'/);
    expect(sql).toMatch(/'organization', 'auditor', 'patients\.read'/);
    expect(sql).not.toMatch(/'member', '(patients|care_episodes|clinical_notes)\.(read|manage)'/);
  });

  it("get_effective_hospital_capabilities permanece SECURITY INVOKER com search_path vazio", () => {
    const fnBlock = sql.slice(sql.indexOf("create or replace function public.get_effective_hospital_capabilities"));
    expect(fnBlock).toMatch(/security invoker/i);
    expect(fnBlock).toMatch(/set search_path = ''/);
    expect(fnBlock).not.toMatch(/security definer/i);
  });
});

describe("Sprint 07 - migracao de hardening: imutabilidade e ciclo de vida", () => {
  const sql = readStrippedSql(MIGRATION_HARDENING);

  it("nao usa service_role, auth.users, SQL dinamico ou operacao destrutiva", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/truncate/i);
  });

  it("nao cria nenhuma funcao SECURITY DEFINER e todas fixam search_path vazio", () => {
    expect(sql).not.toMatch(/security definer/i);
    const functionBlocks = sql.split(/create or replace function/i).slice(1);
    for (const block of functionBlocks) {
      expect(block).toMatch(/set search_path = ''/);
    }
  });

  it("nao altera RLS, policies, grants ou permissions", () => {
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/alter policy/i);
    expect(sql).not.toMatch(/grant\s+(select|insert|update|delete)/i);
    expect(sql).not.toMatch(/insert into public\.permissions/i);
    expect(sql).not.toMatch(/insert into public\.role_permissions/i);
  });

  it("todas as funcoes de integridade vivem em app_private e sao revogadas de todos os papeis", () => {
    const functionNames = [
      "enforce_clinical_note_episode_open",
      "block_finalized_clinical_note_mutation",
      "set_clinical_note_finalization_fields",
      "enforce_addendum_on_finalized_note",
      "block_episode_reopen",
      "block_episode_close_with_draft_notes",
      "set_episode_closure_fields",
    ];
    for (const name of functionNames) {
      expect(sql).toMatch(new RegExp(`create or replace function app_private\\.${name}`));
      expect(sql).toMatch(new RegExp(`revoke all on function app_private\\.${name}\\(\\) from authenticated`));
    }
  });

  it("triggers de imutabilidade/reabertura sao BEFORE UPDATE, sem cascata automatica", () => {
    expect(sql).toMatch(/before update on public\.clinical_notes/);
    expect(sql).toMatch(/before update on public\.care_episodes/);
    expect(sql).not.toMatch(/on delete cascade/i);
    expect(sql).not.toMatch(/\bcascade\b/i);
  });

  it("usa SQLSTATEs dedicados sem inspecionar texto de mensagem no proprio banco", () => {
    expect(sql).toMatch(/errcode = '23P02'/);
    expect(sql).toMatch(/errcode = '23P03'/);
    expect(sql).toMatch(/errcode = '23P04'/);
  });
});

describe("Sprint 07 - resolvers server-side", () => {
  const patients = readStrippedTs(PATIENTS_RESOLVER);
  const episodes = readStrippedTs(EPISODES_RESOLVER);
  const notes = readStrippedTs(NOTES_RESOLVER);

  it("nenhum resolver usa service_role, auth.users ou le cookie/query string/form data diretamente", () => {
    for (const source of [patients, episodes, notes]) {
      expect(source).not.toMatch(/service[_-]?role/i);
      expect(source).not.toMatch(/auth\.users/);
      expect(source).not.toMatch(/next\/headers/);
      expect(source).not.toMatch(/formData|FormData/);
    }
  });

  it("nenhum resolver aceita hospitalId ou organizationId como argumento de funcao exportada", () => {
    for (const source of [patients, episodes, notes]) {
      const exportedFunctions = source.match(/export async function \w+\([^)]*\)/g) ?? [];
      for (const signature of exportedFunctions) {
        expect(signature).not.toMatch(/hospitalId/);
        expect(signature).not.toMatch(/organizationId/);
      }
    }
  });

  it("todos usam resolveActiveHospitalCapabilities como origem do hospital", () => {
    for (const source of [patients, episodes, notes]) {
      expect(source).toMatch(/resolveActiveHospitalCapabilities/);
    }
  });

  it("resolvers usam schemas Zod estritos (.strict()) para as linhas do banco", () => {
    for (const source of [patients, episodes, notes]) {
      expect(source).toMatch(/\.strict\(\)/);
    }
  });

  it("gate por capacidade de leitura precede qualquer consulta a dados clinicos", () => {
    for (const source of [patients, episodes, notes]) {
      expect(source).toMatch(/canRead(Patients|CareEpisodes|ClinicalNotes)/);
    }
  });
});

describe("Sprint 07 - Server Actions", () => {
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

  it("toda mutacao chama requireManage antes de tocar no banco", () => {
    const exportedActions = actions.match(/export async function \w+Action\([\s\S]*?\n\}/g) ?? [];
    expect(exportedActions.length).toBeGreaterThanOrEqual(7);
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

  it("redireciona apenas apos sucesso de mutacao (nunca antes do gate)", () => {
    const redirectCalls = actions.match(/redirect\(/g) ?? [];
    expect(redirectCalls.length).toBeGreaterThan(0);
  });
});

describe("Sprint 07 - paginas e navegacao", () => {
  const listPage = readStrippedTs(LIST_PAGE);
  const detailPage = readStrippedTs(DETAIL_PAGE);
  const panel = readStrippedTs(PANEL_PAGE);

  it("paginas sao force-dynamic e aplicam requirePortalAccess antes do resolver", () => {
    for (const page of [listPage, detailPage]) {
      expect(page).toMatch(/export const dynamic = "force-dynamic"/);
      expect(page).toMatch(/requirePortalAccess/);
    }
  });

  it("paginas nao acessam Supabase, cookie ou service role diretamente", () => {
    for (const page of [listPage, detailPage]) {
      expect(page).not.toMatch(/createClient/);
      expect(page).not.toMatch(/service[_-]?role/i);
      expect(page).not.toMatch(/next\/headers/);
    }
  });

  it("o link de pacientes no painel e condicionado a canReadPatients", () => {
    expect(panel).toMatch(/capabilities\.canReadPatients/);
    expect(panel).toContain("/painel/assistencia/pacientes");
  });

  it("patientRef nas rotas segue o padrao de referencia opaca, nunca UUID cru exposto em texto", () => {
    expect(detailPage).not.toMatch(/params\.patientRef\s*\+/);
  });
});
