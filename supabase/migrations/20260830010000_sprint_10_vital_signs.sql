-- Sprint 10 - Sinais vitais e monitorizacao clinica (nucleo)
--
-- Responsabilidade:
-- 1. Criar public.vital_sign_records: registro clinico estruturado e SERIADO
--    de um episodio assistencial. Cada linha e um FATO CLINICO ja ocorrido,
--    nunca um estado mutavel: APPEND-ONLY, sem UPDATE, sem DELETE. Uma
--    afericao registrada incorretamente NAO e editada; uma NOVA linha e
--    criada apontando para a original via corrects_record_id, que permanece
--    integralmente preservada.
-- 2. Semear as novas permissoes semanticas vital_signs.read/manage (escopos
--    organization e hospital) e mapea-las aos papeis existentes
--    (organization_admin e hospital_admin gerenciam; auditor le; member nao
--    acessa; platform_admin sem bypass; nenhum papel clinico proprio como
--    physician/nurse ainda existe - fronteira explicita desta sprint).
-- 3. RLS fail-closed: SELECT por vital_signs.read, INSERT por
--    vital_signs.manage; NENHUM UPDATE, NENHUM DELETE (nem grant, nem
--    policy); nenhuma policy para anon; nenhum bypass de platform_admin.
-- 4. Estender public.get_effective_hospital_capabilities com dois novos
--    booleanos (can_read_vital_signs, can_manage_vital_signs), preservando
--    os dezessete ja existentes, SECURITY INVOKER e o contrato de sempre uma
--    linha.
--
-- Principio central (preservado em todo o schema):
-- paciente != episodio != evolucao != sinal vital; sinal vital != interpretacao
-- clinica; registro != alerta. Esta sprint registra e apresenta dados, NUNCA
-- interpreta, diagnostica ou decide. Nenhuma IA, nenhum limite de normalidade
-- clinica, nenhum alerta.
--
-- recorded_at != created_at: recorded_at e o instante CLINICO da afericao
-- (pode ser lancado retrospectivamente, dentro de limites), informado pelo
-- usuario; created_at e o instante de GRAVACAO no sistema, sempre now().
--
-- Limites (fronteira da Sprint 10):
-- - Nenhuma alteracao em hospital_patients, care_episodes, clinical_notes,
--   clinical_note_addenda, bed_occupancies alem de leitura sob RLS existente.
-- - Nenhuma alteracao de conteudo nas migrations 03-09.
-- - Os limites numericos dos campos (secao 5) sao validacoes TECNICAS de
--   plausibilidade de digitacao, NAO limites de normalidade clinica; nenhum
--   alerta ou interpretacao e disparado por eles.
-- - PAM estimada ((PAS + 2*PAD)/3), quando exibida na UI, NUNCA e persistida
--   como valor medido: mean_arterial_pressure_mm_hg so recebe valor quando
--   uma PAM foi de fato informada como medida.
-- - Nenhum RBAC clinico proprio (physician/nurse/resident) nesta sprint.
-- - Nenhum SECURITY DEFINER novo; nenhuma leitura de auth.users; nenhum SQL
--   dinamico; nenhum dado real inserido.

-- === 1. Sinal vital (fato clinico seriado, append-only) =======================

create table public.vital_sign_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  patient_id uuid not null,
  episode_id uuid not null,
  recorded_at timestamptz not null,
  systolic_bp_mm_hg integer,
  diastolic_bp_mm_hg integer,
  mean_arterial_pressure_mm_hg integer,
  heart_rate_bpm integer,
  respiratory_rate_rpm integer,
  oxygen_saturation_percent numeric,
  temperature_celsius numeric,
  capillary_glucose_mg_dl integer,
  pain_score integer,
  glasgow_total integer,
  corrects_record_id uuid,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  recorded_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint vital_sign_records_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FK COMPOSTA: o episodio referenciado precisa pertencer ao MESMO paciente
  -- e ao MESMO hospital declarados nesta linha.
  constraint vital_sign_records_episode_patient_hospital_fk
    foreign key (episode_id, patient_id, hospital_id)
    references public.care_episodes(id, patient_id, hospital_id)
    on delete restrict,
  -- Suporte a FK composta self-referencial de correcao (abaixo).
  constraint vital_sign_records_id_patient_episode_hospital_unique
    unique (id, patient_id, episode_id, hospital_id),
  -- FK COMPOSTA SELF-REFERENCIAL: uma correcao so pode apontar para um
  -- registro que realmente pertence ao MESMO paciente, episodio e hospital
  -- declarados aqui. Torna impossivel, em nivel de banco, uma correcao
  -- "vazar" para outro paciente/episodio/hospital.
  constraint vital_sign_records_corrects_record_patient_episode_hospital_fk
    foreign key (corrects_record_id, patient_id, episode_id, hospital_id)
    references public.vital_sign_records(id, patient_id, episode_id, hospital_id)
    on delete restrict,
  constraint vital_sign_records_corrects_record_not_self check (
    corrects_record_id is null or corrects_record_id <> id
  ),
  constraint vital_sign_records_management_ref_unique unique (management_ref),
  constraint vital_sign_records_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  -- Faixas de plausibilidade TECNICA (nao clinica) de cada parametro.
  constraint vital_sign_records_systolic_range check (
    systolic_bp_mm_hg is null or (systolic_bp_mm_hg >= 20 and systolic_bp_mm_hg <= 300)
  ),
  constraint vital_sign_records_diastolic_range check (
    diastolic_bp_mm_hg is null or (diastolic_bp_mm_hg >= 10 and diastolic_bp_mm_hg <= 200)
  ),
  constraint vital_sign_records_systolic_ge_diastolic check (
    systolic_bp_mm_hg is null or diastolic_bp_mm_hg is null
    or systolic_bp_mm_hg >= diastolic_bp_mm_hg
  ),
  constraint vital_sign_records_map_range check (
    mean_arterial_pressure_mm_hg is null
    or (mean_arterial_pressure_mm_hg >= 20 and mean_arterial_pressure_mm_hg <= 250)
  ),
  constraint vital_sign_records_heart_rate_range check (
    heart_rate_bpm is null or (heart_rate_bpm >= 10 and heart_rate_bpm <= 300)
  ),
  constraint vital_sign_records_respiratory_rate_range check (
    respiratory_rate_rpm is null or (respiratory_rate_rpm >= 1 and respiratory_rate_rpm <= 100)
  ),
  constraint vital_sign_records_oxygen_saturation_range check (
    oxygen_saturation_percent is null
    or (oxygen_saturation_percent >= 0 and oxygen_saturation_percent <= 100)
  ),
  constraint vital_sign_records_temperature_range check (
    temperature_celsius is null or (temperature_celsius >= 25 and temperature_celsius <= 45)
  ),
  constraint vital_sign_records_glucose_range check (
    capillary_glucose_mg_dl is null
    or (capillary_glucose_mg_dl >= 10 and capillary_glucose_mg_dl <= 1500)
  ),
  constraint vital_sign_records_pain_score_range check (
    pain_score is null or (pain_score >= 0 and pain_score <= 10)
  ),
  constraint vital_sign_records_glasgow_range check (
    glasgow_total is null or (glasgow_total >= 3 and glasgow_total <= 15)
  ),
  -- Registro parcial e permitido; registro completamente vazio nao.
  constraint vital_sign_records_at_least_one_parameter check (
    systolic_bp_mm_hg is not null
    or diastolic_bp_mm_hg is not null
    or mean_arterial_pressure_mm_hg is not null
    or heart_rate_bpm is not null
    or respiratory_rate_rpm is not null
    or oxygen_saturation_percent is not null
    or temperature_celsius is not null
    or capillary_glucose_mg_dl is not null
    or pain_score is not null
    or glasgow_total is not null
  )
);

create index vital_sign_records_hospital_idx on public.vital_sign_records(hospital_id);
create index vital_sign_records_episode_idx on public.vital_sign_records(episode_id, recorded_at desc);
create index vital_sign_records_patient_idx on public.vital_sign_records(patient_id, recorded_at desc);
create index vital_sign_records_recorded_by_idx on public.vital_sign_records(recorded_by);
create index vital_sign_records_corrects_record_idx
  on public.vital_sign_records(corrects_record_id)
  where corrects_record_id is not null;

-- === 2. Permissoes semanticas e mapeamentos ===================================

insert into public.permissions (scope, code, description)
values
  ('organization', 'vital_signs.read', 'Visualizar sinais vitais registrados nos hospitals da propria organization.'),
  ('organization', 'vital_signs.manage', 'Registrar sinais vitais e correcoes nos hospitals da propria organization.'),
  ('hospital', 'vital_signs.read', 'Visualizar sinais vitais registrados no proprio hospital.'),
  ('hospital', 'vital_signs.manage', 'Registrar sinais vitais e correcoes no proprio hospital.');

insert into public.role_permissions (role_id, permission_id, scope)
select r.id, p.id, mapping.scope
from (
  values
    ('organization', 'organization_admin', 'vital_signs.read'),
    ('organization', 'organization_admin', 'vital_signs.manage'),
    ('organization', 'auditor', 'vital_signs.read'),
    ('hospital', 'hospital_admin', 'vital_signs.read'),
    ('hospital', 'hospital_admin', 'vital_signs.manage'),
    ('hospital', 'auditor', 'vital_signs.read')
) as mapping(scope, role_code, permission_code)
join public.roles r
  on r.scope = mapping.scope
  and r.code = mapping.role_code
join public.permissions p
  on p.scope = mapping.scope
  and p.code = mapping.permission_code;

-- === 3. RLS, grants minimos e policies fail-closed ============================

alter table public.vital_sign_records enable row level security;

revoke all on table public.vital_sign_records from public, anon, authenticated;

-- Apenas SELECT e INSERT. NENHUM UPDATE, NENHUM DELETE: append-only por
-- construcao, ja no nivel de grant (a migration de hardening reforca a
-- imutabilidade estruturalmente via trigger, mesmo para eventuais papeis com
-- privilegio elevado). recorded_by nunca recebe grant de INSERT: e sempre o
-- default auth.uid().
grant select on table public.vital_sign_records to authenticated;
grant insert (
  organization_id, hospital_id, patient_id, episode_id, recorded_at,
  systolic_bp_mm_hg, diastolic_bp_mm_hg, mean_arterial_pressure_mm_hg,
  heart_rate_bpm, respiratory_rate_rpm, oxygen_saturation_percent,
  temperature_celsius, capillary_glucose_mg_dl, pain_score, glasgow_total,
  corrects_record_id
) on table public.vital_sign_records to authenticated;

create policy vital_sign_records_select_allowed
on public.vital_sign_records
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'vital_signs.read')
  or app_private.current_user_has_organization_permission(organization_id, 'vital_signs.read')
);

create policy vital_sign_records_insert_manage
on public.vital_sign_records
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'vital_signs.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'vital_signs.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

-- === 4. Capacidades efetivas estendidas =======================================
-- A alteracao do tipo de retorno exige drop + recreate; a semantica dos
-- dezessete booleanos ja existentes (Sprints 04A/05/06/07/08) permanece
-- identica. Os dois novos booleanos derivam exclusivamente de vital_signs.*
-- nos escopos organization e hospital.

drop function public.get_effective_hospital_capabilities(uuid);

create or replace function public.get_effective_hospital_capabilities(
  target_hospital_id uuid
)
returns table (
  can_read_hospital boolean,
  can_read_memberships boolean,
  can_manage_memberships boolean,
  can_read_audit boolean,
  can_switch_context boolean,
  can_read_structure boolean,
  can_manage_structure boolean,
  can_read_referral_network boolean,
  can_manage_referral_network boolean,
  can_read_patients boolean,
  can_manage_patients boolean,
  can_read_care_episodes boolean,
  can_manage_care_episodes boolean,
  can_read_clinical_notes boolean,
  can_manage_clinical_notes boolean,
  can_read_bed_occupancy boolean,
  can_manage_bed_occupancy boolean,
  can_read_vital_signs boolean,
  can_manage_vital_signs boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with
  target as (
    select h.id as hospital_id, h.organization_id
    from public.hospitals h
    where h.id = target_hospital_id
      and h.status = 'active'
  ),
  platform_perms as (
    select perm.code
    from target t
    join public.organizations o
      on o.id = t.organization_id
     and o.status = 'active'
    join public.platform_role_assignments pra
      on pra.user_id = auth.uid()
     and pra.status = 'active'
     and pra.revoked_at is null
    join public.roles r
      on r.id = pra.role_id
     and r.scope = pra.role_scope
     and r.scope = 'platform'
    join public.role_permissions rp
      on rp.role_id = r.id
     and rp.scope = r.scope
    join public.permissions perm
      on perm.id = rp.permission_id
     and perm.scope = rp.scope
  ),
  organization_perms as (
    select perm.code
    from target t
    join public.organizations o
      on o.id = t.organization_id
     and o.status = 'active'
    join public.organization_memberships om
      on om.organization_id = o.id
     and om.user_id = auth.uid()
     and om.status = 'active'
    join public.organization_membership_roles omr
      on omr.organization_membership_id = om.id
     and omr.status = 'active'
     and omr.revoked_at is null
    join public.roles r
      on r.id = omr.role_id
     and r.scope = omr.role_scope
     and r.scope = 'organization'
    join public.role_permissions rp
      on rp.role_id = r.id
     and rp.scope = r.scope
    join public.permissions perm
      on perm.id = rp.permission_id
     and perm.scope = rp.scope
  ),
  hospital_perms as (
    select perm.code
    from target t
    join public.hospital_memberships hm
      on hm.hospital_id = t.hospital_id
     and hm.organization_id = t.organization_id
     and hm.status = 'active'
    join public.organization_memberships om
      on om.id = hm.organization_membership_id
     and om.user_id = auth.uid()
     and om.status = 'active'
    join public.hospital_membership_roles hmr
      on hmr.hospital_membership_id = hm.id
     and hmr.status = 'active'
     and hmr.revoked_at is null
    join public.roles r
      on r.id = hmr.role_id
     and r.scope = hmr.role_scope
     and r.scope = 'hospital'
    join public.role_permissions rp
      on rp.role_id = r.id
     and rp.scope = r.scope
    join public.permissions perm
      on perm.id = rp.permission_id
     and perm.scope = rp.scope
  ),
  effective as (
    select 'platform'::text as scope, code from platform_perms
    union all
    select 'organization'::text as scope, code from organization_perms
    union all
    select 'hospital'::text as scope, code from hospital_perms
  )
  select
    coalesce(bool_or(
      (scope in ('platform', 'organization') and code = 'hospitals.read')
      or (scope = 'hospital' and code = 'hospital.read')
    ), false) as can_read_hospital,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'hospital_memberships.read'
    ), false) as can_read_memberships,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'hospital_memberships.manage'
    ), false) as can_manage_memberships,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'audit.read'
    ), false) as can_read_audit,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'context.switch'
    ), false) as can_switch_context,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'hospital_structure.read'
    ), false) as can_read_structure,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'hospital_structure.manage'
    ), false) as can_manage_structure,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'referral_network.read'
    ), false) as can_read_referral_network,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'referral_network.manage'
    ), false) as can_manage_referral_network,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'patients.read'
    ), false) as can_read_patients,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'patients.manage'
    ), false) as can_manage_patients,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'care_episodes.read'
    ), false) as can_read_care_episodes,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'care_episodes.manage'
    ), false) as can_manage_care_episodes,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'clinical_notes.read'
    ), false) as can_read_clinical_notes,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'clinical_notes.manage'
    ), false) as can_manage_clinical_notes,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'bed_occupancy.read'
    ), false) as can_read_bed_occupancy,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'bed_occupancy.manage'
    ), false) as can_manage_bed_occupancy,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'vital_signs.read'
    ), false) as can_read_vital_signs,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'vital_signs.manage'
    ), false) as can_manage_vital_signs
  from effective;
$$;

revoke execute on function public.get_effective_hospital_capabilities(uuid) from public;
revoke execute on function public.get_effective_hospital_capabilities(uuid) from anon;
grant execute on function public.get_effective_hospital_capabilities(uuid) to authenticated;
