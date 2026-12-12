CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE IF NOT EXISTS public.notificacoes_email_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chave_unica text UNIQUE NOT NULL,
  aluno_id uuid REFERENCES public.perfis(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  enviado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notificacoes_email_log ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS private.config_interna (
  chave text PRIMARY KEY,
  valor text NOT NULL
);

INSERT INTO private.config_interna (chave, valor)
VALUES ('cron_lembretes_token', encode(gen_random_bytes(24), 'hex'))
ON CONFLICT (chave) DO NOTHING;

CREATE OR REPLACE FUNCTION private.disparar_lembretes_email_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_token text;
BEGIN
  SELECT valor INTO v_token FROM private.config_interna WHERE chave = 'cron_lembretes_token';
  IF v_token IS NULL THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://vdijidtfmlskqyaxjlqx.supabase.co/functions/v1/lembretes-automaticos-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-token', v_token
    ),
    body := '{"origem":"pg_cron"}'::jsonb
  );
END;
$$;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'fala_lembretes_diarios_email';
  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;
  PERFORM cron.schedule(
    'fala_lembretes_diarios_email',
    '0 12 * * *',
    'SELECT private.disparar_lembretes_email_cron();'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.validar_cron_token(p_token text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.config_interna
    WHERE chave = 'cron_lembretes_token' AND valor = p_token
  );
$$;

REVOKE ALL ON FUNCTION public.validar_cron_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validar_cron_token(text) TO service_role;
