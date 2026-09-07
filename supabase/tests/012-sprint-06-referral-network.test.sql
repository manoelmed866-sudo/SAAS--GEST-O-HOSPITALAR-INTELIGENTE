-- Sprint 06 - Rede de referencia e comunicacao institucional sob RLS real
--
-- Responsabilidade:
-- Comprovar, como authenticated e sob RLS, que as tres tabelas da rede
-- (external_facilities, communication_channels, referral_pathways) sao
-- fail-closed: leitura somente com referral_network.read, mutacao somente com
-- referral_network.manage, isolamento entre hospitais e organizacoes,
-- invariantes de vinculo (unidade externa e canal ativos, mesmo hospital),
-- unicidade de fluxo, grants minimos sem DELETE e capacidades efetivas
-- estendidas com os dois novos booleanos.
--
-- Estrategia anti-contaminacao:
-- Cada cenario usa entidades proprias ja inseridas no estado final desejado.
-- UUIDs deterministicos reservados a este teste (faixa ...900+).
--
-- Limites:
-- - Nenhuma tabela clinica, paciente, episodio, dado real ou senha real: esta
--   sprint configura a rede, nao executa encaminhamentos.
-- - Nenhum service role; toda avaliacao comportamental roda como authenticated.
-- - Transacional com rollback: nada persiste no banco local.

begin;

select plan(102);

-- Identidades ficticias -------------------------------------------------------
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0000-4000-8000-000000000901', 'authenticated', 'authenticated', 'member-06@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000902', 'authenticated', 'authenticated', 'hosp-admin-06@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000903', 'authenticated', 'authenticated', 'hosp-auditor-06@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000904', 'authenticated', 'authenticated', 'org-admin-06@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000906', 'authenticated', 'authenticated', 'hosp-admin2-06@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000907', 'authenticated', 'authenticated', 'org-b-admin-06@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000908', 'authenticated', 'authenticated', 'platform-06@pgtap.test', 'not-real', now(), now(), now());

insert into public.profiles (id, display_name, status)
values
  ('00000000-0000-4000-8000-000000000901', 'Member 06 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000902', 'Hosp Admin 06 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000903', 'Hosp Auditor 06 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000904', 'Org Admin 06 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000906', 'Hosp Admin2 06 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000907', 'Org B Admin 06 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000908', 'Platform 06 Ficticio', 'active');

insert into public.organizations (id, code, display_name, status)
values
  ('10000000-0000-4000-8000-000000000901', 'org-06-a', 'Instituicao 06 A', 'active'),
  ('10000000-0000-4000-8000-000000000902', 'org-06-b', 'Instituicao 06 B', 'active');

insert into public.hospitals (id, organization_id, code, display_name, status)
values
  ('20000000-0000-4000-8000-000000000901', '10000000-0000-4000-8000-000000000901', 'hospital-06-a1', 'Hospital 06 A1', 'active'),
  ('20000000-0000-4000-8000-000000000902', '10000000-0000-4000-8000-000000000901', 'hospital-06-a2', 'Hospital 06 A2', 'active'),
  ('20000000-0000-4000-8000-000000000903', '10000000-0000-4000-8000-000000000901', 'hospital-06-a3', 'Hospital 06 A3 Inativo', 'inactive'),
  ('20000000-0000-4000-8000-000000000904', '10000000-0000-4000-8000-000000000902', 'hospital-06-b1', 'Hospital 06 B1', 'active');

insert into public.organization_memberships (id, organization_id, user_id, status)
values
  ('30000000-0000-4000-8000-000000000901', '10000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000901', 'active'),
  ('30000000-0000-4000-8000-000000000902', '10000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000902', 'active'),
  ('30000000-0000-4000-8000-000000000903', '10000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000903', 'active'),
  ('30000000-0000-4000-8000-000000000904', '10000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000904', 'active'),
  ('30000000-0000-4000-8000-000000000906', '10000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000906', 'active'),
  ('30000000-0000-4000-8000-000000000907', '10000000-0000-4000-8000-000000000902', '00000000-0000-4000-8000-000000000907', 'active');

insert into public.organization_membership_roles (organization_membership_id, role_id, status)
values
  ('30000000-0000-4000-8000-000000000904', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active'),
  ('30000000-0000-4000-8000-000000000907', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active');

insert into public.platform_role_assignments (user_id, role_id, status)
values
  ('00000000-0000-4000-8000-000000000908', (select id from public.roles where scope = 'platform' and code = 'platform_admin'), 'active');

insert into public.hospital_memberships (id, organization_id, hospital_id, organization_membership_id, status)
values
  ('40000000-0000-4000-8000-000000000901', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '30000000-0000-4000-8000-000000000901', 'active'),
  ('40000000-0000-4000-8000-000000000902', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '30000000-0000-4000-8000-000000000902', 'active'),
  ('40000000-0000-4000-8000-000000000903', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '30000000-0000-4000-8000-000000000903', 'active'),
  ('40000000-0000-4000-8000-000000000906', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000902', '30000000-0000-4000-8000-000000000906', 'active');

insert into public.hospital_membership_roles (hospital_membership_id, role_id, status)
values
  ('40000000-0000-4000-8000-000000000901', (select id from public.roles where scope = 'hospital' and code = 'member'), 'active'),
  ('40000000-0000-4000-8000-000000000902', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active'),
  ('40000000-0000-4000-8000-000000000903', (select id from public.roles where scope = 'hospital' and code = 'auditor'), 'active'),
  ('40000000-0000-4000-8000-000000000906', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active');

-- Rede ficticia (inserida como owner, estado final desejado) ------------------
insert into public.external_facilities (id, organization_id, hospital_id, code, display_name, facility_kind, locality, status, management_ref)
values
  ('50000000-0000-4000-8000-000000000901', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'ref-a1-ativa', 'Referencia A1 Ativa', 'hospital', 'Municipio Ficticio', 'active', 'eeee0000eeee0000eeee0000eeee0901'),
  ('50000000-0000-4000-8000-000000000902', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'ref-a1-inativa', 'Referencia A1 Inativa', 'primary_care', null, 'inactive', 'eeee0000eeee0000eeee0000eeee0902'),
  ('50000000-0000-4000-8000-000000000903', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000902', 'ref-a2-ativa', 'Referencia A2 Ativa', 'regulation_center', null, 'active', 'eeee0000eeee0000eeee0000eeee0903'),
  ('50000000-0000-4000-8000-000000000904', '10000000-0000-4000-8000-000000000902', '20000000-0000-4000-8000-000000000904', 'ref-b1-ativa', 'Referencia B1 Ativa', 'hospital', null, 'active', 'eeee0000eeee0000eeee0000eeee0904');

insert into public.communication_channels (id, organization_id, hospital_id, code, display_name, medium, description, status, management_ref)
values
  ('60000000-0000-4000-8000-000000000901', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'canal-a1-ativo', 'Canal A1 Ativo', 'regulation_platform', 'Canal ficticio de teste', 'active', 'ffff0000ffff0000ffff0000ffff0901'),
  ('60000000-0000-4000-8000-000000000902', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'canal-a1-inativo', 'Canal A1 Inativo', 'phone', null, 'inactive', 'ffff0000ffff0000ffff0000ffff0902'),
  ('60000000-0000-4000-8000-000000000903', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000902', 'canal-a2-ativo', 'Canal A2 Ativo', 'phone', null, 'active', 'ffff0000ffff0000ffff0000ffff0903');

insert into public.referral_pathways (id, organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name, status, management_ref)
values
  ('70000000-0000-4000-8000-000000000901', '10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '50000000-0000-4000-8000-000000000901', '60000000-0000-4000-8000-000000000901', 'outbound', 'transfer', 'fluxo-a1-transferencia', 'Fluxo A1 Transferencia', 'active', '11110000111100001111000011110901');

-- === Assercoes estruturais (como owner) =======================================

select has_table('public', 'external_facilities', 'external_facilities existe');
select has_table('public', 'communication_channels', 'communication_channels existe');
select has_table('public', 'referral_pathways', 'referral_pathways existe');

select ok((select relrowsecurity from pg_class where relname = 'external_facilities' and relnamespace = 'public'::regnamespace), 'RLS habilitado em external_facilities');
select ok((select relrowsecurity from pg_class where relname = 'communication_channels' and relnamespace = 'public'::regnamespace), 'RLS habilitado em communication_channels');
select ok((select relrowsecurity from pg_class where relname = 'referral_pathways' and relnamespace = 'public'::regnamespace), 'RLS habilitado em referral_pathways');

-- No nivel de TABELA, authenticated possui somente SELECT; INSERT e UPDATE
-- existem apenas como grants de COLUNAS especificas (grants minimos).
select table_privs_are('public', 'external_facilities', 'authenticated', ARRAY['SELECT'], 'authenticated possui somente SELECT de tabela em external_facilities');
select table_privs_are('public', 'communication_channels', 'authenticated', ARRAY['SELECT'], 'authenticated possui somente SELECT de tabela em communication_channels');
select table_privs_are('public', 'referral_pathways', 'authenticated', ARRAY['SELECT'], 'authenticated possui somente SELECT de tabela em referral_pathways');

select ok(not has_table_privilege('authenticated', 'public.external_facilities', 'DELETE'), 'authenticated nao possui DELETE em external_facilities');
select ok(not has_table_privilege('authenticated', 'public.communication_channels', 'DELETE'), 'authenticated nao possui DELETE em communication_channels');
select ok(not has_table_privilege('authenticated', 'public.referral_pathways', 'DELETE'), 'authenticated nao possui DELETE em referral_pathways');

select ok(has_column_privilege('authenticated', 'public.external_facilities', 'code', 'INSERT'), 'INSERT de coluna concedido para code em external_facilities');
select ok(has_column_privilege('authenticated', 'public.external_facilities', 'facility_kind', 'INSERT'), 'INSERT de coluna concedido para facility_kind');
select ok(has_column_privilege('authenticated', 'public.communication_channels', 'medium', 'INSERT'), 'INSERT de coluna concedido para medium');
select ok(has_column_privilege('authenticated', 'public.referral_pathways', 'direction', 'INSERT'), 'INSERT de coluna concedido para direction');
select ok(not has_column_privilege('authenticated', 'public.external_facilities', 'status', 'INSERT'), 'INSERT de coluna NEGADO para status em external_facilities');
select ok(has_column_privilege('authenticated', 'public.external_facilities', 'status', 'UPDATE'), 'UPDATE de coluna concedido para status em external_facilities');
select ok(not has_column_privilege('authenticated', 'public.external_facilities', 'display_name', 'UPDATE'), 'UPDATE de coluna NEGADO para display_name em external_facilities');
select ok(not has_column_privilege('authenticated', 'public.external_facilities', 'management_ref', 'INSERT'), 'INSERT de coluna NEGADO para management_ref');
select ok(not has_column_privilege('authenticated', 'public.referral_pathways', 'created_by', 'INSERT'), 'INSERT de coluna NEGADO para created_by');

select table_privs_are('public', 'external_facilities', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em external_facilities');
select table_privs_are('public', 'communication_channels', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em communication_channels');
select table_privs_are('public', 'referral_pathways', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em referral_pathways');

select ok(exists (select 1 from pg_constraint where conname = 'external_facilities_hospital_organization_fk'), 'FK composta unidade externa -> hospital/organizacao existe');
select ok(exists (select 1 from pg_constraint where conname = 'communication_channels_hospital_organization_fk'), 'FK composta canal -> hospital/organizacao existe');
select ok(exists (select 1 from pg_constraint where conname = 'referral_pathways_hospital_organization_fk'), 'FK composta fluxo -> hospital/organizacao existe');
select ok(exists (select 1 from pg_constraint where conname = 'referral_pathways_facility_hospital_fk'), 'FK composta fluxo -> unidade externa do MESMO hospital existe');
select ok(exists (select 1 from pg_constraint where conname = 'referral_pathways_channel_hospital_fk'), 'FK composta fluxo -> canal do MESMO hospital existe');

select ok(exists (select 1 from pg_constraint where conname = 'external_facilities_hospital_code_unique'), 'codigo de unidade externa unico por hospital');
select ok(exists (select 1 from pg_constraint where conname = 'referral_pathways_flow_unique'), 'fluxo unico por hospital/unidade/direcao/tipo');

select is(
  (select count(*)::integer from pg_trigger where tgname = 'referral_pathways_enforce_active_links'),
  1,
  'trigger de vinculo ativo existe em referral_pathways'
);
select is(
  (select count(*)::integer from pg_trigger where tgname in ('external_facilities_set_updated_at', 'communication_channels_set_updated_at', 'referral_pathways_set_updated_at')),
  3,
  'triggers de updated_at existem nas tres tabelas'
);

-- Hardening incremental (20260716020000): integridade referencial permanente.
select is(
  (select count(*)::integer from pg_trigger where tgname = 'referral_pathways_enforce_active_links_on_update'),
  1,
  'trigger de vinculo ativo tambem no UPDATE de referral_pathways existe'
);
select is(
  (select count(*)::integer from pg_trigger where tgname = 'external_facilities_block_deactivation_with_active_pathways'),
  1,
  'trigger que bloqueia desativar unidade externa com fluxo ativo existe'
);
select is(
  (select count(*)::integer from pg_trigger where tgname = 'communication_channels_block_deactivation_with_active_pathways'),
  1,
  'trigger que bloqueia desativar canal com fluxo ativo existe'
);
select is(
  (
    select count(*)::integer
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_private'
      and p.proname in (
        'enforce_active_referral_links',
        'block_facility_deactivation_with_active_pathways',
        'block_channel_deactivation_with_active_pathways'
      )
      and p.prosecdef
  ),
  0,
  'nenhuma funcao de integridade da rede e SECURITY DEFINER'
);

select is(
  (select count(*)::integer from public.permissions where code in ('referral_network.read', 'referral_network.manage')),
  4,
  'exatamente quatro permissoes de rede semeadas (dois escopos)'
);

select is(
  (
    select count(*)::integer
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    where p.code in ('referral_network.read', 'referral_network.manage')
  ),
  6,
  'exatamente seis mapeamentos papel-permissao de rede'
);

select is(
  (
    select count(*)::integer
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    join public.roles r on r.id = rp.role_id
    where p.code like 'referral_network.%'
      and r.code = 'member'
  ),
  0,
  'member nao recebe nenhuma permissao de rede de referencia'
);

select is(
  (
    select count(*)::integer from (
      select management_ref from public.external_facilities
      union all select management_ref from public.communication_channels
      union all select management_ref from public.referral_pathways
    ) refs
    where refs.management_ref !~ '^[0-9a-f]{32}$'
  ),
  0,
  'todas as referencias opacas seguem o formato de 32 hex'
);

select is(
  (
    select p.prosecdef
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'get_effective_hospital_capabilities'
  ),
  false,
  'a funcao de capacidades permanece SECURITY INVOKER'
);

select is(
  (
    select array_length(p.proallargtypes, 1)
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'get_effective_hospital_capabilities'
  ),
  22,
  'a funcao de capacidades devolve vinte e uma colunas alem do argumento (Sprint 07 somou seis, Sprint 08 somou duas, Sprint 10 somou duas, Sprint 11 somou duas)'
);

select function_privs_are('public', 'get_effective_hospital_capabilities', ARRAY['uuid'], 'anon', ARRAY[]::text[], 'anon nao executa a funcao de capacidades');
select function_privs_are('public', 'get_effective_hospital_capabilities', ARRAY['uuid'], 'authenticated', ARRAY['EXECUTE'], 'authenticated executa a funcao de capacidades');

-- === A partir daqui, tudo roda estritamente como authenticated ===============
set local role authenticated;

-- Cenario: hospital member -> sem leitura da rede e sem capacidades novas.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000901', true);
select is(
  (select count(*)::integer from public.external_facilities),
  0,
  'member nao enxerga nenhuma unidade de referencia'
);
select results_eq(
  $$ select can_read_hospital, can_read_memberships, can_manage_memberships, can_read_audit, can_switch_context, can_read_structure, can_manage_structure, can_read_referral_network, can_manage_referral_network
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000901') $$,
  $$ values (true, false, false, false, true, false, false, false, false) $$,
  'member: capacidades anteriores preservadas e rede negada'
);

-- Cenario: auditor hospitalar -> leitura sim, mutacao nao.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000903', true);
select is(
  (select count(*)::integer from public.external_facilities),
  2,
  'auditor enxerga as unidades de referencia do proprio hospital (ativa e inativa)'
);
select is(
  (select count(*)::integer from public.communication_channels),
  2,
  'auditor enxerga os canais do proprio hospital'
);
select is(
  (select count(*)::integer from public.referral_pathways),
  1,
  'auditor enxerga os fluxos do proprio hospital'
);
select results_eq(
  $$ select can_read_referral_network, can_manage_referral_network
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000901') $$,
  $$ values (true, false) $$,
  'auditor: can_read_referral_network sem can_manage_referral_network'
);
select throws_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'ref-auditor', 'Referencia Auditor', 'hospital') $$,
  '42501',
  null,
  'auditor nao cria unidade de referencia (RLS nega insert)'
);
update public.external_facilities
   set status = 'inactive'
 where management_ref = 'eeee0000eeee0000eeee0000eeee0901';
select is(
  (select status from public.external_facilities where management_ref = 'eeee0000eeee0000eeee0000eeee0901'),
  'active',
  'auditor nao altera status (zero linhas sob RLS)'
);

-- Cenario: hospital_admin -> gestao completa no proprio hospital.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000902', true);
select results_eq(
  $$ select can_read_referral_network, can_manage_referral_network
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000901') $$,
  $$ values (true, true) $$,
  'hospital_admin: leitura e gestao da rede'
);
select lives_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind, locality)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'ref-admin', 'Referencia Admin', 'emergency_unit', 'Municipio Admin') $$,
  'hospital_admin cria unidade de referencia no proprio hospital'
);
select is(
  (select count(*)::integer from public.external_facilities where hospital_id = '20000000-0000-4000-8000-000000000901'),
  3,
  'a unidade de referencia criada aparece na listagem do hospital'
);
select ok(
  (select management_ref ~ '^[0-9a-f]{32}$' from public.external_facilities where code = 'ref-admin'),
  'a referencia opaca da nova unidade e gerada no formato de 32 hex'
);
select throws_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'ref-a1-ativa', 'Duplicada', 'hospital') $$,
  '23505',
  null,
  'codigo duplicado no mesmo hospital e rejeitado'
);
select throws_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind, status)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'ref-status', 'Referencia Status', 'hospital', 'inactive') $$,
  '42501',
  null,
  'insert com coluna status explicita e negado (grant de colunas minimo)'
);
select throws_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'Ref-Maiuscula', 'Referencia Maiuscula', 'hospital') $$,
  '23514',
  null,
  'codigo fora do formato slug e rejeitado pelo check'
);
select throws_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'ref-tipo-invalido', 'Referencia Tipo Invalido', 'spaceship') $$,
  '23514',
  null,
  'tipo de unidade externa fora do conjunto fechado e rejeitado'
);
select lives_ok(
  $$ insert into public.communication_channels (organization_id, hospital_id, code, display_name, medium, description)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'canal-admin', 'Canal Admin', 'radio', 'Canal ficticio criado pelo admin') $$,
  'hospital_admin cria canal de comunicacao'
);
select throws_ok(
  $$ insert into public.communication_channels (organization_id, hospital_id, code, display_name, medium)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'canal-invalido', 'Canal Invalido', 'telepathy') $$,
  '23514',
  null,
  'meio de comunicacao fora do conjunto fechado e rejeitado'
);
select lives_ok(
  $$ insert into public.referral_pathways (organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '50000000-0000-4000-8000-000000000901', '60000000-0000-4000-8000-000000000901', 'outbound', 'referral', 'fluxo-admin-encaminhamento', 'Fluxo Admin Encaminhamento') $$,
  'hospital_admin cria fluxo sob unidade externa e canal ativos'
);
select throws_ok(
  $$ insert into public.referral_pathways (organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '50000000-0000-4000-8000-000000000902', '60000000-0000-4000-8000-000000000901', 'outbound', 'return', 'fluxo-ref-inativa', 'Fluxo Referencia Inativa') $$,
  '23514',
  null,
  'fluxo sob unidade externa INATIVA e rejeitado pelo invariante'
);
select throws_ok(
  $$ insert into public.referral_pathways (organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '50000000-0000-4000-8000-000000000901', '60000000-0000-4000-8000-000000000902', 'inbound', 'return', 'fluxo-canal-inativo', 'Fluxo Canal Inativo') $$,
  '23514',
  null,
  'fluxo sob canal INATIVO e rejeitado pelo invariante'
);
select throws_ok(
  $$ insert into public.referral_pathways (organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '50000000-0000-4000-8000-000000000903', '60000000-0000-4000-8000-000000000901', 'inbound', 'referral', 'fluxo-outro-hospital', 'Fluxo Outro Hospital') $$,
  '23514',
  null,
  'fluxo apontando unidade externa de OUTRO hospital e rejeitado'
);
select throws_ok(
  $$ insert into public.referral_pathways (organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '50000000-0000-4000-8000-000000000901', '60000000-0000-4000-8000-000000000901', 'outbound', 'transfer', 'fluxo-duplicado', 'Fluxo Duplicado') $$,
  '23505',
  null,
  'fluxo repetido (mesma unidade, direcao e tipo) e rejeitado'
);
select throws_ok(
  $$ insert into public.referral_pathways (organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '50000000-0000-4000-8000-000000000901', '60000000-0000-4000-8000-000000000901', 'outbound', 'admission', 'fluxo-tipo-invalido', 'Fluxo Tipo Invalido') $$,
  '23514',
  null,
  'tipo de fluxo fora do escopo oficial da sprint e rejeitado'
);
select throws_ok(
  $$ insert into public.referral_pathways (organization_id, hospital_id, facility_id, channel_id, direction, flow_kind, code, display_name)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', '50000000-0000-4000-8000-000000000901', '60000000-0000-4000-8000-000000000901', 'sideways', 'return', 'fluxo-direcao-invalida', 'Fluxo Direcao Invalida') $$,
  '23514',
  null,
  'direcao fora do conjunto fechado e rejeitada'
);
select is(
  (select created_by from public.external_facilities where code = 'ref-admin'),
  '00000000-0000-4000-8000-000000000902'::uuid,
  'a autoria e registrada automaticamente na criacao'
);
-- === Hardening: integridade entre fluxo, unidade externa e canal =============
-- Neste ponto a unidade 'ref-a1-ativa' e o canal 'canal-a1-ativo' sustentam
-- DOIS fluxos ativos (o semeado e o criado acima pelo hospital_admin).

-- M-2: o pai nao pode ser desativado enquanto houver fluxo ativo dependente.
select throws_ok(
  $$ update public.external_facilities set status = 'inactive'
      where management_ref = 'eeee0000eeee0000eeee0000eeee0901' $$,
  '23P02',
  null,
  'unidade de referencia com fluxo ativo NAO pode ser desativada'
);
select is(
  (select status from public.external_facilities where management_ref = 'eeee0000eeee0000eeee0000eeee0901'),
  'active',
  'a unidade de referencia permanece ativa apos a desativacao bloqueada'
);
select throws_ok(
  $$ update public.communication_channels set status = 'inactive'
      where management_ref = 'ffff0000ffff0000ffff0000ffff0901' $$,
  '23P02',
  null,
  'canal de comunicacao com fluxo ativo NAO pode ser desativado'
);
select is(
  (select status from public.communication_channels where management_ref = 'ffff0000ffff0000ffff0000ffff0901'),
  'active',
  'o canal permanece ativo apos a desativacao bloqueada'
);

-- Fluxo administrativo correto: desativar primeiro os fluxos dependentes.
update public.referral_pathways
   set status = 'inactive'
 where hospital_id = '20000000-0000-4000-8000-000000000901';

select lives_ok(
  $$ update public.external_facilities set status = 'inactive'
      where management_ref = 'eeee0000eeee0000eeee0000eeee0901' $$,
  'unidade de referencia pode ser desativada apos os fluxos dependentes ficarem inativos'
);
select is(
  (select status from public.external_facilities where management_ref = 'eeee0000eeee0000eeee0000eeee0901'),
  'inactive',
  'hospital_admin desativa unidade de referencia do proprio hospital'
);
select lives_ok(
  $$ update public.communication_channels set status = 'inactive'
      where management_ref = 'ffff0000ffff0000ffff0000ffff0901' $$,
  'canal pode ser desativado apos os fluxos dependentes ficarem inativos'
);
select is(
  (select status from public.communication_channels where management_ref = 'ffff0000ffff0000ffff0000ffff0901'),
  'inactive',
  'hospital_admin desativa canal de comunicacao do proprio hospital'
);

-- M-1: reativar fluxo exige unidade externa E canal ativos.
select throws_ok(
  $$ update public.referral_pathways set status = 'active'
      where management_ref = '11110000111100001111000011110901' $$,
  '23514',
  null,
  'fluxo inativo NAO pode ser reativado com unidade de referencia inativa'
);

update public.external_facilities
   set status = 'active'
 where management_ref = 'eeee0000eeee0000eeee0000eeee0901';

select throws_ok(
  $$ update public.referral_pathways set status = 'active'
      where management_ref = '11110000111100001111000011110901' $$,
  '23514',
  null,
  'fluxo inativo NAO pode ser reativado com canal inativo'
);

update public.communication_channels
   set status = 'active'
 where management_ref = 'ffff0000ffff0000ffff0000ffff0901';

select lives_ok(
  $$ update public.referral_pathways set status = 'active'
      where management_ref = '11110000111100001111000011110901' $$,
  'fluxo inativo pode ser reativado quando unidade de referencia e canal estao ativos'
);
select is(
  (select status from public.referral_pathways where management_ref = '11110000111100001111000011110901'),
  'active',
  'o fluxo reativado volta ao estado ativo'
);
-- Tentativa contra unidade de OUTRO hospital: zero linhas sob RLS; a
-- integridade e verificada adiante pelo admin de A2.
update public.external_facilities
   set status = 'inactive'
 where management_ref = 'eeee0000eeee0000eeee0000eeee0903';
select throws_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000902', 'ref-intrusa', 'Referencia Intrusa', 'hospital') $$,
  '42501',
  null,
  'hospital_admin NAO cria unidade de referencia em hospital onde nao gerencia'
);
select is(
  (select count(*)::integer from public.external_facilities where hospital_id = '20000000-0000-4000-8000-000000000902'),
  0,
  'hospital_admin de A1 nao enxerga unidades de referencia de A2'
);
select is(
  (select count(*)::integer from public.communication_channels where hospital_id = '20000000-0000-4000-8000-000000000902'),
  0,
  'hospital_admin de A1 nao enxerga canais de A2'
);

-- Cenario: hospital_admin de A2 -> isolamento reciproco.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000906', true);
select is(
  (select count(*)::integer from public.external_facilities where hospital_id = '20000000-0000-4000-8000-000000000901'),
  0,
  'hospital_admin de A2 nao enxerga unidades de referencia de A1'
);
select is(
  (select count(*)::integer from public.external_facilities where hospital_id = '20000000-0000-4000-8000-000000000902'),
  1,
  'hospital_admin de A2 enxerga apenas a unidade de referencia de A2'
);
select is(
  (select status from public.external_facilities where management_ref = 'eeee0000eeee0000eeee0000eeee0903'),
  'active',
  'a unidade de referencia de A2 permaneceu intacta apos a tentativa do admin de A1'
);
select is(
  (select count(*)::integer from public.referral_pathways where hospital_id = '20000000-0000-4000-8000-000000000901'),
  0,
  'hospital_admin de A2 nao enxerga fluxos de A1'
);
-- A dependencia de fluxos ativos e avaliada dentro do proprio hospital: a
-- unidade de A2 nao tem fluxo dependente e pode ser desativada, ainda que A1
-- mantenha fluxo ativo. Nenhuma travessia de tenant no invariante.
select lives_ok(
  $$ update public.external_facilities set status = 'inactive'
      where management_ref = 'eeee0000eeee0000eeee0000eeee0903' $$,
  'unidade de referencia de A2 sem fluxo dependente e desativada normalmente'
);
select is(
  (select status from public.external_facilities where management_ref = 'eeee0000eeee0000eeee0000eeee0903'),
  'inactive',
  'a desativacao da unidade de A2 nao e afetada por fluxos ativos de A1'
);

-- Cenario: organization_admin da organizacao A -> escopo organizacional.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000904', true);
select results_eq(
  $$ select can_read_referral_network, can_manage_referral_network
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000901') $$,
  $$ values (true, true) $$,
  'organization_admin: rede legivel e gerenciavel via escopo organizacional'
);
select is(
  (select count(*)::integer from public.external_facilities where hospital_id in ('20000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000902')),
  4,
  'organization_admin enxerga as unidades de referencia de todos os hospitais da organizacao'
);
select is(
  (select count(*)::integer from public.external_facilities where hospital_id = '20000000-0000-4000-8000-000000000904'),
  0,
  'organization_admin NAO enxerga unidades de referencia de outra organizacao'
);
select lives_ok(
  $$ insert into public.communication_channels (organization_id, hospital_id, code, display_name, medium)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'canal-org-admin', 'Canal Org Admin', 'email') $$,
  'organization_admin cria canal em hospital da propria organizacao'
);
select throws_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000903', 'ref-hosp-inativo', 'Referencia Hospital Inativo', 'hospital') $$,
  '42501',
  null,
  'rede NAO pode ser criada em hospital inativo'
);

-- Cenario: organization_admin da organizacao B -> isolamento entre tenants.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000907', true);
select is(
  (
    (select count(*) from public.external_facilities where organization_id = '10000000-0000-4000-8000-000000000901')
    + (select count(*) from public.communication_channels where organization_id = '10000000-0000-4000-8000-000000000901')
    + (select count(*) from public.referral_pathways where organization_id = '10000000-0000-4000-8000-000000000901')
  )::integer,
  0,
  'organizacao B nao enxerga NENHUMA linha de rede da organizacao A'
);
select throws_ok(
  $$ insert into public.external_facilities (organization_id, hospital_id, code, display_name, facility_kind)
     values ('10000000-0000-4000-8000-000000000901', '20000000-0000-4000-8000-000000000901', 'ref-cross-tenant', 'Referencia Cross Tenant', 'hospital') $$,
  '42501',
  null,
  'organizacao B nao cria rede em hospital da organizacao A'
);

-- Cenario: platform_admin -> nenhum bypass de rede.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000908', true);
select is(
  (select count(*)::integer from public.external_facilities),
  0,
  'platform_admin nao enxerga a rede (sem bypass)'
);
select results_eq(
  $$ select can_read_referral_network, can_manage_referral_network
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000901') $$,
  $$ values (false, false) $$,
  'platform_admin: capacidades de rede negadas'
);

-- Cenario: as consultas executam como authenticated.
select is(
  (select current_user)::text,
  'authenticated',
  'as consultas de rede executam como authenticated'
);

select * from finish();

rollback;
