-- Sprint 08 (hardening incremental) - Integridade do ciclo de vida da ocupacao
--
-- Contexto:
-- A migration 20260826030000 ja foi aplicada e NAO e alterada retroativamente.
-- Esta migration incremental implementa, em nivel de banco, os invariantes de
-- ciclo de vida da ocupacao de leito e a operacao de transferencia atomica.
-- Todas as funcoes rodam sob o proprio usuario, com search_path vazio e
-- portanto sob RLS: um vinculo invisivel equivale a vinculo inexistente.
--
-- Nenhuma alteracao de RLS, policies ou grants das tabelas existentes alem do
-- necessario para a RPC de transferencia (que reutiliza os grants ja
-- concedidos). Nenhum SECURITY DEFINER; nenhum SQL dinamico; nenhuma
-- alteracao de schema (colunas, tipos, indices); nenhum dado real.
--
-- SQLSTATEs dedicados (classe 23, subclasses livres, mesma familia usada
-- pela Sprint 07) para que a camada de aplicacao distinga cada condicao sem
-- inspecionar texto de mensagem ou nome de constraint:
--   23P05 - ocupacao encerrada nao pode ser reaberta/alterada.
--   23P06 - leito estrutural nao pode ser desativado enquanto ocupado.
--   check_violation (23514) - ocupacao criada fora de episodio aberto, em
--     leito inativo, ou (na RPC de transferencia) leito de destino invalido.

-- === 1. Ocupacao so pode ser criada em episodio aberto (invariantes A, G) ====

create or replace function app_private.enforce_bed_occupancy_episode_open()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.care_episodes e
    where e.id = new.episode_id
      and e.hospital_id = new.hospital_id
      and e.status = 'open'
  ) then
    raise exception 'referenced episode is not open'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_bed_occupancy_episode_open() from public;
revoke all on function app_private.enforce_bed_occupancy_episode_open() from anon;
revoke all on function app_private.enforce_bed_occupancy_episode_open() from authenticated;

create trigger bed_occupancies_enforce_episode_open
before insert on public.bed_occupancies
for each row execute function app_private.enforce_bed_occupancy_episode_open();

-- === 2. Ocupacao so pode ser criada em leito ativo (invariante B) ============

create or replace function app_private.enforce_bed_occupancy_bed_active()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.hospital_beds b
    where b.id = new.bed_id
      and b.hospital_id = new.hospital_id
      and b.status = 'active'
  ) then
    raise exception 'referenced bed is not active'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_bed_occupancy_bed_active() from public;
revoke all on function app_private.enforce_bed_occupancy_bed_active() from anon;
revoke all on function app_private.enforce_bed_occupancy_bed_active() from authenticated;

create trigger bed_occupancies_enforce_bed_active
before insert on public.bed_occupancies
for each row execute function app_private.enforce_bed_occupancy_bed_active();

-- === 3. Ocupacao encerrada e imutavel (invariante H) ==========================
-- Bloqueia QUALQUER alteracao posterior a uma linha ja encerrada, incluindo
-- tentativa de reabrir (voltar ended_at para null). A propria transicao
-- ativa -> encerrada NAO e bloqueada por este trigger (old.ended_at ainda e
-- null nesse instante).

create or replace function app_private.block_ended_bed_occupancy_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.ended_at is not null then
    raise exception 'ended bed occupancy cannot be modified'
      using errcode = '23P05';
  end if;

  return new;
end;
$$;

revoke all on function app_private.block_ended_bed_occupancy_mutation() from public;
revoke all on function app_private.block_ended_bed_occupancy_mutation() from anon;
revoke all on function app_private.block_ended_bed_occupancy_mutation() from authenticated;

create trigger bed_occupancies_block_ended_mutation
before update on public.bed_occupancies
for each row execute function app_private.block_ended_bed_occupancy_mutation();

-- === 4. ended_at/ended_by sao exclusivamente trigger-managed ==================
-- ended_at recebe grant de UPDATE (migration anterior) para que o cliente
-- possa disparar a transicao, mas o valor enviado e sempre substituido por
-- now(); ended_by nunca recebe grant e e definido aqui a partir de
-- auth.uid(). Garante autoria e instante confiaveis no momento exato da
-- liberacao do leito.

create or replace function app_private.set_bed_occupancy_release_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.ended_at is null and new.ended_at is not null then
    new.ended_at := now();
    new.ended_by := auth.uid();
  end if;

  return new;
end;
$$;

revoke all on function app_private.set_bed_occupancy_release_fields() from public;
revoke all on function app_private.set_bed_occupancy_release_fields() from anon;
revoke all on function app_private.set_bed_occupancy_release_fields() from authenticated;

create trigger bed_occupancies_set_release_fields
before update on public.bed_occupancies
for each row execute function app_private.set_bed_occupancy_release_fields();

-- === 5. Leito nao pode ser desativado enquanto ocupado (invariante I) ========
-- Protecao incremental sobre hospital_beds (Sprint 05), sem alterar a
-- migration original nem seus grants/policies: apenas um trigger adicional.

create or replace function app_private.block_bed_deactivation_while_occupied()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'inactive' and old.status = 'active' then
    if exists (
      select 1
      from public.bed_occupancies o
      where o.bed_id = old.id
        and o.hospital_id = old.hospital_id
        and o.ended_at is null
    ) then
      raise exception 'bed cannot be deactivated while occupied'
        using errcode = '23P06';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function app_private.block_bed_deactivation_while_occupied() from public;
revoke all on function app_private.block_bed_deactivation_while_occupied() from anon;
revoke all on function app_private.block_bed_deactivation_while_occupied() from authenticated;

create trigger hospital_beds_block_deactivation_while_occupied
before update on public.hospital_beds
for each row execute function app_private.block_bed_deactivation_while_occupied();

-- === 6. Transferencia atomica de leito (invariante F) =========================
-- Encerra a ocupacao ativa do episodio (se houver) e cria a nova ocupacao no
-- leito de destino em uma UNICA transacao implicita de funcao. SECURITY
-- INVOKER: roda inteiramente sob o papel e o RLS do usuario chamador, sem
-- service_role e sem bypass. Os mesmos grants e policies de INSERT/UPDATE em
-- bed_occupancies (migration anterior) sao reaplicados aqui; a funcao nao
-- concede nenhum privilegio adicional. Se a ocupacao de origem nao existir
-- (primeira atribuicao), o UPDATE apenas afeta zero linhas e a funcao se
-- comporta como uma atribuicao simples.

create or replace function public.transfer_episode_bed(
  target_episode_id uuid,
  target_bed_id uuid
)
returns public.bed_occupancies
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_hospital_id uuid;
  v_organization_id uuid;
  v_new_occupancy public.bed_occupancies;
begin
  select e.hospital_id, e.organization_id
    into v_hospital_id, v_organization_id
  from public.care_episodes e
  where e.id = target_episode_id;

  if not found then
    raise exception 'episode not found'
      using errcode = 'check_violation';
  end if;

  update public.bed_occupancies
  set ended_at = now()
  where episode_id = target_episode_id
    and hospital_id = v_hospital_id
    and ended_at is null;

  insert into public.bed_occupancies (organization_id, hospital_id, episode_id, bed_id)
  values (v_organization_id, v_hospital_id, target_episode_id, target_bed_id)
  returning * into v_new_occupancy;

  return v_new_occupancy;
end;
$$;

revoke all on function public.transfer_episode_bed(uuid, uuid) from public;
revoke all on function public.transfer_episode_bed(uuid, uuid) from anon;
grant execute on function public.transfer_episode_bed(uuid, uuid) to authenticated;
