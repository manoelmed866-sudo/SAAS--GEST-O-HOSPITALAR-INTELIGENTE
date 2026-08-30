-- Sprint 07 - Paciente, episodio assistencial e evolucao clinica sob RLS real
--
-- Responsabilidade:
-- Comprovar, como authenticated e sob RLS, que as quatro tabelas do nucleo
-- clinico (hospital_patients, care_episodes, clinical_notes,
-- clinical_note_addenda) sao fail-closed: leitura somente com a permissao
-- *.read correspondente, mutacao somente com *.manage, isolamento entre
-- hospitais e organizacoes, FKs compostas de consistencia paciente/episodio/
-- hospital, ciclo de vida do episodio (abre aberto, fecha uma vez, nunca
-- reabre, nao fecha com rascunho pendente), ciclo de vida da evolucao
-- (rascunho editavel, finalizada imutavel, nunca volta a rascunho), adendo
-- append-only somente sobre nota finalizada, grants minimos sem nenhum
-- DELETE e capacidades efetivas estendidas com os seis novos booleanos.
--
-- Estrategia anti-contaminacao:
-- Cada cenario usa entidades proprias ja inseridas no estado final desejado.
-- UUIDs deterministicos reservados a este teste (faixa ...930+).
--
-- Limites:
-- - Nenhum dado real, paciente real, evolucao real ou senha real.
-- - Nenhum service role; toda avaliacao comportamental roda como authenticated.
-- - Transacional com rollback: nada persiste no banco local.

begin;

select * from no_plan();

-- Identidades ficticias -------------------------------------------------------
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0000-4000-8000-000000000931', 'authenticated', 'authenticated', 'member-07@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000932', 'authenticated', 'authenticated', 'hosp-admin-07@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000933', 'authenticated', 'authenticated', 'hosp-auditor-07@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000934', 'authenticated', 'authenticated', 'org-admin-07@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000936', 'authenticated', 'authenticated', 'hosp-admin2-07@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000937', 'authenticated', 'authenticated', 'org-b-admin-07@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000938', 'authenticated', 'authenticated', 'platform-07@pgtap.test', 'not-real', now(), now(), now());

insert into public.profiles (id, display_name, status)
values
  ('00000000-0000-4000-8000-000000000931', 'Member 07 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000932', 'Hosp Admin 07 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000933', 'Hosp Auditor 07 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000934', 'Org Admin 07 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000936', 'Hosp Admin2 07 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000937', 'Org B Admin 07 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000938', 'Platform 07 Ficticio', 'active');

insert into public.organizations (id, code, display_name, status)
values
  ('10000000-0000-4000-8000-000000000931', 'org-07-a', 'Instituicao 07 A', 'active'),
  ('10000000-0000-4000-8000-000000000932', 'org-07-b', 'Instituicao 07 B', 'active');

insert into public.hospitals (id, organization_id, code, display_name, status)
values
  ('20000000-0000-4000-8000-000000000931', '10000000-0000-4000-8000-000000000931', 'hospital-07-a1', 'Hospital 07 A1', 'active'),
  ('20000000-0000-4000-8000-000000000932', '10000000-0000-4000-8000-000000000931', 'hospital-07-a2', 'Hospital 07 A2', 'active'),
  ('20000000-0000-4000-8000-000000000934', '10000000-0000-4000-8000-000000000932', 'hospital-07-b1', 'Hospital 07 B1', 'active');

insert into public.organization_memberships (id, organization_id, user_id, status)
values
  ('30000000-0000-4000-8000-000000000931', '10000000-0000-4000-8000-000000000931', '00000000-0000-4000-8000-000000000931', 'active'),
  ('30000000-0000-4000-8000-000000000932', '10000000-0000-4000-8000-000000000931', '00000000-0000-4000-8000-000000000932', 'active'),
  ('30000000-0000-4000-8000-000000000933', '10000000-0000-4000-8000-000000000931', '00000000-0000-4000-8000-000000000933', 'active'),
  ('30000000-0000-4000-8000-000000000934', '10000000-0000-4000-8000-000000000931', '00000000-0000-4000-8000-000000000934', 'active'),
  ('30000000-0000-4000-8000-000000000936', '10000000-0000-4000-8000-000000000931', '00000000-0000-4000-8000-000000000936', 'active'),
  ('30000000-0000-4000-8000-000000000937', '10000000-0000-4000-8000-000000000932', '00000000-0000-4000-8000-000000000937', 'active');

insert into public.organization_membership_roles (organization_membership_id, role_id, status)
values
  ('30000000-0000-4000-8000-000000000934', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active'),
  ('30000000-0000-4000-8000-000000000937', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active');

insert into public.platform_role_assignments (user_id, role_id, status)
values
  ('00000000-0000-4000-8000-000000000938', (select id from public.roles where scope = 'platform' and code = 'platform_admin'), 'active');

insert into public.hospital_memberships (id, organization_id, hospital_id, organization_membership_id, status)
values
  ('40000000-0000-4000-8000-000000000931', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '30000000-0000-4000-8000-000000000931', 'active'),
  ('40000000-0000-4000-8000-000000000932', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '30000000-0000-4000-8000-000000000932', 'active'),
  ('40000000-0000-4000-8000-000000000933', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '30000000-0000-4000-8000-000000000933', 'active'),
  ('40000000-0000-4000-8000-000000000936', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000932', '30000000-0000-4000-8000-000000000936', 'active');

insert into public.hospital_membership_roles (hospital_membership_id, role_id, status)
values
  ('40000000-0000-4000-8000-000000000931', (select id from public.roles where scope = 'hospital' and code = 'member'), 'active'),
  ('40000000-0000-4000-8000-000000000932', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active'),
  ('40000000-0000-4000-8000-000000000933', (select id from public.roles where scope = 'hospital' and code = 'auditor'), 'active'),
  ('40000000-0000-4000-8000-000000000936', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active');

-- Pacientes/episodios/evolucoes ficticios (inseridos como owner, estado final desejado)
insert into public.hospital_patients (id, organization_id, hospital_id, full_name, preferred_name, birth_date, local_record_number, management_ref)
values
  ('50000000-0000-4000-8000-000000000931', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', 'Paciente 07 A1 Ficticio', null, '1990-01-01', 'rec-a1-001', 'aaaa0000aaaa0000aaaa0000aaaa0931'),
  ('50000000-0000-4000-8000-000000000932', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000932', 'Paciente 07 A2 Ficticio', null, null, null, 'aaaa0000aaaa0000aaaa0000aaaa0932'),
  ('50000000-0000-4000-8000-000000000934', '10000000-0000-4000-8000-000000000932', '20000000-0000-4000-8000-000000000934', 'Paciente 07 B1 Ficticio', null, null, null, 'aaaa0000aaaa0000aaaa0000aaaa0934');

insert into public.care_episodes (id, organization_id, hospital_id, patient_id, status, management_ref)
values
  ('60000000-0000-4000-8000-000000000931', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', 'open', 'bbbb0000bbbb0000bbbb0000bbbb0931');

insert into public.care_episodes (id, organization_id, hospital_id, patient_id, status, opened_at, closed_at, opened_by, closed_by, management_ref)
values
  ('60000000-0000-4000-8000-000000000939', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', 'closed', now() - interval '10 days', now() - interval '9 days', '00000000-0000-4000-8000-000000000932', '00000000-0000-4000-8000-000000000932', 'bbbb0000bbbb0000bbbb0000bbbb0939');

insert into public.clinical_notes (id, organization_id, hospital_id, patient_id, episode_id, discipline, note_kind, format, status, content, management_ref, finalized_at, finalized_by)
values
  ('70000000-0000-4000-8000-000000000931', '10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000931', 'medicine', 'daily_progress', 'free_text', 'finalized', 'Evolucao medica finalizada ficticia.', 'cccc0000cccc0000cccc0000cccc0931', now(), '00000000-0000-4000-8000-000000000932');

-- === Assercoes estruturais (como owner) =======================================

select has_table('public', 'hospital_patients', 'hospital_patients existe');
select has_table('public', 'care_episodes', 'care_episodes existe');
select has_table('public', 'clinical_notes', 'clinical_notes existe');
select has_table('public', 'clinical_note_addenda', 'clinical_note_addenda existe');

select ok((select relrowsecurity from pg_class where relname = 'hospital_patients' and relnamespace = 'public'::regnamespace), 'RLS habilitado em hospital_patients');
select ok((select relrowsecurity from pg_class where relname = 'care_episodes' and relnamespace = 'public'::regnamespace), 'RLS habilitado em care_episodes');
select ok((select relrowsecurity from pg_class where relname = 'clinical_notes' and relnamespace = 'public'::regnamespace), 'RLS habilitado em clinical_notes');
select ok((select relrowsecurity from pg_class where relname = 'clinical_note_addenda' and relnamespace = 'public'::regnamespace), 'RLS habilitado em clinical_note_addenda');

select table_privs_are('public', 'hospital_patients', 'authenticated', ARRAY['SELECT'], 'authenticated possui somente SELECT de tabela em hospital_patients');
select table_privs_are('public', 'care_episodes', 'authenticated', ARRAY['SELECT'], 'authenticated possui somente SELECT de tabela em care_episodes');
select table_privs_are('public', 'clinical_notes', 'authenticated', ARRAY['SELECT'], 'authenticated possui somente SELECT de tabela em clinical_notes');
select table_privs_are('public', 'clinical_note_addenda', 'authenticated', ARRAY['SELECT'], 'authenticated possui somente SELECT de tabela em clinical_note_addenda');

select ok(not has_table_privilege('authenticated', 'public.hospital_patients', 'DELETE'), 'authenticated nao possui DELETE em hospital_patients');
select ok(not has_table_privilege('authenticated', 'public.care_episodes', 'DELETE'), 'authenticated nao possui DELETE em care_episodes');
select ok(not has_table_privilege('authenticated', 'public.clinical_notes', 'DELETE'), 'authenticated nao possui DELETE em clinical_notes');
select ok(not has_table_privilege('authenticated', 'public.clinical_note_addenda', 'DELETE'), 'authenticated nao possui DELETE em clinical_note_addenda');

select ok(not has_table_privilege('authenticated', 'public.hospital_patients', 'UPDATE'), 'authenticated nao possui UPDATE de tabela em hospital_patients (sem grant de coluna)');
select ok(not has_table_privilege('authenticated', 'public.clinical_note_addenda', 'UPDATE'), 'authenticated nao possui UPDATE de tabela em clinical_note_addenda (append-only)');

select ok(has_column_privilege('authenticated', 'public.hospital_patients', 'full_name', 'INSERT'), 'INSERT de coluna concedido para full_name');
select ok(not has_column_privilege('authenticated', 'public.hospital_patients', 'management_ref', 'INSERT'), 'INSERT de coluna NEGADO para management_ref em hospital_patients');
select ok(has_column_privilege('authenticated', 'public.care_episodes', 'patient_id', 'INSERT'), 'INSERT de coluna concedido para patient_id em care_episodes');
select ok(has_column_privilege('authenticated', 'public.care_episodes', 'status', 'UPDATE'), 'UPDATE de coluna concedido para status em care_episodes');
select ok(not has_column_privilege('authenticated', 'public.care_episodes', 'closed_at', 'UPDATE'), 'UPDATE de coluna NEGADO para closed_at (exclusivamente trigger-managed)');
select ok(not has_column_privilege('authenticated', 'public.care_episodes', 'closed_by', 'UPDATE'), 'UPDATE de coluna NEGADO para closed_by (exclusivamente trigger-managed)');
select ok(has_column_privilege('authenticated', 'public.clinical_notes', 'content', 'INSERT'), 'INSERT de coluna concedido para content em clinical_notes');
select ok(has_column_privilege('authenticated', 'public.clinical_notes', 'status', 'UPDATE'), 'UPDATE de coluna concedido para status em clinical_notes');
select ok(not has_column_privilege('authenticated', 'public.clinical_notes', 'finalized_at', 'UPDATE'), 'UPDATE de coluna NEGADO para finalized_at (exclusivamente trigger-managed)');
select ok(not has_column_privilege('authenticated', 'public.clinical_notes', 'finalized_by', 'UPDATE'), 'UPDATE de coluna NEGADO para finalized_by (exclusivamente trigger-managed)');

select table_privs_are('public', 'hospital_patients', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em hospital_patients');
select table_privs_are('public', 'care_episodes', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em care_episodes');
select table_privs_are('public', 'clinical_notes', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em clinical_notes');
select table_privs_are('public', 'clinical_note_addenda', 'anon', ARRAY[]::text[], 'anon sem nenhum privilegio em clinical_note_addenda');

select ok(exists (select 1 from pg_constraint where conname = 'hospital_patients_hospital_organization_fk'), 'FK composta paciente -> hospital/organizacao existe');
select ok(exists (select 1 from pg_constraint where conname = 'care_episodes_patient_hospital_fk'), 'FK composta episodio -> paciente do MESMO hospital existe');
select ok(exists (select 1 from pg_constraint where conname = 'clinical_notes_episode_patient_hospital_fk'), 'FK composta tripla evolucao -> episodio+paciente+hospital existe');
select ok(exists (select 1 from pg_constraint where conname = 'clinical_note_addenda_note_patient_episode_hospital_fk'), 'FK composta quadrupla adendo -> evolucao+paciente+episodio+hospital existe');

select ok(
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'hospital_patients_hospital_record_unique'),
  'indice unico parcial de prontuario local por hospital existe'
);

-- FK composta tripla bloqueia, mesmo como owner (sem RLS envolvido): uma
-- evolucao nao pode declarar patient_id divergente do paciente real do
-- episodio referenciado.
select throws_ok(
  $$ insert into public.clinical_notes (organization_id, hospital_id, patient_id, episode_id, discipline, note_kind, format, content)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000932', '60000000-0000-4000-8000-000000000931', 'medicine', 'general_note', 'free_text', 'tentativa invalida') $$,
  '23503',
  null,
  'FK composta tripla bloqueia evolucao com patient_id divergente do episodio'
);

select is(
  (
    select count(*)::integer
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_private'
      and p.proname in (
        'enforce_clinical_note_episode_open',
        'block_finalized_clinical_note_mutation',
        'set_clinical_note_finalization_fields',
        'enforce_addendum_on_finalized_note',
        'block_episode_reopen',
        'block_episode_close_with_draft_notes',
        'set_episode_closure_fields'
      )
      and p.prosecdef
  ),
  0,
  'nenhuma funcao de integridade clinica e SECURITY DEFINER'
);

select is(
  (select count(*)::integer from public.permissions where code in ('patients.read', 'patients.manage', 'care_episodes.read', 'care_episodes.manage', 'clinical_notes.read', 'clinical_notes.manage')),
  12,
  'exatamente doze permissoes clinicas semeadas (seis pares, dois escopos)'
);

select is(
  (
    select count(*)::integer
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    join public.roles r on r.id = rp.role_id
    where p.code like ANY (ARRAY['patients.%', 'care_episodes.%', 'clinical_notes.%'])
      and r.code = 'member'
  ),
  0,
  'member nao recebe nenhuma permissao clinica'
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
  'a funcao de capacidades devolve vinte e uma colunas alem do argumento (Sprint 08 somou duas, Sprint 10 somou duas, Sprint 11 somou duas)'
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

-- === A partir daqui, tudo roda estritamente como authenticated ===============
set local role authenticated;

-- Cenario: member -> nenhuma leitura clinica, nenhuma capacidade clinica.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000931', true);
select is((select count(*)::integer from public.hospital_patients), 0, 'member nao enxerga nenhum paciente');
select is((select count(*)::integer from public.care_episodes), 0, 'member nao enxerga nenhum episodio');
select is((select count(*)::integer from public.clinical_notes), 0, 'member nao enxerga nenhuma evolucao');
select results_eq(
  $$ select can_read_patients, can_manage_patients, can_read_care_episodes, can_manage_care_episodes, can_read_clinical_notes, can_manage_clinical_notes
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000931') $$,
  $$ values (false, false, false, false, false, false) $$,
  'member: as seis capacidades clinicas sao negadas'
);
select throws_ok(
  $$ insert into public.hospital_patients (organization_id, hospital_id, full_name)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', 'Paciente Member Tentativa') $$,
  '42501',
  null,
  'member nao cadastra paciente (RLS nega insert)'
);

-- Cenario: auditor hospitalar -> leitura sim, mutacao nao.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000933', true);
select is((select count(*)::integer from public.hospital_patients), 1, 'auditor enxerga o paciente do proprio hospital');
select is((select count(*)::integer from public.care_episodes), 2, 'auditor enxerga os dois episodios do proprio hospital');
select is((select count(*)::integer from public.clinical_notes), 1, 'auditor enxerga a evolucao do proprio hospital');
select results_eq(
  $$ select can_read_patients, can_manage_patients, can_read_care_episodes, can_manage_care_episodes, can_read_clinical_notes, can_manage_clinical_notes
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000931') $$,
  $$ values (true, false, true, false, true, false) $$,
  'auditor: leitura sim, gestao nao, nas tres permissoes clinicas'
);
select throws_ok(
  $$ insert into public.hospital_patients (organization_id, hospital_id, full_name)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', 'Paciente Auditor Tentativa') $$,
  '42501',
  null,
  'auditor nao cadastra paciente (RLS nega insert)'
);
-- UPDATE (diferente de INSERT) nao lanca excecao quando a policy USING nega
-- visibilidade da linha para escrita: a linha simplesmente nao e afetada
-- (zero linhas), sem erro. Mesmo padrao ja usado na Sprint 06.
update public.care_episodes set status = 'closed'
 where id = '60000000-0000-4000-8000-000000000931';
select is(
  (select status from public.care_episodes where id = '60000000-0000-4000-8000-000000000931'),
  'open',
  'auditor nao encerra episodio (zero linhas afetadas sob RLS)'
);

-- Cenario: hospital_admin -> gestao completa dentro do proprio hospital.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000932', true);
select results_eq(
  $$ select can_read_patients, can_manage_patients, can_read_care_episodes, can_manage_care_episodes, can_read_clinical_notes, can_manage_clinical_notes
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000931') $$,
  $$ values (true, true, true, true, true, true) $$,
  'hospital_admin: leitura e gestao nas tres permissoes clinicas'
);

-- Isolamento cross-hospital (mesma organizacao): hospital_admin do A1 nao
-- enxerga o paciente do A2.
select is(
  (select count(*)::integer from public.hospital_patients where id = '50000000-0000-4000-8000-000000000932'),
  0,
  'hospital_admin do A1 nao enxerga paciente do hospital A2 (mesma organizacao)'
);

-- Isolamento cross-organization: hospital_admin do A1 nao enxerga o paciente
-- do hospital B1 (organizacao 07 B).
select is(
  (select count(*)::integer from public.hospital_patients where id = '50000000-0000-4000-8000-000000000934'),
  0,
  'hospital_admin do A1 nao enxerga paciente de outra organizacao'
);

-- Cadastro de paciente pelo hospital_admin.
select lives_ok(
  $$ insert into public.hospital_patients (organization_id, hospital_id, full_name, local_record_number)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', 'Paciente 07 A1 Novo', 'rec-a1-novo') $$,
  'hospital_admin cadastra paciente com sucesso'
);
select throws_ok(
  $$ insert into public.hospital_patients (organization_id, hospital_id, full_name, local_record_number)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', 'Paciente 07 A1 Duplicado', 'rec-a1-novo') $$,
  '23505',
  null,
  'prontuario local duplicado no mesmo hospital e rejeitado'
);

-- Ciclo de vida do episodio ----------------------------------------------------

-- Abertura de episodio: nasce open, closed_at/closed_by nulos.
select lives_ok(
  $$ insert into public.care_episodes (organization_id, hospital_id, patient_id)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931') $$,
  'hospital_admin abre novo episodio (paciente ja possui outros dois: multiplos episodios permitidos)'
);
select is(
  (select count(*)::integer from public.care_episodes where patient_id = '50000000-0000-4000-8000-000000000931'),
  3,
  'paciente agora possui tres episodios (multiplos episodios por paciente, sem restricao de unico aberto)'
);

-- Criacao de evolucao em rascunho no episodio open principal.
select lives_ok(
  $$ insert into public.clinical_notes (organization_id, hospital_id, patient_id, episode_id, discipline, note_kind, format, content)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000931', 'nursing', 'daily_progress', 'free_text', 'Rascunho de evolucao de enfermagem ficticia.') $$,
  'hospital_admin cria evolucao em rascunho'
);
select is(
  (select status from public.clinical_notes where content = 'Rascunho de evolucao de enfermagem ficticia.'),
  'draft',
  'evolucao nasce em rascunho (default)'
);

-- Evolucao SOAP parcialmente preenchida (apenas plano) e aceita; totalmente
-- vazia e rejeitada.
select lives_ok(
  $$ insert into public.clinical_notes (organization_id, hospital_id, patient_id, episode_id, discipline, note_kind, format, plan)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000931', 'physiotherapy', 'general_note', 'soap', 'Plano fisioterapeutico ficticio.') $$,
  'evolucao SOAP com apenas um campo preenchido e aceita'
);
select throws_ok(
  $$ insert into public.clinical_notes (organization_id, hospital_id, patient_id, episode_id, discipline, note_kind, format)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000931', 'physiotherapy', 'general_note', 'soap') $$,
  '23514',
  null,
  'evolucao SOAP totalmente vazia e rejeitada'
);
select throws_ok(
  $$ insert into public.clinical_notes (organization_id, hospital_id, patient_id, episode_id, discipline, note_kind, format)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000931', 'medicine', 'general_note', 'free_text') $$,
  '23514',
  null,
  'evolucao texto livre sem conteudo e rejeitada'
);

-- Adendo somente sobre evolucao finalizada: rejeitado enquanto a nota ainda
-- esta em rascunho (testado ANTES de finalizar os rascunhos abaixo).
select throws_ok(
  $$ insert into public.clinical_note_addenda (organization_id, hospital_id, patient_id, episode_id, clinical_note_id, content)
     select organization_id, hospital_id, patient_id, episode_id, id, 'Adendo invalido sobre rascunho.'
     from public.clinical_notes
     where content = 'Rascunho de evolucao de enfermagem ficticia.' $$,
  '23514',
  null,
  'adendo rejeitado sobre evolucao ainda em rascunho'
);

-- Episodio nao fecha com rascunho pendente.
select throws_ok(
  $$ update public.care_episodes set status = 'closed' where id = '60000000-0000-4000-8000-000000000931' $$,
  '23P03',
  null,
  'episodio nao fecha com evolucao(oes) em rascunho pendente'
);

-- Finaliza os rascunhos pendentes do episodio.
update public.clinical_notes set status = 'finalized'
 where episode_id = '60000000-0000-4000-8000-000000000931' and status = 'draft';
select is(
  (select count(*)::integer from public.clinical_notes where episode_id = '60000000-0000-4000-8000-000000000931' and status = 'draft'),
  0,
  'nenhum rascunho pendente apos finalizar'
);
select is(
  (select count(*)::integer from public.clinical_notes where episode_id = '60000000-0000-4000-8000-000000000931' and status = 'finalized' and finalized_at is not null and finalized_by is not null),
  3,
  'finalized_at/finalized_by definidos automaticamente por trigger em todas as evolucoes finalizadas'
);

-- Evolucao finalizada e imutavel: nenhuma alteracao posterior e permitida,
-- nem mesmo tentar voltar a rascunho.
select throws_ok(
  $$ update public.clinical_notes set content = 'tentativa de alterar apos finalizar'
     where id = '70000000-0000-4000-8000-000000000931' $$,
  '23P04',
  null,
  'evolucao finalizada nao pode ser alterada'
);
select throws_ok(
  $$ update public.clinical_notes set status = 'draft'
     where id = '70000000-0000-4000-8000-000000000931' $$,
  '23P04',
  null,
  'evolucao finalizada nao pode voltar a rascunho'
);

-- Adendo somente sobre evolucao finalizada.
select lives_ok(
  $$ insert into public.clinical_note_addenda (organization_id, hospital_id, patient_id, episode_id, clinical_note_id, content)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000931', '70000000-0000-4000-8000-000000000931', 'Adendo ficticio sobre evolucao ja finalizada.') $$,
  'adendo aceito sobre evolucao finalizada'
);
select throws_ok(
  $$ insert into public.clinical_note_addenda (organization_id, hospital_id, patient_id, episode_id, clinical_note_id, content)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000939', '70000000-0000-4000-8000-000000000931', 'Adendo com episodio divergente.') $$,
  '23503',
  null,
  'adendo com episode_id divergente da evolucao e rejeitado pela FK composta'
);

-- Adendo e append-only: sem UPDATE possivel (nenhum grant de UPDATE existe;
-- a tentativa falha por privilegio, nao por trigger).
select throws_ok(
  $$ update public.clinical_note_addenda set content = 'tentativa de editar adendo'
     where clinical_note_id = '70000000-0000-4000-8000-000000000931' $$,
  '42501',
  null,
  'adendo nao pode ser atualizado (sem grant de UPDATE, append-only)'
);

-- Fecha o episodio agora que nao ha mais rascunho pendente.
select lives_ok(
  $$ update public.care_episodes set status = 'closed' where id = '60000000-0000-4000-8000-000000000931' $$,
  'episodio fecha com sucesso sem rascunhos pendentes'
);
select is(
  (select status from public.care_episodes where id = '60000000-0000-4000-8000-000000000931'),
  'closed',
  'episodio esta fechado'
);
select is(
  (select closed_at is not null and closed_by is not null from public.care_episodes where id = '60000000-0000-4000-8000-000000000931'),
  true,
  'closed_at/closed_by definidos automaticamente por trigger ao fechar'
);

-- Episodio fechado nao reabre e nao aceita nova evolucao.
select throws_ok(
  $$ update public.care_episodes set status = 'open' where id = '60000000-0000-4000-8000-000000000931' $$,
  '23P02',
  null,
  'episodio fechado nao pode ser reaberto'
);
select throws_ok(
  $$ insert into public.clinical_notes (organization_id, hospital_id, patient_id, episode_id, discipline, note_kind, format, content)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000931', 'medicine', 'daily_progress', 'free_text', 'Tentativa em episodio fechado.') $$,
  '23514',
  null,
  'episodio fechado nao aceita nova evolucao'
);
select throws_ok(
  $$ insert into public.clinical_notes (organization_id, hospital_id, patient_id, episode_id, discipline, note_kind, format, content)
     values ('10000000-0000-4000-8000-000000000931', '20000000-0000-4000-8000-000000000931', '50000000-0000-4000-8000-000000000931', '60000000-0000-4000-8000-000000000939', 'medicine', 'daily_progress', 'free_text', 'Tentativa em episodio pre-fechado.') $$,
  '23514',
  null,
  'episodio ja fechado desde a fixture tambem nao aceita nova evolucao'
);

-- Capacidades para organization_admin e platform_admin.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000934', true);
select results_eq(
  $$ select can_read_patients, can_manage_patients, can_read_care_episodes, can_manage_care_episodes, can_read_clinical_notes, can_manage_clinical_notes
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000931') $$,
  $$ values (true, true, true, true, true, true) $$,
  'organization_admin: leitura e gestao nas tres permissoes clinicas'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000938', true);
select results_eq(
  $$ select can_read_patients, can_manage_patients, can_read_care_episodes, can_manage_care_episodes, can_read_clinical_notes, can_manage_clinical_notes
     from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000931') $$,
  $$ values (false, false, false, false, false, false) $$,
  'platform_admin: capacidades clinicas negadas (sem bypass)'
);

-- Referencias opacas seguem o formato de 32 hex em todas as quatro tabelas.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000932', true);
select is(
  (
    select count(*)::integer from (
      select management_ref from public.hospital_patients
      union all select management_ref from public.care_episodes
      union all select management_ref from public.clinical_notes
      union all select management_ref from public.clinical_note_addenda
    ) refs
    where refs.management_ref !~ '^[0-9a-f]{32}$'
  ),
  0,
  'todas as referencias opacas seguem o formato de 32 hex'
);

-- Referencia opaca conhecida sem a organizacao/hospital corretos nao concede
-- acesso: management_ref do paciente B1 nao e visivel ao hospital_admin do A1
-- mesmo sabendo o valor exato.
select is(
  (select count(*)::integer from public.hospital_patients where management_ref = 'aaaa0000aaaa0000aaaa0000aaaa0934'),
  0,
  'management_ref de paciente de outro hospital/organizacao nao concede visibilidade'
);

-- Cenario: hospital_admin de outro hospital (A2) nao enxerga nada do A1.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000936', true);
-- A2 possui um paciente proprio na fixture (por isso o total nao e zero);
-- o que importa e que nenhuma linha do hospital A1 e visivel.
select is(
  (select count(*)::integer from public.hospital_patients where hospital_id = '20000000-0000-4000-8000-000000000931'),
  0,
  'hospital_admin do A2 nao enxerga pacientes do A1'
);
select is(
  (select count(*)::integer from public.hospital_patients where hospital_id = '20000000-0000-4000-8000-000000000932'),
  1,
  'hospital_admin do A2 enxerga o proprio paciente do A2'
);
select is((select count(*)::integer from public.care_episodes), 0, 'hospital_admin do A2 nao enxerga episodios do A1 (A2 nao possui episodios proprios)');
select is((select count(*)::integer from public.clinical_notes), 0, 'hospital_admin do A2 nao enxerga evolucoes do A1 (A2 nao possui evolucoes proprias)');

-- Cenario: as consultas executam como authenticated.
select is(
  (select current_user)::text,
  'authenticated',
  'as consultas clinicas executam como authenticated'
);

select * from finish();

rollback;
