import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export {};

// Sprint 10 - Revisao estatica de seguranca de sinais vitais e monitorizacao
// clinica
//
// Protege as decisoes da Sprint 10 (registro append-only, ausencia de
// interpretacao clinica, imutabilidade estrutural, correcao sempre como novo
// registro) contra regressao futura, sem alterar comportamento. Verifica
// apenas invariantes de codigo; as garantias comportamentais ficam nas
// suites dedicadas (vital-sign-actions.test.ts) e no pgTAP 015.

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

const MIGRATION_CORE = "supabase/migrations/20260830010000_sprint_10_vital_signs.sql";
const MIGRATION_HARDENING = "supabase/migrations/20260830020000_sprint_10_vital_signs_hardening.sql";
const MIGRATION_CORRECTION_SEMANTICS =
  "supabase/migrations/20260830030000_sprint_10_vital_signs_correction_semantics.sql";
const RESOLVER = "src/lib/auth/vital-signs.ts";
const ACTIONS =
  "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/vital-sign-actions.ts";
const CONTROLS =
  "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/vital-sign-controls.tsx";
const PATIENT_DETAIL_PAGE = "src/app/(protected)/painel/assistencia/pacientes/[patientRef]/page.tsx";
const PATIENT_SIDEBAR = "src/components/patient-workspace/PatientSidebar.tsx";
const TIMELINE = "src/components/clinical/ClinicalTimeline.tsx";

// Termos de interpretacao/decisao clinica que NAO podem aparecer nesta
// sprint: sinal vital != interpretacao, registro != alerta.
const CLINICAL_INTERPRETATION_TERMS = [
  /faixa\s+normal/i,
  /faixa\s+cr[ií]tica/i,
  /\balerta\s+cl[ií]nico/i,
  /diagn[oó]stico/i,
  /progn[oó]stico/i,
];

describe("Sprint 10 - migracao SQL (core): superficie, append-only e privilegios", () => {
  const sql = readStrippedSql(MIGRATION_CORE);

  it("nao usa service_role, auth.users ou SQL dinamico", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
    expect(sql).not.toMatch(/execute\s+'/i);
  });

  it("nenhuma funcao SECURITY DEFINER e criada", () => {
    expect(sql).not.toMatch(/security definer/i);
  });

  it("habilita RLS e zera privilegios base em vital_sign_records", () => {
    expect(sql).toMatch(/alter table public\.vital_sign_records enable row level security/i);
    expect(sql).toMatch(
      /revoke all on table public\.vital_sign_records from public, anon, authenticated/i,
    );
  });

  it("concede apenas SELECT e INSERT: nenhum grant de UPDATE, nenhum grant de DELETE", () => {
    expect(sql).toMatch(/grant select on table public\.vital_sign_records to authenticated/i);
    expect(sql).toMatch(/grant insert \(/i);
    expect(sql).not.toMatch(/grant update/i);
    expect(sql).not.toMatch(/grant delete/i);
  });

  it("recorded_by e management_ref nunca recebem grant de INSERT (default/trigger-managed)", () => {
    const insertGrant = sql.match(/grant insert \([^)]*\) on table public\.vital_sign_records/i);
    expect(insertGrant).not.toBeNull();
    expect(insertGrant?.[0]).not.toMatch(/recorded_by/);
    expect(insertGrant?.[0]).not.toMatch(/management_ref/);
    expect(insertGrant?.[0]).not.toMatch(/\bid\b/);
  });

  it("nenhuma policy para anon e nenhum bypass de platform_admin", () => {
    expect(sql).not.toMatch(/to\s+anon/i);
    expect(sql).not.toMatch(/platform_admin/);
  });

  it("FK composta episodio->paciente->hospital garante coerencia (mesma tripla)", () => {
    expect(sql).toMatch(
      /vital_sign_records_episode_patient_hospital_fk[\s\S]{0,200}references public\.care_episodes\(id, patient_id, hospital_id\)/,
    );
  });

  it("correcao usa FK composta self-referencial restrita ao mesmo paciente/episodio/hospital", () => {
    expect(sql).toMatch(
      /vital_sign_records_corrects_record_patient_episode_hospital_fk[\s\S]{0,260}references public\.vital_sign_records\(id, patient_id, episode_id, hospital_id\)/,
    );
  });

  it("uma correcao nunca pode apontar para si mesma", () => {
    expect(sql).toMatch(/vital_sign_records_corrects_record_not_self/);
  });

  it("management_ref e opaco (32 hex)", () => {
    const occurrences = sql.match(/management_ref ~ '\^\[0-9a-f\]\{32\}\$'/g) ?? [];
    expect(occurrences.length).toBe(1);
  });

  it("registro completamente vazio e bloqueado por constraint (ao menos um parametro)", () => {
    expect(sql).toMatch(/vital_sign_records_at_least_one_parameter/);
  });

  it("faixas de plausibilidade tecnica cobrem todos os dez parametros", () => {
    for (const constraint of [
      "vital_sign_records_systolic_range",
      "vital_sign_records_diastolic_range",
      "vital_sign_records_systolic_ge_diastolic",
      "vital_sign_records_map_range",
      "vital_sign_records_heart_rate_range",
      "vital_sign_records_respiratory_rate_range",
      "vital_sign_records_oxygen_saturation_range",
      "vital_sign_records_temperature_range",
      "vital_sign_records_glucose_range",
      "vital_sign_records_pain_score_range",
      "vital_sign_records_glasgow_range",
    ]) {
      expect(sql).toContain(constraint);
    }
  });

  it("nao duplica nem altera tabelas de sprints anteriores", () => {
    for (const forbidden of [
      "create table public.hospital_patients",
      "create table public.care_episodes",
      "create table public.clinical_notes",
      "create table public.bed_occupancies",
    ]) {
      expect(sql).not.toContain(forbidden);
    }
  });

  it("permissoes mapeadas: admin gerencia, auditor le, member nada", () => {
    expect(sql).toMatch(/'organization', 'organization_admin', 'vital_signs\.manage'/);
    expect(sql).toMatch(/'hospital', 'hospital_admin', 'vital_signs\.manage'/);
    expect(sql).toMatch(/'organization', 'auditor', 'vital_signs\.read'/);
    expect(sql).not.toMatch(/'member', 'vital_signs\.(read|manage)'/);
  });

  it("nenhum papel clinico proprio (physician/nurse/resident) e criado ou referenciado", () => {
    expect(sql).not.toMatch(/physician|\bnurse\b|resident/i);
  });

  it("get_effective_hospital_capabilities permanece SECURITY INVOKER com search_path vazio", () => {
    const fnBlock = sql.slice(
      sql.indexOf("create or replace function public.get_effective_hospital_capabilities"),
    );
    expect(fnBlock).toMatch(/security invoker/i);
    expect(fnBlock).toMatch(/set search_path = ''/);
    expect(fnBlock).not.toMatch(/security definer/i);
  });

  it("capacidades efetivas agora retornam dezenove booleanos (dois novos de sinais vitais)", () => {
    const returnsBlock = sql.slice(
      sql.indexOf("returns table ("),
      sql.indexOf("language sql"),
    );
    expect((returnsBlock.match(/\bboolean\b/g) ?? []).length).toBe(19);
    expect(returnsBlock).toContain("can_read_vital_signs");
    expect(returnsBlock).toContain("can_manage_vital_signs");
  });
});

describe("Sprint 10 - migracao SQL (hardening): invariantes de ciclo de vida e imutabilidade", () => {
  const sql = readStrippedSql(MIGRATION_HARDENING);

  it("nao usa service_role, auth.users, SQL dinamico ou operacao destrutiva", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/truncate/i);
  });

  it("nenhuma funcao de trigger e SECURITY DEFINER e todas fixam search_path vazio", () => {
    const triggerFunctionBlocks = sql.split(/create or replace function app_private\./i).slice(1);
    expect(triggerFunctionBlocks.length).toBeGreaterThan(0);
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

  it("episodio so aceita registro (original ou correcao) quando aberto", () => {
    expect(sql).toMatch(/enforce_vital_sign_episode_open/);
    expect(sql).toMatch(/before insert on public\.vital_sign_records/);
  });

  it("recorded_at nao aceita futuro alem de pequena tolerancia, nem anteceder a abertura do episodio", () => {
    expect(sql).toMatch(/enforce_vital_sign_recorded_at_bounds/);
    expect(sql).toMatch(/recorded_at cannot be in the future/);
    expect(sql).toMatch(/recorded_at cannot precede episode opening/);
  });

  it("imutabilidade estrutural: UPDATE e DELETE sao bloqueados incondicionalmente por trigger", () => {
    expect(sql).toMatch(/block_vital_sign_record_mutation/);
    expect(sql).toMatch(/before update on public\.vital_sign_records/);
    expect(sql).toMatch(/before delete on public\.vital_sign_records/);
    expect(sql).toMatch(/errcode = '23P07'/);
    expect(sql).toMatch(/vital sign records are immutable/);
  });

  it("todas as funcoes de integridade vivem em app_private e sao revogadas de todos os papeis", () => {
    for (const name of [
      "enforce_vital_sign_episode_open",
      "enforce_vital_sign_recorded_at_bounds",
      "block_vital_sign_record_mutation",
    ]) {
      expect(sql).toMatch(new RegExp(`create or replace function app_private\\.${name}`));
      expect(sql).toMatch(new RegExp(`revoke all on function app_private\\.${name}\\(\\) from authenticated`));
    }
  });
});

describe("Sprint 10 (hardening pre-merge) - migracao SQL: cadeia de correcao nao bifurca", () => {
  const sql = readStrippedSql(MIGRATION_CORRECTION_SEMANTICS);

  it("nao usa service_role, auth.users, SQL dinamico ou operacao destrutiva", () => {
    expect(sql).not.toMatch(/service[_-]?role/i);
    expect(sql).not.toMatch(/auth\.users/);
    expect(sql).not.toMatch(/execute\s+format/i);
    expect(sql).not.toMatch(/drop table/i);
  });

  it("nao altera RLS, policies, grants ou permissions", () => {
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/alter policy/i);
    expect(sql).not.toMatch(/grant\s+(select|insert|update|delete)/i);
    expect(sql).not.toMatch(/insert into public\.permissions/i);
  });

  it("cria indice unico parcial em corrects_record_id (no maximo uma correcao direta por registro)", () => {
    expect(sql).toMatch(
      /create unique index vital_sign_records_corrects_record_id_unique[\s\S]{0,120}on public\.vital_sign_records \(corrects_record_id\)[\s\S]{0,40}where corrects_record_id is not null/i,
    );
  });

  it("nenhuma coluna, trigger ou funcao nova e criada (somente indice)", () => {
    expect(sql).not.toMatch(/create or replace function/i);
    expect(sql).not.toMatch(/create trigger/i);
    expect(sql).not.toMatch(/alter table public\.vital_sign_records add column/i);
  });
});

describe("Sprint 10 - resolver server-side", () => {
  const resolverSource = readStrippedTs(RESOLVER);

  it("nao usa service_role, auth.users ou le cookie/query string/form data diretamente", () => {
    expect(resolverSource).not.toMatch(/service[_-]?role/i);
    expect(resolverSource).not.toMatch(/auth\.users/);
    expect(resolverSource).not.toMatch(/next\/headers/);
    expect(resolverSource).not.toMatch(/formData|FormData/);
  });

  it("nenhuma funcao exportada aceita hospitalId ou organizationId como argumento", () => {
    const exportedFunctions = resolverSource.match(/export async function \w+\([^)]*\)/g) ?? [];
    expect(exportedFunctions.length).toBeGreaterThan(0);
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

  it("gate por capacidade de leitura precede qualquer consulta", () => {
    expect(resolverSource).toMatch(/canReadVitalSigns/);
  });

  it("nenhuma interpretacao clinica, alerta ou faixa de normalidade e calculada", () => {
    for (const term of CLINICAL_INTERPRETATION_TERMS) {
      expect(resolverSource).not.toMatch(term);
    }
  });

  it("expoe as quatro responsabilidades do resolver (ultimo conjunto, historico, registro, tendencias)", () => {
    expect(resolverSource).toMatch(/export async function resolveLatestVitalSigns/);
    expect(resolverSource).toMatch(/export async function resolveEpisodeVitalSigns/);
    expect(resolverSource).toMatch(/export async function resolveVitalSignRecord/);
    expect(resolverSource).toMatch(/export async function resolveVitalSignTrends/);
  });

  it("(hardening pre-merge) separa explicitamente AUDIT HISTORY de SERIE CLINICA EFETIVA", () => {
    expect(resolverSource).toMatch(/deriveEffectiveChronological/);
    expect(resolverSource).toMatch(/effectiveHistory/);
  });

  it("(hardening pre-merge) latest e tendencias sao SEMPRE derivados da serie efetiva, nunca do historico bruto", () => {
    const latestFn = resolverSource.slice(
      resolverSource.indexOf("export async function resolveLatestVitalSigns"),
      resolverSource.indexOf("export type VitalSignRecordDetailResult"),
    );
    expect(latestFn).toMatch(/deriveEffectiveChronological/);

    const trendsFn = resolverSource.slice(
      resolverSource.indexOf("export async function resolveVitalSignTrends"),
    );
    expect(trendsFn).toMatch(/deriveEffectiveChronological/);
  });

  it("(hardening pre-merge) ordenacao usa recorded_at, created_at e id como desempate deterministico", () => {
    expect(resolverSource).toMatch(
      /\.order\("recorded_at"[\s\S]{0,80}\.order\("created_at"[\s\S]{0,80}\.order\("id"/,
    );
  });
});

describe("Sprint 10 - Server Actions", () => {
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

  it("patientId, episodeId, recordedBy e id interno nunca sao aceitos do cliente", () => {
    for (const forbidden of ["patientId", "episodeId", "recordedBy", "hospitalId", "organizationId"]) {
      expect(actions).not.toMatch(new RegExp(`getStringField\\(formData,\\s*["'\`]${forbidden}["'\`]\\)`));
    }
    expect(actions).toMatch(/episodeResult\.data\.patient_id/);
  });

  it("recorded_by nunca e escrito explicitamente no insert (sempre default auth.uid())", () => {
    expect(actions).not.toMatch(/recorded_by:/);
  });

  it("nenhuma acao executa UPDATE ou DELETE fisico: correcao e sempre um novo INSERT", () => {
    expect(actions).not.toMatch(/\.update\(/);
    expect(actions).not.toMatch(/\.delete\(\)/);
  });

  it("referencias opacas sao validadas por formato antes de qualquer consulta", () => {
    expect(actions).toMatch(/opaqueRefSchema = z\.string\(\)\.regex\(\/\^\[0-9a-f\]\{32\}\$\/\)/);
  });

  it("toda mutacao chama requireManage antes de tocar no banco", () => {
    const exportedActions = actions.match(/export async function \w+Action\([\s\S]*?\n\}/g) ?? [];
    expect(exportedActions.length).toBe(2);
    for (const action of exportedActions) {
      expect(action).toMatch(/requireManage\(/);
    }
  });

  it("a correcao resolve corrects_record_id no servidor, restrito ao mesmo episodio", () => {
    expect(actions).toMatch(/correctsRecordRef/);
    expect(actions).toMatch(/eq\("episode_id", episodeResult\.data\.id\)/);
  });
});

describe("Sprint 10 - controles cliente (formularios)", () => {
  const controls = readStrippedTs(CONTROLS);

  it("declara 'use client' e envia somente referencias opacas e valores de formulario", () => {
    expect(controls).toMatch(/"use client"/);
    expect(controls).not.toMatch(/hospitalId|organizationId/);
  });

  it("registro parcial e permitido: nenhum campo numerico e 'required'", () => {
    for (const field of [
      "systolicBp",
      "diastolicBp",
      "meanArterialPressure",
      "heartRate",
      "respiratoryRate",
      "oxygenSaturation",
      "temperature",
      "capillaryGlucose",
      "painScore",
      "glasgowTotal",
    ]) {
      const fieldBlock = controls.slice(
        controls.indexOf(`name="${field}"`) - 200,
        controls.indexOf(`name="${field}"`) + 40,
      );
      expect(fieldBlock).not.toMatch(/\brequired\b/);
    }
  });

  it("a correcao nunca envia UPDATE: apenas action, referencia opaca e novos valores", () => {
    expect(controls).toMatch(/createVitalSignCorrectionAction/);
    expect(controls).toMatch(/correctsRecordRef/);
    expect(controls).not.toMatch(/method=["'`]?put/i);
  });

  it("mensagem explicita de que a correcao preserva o registro original", () => {
    expect(controls).toMatch(/registro original.*preservado/i);
  });
});

describe("Sprint 10 - PatientSidebar: Sinais vitais agora e item ATIVO", () => {
  const sidebar = readStrippedTs(PATIENT_SIDEBAR);

  it("'Sinais vitais' saiu de FUTURE_ITEMS e tem aba propria", () => {
    const futureBlock = sidebar.slice(
      sidebar.indexOf("FUTURE_ITEMS"),
      sidebar.indexOf("];", sidebar.indexOf("FUTURE_ITEMS")),
    );
    expect(futureBlock).not.toMatch(/Sinais vitais/);
    expect(sidebar).toMatch(/"sinais-vitais"/);
  });

  it("os modulos ainda futuros nesta sprint continuam 'Em breve', sem link funcional", () => {
    // Sprint 11 ativa "Resultados de exames" (item proprio, fora deste
    // teste); os demais permanecem "Em breve" nesta sprint.
    for (const label of ["Imagens", "Prescrição", "Pareceres", "Documentos"]) {
      expect(sidebar).toContain(label);
    }
  });
});

describe("Sprint 10 - pagina do paciente: integracao visual sem invencao de dado", () => {
  const page = readStrippedTs(PATIENT_DETAIL_PAGE);

  it("a aba de sinais vitais usa exclusivamente o resolver de sinais vitais", () => {
    expect(page).toMatch(/resolveEpisodeVitalSigns/);
    expect(page).toMatch(/resolveVitalSignTrends/);
  });

  it("valores ausentes mostram travessao, nunca zero inventado", () => {
    expect(page).toMatch(/"—"/);
  });

  it("o resumo clinico integra os ultimos sinais vitais sem duplicar a tabela em outro lugar", () => {
    expect(page).toMatch(/Últimos sinais vitais/);
    expect((page.match(/vital_sign_records|resolveEpisodeVitalSigns|resolveLatestVitalSigns/g) ?? []).length).toBeGreaterThan(0);
  });

  it("PAM estimada nunca e persistida: e calculada apenas para exibicao quando a PAM medida esta ausente", () => {
    expect(page).toMatch(/estimada/);
    expect(page).not.toMatch(/mean_arterial_pressure_mm_hg:\s*estimatedMap/);
  });

  it("nenhuma interpretacao clinica, alerta ou faixa de normalidade aparece na pagina", () => {
    for (const term of CLINICAL_INTERPRETATION_TERMS) {
      expect(page).not.toMatch(term);
    }
  });
});

describe("Sprint 10 - ClinicalTimeline: sinais vitais como nova fonte de projecao", () => {
  const timeline = readStrippedTs(TIMELINE);

  it("o tipo de evento ganha o kind 'vitals', sem criar nenhuma tabela de timeline", () => {
    expect(timeline).toMatch(/"vitals"/);
    expect(timeline).not.toMatch(/create table/i);
  });

  it("a pagina constroi o evento 'Sinais vitais registrados' a partir do historico real, um por registro", () => {
    const page = readStrippedTs(PATIENT_DETAIL_PAGE);
    expect(page).toMatch(/Sinais vitais registrados/);
    expect(page).toMatch(/buildVitalSignTimelineEvents/);
  });

  it("(hardening pre-merge) evento de correcao usa created_at (instante da correcao), nunca recorded_at, como occurredAt", () => {
    const page = readStrippedTs(PATIENT_DETAIL_PAGE);
    const buildFn = page.slice(
      page.indexOf("function buildVitalSignTimelineEvents"),
      page.indexOf("function renderVitalSignValues"),
    );
    // Ramo de correcao: occurredAt: record.createdAt
    expect(buildFn).toMatch(/correctsRecordRef !== null[\s\S]{0,600}occurredAt:\s*record\.createdAt/);
    // Ramo de afericao original: occurredAt: record.recordedAt
    expect(buildFn).toMatch(/occurredAt:\s*record\.recordedAt/);
  });
});

describe("Sprint 10 (hardening pre-merge) - historico visual distingue badge curto de texto explicativo", () => {
  const page = readStrippedTs(PATIENT_DETAIL_PAGE);

  it("badge CORRIGIDO e badge CORREÇÃO aparecem separados do texto explicativo completo", () => {
    expect(page).toMatch(/>Corrigido<\/StatusBadge>/);
    expect(page).toMatch(/>Correção<\/StatusBadge>/);
    expect(page).toMatch(/Este registro foi posteriormente corrigido\./);
    expect(page).toMatch(/Corrige aferição de/);
  });
});
