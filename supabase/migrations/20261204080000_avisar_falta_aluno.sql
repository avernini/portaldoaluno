-- RPC para o aluno sinalizar ausência/falta pelo portal sem precisar de WhatsApp
CREATE OR REPLACE FUNCTION private.avisar_falta_aluno(
  p_aula_id uuid,
  p_motivo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_aula public.aulas%ROWTYPE;
  v_prof_id uuid;
  v_motivo_limpo text;
  v_data_br text;
  v_msg_texto text;
BEGIN
  IF v_uid IS NULL OR NOT private.tem_perfil_ativo() THEN
    RAISE EXCEPTION 'Sessão inválida.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_uid::text));

  SELECT * INTO v_aula
  FROM public.aulas
  WHERE id = p_aula_id AND aluno_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aula não encontrada.';
  END IF;

  IF v_aula.status <> 'agendada' THEN
    RAISE EXCEPTION 'Apenas aulas agendadas podem receber aviso de falta.';
  END IF;

  IF v_aula.data_hora <= now() THEN
    RAISE EXCEPTION 'Esta aula já iniciou ou já passou do horário.';
  END IF;

  v_motivo_limpo := NULLIF(LEFT(TRIM(COALESCE(p_motivo, '')), 500), '');

  UPDATE public.aulas
  SET status = 'falta',
      cancelada_em = now(),
      motivo_cancelamento = v_motivo_limpo
  WHERE id = v_aula.id;

  INSERT INTO public.gestao_alunos (aluno_id, faltas_seguidas, atualizado_em)
  VALUES (v_uid, 1, now())
  ON CONFLICT (aluno_id) DO UPDATE
  SET faltas_seguidas = public.gestao_alunos.faltas_seguidas + 1,
      atualizado_em = now();

  SELECT id INTO v_prof_id
  FROM public.perfis
  WHERE tipo_usuario = 'professor' AND status = 'ativo'
  ORDER BY criado_em ASC
  LIMIT 1;

  IF v_prof_id IS NOT NULL AND v_prof_id <> v_uid THEN
    v_data_br := to_char(v_aula.data_hora AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI');
    v_msg_texto := 'Aviso de ausência: não poderei comparecer à aula de ' || v_data_br || '.';
    IF v_motivo_limpo IS NOT NULL THEN
      v_msg_texto := v_msg_texto || ' Motivo: ' || v_motivo_limpo;
    END IF;

    INSERT INTO public.mensagens (aluno_id, enviado_por, recebido_por, texto)
    VALUES (v_uid, v_uid, v_prof_id, LEFT(v_msg_texto, 2000));
  END IF;

  RETURN jsonb_build_object('ok', true, 'aula_id', v_aula.id);
END;
$$;

REVOKE ALL ON FUNCTION private.avisar_falta_aluno(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.avisar_falta_aluno(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.avisar_falta_aluno(
  p_aula_id uuid,
  p_motivo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.avisar_falta_aluno(p_aula_id, p_motivo);
$$;

REVOKE ALL ON FUNCTION public.avisar_falta_aluno(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.avisar_falta_aluno(uuid, text) TO authenticated;
