-- Sprint 08 - Ocupacao, localizacao e movimentacao assistencial (nucleo)
--
-- Responsabilidade:
-- 1. Criar public.bed_occupancies: liga um episodio assistencial (Sprint 07)
--    a um leito estrutural (Sprint 05) por um intervalo de tempo. Cada linha
--    e um FATO OPERACIONAL, nunca um estado mutavel livremente: uma ocupacao
--    so pode ser aberta (started_at) e encerrada (ended_at) uma unica vez.
-- 2. Semear as novas permissoes semanticas bed_occupancy.read/manage
--    (escopos organization e hospital) e mapea-las aos papeis existentes
--    (organization_admin e hospital_admin gerenciam; auditor le; member nao
--    acessa; platform_admin sem bypass; nenhum papel clinico novo).
-- 3. RLS fail-closed: SELECT por bed_occupancy.read, INSERT/UPDATE por
--    bed_occupancy.manage; NENHUM DELETE; nenhuma policy para anon; nenhum
--    bypass de platform_admin.
-- 4. Estender public.get_effective_hospital_capabilities com dois novos
--    booleanos (can_read_bed_occupancy, can_manage_bed_occupancy),
--    preservando os quinze ja existentes, SECURITY INVOKER e o contrato de
--    sempre uma linha.
--
-- Principio central (preservado em todo o schema):
-- leito cadastrado != leito ocupado; episodio != ocupacao; movimentacao !=
-- evolucao clinica. hospital_beds.status continua significando exclusivamente
-- active/inactive (existencia estrutural do leito); "LIVRE"/"OCUPADO" e
-- SEMPRE derivado da ausencia/presenca de uma linha ativa (ended_at is null)
-- em bed_occupancies, nunca uma coluna de status no leito.
--
-- Limites (fronteira da Sprint 08):
-- - Nenhuma alteracao em hospital_patients, care_episodes, clinical_notes,
--   clinical_note_addenda (Sprint 07) alem de leitura sob RLS existente.
-- - Nenhuma alteracao de conteudo nas migrations 03-07. A unica mudanca em
--   tabela pre-existente e ADITIVA: uma constraint unique nova em
--   hospital_beds (id, hospital_id), necessaria para a FK composta desta
--   sprint, no mesmo padrao ja usado por hospital_units/hospital_sectors
--   desde a Sprint 05.
-- - Episodio pode existir sem leito: nenhuma ocupacao e obrigatoria.
-- - Nenhum SECURITY DEFINER novo; nenhuma leitura de auth.users; nenhum SQL
--   dinamico; nenhum dado real inserido.

-- === 0. Suporte a FK composta: unicidade (id, hospital_id) em hospital_beds =
-- hospital_units e hospital_sectors ja possuem esta constraint desde a
-- Sprint 05; hospital_beds nao precisava ate agora. Adicao aditiva, sem
-- alterar a migration original.

alter table public.hospital_beds
  add constraint hospital_beds_id_hospital_unique unique (id, hospital_id);

-- === 1. Ocupacao de leito (fato operacional do episodio) ======================

create table public.bed_occupancies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  episode_id uuid not null,
  bed_id uuid not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  assigned_by uuid references public.profiles(id) on delete set null default auth.uid(),
  ended_by uuid references public.profiles(id) on delete set null,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bed_occupancies_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FK COMPOSTA: o episodio referenciado precisa pertencer ao MESMO hospital
  -- declarado nesta linha.
  constraint bed_occupancies_episode_hospital_fk
    foreign key (episode_id, hospital_id)
    references public.care_episodes(id, hospital_id)
    on delete restrict,
  -- FK COMPOSTA: o leito referenciado precisa pertencer ao MESMO hospital
  -- declarado nesta linha. Combinada com a FK acima, torna impossivel, em
  -- nivel de banco, vincular episodio de um hospital a leito de outro.
  constraint bed_occupancies_bed_hospital_fk
    foreign key (bed_id, hospital_id)
    references public.hospital_beds(id, hospital_id)
    on delete restrict,
  constraint bed_occupancies_management_ref_unique unique (management_ref),
  constraint bed_occupancies_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint bed_occupancies_ended_at_after_started_check check (
    ended_at is null or ended_at >= started_at
  ),
  -- ended_by e definido exclusivamente por trigger (hardening); este check
  -- apenas garante a coerencia final da linha com a presenca de ended_at.
  constraint bed_occupancies_closure_consistency_check check (
    (ended_at is null and ended_by is null)
    or (ended_at is not null and ended_by is not null)
  )
);

-- Um leito nao pode possuir duas ocupacoes ATIVAS simultaneas (invariante D).
-- Indice unico parcial: qualquer numero de ocupacoes encerradas coexiste,
-- mas no maximo uma linha por leito pode ter ended_at nulo.
create unique index bed_occupancies_bed_active_unique
  on public.bed_occupancies (bed_id)
  where ended_at is null;

-- Um episodio nao pode ocupar dois leitos simultaneamente (invariante E).
-- Mesma tecnica: no maximo uma linha por episodio pode ter ended_at nulo.
-- Isto tambem e o que torna a transferencia atomica: enquanto a ocupacao de
-- origem nao for encerrada, a insercao da nova ocupacao do MESMO episodio
-- viola este indice.
create unique index bed_occupancies_episode_active_unique
  on public.bed_occupancies (episode_id)
  where ended_at is null;

create trigger bed_occupancies_set_updated_at
before update on public.bed_occupancies
for each row execute function app_private.set_updated_at();

create index bed_occupancies_hospital_active_idx
  on public.bed_occupancies(hospital_id)
  where ended_at is null;
create index bed_occupancies_episode_idx
  on public.bed_occupancies(episode_id, started_at desc);
create index bed_occupancies_bed_idx
  on public.bed_occupancies(bed_id, started_at desc);
create index bed_occupancies_assigned_by_idx on public.bed_occupancies(assigned_by);

-- === 2. Permissoes semanticas e mapeamentos ===================================

insert into public.permissions (scope, code, description)
values
  ('organization', 'bed_occupancy.read', 'Visualizar ocupacao e movimentacao de leitos dos hospitals da propria organization.'),
  ('organization', 'bed_occupancy.manage', 'Atribuir, transferir e liberar leitos nos hospitals da propria organization.'),
  ('hospital', 'bed_occupancy.read', 'Visualizar ocupacao e movimentacao de leitos do proprio hospital.'),
  ('hospital', 'bed_occupancy.manage', 'Atribuir, transferir e liberar leitos no proprio hospital.');

insert into public.role_permissions (role_id, permission_id, scope)
select r.id, p.id, mapping.scope
from (
  values
    ('organization', 'organization_admin', 'bed_occupancy.read'),
    ('organization', 'organization_admin', 'bed_occupancy.manage'),
    ('organization', 'auditor', 'bed_occupancy.read'),
    ('hospital', 'hospital_admin', 'bed_occupancy.read'),
    ('hospital', 'hospital_admin', 'bed_occupancy.manage'),
    ('hospital', 'auditor', 'bed_occupancy.read')
) as mapping(scope, role_code, permission_code)
join public.roles r
  on r.scope = mapping.scope
  and r.code = mapping.role_code
join public.permissions p
  on p.scope = mapping.scope
  and p.code = mapping.permission_code;

-- === 3. RLS, grants minimos e policies fail-closed ============================

alter table public.bed_occupancies enable row level security;

revoke all on table public.bed_occupancies from public, anon, authenticated;

-- INSERT: apenas os campos de vinculo (organization/hospital/episode/bed).
-- assigned_by tem default auth.uid() e nao esta na lista de INSERT do
-- cliente (o default se aplica de qualquer forma quando a coluna e omitida).
-- UPDATE: restrito a ended_at. ended_by nunca recebe grant: e exclusivamente
-- trigger-managed (mesmo padrao de closed_at/closed_by e finalized_at/
-- finalized_by da Sprint 07).
grant select on table public.bed_occupancies to authenticated;
grant insert (organization_id, hospital_id, episode_id, bed_id) on table public.bed_occupancies to authenticated;
grant update (ended_at) on table public.bed_occupancies to authenticated;

create policy bed_occupancies_select_allowed
on public.bed_occupancies
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'bed_occupancy.read')
  or app_private.current_user_has_organization_permission(organization_id, 'bed_occupancy.read')
);

create policy bed_occupancies_insert_manage
on public.bed_occupancies
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'bed_occupancy.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'bed_occupancy.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

create policy bed_occupancies_update_manage
on public.bed_occupancies
for update
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'bed_occupancy.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'bed_occupancy.manage')
)
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'bed_occupancy.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'bed_occupancy.manage')
);

-- === 4. Capacidades efetivas estendidas =======================================
-- A alteracao do tipo de retorno exige drop + recreate; a semantica dos
-- quinze booleanos ja existentes (Sprints 04A/05/06/07) permanece identica.
-- Os dois novos booleanos derivam exclusivamente de bed_occupancy.* nos
-- escopos organization e hospital.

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
  can_manage_bed_occupancy boolean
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
    ), false) as can_manage_bed_occupancy
  from effective;
$$;

revoke execute on function public.get_effective_hospital_capabilities(uuid) from public;
revoke execute on function public.get_effective_hospital_capabilities(uuid) from anon;
grant execute on function public.get_effective_hospital_capabilities(uuid) to authenticated;
