-- Sprint 06 - Rede de referencia e comunicacao institucional
--
-- Responsabilidade:
-- 1. Criar as tres tabelas de rede de referencia do hospital:
--    external_facilities (unidades de referencia / relacionamentos externos),
--    communication_channels (canais de comunicacao configuraveis por hospital)
--    e referral_pathways (fluxos configurados de encaminhamento, transferencia
--    e retorno). Toda linha pertence a exatamente um hospital e a organizacao
--    proprietaria, com FKs compostas que impedem misturar tenants.
-- 2. Semear as novas permissoes semanticas referral_network.read e
--    referral_network.manage (escopos organization e hospital) e mapea-las aos
--    papeis existentes (organization_admin e hospital_admin gerenciam;
--    auditores leem; member nao acessa a administracao da rede).
-- 3. RLS fail-closed nas tres tabelas: SELECT por referral_network.read,
--    INSERT/UPDATE por referral_network.manage; nenhum DELETE concedido
--    (desativacao logica por status); nenhuma policy para anon; nenhum bypass
--    de platform_admin.
-- 4. Invariantes no banco: fluxo aponta para unidade externa do MESMO hospital
--    (FK composta) e canal do MESMO hospital (FK composta); trigger impede
--    criar fluxo sob unidade externa ou canal inativo; um mesmo par
--    (unidade externa, direcao, tipo de fluxo) nao se repete por hospital.
-- 5. Estender public.get_effective_hospital_capabilities com dois novos
--    booleanos semanticos (can_read_referral_network,
--    can_manage_referral_network), preservando SECURITY INVOKER e o contrato de
--    sempre uma linha.
--
-- Limites (fronteira da Sprint 06):
-- - Nenhuma tabela clinica e nenhum vinculo com paciente ou episodio: esta
--   sprint CONFIGURA a rede institucional; encaminhar, transferir ou dar
--   retorno a um paciente real pertence as sprints assistenciais (07+).
-- - Fluxo CONFIGURADO nao significa fluxo EXECUTADO; canal CONFIGURADO nao
--   significa comunicacao REALIZADA. O registro de comunicacoes relevantes
--   (remetente, destinatario, situacao, confirmacao) depende de evento
--   assistencial e pertence a sprints futuras.
-- - Nenhum historico longitudinal do paciente (reservado a Sprint 13).
-- - Nenhuma alteracao nas tabelas, policies, grants ou RPCs das Sprints 03/04
--   e nas tabelas de estrutura da Sprint 05 (reutilizadas, nunca duplicadas).
-- - Nenhum SECURITY DEFINER novo; nenhuma leitura de auth.users; nenhum dado
--   real inserido.

-- === 1. Tabelas da rede de referencia =========================================

-- Unidades de referencia / relacionamentos externos: estabelecimentos com os
-- quais o hospital mantem relacao institucional. Sao cadastro do hospital, nao
-- tenants da plataforma: nunca concedem acesso nem possuem usuarios.
create table public.external_facilities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  code text not null,
  display_name text not null,
  facility_kind text not null,
  locality text,
  status text not null default 'active',
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint external_facilities_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  constraint external_facilities_hospital_code_unique unique (hospital_id, code),
  constraint external_facilities_id_hospital_unique unique (id, hospital_id),
  constraint external_facilities_management_ref_unique unique (management_ref),
  constraint external_facilities_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint external_facilities_code_format check (code = lower(code) and code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint external_facilities_code_length check (length(code) <= 60),
  constraint external_facilities_display_name_not_blank check (length(btrim(display_name)) > 0),
  constraint external_facilities_display_name_length check (length(display_name) <= 120),
  constraint external_facilities_locality_length check (locality is null or length(locality) <= 120),
  constraint external_facilities_locality_not_blank check (locality is null or length(btrim(locality)) > 0),
  -- Tipologia institucional configuravel dentro de um conjunto fechado e amplo,
  -- com 'other' como escape: o sistema nao se limita a um unico tipo de
  -- estabelecimento. Nenhuma tipologia clinica.
  constraint external_facilities_kind_check check (
    facility_kind in (
      'hospital',
      'emergency_unit',
      'primary_care',
      'specialty_clinic',
      'diagnostic_service',
      'regulation_center',
      'transport_service',
      'other'
    )
  ),
  constraint external_facilities_status_check check (status in ('active', 'inactive'))
);

-- Canais de comunicacao institucional configurados pelo hospital. O meio e
-- configuravel e nao se limita a um unico canal (BUSINESS_RULES).
create table public.communication_channels (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  code text not null,
  display_name text not null,
  medium text not null,
  description text,
  status text not null default 'active',
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint communication_channels_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  constraint communication_channels_hospital_code_unique unique (hospital_id, code),
  constraint communication_channels_id_hospital_unique unique (id, hospital_id),
  constraint communication_channels_management_ref_unique unique (management_ref),
  constraint communication_channels_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint communication_channels_code_format check (code = lower(code) and code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint communication_channels_code_length check (length(code) <= 60),
  constraint communication_channels_display_name_not_blank check (length(btrim(display_name)) > 0),
  constraint communication_channels_display_name_length check (length(display_name) <= 120),
  constraint communication_channels_description_length check (description is null or length(description) <= 500),
  -- Meio institucional do canal. Nenhum endereco, telefone, credencial ou
  -- destinatario real e armazenado nesta sprint: apenas o meio configurado.
  constraint communication_channels_medium_check check (
    medium in (
      'phone',
      'radio',
      'email',
      'messaging',
      'information_system',
      'regulation_platform',
      'in_person',
      'other'
    )
  ),
  constraint communication_channels_status_check check (status in ('active', 'inactive'))
);

-- Fluxos configurados entre o hospital e uma unidade de referencia. Descrevem
-- QUE fluxo existe e por QUAL canal ele ocorre; nao registram ocorrencias.
create table public.referral_pathways (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  facility_id uuid not null,
  channel_id uuid not null,
  direction text not null,
  flow_kind text not null,
  code text not null,
  display_name text not null,
  status text not null default 'active',
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint referral_pathways_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FKs COMPOSTAS: a unidade externa e o canal pertencem obrigatoriamente ao
  -- MESMO hospital do fluxo.
  constraint referral_pathways_facility_hospital_fk
    foreign key (facility_id, hospital_id)
    references public.external_facilities(id, hospital_id)
    on delete restrict,
  constraint referral_pathways_channel_hospital_fk
    foreign key (channel_id, hospital_id)
    references public.communication_channels(id, hospital_id)
    on delete restrict,
  constraint referral_pathways_hospital_code_unique unique (hospital_id, code),
  -- Um mesmo fluxo (unidade externa + direcao + tipo) nao se repete no hospital.
  constraint referral_pathways_flow_unique unique (hospital_id, facility_id, direction, flow_kind),
  constraint referral_pathways_management_ref_unique unique (management_ref),
  constraint referral_pathways_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint referral_pathways_code_format check (code = lower(code) and code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint referral_pathways_code_length check (length(code) <= 60),
  constraint referral_pathways_display_name_not_blank check (length(btrim(display_name)) > 0),
  constraint referral_pathways_display_name_length check (length(display_name) <= 120),
  -- outbound: o hospital envia para a unidade externa.
  -- inbound: o hospital recebe da unidade externa.
  constraint referral_pathways_direction_check check (direction in ('outbound', 'inbound')),
  -- Tipos oficiais da Sprint 06 (PLANO_MESTRE_CODEX): encaminhamento,
  -- transferencia e retorno. Configuracao, nunca execucao.
  constraint referral_pathways_flow_kind_check check (flow_kind in ('referral', 'transfer', 'return')),
  constraint referral_pathways_status_check check (status in ('active', 'inactive'))
);

create trigger external_facilities_set_updated_at
before update on public.external_facilities
for each row execute function app_private.set_updated_at();

create trigger communication_channels_set_updated_at
before update on public.communication_channels
for each row execute function app_private.set_updated_at();

create trigger referral_pathways_set_updated_at
before update on public.referral_pathways
for each row execute function app_private.set_updated_at();

create index external_facilities_hospital_status_idx on public.external_facilities(hospital_id, status);
create index external_facilities_created_by_idx on public.external_facilities(created_by);
create index communication_channels_hospital_status_idx on public.communication_channels(hospital_id, status);
create index communication_channels_created_by_idx on public.communication_channels(created_by);
create index referral_pathways_hospital_status_idx on public.referral_pathways(hospital_id, status);
create index referral_pathways_facility_idx on public.referral_pathways(facility_id);
create index referral_pathways_channel_idx on public.referral_pathways(channel_id);
create index referral_pathways_created_by_idx on public.referral_pathways(created_by);

-- === 2. Invariante de vinculo ativo na criacao do fluxo =======================
-- As FKs compostas ja garantem que unidade externa e canal pertencem ao MESMO
-- hospital do fluxo. Esta funcao comum (SEM SECURITY DEFINER: roda sob o
-- proprio usuario e sob RLS) impede criar fluxo apontando para unidade externa
-- inativa ou canal inativo. Fail-closed: vinculo invisivel sob RLS equivale a
-- vinculo inexistente.

create or replace function app_private.enforce_active_referral_links()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.external_facilities f
    where f.id = new.facility_id
      and f.hospital_id = new.hospital_id
      and f.status = 'active'
  ) then
    raise exception 'referenced external facility is not active'
      using errcode = 'check_violation';
  end if;

  if not exists (
    select 1
    from public.communication_channels c
    where c.id = new.channel_id
      and c.hospital_id = new.hospital_id
      and c.status = 'active'
  ) then
    raise exception 'referenced communication channel is not active'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_active_referral_links() from public;
revoke all on function app_private.enforce_active_referral_links() from anon;
revoke all on function app_private.enforce_active_referral_links() from authenticated;

create trigger referral_pathways_enforce_active_links
before insert on public.referral_pathways
for each row execute function app_private.enforce_active_referral_links();

-- === 3. Permissoes semanticas e mapeamentos ===================================

insert into public.permissions (scope, code, description)
values
  ('organization', 'referral_network.read', 'Visualizar a rede de referencia e os canais de comunicacao dos hospitals da propria organization.'),
  ('organization', 'referral_network.manage', 'Gerenciar a rede de referencia e os canais de comunicacao dos hospitals da propria organization.'),
  ('hospital', 'referral_network.read', 'Visualizar a rede de referencia e os canais de comunicacao do proprio hospital.'),
  ('hospital', 'referral_network.manage', 'Gerenciar a rede de referencia e os canais de comunicacao do proprio hospital.');

insert into public.role_permissions (role_id, permission_id, scope)
select r.id, p.id, mapping.scope
from (
  values
    ('organization', 'organization_admin', 'referral_network.read'),
    ('organization', 'organization_admin', 'referral_network.manage'),
    ('organization', 'auditor', 'referral_network.read'),
    ('hospital', 'hospital_admin', 'referral_network.read'),
    ('hospital', 'hospital_admin', 'referral_network.manage'),
    ('hospital', 'auditor', 'referral_network.read')
) as mapping(scope, role_code, permission_code)
join public.roles r
  on r.scope = mapping.scope
  and r.code = mapping.role_code
join public.permissions p
  on p.scope = mapping.scope
  and p.code = mapping.permission_code;

-- === 4. RLS, grants minimos e policies fail-closed ============================

alter table public.external_facilities enable row level security;
alter table public.communication_channels enable row level security;
alter table public.referral_pathways enable row level security;

revoke all on table public.external_facilities from public, anon, authenticated;
revoke all on table public.communication_channels from public, anon, authenticated;
revoke all on table public.referral_pathways from public, anon, authenticated;

grant select on table public.external_facilities to authenticated;
grant insert (organization_id, hospital_id, code, display_name, facility_kind, locality) on table public.external_facilities to authenticated;
grant update (status) on table public.external_facilities to authenticated;

grant select on table public.communication_channels to authenticated;
grant insert (organization_id, hospital_id, code, display_name, medium, description) on table public.communication_channels to authenticated;
grant update (status) on table public.communication_channels to authenticated;

grant select on table public.referral_pathways to authenticated;
grant insert (organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name) on table public.referral_pathways to authenticated;
grant update (status) on table public.referral_pathways to authenticated;

create policy external_facilities_select_allowed
on public.external_facilities
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.read')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.read')
);

create policy external_facilities_insert_manage
on public.external_facilities
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

create policy external_facilities_update_manage
on public.external_facilities
for update
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
)
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
);

create policy communication_channels_select_allowed
on public.communication_channels
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.read')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.read')
);

create policy communication_channels_insert_manage
on public.communication_channels
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

create policy communication_channels_update_manage
on public.communication_channels
for update
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
)
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
);

create policy referral_pathways_select_allowed
on public.referral_pathways
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.read')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.read')
);

create policy referral_pathways_insert_manage
on public.referral_pathways
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

create policy referral_pathways_update_manage
on public.referral_pathways
for update
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
)
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'referral_network.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'referral_network.manage')
);

-- === 5. Capacidades efetivas estendidas =======================================
-- A alteracao do tipo de retorno exige drop + recreate; a semantica dos cinco
-- booleanos da Sprint 04A (DEC-054) e dos dois da Sprint 05 (DEC-059) permanece
-- identica. As duas novas capacidades derivam exclusivamente de
-- referral_network.read/manage nos escopos organization e hospital.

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
  can_manage_referral_network boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with
  -- Hospital alvo ativo e visivel sob RLS. Para papeis nao-plataforma, a
  -- visibilidade ja implica organizacao proprietaria ativa (gate transitivo).
  target as (
    select h.id as hospital_id, h.organization_id
    from public.hospitals h
    where h.id = target_hospital_id
      and h.status = 'active'
  ),
  -- Escopo PLATAFORMA: exige organizacao proprietaria ativa e visivel.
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
  -- Escopo ORGANIZACAO: papel organizacional na organizacao proprietaria do
  -- hospital alvo. Aplica-se a qualquer hospital ativo daquela organizacao.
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
  -- Escopo HOSPITAL: papel hospitalar no hospital alvo. Nao le organizations.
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
  -- Uniao monotonica dos tres escopos, preservando o escopo de cada permissao
  -- para desambiguar codigos que existem em mais de um escopo.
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
    ), false) as can_manage_referral_network
  from effective;
$$;

revoke execute on function public.get_effective_hospital_capabilities(uuid) from public;
revoke execute on function public.get_effective_hospital_capabilities(uuid) from anon;
grant execute on function public.get_effective_hospital_capabilities(uuid) to authenticated;
