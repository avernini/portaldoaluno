-- Evolução de anotacoes_professor para Relatórios Pós-Aula 100% privados do professor
ALTER TABLE public.anotacoes_professor
  ALTER COLUMN texto DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS data_aula date NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS nota_fluencia integer CHECK (nota_fluencia IS NULL OR (nota_fluencia >= 1 AND nota_fluencia <= 5)),
  ADD COLUMN IF NOT EXISTS conquistas text CHECK (conquistas IS NULL OR char_length(conquistas) <= 2000),
  ADD COLUMN IF NOT EXISTS pontos_ajuste text CHECK (pontos_ajuste IS NULL OR char_length(pontos_ajuste) <= 2000);

CREATE INDEX IF NOT EXISTS anotacoes_professor_aluno_data_idx
  ON public.anotacoes_professor (aluno_id, data_aula DESC, criado_em DESC);
