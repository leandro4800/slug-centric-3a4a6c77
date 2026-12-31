ALTER TABLE public.api_chaves DROP CONSTRAINT IF EXISTS api_chaves_escopos_validos;
ALTER TABLE public.api_chaves ADD CONSTRAINT api_chaves_escopos_validos
  CHECK (cardinality(escopos) > 0 AND escopos <@ ARRAY['leitura'::text, 'revisao'::text, 'admin'::text]);

CREATE TABLE public.api_auditoria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  chave_id uuid REFERENCES public.api_chaves(id) ON DELETE SET NULL,
  autor_nome text NOT NULL,
  acao text NOT NULL,
  alvo_tipo text NOT NULL,
  alvo_id uuid,
  antes jsonb,
  depois jsonb,
  destrutiva boolean NOT NULL DEFAULT false,
  resultado text NOT NULL DEFAULT 'pendente',
  erro text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_auditoria_tenant_idx ON public.api_auditoria (tenant_id, created_at DESC);
CREATE INDEX api_auditoria_chave_idx ON public.api_auditoria (chave_id);
REVOKE ALL ON public.api_auditoria FROM anon, authenticated;
GRANT ALL ON public.api_auditoria TO service_role;
ALTER TABLE public.api_auditoria ENABLE ROW LEVEL SECURITY;
-- Sem policies de propósito: só a chave de serviço (dentro das funções da API) lê e grava.

-- Usuários de um coach, com tipo, situação e último acesso (lidos do cadastro de login).
CREATE OR REPLACE FUNCTION public.api_v1_usuarios(
  p_tenant uuid, p_busca text DEFAULT NULL, p_tipo text DEFAULT NULL, p_status text DEFAULT NULL,
  p_limite integer DEFAULT 50, p_offset integer DEFAULT 0, p_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  WITH base AS (
    SELECT pf.id, pf.nome_completo AS nome, pf.email, pf.created_at AS cadastrado_em,
      CASE
        WHEN EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = pf.id AND r.role = 'admin'::public.app_role AND r.tenant_id IS NULL) THEN 'admin'
        WHEN t.owner_user_id = pf.id OR EXISTS (
          SELECT 1 FROM public.user_roles r WHERE r.user_id = pf.id AND r.tenant_id = p_tenant
             AND r.role IN ('coach'::public.app_role, 'admin'::public.app_role)) THEN 'coach'
        ELSE 'aluno'
      END AS tipo,
      CASE WHEN u.banned_until IS NOT NULL AND u.banned_until > now() THEN 'desativado' ELSE 'ativo' END AS status,
      greatest(
        u.last_sign_in_at,
        (SELECT max(greatest(s.updated_at, s.refreshed_at AT TIME ZONE 'UTC')) FROM auth.sessions s WHERE s.user_id = pf.id)
      ) AS ultimo_acesso
    FROM public.perfis pf
    JOIN auth.users u ON u.id = pf.id
    JOIN public.tenants t ON t.id = p_tenant
    WHERE (p_id IS NULL OR pf.id = p_id)
      AND (pf.tenant_id = p_tenant
           OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = pf.id AND r.tenant_id = p_tenant))
  ), filtrado AS (
    SELECT * FROM base b
     WHERE (p_tipo IS NULL OR b.tipo = p_tipo)
       AND (p_status IS NULL OR b.status = p_status)
       AND (coalesce(p_busca, '') = ''
            OR position(lower(p_busca) IN lower(coalesce(b.nome, ''))) > 0
            OR position(lower(p_busca) IN lower(coalesce(b.email, ''))) > 0)
  ), pagina AS (
    SELECT * FROM filtrado ORDER BY cadastrado_em DESC, id
     LIMIT least(greatest(coalesce(p_limite, 50), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM filtrado),
    'usuarios', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'email', p.email, 'tipo', p.tipo, 'status', p.status,
        'cadastrado_em', p.cadastrado_em, 'ultimo_acesso', p.ultimo_acesso
      ) ORDER BY p.cadastrado_em DESC, p.id) FROM pagina p), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.api_v1_usuarios(uuid, text, text, text, integer, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_usuarios(uuid, text, text, text, integer, integer, uuid) TO service_role;

-- Receita recebida no período (mesma regra do painel Meu negócio: só pagamentos pagos).
CREATE OR REPLACE FUNCTION public.api_v1_financeiro(p_tenant uuid, p_inicio timestamptz, p_fim timestamptz)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'pagamentos', count(*),
    'receita_bruta_centavos', coalesce(sum(valor_bruto_centavos), 0),
    'receita_liquida_centavos', coalesce(sum(coalesce(valor_liquido_centavos, valor_bruto_centavos)), 0)
  )
  FROM public.pagamentos
  WHERE (p_tenant IS NULL OR tenant_id = p_tenant)
    AND status = 'pago'
    AND coalesce(data_pagamento, created_at) >= p_inicio
    AND coalesce(data_pagamento, created_at) < p_fim;
$$;
REVOKE ALL ON FUNCTION public.api_v1_financeiro(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_financeiro(uuid, timestamptz, timestamptz) TO service_role;

-- Aviso no app (notificação) para um aluno do coach ou para todos os alunos dele.
CREATE OR REPLACE FUNCTION public.api_enviar_aviso(p_tenant uuid, p_usuario uuid, p_titulo text, p_mensagem text)
RETURNS jsonb
LANGUAGE plpgsql SET search_path TO 'public'
AS $$
DECLARE
  r record;
  v_dest integer := 0;
  v_env integer := 0;
BEGIN
  FOR r IN
    SELECT pf.id, pf.push_token
      FROM public.perfis pf
     WHERE (p_usuario IS NULL OR pf.id = p_usuario)
       AND (
         EXISTS (SELECT 1 FROM public.user_roles ur
                  WHERE ur.user_id = pf.id AND ur.tenant_id = p_tenant AND ur.role = 'aluno'::public.app_role)
         OR (p_usuario IS NOT NULL AND pf.tenant_id = p_tenant)
       )
  LOOP
    v_dest := v_dest + 1;
    IF r.push_token IS NOT NULL THEN
      PERFORM public.send_push_notification(r.id, p_titulo, p_mensagem, jsonb_build_object('tipo', 'aviso_api'));
      v_env := v_env + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('destinatarios', v_dest, 'enviados', v_env, 'sem_notificacoes_ativas', v_dest - v_env);
END;
$$;
REVOKE ALL ON FUNCTION public.api_enviar_aviso(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_enviar_aviso(uuid, uuid, text, text) TO service_role;