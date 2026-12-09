ALTER TABLE public.perfis
ADD COLUMN IF NOT EXISTS prazo_reposicao_dias integer NOT NULL DEFAULT 60;

ALTER TABLE public.perfis
DROP CONSTRAINT IF EXISTS perfis_prazo_reposicao_dias_check;

ALTER TABLE public.perfis
ADD CONSTRAINT perfis_prazo_reposicao_dias_check CHECK (prazo_reposicao_dias >= 1 AND prazo_reposicao_dias <= 365);
