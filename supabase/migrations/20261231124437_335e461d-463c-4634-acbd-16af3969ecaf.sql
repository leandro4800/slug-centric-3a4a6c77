CREATE TABLE public.api_uso (
  chave_id uuid NOT NULL REFERENCES public.api_chaves(id) ON DELETE CASCADE,
  minuto timestamptz NOT NULL,
  total integer NOT NULL DEFAULT 0,
  PRIMARY KEY (chave_id, minuto)
);
REVOKE ALL ON public.api_uso FROM anon, authenticated;
GRANT ALL ON public.api_uso TO service_role;
ALTER TABLE public.api_uso ENABLE ROW LEVEL SECURITY;
-- Sem policies de propósito: só a chave de serviço (dentro da função da API) lê e grava.

-- Conta uma chamada da chave no minuto atual e diz se ela ainda está dentro do limite.
CREATE OR REPLACE FUNCTION public.api_contar_uso(p_chave uuid, p_limite integer)
RETURNS jsonb
LANGUAGE plpgsql SET search_path TO 'public'
AS $$
DECLARE
  v_minuto timestamptz := date_trunc('minute', now());
  v_total integer;
BEGIN
  INSERT INTO public.api_uso (chave_id, minuto, total) VALUES (p_chave, v_minuto, 1)
  ON CONFLICT (chave_id, minuto) DO UPDATE SET total = public.api_uso.total + 1
  RETURNING total INTO v_total;

  IF v_total = 1 THEN
    DELETE FROM public.api_uso WHERE chave_id = p_chave AND minuto < v_minuto - interval '1 hour';
    UPDATE public.api_chaves SET ultimo_uso_em = now() WHERE id = p_chave;
  END IF;

  RETURN jsonb_build_object(
    'permitido', v_total <= p_limite,
    'usadas', v_total,
    'limite', p_limite,
    'aguarde_segundos', greatest(1, ceil(extract(epoch FROM (v_minuto + interval '1 minute' - clock_timestamp())))::integer)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.api_contar_uso(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_contar_uso(uuid, integer) TO service_role;