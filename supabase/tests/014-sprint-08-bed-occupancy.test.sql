-- Sprint 08 - Ocupacao, localizacao e movimentacao assistencial sob RLS real
--
-- Responsabilidade:
-- Comprovar, como authenticated e sob RLS, que public.bed_occupancies e
-- fail-closed: leitura somente com bed_occupancy.read, mutacao somente com
-- bed_occupancy.manage, isolamento entre hospitais e organizacoes, FKs
-- compostas de consistencia episodio/leito/hospital, invariantes de ciclo de
-- vida (episodio aberto aceita leito, fechado rejeita; leito ativo aceita,
-- inativo rejeita; um leito nunca tem duas ocupacoes ativas; um episodio
-- nunca ocupa dois leitos ativos; transferencia atomica encerra origem e
-- abre destino; liberacao encerra; ocupacao encerrada e imutavel; leito
-- ocupado nao pode ser desativado; historico permanece), grants minimos sem
-- nenhum DELETE e capacidades efetivas estendidas com os dois novos
-- booleanos.
--
-- Estrategia anti-contaminacao:
-- Cada cenario usa entidades proprias ja inseridas no estado final desejado.
-- UUIDs deterministicos reservados a este teste (faixa ...940-949).
--
-- Limites:
-- - Nenhum dado real, paciente real, leito real ou senha real.
-- - Nenhum service role; toda avaliacao comportamental roda como authenticated.
-- - Transacional com rollback: nada persiste no banco local.

begin;

select * from no_plan();

-- Identidades ficticias -------------------------------------------------------
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0000-4000-8000-000000000941', 'authenticated', 'authenticated', 'member-08@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000942', 'authenticated', 'authenticated', 'hosp-admin-08@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000943', 'authenticated', 'authenticated', 'hosp-auditor-08@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000944', 'authenticated', 'authenticated', 'org-admin-08@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000946', 'authenticated', 'authenticated', 'hosp-admin2-08@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000947', 'authenticated', 'authenticated', 'org-b-admin-08@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000948', 'authenticated', 'authenticated', 'platform-08@pgtap.test', 'not-real', now(), now(), now());

insert into public.profiles (id, display_name, status)
values
  ('00000000-0000-4000-8000-000000000941', 'Member 08 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000942', 'Hosp Admin 08 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000943', 'Hosp Auditor 08 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000944', 'Org Admin 08 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000946', 'Hosp Admin2 08 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000947', 'Org B Admin 08 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000948', 'Platform 08 Ficticio', 'active');

insert into public.organizations (id, code, display_name, status)
values
  ('10000000-0000-4000-8000-000000000941', 'org-08-a', 'Instituicao 08 A', 'active'),
  ('10000000-0000-4000-8000-000000000942', 'org-08-b', 'Instituicao 08 B', 'active');

insert into public.hospitals (id, organization_id, code, display_name, status)
values
  ('20000000-0000-4000-8000-000000000941', '10000000-0000-4000-8000-000000000941', 'hospital-08-a1', 'Hospital 08 A1', 'active'),
  ('20000000-0000-4000-8000-000000000942', '10000000-0000-4000-8000-000000000941', 'hospital-08-a2', 'Hospital 08 A2', 'active'),
  ('20000000-0000-4000-8000-000000000944', '10000000-0000-4000-8000-000000000942', 'hospital-08-b1', 'Hospital 08 B1', 'active');

insert into public.organization_memberships (id, organization_id, user_id, status)
values
  ('30000000-0000-4000-8000-000000000941', '10000000-0000-4000-8000-000000000941', '00000000-0000-4000-8000-000000000941', 'active'),
  ('30000000-0000-4000-8000-000000000942', '10000000-0000-4000-8000-000000000941', '00000000-0000-4000-8000-000000000942', 'active'),
  ('30000000-0000-4000-8000-000000000943', '10000000-0000-4000-8000-000000000941', '00000000-0000-4000-8000-000000000943', 'active'),
  ('30000000-0000-4000-8000-000000000944', '10000000-0000-4000-8000-000000000941', '00000000-0000-4000-8000-000000000944', 'active'),
  ('30000000-0000-4000-8000-000000000946', '10000000-0000-4000-8000-000000000941', '00000000-0000-4000-8000-000000000946', 'active'),
  ('30000000-0000-4000-8000-000000000947', '10000000-0000-4000-8000-000000000942', '00000000-0000-4000-8000-000000000947', 'active');

insert into public.organization_membership_roles (organization_membership_id, role_id, status)
values
  ('30000000-0000-4000-8000-000000000944', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active'),
  ('30000000-0000-4000-8000-000000000947', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active');

insert into public.platform_role_assignments (user_id, role_id, status)
values
  ('00000000-0000-4000-8000-000000000948', (select id from public.roles where scope = 'platform' and code = 'platform_admin'), 'active');

insert into public.hospital_memberships (id, organization_id, hospital_id, organization_membership_id, status)
values
  ('40000000-0000-4000-8000-000000000941', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '30000000-0000-4000-8000-000000000941', 'active'),
  ('40000000-0000-4000-8000-000000000942', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '30000000-0000-4000-8000-000000000942', 'active'),
  ('40000000-0000-4000-8000-000000000943', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '30000000-0000-4000-8000-000000000943', 'active'),
  ('40000000-0000-4000-8000-000000000946', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000942', '30000000-0000-4000-8000-000000000946', 'active');

insert into public.hospital_membership_roles (hospital_membership_id, role_id, status)
values
  ('40000000-0000-4000-8000-000000000941', (select id from public.roles where scope = 'hospital' and code = 'member'), 'active'),
  ('40000000-0000-4000-8000-000000000942', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active'),
  ('40000000-0000-4000-8000-000000000943', (select id from public.roles where scope = 'hospital' and code = 'auditor'), 'active'),
  ('40000000-0000-4000-8000-000000000946', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active');

-- Estrutura fisica ficticia (Sprint 05, inserida como owner) ------------------
insert into public.hospital_units (id, organization_id, hospital_id, code, display_name, status)
values
  ('51000000-0000-4000-8000-000000000941', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', 'unidade-08-a1', 'Unidade 08 A1', 'active'),
  ('51000000-0000-4000-8000-000000000943', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000942', 'unidade-08-a2', 'Unidade 08 A2', 'active');

insert into public.hospital_sectors (id, organization_id, hospital_id, unit_id, code, display_name, status)
values
  ('52000000-0000-4000-8000-000000000941', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '51000000-0000-4000-8000-000000000941', 'setor-08-a1', 'Setor 08 A1', 'active'),
  ('52000000-0000-4000-8000-000000000943', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000942', '51000000-0000-4000-8000-000000000943', 'setor-08-a2', 'Setor 08 A2', 'active');

insert into public.hospital_beds (id, organization_id, hospital_id, sector_id, code, display_name, status)
values
  ('53000000-0000-4000-8000-000000000941', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '52000000-0000-4000-8000-000000000941', 'leito-08-a1-01', 'Leito 08 A1-01', 'active'),
  ('53000000-0000-4000-8000-000000000942', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '52000000-0000-4000-8000-000000000941', 'leito-08-a1-02', 'Leito 08 A1-02', 'active'),
  ('53000000-0000-4000-8000-000000000943', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000942', '52000000-0000-4000-8000-000000000943', 'leito-08-a2-01', 'Leito 08 A2-01', 'active'),
  ('53000000-0000-4000-8000-000000000945', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '52000000-0000-4000-8000-000000000941', 'leito-08-a1-03', 'Leito 08 A1-03', 'inactive');

-- Paciente/episodios ficticios (Sprint 07, inseridos como owner) -------------
insert into public.hospital_patients (id, organization_id, hospital_id, full_name, management_ref)
values
  ('50000000-0000-4000-8000-000000000941', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', 'Paciente 08 A1 Ficticio', 'dddd0000dddd0000dddd0000dddd0941');

insert into public.care_episodes (id, organization_id, hospital_id, patient_id, status, management_ref)
values
  ('60000000-0000-4000-8000-000000000941', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '50000000-0000-4000-8000-000000000941', 'open', 'eeee0000eeee0000eeee0000eeee0941'),
  ('60000000-0000-4000-8000-000000000942', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '50000000-0000-4000-8000-000000000941', 'open', 'eeee0000eeee0000eeee0000eeee0942');

insert into public.care_episodes (id, organization_id, hospital_id, patient_id, status, opened_at, closed_at, opened_by, closed_by, management_ref)
values
  ('60000000-0000-4000-8000-000000000949', '10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '50000000-0000-4000-8000-000000000941', 'closed', now() - interval '10 days', now() - interval '9 days', '00000000-0000-4000-8000-000000000942', '00000000-0000-4000-8000-000000000942', 'eeee0000eeee0000eeee0000eeee0949');

-- === Assercoes estruturais (como owner) =======================================

select has_table('public', 'bed_occupancies', 'bed_occupancies existe');
select ok((select relrowsecurity from pg_class where relname = 'bed_occupancies' and relnamespace = 'public'::regnamespace), 'RLS habilitado em bed_occupancies');

select table_privs_are('public', 'bed_occupancies', 'authenticated', ARRAY['SELECT'], 'authenticated possui somente SELECT de tabela em bed_occupancies');
select table_privs_are('public', 'bed_occupancies', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em bed_occupancies');
select ok(not has_table_privilege('authenticated', 'public.bed_occupancies', 'DELETE'), 'authenticated nao possui DELETE em bed_occupancies');

select ok(has_column_privilege('authenticated', 'public.bed_occupancies', 'episode_id', 'INSERT'), 'INSERT de coluna concedido para episode_id');
select ok(has_column_privilege('authenticated', 'public.bed_occupancies', 'bed_id', 'INSERT'), 'INSERT de coluna concedido para bed_id');
select ok(not has_column_privilege('authenticated', 'public.bed_occupancies', 'management_ref', 'INSERT'), 'INSERT de coluna NEGADO para management_ref');
select ok(not has_column_privilege('authenticated', 'public.bed_occupancies', 'assigned_by', 'INSERT'), 'INSERT de coluna NEGADO para assigned_by (trigger/default)');
select ok(has_column_privilege('authenticated', 'public.bed_occupancies', 'ended_at', 'UPDATE'), 'UPDATE de coluna concedido para ended_at');
select ok(not has_column_privilege('authenticated', 'public.bed_occupancies', 'ended_by', 'UPDATE'), 'UPDATE de coluna NEGADO para ended_by (exclusivamente trigger-managed)');
select ok(not has_column_privilege('authenticated', 'public.bed_occupancies', 'started_at', 'UPDATE'), 'UPDATE de coluna NEGADO para started_at');
select ok(not has_column_privilege('authenticated', 'public.bed_occupancies', 'bed_id', 'UPDATE'), 'UPDATE de coluna NEGADO para bed_id (transferencia so via encerrar+criar)');

select ok(exists (select 1 from pg_constraint where conname = 'bed_occupancies_episode_hospital_fk'), 'FK composta ocupacao -> episodio do MESMO hospital existe');
select ok(exists (select 1 from pg_constraint where conname = 'bed_occupancies_bed_hospital_fk'), 'FK composta ocupacao -> leito do MESMO hospital existe');
select ok(exists (select 1 from pg_constraint where conname = 'hospital_beds_id_hospital_unique'), 'unicidade aditiva (id, hospital_id) em hospital_beds existe');

select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'bed_occupancies_bed_active_unique'),
  'indice unico parcial: um leito nunca possui duas ocupacoes ativas'
);
select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'bed_occupancies_episode_active_unique'),
  'indice unico parcial: um episodio nunca ocupa dois leitos ativos'
);

select is(
  (
    select count(*)::integer
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_private'
      and p.proname in (
        'enforce_bed_occupancy_episode_open',
        'enforce_bed_occupancy_bed_active',
        'block_ended_bed_occupancy_mutation',
        'set_bed_occupancy_release_fields',
        'block_bed_deactivation_while_occupied'
      )
      and p.prosecdef
  ),
  0,
  'nenhuma funcao de integridade de ocupacao e SECURITY DEFINER'
);

select is(
  (
    select p.prosecdef
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'transfer_episode_bed'
  ),
  false,
  'transfer_episode_bed e SECURITY INVOKER'
);

select is(
  (select count(*)::integer from public.permissions where code in ('bed_occupancy.read', 'bed_occupancy.manage')),
  4,
  'exatamente quatro permissoes de ocupacao semeadas (dois pares, dois escopos)'
);

select is(
  (
    select count(*)::integer
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    join public.roles r on r.id = rp.role_id
    where p.code like 'bed_occupancy.%'
      and r.code = 'member'
  ),
  0,
  'member nao recebe nenhuma permissao de ocupacao'
);

-- === A partir daqui, tudo roda estritamente como authenticated ===============
set local role authenticated;

-- Cenario: member -> nenhuma leitura, nenhuma capacidade, insert negado.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000941', true);
select is((select count(*)::integer from public.bed_occupancies), 0, 'member nao enxerga nenhuma ocupacao (nao ha dado ainda)');
select results_eq(
  $$ select can_read_bed_occupancy, can_manage_bed_occupancy from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000941') $$,
  $$ values (false, false) $$,
  'member: as duas capacidades de ocupacao sao negadas'
);
-- member nao possui care_episodes.read nem hospital_structure.read: os
-- triggers de integridade (que rodam ANTES da checagem RLS de INSERT em
-- bed_occupancies) ja veem o episodio/leito como invisiveis sob RLS e
-- rejeitam com check_violation, antes mesmo de a policy de bed_occupancy.manage
-- ser avaliada. Vinculo invisivel equivale a vinculo inexistente (mesmo
-- principio fail-closed das Sprints 05/07); o resultado pratico e identico:
-- member nunca consegue atribuir leito.
select throws_ok(
  $$ insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
     values ('10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '60000000-0000-4000-8000-000000000941', '53000000-0000-4000-8000-000000000941') $$,
  '23514',
  null,
  'member nao atribui leito (episodio/leito invisiveis sob RLS antes mesmo da checagem de bed_occupancy.manage)'
);

-- Cenario: auditor hospitalar -> leitura sim, mutacao nao.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000943', true);
select results_eq(
  $$ select can_read_bed_occupancy, can_manage_bed_occupancy from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000941') $$,
  $$ values (true, false) $$,
  'auditor: leitura sim, gestao nao, na capacidade de ocupacao'
);
select throws_ok(
  $$ insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
     values ('10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '60000000-0000-4000-8000-000000000941', '53000000-0000-4000-8000-000000000941') $$,
  '42501',
  null,
  'auditor nao atribui leito (RLS nega insert)'
);

-- Cenario: hospital_admin -> gestao completa dentro do proprio hospital.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000942', true);
select results_eq(
  $$ select can_read_bed_occupancy, can_manage_bed_occupancy from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000941') $$,
  $$ values (true, true) $$,
  'hospital_admin: leitura e gestao na capacidade de ocupacao'
);

-- Leito inativo rejeita nova ocupacao.
select throws_ok(
  $$ insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
     values ('10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '60000000-0000-4000-8000-000000000941', '53000000-0000-4000-8000-000000000945') $$,
  '23514',
  null,
  'leito inativo rejeita nova ocupacao'
);

-- Episodio fechado rejeita nova ocupacao.
select throws_ok(
  $$ insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
     values ('10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '60000000-0000-4000-8000-000000000949', '53000000-0000-4000-8000-000000000941') $$,
  '23514',
  null,
  'episodio fechado rejeita nova ocupacao'
);

-- Episodio aberto + leito ativo: atribuicao aceita.
select lives_ok(
  $$ insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
     values ('10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '60000000-0000-4000-8000-000000000941', '53000000-0000-4000-8000-000000000941') $$,
  'episodio aberto aceita leito ativo (atribuicao)'
);
select is(
  (select count(*)::integer from public.bed_occupancies where bed_id = '53000000-0000-4000-8000-000000000941' and ended_at is null),
  1,
  'leito 941 possui uma ocupacao ativa apos a atribuicao'
);
select is(
  (select assigned_by from public.bed_occupancies where bed_id = '53000000-0000-4000-8000-000000000941' and ended_at is null),
  '00000000-0000-4000-8000-000000000942'::uuid,
  'assigned_by e definido automaticamente a partir de auth.uid()'
);

-- Um leito nunca possui duas ocupacoes ativas simultaneas (outro episodio).
select throws_ok(
  $$ insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
     values ('10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '60000000-0000-4000-8000-000000000942', '53000000-0000-4000-8000-000000000941') $$,
  '23505',
  null,
  'um leito nao possui duas ocupacoes ativas simultaneas'
);

-- Um episodio nunca ocupa dois leitos ativos simultaneamente.
select throws_ok(
  $$ insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
     values ('10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '60000000-0000-4000-8000-000000000941', '53000000-0000-4000-8000-000000000942') $$,
  '23505',
  null,
  'um episodio nao ocupa dois leitos ativos simultaneamente'
);

-- Referencias opacas seguem o formato de 32 hex.
select is(
  (select count(*)::integer from public.bed_occupancies where management_ref !~ '^[0-9a-f]{32}$'),
  0,
  'todas as referencias opacas de ocupacao seguem o formato de 32 hex'
);

-- Transferencia atomica: encerra a origem e abre o destino em uma unica operacao.
select lives_ok(
  $$ select * from public.transfer_episode_bed('60000000-0000-4000-8000-000000000941', '53000000-0000-4000-8000-000000000942') $$,
  'transferencia de leito executa com sucesso'
);
select is(
  (select count(*)::integer from public.bed_occupancies where bed_id = '53000000-0000-4000-8000-000000000941' and ended_at is null),
  0,
  'transferencia encerra a ocupacao de origem (leito de origem fica livre)'
);
select is(
  (
    select ended_at is not null and ended_by is not null
    from public.bed_occupancies
    where bed_id = '53000000-0000-4000-8000-000000000941' and episode_id = '60000000-0000-4000-8000-000000000941'
  ),
  true,
  'transferencia define ended_at/ended_by automaticamente na ocupacao de origem'
);
select is(
  (select count(*)::integer from public.bed_occupancies where bed_id = '53000000-0000-4000-8000-000000000942' and episode_id = '60000000-0000-4000-8000-000000000941' and ended_at is null),
  1,
  'transferencia abre a ocupacao no leito de destino'
);
select is(
  (select count(*)::integer from public.bed_occupancies where episode_id = '60000000-0000-4000-8000-000000000941'),
  2,
  'historico da ocupacao permanece apos a transferencia (origem + destino)'
);

-- Ocupacao encerrada e imutavel: nenhuma alteracao posterior e permitida,
-- nem mesmo tentar reabrir (voltar ended_at para null).
select throws_ok(
  $$ update public.bed_occupancies set ended_at = null
     where bed_id = '53000000-0000-4000-8000-000000000941' and episode_id = '60000000-0000-4000-8000-000000000941' $$,
  '23P05',
  null,
  'ocupacao encerrada nao pode ser reaberta'
);
select throws_ok(
  $$ update public.bed_occupancies set ended_at = now()
     where bed_id = '53000000-0000-4000-8000-000000000941' and episode_id = '60000000-0000-4000-8000-000000000941' $$,
  '23P05',
  null,
  'ocupacao encerrada nao pode ser alterada de nenhuma outra forma'
);

-- Liberacao encerra a ocupacao ativa corrente.
select lives_ok(
  $$ update public.bed_occupancies set ended_at = now()
     where bed_id = '53000000-0000-4000-8000-000000000942' and episode_id = '60000000-0000-4000-8000-000000000941' and ended_at is null $$,
  'liberacao de leito executa com sucesso'
);
select is(
  (select count(*)::integer from public.bed_occupancies where bed_id = '53000000-0000-4000-8000-000000000942' and ended_at is null),
  0,
  'liberacao encerra a ocupacao ativa (leito fica livre)'
);
select is(
  (select ended_by is not null from public.bed_occupancies where bed_id = '53000000-0000-4000-8000-000000000942' and episode_id = '60000000-0000-4000-8000-000000000941'),
  true,
  'ended_by e definido automaticamente por trigger na liberacao, mesmo sem grant de UPDATE nessa coluna'
);

-- Leito liberado aceita nova atribuicao (para outro episodio do mesmo paciente).
select lives_ok(
  $$ insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
     values ('10000000-0000-4000-8000-000000000941', '20000000-0000-4000-8000-000000000941', '60000000-0000-4000-8000-000000000942', '53000000-0000-4000-8000-000000000942') $$,
  'leito liberado aceita nova atribuicao para outro episodio'
);

-- Leito ocupado nao pode ser desativado.
select throws_ok(
  $$ update public.hospital_beds set status = 'inactive' where id = '53000000-0000-4000-8000-000000000942' $$,
  '23P06',
  null,
  'leito nao pode ser desativado enquanto ocupado'
);
-- Leito livre (941, ja liberado acima) pode ser desativado normalmente.
select lives_ok(
  $$ update public.hospital_beds set status = 'inactive' where id = '53000000-0000-4000-8000-000000000941' $$,
  'leito livre pode ser desativado normalmente'
);

-- Sem DELETE em nenhuma circunstancia.
select throws_ok(
  $$ delete from public.bed_occupancies where bed_id = '53000000-0000-4000-8000-000000000942' $$,
  '42501',
  null,
  'authenticated nao possui DELETE em bed_occupancies'
);

-- Referencia opaca conhecida sem o hospital correto nao concede acesso.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000946', true);
select is(
  (select count(*)::integer from public.bed_occupancies where hospital_id = '20000000-0000-4000-8000-000000000941'),
  0,
  'hospital_admin do A2 nao enxerga ocupacoes do A1 (isolamento hospital)'
);

-- Cenario: capacidades para organization_admin e platform_admin.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000944', true);
select results_eq(
  $$ select can_read_bed_occupancy, can_manage_bed_occupancy from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000941') $$,
  $$ values (true, true) $$,
  'organization_admin: leitura e gestao na capacidade de ocupacao'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000948', true);
select results_eq(
  $$ select can_read_bed_occupancy, can_manage_bed_occupancy from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000941') $$,
  $$ values (false, false) $$,
  'platform_admin: capacidade de ocupacao negada (sem bypass)'
);

-- Isolamento cross-organization: org_b_admin nao enxerga nada da organizacao A.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000947', true);
select is(
  (select count(*)::integer from public.bed_occupancies),
  0,
  'organization_admin de outra organizacao nao enxerga nenhuma ocupacao (isolamento organizacao)'
);

-- Cenario: as consultas executam como authenticated.
select is(
  (select current_user)::text,
  'authenticated',
  'as consultas de ocupacao executam como authenticated'
);

select * from finish();

rollback;
