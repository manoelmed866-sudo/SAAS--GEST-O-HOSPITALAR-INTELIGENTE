-- Sprint 06 (hardening incremental) - Integridade referencial da rede
--
-- Contexto:
-- A migration 20260716010000 ja foi aplicada e NAO e alterada retroativamente.
-- Esta migration incremental fecha duas lacunas de integridade detectadas na
-- auditoria somente leitura da Sprint 06 (achados M-1 e M-2).
--
-- Invariante permanente garantido a partir daqui:
--   Um public.referral_pathways com status = 'active' so pode existir se a
--   external_facility vinculada estiver 'active' E o communication_channel
--   vinculado estiver 'active'.
--
-- M-1 (ativacao do fluxo): a protecao original cobria apenas INSERT. Passa a
--   cobrir tambem UPDATE, tanto a transicao inactive -> active quanto a troca
--   de facility_id/channel_id em um fluxo ativo (defesa em profundidade: hoje
--   essas colunas nem sequer possuem grant de UPDATE para authenticated).
--
-- M-2 (desativacao dos pais): uma external_facility ou um
--   communication_channel nao pode transitar de 'active' para 'inactive'
--   enquanto existir referral_pathway ativo dependente no MESMO hospital.
--
-- Decisao explicita: NENHUMA cascata automatica. O fluxo administrativo
-- correto e (1) desativar os fluxos dependentes e (2) so entao desativar a
-- unidade externa ou o canal. Desativar o pai em cascata apagaria a intencao
-- do administrador sobre cada fluxo e tornaria a reativacao ambigua.
--
-- Limites desta migration:
-- - Nenhuma alteracao de RLS, policies, grants ou permissoes.
-- - Nenhuma RPC nova; nenhum SECURITY DEFINER; nenhum SQL dinamico.
-- - Nenhuma alteracao de esquema (colunas, tipos, indices) e nenhum dado real.
-- - Todas as funcoes rodam sob o proprio usuario, com search_path vazio, e
--   portanto sob RLS: um vinculo invisivel equivale a vinculo inexistente.

-- === 1. M-1: invariante de vinculo ativo tambem no UPDATE do fluxo ===========
-- Substitui a funcao original preservando o comportamento de INSERT e passando
-- a avaliar UPDATE. A verificacao so ocorre quando a linha RESULTANTE e ativa;
-- desativar um fluxo nunca e bloqueado por esta regra.

create or replace function app_private.enforce_active_referral_links()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  must_check boolean;
begin
  if tg_op = 'INSERT' then
    -- Fluxo nascendo ativo exige os dois vinculos ativos. Fluxo nascendo
    -- inativo e mera configuracao dormente e nao viola o invariante.
    must_check := new.status = 'active';
  else
    -- Reavalia sempre que o resultado for ativo E algo relevante mudou:
    -- reativacao (inactive -> active) ou troca de vinculo/hospital em um
    -- fluxo ativo. Um UPDATE que apenas repete o estado ativo nao repete a
    -- verificacao, preservando o comportamento idempotente ja existente.
    must_check := new.status = 'active'
      and (
        old.status is distinct from 'active'
        or new.facility_id is distinct from old.facility_id
        or new.channel_id is distinct from old.channel_id
        or new.hospital_id is distinct from old.hospital_id
      );
  end if;

  if not must_check then
    return new;
  end if;

  if not exists (
    select 1
    from public.external_facilities f
    where f.id = new.facility_id
      and f.hospital_id = new.hospital_id
      and f.status = 'active'
  ) then
    raise exception 'referenced external facility is not active'
      using errcode = 'check_violation';
  end if;

  if not exists (
    select 1
    from public.communication_channels c
    where c.id = new.channel_id
      and c.hospital_id = new.hospital_id
      and c.status = 'active'
  ) then
    raise exception 'referenced communication channel is not active'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke all on function app_private.enforce_active_referral_links() from public;
revoke all on function app_private.enforce_active_referral_links() from anon;
revoke all on function app_private.enforce_active_referral_links() from authenticated;

-- O trigger de INSERT criado em 20260716010000 permanece intacto e passa a
-- executar a funcao endurecida. Este trigger acrescenta a cobertura de UPDATE.
create trigger referral_pathways_enforce_active_links_on_update
before update on public.referral_pathways
for each row execute function app_private.enforce_active_referral_links();

-- === 2. M-2: pais nao podem ser desativados com fluxo ativo dependente =======
-- SQLSTATE dedicado 23P02 (classe 23 = violacao de integridade; subclasse livre
-- nao atribuida pelo PostgreSQL) para que a aplicacao distinga esta condicao de
-- qualquer outra violacao SEM inspecionar texto de mensagem ou nome de
-- constraint. A mensagem interna nunca chega ao usuario final.

create or replace function app_private.block_facility_deactivation_with_active_pathways()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'active' and new.status = 'inactive' then
    -- Escopo estritamente do proprio hospital da unidade externa: a FK composta
    -- referral_pathways_facility_hospital_fk ja garante que nao existe fluxo de
    -- outro hospital apontando para esta unidade. Nenhuma travessia de tenant.
    if exists (
      select 1
      from public.referral_pathways p
      where p.facility_id = old.id
        and p.hospital_id = old.hospital_id
        and p.status = 'active'
    ) then
      raise exception 'external facility still has active referral pathways'
        using errcode = '23P02';
    end if;
  end if;

  return new;
end;
$$;

create or replace function app_private.block_channel_deactivation_with_active_pathways()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'active' and new.status = 'inactive' then
    if exists (
      select 1
      from public.referral_pathways p
      where p.channel_id = old.id
        and p.hospital_id = old.hospital_id
        and p.status = 'active'
    ) then
      raise exception 'communication channel still has active referral pathways'
        using errcode = '23P02';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function app_private.block_facility_deactivation_with_active_pathways() from public;
revoke all on function app_private.block_facility_deactivation_with_active_pathways() from anon;
revoke all on function app_private.block_facility_deactivation_with_active_pathways() from authenticated;

revoke all on function app_private.block_channel_deactivation_with_active_pathways() from public;
revoke all on function app_private.block_channel_deactivation_with_active_pathways() from anon;
revoke all on function app_private.block_channel_deactivation_with_active_pathways() from authenticated;

create trigger external_facilities_block_deactivation_with_active_pathways
before update on public.external_facilities
for each row execute function app_private.block_facility_deactivation_with_active_pathways();

create trigger communication_channels_block_deactivation_with_active_pathways
before update on public.communication_channels
for each row execute function app_private.block_channel_deactivation_with_active_pathways();
