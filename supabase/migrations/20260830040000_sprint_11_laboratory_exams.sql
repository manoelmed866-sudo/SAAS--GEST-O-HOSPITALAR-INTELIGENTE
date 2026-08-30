-- Sprint 11 - Exames laboratoriais e resultados (nucleo)
--
-- Responsabilidade:
-- 1. Criar tres entidades distintas, cada uma um FATO proprio:
--    public.laboratory_orders (SOLICITACAO), public.laboratory_order_items
--    (ITENS solicitados) e public.laboratory_results (RESULTADO). Solicitacao
--    != coleta != resultado; resultado != interpretacao clinica.
-- 2. Semear as novas permissoes semanticas laboratory_exams.read/manage
--    (escopos organization e hospital), mapeadas aos papeis existentes
--    (organization_admin e hospital_admin gerenciam; auditor le; member nao
--    acessa; platform_admin sem bypass - mesmo mapeamento da Sprint 10).
-- 3. RLS fail-closed nas tres tabelas. laboratory_orders aceita SELECT/
--    INSERT/UPDATE (a UPDATE e restrita, por coluna, a status/collected_at/
--    collected_by - transicao operacional, nunca ao conteudo clinico).
--    laboratory_order_items e laboratory_results aceitam apenas SELECT/
--    INSERT - NENHUM UPDATE, NENHUM DELETE (resultado e append-only por
--    construcao, igual a vital_sign_records da Sprint 10).
-- 4. Estender public.get_effective_hospital_capabilities com dois novos
--    booleanos (can_read_laboratory_exams, can_manage_laboratory_exams),
--    preservando os dezenove ja existentes, SECURITY INVOKER e o contrato de
--    sempre uma linha (total: vinte e um).
--
-- Principio central:
-- SOLICITACAO != COLETA != RESULTADO; RESULTADO != INTERPRETACAO CLINICA;
-- RESULTADO PRELIMINAR != RESULTADO FINAL; RESULTADO CORRIGIDO != RESULTADO
-- APAGADO; VALOR INFORMADO PELO LABORATORIO != VALOR CALCULADO PELO SISTEMA.
-- Esta sprint registra, organiza e apresenta exames - NUNCA cria diagnostico,
-- conduta ou interpretacao clinica automatica. Nenhuma IA.
--
-- Limites (fronteira da Sprint 11):
-- - Apenas exames LABORATORIAIS. Imagens/PACS/laudos radiologicos/anatomia
--   patologica/prescricao/medicamentos/integracao LIS/HL7-FHIR/interpretacao
--   automatica/alerta clinico automatico ficam fora desta sprint.
-- - reference_range_text e source_flag sao SEMPRE dado informado pela
--   ORIGEM (laboratorio); o sistema NUNCA calcula faixa normal nem gera flag.
-- - Nenhuma alteracao de conteudo nas migrations 03-10.
-- - Nenhum SECURITY DEFINER novo; nenhuma leitura de auth.users; nenhum SQL
--   dinamico; nenhum dado real inserido.

-- === 1. Solicitacao (fato operacional, com status de fluxo) ===================

create table public.laboratory_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  patient_id uuid not null,
  episode_id uuid not null,
  status text not null default 'requested',
  requested_at timestamptz not null default now(),
  requested_by uuid references public.profiles(id) on delete set null default auth.uid(),
  collected_at timestamptz,
  collected_by uuid references public.profiles(id) on delete set null,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  constraint laboratory_orders_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FK COMPOSTA: o episodio referenciado precisa pertencer ao MESMO paciente
  -- e ao MESMO hospital declarados nesta linha.
  constraint laboratory_orders_episode_patient_hospital_fk
    foreign key (episode_id, patient_id, hospital_id)
    references public.care_episodes(id, patient_id, hospital_id)
    on delete restrict,
  -- Suporte as FKs compostas de laboratory_order_items e laboratory_results.
  constraint laboratory_orders_id_hospital_organization_unique
    unique (id, hospital_id, organization_id),
  constraint laboratory_orders_id_patient_episode_hospital_organization_unique
    unique (id, patient_id, episode_id, hospital_id, organization_id),
  constraint laboratory_orders_management_ref_unique unique (management_ref),
  constraint laboratory_orders_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint laboratory_orders_status_valid check (
    status in ('requested', 'collected', 'partially_resulted', 'resulted', 'cancelled')
  ),
  -- collected_at/collected_by so fazem sentido juntos (coleta e um EVENTO,
  -- nao um campo isolado).
  constraint laboratory_orders_collected_pair check (
    (collected_at is null) = (collected_by is null)
  )
);

create index laboratory_orders_hospital_idx on public.laboratory_orders(hospital_id);
create index laboratory_orders_episode_idx on public.laboratory_orders(episode_id, requested_at desc);
create index laboratory_orders_patient_idx on public.laboratory_orders(patient_id, requested_at desc);

-- === 2. Itens solicitados (um exame/componente por linha) =====================

create table public.laboratory_order_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  order_id uuid not null,
  local_code text,
  exam_name text not null,
  specimen_type text,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  -- FK COMPOSTA: o item so pode pertencer a uma solicitacao do MESMO
  -- hospital/organization declarados na linha do item.
  constraint laboratory_order_items_order_hospital_organization_fk
    foreign key (order_id, hospital_id, organization_id)
    references public.laboratory_orders(id, hospital_id, organization_id)
    on delete restrict,
  -- Suporte a FK composta de laboratory_results (garante que um resultado so
  -- referencia um item que de fato pertence a solicitacao declarada).
  constraint laboratory_order_items_id_order_hospital_organization_unique
    unique (id, order_id, hospital_id, organization_id),
  constraint laboratory_order_items_management_ref_unique unique (management_ref),
  constraint laboratory_order_items_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint laboratory_order_items_exam_name_not_blank check (btrim(exam_name) <> '')
);

create index laboratory_order_items_order_idx on public.laboratory_order_items(order_id);
create index laboratory_order_items_hospital_idx on public.laboratory_order_items(hospital_id);

-- === 3. Resultado (fato clinico seriado, append-only) ==========================

create table public.laboratory_results (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  patient_id uuid not null,
  episode_id uuid not null,
  order_id uuid not null,
  order_item_id uuid not null,
  result_type text not null,
  numeric_value numeric,
  text_value text,
  unit text,
  reference_range_text text,
  source_flag text,
  status text not null default 'preliminary',
  resulted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  reported_by uuid references public.profiles(id) on delete set null default auth.uid(),
  corrects_result_id uuid,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  constraint laboratory_results_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FK COMPOSTA: o resultado so pode apontar para uma solicitacao do MESMO
  -- paciente, episodio, hospital e organization declarados na linha.
  constraint laboratory_results_order_patient_episode_hospital_org_fk
    foreign key (order_id, patient_id, episode_id, hospital_id, organization_id)
    references public.laboratory_orders(id, patient_id, episode_id, hospital_id, organization_id)
    on delete restrict,
  -- FK COMPOSTA: o item referenciado precisa pertencer a MESMA solicitacao
  -- (order_id) e ao MESMO hospital/organization ja declarados na linha -
  -- torna impossivel, em nivel de banco, um resultado "vazar" para o item de
  -- outra solicitacao.
  constraint laboratory_results_item_order_hospital_org_fk
    foreign key (order_item_id, order_id, hospital_id, organization_id)
    references public.laboratory_order_items(id, order_id, hospital_id, organization_id)
    on delete restrict,
  -- Suporte a FK composta self-referencial de correcao (abaixo).
  constraint laboratory_results_id_item_patient_episode_hospital_org_unique
    unique (id, order_item_id, patient_id, episode_id, hospital_id, organization_id),
  -- FK COMPOSTA SELF-REFERENCIAL: uma correcao so pode apontar para um
  -- resultado que pertence ao MESMO item, paciente, episodio, hospital e
  -- organization declarados aqui - impossivel, em nivel de banco, uma
  -- correcao cruzar item, paciente, episodio, hospital ou organizacao.
  constraint laboratory_results_corrects_result_item_patient_episode_hospital_org_fk
    foreign key (corrects_result_id, order_item_id, patient_id, episode_id, hospital_id, organization_id)
    references public.laboratory_results(id, order_item_id, patient_id, episode_id, hospital_id, organization_id)
    on delete restrict,
  constraint laboratory_results_corrects_result_not_self check (
    corrects_result_id is null or corrects_result_id <> id
  ),
  constraint laboratory_results_management_ref_unique unique (management_ref),
  constraint laboratory_results_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint laboratory_results_result_type_valid check (result_type in ('numeric', 'text')),
  constraint laboratory_results_status_valid check (status in ('preliminary', 'final')),
  -- numeric XOR text: nunca ambos, nunca nenhum.
  constraint laboratory_results_numeric_xor_text check (
    (result_type = 'numeric' and numeric_value is not null and text_value is null)
    or (result_type = 'text' and text_value is not null and numeric_value is null)
  )
);

create index laboratory_results_order_idx on public.laboratory_results(order_id);
create index laboratory_results_order_item_idx on public.laboratory_results(order_item_id, resulted_at desc);
create index laboratory_results_episode_idx on public.laboratory_results(episode_id, resulted_at desc);
create index laboratory_results_patient_idx on public.laboratory_results(patient_id, resulted_at desc);
create index laboratory_results_corrects_result_idx
  on public.laboratory_results(corrects_result_id)
  where corrects_result_id is not null;

-- === 4. Permissoes semanticas e mapeamentos ====================================

insert into public.permissions (scope, code, description)
values
  ('organization', 'laboratory_exams.read', 'Visualizar exames laboratoriais e resultados nos hospitals da propria organization.'),
  ('organization', 'laboratory_exams.manage', 'Solicitar exames laboratoriais e registrar coleta/resultados nos hospitals da propria organization.'),
  ('hospital', 'laboratory_exams.read', 'Visualizar exames laboratoriais e resultados no proprio hospital.'),
  ('hospital', 'laboratory_exams.manage', 'Solicitar exames laboratoriais e registrar coleta/resultados no proprio hospital.');

insert into public.role_permissions (role_id, permission_id, scope)
select r.id, p.id, mapping.scope
from (
  values
    ('organization', 'organization_admin', 'laboratory_exams.read'),
    ('organization', 'organization_admin', 'laboratory_exams.manage'),
    ('organization', 'auditor', 'laboratory_exams.read'),
    ('hospital', 'hospital_admin', 'laboratory_exams.read'),
    ('hospital', 'hospital_admin', 'laboratory_exams.manage'),
    ('hospital', 'auditor', 'laboratory_exams.read')
) as mapping(scope, role_code, permission_code)
join public.roles r
  on r.scope = mapping.scope
  and r.code = mapping.role_code
join public.permissions p
  on p.scope = mapping.scope
  and p.code = mapping.permission_code;

-- === 5. RLS, grants minimos e policies fail-closed =============================

alter table public.laboratory_orders enable row level security;
alter table public.laboratory_order_items enable row level security;
alter table public.laboratory_results enable row level security;

revoke all on table public.laboratory_orders from public, anon, authenticated;
revoke all on table public.laboratory_order_items from public, anon, authenticated;
revoke all on table public.laboratory_results from public, anon, authenticated;

-- laboratory_orders: SELECT/INSERT completos + UPDATE restrito a status de
-- fluxo operacional (nunca ao conteudo clinico, nunca a id/management_ref/
-- organization_id/hospital_id/patient_id/episode_id/requested_by).
grant select on table public.laboratory_orders to authenticated;
grant insert (
  organization_id, hospital_id, patient_id, episode_id, status
) on table public.laboratory_orders to authenticated;
grant update (
  status, collected_at, collected_by
) on table public.laboratory_orders to authenticated;

create policy laboratory_orders_select_allowed
on public.laboratory_orders
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.read')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.read')
);

create policy laboratory_orders_insert_manage
on public.laboratory_orders
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

create policy laboratory_orders_update_manage
on public.laboratory_orders
for update
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.manage')
)
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.manage')
);

-- laboratory_order_items: SELECT/INSERT apenas. NENHUM UPDATE, NENHUM
-- DELETE - os itens de uma solicitacao sao definidos na criacao.
grant select on table public.laboratory_order_items to authenticated;
grant insert (
  organization_id, hospital_id, order_id, local_code, exam_name, specimen_type
) on table public.laboratory_order_items to authenticated;

create policy laboratory_order_items_select_allowed
on public.laboratory_order_items
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.read')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.read')
);

create policy laboratory_order_items_insert_manage
on public.laboratory_order_items
for insert
to authenticated
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.manage')
);

-- laboratory_results: SELECT/INSERT apenas. NENHUM UPDATE, NENHUM DELETE -
-- append-only por construcao, ja no nivel de grant (a migration de
-- hardening reforca a imutabilidade estruturalmente via trigger). id,
-- management_ref e reported_by nunca recebem grant de INSERT.
grant select on table public.laboratory_results to authenticated;
grant insert (
  organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id,
  result_type, numeric_value, text_value, unit, reference_range_text,
  source_flag, status, resulted_at, corrects_result_id
) on table public.laboratory_results to authenticated;

create policy laboratory_results_select_allowed
on public.laboratory_results
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.read')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.read')
);

create policy laboratory_results_insert_manage
on public.laboratory_results
for insert
to authenticated
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.manage')
);

-- === 6. Capacidades efetivas estendidas =========================================
-- A alteracao do tipo de retorno exige drop + recreate; a semantica dos
-- dezenove booleanos ja existentes permanece identica. Os dois novos
-- booleanos derivam exclusivamente de laboratory_exams.* nos escopos
-- organization e hospital.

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
  can_manage_vital_signs boolean,
  can_read_laboratory_exams boolean,
  can_manage_laboratory_exams boolean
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
    ), false) as can_manage_vital_signs,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'laboratory_exams.read'
    ), false) as can_read_laboratory_exams,
    coalesce(bool_or(
      scope in ('organization', 'hospital') and code = 'laboratory_exams.manage'
    ), false) as can_manage_laboratory_exams
  from effective;
$$;

revoke execute on function public.get_effective_hospital_capabilities(uuid) from public;
revoke execute on function public.get_effective_hospital_capabilities(uuid) from anon;
grant execute on function public.get_effective_hospital_capabilities(uuid) to authenticated;
