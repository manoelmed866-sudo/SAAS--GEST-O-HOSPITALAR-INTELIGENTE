-- Sprint 10 - Sinais vitais e monitorizacao clinica sob RLS real
--
-- Responsabilidade:
-- Comprovar, como authenticated e sob RLS, que public.vital_sign_records e
-- fail-closed e append-only: leitura somente com vital_signs.read, insercao
-- somente com vital_signs.manage, isolamento entre hospitais e organizacoes,
-- FK composta episodio/paciente/hospital, FK composta self-referencial de
-- correcao restrita ao mesmo paciente/episodio/hospital, invariantes de
-- ciclo de vida (episodio aberto aceita, fechado rejeita; ao menos um
-- parametro; faixas de plausibilidade tecnica de cada parametro; PAS >=
-- PAD; recorded_at nao antecede a abertura do episodio nem excede o futuro
-- alem da tolerancia), imutabilidade ESTRUTURAL (nenhum UPDATE, nenhum
-- DELETE, mesmo alem dos grants ja ausentes), grants minimos e capacidades
-- efetivas estendidas com os dois novos booleanos.
--
-- Estrategia anti-contaminacao:
-- Cada cenario usa entidades proprias ja inseridas no estado final desejado.
-- UUIDs deterministicos reservados a este teste (faixa ...960-969).
--
-- Limites:
-- - Nenhum dado real, paciente real ou senha real.
-- - Nenhum service role; toda avaliacao comportamental roda como authenticated.
-- - Transacional com rollback: nada persiste no banco local.

begin;

select * from no_plan();

-- Identidades ficticias -------------------------------------------------------
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0000-4000-8000-000000000961', 'authenticated', 'authenticated', 'member-10@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000962', 'authenticated', 'authenticated', 'hosp-admin-10@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000963', 'authenticated', 'authenticated', 'hosp-auditor-10@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000964', 'authenticated', 'authenticated', 'org-admin-10@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000966', 'authenticated', 'authenticated', 'hosp-admin2-10@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000967', 'authenticated', 'authenticated', 'org-b-admin-10@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000968', 'authenticated', 'authenticated', 'platform-10@pgtap.test', 'not-real', now(), now(), now());

insert into public.profiles (id, display_name, status)
values
  ('00000000-0000-4000-8000-000000000961', 'Member 10 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000962', 'Hosp Admin 10 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000963', 'Hosp Auditor 10 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000964', 'Org Admin 10 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000966', 'Hosp Admin2 10 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000967', 'Org B Admin 10 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000968', 'Platform 10 Ficticio', 'active');

insert into public.organizations (id, code, display_name, status)
values
  ('10000000-0000-4000-8000-000000000961', 'org-10-a', 'Instituicao 10 A', 'active'),
  ('10000000-0000-4000-8000-000000000962', 'org-10-b', 'Instituicao 10 B', 'active');

insert into public.hospitals (id, organization_id, code, display_name, status)
values
  ('20000000-0000-4000-8000-000000000961', '10000000-0000-4000-8000-000000000961', 'hospital-10-a1', 'Hospital 10 A1', 'active'),
  ('20000000-0000-4000-8000-000000000962', '10000000-0000-4000-8000-000000000961', 'hospital-10-a2', 'Hospital 10 A2', 'active'),
  ('20000000-0000-4000-8000-000000000964', '10000000-0000-4000-8000-000000000962', 'hospital-10-b1', 'Hospital 10 B1', 'active');

insert into public.organization_memberships (id, organization_id, user_id, status)
values
  ('30000000-0000-4000-8000-000000000961', '10000000-0000-4000-8000-000000000961', '00000000-0000-4000-8000-000000000961', 'active'),
  ('30000000-0000-4000-8000-000000000962', '10000000-0000-4000-8000-000000000961', '00000000-0000-4000-8000-000000000962', 'active'),
  ('30000000-0000-4000-8000-000000000963', '10000000-0000-4000-8000-000000000961', '00000000-0000-4000-8000-000000000963', 'active'),
  ('30000000-0000-4000-8000-000000000964', '10000000-0000-4000-8000-000000000961', '00000000-0000-4000-8000-000000000964', 'active'),
  ('30000000-0000-4000-8000-000000000966', '10000000-0000-4000-8000-000000000961', '00000000-0000-4000-8000-000000000966', 'active'),
  ('30000000-0000-4000-8000-000000000967', '10000000-0000-4000-8000-000000000962', '00000000-0000-4000-8000-000000000967', 'active');

insert into public.organization_membership_roles (organization_membership_id, role_id, status)
values
  ('30000000-0000-4000-8000-000000000964', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active'),
  ('30000000-0000-4000-8000-000000000967', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active');

insert into public.platform_role_assignments (user_id, role_id, status)
values
  ('00000000-0000-4000-8000-000000000968', (select id from public.roles where scope = 'platform' and code = 'platform_admin'), 'active');

insert into public.hospital_memberships (id, organization_id, hospital_id, organization_membership_id, status)
values
  ('40000000-0000-4000-8000-000000000961', '10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '30000000-0000-4000-8000-000000000961', 'active'),
  ('40000000-0000-4000-8000-000000000962', '10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '30000000-0000-4000-8000-000000000962', 'active'),
  ('40000000-0000-4000-8000-000000000963', '10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '30000000-0000-4000-8000-000000000963', 'active'),
  ('40000000-0000-4000-8000-000000000966', '10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000962', '30000000-0000-4000-8000-000000000966', 'active');

insert into public.hospital_membership_roles (hospital_membership_id, role_id, status)
values
  ('40000000-0000-4000-8000-000000000961', (select id from public.roles where scope = 'hospital' and code = 'member'), 'active'),
  ('40000000-0000-4000-8000-000000000962', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active'),
  ('40000000-0000-4000-8000-000000000963', (select id from public.roles where scope = 'hospital' and code = 'auditor'), 'active'),
  ('40000000-0000-4000-8000-000000000966', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active');

-- Paciente/episodios ficticios (Sprint 07, inseridos como owner) -------------
insert into public.hospital_patients (id, organization_id, hospital_id, full_name, management_ref)
values
  ('50000000-0000-4000-8000-000000000961', '10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', 'Paciente 10 A1 Ficticio', 'ffff0000ffff0000ffff0000ffff0961');

insert into public.care_episodes (id, organization_id, hospital_id, patient_id, status, opened_at, management_ref)
values
  ('60000000-0000-4000-8000-000000000961', '10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', 'open', now() - interval '2 days', 'aaaa1111aaaa1111aaaa1111aaaa0961');

insert into public.care_episodes (id, organization_id, hospital_id, patient_id, status, opened_at, closed_at, opened_by, closed_by, management_ref)
values
  ('60000000-0000-4000-8000-000000000969', '10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', 'closed', now() - interval '10 days', now() - interval '9 days', '00000000-0000-4000-8000-000000000962', '00000000-0000-4000-8000-000000000962', 'aaaa1111aaaa1111aaaa1111aaaa0969');

-- === Assercoes estruturais (como owner) =======================================

select has_table('public', 'vital_sign_records', 'vital_sign_records existe');
select ok((select relrowsecurity from pg_class where relname = 'vital_sign_records' and relnamespace = 'public'::regnamespace), 'RLS habilitado em vital_sign_records');

-- has_table_privilege('INSERT') so retorna true quando o papel pode inserir
-- SEM especificar lista de colunas (grant na tabela inteira ou em todas as
-- colunas). Como o INSERT aqui e concedido apenas por coluna (id,
-- management_ref e recorded_by ficam de fora), o nivel de TABELA continua
-- mostrando somente SELECT - o INSERT real e comprovado adiante via
-- has_column_privilege e via insercoes de fato.
select table_privs_are('public', 'vital_sign_records', 'authenticated', ARRAY['SELECT'], 'authenticated possui apenas SELECT no nivel de tabela em vital_sign_records (INSERT e somente por coluna)');
select table_privs_are('public', 'vital_sign_records', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em vital_sign_records');
select ok(not has_table_privilege('authenticated', 'public.vital_sign_records', 'DELETE'), 'authenticated nao possui DELETE em vital_sign_records');
select ok(not has_table_privilege('authenticated', 'public.vital_sign_records', 'UPDATE'), 'authenticated nao possui UPDATE em vital_sign_records');

select ok(has_column_privilege('authenticated', 'public.vital_sign_records', 'episode_id', 'INSERT'), 'INSERT de coluna concedido para episode_id');
select ok(has_column_privilege('authenticated', 'public.vital_sign_records', 'recorded_at', 'INSERT'), 'INSERT de coluna concedido para recorded_at');
select ok(has_column_privilege('authenticated', 'public.vital_sign_records', 'corrects_record_id', 'INSERT'), 'INSERT de coluna concedido para corrects_record_id');
select ok(not has_column_privilege('authenticated', 'public.vital_sign_records', 'management_ref', 'INSERT'), 'INSERT de coluna NEGADO para management_ref');
select ok(not has_column_privilege('authenticated', 'public.vital_sign_records', 'recorded_by', 'INSERT'), 'INSERT de coluna NEGADO para recorded_by (default auth.uid())');

select ok(exists (select 1 from pg_constraint where conname = 'vital_sign_records_episode_patient_hospital_fk'), 'FK composta registro -> episodio/paciente do MESMO hospital existe');
select ok(exists (select 1 from pg_constraint where conname = 'vital_sign_records_corrects_record_patient_episode_hospital_fk'), 'FK composta self-referencial de correcao existe');
select ok(exists (select 1 from pg_constraint where conname = 'vital_sign_records_at_least_one_parameter'), 'constraint de "ao menos um parametro" existe');
select ok(
  exists (select 1 from pg_class where relname = 'vital_sign_records_corrects_record_id_unique' and relkind = 'i'),
  '(hardening pre-merge) indice unico parcial de corrects_record_id existe (cadeia linear, sem bifurcacao)'
);

select is(
  (
    select count(*)::integer
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_private'
      and p.proname in (
        'enforce_vital_sign_episode_open',
        'enforce_vital_sign_recorded_at_bounds',
        'block_vital_sign_record_mutation'
      )
      and p.prosecdef
  ),
  0,
  'nenhuma funcao de integridade de sinais vitais e SECURITY DEFINER'
);

select is(
  (select count(*)::integer from public.permissions where code in ('vital_signs.read', 'vital_signs.manage')),
  4,
  'exatamente quatro permissoes de sinais vitais semeadas (dois pares, dois escopos)'
);

select is(
  (
    select count(*)::integer
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    join public.roles r on r.id = rp.role_id
    where p.code like 'vital_signs.%'
      and r.code = 'member'
  ),
  0,
  'member nao recebe nenhuma permissao de sinais vitais'
);

-- === A partir daqui, tudo roda estritamente como authenticated ===============
set local role authenticated;

-- Cenario: member -> nenhuma leitura, nenhuma capacidade, insert negado.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000961', true);
select is((select count(*)::integer from public.vital_sign_records), 0, 'member nao enxerga nenhum sinal vital (nao ha dado ainda)');
select results_eq(
  $$ select can_read_vital_signs, can_manage_vital_signs from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000961') $$,
  $$ values (false, false) $$,
  'member: as duas capacidades de sinais vitais sao negadas'
);
-- member nao possui care_episodes.read: o trigger de integridade (que roda
-- ANTES da checagem RLS de INSERT) ja ve o episodio como invisivel sob RLS e
-- rejeita com check_violation, antes mesmo da policy de vital_signs.manage
-- ser avaliada (mesmo principio fail-closed das Sprints 07/08).
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 86) $$,
  '23514',
  null,
  'member nao registra sinal vital (episodio invisivel sob RLS antes mesmo da checagem de vital_signs.manage)'
);

-- Cenario: auditor hospitalar -> leitura sim, insercao nao.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000963', true);
select results_eq(
  $$ select can_read_vital_signs, can_manage_vital_signs from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000961') $$,
  $$ values (true, false) $$,
  'auditor: leitura sim, gestao nao, na capacidade de sinais vitais'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 86) $$,
  '42501',
  null,
  'auditor nao registra sinal vital (RLS nega insert)'
);

-- Cenario: hospital_admin -> gestao completa dentro do proprio hospital.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000962', true);
select results_eq(
  $$ select can_read_vital_signs, can_manage_vital_signs from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000961') $$,
  $$ values (true, true) $$,
  'hospital_admin: leitura e gestao na capacidade de sinais vitais'
);

-- Registro completamente vazio e bloqueado.
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now()) $$,
  '23514',
  null,
  'registro sem nenhum parametro e rejeitado'
);

-- Episodio fechado rejeita novo registro.
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000969', now(), 86) $$,
  '23514',
  null,
  'episodio fechado rejeita novo registro de sinais vitais'
);

-- recorded_at anterior a abertura do episodio e rejeitado.
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now() - interval '5 days', 86) $$,
  '23514',
  null,
  'recorded_at anterior a abertura do episodio e rejeitado'
);

-- recorded_at no futuro alem da tolerancia e rejeitado.
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now() + interval '1 hour', 86) $$,
  '23514',
  null,
  'recorded_at no futuro alem da tolerancia tecnica e rejeitado'
);

-- Faixas de plausibilidade tecnica de cada parametro.
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, systolic_bp_mm_hg)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 10) $$,
  '23514', null, 'PAS abaixo do limite tecnico e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, diastolic_bp_mm_hg)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 5) $$,
  '23514', null, 'PAD abaixo do limite tecnico e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, systolic_bp_mm_hg, diastolic_bp_mm_hg)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 80, 90) $$,
  '23514', null, 'PAS menor que PAD e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, mean_arterial_pressure_mm_hg)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 10) $$,
  '23514', null, 'PAM fora do limite tecnico e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 400) $$,
  '23514', null, 'FC acima do limite tecnico e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, respiratory_rate_rpm)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 0) $$,
  '23514', null, 'FR abaixo do limite tecnico e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, oxygen_saturation_percent)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 150) $$,
  '23514', null, 'SpO2 acima de 100 e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, temperature_celsius)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 50) $$,
  '23514', null, 'temperatura acima do limite tecnico e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, capillary_glucose_mg_dl)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 5) $$,
  '23514', null, 'glicemia abaixo do limite tecnico e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, pain_score)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 11) $$,
  '23514', null, 'dor acima de 10 e rejeitada'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, glasgow_total)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 2) $$,
  '23514', null, 'Glasgow abaixo de 3 e rejeitado'
);

-- Nota tecnica: id, management_ref e recorded_by NUNCA recebem grant de
-- INSERT (defesa contra spoofing - secao 1 da migration). Por isso, do
-- ponto de vista de "authenticated", os testes abaixo nunca especificam
-- essas colunas; capturam o id gerado pelo banco via bloco DO + RETURNING +
-- set_config (GUC de sessao), e o reaproveitam nos passos seguintes via
-- current_setting(). A tentativa de auto-referencia (corrects_record_id
-- apontando para o proprio id) so e alcancavel especificando "id"
-- explicitamente, o que exige privilegio de owner; esse caso e coberto mais
-- adiante, na secao que ja roda como owner (reset role).

-- Registro parcial (somente glicemia) e aceito e recorded_by e automatico.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, capillary_glucose_mg_dl)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now() - interval '1 hour', 126)
       returning id into v_id;
       perform set_config('pgtap.rec_partial', v_id::text, true);
     end;
     $body$ $$,
  'registro parcial (somente glicemia) e aceito'
);
select is(
  (select recorded_by from public.vital_sign_records where id = current_setting('pgtap.rec_partial')::uuid),
  '00000000-0000-4000-8000-000000000962'::uuid,
  'recorded_by e definido automaticamente a partir de auth.uid()'
);
select is(
  (select systolic_bp_mm_hg is null and diastolic_bp_mm_hg is null from public.vital_sign_records where id = current_setting('pgtap.rec_partial')::uuid),
  true,
  'campos nao informados permanecem null (registro parcial nao inventa valor)'
);

-- Conjunto completo aceito.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, systolic_bp_mm_hg, diastolic_bp_mm_hg, heart_rate_bpm, respiratory_rate_rpm, oxygen_saturation_percent, temperature_celsius, capillary_glucose_mg_dl, pain_score, glasgow_total)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 118, 72, 86, 18, 97, 36.7, 126, 2, 15)
       returning id into v_id;
       perform set_config('pgtap.rec_full', v_id::text, true);
     end;
     $body$ $$,
  'conjunto completo de sinais vitais e aceito'
);

-- Correcao valida: aponta para um registro anterior do MESMO episodio/paciente/hospital.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm, corrects_record_id)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 88, current_setting('pgtap.rec_full')::uuid)
       returning id into v_id;
       perform set_config('pgtap.rec_correction', v_id::text, true);
     end;
     $body$ $$,
  'correcao valida (mesmo paciente/episodio/hospital) e aceita'
);
select is(
  (select heart_rate_bpm from public.vital_sign_records where id = current_setting('pgtap.rec_full')::uuid),
  86,
  'o registro original permanece integralmente preservado apos a correcao'
);

-- === Hardening pre-merge: cadeia de correcao (A -> B -> C) e proibicao de
-- bifurcacao (A -> B e A -> C) via indice unico parcial em corrects_record_id.

-- Cadeia linear A -> B -> C: rec_correction (B) recebe uma segunda correcao
-- (C), permanecendo integramente permitido (cada registro so tem UMA
-- correcao direta apontando para ele).
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm, corrects_record_id)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 78, current_setting('pgtap.rec_correction')::uuid)
       returning id into v_id;
       perform set_config('pgtap.rec_correction2', v_id::text, true);
     end;
     $body$ $$,
  'cadeia linear de correcao (C corrige B, que corrige A) e aceita'
);
select is(
  (select heart_rate_bpm from public.vital_sign_records where id = current_setting('pgtap.rec_correction')::uuid),
  88,
  'o registro intermediario (B) permanece integralmente preservado apos ser corrigido por C'
);

-- Bifurcacao rejeitada: uma segunda correcao DIRETA para o MESMO registro
-- (rec_full / A) ja corrigido por rec_correction (B) e rejeitada pelo indice
-- unico parcial em corrects_record_id.
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm, corrects_record_id)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 90, current_setting('pgtap.rec_full')::uuid) $$,
  '23505',
  null,
  'bifurcacao de correcao (segunda correcao direta apontando para o mesmo registro) e rejeitada'
);

-- Correcao cross-hospital rejeitada: corrects_record_id de outro hospital.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000966', true);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.hospital_patients (organization_id, hospital_id, full_name)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000962', 'Paciente 10 A2 Ficticio')
       returning id into v_id;
       perform set_config('pgtap.patient_a2', v_id::text, true);
     end;
     $body$ $$,
  'seed: paciente ficticio do hospital A2'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.care_episodes (organization_id, hospital_id, patient_id)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000962', current_setting('pgtap.patient_a2')::uuid)
       returning id into v_id;
       perform set_config('pgtap.episode_a2', v_id::text, true);
     end;
     $body$ $$,
  'seed: episodio ficticio aberto no hospital A2'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000962', current_setting('pgtap.patient_a2')::uuid, current_setting('pgtap.episode_a2')::uuid, now(), 90)
       returning id into v_id;
       perform set_config('pgtap.rec_a2', v_id::text, true);
     end;
     $body$ $$,
  'seed: registro ficticio no hospital A2'
);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000962', true);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm, corrects_record_id)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 88, current_setting('pgtap.rec_a2')::uuid) $$,
  '23503',
  null,
  'correcao cross-hospital e rejeitada pela FK composta self-referencial'
);

-- Registro-alvo dedicado aos testes de isolamento cross-tenant abaixo (nunca
-- reutiliza rec_full/rec_correction: ambos ja possuem uma correcao direta, e
-- o indice unico parcial de corrects_record_id rejeitaria qualquer segunda
-- tentativa com 23505 antes mesmo de a FK composta ser avaliada, mascarando
-- o cenario que estes testes realmente comprovam).
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 82)
       returning id into v_id;
       perform set_config('pgtap.rec_fk_isolation_target', v_id::text, true);
     end;
     $body$ $$,
  'seed: registro ficticio dedicado aos testes de isolamento cross-tenant da FK composta de correcao'
);

-- Correcao cross-patient rejeitada: mesmo hospital, patient_id divergente do registro original.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.hospital_patients (organization_id, hospital_id, full_name)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', 'Paciente 10 A1 Segundo Ficticio')
       returning id into v_id;
       perform set_config('pgtap.patient_a1_second', v_id::text, true);
     end;
     $body$ $$,
  'seed: segundo paciente ficticio do hospital A1'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.care_episodes (organization_id, hospital_id, patient_id)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', current_setting('pgtap.patient_a1_second')::uuid)
       returning id into v_id;
       perform set_config('pgtap.episode_a1_second', v_id::text, true);
     end;
     $body$ $$,
  'seed: episodio ficticio aberto do segundo paciente'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm, corrects_record_id)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', current_setting('pgtap.patient_a1_second')::uuid, current_setting('pgtap.episode_a1_second')::uuid, now(), 88, current_setting('pgtap.rec_fk_isolation_target')::uuid) $$,
  '23503',
  null,
  'correcao cross-patient e rejeitada pela FK composta self-referencial'
);

-- Correcao cross-episode rejeitada: mesmo paciente, episode_id divergente do registro original.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.care_episodes (organization_id, hospital_id, patient_id)
       values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961')
       returning id into v_id;
       perform set_config('pgtap.episode_a1_third', v_id::text, true);
     end;
     $body$ $$,
  'seed: segundo episodio ficticio aberto do primeiro paciente'
);
select throws_ok(
  $$ insert into public.vital_sign_records (organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm, corrects_record_id)
     values ('10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', current_setting('pgtap.episode_a1_third')::uuid, now(), 88, current_setting('pgtap.rec_fk_isolation_target')::uuid) $$,
  '23503',
  null,
  'correcao cross-episode e rejeitada pela FK composta self-referencial'
);

-- Referencias opacas seguem o formato de 32 hex.
select is(
  (select count(*)::integer from public.vital_sign_records where management_ref !~ '^[0-9a-f]{32}$'),
  0,
  'todas as referencias opacas de sinais vitais seguem o formato de 32 hex'
);

-- Sem UPDATE nem DELETE em nenhuma circunstancia (authenticated, sem grant).
select throws_ok(
  $$ update public.vital_sign_records set heart_rate_bpm = 100 where id = '70000000-0000-4000-8000-000000000962' $$,
  '42501',
  null,
  'authenticated nao possui UPDATE em vital_sign_records (sem grant algum)'
);
select throws_ok(
  $$ delete from public.vital_sign_records where id = '70000000-0000-4000-8000-000000000962' $$,
  '42501',
  null,
  'authenticated nao possui DELETE em vital_sign_records (sem grant algum)'
);

-- Isolamento hospitalar: hospital_admin2 do A2 nao enxerga sinais vitais do A1.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000966', true);
select is(
  (select count(*)::integer from public.vital_sign_records where hospital_id = '20000000-0000-4000-8000-000000000961'),
  0,
  'hospital_admin do A2 nao enxerga sinais vitais do A1 (isolamento hospital)'
);

-- Cenario: capacidades para organization_admin e platform_admin.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000964', true);
select results_eq(
  $$ select can_read_vital_signs, can_manage_vital_signs from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000961') $$,
  $$ values (true, true) $$,
  'organization_admin: leitura e gestao na capacidade de sinais vitais'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000968', true);
select results_eq(
  $$ select can_read_vital_signs, can_manage_vital_signs from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000961') $$,
  $$ values (false, false) $$,
  'platform_admin: capacidade de sinais vitais negada (sem bypass)'
);

-- Isolamento cross-organization: org_b_admin nao enxerga nada da organizacao A.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000967', true);
select is(
  (select count(*)::integer from public.vital_sign_records),
  0,
  'organization_admin de outra organizacao nao enxerga nenhum sinal vital (isolamento organizacao)'
);

-- === Imutabilidade estrutural: mesmo sem RLS/grants (bypassrls do owner), o
-- trigger BEFORE UPDATE/DELETE bloqueia incondicionalmente. ===================
reset role;
select throws_ok(
  $$ update public.vital_sign_records set heart_rate_bpm = 999 where id = current_setting('pgtap.rec_full')::uuid $$,
  '23P07',
  null,
  'imutabilidade estrutural: UPDATE e bloqueado pelo trigger mesmo para o owner'
);
select throws_ok(
  $$ delete from public.vital_sign_records where id = current_setting('pgtap.rec_full')::uuid $$,
  '23P07',
  null,
  'imutabilidade estrutural: DELETE e bloqueado pelo trigger mesmo para o owner'
);

-- Uma correcao nunca pode apontar para si mesma. So alcancavel especificando
-- "id" explicitamente (authenticated nao possui esse grant - secao 1 da
-- migration); testado aqui com privilegio de owner.
select throws_ok(
  $$ do $body$
     declare v_id uuid := gen_random_uuid();
     begin
       insert into public.vital_sign_records (id, organization_id, hospital_id, patient_id, episode_id, recorded_at, heart_rate_bpm, corrects_record_id)
       values (v_id, '10000000-0000-4000-8000-000000000961', '20000000-0000-4000-8000-000000000961', '50000000-0000-4000-8000-000000000961', '60000000-0000-4000-8000-000000000961', now(), 88, v_id);
     end;
     $body$ $$,
  '23514',
  null,
  'uma correcao nao pode apontar para si mesma'
);

-- Cenario: as consultas de sinais vitais executam como authenticated.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000962', true);
select is(
  (select current_user)::text,
  'authenticated',
  'as consultas de sinais vitais executam como authenticated'
);

select * from finish();

rollback;
