-- ============ Chaves e webhooks ligados ao coach ============
ALTER TABLE public.api_chaves
  ADD COLUMN tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  ADD COLUMN escopos text[] NOT NULL DEFAULT ARRAY['leitura']::text[],
  ADD CONSTRAINT api_chaves_escopos_validos CHECK (
    cardinality(escopos) > 0 AND escopos <@ ARRAY['leitura','revisao']::text[]
  );
CREATE INDEX api_chaves_tenant_idx ON public.api_chaves (tenant_id);

ALTER TABLE public.api_webhooks
  ADD COLUMN tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  DROP CONSTRAINT api_webhooks_eventos_validos,
  ADD CONSTRAINT api_webhooks_eventos_validos CHECK (
    cardinality(eventos) > 0
    AND eventos <@ ARRAY['cadastro.novo','assinatura.nova','assinatura.cancelada',
                         'plano.aguardando_revisao','plano.revisao_atrasada']::text[]
  );
CREATE INDEX api_webhooks_tenant_idx ON public.api_webhooks (tenant_id);

-- ============ Fila de avisos, agora filtrada por coach ============
DROP FUNCTION public.api_enfileirar_evento(text, jsonb);
CREATE OR REPLACE FUNCTION public.api_enfileirar_evento(p_evento text, p_dados jsonb, p_tenant uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'vault'
AS $$
DECLARE
  v_ids uuid[];
  v_service_key text;
BEGIN
  WITH novas AS (
    INSERT INTO public.api_webhook_entregas (webhook_id, evento, payload)
    SELECT w.id, p_evento,
           jsonb_build_object('evento', p_evento, 'ocorrido_em', now(), 'dados', p_dados)
      FROM public.api_webhooks w
     WHERE w.ativo AND p_evento = ANY(w.eventos)
       AND (w.tenant_id IS NULL OR w.tenant_id = p_tenant)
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
REVOKE ALL ON FUNCTION public.api_enfileirar_evento(text, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_enfileirar_evento(text, jsonb, uuid) TO service_role;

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
    ), NEW.tenant_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'api_evento_cadastro falhou: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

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
    ), NEW.tenant_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'api_evento_assinatura falhou: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

-- ============ Revisão de planos ============
CREATE TABLE public.revisao_config (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  ativa boolean NOT NULL DEFAULT true,
  horas_aviso integer NOT NULL DEFAULT 24 CHECK (horas_aviso BETWEEN 1 AND 720),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.revisao_config FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.revisao_config TO service_role;
ALTER TABLE public.revisao_config ENABLE ROW LEVEL SECURITY;

INSERT INTO public.revisao_config (tenant_id, ativa, horas_aviso)
SELECT id, true, 24 FROM public.tenants WHERE slug = 'alphateam';

CREATE TABLE public.planos_revisao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  aluno_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('treino','dieta')),
  status text NOT NULL DEFAULT 'aguardando_revisao'
    CHECK (status IN ('aguardando_revisao','ajustes_solicitados','aprovado','substituido')),
  conteudo jsonb,
  dieta_id uuid REFERENCES public.dietas(id) ON DELETE CASCADE,
  criado_por uuid,
  observacoes_revisor text,
  revisado_por text,
  revisado_em timestamptz,
  aprovado_em timestamptz,
  avisado_atraso_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX planos_revisao_fila_idx ON public.planos_revisao (tenant_id, status, created_at);
CREATE INDEX planos_revisao_aluno_idx ON public.planos_revisao (aluno_id);
CREATE INDEX planos_revisao_dieta_idx ON public.planos_revisao (dieta_id);
REVOKE ALL ON public.planos_revisao FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.planos_revisao TO service_role;
ALTER TABLE public.planos_revisao ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER trg_planos_revisao_updated BEFORE UPDATE ON public.planos_revisao
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.planos_revisao_auditoria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revisao_id uuid NOT NULL REFERENCES public.planos_revisao(id) ON DELETE CASCADE,
  acao text NOT NULL,
  autor_tipo text NOT NULL CHECK (autor_tipo IN ('chave_api','usuario','sistema')),
  autor_id uuid,
  autor_nome text,
  detalhes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX planos_revisao_auditoria_revisao_idx ON public.planos_revisao_auditoria (revisao_id, created_at);
REVOKE ALL ON public.planos_revisao_auditoria FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.planos_revisao_auditoria TO service_role;
ALTER TABLE public.planos_revisao_auditoria ENABLE ROW LEVEL SECURITY;

-- O painel do coach pergunta se a revisão está ligada para o perfil dele
CREATE OR REPLACE FUNCTION public.revisao_planos_ativa(_tenant uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.revisao_config WHERE tenant_id = _tenant AND ativa);
$$;
REVOKE ALL ON FUNCTION public.revisao_planos_ativa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revisao_planos_ativa(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.revisao_avisar_fila(_revisao public.planos_revisao, _evento text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_slug text;
BEGIN
  SELECT slug INTO v_slug FROM public.tenants WHERE id = _revisao.tenant_id;
  PERFORM public.api_enfileirar_evento(_evento, jsonb_build_object(
    'revisao_id', _revisao.id,
    'tipo', _revisao.tipo,
    'status', _revisao.status,
    'aluno_id', _revisao.aluno_id,
    'coach_slug', v_slug,
    'criado_em', _revisao.created_at
  ), _revisao.tenant_id);
END $$;
REVOKE ALL ON FUNCTION public.revisao_avisar_fila(public.planos_revisao, text) FROM PUBLIC, anon, authenticated;

-- Coach envia o treino gerado pela IA para a fila (o treino atual do aluno não muda)
CREATE OR REPLACE FUNCTION public.enviar_treino_para_revisao(
  _tenant uuid, _aluno uuid, _exercicios jsonb, _cardio text DEFAULT NULL, _modalidade text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_itens jsonb;
  v_row public.planos_revisao;
  v_nome text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Faça login para enviar o treino.'; END IF;
  IF NOT (public.has_role(v_uid, 'admin'::public.app_role)
          OR public.has_role(v_uid, 'coach'::public.app_role, _tenant)
          OR EXISTS (SELECT 1 FROM public.tenants WHERE id = _tenant AND owner_user_id = v_uid)) THEN
    RAISE EXCEPTION 'Sem permissão para este perfil.';
  END IF;
  IF NOT public.revisao_planos_ativa(_tenant) THEN
    RAISE EXCEPTION 'A revisão de planos não está ligada para este perfil.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.perfis WHERE id = _aluno AND tenant_id = _tenant) THEN
    RAISE EXCEPTION 'Este aluno não pertence a este perfil.';
  END IF;
  IF jsonb_typeof(_exercicios) IS DISTINCT FROM 'array'
     OR jsonb_array_length(_exercicios) NOT BETWEEN 1 AND 300 THEN
    RAISE EXCEPTION 'Envie de 1 a 300 exercícios.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_exercicios) e
              WHERE jsonb_typeof(e) <> 'object'
                 OR coalesce(e->>'exercicio', '') = '' OR coalesce(e->>'dia_semana', '') = '') THEN
    RAISE EXCEPTION 'Todo exercício precisa de nome e dia.';
  END IF;

  SELECT jsonb_agg((e - 'item_id') || jsonb_build_object('item_id', gen_random_uuid()) ORDER BY ord)
    INTO v_itens
    FROM jsonb_array_elements(_exercicios) WITH ORDINALITY x(e, ord);

  SELECT nome_completo INTO v_nome FROM public.perfis WHERE id = v_uid;

  WITH antigas AS (
    UPDATE public.planos_revisao SET status = 'substituido'
     WHERE tenant_id = _tenant AND aluno_id = _aluno AND tipo = 'treino'
       AND status IN ('aguardando_revisao','ajustes_solicitados')
       AND (conteudo->>'modalidade') IS NOT DISTINCT FROM _modalidade
    RETURNING id
  )
  INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, autor_id, autor_nome)
  SELECT id, 'substituido', 'usuario', v_uid, v_nome FROM antigas;

  INSERT INTO public.planos_revisao (tenant_id, aluno_id, tipo, conteudo, criado_por)
  VALUES (_tenant, _aluno, 'treino',
          jsonb_build_object('exercicios', v_itens, 'cardio', _cardio, 'modalidade', _modalidade),
          v_uid)
  RETURNING * INTO v_row;

  INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, autor_id, autor_nome, detalhes)
  VALUES (v_row.id, 'criado', 'usuario', v_uid, v_nome,
          jsonb_build_object('exercicios', jsonb_array_length(v_itens)));

  PERFORM public.revisao_avisar_fila(v_row, 'plano.aguardando_revisao');
  RETURN v_row.id;
END $$;
REVOKE ALL ON FUNCTION public.enviar_treino_para_revisao(uuid, uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enviar_treino_para_revisao(uuid, uuid, jsonb, text, text) TO authenticated;

-- A dieta gerada pela IA entra na fila (chamado só pelo servidor)
CREATE OR REPLACE FUNCTION public.registrar_dieta_para_revisao(_dieta uuid, _criado_por uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_aluno uuid;
  v_tenant uuid;
  v_row public.planos_revisao;
  v_nome text;
BEGIN
  SELECT d.user_id, p.tenant_id INTO v_aluno, v_tenant
    FROM public.dietas d JOIN public.perfis p ON p.id = d.user_id
   WHERE d.id = _dieta;
  IF v_tenant IS NULL OR NOT public.revisao_planos_ativa(v_tenant) THEN
    RETURN NULL;
  END IF;

  SELECT nome_completo INTO v_nome FROM public.perfis WHERE id = _criado_por;

  WITH antigas AS (
    UPDATE public.planos_revisao SET status = 'substituido'
     WHERE tenant_id = v_tenant AND aluno_id = v_aluno AND tipo = 'dieta'
       AND status IN ('aguardando_revisao','ajustes_solicitados')
    RETURNING id
  )
  INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, autor_id, autor_nome)
  SELECT id, 'substituido', 'usuario', _criado_por, v_nome FROM antigas;

  INSERT INTO public.planos_revisao (tenant_id, aluno_id, tipo, dieta_id, criado_por)
  VALUES (v_tenant, v_aluno, 'dieta', _dieta, _criado_por)
  RETURNING * INTO v_row;

  INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, autor_id, autor_nome)
  VALUES (v_row.id, 'criado', 'usuario', _criado_por, v_nome);

  PERFORM public.revisao_avisar_fila(v_row, 'plano.aguardando_revisao');
  RETURN v_row.id;
END $$;
REVOKE ALL ON FUNCTION public.registrar_dieta_para_revisao(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_dieta_para_revisao(uuid, uuid) TO service_role;

-- Dieta na fila não pode ser publicada antes da aprovação
CREATE OR REPLACE FUNCTION public.dietas_exigir_revisao()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.is_published AND NOT coalesce(OLD.is_published, false)
     AND EXISTS (SELECT 1 FROM public.planos_revisao
                  WHERE dieta_id = NEW.id AND status IN ('aguardando_revisao','ajustes_solicitados')) THEN
    RAISE EXCEPTION 'Esta dieta está aguardando revisão e só é liberada ao aluno depois de aprovada.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.dietas_exigir_revisao() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_dietas_exigir_revisao BEFORE UPDATE ON public.dietas
  FOR EACH ROW EXECUTE FUNCTION public.dietas_exigir_revisao();

-- Aprovar: só aqui o plano chega ao aluno
CREATE OR REPLACE FUNCTION public.revisao_aprovar(
  _id uuid, _tenant uuid, _autor_tipo text, _autor_id uuid, _autor_nome text, _observacoes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v public.planos_revisao;
  v_mod text;
  v_qtd integer := 0;
BEGIN
  SELECT * INTO v FROM public.planos_revisao WHERE id = _id AND tenant_id = _tenant FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('erro', 'nao_encontrado'); END IF;
  IF v.status NOT IN ('aguardando_revisao','ajustes_solicitados') THEN
    RETURN jsonb_build_object('erro', 'status_invalido', 'status', v.status);
  END IF;

  UPDATE public.planos_revisao
     SET status = 'aprovado', aprovado_em = now(), revisado_em = now(), revisado_por = _autor_nome,
         observacoes_revisor = coalesce(_observacoes, observacoes_revisor)
   WHERE id = _id;

  IF v.tipo = 'treino' THEN
    v_mod := v.conteudo->>'modalidade';
    IF coalesce(jsonb_array_length(v.conteudo->'exercicios'), 0) = 0 THEN
      RAISE EXCEPTION 'O treino não tem exercícios.';
    END IF;
    DELETE FROM public.treinos_prescritos
     WHERE aluno_id = v.aluno_id AND tenant_id = v.tenant_id
       AND (v_mod IS NULL OR modalidade = v_mod OR modalidade IS NULL);
    INSERT INTO public.treinos_prescritos (
      tenant_id, aluno_id, dia_semana, dia_ordem, ordem, ordem_execucao, exercicio, series, repeticoes,
      cadencia, detalhes_execucao, tempo_descanso_segundos, observacao, tecnica_avancada,
      referencia_exercicio_id, video_url, status, modalidade)
    SELECT v.tenant_id, v.aluno_id, e->>'dia_semana', NULLIF(e->>'dia_ordem', '')::integer,
           NULLIF(e->>'ordem', '')::integer, NULLIF(e->>'ordem_execucao', '')::integer,
           e->>'exercicio', e->>'series', e->>'repeticoes', e->>'cadencia', e->>'detalhes_execucao',
           coalesce(NULLIF(e->>'tempo_descanso_segundos', '')::integer, 90),
           e->>'observacao', NULLIF(e->>'tecnica_avancada', ''),
           NULLIF(e->>'referencia_exercicio_id', '')::uuid, e->>'video_url', 'ativo', v_mod
      FROM jsonb_array_elements(v.conteudo->'exercicios') WITH ORDINALITY x(e, ord)
     ORDER BY ord;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
  ELSE
    UPDATE public.dietas SET is_published = true WHERE id = v.dieta_id;
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
    IF v_qtd = 0 THEN RAISE EXCEPTION 'A dieta deste plano não existe mais.'; END IF;
  END IF;

  INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, autor_id, autor_nome, detalhes)
  VALUES (_id, 'aprovado', _autor_tipo, _autor_id, _autor_nome,
          jsonb_build_object('observacoes', _observacoes, 'itens_liberados', v_qtd));

  BEGIN
    PERFORM public.send_push_notification(
      v.aluno_id,
      CASE WHEN v.tipo = 'treino' THEN 'Novo treino disponível' ELSE 'Nova dieta disponível' END,
      CASE WHEN v.tipo = 'treino' THEN 'Seu coach atualizou sua ficha de treino. Confira no app.'
           ELSE 'Seu coach liberou sua dieta. Confira no app.' END);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'revisao_aprovar: push falhou: %', SQLERRM;
  END;

  RETURN jsonb_build_object('id', _id, 'status', 'aprovado', 'tipo', v.tipo, 'itens_liberados', v_qtd);
END $$;
REVOKE ALL ON FUNCTION public.revisao_aprovar(uuid, uuid, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revisao_aprovar(uuid, uuid, text, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.revisao_solicitar_ajustes(
  _id uuid, _tenant uuid, _autor_tipo text, _autor_id uuid, _autor_nome text, _observacoes text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v public.planos_revisao;
BEGIN
  SELECT * INTO v FROM public.planos_revisao WHERE id = _id AND tenant_id = _tenant FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('erro', 'nao_encontrado'); END IF;
  IF v.status NOT IN ('aguardando_revisao','ajustes_solicitados') THEN
    RETURN jsonb_build_object('erro', 'status_invalido', 'status', v.status);
  END IF;
  UPDATE public.planos_revisao
     SET status = 'ajustes_solicitados', observacoes_revisor = _observacoes,
         revisado_em = now(), revisado_por = _autor_nome
   WHERE id = _id;
  INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, autor_id, autor_nome, detalhes)
  VALUES (_id, 'ajustes_solicitados', _autor_tipo, _autor_id, _autor_nome,
          jsonb_build_object('observacoes', _observacoes));
  RETURN jsonb_build_object('id', _id, 'status', 'ajustes_solicitados');
END $$;
REVOKE ALL ON FUNCTION public.revisao_solicitar_ajustes(uuid, uuid, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revisao_solicitar_ajustes(uuid, uuid, text, uuid, text, text) TO service_role;

-- Editar ou remover um item do plano na fila, com registro do antes e depois
CREATE OR REPLACE FUNCTION public.revisao_editar_item(
  _id uuid, _tenant uuid, _item uuid, _campos jsonb, _remover boolean,
  _autor_tipo text, _autor_id uuid, _autor_nome text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v public.planos_revisao;
  v_antes jsonb;
  v_depois jsonb;
  v_campos jsonb;
  v_ref public.refeicoes;
BEGIN
  SELECT * INTO v FROM public.planos_revisao WHERE id = _id AND tenant_id = _tenant FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('erro', 'nao_encontrado'); END IF;
  IF v.status NOT IN ('aguardando_revisao','ajustes_solicitados') THEN
    RETURN jsonb_build_object('erro', 'status_invalido', 'status', v.status);
  END IF;

  IF v.tipo = 'treino' THEN
    SELECT e INTO v_antes FROM jsonb_array_elements(v.conteudo->'exercicios') e
     WHERE e->>'item_id' = _item::text;
    IF v_antes IS NULL THEN RETURN jsonb_build_object('erro', 'item_nao_encontrado'); END IF;

    IF _remover THEN
      IF jsonb_array_length(v.conteudo->'exercicios') <= 1 THEN
        RETURN jsonb_build_object('erro', 'ultimo_item');
      END IF;
      UPDATE public.planos_revisao
         SET conteudo = jsonb_set(conteudo, '{exercicios}', (
               SELECT jsonb_agg(e ORDER BY ord)
                 FROM jsonb_array_elements(v.conteudo->'exercicios') WITH ORDINALITY x(e, ord)
                WHERE e->>'item_id' <> _item::text))
       WHERE id = _id;
      INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, autor_id, autor_nome, detalhes)
      VALUES (_id, 'item_removido', _autor_tipo, _autor_id, _autor_nome,
              jsonb_build_object('item_id', _item, 'antes', v_antes));
      RETURN jsonb_build_object('id', _id, 'item_id', _item, 'removido', true);
    END IF;

    SELECT coalesce(jsonb_object_agg(k, val), '{}'::jsonb) INTO v_campos
      FROM jsonb_each(_campos) c(k, val)
     WHERE k IN ('exercicio','series','repeticoes','cadencia','observacao','detalhes_execucao',
                 'tempo_descanso_segundos','tecnica_avancada');
    IF v_campos = '{}'::jsonb THEN RETURN jsonb_build_object('erro', 'sem_campos'); END IF;
    IF v_campos ? 'exercicio' AND coalesce(v_campos->>'exercicio', '') = '' THEN
      RETURN jsonb_build_object('erro', 'exercicio_vazio');
    END IF;
    -- trocar o exercício desfaz o vínculo com o vídeo antigo
    IF v_campos ? 'exercicio' AND (v_campos->>'exercicio') IS DISTINCT FROM (v_antes->>'exercicio') THEN
      v_campos := v_campos || jsonb_build_object('referencia_exercicio_id', NULL, 'video_url', NULL);
    END IF;
    v_depois := v_antes || v_campos;

    UPDATE public.planos_revisao
       SET conteudo = jsonb_set(conteudo, '{exercicios}', (
             SELECT jsonb_agg(CASE WHEN e->>'item_id' = _item::text THEN v_depois ELSE e END ORDER BY ord)
               FROM jsonb_array_elements(v.conteudo->'exercicios') WITH ORDINALITY x(e, ord)))
     WHERE id = _id;
  ELSE
    SELECT * INTO v_ref FROM public.refeicoes WHERE id = _item AND dieta_id = v.dieta_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('erro', 'item_nao_encontrado'); END IF;
    IF _remover THEN RETURN jsonb_build_object('erro', 'remocao_nao_suportada'); END IF;

    SELECT coalesce(jsonb_object_agg(k, val), '{}'::jsonb) INTO v_campos
      FROM jsonb_each(_campos) c(k, val)
     WHERE k IN ('nome','horario','descricao_ia');
    IF v_campos = '{}'::jsonb THEN RETURN jsonb_build_object('erro', 'sem_campos'); END IF;

    v_antes := jsonb_build_object('item_id', v_ref.id, 'nome', v_ref.nome,
                                  'horario', v_ref.horario, 'descricao_ia', v_ref.descricao_ia);
    UPDATE public.refeicoes
       SET nome = CASE WHEN v_campos ? 'nome' THEN v_campos->>'nome' ELSE nome END,
           horario = CASE WHEN v_campos ? 'horario' THEN (v_campos->>'horario')::time ELSE horario END,
           descricao_ia = CASE WHEN v_campos ? 'descricao_ia' THEN v_campos->>'descricao_ia' ELSE descricao_ia END
     WHERE id = _item
    RETURNING * INTO v_ref;
    v_depois := jsonb_build_object('item_id', v_ref.id, 'nome', v_ref.nome,
                                   'horario', v_ref.horario, 'descricao_ia', v_ref.descricao_ia);
  END IF;

  INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, autor_id, autor_nome, detalhes)
  VALUES (_id, 'item_editado', _autor_tipo, _autor_id, _autor_nome,
          jsonb_build_object(
            'item_id', _item,
            'antes', (SELECT coalesce(jsonb_object_agg(k, v_antes->k), '{}'::jsonb) FROM jsonb_object_keys(v_campos) k),
            'depois', (SELECT coalesce(jsonb_object_agg(k, v_depois->k), '{}'::jsonb) FROM jsonb_object_keys(v_campos) k)));

  RETURN jsonb_build_object('id', _id, 'item', v_depois);
END $$;
REVOKE ALL ON FUNCTION public.revisao_editar_item(uuid, uuid, uuid, jsonb, boolean, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revisao_editar_item(uuid, uuid, uuid, jsonb, boolean, text, uuid, text) TO service_role;

-- Passou do prazo: o plano continua parado e o dono do perfil é avisado (uma vez)
CREATE OR REPLACE FUNCTION public.revisao_avisar_atrasos()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  r public.planos_revisao;
  v_owner uuid;
  v_horas integer;
  v_total integer := 0;
BEGIN
  FOR r IN
    SELECT pr.* FROM public.planos_revisao pr
      JOIN public.revisao_config c ON c.tenant_id = pr.tenant_id AND c.ativa
     WHERE pr.status = 'aguardando_revisao' AND pr.avisado_atraso_em IS NULL
       AND pr.created_at < now() - make_interval(hours => c.horas_aviso)
     ORDER BY pr.created_at
     FOR UPDATE OF pr SKIP LOCKED
  LOOP
    UPDATE public.planos_revisao SET avisado_atraso_em = now() WHERE id = r.id;
    SELECT horas_aviso INTO v_horas FROM public.revisao_config WHERE tenant_id = r.tenant_id;
    INSERT INTO public.planos_revisao_auditoria (revisao_id, acao, autor_tipo, detalhes)
    VALUES (r.id, 'aviso_atraso', 'sistema', jsonb_build_object('horas', v_horas));
    BEGIN
      SELECT owner_user_id INTO v_owner FROM public.tenants WHERE id = r.tenant_id;
      IF v_owner IS NOT NULL THEN
        PERFORM public.send_push_notification(
          v_owner, 'Plano parado na revisão',
          'Um ' || r.tipo || ' está há mais de ' || v_horas || 'h aguardando revisão. O aluno ainda não recebeu.');
      END IF;
      PERFORM public.revisao_avisar_fila(r, 'plano.revisao_atrasada');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'revisao_avisar_atrasos: aviso falhou: %', SQLERRM;
    END;
    v_total := v_total + 1;
  END LOOP;
  RETURN v_total;
END $$;
REVOKE ALL ON FUNCTION public.revisao_avisar_atrasos() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revisao_avisar_atrasos() TO service_role;