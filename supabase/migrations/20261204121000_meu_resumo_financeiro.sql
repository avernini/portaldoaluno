-- RPC para o aluno consultar apenas seu próprio resumo financeiro (sem expor notas_pedagogicas de gestao_alunos)
CREATE OR REPLACE FUNCTION private.meu_resumo_financeiro()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_valor numeric;
  v_dia integer;
  v_status text;
BEGIN
  IF v_uid IS NULL OR NOT private.tem_perfil_ativo() THEN
    RAISE EXCEPTION 'Sessão inválida.' USING ERRCODE = '42501';
  END IF;

  SELECT g.valor_mensalidade, g.dia_vencimento, g.status_financeiro
  INTO v_valor, v_dia, v_status
  FROM public.gestao_alunos g
  WHERE g.aluno_id = v_uid;

  IF NOT FOUND THEN
    SELECT p.valor_mensalidade, p.dia_vencimento, p.status_financeiro
    INTO v_valor, v_dia, v_status
    FROM public.perfis p
    WHERE p.id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'valor_mensalidade', COALESCE(v_valor, 0),
    'dia_vencimento', COALESCE(v_dia, 10),
    'status_financeiro', COALESCE(v_status, 'Pendente')
  );
END;
$$;

REVOKE ALL ON FUNCTION private.meu_resumo_financeiro() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.meu_resumo_financeiro() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.meu_resumo_financeiro()
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.meu_resumo_financeiro();
$$;

REVOKE ALL ON FUNCTION public.meu_resumo_financeiro() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.meu_resumo_financeiro() TO authenticated;
