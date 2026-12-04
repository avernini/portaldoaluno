-- Migration: Créditos de Reagendamento (Regra 3h), Programação 4 Semanas / Banco de Férias e Link de Contrato/Agenda
-- Aplicada no Supabase vdijidtfmlskqyaxjlqx

ALTER TABLE public.perfis
  ADD COLUMN IF NOT EXISTS link_contrato text CHECK (link_contrato IS NULL OR (char_length(link_contrato) <= 1000 AND link_contrato ~* '^https://')),
  ADD COLUMN IF NOT EXISTS link_agendamento text CHECK (link_agendamento IS NULL OR (char_length(link_agendamento) <= 1000 AND link_agendamento ~* '^https://'));

ALTER TABLE public.aulas DROP CONSTRAINT IF EXISTS aulas_status_check;
ALTER TABLE public.aulas ADD CONSTRAINT aulas_status_check
  CHECK (status = ANY (ARRAY['agendada'::text, 'realizada'::text, 'falta'::text, 'reposicao'::text, 'remarcada'::text, 'cancelada'::text, 'ferias_credito'::text, 'recesso_ferias'::text]));

ALTER TABLE public.aulas
  ADD COLUMN IF NOT EXISTS eh_quinta_semana boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancelada_em timestamptz,
  ADD COLUMN IF NOT EXISTS motivo_cancelamento text CHECK (motivo_cancelamento IS NULL OR char_length(motivo_cancelamento) <= 500);
