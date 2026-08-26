-- Sprint 07 (hardening incremental) - Integridade do ciclo de vida clinico
--
-- Contexto:
-- A migration 20260826010000 ja foi aplicada e NAO e alterada retroativamente.
-- Esta migration incremental implementa, em nivel de banco (nao apenas na
-- UI), os invariantes de ciclo de vida do episodio e da evolucao clinica.
-- Todas as funcoes rodam sob o proprio usuario, com search_path vazio e
-- portanto sob RLS: um vinculo invisivel equivale a vinculo inexistente.
--
-- Nenhuma alteracao de RLS, policies, grants ou permissoes. Nenhuma RPC nova;
-- nenhum SECURITY DEFINER; nenhum SQL dinamico; nenhuma alteracao de schema
-- (colunas, tipos, indices); nenhum dado real.
--
-- SQLSTATEs dedicados (classe 23 = violacao de integridade, subclasses livres
-- nao atribuidas pelo PostgreSQL) para que a camada de aplicacao distinga
-- cada condicao SEM inspecionar texto de mensagem ou nome de constraint:
--   23P02 - episodio fechado nao pode ser reaberto/alterado.
--   23P03 - episodio nao pode ser fechado com evolucao(oes) em rascunho.
--   23P04 - evolucao finalizada e imutavel (nenhuma alteracao posterior).
--   check_violation (23514) - evolucao criada fora de episodio aberto, ou
--     adendo apontando para evolucao ainda nao finalizada (mesmo codigo ja
--     usado pelas sprints anteriores para "vinculo indisponivel").

-- === 1. Evolucao so pode ser criada em episodio aberto =======================

create or replace function app_private.enforce_clinical_note_episode_open()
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

revoke all on function app_private.enforce_clinical_note_episode_open() from public;
revoke all on function app_private.enforce_clinical_note_episode_open() from anon;
revoke all on function app_private.enforce_clinical_note_episode_open() from authenticated;

create trigger clinical_notes_enforce_episode_open
before insert on public.clinical_notes
for each row execute function app_private.enforce_clinical_note_episode_open();

-- === 2. Evolucao finalizada e imutavel ========================================
-- Bloqueia QUALQUER alteracao posterior a uma linha ja finalizada, incluindo
-- tentativa de voltar para draft. A propria transicao draft -> finalized NAO
-- e bloqueada por este trigger (old.status ainda e 'draft' nesse instante).

create or replace function app_private.block_finalized_clinical_note_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'finalized' then
    raise exception 'finalized clinical note cannot be modified'
      using errcode = '23P04';
  end if;

  return new;
end;
$$;

revoke all on function app_private.block_finalized_clinical_note_mutation() from public;
revoke all on function app_private.block_finalized_clinical_note_mutation() from anon;
revoke all on function app_private.block_finalized_clinical_note_mutation() from authenticated;

create trigger clinical_notes_block_finalized_mutation
before update on public.clinical_notes
for each row execute function app_private.block_finalized_clinical_note_mutation();

-- === 3. finalized_at/finalized_by sao exclusivamente trigger-managed =========
-- A coluna nao recebe grant de UPDATE (migration anterior); mesmo assim este
-- trigger sobrescreve qualquer valor incidental, garantindo autoria e
-- instante confiaveis a partir de auth.uid()/now() no momento exato da
-- transicao draft -> finalized. Fora dessa transicao, os campos nao mudam.

create or replace function app_private.set_clinical_note_finalization_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'finalized' and old.status = 'draft' then
    new.finalized_at := now();
    new.finalized_by := auth.uid();
  end if;

  return new;
end;
$$;

revoke all on function app_private.set_clinical_note_finalization_fields() from public;
revoke all on function app_private.set_clinical_note_finalization_fields() from anon;
revoke all on function app_private.set_clinical_note_finalization_fields() from authenticated;

create trigger clinical_notes_set_finalization_fields
before update on public.clinical_notes
for each row execute function app_private.set_clinical_note_finalization_fields();

-- === 4. Adendo somente sobre evolucao finalizada ==============================
-- A FK composta (clinical_note_id, patient_id, episode_id, hospital_id) ja
-- garante que o adendo aponta para uma evolucao do MESMO paciente, episodio e
-- hospital declarados. Este trigger acrescenta a exigencia de que a evolucao
-- ja esteja finalizada: adendo nunca corrige um rascunho, apenas um registro
-- definitivo.

create or replace function app_private.enforce_addendum_on_finalized_note()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.clinical_notes n
    where n.id = new.clinical_note_id
      and n.hospital_id = new.hospital_id
      and n.status = 'finalized'
  ) then
    raise exception 'clinical note is not finalized'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_addendum_on_finalized_note() from public;
revoke all on function app_private.enforce_addendum_on_finalized_note() from anon;
revoke all on function app_private.enforce_addendum_on_finalized_note() from authenticated;

create trigger clinical_note_addenda_enforce_finalized_note
before insert on public.clinical_note_addenda
for each row execute function app_private.enforce_addendum_on_finalized_note();

-- === 5. Episodio fechado nao pode ser reaberto ou alterado ====================
-- Bloqueia QUALQUER alteracao posterior a um episodio ja fechado. Nao ha
-- caminho, manual ou automatico, de volta a 'open'.

create or replace function app_private.block_episode_reopen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'closed' then
    raise exception 'closed episode cannot be reopened or modified'
      using errcode = '23P02';
  end if;

  return new;
end;
$$;

revoke all on function app_private.block_episode_reopen() from public;
revoke all on function app_private.block_episode_reopen() from anon;
revoke all on function app_private.block_episode_reopen() from authenticated;

create trigger care_episodes_block_reopen
before update on public.care_episodes
for each row execute function app_private.block_episode_reopen();

-- === 6. Episodio nao fecha com evolucao(oes) em rascunho pendente ============
-- Decisao explicita: NENHUMA cascata automatica de finalizacao. O fluxo
-- correto e (1) finalizar ou (2) nunca deixar rascunho pendente, e so entao
-- fechar o episodio.

create or replace function app_private.block_episode_close_with_draft_notes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'open' and new.status = 'closed' then
    if exists (
      select 1
      from public.clinical_notes n
      where n.episode_id = old.id
        and n.hospital_id = old.hospital_id
        and n.status = 'draft'
    ) then
      raise exception 'episode has pending draft clinical notes'
        using errcode = '23P03';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function app_private.block_episode_close_with_draft_notes() from public;
revoke all on function app_private.block_episode_close_with_draft_notes() from anon;
revoke all on function app_private.block_episode_close_with_draft_notes() from authenticated;

create trigger care_episodes_block_close_with_draft_notes
before update on public.care_episodes
for each row execute function app_private.block_episode_close_with_draft_notes();

-- === 7. closed_at/closed_by sao exclusivamente trigger-managed ===============
-- A coluna nao recebe grant de UPDATE (migration anterior); mesmo assim este
-- trigger sobrescreve qualquer valor incidental, garantindo autoria e
-- instante confiaveis a partir de auth.uid()/now() no momento exato da
-- transicao open -> closed.

create or replace function app_private.set_episode_closure_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'closed' and old.status = 'open' then
    new.closed_at := now();
    new.closed_by := auth.uid();
  end if;

  return new;
end;
$$;

revoke all on function app_private.set_episode_closure_fields() from public;
revoke all on function app_private.set_episode_closure_fields() from anon;
revoke all on function app_private.set_episode_closure_fields() from authenticated;

create trigger care_episodes_set_closure_fields
before update on public.care_episodes
for each row execute function app_private.set_episode_closure_fields();
