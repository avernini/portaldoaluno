-- Permite apagar mensagens (soft delete via apagada = true) com segurança:
-- Professor pode apagar qualquer mensagem; aluno pode apagar apenas as próprias enviadas.

CREATE OR REPLACE FUNCTION public.proteger_conteudo_mensagem()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT private.is_professor() THEN
    IF NEW.texto IS DISTINCT FROM OLD.texto
       OR NEW.aluno_id IS DISTINCT FROM OLD.aluno_id
       OR NEW.enviado_por IS DISTINCT FROM OLD.enviado_por
       OR NEW.recebido_por IS DISTINCT FROM OLD.recebido_por
       OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
      RAISE EXCEPTION 'Operação bloqueada: conteúdo da mensagem é imutável.';
    END IF;

    IF NEW.lida IS DISTINCT FROM OLD.lida AND OLD.recebido_por IS DISTINCT FROM (SELECT auth.uid()) THEN
      RAISE EXCEPTION 'Operação bloqueada: apenas o destinatário pode marcar como lida.';
    END IF;

    IF NEW.apagada IS DISTINCT FROM OLD.apagada THEN
      IF OLD.enviado_por IS DISTINCT FROM (SELECT auth.uid()) OR NEW.apagada IS NOT TRUE THEN
        RAISE EXCEPTION 'Operação bloqueada: você só pode apagar suas próprias mensagens.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.proteger_conteudo_mensagem() FROM PUBLIC, anon, authenticated;

ALTER POLICY mensagens_update_leitura ON public.mensagens
  TO authenticated
  USING (
    (SELECT private.is_professor())
    OR (
      (SELECT private.tem_perfil_ativo())
      AND (
        recebido_por = (SELECT auth.uid())
        OR enviado_por = (SELECT auth.uid())
      )
    )
  )
  WITH CHECK (
    (SELECT private.is_professor())
    OR (
      (SELECT private.tem_perfil_ativo())
      AND (
        recebido_por = (SELECT auth.uid())
        OR enviado_por = (SELECT auth.uid())
      )
    )
  );
