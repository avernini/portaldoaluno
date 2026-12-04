-- Suporte a anexos HTML em public.tarefas no bucket privado 'materiais'
ALTER TABLE public.tarefas
  ADD COLUMN IF NOT EXISTS arquivo_path text CHECK (arquivo_path IS NULL OR char_length(arquivo_path) <= 500);

ALTER POLICY materiais_aluno_le ON storage.objects
  TO authenticated
  USING (
    bucket_id = 'materiais'
    AND (
      (SELECT private.is_professor())
      OR (
        (SELECT private.tem_perfil_ativo())
        AND (
          EXISTS (
            SELECT 1 FROM public.materiais m
            WHERE m.arquivo_path = objects.name
              AND (
                m.aluno_id = (SELECT auth.uid())
                OR (m.turma_id IS NOT NULL AND m.turma_id = (SELECT private.minha_turma()))
              )
          )
          OR EXISTS (
            SELECT 1 FROM public.tarefas t
            WHERE t.arquivo_path = objects.name
              AND (
                t.aluno_id = (SELECT auth.uid())
                OR (t.turma_id IS NOT NULL AND t.turma_id = (SELECT private.minha_turma()))
              )
          )
        )
      )
    )
  );
