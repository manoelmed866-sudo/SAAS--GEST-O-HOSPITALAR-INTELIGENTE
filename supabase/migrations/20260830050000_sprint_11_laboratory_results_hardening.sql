-- Sprint 11 (hardening) - Integridade do ciclo de vida de exames laboratoriais
--
-- Contexto:
-- A migration 20260830040000 ja foi aplicada e NAO e alterada
-- retroativamente. Esta migration incremental implementa, em nivel de
-- banco, os invariantes de exames laboratoriais: nova solicitacao somente em
-- episodio aberto; solicitacao cancelada nunca recebe novo resultado;
-- `resulted_at` dentro de limites coerentes; solicitacao cancelada e
-- imutavel (nenhuma transicao de status posterior); imutabilidade
-- ESTRUTURAL de itens e resultados (nenhum UPDATE, nenhum DELETE, em
-- nenhuma circunstancia); e a mesma semantica madura da Sprint 10 de cadeia
-- de correcao linear sem bifurcacao (indice unico parcial em
-- corrects_result_id).
--
-- Nenhuma alteracao de RLS, policies, grants ou permissoes alem do ja
-- concedido na migration anterior. Nenhuma RPC nova; nenhum SECURITY
-- DEFINER; nenhum SQL dinamico; nenhuma alteracao de schema (colunas,
-- tipos); nenhum dado real.
--
-- SQLSTATE dedicado (classe 23 = violacao de integridade, subclasse livre,
-- seguindo a mesma convencao das Sprints 07/08/10: 23P02-23P07 ja em uso):
--   23P08 - item/resultado laboratorial e imutavel (nenhum UPDATE, nenhum
--           DELETE, jamais).
--   23P09 - solicitacao laboratorial cancelada e imutavel (nenhuma
--           transicao de status posterior).
-- check_violation (23514) - solicitacao fora de episodio aberto, resultado
--   para solicitacao cancelada, ou resulted_at fora dos limites coerentes.

-- === 1. Solicitacao so pode ser criada em episodio aberto ======================

create or replace function app_private.enforce_laboratory_order_episode_open()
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

revoke all on function app_private.enforce_laboratory_order_episode_open() from public;
revoke all on function app_private.enforce_laboratory_order_episode_open() from anon;
revoke all on function app_private.enforce_laboratory_order_episode_open() from authenticated;

create trigger laboratory_orders_enforce_episode_open
before insert on public.laboratory_orders
for each row execute function app_private.enforce_laboratory_order_episode_open();

-- === 2. Solicitacao cancelada e imutavel: nenhuma transicao de status ==========
-- posterior (nao pode ser "descancelada" nem seguir fluxo normal). As demais
-- colunas ja sao protegidas apenas por grant de coluna (status/collected_at/
-- collected_by); este trigger reforca estruturalmente que uma vez
-- cancelada, a solicitacao nunca mais muda.

create or replace function app_private.block_cancelled_laboratory_order_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'cancelled' then
    raise exception 'cancelled laboratory order is immutable'
      using errcode = '23P09';
  end if;

  return new;
end;
$$;

revoke all on function app_private.block_cancelled_laboratory_order_update() from public;
revoke all on function app_private.block_cancelled_laboratory_order_update() from anon;
revoke all on function app_private.block_cancelled_laboratory_order_update() from authenticated;

create trigger laboratory_orders_block_cancelled_update
before update on public.laboratory_orders
for each row execute function app_private.block_cancelled_laboratory_order_update();

-- === 3. Resultado nao pode ser lancado para solicitacao cancelada ==============
-- nem para episodio que deixou de estar aberto (mesmo principio de "nenhum
-- dado clinico novo em episodio fechado" das Sprints 07-10).

create or replace function app_private.enforce_laboratory_result_order_state()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.laboratory_orders o
    where o.id = new.order_id
      and o.hospital_id = new.hospital_id
      and o.status = 'cancelled'
  ) then
    raise exception 'cancelled laboratory order does not accept new results'
      using errcode = 'check_violation';
  end if;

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

revoke all on function app_private.enforce_laboratory_result_order_state() from public;
revoke all on function app_private.enforce_laboratory_result_order_state() from anon;
revoke all on function app_private.enforce_laboratory_result_order_state() from authenticated;

create trigger laboratory_results_enforce_order_state
before insert on public.laboratory_results
for each row execute function app_private.enforce_laboratory_result_order_state();

-- === 4. resulted_at coerente: nao antes da abertura do episodio, nao no futuro
--        alem de pequena tolerancia tecnica de relogio (5 minutos) ===========
-- resulted_at != created_at: resulted_at e o instante em que o LABORATORIO
-- apurou/liberou o resultado (informado pelo usuario ao registrar), sempre
-- distinto de created_at (default now(), imutavel - instante de GRAVACAO).

create or replace function app_private.enforce_laboratory_result_resulted_at_bounds()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.resulted_at > now() + interval '5 minutes' then
    raise exception 'resulted_at cannot be in the future'
      using errcode = 'check_violation';
  end if;

  if not exists (
    select 1
    from public.care_episodes e
    where e.id = new.episode_id
      and e.hospital_id = new.hospital_id
      and new.resulted_at >= e.opened_at
  ) then
    raise exception 'resulted_at cannot precede episode opening'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_laboratory_result_resulted_at_bounds() from public;
revoke all on function app_private.enforce_laboratory_result_resulted_at_bounds() from anon;
revoke all on function app_private.enforce_laboratory_result_resulted_at_bounds() from authenticated;

create trigger laboratory_results_enforce_resulted_at_bounds
before insert on public.laboratory_results
for each row execute function app_private.enforce_laboratory_result_resulted_at_bounds();

-- === 5. Imutabilidade estrutural: itens e resultados nunca mudam, jamais ======
-- A migration anterior ja nao concede grant de UPDATE/DELETE a authenticated
-- nestas duas tabelas (bloqueio por privilegio, 42501). Estes triggers
-- reforcam a imutabilidade no proprio nivel estrutural, incondicionalmente,
-- independente de qualquer grant presente ou futuro: um resultado
-- laboratorial registrado nunca muda e nunca desaparece. Correcao e SEMPRE
-- um novo registro (corrects_result_id).

create or replace function app_private.block_laboratory_immutable_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'laboratory order items and results are immutable (append-only)'
    using errcode = '23P08';
end;
$$;

revoke all on function app_private.block_laboratory_immutable_mutation() from public;
revoke all on function app_private.block_laboratory_immutable_mutation() from anon;
revoke all on function app_private.block_laboratory_immutable_mutation() from authenticated;

create trigger laboratory_order_items_block_update
before update on public.laboratory_order_items
for each row execute function app_private.block_laboratory_immutable_mutation();

create trigger laboratory_order_items_block_delete
before delete on public.laboratory_order_items
for each row execute function app_private.block_laboratory_immutable_mutation();

create trigger laboratory_results_block_update
before update on public.laboratory_results
for each row execute function app_private.block_laboratory_immutable_mutation();

create trigger laboratory_results_block_delete
before delete on public.laboratory_results
for each row execute function app_private.block_laboratory_immutable_mutation();

-- === 6. Cadeia de correcao: linear, nunca bifurcada ============================
-- Mesma semantica madura da Sprint 10 (hardening pre-merge): garante, em
-- nivel de banco, que cada resultado recebe NO MAXIMO uma correcao DIRETA.
-- Cadeias lineares (A corrigido por B, corrigido por C) permanecem livres;
-- bifurcacoes (duas correcoes diretas para o mesmo resultado) sao
-- rejeitadas por violacao de unicidade.

create unique index laboratory_results_corrects_result_id_unique
  on public.laboratory_results (corrects_result_id)
  where corrects_result_id is not null;
