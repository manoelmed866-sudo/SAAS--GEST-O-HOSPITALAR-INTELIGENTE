-- Sprint 10 (hardening incremental) - Integridade do ciclo de vida dos sinais vitais
--
-- Contexto:
-- A migration 20260830010000 ja foi aplicada e NAO e alterada retroativamente.
-- Esta migration incremental implementa, em nivel de banco (nao apenas na
-- UI), os invariantes de sinais vitais: somente episodio aberto recebe novo
-- registro (original ou correcao), recorded_at dentro de limites coerentes, e
-- imutabilidade ESTRUTURAL (nenhum UPDATE, nenhum DELETE, em nenhuma
-- circunstancia, mesmo alem dos grants ja ausentes na migration anterior).
--
-- Nenhuma alteracao de RLS, policies, grants ou permissoes. Nenhuma RPC nova;
-- nenhum SECURITY DEFINER; nenhum SQL dinamico; nenhuma alteracao de schema
-- (colunas, tipos, indices); nenhum dado real.
--
-- SQLSTATE dedicado (classe 23 = violacao de integridade, subclasse livre nao
-- atribuida pelo PostgreSQL, seguindo a mesma convencao das Sprints 07/08:
-- 23P02-23P06 ja em uso):
--   23P07 - sinal vital e imutavel (nenhum UPDATE, nenhum DELETE, jamais).
-- check_violation (23514) - registro criado fora de episodio aberto, ou
--   recorded_at fora dos limites coerentes (mesmo codigo ja usado pelas
--   sprints anteriores para "vinculo/valor indisponivel").

-- === 1. Sinal vital so pode ser criado (original ou correcao) em episodio aberto =

create or replace function app_private.enforce_vital_sign_episode_open()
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

revoke all on function app_private.enforce_vital_sign_episode_open() from public;
revoke all on function app_private.enforce_vital_sign_episode_open() from anon;
revoke all on function app_private.enforce_vital_sign_episode_open() from authenticated;

create trigger vital_sign_records_enforce_episode_open
before insert on public.vital_sign_records
for each row execute function app_private.enforce_vital_sign_episode_open();

-- === 2. recorded_at coerente: nao antes da abertura do episodio, nao no futuro
--        alem de pequena tolerancia tecnica de relogio (5 minutos) ===========
-- recorded_at != created_at: recorded_at e o instante CLINICO informado pelo
-- usuario (pode ser lancado retrospectivamente), created_at (default now(),
-- imutavel) e sempre o instante de gravacao no sistema.

create or replace function app_private.enforce_vital_sign_recorded_at_bounds()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.recorded_at > now() + interval '5 minutes' then
    raise exception 'recorded_at cannot be in the future'
      using errcode = 'check_violation';
  end if;

  if not exists (
    select 1
    from public.care_episodes e
    where e.id = new.episode_id
      and e.hospital_id = new.hospital_id
      and new.recorded_at >= e.opened_at
  ) then
    raise exception 'recorded_at cannot precede episode opening'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_vital_sign_recorded_at_bounds() from public;
revoke all on function app_private.enforce_vital_sign_recorded_at_bounds() from anon;
revoke all on function app_private.enforce_vital_sign_recorded_at_bounds() from authenticated;

create trigger vital_sign_records_enforce_recorded_at_bounds
before insert on public.vital_sign_records
for each row execute function app_private.enforce_vital_sign_recorded_at_bounds();

-- === 3. Imutabilidade estrutural: nenhum UPDATE, nenhum DELETE, jamais =======
-- A migration anterior ja nao concede grant de UPDATE/DELETE a authenticated
-- (bloqueio por privilegio, 42501). Este trigger reforca a imutabilidade no
-- proprio nivel estrutural da tabela, incondicionalmente, independente de
-- qualquer grant presente ou futuro: um sinal vital registrado nunca muda e
-- nunca desaparece. Correcao e SEMPRE um novo registro (corrects_record_id).

create or replace function app_private.block_vital_sign_record_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'vital sign records are immutable (append-only)'
    using errcode = '23P07';
end;
$$;

revoke all on function app_private.block_vital_sign_record_mutation() from public;
revoke all on function app_private.block_vital_sign_record_mutation() from anon;
revoke all on function app_private.block_vital_sign_record_mutation() from authenticated;

create trigger vital_sign_records_block_update
before update on public.vital_sign_records
for each row execute function app_private.block_vital_sign_record_mutation();

create trigger vital_sign_records_block_delete
before delete on public.vital_sign_records
for each row execute function app_private.block_vital_sign_record_mutation();
