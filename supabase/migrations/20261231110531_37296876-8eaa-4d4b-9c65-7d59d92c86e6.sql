-- ============ Tabelas da API externa (acesso só pelo servidor) ============
CREATE TABLE public.api_chaves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  prefixo text NOT NULL,
  hash_chave text NOT NULL UNIQUE,
  criada_por uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  ultimo_uso_em timestamptz,
  revogada_em timestamptz
);
REVOKE ALL ON public.api_chaves FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.api_chaves TO service_role;
ALTER TABLE public.api_chaves ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.api_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  url text NOT NULL,
  eventos text[] NOT NULL,
  segredo text NOT NULL,
  ativo boolean NOT NULL DEFAULT true,
  criado_por uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT api_webhooks_eventos_validos CHECK (
    cardinality(eventos) > 0
    AND eventos <@ ARRAY['cadastro.novo','assinatura.nova','assinatura.cancelada']::text[]
  ),
  CONSTRAINT api_webhooks_url_https CHECK (url ~* '^https://')
);
REVOKE ALL ON public.api_webhooks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.api_webhooks TO service_role;
ALTER TABLE public.api_webhooks ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER trg_api_webhooks_updated BEFORE UPDATE ON public.api_webhooks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.api_webhook_entregas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id uuid NOT NULL REFERENCES public.api_webhooks(id) ON DELETE CASCADE,
  evento text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','entregue','falhou')),
  tentativas integer NOT NULL DEFAULT 0,
  http_status integer,
  erro text,
  created_at timestamptz NOT NULL DEFAULT now(),
  entregue_em timestamptz
);
CREATE INDEX api_webhook_entregas_webhook_idx ON public.api_webhook_entregas (webhook_id, created_at DESC);
CREATE INDEX api_webhook_entregas_created_idx ON public.api_webhook_entregas (created_at DESC);
REVOKE ALL ON public.api_webhook_entregas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.api_webhook_entregas TO service_role;
ALTER TABLE public.api_webhook_entregas ENABLE ROW LEVEL SECURITY;

-- ============ Fila de avisos (nunca pode quebrar cadastro ou assinatura) ============
CREATE OR REPLACE FUNCTION public.api_enfileirar_evento(p_evento text, p_dados jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'vault'
AS $$
DECLARE
  v_ids uuid[];
  v_service_key text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.api_webhooks WHERE ativo AND p_evento = ANY(eventos)) THEN
    RETURN;
  END IF;

  WITH novas AS (
    INSERT INTO public.api_webhook_entregas (webhook_id, evento, payload)
    SELECT w.id, p_evento,
           jsonb_build_object('evento', p_evento, 'ocorrido_em', now(), 'dados', p_dados)
      FROM public.api_webhooks w
     WHERE w.ativo AND p_evento = ANY(w.eventos)
    RETURNING id
  )
  SELECT array_agg(id) INTO v_ids FROM novas;

  IF v_ids IS NULL THEN RETURN; END IF;

  SELECT decrypted_secret INTO v_service_key FROM vault.decrypted_secrets
   WHERE name = 'project_service_role_key' LIMIT 1;
  IF v_service_key IS NULL THEN
    RAISE WARNING 'api_enfileirar_evento: project_service_role_key ausente no Vault';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://iflgryuemsohurtdaawm.supabase.co/functions/v1/api-webhooks',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_service_key),
    body := jsonb_build_object('entrega_ids', to_jsonb(v_ids)),
    timeout_milliseconds := 30000
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'api_enfileirar_evento falhou (%): %', p_evento, SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.api_enfileirar_evento(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_enfileirar_evento(text, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.api_evento_cadastro()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_slug text;
  v_coach text;
BEGIN
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.api_webhooks WHERE ativo AND 'cadastro.novo' = ANY(eventos)) THEN
      RETURN NEW;
    END IF;
    SELECT slug, nome INTO v_slug, v_coach FROM public.tenants WHERE id = NEW.tenant_id;
    PERFORM public.api_enfileirar_evento('cadastro.novo', jsonb_build_object(
      'usuario_id', NEW.id,
      'nome', NEW.nome_completo,
      'email', NEW.email,
      'coach_slug', v_slug,
      'coach_nome', v_coach,
      'criado_em', NEW.created_at
    ));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'api_evento_cadastro falhou: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.api_evento_cadastro() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_api_evento_cadastro AFTER INSERT ON public.perfis
  FOR EACH ROW EXECUTE FUNCTION public.api_evento_cadastro();

CREATE OR REPLACE FUNCTION public.api_evento_assinatura()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_evento text;
  v_slug text;
  v_coach text;
  v_plano text;
BEGIN
  BEGIN
    v_evento := CASE NEW.tipo
      WHEN 'entrou' THEN 'assinatura.nova'
      WHEN 'voltou' THEN 'assinatura.nova'
      WHEN 'saiu' THEN 'assinatura.cancelada'
    END;
    IF v_evento IS NULL
       OR NOT EXISTS (SELECT 1 FROM public.api_webhooks WHERE ativo AND v_evento = ANY(eventos)) THEN
      RETURN NEW;
    END IF;
    SELECT slug, nome INTO v_slug, v_coach FROM public.tenants WHERE id = NEW.tenant_id;
    SELECT p.nome INTO v_plano
      FROM public.assinaturas a JOIN public.planos p ON p.id = a.plano_id
     WHERE a.id = NEW.assinatura_id;
    PERFORM public.api_enfileirar_evento(v_evento, jsonb_build_object(
      'assinatura_id', NEW.assinatura_id,
      'aluno_id', NEW.aluno_id,
      'aluno_nome', NEW.aluno_nome,
      'coach_slug', v_slug,
      'coach_nome', v_coach,
      'plano', v_plano,
      'origem', NEW.detalhe->>'origem',
      'status', NEW.detalhe->>'status',
      'retorno', NEW.tipo = 'voltou',
      'ocorreu_em', NEW.ocorreu_em
    ));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'api_evento_assinatura falhou: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.api_evento_assinatura() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_api_evento_assinatura AFTER INSERT ON public.assinatura_eventos
  FOR EACH ROW EXECUTE FUNCTION public.api_evento_assinatura();

-- ============ Contagens da API (somente leitura, só o servidor executa) ============
CREATE OR REPLACE FUNCTION public.api_v1_metricas(
  p_tenant uuid, p_inicio timestamptz, p_fim timestamptz, p_dias_ativo integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'public'
AS $$
  WITH alunos AS (
    SELECT DISTINCT user_id FROM public.user_roles
     WHERE role = 'aluno'::public.app_role AND (p_tenant IS NULL OR tenant_id = p_tenant)
  ), ativos AS (
    SELECT DISTINCT s.aluno_id
      FROM public.sessoes_treino s JOIN alunos a ON a.user_id = s.aluno_id
     WHERE s.duracao_min > 0 AND s.cancelada_em IS NULL
       AND s.data_treino >= ((now() AT TIME ZONE 'America/Sao_Paulo')::date - p_dias_ativo)
       AND (p_tenant IS NULL OR s.tenant_id = p_tenant)
  ), ass AS (
    SELECT status::text AS status, coalesce(origem, '') AS origem
      FROM public.assinaturas WHERE p_tenant IS NULL OR tenant_id = p_tenant
  ), ev AS (
    SELECT tipo FROM public.assinatura_eventos
     WHERE (p_tenant IS NULL OR tenant_id = p_tenant) AND ocorreu_em >= p_inicio AND ocorreu_em < p_fim
  ), tp AS (
    SELECT aluno_id, dia_semana, coalesce(variante, '') AS variante
      FROM public.treinos_prescritos
     WHERE (p_tenant IS NULL OR tenant_id = p_tenant) AND created_at >= p_inicio AND created_at < p_fim
  ), di AS (
    SELECT d.is_published
      FROM public.dietas d LEFT JOIN public.perfis pf ON pf.id = d.user_id
     WHERE (p_tenant IS NULL OR pf.tenant_id = p_tenant) AND d.created_at >= p_inicio AND d.created_at < p_fim
  ), cad AS (
    SELECT pf.id, EXISTS (SELECT 1 FROM alunos a WHERE a.user_id = pf.id) AS eh_aluno
      FROM public.perfis pf
     WHERE (p_tenant IS NULL OR pf.tenant_id = p_tenant) AND pf.created_at >= p_inicio AND pf.created_at < p_fim
  )
  SELECT jsonb_build_object(
    'usuarios', jsonb_build_object(
      'total', (SELECT count(*) FROM public.perfis WHERE p_tenant IS NULL OR tenant_id = p_tenant),
      'alunos', (SELECT count(*) FROM alunos),
      'coaches', (SELECT count(DISTINCT user_id) FROM public.user_roles
                   WHERE role = 'coach'::public.app_role AND (p_tenant IS NULL OR tenant_id = p_tenant))
    ),
    'cadastros', jsonb_build_object(
      'total', (SELECT count(*) FROM cad),
      'alunos', (SELECT count(*) FROM cad WHERE eh_aluno)
    ),
    'atividade', jsonb_build_object(
      'dias', p_dias_ativo,
      'ativos', (SELECT count(*) FROM ativos),
      'inativos', (SELECT count(*) FROM alunos) - (SELECT count(*) FROM ativos)
    ),
    'assinaturas', jsonb_build_object(
      'ativas', (SELECT count(*) FROM ass WHERE status IN ('active','trialing')),
      'ativas_pagas', (SELECT count(*) FROM ass WHERE status IN ('active','trialing') AND origem <> 'gratuito'),
      'ativas_gratuitas', (SELECT count(*) FROM ass WHERE status IN ('active','trialing') AND origem = 'gratuito'),
      'inadimplentes', (SELECT count(*) FROM ass WHERE status IN ('past_due','unpaid')),
      'canceladas', (SELECT count(*) FROM ass WHERE status = 'canceled'),
      'novas_no_periodo', (SELECT count(*) FROM ev WHERE tipo IN ('entrou','voltou')),
      'canceladas_no_periodo', (SELECT count(*) FROM ev WHERE tipo = 'saiu')
    ),
    'conteudo', jsonb_build_object(
      'treinos_gerados', (SELECT count(*) FROM (SELECT DISTINCT aluno_id, dia_semana, variante FROM tp) x),
      'exercicios_prescritos', (SELECT count(*) FROM tp),
      'alunos_com_treino_novo', (SELECT count(DISTINCT aluno_id) FROM tp),
      'dietas_geradas', (SELECT count(*) FROM di),
      'dietas_publicadas', (SELECT count(*) FROM di WHERE is_published)
    )
  );
$$;
REVOKE ALL ON FUNCTION public.api_v1_metricas(uuid, timestamptz, timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_metricas(uuid, timestamptz, timestamptz, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.api_v1_cadastros_serie(
  p_tenant uuid, p_inicio timestamptz, p_fim timestamptz, p_agrupar text DEFAULT 'day'
)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'public'
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('periodo', periodo, 'total', total, 'alunos', alunos) ORDER BY periodo), '[]'::jsonb)
  FROM (
    SELECT to_char(date_trunc(
             CASE WHEN p_agrupar IN ('day','week','month') THEN p_agrupar ELSE 'day' END,
             pf.created_at AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD') AS periodo,
           count(*) AS total,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM public.user_roles r
              WHERE r.user_id = pf.id AND r.role = 'aluno'::public.app_role
                AND (p_tenant IS NULL OR r.tenant_id = p_tenant))) AS alunos
      FROM public.perfis pf
     WHERE (p_tenant IS NULL OR pf.tenant_id = p_tenant)
       AND pf.created_at >= p_inicio AND pf.created_at < p_fim
     GROUP BY 1
  ) s;
$$;
REVOKE ALL ON FUNCTION public.api_v1_cadastros_serie(uuid, timestamptz, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_cadastros_serie(uuid, timestamptz, timestamptz, text) TO service_role;