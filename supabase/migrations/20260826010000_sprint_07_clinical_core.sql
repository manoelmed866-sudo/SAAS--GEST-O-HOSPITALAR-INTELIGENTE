-- Sprint 07 - Paciente, episodio assistencial e evolucoes clinicas (nucleo)
--
-- Responsabilidade:
-- 1. Criar as quatro tabelas do nucleo clinico do hospital:
--    hospital_patients (cadastro minimo de paciente, pertence diretamente ao
--    hospital), care_episodes (episodio assistencial: uma passagem do paciente
--    pelo hospital), clinical_notes (evolucao clinica de um episodio, com
--    ciclo de vida draft -> finalized) e clinical_note_addenda (adendo/
--    retificacao, append-only, apenas sobre nota finalizada).
-- 2. Semear as novas permissoes semanticas patients.read/manage,
--    care_episodes.read/manage e clinical_notes.read/manage (escopos
--    organization e hospital) e mapea-las aos papeis existentes
--    (organization_admin e hospital_admin gerenciam; auditor le; member nao
--    acessa o nucleo clinico; platform_admin sem bypass).
-- 3. RLS fail-closed nas quatro tabelas: SELECT pela permissao *.read,
--    INSERT/UPDATE pela permissao *.manage quando aplicavel; NENHUM DELETE em
--    nenhuma tabela; nenhuma policy para anon; nenhum bypass de
--    platform_admin.
-- 4. Estender public.get_effective_hospital_capabilities com seis novos
--    booleanos semanticos (can_read_patients, can_manage_patients,
--    can_read_care_episodes, can_manage_care_episodes,
--    can_read_clinical_notes, can_manage_clinical_notes), preservando
--    SECURITY INVOKER e o contrato de sempre uma linha.
--
-- Decisao de design (grants minimos alem do padrao das sprints anteriores):
-- care_episodes.closed_at/closed_by e clinical_notes.finalized_at/finalized_by
-- NAO recebem grant de UPDATE para authenticated. Esses campos sao definidos
-- exclusivamente por triggers de banco (migration de hardening seguinte) a
-- partir de auth.uid() e now() no momento da transicao de estado, nunca a
-- partir de valor enviado pelo cliente ou pela aplicacao. Isso torna a
-- autoria e o instante do fechamento/finalizacao impossiveis de forjar mesmo
-- por um bug na camada de aplicacao.
--
-- Limites (fronteira da Sprint 07):
-- - Paciente != episodio != evolucao != resumo clinico. Resumo clinico e
--   visao DERIVADA dos dados ja registrados (Server Component), nunca uma
--   tabela ou texto digitado que duplica evolucoes.
-- - Nenhum CPF, CNS, RG, telefone, endereco, e-mail pessoal, convenio, nome
--   da mae, documento nacional ou fotografia. Cadastro minimo apenas.
-- - Nenhum sector_id/bed_id, diagnostico, CID, triagem, prescricao, exame ou
--   sinal vital estruturado. Episodio fechado NAO equivale a alta clinica
--   estruturada.
-- - discipline classifica o registro nesta sprint; NAO representa ainda
--   validacao formal de conselho profissional ou credencial clinica do
--   usuario (nao existem papeis clinicos proprios como physician/nurse).
-- - Nenhuma assinatura digital, IA clinica, voz ou integracao externa.
-- - Nenhuma alteracao nas tabelas, policies, grants, RPCs ou migrations das
--   Sprints 03-06 (reutilizadas via FK composta, nunca duplicadas).
-- - Nenhum SECURITY DEFINER novo; nenhuma leitura de auth.users; nenhum SQL
--   dinamico; nenhum dado real inserido.

-- === 1. Paciente (cadastro minimo, pertence diretamente ao hospital) =========

create table public.hospital_patients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  full_name text not null,
  preferred_name text,
  birth_date date,
  local_record_number text,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hospital_patients_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  constraint hospital_patients_id_hospital_unique unique (id, hospital_id),
  constraint hospital_patients_management_ref_unique unique (management_ref),
  constraint hospital_patients_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint hospital_patients_full_name_not_blank check (length(btrim(full_name)) > 0),
  constraint hospital_patients_full_name_length check (length(full_name) <= 160),
  constraint hospital_patients_preferred_name_not_blank check (preferred_name is null or length(btrim(preferred_name)) > 0),
  constraint hospital_patients_preferred_name_length check (preferred_name is null or length(preferred_name) <= 160),
  constraint hospital_patients_birth_date_not_future check (birth_date is null or birth_date <= current_date),
  constraint hospital_patients_local_record_number_not_blank check (local_record_number is null or length(btrim(local_record_number)) > 0),
  constraint hospital_patients_local_record_number_length check (local_record_number is null or length(local_record_number) <= 60)
);

-- Prontuario local, quando preenchido, e unico dentro do hospital. Indice
-- parcial: multiplos pacientes sem prontuario local nao colidem entre si.
create unique index hospital_patients_hospital_record_unique
  on public.hospital_patients (hospital_id, local_record_number)
  where local_record_number is not null;

create trigger hospital_patients_set_updated_at
before update on public.hospital_patients
for each row execute function app_private.set_updated_at();

create index hospital_patients_hospital_idx on public.hospital_patients(hospital_id);
create index hospital_patients_hospital_name_idx on public.hospital_patients(hospital_id, full_name);
create index hospital_patients_created_by_idx on public.hospital_patients(created_by);

-- === 2. Episodio assistencial (uma passagem do paciente pelo hospital) =======

create table public.care_episodes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  patient_id uuid not null,
  status text not null default 'open',
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opened_by uuid references public.profiles(id) on delete set null default auth.uid(),
  closed_by uuid references public.profiles(id) on delete set null,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint care_episodes_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FK COMPOSTA: o paciente pertence obrigatoriamente ao MESMO hospital do
  -- episodio.
  constraint care_episodes_patient_hospital_fk
    foreign key (patient_id, hospital_id)
    references public.hospital_patients(id, hospital_id)
    on delete restrict,
  constraint care_episodes_id_hospital_unique unique (id, hospital_id),
  -- Suporte a FK composta tripla a partir de clinical_notes: garante em nivel
  -- de banco que uma evolucao vinculada a este episodio so pode declarar o
  -- MESMO patient_id que o episodio realmente possui.
  constraint care_episodes_id_patient_hospital_unique unique (id, patient_id, hospital_id),
  constraint care_episodes_management_ref_unique unique (management_ref),
  constraint care_episodes_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint care_episodes_status_check check (status in ('open', 'closed')),
  -- closed_at/closed_by sao definidos exclusivamente por trigger (hardening);
  -- este check apenas garante a coerencia final da linha com o status.
  constraint care_episodes_closure_consistency_check check (
    (status = 'open' and closed_at is null and closed_by is null)
    or
    (status = 'closed' and closed_at is not null and closed_by is not null and closed_at >= opened_at)
  )
);

create trigger care_episodes_set_updated_at
before update on public.care_episodes
for each row execute function app_private.set_updated_at();

create index care_episodes_hospital_status_idx on public.care_episodes(hospital_id, status);
create index care_episodes_patient_idx on public.care_episodes(patient_id, opened_at desc);
create index care_episodes_opened_by_idx on public.care_episodes(opened_by);

-- === 3. Evolucao clinica (pertence a um episodio; draft -> finalized) ========

create table public.clinical_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  patient_id uuid not null,
  episode_id uuid not null,
  discipline text not null,
  note_kind text not null,
  format text not null,
  status text not null default 'draft',
  content text,
  subjective text,
  objective text,
  assessment text,
  plan text,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finalized_by uuid references public.profiles(id) on delete set null,
  finalized_at timestamptz,
  constraint clinical_notes_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FK COMPOSTA TRIPLA: o episodio referenciado precisa pertencer ao MESMO
  -- hospital E ter EXATAMENTE o patient_id declarado aqui. Torna impossivel,
  -- em nivel de banco, criar uma evolucao cujo patient_id diverge do paciente
  -- real do episodio.
  constraint clinical_notes_episode_patient_hospital_fk
    foreign key (episode_id, patient_id, hospital_id)
    references public.care_episodes(id, patient_id, hospital_id)
    on delete restrict,
  constraint clinical_notes_id_patient_episode_hospital_unique
    unique (id, patient_id, episode_id, hospital_id),
  constraint clinical_notes_management_ref_unique unique (management_ref),
  constraint clinical_notes_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint clinical_notes_discipline_check check (
    discipline in (
      'medicine',
      'nursing',
      'physiotherapy',
      'nutrition',
      'psychology',
      'pharmacy',
      'social_work',
      'speech_therapy',
      'occupational_therapy',
      'other'
    )
  ),
  constraint clinical_notes_note_kind_check check (
    note_kind in (
      'daily_progress',
      'admission_note',
      'reassessment',
      'interconsultation',
      'general_note'
    )
  ),
  constraint clinical_notes_format_check check (format in ('free_text', 'soap')),
  constraint clinical_notes_status_check check (status in ('draft', 'finalized')),
  constraint clinical_notes_subjective_length check (subjective is null or length(subjective) <= 20000),
  constraint clinical_notes_objective_length check (objective is null or length(objective) <= 20000),
  constraint clinical_notes_assessment_length check (assessment is null or length(assessment) <= 20000),
  constraint clinical_notes_plan_length check (plan is null or length(plan) <= 20000),
  constraint clinical_notes_content_length check (content is null or length(content) <= 20000),
  -- Formato determina quais campos sao usados; a evolucao nunca pode ficar
  -- completamente vazia. SOAP permite preenchimento parcial (ao menos um dos
  -- quatro campos), mas nao todos vazios.
  constraint clinical_notes_format_content_check check (
    (
      format = 'free_text'
      and content is not null and length(btrim(content)) > 0
      and subjective is null and objective is null and assessment is null and plan is null
    )
    or
    (
      format = 'soap'
      and content is null
      and (
        (subjective is not null and length(btrim(subjective)) > 0)
        or (objective is not null and length(btrim(objective)) > 0)
        or (assessment is not null and length(btrim(assessment)) > 0)
        or (plan is not null and length(btrim(plan)) > 0)
      )
    )
  ),
  -- finalized_at/finalized_by sao definidos exclusivamente por trigger
  -- (hardening); este check apenas garante a coerencia final da linha.
  constraint clinical_notes_finalized_consistency_check check (
    (status = 'draft' and finalized_at is null and finalized_by is null)
    or
    (status = 'finalized' and finalized_at is not null and finalized_by is not null)
  )
);

create trigger clinical_notes_set_updated_at
before update on public.clinical_notes
for each row execute function app_private.set_updated_at();

create index clinical_notes_hospital_status_idx on public.clinical_notes(hospital_id, status);
create index clinical_notes_episode_idx on public.clinical_notes(episode_id, created_at desc);
create index clinical_notes_patient_idx on public.clinical_notes(patient_id, created_at desc);
create index clinical_notes_discipline_idx on public.clinical_notes(hospital_id, discipline);
create index clinical_notes_created_by_idx on public.clinical_notes(created_by);

-- === 4. Adendo/retificacao (append-only, apenas sobre nota finalizada) ======

create table public.clinical_note_addenda (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  patient_id uuid not null,
  episode_id uuid not null,
  clinical_note_id uuid not null,
  content text not null,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint clinical_note_addenda_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FK COMPOSTA QUADRUPLA: o adendo so pode apontar para uma evolucao que
  -- realmente pertence ao MESMO paciente, episodio e hospital declarados
  -- aqui. Nao ha como o adendo "vazar" para outra evolucao.
  constraint clinical_note_addenda_note_patient_episode_hospital_fk
    foreign key (clinical_note_id, patient_id, episode_id, hospital_id)
    references public.clinical_notes(id, patient_id, episode_id, hospital_id)
    on delete restrict,
  constraint clinical_note_addenda_management_ref_unique unique (management_ref),
  constraint clinical_note_addenda_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint clinical_note_addenda_content_not_blank check (length(btrim(content)) > 0),
  constraint clinical_note_addenda_content_length check (length(content) <= 20000)
);

create index clinical_note_addenda_note_idx on public.clinical_note_addenda(clinical_note_id, created_at asc);
create index clinical_note_addenda_created_by_idx on public.clinical_note_addenda(created_by);

-- === 5. Permissoes semanticas e mapeamentos ===================================

insert into public.permissions (scope, code, description)
values
  ('organization', 'patients.read', 'Visualizar o cadastro minimo de pacientes dos hospitals da propria organization.'),
  ('organization', 'patients.manage', 'Cadastrar pacientes nos hospitals da propria organization.'),
  ('hospital', 'patients.read', 'Visualizar o cadastro minimo de pacientes do proprio hospital.'),
  ('hospital', 'patients.manage', 'Cadastrar pacientes no proprio hospital.'),
  ('organization', 'care_episodes.read', 'Visualizar episodios assistenciais dos hospitals da propria organization.'),
  ('organization', 'care_episodes.manage', 'Abrir e encerrar episodios assistenciais nos hospitals da propria organization.'),
  ('hospital', 'care_episodes.read', 'Visualizar episodios assistenciais do proprio hospital.'),
  ('hospital', 'care_episodes.manage', 'Abrir e encerrar episodios assistenciais no proprio hospital.'),
  ('organization', 'clinical_notes.read', 'Visualizar evolucoes clinicas e adendos dos hospitals da propria organization.'),
  ('organization', 'clinical_notes.manage', 'Registrar, editar rascunho, finalizar evolucoes clinicas e adicionar adendos nos hospitals da propria organization.'),
  ('hospital', 'clinical_notes.read', 'Visualizar evolucoes clinicas e adendos do proprio hospital.'),
  ('hospital', 'clinical_notes.manage', 'Registrar, editar rascunho, finalizar evolucoes clinicas e adicionar adendos no proprio hospital.');

insert into public.role_permissions (role_id, permission_id, scope)
select r.id, p.id, mapping.scope
from (
  values
    ('organization', 'organization_admin', 'patients.read'),
    ('organization', 'organization_admin', 'patients.manage'),
    ('organization', 'organization_admin', 'care_episodes.read'),
    ('organization', 'organization_admin', 'care_episodes.manage'),
    ('organization', 'organization_admin', 'clinical_notes.read'),
    ('organization', 'organization_admin', 'clinical_notes.manage'),
    ('organization', 'auditor', 'patients.read'),
    ('organization', 'auditor', 'care_episodes.read'),
    ('organization', 'auditor', 'clinical_notes.read'),
    ('hospital', 'hospital_admin', 'patients.read'),
    ('hospital', 'hospital_admin', 'patients.manage'),
    ('hospital', 'hospital_admin', 'care_episodes.read'),
    ('hospital', 'hospital_admin', 'care_episodes.manage'),
    ('hospital', 'hospital_admin', 'clinical_notes.read'),
    ('hospital', 'hospital_admin', 'clinical_notes.manage'),
    ('hospital', 'auditor', 'patients.read'),
    ('hospital', 'auditor', 'care_episodes.read'),
    ('hospital', 'auditor', 'clinical_notes.read')
) as mapping(scope, role_code, permission_code)
join public.roles r
  on r.scope = mapping.scope
  and r.code = mapping.role_code
join public.permissions p
  on p.scope = mapping.scope
  and p.code = mapping.permission_code;

-- === 6. RLS, grants minimos e policies fail-closed ============================

alter table public.hospital_patients enable row level security;
alter table public.care_episodes enable row level security;
alter table public.clinical_notes enable row level security;
alter table public.clinical_note_addenda enable row level security;

revoke all on table public.hospital_patients from public, anon, authenticated;
revoke all on table public.care_episodes from public, anon, authenticated;
revoke all on table public.clinical_notes from public, anon, authenticated;
revoke all on table public.clinical_note_addenda from public, anon, authenticated;

-- Paciente: sem UPDATE (nenhuma acao de edicao nesta sprint) e sem DELETE.
grant select on table public.hospital_patients to authenticated;
grant insert (organization_id, hospital_id, full_name, preferred_name, birth_date, local_record_number)
  on table public.hospital_patients to authenticated;

-- Episodio: UPDATE restrito a status (fechamento). closed_at/closed_by nunca
-- recebem grant: sao exclusivamente trigger-managed.
grant select on table public.care_episodes to authenticated;
grant insert (organization_id, hospital_id, patient_id) on table public.care_episodes to authenticated;
grant update (status) on table public.care_episodes to authenticated;

-- Evolucao: UPDATE restrito ao conteudo e ao status (rascunho -> finalizada).
-- finalized_at/finalized_by nunca recebem grant: sao exclusivamente
-- trigger-managed.
grant select on table public.clinical_notes to authenticated;
grant insert (
  organization_id, hospital_id, patient_id, episode_id,
  discipline, note_kind, format, content, subjective, objective, assessment, plan
) on table public.clinical_notes to authenticated;
grant update (status, content, subjective, objective, assessment, plan)
  on table public.clinical_notes to authenticated;

-- Adendo: apenas SELECT e INSERT. Nenhum UPDATE, nenhum DELETE: append-only.
grant select on table public.clinical_note_addenda to authenticated;
grant insert (organization_id, hospital_id, patient_id, episode_id, clinical_note_id, content)
  on table public.clinical_note_addenda to authenticated;

create policy hospital_patients_select_allowed
on public.hospital_patients
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'patients.read')
  or app_private.current_user_has_organization_permission(organization_id, 'patients.read')
);

create policy hospital_patients_insert_manage
on public.hospital_patients
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'patients.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'patients.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

create policy care_episodes_select_allowed
on public.care_episodes
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'care_episodes.read')
  or app_private.current_user_has_organization_permission(organization_id, 'care_episodes.read')
);

create policy care_episodes_insert_manage
on public.care_episodes
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'care_episodes.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'care_episodes.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

create policy care_episodes_update_manage
on public.care_episodes
for update
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'care_episodes.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'care_episodes.manage')
)
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'care_episodes.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'care_episodes.manage')
);

create policy clinical_notes_select_allowed
on public.clinical_notes
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'clinical_notes.read')
  or app_private.current_user_has_organization_permission(organization_id, 'clinical_notes.read')
);

create policy clinical_notes_insert_manage
on public.clinical_notes
for insert
to authenticated
with check (
  (
    app_private.current_user_has_hospital_permission(hospital_id, 'clinical_notes.manage')
    or app_private.current_user_has_organization_permission(organization_id, 'clinical_notes.manage')
  )
  and exists (
    select 1
    from public.hospitals h
    where h.id = hospital_id
      and h.organization_id = organization_id
      and h.status = 'active'
  )
);

create policy clinical_notes_update_manage
on public.clinical_notes
for update
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'clinical_notes.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'clinical_notes.manage')
)
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'clinical_notes.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'clinical_notes.manage')
);

create policy clinical_note_addenda_select_allowed
on public.clinical_note_addenda
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'clinical_notes.read')
  or app_private.current_user_has_organization_permission(organization_id, 'clinical_notes.read')
);

create policy clinical_note_addenda_insert_manage
on public.clinical_note_addenda
for insert
to authenticated
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'clinical_notes.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'clinical_notes.manage')
);

-- === 7. Capacidades efetivas estendidas =======================================
-- A alteracao do tipo de retorno exige drop + recreate; a semantica dos nove
-- booleanos ja existentes (Sprints 04A/05/06) permanece identica. Os seis
-- novos booleanos derivam exclusivamente de patients.*, care_episodes.* e
-- clinical_notes.* nos escopos organization e hospital.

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
  can_manage_clinical_notes boolean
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
    ), false) as can_manage_clinical_notes
  from effective;
$$;

revoke execute on function public.get_effective_hospital_capabilities(uuid) from public;
revoke execute on function public.get_effective_hospital_capabilities(uuid) from anon;
grant execute on function public.get_effective_hospital_capabilities(uuid) to authenticated;
