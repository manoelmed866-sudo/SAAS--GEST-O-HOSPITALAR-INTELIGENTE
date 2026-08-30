-- Sprint 11 - Exames laboratoriais e resultados sob RLS real
--
-- Responsabilidade:
-- Comprovar, como authenticated e sob RLS, que public.laboratory_orders/
-- laboratory_order_items/laboratory_results sao fail-closed: leitura somente
-- com laboratory_exams.read, insercao/transicao de status somente com
-- laboratory_exams.manage, isolamento entre hospitais e organizacoes, FK
-- composta order/item/result coerente com paciente/episodio/hospital, FK
-- composta self-referencial de correcao restrita ao mesmo item/paciente/
-- episodio/hospital, invariantes de ciclo de vida (episodio aberto aceita,
-- fechado rejeita; solicitacao cancelada nao recebe resultado; numeric XOR
-- text; resulted_at coerente), imutabilidade ESTRUTURAL de itens e
-- resultados (nenhum UPDATE, nenhum DELETE, mesmo alem dos grants ja
-- ausentes), cadeia de correcao linear sem bifurcacao, grants minimos e
-- capacidades efetivas estendidas com os dois novos booleanos.
--
-- Estrategia anti-contaminacao:
-- Cada cenario usa entidades proprias ja inseridas no estado final desejado.
-- UUIDs deterministicos reservados a este teste (faixa ...970-979).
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
  ('00000000-0000-4000-8000-000000000971', 'authenticated', 'authenticated', 'member-11@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000972', 'authenticated', 'authenticated', 'hosp-admin-11@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000973', 'authenticated', 'authenticated', 'hosp-auditor-11@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000974', 'authenticated', 'authenticated', 'org-admin-11@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000976', 'authenticated', 'authenticated', 'hosp-admin2-11@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000977', 'authenticated', 'authenticated', 'org-b-admin-11@pgtap.test', 'not-real', now(), now(), now()),
  ('00000000-0000-4000-8000-000000000978', 'authenticated', 'authenticated', 'platform-11@pgtap.test', 'not-real', now(), now(), now());

insert into public.profiles (id, display_name, status)
values
  ('00000000-0000-4000-8000-000000000971', 'Member 11 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000972', 'Hosp Admin 11 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000973', 'Hosp Auditor 11 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000974', 'Org Admin 11 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000976', 'Hosp Admin2 11 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000977', 'Org B Admin 11 Ficticio', 'active'),
  ('00000000-0000-4000-8000-000000000978', 'Platform 11 Ficticio', 'active');

insert into public.organizations (id, code, display_name, status)
values
  ('10000000-0000-4000-8000-000000000971', 'org-11-a', 'Instituicao 11 A', 'active'),
  ('10000000-0000-4000-8000-000000000972', 'org-11-b', 'Instituicao 11 B', 'active');

insert into public.hospitals (id, organization_id, code, display_name, status)
values
  ('20000000-0000-4000-8000-000000000971', '10000000-0000-4000-8000-000000000971', 'hospital-11-a1', 'Hospital 11 A1', 'active'),
  ('20000000-0000-4000-8000-000000000972', '10000000-0000-4000-8000-000000000971', 'hospital-11-a2', 'Hospital 11 A2', 'active'),
  ('20000000-0000-4000-8000-000000000974', '10000000-0000-4000-8000-000000000972', 'hospital-11-b1', 'Hospital 11 B1', 'active');

insert into public.organization_memberships (id, organization_id, user_id, status)
values
  ('30000000-0000-4000-8000-000000000971', '10000000-0000-4000-8000-000000000971', '00000000-0000-4000-8000-000000000971', 'active'),
  ('30000000-0000-4000-8000-000000000972', '10000000-0000-4000-8000-000000000971', '00000000-0000-4000-8000-000000000972', 'active'),
  ('30000000-0000-4000-8000-000000000973', '10000000-0000-4000-8000-000000000971', '00000000-0000-4000-8000-000000000973', 'active'),
  ('30000000-0000-4000-8000-000000000974', '10000000-0000-4000-8000-000000000971', '00000000-0000-4000-8000-000000000974', 'active'),
  ('30000000-0000-4000-8000-000000000976', '10000000-0000-4000-8000-000000000971', '00000000-0000-4000-8000-000000000976', 'active'),
  ('30000000-0000-4000-8000-000000000977', '10000000-0000-4000-8000-000000000972', '00000000-0000-4000-8000-000000000977', 'active');

insert into public.organization_membership_roles (organization_membership_id, role_id, status)
values
  ('30000000-0000-4000-8000-000000000974', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active'),
  ('30000000-0000-4000-8000-000000000977', (select id from public.roles where scope = 'organization' and code = 'organization_admin'), 'active');

insert into public.platform_role_assignments (user_id, role_id, status)
values
  ('00000000-0000-4000-8000-000000000978', (select id from public.roles where scope = 'platform' and code = 'platform_admin'), 'active');

insert into public.hospital_memberships (id, organization_id, hospital_id, organization_membership_id, status)
values
  ('40000000-0000-4000-8000-000000000971', '10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '30000000-0000-4000-8000-000000000971', 'active'),
  ('40000000-0000-4000-8000-000000000972', '10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '30000000-0000-4000-8000-000000000972', 'active'),
  ('40000000-0000-4000-8000-000000000973', '10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '30000000-0000-4000-8000-000000000973', 'active'),
  ('40000000-0000-4000-8000-000000000976', '10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000972', '30000000-0000-4000-8000-000000000976', 'active');

insert into public.hospital_membership_roles (hospital_membership_id, role_id, status)
values
  ('40000000-0000-4000-8000-000000000971', (select id from public.roles where scope = 'hospital' and code = 'member'), 'active'),
  ('40000000-0000-4000-8000-000000000972', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active'),
  ('40000000-0000-4000-8000-000000000973', (select id from public.roles where scope = 'hospital' and code = 'auditor'), 'active'),
  ('40000000-0000-4000-8000-000000000976', (select id from public.roles where scope = 'hospital' and code = 'hospital_admin'), 'active');

-- Paciente/episodios ficticios ------------------------------------------------
insert into public.hospital_patients (id, organization_id, hospital_id, full_name, management_ref)
values
  ('50000000-0000-4000-8000-000000000971', '10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', 'Paciente 11 A1 Ficticio', 'ffff0000ffff0000ffff0000ffff0971');

insert into public.care_episodes (id, organization_id, hospital_id, patient_id, status, opened_at, management_ref)
values
  ('60000000-0000-4000-8000-000000000971', '10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', 'open', now() - interval '2 days', 'aaaa1111aaaa1111aaaa1111aaaa0971');

insert into public.care_episodes (id, organization_id, hospital_id, patient_id, status, opened_at, closed_at, opened_by, closed_by, management_ref)
values
  ('60000000-0000-4000-8000-000000000979', '10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', 'closed', now() - interval '10 days', now() - interval '9 days', '00000000-0000-4000-8000-000000000972', '00000000-0000-4000-8000-000000000972', 'aaaa1111aaaa1111aaaa1111aaaa0979');

-- === Assercoes estruturais (como owner) =======================================

select has_table('public', 'laboratory_orders', 'laboratory_orders existe');
select has_table('public', 'laboratory_order_items', 'laboratory_order_items existe');
select has_table('public', 'laboratory_results', 'laboratory_results existe');
select ok((select relrowsecurity from pg_class where relname = 'laboratory_orders' and relnamespace = 'public'::regnamespace), 'RLS habilitado em laboratory_orders');
select ok((select relrowsecurity from pg_class where relname = 'laboratory_order_items' and relnamespace = 'public'::regnamespace), 'RLS habilitado em laboratory_order_items');
select ok((select relrowsecurity from pg_class where relname = 'laboratory_results' and relnamespace = 'public'::regnamespace), 'RLS habilitado em laboratory_results');

select ok(not has_table_privilege('authenticated', 'public.laboratory_order_items', 'DELETE'), 'authenticated nao possui DELETE em laboratory_order_items');
select ok(not has_table_privilege('authenticated', 'public.laboratory_order_items', 'UPDATE'), 'authenticated nao possui UPDATE em laboratory_order_items');
select ok(not has_table_privilege('authenticated', 'public.laboratory_results', 'DELETE'), 'authenticated nao possui DELETE em laboratory_results');
select ok(not has_table_privilege('authenticated', 'public.laboratory_results', 'UPDATE'), 'authenticated nao possui UPDATE em laboratory_results');

select ok(has_column_privilege('authenticated', 'public.laboratory_orders', 'status', 'UPDATE'), 'UPDATE de coluna concedido para laboratory_orders.status');
select ok(not has_column_privilege('authenticated', 'public.laboratory_orders', 'patient_id', 'UPDATE'), 'UPDATE de coluna NEGADO para laboratory_orders.patient_id');
select ok(not has_column_privilege('authenticated', 'public.laboratory_results', 'management_ref', 'INSERT'), 'INSERT de coluna NEGADO para laboratory_results.management_ref');
select ok(not has_column_privilege('authenticated', 'public.laboratory_results', 'reported_by', 'INSERT'), 'INSERT de coluna NEGADO para laboratory_results.reported_by (default auth.uid())');

select ok(exists (select 1 from pg_constraint where conname = 'laboratory_orders_episode_patient_hospital_fk'), 'FK composta solicitacao -> episodio/paciente do MESMO hospital existe');
select ok(exists (select 1 from pg_constraint where conname = 'laboratory_order_items_order_hospital_organization_fk'), 'FK composta item -> solicitacao existe');
select ok(exists (select 1 from pg_constraint where conname = 'laboratory_results_item_order_hospital_org_fk'), 'FK composta resultado -> item da MESMA solicitacao existe');
select ok(exists (select 1 from pg_constraint where conname = 'laboratory_results_corrects_result_item_patient_episode_hospital_org_fk'), 'FK composta self-referencial de correcao existe');
select ok(exists (select 1 from pg_constraint where conname = 'laboratory_results_numeric_xor_text'), 'constraint numeric XOR text existe');
select ok(
  exists (select 1 from pg_class where relname = 'laboratory_results_corrects_result_id_unique' and relkind = 'i'),
  'indice unico parcial de corrects_result_id existe (cadeia linear, sem bifurcacao)'
);

select is(
  (select count(*)::integer from public.permissions where code in ('laboratory_exams.read', 'laboratory_exams.manage')),
  4,
  'exatamente quatro permissoes de exames laboratoriais semeadas (dois pares, dois escopos)'
);
select is(
  (
    select count(*)::integer
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    join public.roles r on r.id = rp.role_id
    where p.code like 'laboratory_exams.%'
      and r.code = 'member'
  ),
  0,
  'member nao recebe nenhuma permissao de exames laboratoriais'
);

-- === A partir daqui, tudo roda estritamente como authenticated ===============
set local role authenticated;

-- Cenario: member -> nenhuma capacidade, insert negado (episodio invisivel sob RLS).
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000971', true);
select results_eq(
  $$ select can_read_laboratory_exams, can_manage_laboratory_exams from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000971') $$,
  $$ values (false, false) $$,
  'member: as duas capacidades de exames laboratoriais sao negadas'
);
select throws_ok(
  $$ insert into public.laboratory_orders (organization_id, hospital_id, patient_id, episode_id, status)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', 'requested') $$,
  '23514',
  null,
  'member nao solicita exame (episodio invisivel sob RLS antes mesmo da checagem de laboratory_exams.manage)'
);

-- Cenario: auditor hospitalar -> leitura sim, insercao nao.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000973', true);
select results_eq(
  $$ select can_read_laboratory_exams, can_manage_laboratory_exams from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000971') $$,
  $$ values (true, false) $$,
  'auditor: leitura sim, gestao nao, na capacidade de exames laboratoriais'
);
select throws_ok(
  $$ insert into public.laboratory_orders (organization_id, hospital_id, patient_id, episode_id, status)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', 'requested') $$,
  '42501',
  null,
  'auditor nao solicita exame (RLS nega insert)'
);

-- Cenario: hospital_admin -> gestao completa dentro do proprio hospital.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000972', true);
select results_eq(
  $$ select can_read_laboratory_exams, can_manage_laboratory_exams from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000971') $$,
  $$ values (true, true) $$,
  'hospital_admin: leitura e gestao na capacidade de exames laboratoriais'
);

-- Episodio fechado rejeita nova solicitacao.
select throws_ok(
  $$ insert into public.laboratory_orders (organization_id, hospital_id, patient_id, episode_id, status)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000979', 'requested') $$,
  '23514',
  null,
  'episodio fechado rejeita nova solicitacao de exame'
);

-- Solicitacao valida (episodio aberto), captura de id via DO+set_config (id
-- nao recebe grant de INSERT para authenticated).
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_orders (organization_id, hospital_id, patient_id, episode_id, status)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', 'requested')
       returning id into v_id;
       perform set_config('pgtap.order_1', v_id::text, true);
     end;
     $body$ $$,
  'solicitacao de exame em episodio aberto e aceita'
);
select is(
  (select requested_by from public.laboratory_orders where id = current_setting('pgtap.order_1')::uuid),
  '00000000-0000-4000-8000-000000000972'::uuid,
  'requested_by e definido automaticamente a partir de auth.uid()'
);

-- Itens da solicitacao.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_order_items (organization_id, hospital_id, order_id, exam_name, specimen_type)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, 'Sódio', 'Sangue venoso')
       returning id into v_id;
       perform set_config('pgtap.item_sodio', v_id::text, true);
     end;
     $body$ $$,
  'item (Sódio) aceito na solicitacao'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_order_items (organization_id, hospital_id, order_id, exam_name)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, 'Hemograma')
       returning id into v_id;
       perform set_config('pgtap.item_hemograma', v_id::text, true);
     end;
     $body$ $$,
  'item (Hemograma) aceito na solicitacao'
);

-- Registrar coleta (UPDATE restrito, via grant de coluna).
select lives_ok(
  $$ update public.laboratory_orders
     set status = 'collected', collected_at = now(), collected_by = '00000000-0000-4000-8000-000000000972'
     where id = current_setting('pgtap.order_1')::uuid $$,
  'coleta registrada via UPDATE restrito a status/collected_at/collected_by'
);
select throws_ok(
  $$ update public.laboratory_orders
     set patient_id = '50000000-0000-4000-8000-000000000971'
     where id = current_setting('pgtap.order_1')::uuid $$,
  '42501',
  null,
  'authenticated nao possui UPDATE em laboratory_orders.patient_id (nenhum grant de coluna)'
);

-- Resultado numerico aceito, imutabilidade estrutural comprovada, cadeia de
-- correcao linear A -> B -> C aceita.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, unit, reference_range_text, status, resulted_at)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_sodio')::uuid, 'numeric', 138, 'mmol/L', '135 - 145 mmol/L', 'final', now())
       returning id into v_id;
       perform set_config('pgtap.result_a', v_id::text, true);
     end;
     $body$ $$,
  'resultado numerico (Sódio 138) e aceito'
);
select is(
  (select reported_by from public.laboratory_results where id = current_setting('pgtap.result_a')::uuid),
  '00000000-0000-4000-8000-000000000972'::uuid,
  'reported_by e definido automaticamente a partir de auth.uid()'
);
select throws_ok(
  $$ insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, text_value, status, resulted_at)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_hemograma')::uuid, 'numeric', 12, 'texto simultaneo', 'final', now()) $$,
  '23514',
  null,
  'numeric e text simultaneos sao rejeitados (numeric XOR text)'
);
select throws_ok(
  $$ insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, status, resulted_at)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_hemograma')::uuid, 'numeric', 'final', now()) $$,
  '23514',
  null,
  'numeric sem nenhum valor e rejeitado'
);

-- Resultado em texto aceito (item diferente).
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, text_value, status, resulted_at)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_hemograma')::uuid, 'text', 'Sem alterações significativas', 'preliminary', now())
       returning id into v_id;
       perform set_config('pgtap.result_text', v_id::text, true);
     end;
     $body$ $$,
  'resultado em texto (Hemograma) e aceito como preliminar'
);

-- Cadeia de correcao A -> B -> C sobre o resultado numerico do Sódio.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, unit, status, resulted_at, corrects_result_id)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_sodio')::uuid, 'numeric', 139, 'mmol/L', 'final', now(), current_setting('pgtap.result_a')::uuid)
       returning id into v_id;
       perform set_config('pgtap.result_b', v_id::text, true);
     end;
     $body$ $$,
  'correcao valida (B corrige A) e aceita'
);
select is(
  (select numeric_value from public.laboratory_results where id = current_setting('pgtap.result_a')::uuid),
  138::numeric,
  'o resultado original (A) permanece integralmente preservado apos a correcao'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, unit, status, resulted_at, corrects_result_id)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_sodio')::uuid, 'numeric', 140, 'mmol/L', 'final', now(), current_setting('pgtap.result_b')::uuid)
       returning id into v_id;
       perform set_config('pgtap.result_c', v_id::text, true);
     end;
     $body$ $$,
  'cadeia linear de correcao (C corrige B, que corrige A) e aceita'
);
select throws_ok(
  $$ insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, unit, status, resulted_at, corrects_result_id)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_sodio')::uuid, 'numeric', 999, 'mmol/L', 'final', now(), current_setting('pgtap.result_a')::uuid) $$,
  '23505',
  null,
  'bifurcacao de correcao (segunda correcao direta para o mesmo resultado A) e rejeitada'
);

-- Isolamento cross-tenant da FK composta self-referencial de correcao: usa um
-- registro-alvo dedicado, sem correcao previa (evita colisao com o indice
-- unico parcial que ja garante a cadeia linear acima).
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, status, resulted_at)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_hemograma')::uuid, 'numeric', 5, 'final', now())
       returning id into v_id;
       perform set_config('pgtap.result_fk_isolation_target', v_id::text, true);
     end;
     $body$ $$,
  'seed: resultado ficticio dedicado aos testes de isolamento cross-tenant da FK composta de correcao'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000976', true);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.hospital_patients (organization_id, hospital_id, full_name)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000972', 'Paciente 11 A2 Ficticio')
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
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000972', current_setting('pgtap.patient_a2')::uuid)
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
       insert into public.laboratory_orders (organization_id, hospital_id, patient_id, episode_id, status)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000972', current_setting('pgtap.patient_a2')::uuid, current_setting('pgtap.episode_a2')::uuid, 'requested')
       returning id into v_id;
       perform set_config('pgtap.order_a2', v_id::text, true);
     end;
     $body$ $$,
  'seed: solicitacao ficticia no hospital A2'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_order_items (organization_id, hospital_id, order_id, exam_name)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000972', current_setting('pgtap.order_a2')::uuid, 'Potássio')
       returning id into v_id;
       perform set_config('pgtap.item_a2', v_id::text, true);
     end;
     $body$ $$,
  'seed: item ficticio no hospital A2'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, status, resulted_at)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000972', current_setting('pgtap.patient_a2')::uuid, current_setting('pgtap.episode_a2')::uuid, current_setting('pgtap.order_a2')::uuid, current_setting('pgtap.item_a2')::uuid, 'numeric', 4.2, 'final', now())
       returning id into v_id;
       perform set_config('pgtap.result_a2', v_id::text, true);
     end;
     $body$ $$,
  'seed: resultado ficticio no hospital A2'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000972', true);
select throws_ok(
  $$ insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, status, resulted_at, corrects_result_id)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_hemograma')::uuid, 'numeric', 999, 'final', now(), current_setting('pgtap.result_a2')::uuid) $$,
  '23503',
  null,
  'correcao cross-hospital e rejeitada pela FK composta self-referencial'
);

-- Cross-patient: mesmo hospital, patient_id divergente (via segundo paciente/episodio).
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.hospital_patients (organization_id, hospital_id, full_name)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', 'Paciente 11 A1 Segundo Ficticio')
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
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', current_setting('pgtap.patient_a1_second')::uuid)
       returning id into v_id;
       perform set_config('pgtap.episode_a1_second', v_id::text, true);
     end;
     $body$ $$,
  'seed: episodio ficticio aberto do segundo paciente'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_orders (organization_id, hospital_id, patient_id, episode_id, status)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', current_setting('pgtap.patient_a1_second')::uuid, current_setting('pgtap.episode_a1_second')::uuid, 'requested')
       returning id into v_id;
       perform set_config('pgtap.order_second_patient', v_id::text, true);
     end;
     $body$ $$,
  'seed: solicitacao ficticia do segundo paciente'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_order_items (organization_id, hospital_id, order_id, exam_name)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', current_setting('pgtap.order_second_patient')::uuid, 'Creatinina')
       returning id into v_id;
       perform set_config('pgtap.item_second_patient', v_id::text, true);
     end;
     $body$ $$,
  'seed: item ficticio do segundo paciente'
);
select throws_ok(
  $$ insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, status, resulted_at, corrects_result_id)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', current_setting('pgtap.patient_a1_second')::uuid, current_setting('pgtap.episode_a1_second')::uuid, current_setting('pgtap.order_second_patient')::uuid, current_setting('pgtap.item_second_patient')::uuid, 'numeric', 999, 'final', now(), current_setting('pgtap.result_fk_isolation_target')::uuid) $$,
  '23503',
  null,
  'correcao cross-patient e rejeitada pela FK composta self-referencial'
);

-- Cross-episode: mesmo paciente, episode_id divergente.
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.care_episodes (organization_id, hospital_id, patient_id)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971')
       returning id into v_id;
       perform set_config('pgtap.episode_a1_third', v_id::text, true);
     end;
     $body$ $$,
  'seed: segundo episodio ficticio aberto do primeiro paciente'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_orders (organization_id, hospital_id, patient_id, episode_id, status)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', current_setting('pgtap.episode_a1_third')::uuid, 'requested')
       returning id into v_id;
       perform set_config('pgtap.order_third_episode', v_id::text, true);
     end;
     $body$ $$,
  'seed: solicitacao ficticia do segundo episodio'
);
select lives_ok(
  $$ do $body$
     declare v_id uuid;
     begin
       insert into public.laboratory_order_items (organization_id, hospital_id, order_id, exam_name)
       values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', current_setting('pgtap.order_third_episode')::uuid, 'PCR')
       returning id into v_id;
       perform set_config('pgtap.item_third_episode', v_id::text, true);
     end;
     $body$ $$,
  'seed: item ficticio do segundo episodio'
);
select throws_ok(
  $$ insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, status, resulted_at, corrects_result_id)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', current_setting('pgtap.episode_a1_third')::uuid, current_setting('pgtap.order_third_episode')::uuid, current_setting('pgtap.item_third_episode')::uuid, 'numeric', 999, 'final', now(), current_setting('pgtap.result_fk_isolation_target')::uuid) $$,
  '23503',
  null,
  'correcao cross-episode e rejeitada pela FK composta self-referencial'
);

-- Cross-order: um resultado nao pode referenciar um item que pertence a
-- OUTRA solicitacao (mesmo hospital/paciente/episodio).
select throws_ok(
  $$ insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, status, resulted_at)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_second_patient')::uuid, 'numeric', 1, 'final', now()) $$,
  '23503',
  null,
  'resultado apontando para item de OUTRA solicitacao e rejeitado pela FK composta'
);

-- Solicitacao cancelada nao recebe novo resultado; e imutavel (nenhuma
-- transicao de status posterior).
select lives_ok(
  $$ update public.laboratory_orders set status = 'cancelled' where id = current_setting('pgtap.order_third_episode')::uuid $$,
  'solicitacao pode ser cancelada'
);
select throws_ok(
  $$ insert into public.laboratory_results (organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, status, resulted_at)
     values ('10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', current_setting('pgtap.episode_a1_third')::uuid, current_setting('pgtap.order_third_episode')::uuid, current_setting('pgtap.item_third_episode')::uuid, 'numeric', 1, 'final', now()) $$,
  '23514',
  null,
  'solicitacao cancelada nao recebe novo resultado'
);
select throws_ok(
  $$ update public.laboratory_orders set status = 'collected' where id = current_setting('pgtap.order_third_episode')::uuid $$,
  '23P09',
  null,
  'solicitacao cancelada e imutavel: nenhuma transicao de status posterior'
);

-- Referencias opacas seguem o formato de 32 hex.
select is(
  (select count(*)::integer from public.laboratory_orders where management_ref !~ '^[0-9a-f]{32}$'),
  0,
  'todas as referencias opacas de solicitacoes seguem o formato de 32 hex'
);
select is(
  (select count(*)::integer from public.laboratory_results where management_ref !~ '^[0-9a-f]{32}$'),
  0,
  'todas as referencias opacas de resultados seguem o formato de 32 hex'
);

-- Sem UPDATE nem DELETE em itens/resultados (authenticated, sem grant).
select throws_ok(
  $$ update public.laboratory_order_items set exam_name = 'Alterado' where id = current_setting('pgtap.item_sodio')::uuid $$,
  '42501',
  null,
  'authenticated nao possui UPDATE em laboratory_order_items (sem grant algum)'
);
select throws_ok(
  $$ delete from public.laboratory_order_items where id = current_setting('pgtap.item_sodio')::uuid $$,
  '42501',
  null,
  'authenticated nao possui DELETE em laboratory_order_items (sem grant algum)'
);
select throws_ok(
  $$ update public.laboratory_results set numeric_value = 999 where id = current_setting('pgtap.result_a')::uuid $$,
  '42501',
  null,
  'authenticated nao possui UPDATE em laboratory_results (sem grant algum)'
);
select throws_ok(
  $$ delete from public.laboratory_results where id = current_setting('pgtap.result_a')::uuid $$,
  '42501',
  null,
  'authenticated nao possui DELETE em laboratory_results (sem grant algum)'
);

-- Isolamento hospitalar: hospital_admin2 do A2 nao enxerga exames do A1.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000976', true);
select is(
  (select count(*)::integer from public.laboratory_orders where hospital_id = '20000000-0000-4000-8000-000000000971'),
  0,
  'hospital_admin do A2 nao enxerga solicitacoes do A1 (isolamento hospital)'
);
select is(
  (select count(*)::integer from public.laboratory_results where hospital_id = '20000000-0000-4000-8000-000000000971'),
  0,
  'hospital_admin do A2 nao enxerga resultados do A1 (isolamento hospital)'
);

-- Cenario: capacidades para organization_admin e platform_admin.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000974', true);
select results_eq(
  $$ select can_read_laboratory_exams, can_manage_laboratory_exams from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000971') $$,
  $$ values (true, true) $$,
  'organization_admin: leitura e gestao na capacidade de exames laboratoriais'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000978', true);
select results_eq(
  $$ select can_read_laboratory_exams, can_manage_laboratory_exams from public.get_effective_hospital_capabilities('20000000-0000-4000-8000-000000000971') $$,
  $$ values (false, false) $$,
  'platform_admin: capacidade de exames laboratoriais negada (sem bypass)'
);

-- Isolamento cross-organization: org_b_admin nao enxerga nada da organizacao A.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000977', true);
select is(
  (select count(*)::integer from public.laboratory_orders),
  0,
  'organization_admin de outra organizacao nao enxerga nenhuma solicitacao (isolamento organizacao)'
);
select is(
  (select count(*)::integer from public.laboratory_results),
  0,
  'organization_admin de outra organizacao nao enxerga nenhum resultado (isolamento organizacao)'
);

-- === Imutabilidade estrutural: mesmo sem RLS/grants (bypassrls do owner), o
-- trigger BEFORE UPDATE/DELETE bloqueia incondicionalmente. ===================
reset role;
select throws_ok(
  $$ update public.laboratory_results set numeric_value = 999 where id = current_setting('pgtap.result_a')::uuid $$,
  '23P08',
  null,
  'imutabilidade estrutural: UPDATE em laboratory_results e bloqueado pelo trigger mesmo para o owner'
);
select throws_ok(
  $$ delete from public.laboratory_results where id = current_setting('pgtap.result_a')::uuid $$,
  '23P08',
  null,
  'imutabilidade estrutural: DELETE em laboratory_results e bloqueado pelo trigger mesmo para o owner'
);
select throws_ok(
  $$ update public.laboratory_order_items set exam_name = 'Alterado' where id = current_setting('pgtap.item_sodio')::uuid $$,
  '23P08',
  null,
  'imutabilidade estrutural: UPDATE em laboratory_order_items e bloqueado pelo trigger mesmo para o owner'
);
select throws_ok(
  $$ delete from public.laboratory_order_items where id = current_setting('pgtap.item_sodio')::uuid $$,
  '23P08',
  null,
  'imutabilidade estrutural: DELETE em laboratory_order_items e bloqueado pelo trigger mesmo para o owner'
);

-- Uma correcao nunca pode apontar para si mesma. So alcancavel especificando
-- "id" explicitamente (authenticated nao possui esse grant); testado aqui
-- com privilegio de owner.
select throws_ok(
  $$ do $body$
     declare v_id uuid := gen_random_uuid();
     begin
       insert into public.laboratory_results (id, organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id, result_type, numeric_value, status, resulted_at, corrects_result_id)
       values (v_id, '10000000-0000-4000-8000-000000000971', '20000000-0000-4000-8000-000000000971', '50000000-0000-4000-8000-000000000971', '60000000-0000-4000-8000-000000000971', current_setting('pgtap.order_1')::uuid, current_setting('pgtap.item_sodio')::uuid, 'numeric', 1, 'final', now(), v_id);
     end;
     $body$ $$,
  '23514',
  null,
  'uma correcao nao pode apontar para si mesma'
);

-- Cenario: as consultas de exames laboratoriais executam como authenticated.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000972', true);
select is(
  (select current_user)::text,
  'authenticated',
  'as consultas de exames laboratoriais executam como authenticated'
);

select * from finish();

rollback;
