-- Sprint 11B - Hardening clinico do modelo de resultados laboratoriais
--
-- Contexto:
-- As migrations 20260830040000/20260830050000 ja foram aplicadas e NAO sao
-- alteradas retroativamente. O modelo original de laboratory_results
-- funciona para exames de UM analito (ex.: sodio, potassio), mas colapsa
-- exames multicomponentes (hemograma, gasometria) em um unico registro
-- escalar. Esta migration incremental consolida definitivamente:
--
--   EXAME SOLICITADO (laboratory_order_items) != ANALITO/COMPONENTE
--   RESULTADO (laboratory_results)            != VALOR INDIVIDUAL
--   RESULTADO = VERSAO/CABECALHO SERIADO      COMPONENTE = VALOR CLINICO
--
-- Um resultado simples (1 analito) e um resultado de painel (N analitos) usam
-- exatamente o MESMO modelo: 1 componente = exame simples, N componentes =
-- painel. Nenhum modelo paralelo.
--
-- Tambem consolida a semantica de PRELIMINAR -> FINAL (finalization) e
-- FINAL -> FINAL CORRIGIDO (correction) como dois mecanismos de supersessao
-- DISTINTOS (finalization != correction), substituindo o campo generico
-- corrects_result_id (Sprint 11 nucleo) por supersedes_result_id +
-- supersession_reason. O campo corrects_result_id permanece LEGACY/
-- DEPRECATED, nunca reescrito, com leitura ainda compativel.
--
-- Nenhum SECURITY DEFINER; nenhum service_role; nenhuma nova capability
-- (permanecem 21); nenhuma alteracao de RLS alem do estritamente necessario
-- para a nova entidade (laboratory_result_components reusa
-- laboratory_exams.read/manage); nenhuma integracao externa; nenhuma
-- interpretacao clinica automatica; nenhuma IA.
--
-- SQLSTATE reaproveitado desta sprint (ja documentado): 23P08 (imutabilidade
-- estrutural de item/resultado/componente) e check_violation (23514) para as
-- demais violacoes de invariante clinico.

-- === 1. laboratory_result_components: snapshot imutavel por versao ============
--
-- Cada laboratory_results (uma VERSAO/cabecalho) possui seu proprio conjunto
-- de componentes, imutavel desde a criacao. Uma correcao ou finalizacao gera
-- um NOVO laboratory_results com seu PROPRIO conjunto de componentes -
-- nunca atualiza os componentes de uma versao anterior.

-- Suporte a FK composta de laboratory_result_components (abaixo): um
-- resultado so pode ser referenciado com o MESMO order_item_id/order_id/
-- hospital_id/organization_id que ja carrega. Precisa existir ANTES da
-- tabela de componentes, que a referencia.
alter table public.laboratory_results
  add constraint laboratory_results_id_item_order_hospital_org_unique
  unique (id, order_item_id, order_id, hospital_id, organization_id);

create table public.laboratory_result_components (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  hospital_id uuid not null,
  result_id uuid not null,
  order_id uuid not null,
  order_item_id uuid not null,
  local_code text,
  component_name text not null,
  result_type text not null,
  numeric_value numeric,
  text_value text,
  unit text,
  reference_range_text text,
  source_flag text,
  sort_order integer not null default 0,
  management_ref text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  constraint laboratory_result_components_hospital_organization_fk
    foreign key (hospital_id, organization_id)
    references public.hospitals(id, organization_id)
    on delete restrict,
  -- FK COMPOSTA: o componente so pode pertencer a um resultado que declara
  -- EXATAMENTE o mesmo order_item_id/order_id/hospital_id/organization_id
  -- aqui informados - impossivel, em nivel de banco, um componente "vazar"
  -- para o resultado de outro item, outra solicitacao, outro hospital ou
  -- outra organizacao.
  constraint laboratory_result_components_result_chain_fk
    foreign key (result_id, order_item_id, order_id, hospital_id, organization_id)
    references public.laboratory_results(id, order_item_id, order_id, hospital_id, organization_id)
    on delete restrict,
  constraint laboratory_result_components_management_ref_unique unique (management_ref),
  constraint laboratory_result_components_management_ref_format check (management_ref ~ '^[0-9a-f]{32}$'),
  constraint laboratory_result_components_component_name_not_blank check (btrim(component_name) <> ''),
  constraint laboratory_result_components_result_type_valid check (result_type in ('numeric', 'text')),
  -- numeric XOR text: nunca ambos, nunca nenhum (mesma semantica do
  -- cabecalho legado).
  constraint laboratory_result_components_numeric_xor_text check (
    (result_type = 'numeric' and numeric_value is not null and text_value is null)
    or (result_type = 'text' and text_value is not null and numeric_value is null)
  ),
  constraint laboratory_result_components_sort_order_non_negative check (sort_order >= 0)
);

create index laboratory_result_components_result_idx
  on public.laboratory_result_components(result_id, sort_order);
create index laboratory_result_components_order_item_idx
  on public.laboratory_result_components(order_item_id);
create index laboratory_result_components_hospital_idx
  on public.laboratory_result_components(hospital_id);

-- RLS fail-closed, mesmas permissoes ja existentes (nenhuma capability nova).
alter table public.laboratory_result_components enable row level security;

revoke all on table public.laboratory_result_components from public, anon, authenticated;

-- SELECT/INSERT apenas. NENHUM UPDATE, NENHUM DELETE (grant nunca concedido
-- - reforcado estruturalmente abaixo).
grant select on table public.laboratory_result_components to authenticated;
grant insert (
  organization_id, hospital_id, result_id, order_id, order_item_id, local_code,
  component_name, result_type, numeric_value, text_value, unit,
  reference_range_text, source_flag, sort_order
) on table public.laboratory_result_components to authenticated;

create policy laboratory_result_components_select_allowed
on public.laboratory_result_components
for select
to authenticated
using (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.read')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.read')
);

create policy laboratory_result_components_insert_manage
on public.laboratory_result_components
for insert
to authenticated
with check (
  app_private.current_user_has_hospital_permission(hospital_id, 'laboratory_exams.manage')
  or app_private.current_user_has_organization_permission(organization_id, 'laboratory_exams.manage')
);

-- Imutabilidade estrutural: reaproveita a mesma funcao ja usada por
-- laboratory_order_items/laboratory_results (Sprint 11 nucleo, SQLSTATE
-- 23P08) - nenhuma logica nova, mesmo principio append-only.
create trigger laboratory_result_components_block_update
before update on public.laboratory_result_components
for each row execute function app_private.block_laboratory_immutable_mutation();

create trigger laboratory_result_components_block_delete
before delete on public.laboratory_result_components
for each row execute function app_private.block_laboratory_immutable_mutation();

-- === 2. Supersessao explicita: finalization != correction ======================
--
-- supersedes_result_id/supersession_reason substituem, para NOVOS registros,
-- o campo generico corrects_result_id (que permanece na tabela, LEGACY,
-- nunca reescrito). Mesma protecao anti-bifurcacao (indice unico parcial),
-- mesma cadeia de FK composta self-referencial ja validada na Sprint 11
-- nucleo (reusa a unique constraint id/order_item_id/patient_id/episode_id/
-- hospital_id/organization_id ja existente).

alter table public.laboratory_results
  add column supersedes_result_id uuid,
  add column supersession_reason text;

alter table public.laboratory_results
  add constraint laboratory_results_supersedes_pair check (
    (supersedes_result_id is null) = (supersession_reason is null)
  ),
  add constraint laboratory_results_supersession_reason_valid check (
    supersession_reason is null or supersession_reason in ('finalization', 'correction')
  ),
  add constraint laboratory_results_supersedes_not_self check (
    supersedes_result_id is null or supersedes_result_id <> id
  ),
  -- FK COMPOSTA SELF-REFERENCIAL: mesma cadeia (item/paciente/episodio/
  -- hospital/organization) da correcao legada - impossivel, em nivel de
  -- banco, uma supersessao cruzar item, paciente, episodio, hospital ou
  -- organizacao.
  add constraint laboratory_results_supersedes_item_patient_episode_hospital_org_fk
    foreign key (supersedes_result_id, order_item_id, patient_id, episode_id, hospital_id, organization_id)
    references public.laboratory_results(id, order_item_id, patient_id, episode_id, hospital_id, organization_id)
    on delete restrict;

-- Anti-bifurcacao: cada resultado pode ser superseded diretamente por NO
-- MAXIMO um novo resultado (cadeia linear A -> B -> C; nunca A -> B e A -> C).
create unique index laboratory_results_supersedes_result_id_unique
  on public.laboratory_results (supersedes_result_id)
  where supersedes_result_id is not null;

-- Validacao da regra de negocio de cada mecanismo:
--   finalization: predecessor OBRIGATORIAMENTE preliminary; novo resultado
--                 OBRIGATORIAMENTE final.
--   correction:   predecessor OBRIGATORIAMENTE final; novo resultado
--                 OBRIGATORIAMENTE final.
create or replace function app_private.enforce_laboratory_result_supersession()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  predecessor_status text;
begin
  if new.supersedes_result_id is null then
    return new;
  end if;

  select status into predecessor_status
  from public.laboratory_results
  where id = new.supersedes_result_id;

  if new.supersession_reason = 'finalization' then
    if predecessor_status is distinct from 'preliminary' or new.status is distinct from 'final' then
      raise exception 'finalization requires a preliminary predecessor and a final new result'
        using errcode = 'check_violation';
    end if;
  elsif new.supersession_reason = 'correction' then
    if predecessor_status is distinct from 'final' or new.status is distinct from 'final' then
      raise exception 'correction requires a final predecessor and a final new result'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_laboratory_result_supersession() from public;
revoke all on function app_private.enforce_laboratory_result_supersession() from anon;
revoke all on function app_private.enforce_laboratory_result_supersession() from authenticated;

create trigger laboratory_results_enforce_supersession
before insert on public.laboratory_results
for each row execute function app_private.enforce_laboratory_result_supersession();

grant insert (supersedes_result_id, supersession_reason)
  on table public.laboratory_results to authenticated;

-- === 3. Colunas escalares legadas: LEGACY/DEPRECATED ============================
--
-- result_type/numeric_value/text_value/unit/reference_range_text/source_flag
-- em laboratory_results deixam de ser a fonte clinica principal. Dados
-- antigos permanecem intactos e legiveis (nenhuma linha existente e tocada).
-- Para NOVOS registros, o valor clinico vive exclusivamente em
-- laboratory_result_components; o cabecalho grava result_type/numeric_value/
-- text_value/unit/reference_range_text/source_flag = null. A constraint
-- abaixo substitui laboratory_results_numeric_xor_text (que exigia sempre um
-- dos dois preenchidos) por uma que tambem aceita cabecalho "vazio" (todos
-- null) - unica forma de acomodar o novo modelo sem tocar dados legados.

alter table public.laboratory_results
  drop constraint laboratory_results_numeric_xor_text,
  alter column result_type drop not null;

alter table public.laboratory_results
  drop constraint laboratory_results_result_type_valid,
  add constraint laboratory_results_result_type_valid check (
    result_type is null or result_type in ('numeric', 'text')
  ),
  add constraint laboratory_results_legacy_scalar_consistency check (
    (result_type is null and numeric_value is null and text_value is null
      and unit is null and reference_range_text is null and source_flag is null)
    or (result_type = 'numeric' and numeric_value is not null and text_value is null)
    or (result_type = 'text' and text_value is not null and numeric_value is null)
  );

-- Protecao incremental: avaliada e conscientemente NAO implementada como
-- REVOKE de grant de coluna. Um REVOKE quebraria a via de compatibilidade
-- legada em si (dados legados legitimos - simulados nos testes como seed de
-- nivel "pre-11B" - tambem dependem do mesmo grant para existir). A
-- protecao real e ARQUITETURAL, em duas camadas independentes: (1) a RPC
-- create_laboratory_result_with_components - unico caminho de escrita usado
-- pelas Server Actions a partir desta sprint - jamais referencia
-- result_type/numeric_value/text_value/unit/reference_range_text/
-- source_flag no seu INSERT em laboratory_results, portanto todo resultado
-- NOVO grava esses campos como null estruturalmente, nunca por disciplina;
-- (2) a constraint laboratory_results_legacy_scalar_consistency acima, que
-- so aceita um cabecalho "hibrido" (result_type preenchido MAS sem
-- corresponder a um XOR valido) rejeitado. Dados ja gravados pela Sprint 11
-- nucleo permanecem integralmente legiveis - nenhum DELETE, nenhum UPDATE,
-- nenhuma migracao de dado, nenhuma alteracao de grant.

-- === 4. Criacao atomica: resultado + componentes em uma unica transacao =======
--
-- SECURITY INVOKER: a funcao nao contorna RLS - cada INSERT interno continua
-- sujeito as mesmas policies de laboratory_results/laboratory_result_components
-- do usuario chamador. Nenhum bypass de autorizacao; apenas atomicidade
-- (se qualquer insert falhar, a chamada inteira e revertida - nunca um
-- resultado sem componentes, nunca um componente sem cabecalho). A camada do
-- navegador continua enviando somente referencias opacas; e a Server Action
-- (nao esta funcao) quem resolve patient_id/episode_id/order_id/
-- order_item_id/hospital_id/organization_id a partir delas antes de chamar
-- esta funcao - a funcao em si nao le cookie, sessao ou contexto algum.
create or replace function public.create_laboratory_result_with_components(
  p_organization_id uuid,
  p_hospital_id uuid,
  p_patient_id uuid,
  p_episode_id uuid,
  p_order_id uuid,
  p_order_item_id uuid,
  p_status text,
  p_resulted_at timestamptz,
  p_supersedes_result_id uuid,
  p_supersession_reason text,
  p_components jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_result_id uuid;
  v_component jsonb;
begin
  if jsonb_typeof(p_components) is distinct from 'array' or jsonb_array_length(p_components) = 0 then
    raise exception 'at least one component is required'
      using errcode = 'check_violation';
  end if;

  insert into public.laboratory_results (
    organization_id, hospital_id, patient_id, episode_id, order_id, order_item_id,
    status, resulted_at, supersedes_result_id, supersession_reason
  ) values (
    p_organization_id, p_hospital_id, p_patient_id, p_episode_id, p_order_id, p_order_item_id,
    p_status, p_resulted_at, p_supersedes_result_id, p_supersession_reason
  )
  returning id into v_result_id;

  for v_component in select * from jsonb_array_elements(p_components)
  loop
    insert into public.laboratory_result_components (
      organization_id, hospital_id, result_id, order_id, order_item_id,
      local_code, component_name, result_type, numeric_value, text_value,
      unit, reference_range_text, source_flag, sort_order
    ) values (
      p_organization_id, p_hospital_id, v_result_id, p_order_id, p_order_item_id,
      nullif(v_component->>'localCode', ''),
      v_component->>'componentName',
      v_component->>'resultType',
      case when v_component->>'numericValue' is null then null else (v_component->>'numericValue')::numeric end,
      v_component->>'textValue',
      nullif(v_component->>'unit', ''),
      nullif(v_component->>'referenceRangeText', ''),
      nullif(v_component->>'sourceFlag', ''),
      coalesce((v_component->>'sortOrder')::integer, 0)
    );
  end loop;

  return v_result_id;
end;
$$;

revoke all on function public.create_laboratory_result_with_components(
  uuid, uuid, uuid, uuid, uuid, uuid, text, timestamptz, uuid, text, jsonb
) from public;
revoke all on function public.create_laboratory_result_with_components(
  uuid, uuid, uuid, uuid, uuid, uuid, text, timestamptz, uuid, text, jsonb
) from anon;
grant execute on function public.create_laboratory_result_with_components(
  uuid, uuid, uuid, uuid, uuid, uuid, text, timestamptz, uuid, text, jsonb
) to authenticated;
