-- =============================================================================
-- MIGRAÇÃO DE BLINDAGEM E UNIFICAÇÃO — PORTAL DO ALUNO (MÉTODO FALA)
-- Aplicada no projeto Supabase vdijidtfmlskqyaxjlqx
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.gestao_alunos (
  aluno_id uuid PRIMARY KEY REFERENCES public.perfis(id) ON DELETE CASCADE,
  valor_mensalidade numeric NOT NULL DEFAULT 0 CHECK (valor_mensalidade >= 0),
  dia_vencimento integer NOT NULL DEFAULT 10 CHECK (dia_vencimento >= 1 AND dia_vencimento <= 31),
  status_financeiro text NOT NULL DEFAULT 'Pendente' CHECK (status_financeiro IN ('Pendente', 'Pago', 'Atrasado', 'Isento')),
  faltas_seguidas integer NOT NULL DEFAULT 0 CHECK (faltas_seguidas >= 0),
  notas_pedagogicas text CHECK (notas_pedagogicas IS NULL OR char_length(notas_pedagogicas) <= 10000),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gestao_alunos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gestao_alunos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gestao_alunos TO authenticated;

-- Revogar execução pública de funções internas e triggers em public
REVOKE EXECUTE ON FUNCTION public.criar_perfil_automatico() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.proteger_campos_sensiveis() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.proteger_conteudo_mensagem() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.aceitar_convite() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.lancar_credito(uuid, text, integer, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_professor() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.minha_turma() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.tem_perfil() FROM PUBLIC, anon;

-- Funções auxiliares em schema privado
CREATE OR REPLACE FUNCTION private.is_professor()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.perfis
    WHERE id = (SELECT auth.uid()) AND tipo_usuario = 'professor' AND status = 'ativo'
  );
$$;
REVOKE ALL ON FUNCTION private.is_professor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_professor() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.eh_docente_ativo(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.perfis
    WHERE id = p_id AND tipo_usuario = 'professor' AND status = 'ativo'
  );
$$;
REVOKE ALL ON FUNCTION private.eh_docente_ativo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.eh_docente_ativo(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.tem_perfil_ativo()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.perfis
    WHERE id = (SELECT auth.uid()) AND status <> 'inativo'
  );
$$;
REVOKE ALL ON FUNCTION private.tem_perfil_ativo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.tem_perfil_ativo() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.minha_turma()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT turma_id FROM public.matriculas WHERE aluno_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION private.minha_turma() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.minha_turma() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.obter_docente_responsavel()
RETURNS TABLE (id uuid, nome text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.id, COALESCE(p.nome, 'Professor Método FALA'), p.avatar_url
  FROM public.perfis p
  WHERE p.tipo_usuario = 'professor' AND p.status = 'ativo' AND (SELECT private.tem_perfil_ativo())
  ORDER BY p.criado_em ASC LIMIT 1;
$$;
REVOKE ALL ON FUNCTION private.obter_docente_responsavel() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.obter_docente_responsavel() TO authenticated, service_role;

-- Wrappers SECURITY INVOKER em public
CREATE OR REPLACE FUNCTION public.is_professor()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.is_professor();
$$;

CREATE OR REPLACE FUNCTION public.tem_perfil()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.tem_perfil_ativo();
$$;

CREATE OR REPLACE FUNCTION public.minha_turma()
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.minha_turma();
$$;

CREATE OR REPLACE FUNCTION public.obter_docente_responsavel()
RETURNS TABLE (id uuid, nome text, avatar_url text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT id, nome, avatar_url FROM private.obter_docente_responsavel();
$$;
REVOKE ALL ON FUNCTION public.obter_docente_responsavel() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_docente_responsavel() TO authenticated;

-- Colunas adicionais em convites e materiais
ALTER TABLE public.convites
  ALTER COLUMN modalidade SET DEFAULT 'individual',
  ADD COLUMN IF NOT EXISTS nome_sugerido text CHECK (nome_sugerido IS NULL OR char_length(nome_sugerido) <= 100),
  ADD COLUMN IF NOT EXISTS nivel_cefr text NOT NULL DEFAULT 'A1' CHECK (nivel_cefr IN ('A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  ADD COLUMN IF NOT EXISTS horario_fixo text CHECK (horario_fixo IS NULL OR char_length(horario_fixo) <= 100),
  ADD COLUMN IF NOT EXISTS link_aula text CHECK (link_aula IS NULL OR (char_length(link_aula) <= 500 AND link_aula ~* '^https://')),
  ADD COLUMN IF NOT EXISTS total_aulas_contrato integer NOT NULL DEFAULT 24 CHECK (total_aulas_contrato >= 1),
  ADD COLUMN IF NOT EXISTS valor_mensalidade numeric NOT NULL DEFAULT 0 CHECK (valor_mensalidade >= 0),
  ADD COLUMN IF NOT EXISTS dia_vencimento integer NOT NULL DEFAULT 10 CHECK (dia_vencimento >= 1 AND dia_vencimento <= 31);

ALTER TABLE public.materiais
  ADD COLUMN IF NOT EXISTS numero_aula integer CHECK (numero_aula IS NULL OR numero_aula >= 1),
  ADD COLUMN IF NOT EXISTS data_aula date NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS resumo text CHECK (resumo IS NULL OR char_length(resumo) <= 3000),
  ADD COLUMN IF NOT EXISTS formato_aula text NOT NULL DEFAULT 'html' CHECK (formato_aula IN ('html', 'pdf', 'audio', 'video', 'link'));

-- Vinculação automática por convite autorizado
CREATE OR REPLACE FUNCTION private.efetivar_convite_por_usuario(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user   auth.users%ROWTYPE;
  v_conv   public.convites%ROWTYPE;
  v_email  text;
  v_nome   text;
  v_avatar text;
BEGIN
  SELECT * INTO v_user FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND OR v_user.email IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.perfis WHERE id = p_user_id) THEN RETURN true; END IF;

  v_email := lower(trim(v_user.email));
  SELECT * INTO v_conv FROM public.convites WHERE email = v_email FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  v_nome := NULLIF(LEFT(TRIM(COALESCE(
    v_conv.nome_sugerido,
    v_user.raw_user_meta_data ->> 'full_name',
    v_user.raw_user_meta_data ->> 'name',
    ''
  )), 100), '');

  v_avatar := CASE
    WHEN (v_user.raw_user_meta_data ->> 'avatar_url') ~ '^https://(lh3\.googleusercontent\.com|vdijidtfmlskqyaxjlqx\.supabase\.co/storage/v1/object/public)/'
      AND char_length(v_user.raw_user_meta_data ->> 'avatar_url') <= 500
    THEN v_user.raw_user_meta_data ->> 'avatar_url'
    ELSE NULL
  END;

  INSERT INTO public.perfis (
    id, email, tipo_usuario, nome, avatar_url,
    nivel_cefr, horario_fixo, link_aula, total_aulas_contrato,
    cadastro_concluido, status
  )
  VALUES (
    p_user_id, v_email, v_conv.papel, v_nome, v_avatar,
    COALESCE(v_conv.nivel_cefr, 'A1'), v_conv.horario_fixo, v_conv.link_aula,
    COALESCE(v_conv.total_aulas_contrato, 24),
    CASE WHEN v_conv.papel = 'professor' THEN true ELSE false END, 'ativo'
  ) ON CONFLICT (id) DO NOTHING;

  IF v_conv.papel = 'aluno' THEN
    INSERT INTO public.gestao_alunos (aluno_id, valor_mensalidade, dia_vencimento, status_financeiro)
    VALUES (p_user_id, COALESCE(v_conv.valor_mensalidade, 0), COALESCE(v_conv.dia_vencimento, 10), 'Pendente')
    ON CONFLICT (aluno_id) DO NOTHING;

    INSERT INTO public.matriculas (aluno_id, modalidade, turma_id, horario_fixo, link_aula, total_aulas_contrato)
    VALUES (p_user_id, COALESCE(v_conv.modalidade, 'individual'), v_conv.turma_id, v_conv.horario_fixo, v_conv.link_aula, COALESCE(v_conv.total_aulas_contrato, 24))
    ON CONFLICT (aluno_id) DO NOTHING;
  END IF;

  UPDATE public.convites SET usado_em = COALESCE(usado_em, now()) WHERE email = v_email;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION private.efetivar_convite_por_usuario(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.criar_perfil_automatico()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.efetivar_convite_por_usuario(NEW.id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.criar_perfil_automatico() FROM PUBLIC, anon, authenticated;

-- Triggers de integridade em perfis e mensagens
CREATE OR REPLACE FUNCTION public.proteger_campos_sensiveis()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF current_setting('role', true) IN ('authenticated', 'anon') THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'Operação bloqueada: ID imutável.'; END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN RAISE EXCEPTION 'Operação bloqueada: e-mail imutável.'; END IF;
    IF NEW.tipo_usuario IS DISTINCT FROM OLD.tipo_usuario THEN RAISE EXCEPTION 'Operação bloqueada: privilégio alterado apenas no banco.'; END IF;

    IF NOT private.is_professor() THEN
      IF NEW.creditos_reposicao IS DISTINCT FROM OLD.creditos_reposicao
         OR NEW.estado_logistica IS DISTINCT FROM OLD.estado_logistica
         OR NEW.aulas_concluidas IS DISTINCT FROM OLD.aulas_concluidas
         OR NEW.total_aulas_contrato IS DISTINCT FROM OLD.total_aulas_contrato
         OR NEW.horario_fixo IS DISTINCT FROM OLD.horario_fixo
         OR NEW.link_aula IS DISTINCT FROM OLD.link_aula
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.nivel_cefr IS DISTINCT FROM OLD.nivel_cefr
         OR NEW.notas_pedagogicas IS DISTINCT FROM OLD.notas_pedagogicas
         OR NEW.valor_mensalidade IS DISTINCT FROM OLD.valor_mensalidade
         OR NEW.dia_vencimento IS DISTINCT FROM OLD.dia_vencimento
         OR NEW.status_financeiro IS DISTINCT FROM OLD.status_financeiro
         OR NEW.faltas_seguidas IS DISTINCT FROM OLD.faltas_seguidas THEN
        RAISE EXCEPTION 'Operação bloqueada: parâmetros pedagógicos gerenciados apenas pelo professor.';
      END IF;
      IF OLD.cadastro_concluido = true AND NEW.cadastro_concluido = false THEN
        RAISE EXCEPTION 'Operação bloqueada: cadastro já concluído.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.proteger_campos_sensiveis() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.proteger_conteudo_mensagem()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT private.is_professor() THEN
    IF NEW.texto IS DISTINCT FROM OLD.texto
       OR NEW.aluno_id IS DISTINCT FROM OLD.aluno_id
       OR NEW.enviado_por IS DISTINCT FROM OLD.enviado_por
       OR NEW.recebido_por IS DISTINCT FROM OLD.recebido_por
       OR NEW.criado_em IS DISTINCT FROM OLD.criado_em
       OR NEW.apagada IS DISTINCT FROM OLD.apagada THEN
      RAISE EXCEPTION 'Operação bloqueada: o aluno só pode confirmar leitura da mensagem.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.proteger_conteudo_mensagem() FROM PUBLIC, anon, authenticated;

-- Permissões, políticas RLS, Buckets, Índices e Realtime
GRANT SELECT, INSERT, UPDATE ON public.entregas TO authenticated;
GRANT SELECT, INSERT ON public.consentimentos TO authenticated;
REVOKE DELETE ON public.mensagens FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.mensagens TO authenticated;
