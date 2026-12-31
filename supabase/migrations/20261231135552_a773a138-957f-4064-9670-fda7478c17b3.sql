CREATE POLICY "Sistema gerencia auditoria" ON public.api_auditoria FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Sistema gerencia contagem" ON public.api_uso FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE OR REPLACE FUNCTION public.api_v1_churn(p_tenant uuid, p_inicio timestamptz, p_fim timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$
WITH a AS (SELECT * FROM public.assinaturas WHERE p_tenant IS NULL OR tenant_id=p_tenant), n AS (
 SELECT count(*) FILTER (WHERE created_at < p_inicio AND (status IN ('active','trialing') OR (status='canceled' AND cancelada_em >= p_inicio))) AS base,
 count(*) FILTER (WHERE status='canceled' AND cancelada_em >= p_inicio AND cancelada_em < p_fim) AS saidas
 FROM a
)
SELECT jsonb_build_object('base_inicio',base,'cancelamentos',saidas,'percentual',CASE WHEN base>0 THEN round(saidas::numeric/base*100,1) ELSE NULL END) FROM n;
$$;
REVOKE ALL ON FUNCTION public.api_v1_churn(uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.api_v1_churn(uuid,timestamptz,timestamptz) TO service_role;