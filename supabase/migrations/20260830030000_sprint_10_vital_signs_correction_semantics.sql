-- Sprint 10 (hardening incremental 2) - Semantica de cadeia de correcao
--
-- Contexto:
-- As migrations 20260830010000 e 20260830020000 ja foram aplicadas e NAO sao
-- alteradas retroativamente. Um sinal vital corrigido incorretamente pode, em
-- tese, receber mais de uma correcao direta (A -> B e A -> C), o que
-- bifurcaria a serie clinica e tornaria ambigua a nocao de "registro
-- efetivo". Esta migration garante, em nivel de banco, que cada registro
-- recebe NO MAXIMO uma correcao direta: cadeias lineares (A -> B -> C)
-- continuam livremente permitidas.
--
-- Nenhuma alteracao de RLS, policies, grants, permissoes, colunas ou
-- triggers existentes. Nenhum UPDATE, nenhum DELETE, nenhum SECURITY
-- DEFINER novo, nenhum SQL dinamico, nenhum dado real.

create unique index vital_sign_records_corrects_record_id_unique
  on public.vital_sign_records (corrects_record_id)
  where corrects_record_id is not null;
