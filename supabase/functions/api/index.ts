// API externa do Alpha Coach (v1) para agentes como o Muse.
// Autenticação: chave própria do app (Authorization: Bearer ac_live_... ou X-API-Key).
// A chave é conferida pelo código embaralhado guardado em api_chaves; nenhuma chave
// do banco sai daqui. Permissões por chave: "leitura", "revisao" e "admin" (ver ROTAS).
// Cada chave tem um limite de chamadas por minuto.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.105.1";
import { z } from "npm:zod@3.23.8";
import {
  LIMITE_POR_MINUTO, ROTAS, chavePode, churnPct, extrairChave, filtrarCampos, hashChave, idadeEmAnos, parsePeriodo, resolverRota,
  type Periodo,
} from "../_shared/api-externa.ts";
import { analisarRestricoes, aplicarFiltroRestricoes } from "../_shared/restricoes.ts";
import { rotaDeGestao } from "./gestao.ts";
import { brl, cors, erro, ErroApi, json, type Chave } from "./http.ts";

const primeiroNome = (n?: string | null) => (n ?? "").trim().split(/\s+/)[0] || "Aluno";
const lista = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : v ? [String(v).trim()].filter(Boolean) : [];

async function tenantDaConsulta(admin: SupabaseClient, chave: Chave, coach: string | null) {
  if (!coach) return { tenant: chave.tenant_id, escopo: chave.tenant_id ? "coach_da_chave" : "plataforma" };
  if (coach === "todos") return { tenant: null, escopo: "plataforma" };
  if (!/^[a-z0-9-]{1,80}$/.test(coach)) return { erro: "Coach inválido." };
  const { data } = await admin.from("tenants").select("id").eq("slug", coach).maybeSingle();
  if (!data) return { erro: "Coach não encontrado." };
  return { tenant: data.id as string, escopo: coach };
}

async function metricas(admin: SupabaseClient, tenant: string | null, periodo: Periodo, dias: number) {
  const { data, error } = await admin.rpc("api_v1_metricas", {
    p_tenant: tenant, p_inicio: periodo.inicioTs, p_fim: periodo.fimTs, p_dias_ativo: dias,
  });
  if (error) throw error;
  return data as Record<string, any>;
}

async function restricoesDoAluno(admin: SupabaseClient, alunoId: string, tenantId: string) {
  const [{ data: pt }, { data: an }] = await Promise.all([
    admin.from("perfis_treino").select("lesoes, limitacoes").eq("aluno_id", alunoId).eq("tenant_id", tenantId).maybeSingle(),
    admin.from("anamnese_aluno").select("lesoes_atuais, cirurgias, doencas").eq("aluno_id", alunoId).maybeSingle(),
  ]);
  return analisarRestricoes(
    pt?.lesoes, pt?.limitacoes, an?.lesoes_atuais || "",
    an?.cirurgias ? `cirurgia: ${an.cirurgias}` : "", Array.isArray(an?.doencas) ? an!.doencas : [],
  );
}

async function detalheRevisao(admin: SupabaseClient, chave: Chave, id: string) {
  const { data: r } = await admin.from("planos_revisao").select("*").eq("id", id).eq("tenant_id", chave.tenant_id!).maybeSingle();
  if (!r) return null;
  const [{ data: perfil }, { data: pt }, { data: an }, { data: auditoria }] = await Promise.all([
    admin.from("perfis").select("nome_completo, sexo, data_nascimento").eq("id", r.aluno_id).maybeSingle(),
    admin.from("perfis_treino").select("idade, sexo, peso_kg, altura_cm, bf_pct, objetivo, frequencia_semanal, tempo_treino, lesoes, limitacoes")
      .eq("aluno_id", r.aluno_id).eq("tenant_id", r.tenant_id).maybeSingle(),
    admin.from("anamnese_aluno").select("nivel_experiencia, anos_treino, lesoes_atuais, cirurgias, doencas, medicamentos, restricoes_alimentares, alimentos_evita, disponibilidade_dias")
      .eq("aluno_id", r.aluno_id).maybeSingle(),
    admin.from("planos_revisao_auditoria").select("acao, autor_tipo, autor_nome, detalhes, created_at").eq("revisao_id", id).order("created_at"),
  ]);

  const analise = analisarRestricoes(
    pt?.lesoes, pt?.limitacoes, an?.lesoes_atuais || "",
    an?.cirurgias ? `cirurgia: ${an.cirurgias}` : "", Array.isArray(an?.doencas) ? an!.doencas : [],
  );

  let plano: Record<string, unknown>;
  if (r.tipo === "treino") {
    const c = (r.conteudo ?? {}) as any;
    plano = {
      cardio: c.cardio ?? null,
      modalidade: c.modalidade ?? null,
      itens: (c.exercicios ?? []).map((e: any) => ({
        item_id: e.item_id, dia: e.dia_semana, ordem: e.ordem ?? null, exercicio: e.exercicio,
        series: e.series ?? null, repeticoes: e.repeticoes ?? null, cadencia: e.cadencia ?? null,
        tempo_descanso_segundos: e.tempo_descanso_segundos ?? null, tecnica_avancada: e.tecnica_avancada ?? null,
        observacao: e.observacao ?? null, detalhes_execucao: e.detalhes_execucao ?? null,
      })),
    };
  } else {
    const [{ data: dieta }, { data: refs }] = await Promise.all([
      admin.from("dietas").select("objetivo, kcal_alvo, macros_alvo, observacoes_clinicas").eq("id", r.dieta_id).maybeSingle(),
      admin.from("refeicoes").select("id, nome, horario, ordem, descricao_ia").eq("dieta_id", r.dieta_id).order("ordem"),
    ]);
    plano = {
      objetivo: dieta?.objetivo ?? null, kcal_alvo: dieta?.kcal_alvo ?? null, macros_alvo: dieta?.macros_alvo ?? null,
      observacoes_clinicas: dieta?.observacoes_clinicas ?? null,
      itens: (refs ?? []).map((x: any) => ({ item_id: x.id, nome: x.nome, horario: x.horario, ordem: x.ordem, descricao_ia: x.descricao_ia })),
    };
  }

  return {
    id: r.id, tipo: r.tipo, status: r.status, criado_em: r.created_at,
    observacoes_revisor: r.observacoes_revisor, revisado_por: r.revisado_por, revisado_em: r.revisado_em, aprovado_em: r.aprovado_em,
    aluno: {
      id: r.aluno_id,
      primeiro_nome: primeiroNome(perfil?.nome_completo),
      sexo: pt?.sexo ?? perfil?.sexo ?? null,
      idade: pt?.idade ?? idadeEmAnos(perfil?.data_nascimento),
      peso_kg: pt?.peso_kg ?? null,
      altura_cm: pt?.altura_cm ?? null,
      gordura_pct: pt?.bf_pct ?? null,
      objetivo: pt?.objetivo ?? null,
      nivel: an?.nivel_experiencia ?? pt?.tempo_treino ?? null,
      anos_de_treino: an?.anos_treino ?? null,
      frequencia_semanal: pt?.frequencia_semanal ?? null,
      dias_disponiveis: lista(an?.disponibilidade_dias),
      lesoes: [...lista(pt?.lesoes), ...lista(an?.lesoes_atuais)],
      limitacoes: lista(pt?.limitacoes),
      cirurgias: an?.cirurgias ?? null,
      doencas: lista(an?.doencas),
      medicamentos: an?.medicamentos ?? null,
      restricoes_alimentares: lista(an?.restricoes_alimentares),
      alimentos_que_evita: an?.alimentos_evita ?? null,
      // O app ainda não pergunta ao aluno quais equipamentos ele tem.
      equipamentos_disponiveis: null,
    },
    alerta_clinico: {
      tem_restricao: analise.temRestricao,
      gravidade: analise.temRestricao ? analise.gravidade : null,
      regioes: analise.regioes.map((x) => x.rotulo),
      exercicios_contraindicados: analise.proibidos,
    },
    plano,
    auditoria: auditoria ?? [],
  };
}

const CorpoAprovar = z.object({ observacoes: z.string().trim().max(2000).optional() }).strict();
const CorpoAjustes = z.object({ observacoes: z.string().trim().min(3).max(2000) }).strict();
const texto = (max: number) => z.string().trim().max(max).nullable();
const CorpoItemTreino = z.object({
  exercicio: z.string().trim().min(2).max(160),
  series: z.union([texto(40), z.number().int().min(0).max(50)]),
  repeticoes: z.union([texto(60), z.number().int().min(0).max(1000)]),
  cadencia: texto(40),
  observacao: texto(1000),
  detalhes_execucao: texto(2000),
  tempo_descanso_segundos: z.number().int().min(0).max(1800).nullable(),
  tecnica_avancada: texto(120),
}).partial().strict();
const CorpoItemDieta = z.object({
  nome: z.string().trim().min(1).max(120),
  horario: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Use HH:MM"),
  descricao_ia: z.string().trim().max(6000),
}).partial().strict();

const CorpoLote = z.object({
  itens: z.array(z.object({ item_id: z.string().uuid() }).passthrough()).max(50).optional(),
  remover: z.array(z.string().uuid()).max(50).optional(),
}).strict();

const ERROS_REVISAO: Record<string, [number, string]> = {
  nao_encontrado: [404, "Plano não encontrado."],
  item_nao_encontrado: [404, "Item não encontrado neste plano."],
  status_invalido: [409, "Este plano já saiu da fila de revisão."],
  sem_campos: [400, "Nenhum campo editável foi enviado."],
  exercicio_vazio: [400, "O nome do exercício não pode ficar vazio."],
  ultimo_item: [409, "O plano não pode ficar sem exercícios."],
  remocao_nao_suportada: [400, "Refeições não podem ser removidas por aqui; edite o conteúdo."],
};
const respostaRevisao = (data: any) => {
  if (data?.erro) {
    const [status, msg] = ERROS_REVISAO[data.erro] ?? [400, "Não foi possível concluir."];
    return erro(status, data.erro, msg, data.status ? { status_atual: data.status } : {});
  }
  return json(data);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const url = new URL(req.url);
    const idx = url.pathname.indexOf("/v1");
    if (idx < 0) return erro(404, "nao_encontrado", "Use o endereço base terminado em /v1.");
    const rota = resolverRota(req.method, url.pathname.slice(idx + 3));

    const chaveBruta = extrairChave(req.headers);
    if (!chaveBruta) return erro(401, "chave_ausente", "Envie a chave em Authorization: Bearer <chave> ou X-API-Key.");

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: chave } = await admin
      .from("api_chaves")
      .select("id, nome, tenant_id, escopos")
      .eq("hash_chave", await hashChave(chaveBruta))
      .is("revogada_em", null)
      .maybeSingle<Chave>();
    if (!chave) return erro(401, "chave_invalida", "Chave inválida ou revogada.");

    // Limite por chave (também registra o último uso).
    const { data: uso, error: usoErr } = await admin.rpc("api_contar_uso", { p_chave: chave.id, p_limite: LIMITE_POR_MINUTO });
    if (usoErr) throw usoErr;
    if (uso && uso.permitido === false) {
      return erro(429, "limite_excedido",
        `Limite de ${LIMITE_POR_MINUTO} chamadas por minuto atingido. Tente de novo em ${uso.aguarde_segundos} segundos.`,
        { limite_por_minuto: LIMITE_POR_MINUTO, aguarde_segundos: uso.aguarde_segundos },
        { "Retry-After": String(uso.aguarde_segundos) });
    }

    if (!rota) return erro(404, "nao_encontrado", "Endereço ou método não existe nesta API.");
    if (!chavePode(chave.escopos, rota.escopo)) {
      return erro(403, "sem_permissao", `Esta chave não tem a permissão "${rota.escopo}".`, {
        permissao_necessaria: rota.escopo, permissoes_da_chave: chave.escopos,
      });
    }

    const q = url.searchParams;

    // ---------- Contagens (leitura) ----------
    if (rota.nome === "indice") {
      return json({
        api: "Alpha Coach", versao: "v1", chave: chave.nome, permissoes: chave.escopos,
        limite_por_minuto: LIMITE_POR_MINUTO,
        enderecos: ROTAS.filter(([, caminho, , escopo]) => caminho && chavePode(chave.escopos, escopo))
          .map(([metodo, caminho, , escopo]) => ({ metodo, caminho: `/${caminho}`, permissao: escopo })),
      });
    }

    if (["resumo", "metricas", "cadastros", "atividade", "assinaturas", "planos_gerados"].includes(rota.nome)) {
      const alvo = await tenantDaConsulta(admin, chave, q.get("coach"));
      if ("erro" in alvo) return erro(400, "coach_invalido", alvo.erro!);
      const periodo = parsePeriodo(q.get("inicio"), q.get("fim"));
      if ("erro" in periodo) return erro(400, "periodo_invalido", periodo.erro);
      const dias = q.get("dias") ? Number(q.get("dias")) : 30;
      if (!Number.isInteger(dias) || dias < 1 || dias > 365) return erro(400, "dias_invalido", "Use dias entre 1 e 365.");

      const m = await metricas(admin, alvo.tenant ?? null, periodo, dias);
      const base = { coach: alvo.escopo, periodo: { inicio: periodo.inicio, fim: periodo.fim } };

      if (rota.nome === "metricas") {
        const { data: fin, error } = await admin.rpc("api_v1_financeiro", {
          p_tenant: alvo.tenant ?? null, p_inicio: periodo.inicioTs, p_fim: periodo.fimTs,
        });
        if (error) throw error;
        const a = m.assinaturas;
        return json({
          ...base,
          cadastros: m.cadastros,
          alunos: { total: m.usuarios.alunos, ...m.atividade },
          receita: {
            pagamentos: fin.pagamentos,
            bruta_centavos: fin.receita_bruta_centavos, bruta: brl(fin.receita_bruta_centavos),
            liquida_centavos: fin.receita_liquida_centavos, liquida: brl(fin.receita_liquida_centavos),
          },
          churn: {
            cancelamentos: a.canceladas_no_periodo, entradas: a.novas_no_periodo, assinaturas_ativas_hoje: a.ativas,
            percentual: churnPct(a.ativas, a.novas_no_periodo, a.canceladas_no_periodo),
          },
          planos_gerados: m.conteudo,
        });
      }
      if (rota.nome === "atividade") return json({ coach: alvo.escopo, ...m.atividade });
      if (rota.nome === "assinaturas") return json({ ...base, ...m.assinaturas });
      if (rota.nome === "planos_gerados") return json({ ...base, ...m.conteudo });
      if (rota.nome === "cadastros") {
        const agrupar = q.get("agrupar") ?? "dia";
        const unidade = ({ dia: "day", semana: "week", mes: "month" } as Record<string, string>)[agrupar];
        if (!unidade) return erro(400, "agrupar_invalido", "Use agrupar=dia, semana ou mes.");
        const { data: serie, error } = await admin.rpc("api_v1_cadastros_serie", {
          p_tenant: alvo.tenant ?? null, p_inicio: periodo.inicioTs, p_fim: periodo.fimTs, p_agrupar: unidade,
        });
        if (error) throw error;
        return json({ ...base, agrupar, ...m.cadastros, serie });
      }
      return json({
        ...base, usuarios: m.usuarios, cadastros: m.cadastros, alunos: m.atividade,
        assinaturas: m.assinaturas, planos_gerados: m.conteudo,
      });
    }

    // ---------- Daqui em diante, sempre no perfil do coach da chave ----------
    if (!chave.tenant_id) return erro(403, "sem_coach", "Esta chave não está ligada a um perfil de coach.");
    const corpo = req.method === "GET" ? {} : await req.text().then((t) => (t.trim() ? JSON.parse(t) : {})).catch(() => null);
    if (corpo === null) return erro(400, "json_invalido", "O corpo precisa ser um JSON válido.");

    const gestao = rotaDeGestao(rota.nome);
    if (gestao) return await gestao({ admin, chave, tenantId: chave.tenant_id, rota, q, corpo });

    // ---------- Fila de revisão ----------
    const autor = { _autor_tipo: "chave_api", _autor_id: chave.id, _autor_nome: `Chave ${chave.nome}` };

    if (rota.nome === "revisoes") {
      const status = q.get("status") ?? "aguardando_revisao";
      if (!["aguardando_revisao", "ajustes_solicitados", "aprovado", "todos"].includes(status)) {
        return erro(400, "status_invalido", "Use status=aguardando_revisao, ajustes_solicitados, aprovado ou todos.");
      }
      const tipo = q.get("tipo");
      if (tipo && !["treino", "dieta"].includes(tipo)) return erro(400, "tipo_invalido", "Use tipo=treino ou dieta.");
      const limite = q.get("limite") ? Number(q.get("limite")) : 50;
      if (!Number.isInteger(limite) || limite < 1 || limite > 100) return erro(400, "limite_invalido", "Use limite entre 1 e 100.");

      let busca = admin.from("planos_revisao")
        .select("id, tipo, status, aluno_id, created_at, revisado_em, avisado_atraso_em", { count: "exact" })
        .eq("tenant_id", chave.tenant_id).order("created_at", { ascending: true }).limit(limite);
      busca = status === "todos" ? busca.neq("status", "substituido") : busca.eq("status", status);
      if (tipo) busca = busca.eq("tipo", tipo);
      const { data: linhas, count, error } = await busca;
      if (error) throw error;

      const ids = [...new Set((linhas ?? []).map((l: any) => l.aluno_id))];
      const { data: perfis } = ids.length
        ? await admin.from("perfis").select("id, nome_completo").in("id", ids)
        : { data: [] as any[] };
      const nomes = new Map((perfis ?? []).map((p: any) => [p.id, primeiroNome(p.nome_completo)]));
      const agora = Date.now();
      return json({
        total: count ?? 0,
        planos: (linhas ?? []).map((l: any) => ({
          id: l.id, tipo: l.tipo, status: l.status,
          aluno: { id: l.aluno_id, primeiro_nome: nomes.get(l.aluno_id) ?? "Aluno" },
          criado_em: l.created_at,
          horas_na_fila: Math.floor((agora - new Date(l.created_at).getTime()) / 3600_000),
          atrasado: !!l.avisado_atraso_em,
        })),
      });
    }

    if (rota.nome === "revisao_detalhe") {
      const d = await detalheRevisao(admin, chave, rota.id!);
      return d ? json(d) : erro(404, "nao_encontrado", "Plano não encontrado.");
    }

    if (rota.nome === "revisao_aprovar") {
      const p = CorpoAprovar.safeParse(corpo ?? {});
      if (!p.success) return erro(400, "corpo_invalido", "Corpo inválido.", { campos: p.error.flatten() });
      const { data, error } = await admin.rpc("revisao_aprovar", {
        _id: rota.id!, _tenant: chave.tenant_id, ...autor, _observacoes: p.data.observacoes || null,
      });
      if (error) throw error;
      return respostaRevisao(data);
    }

    if (rota.nome === "revisao_ajustes") {
      const p = CorpoAjustes.safeParse(corpo);
      if (!p.success) return erro(400, "corpo_invalido", "Informe as observações (3 a 2000 caracteres).", { campos: p.error.flatten() });
      const { data, error } = await admin.rpc("revisao_solicitar_ajustes", {
        _id: rota.id!, _tenant: chave.tenant_id, ...autor, _observacoes: p.data.observacoes,
      });
      if (error) throw error;
      return respostaRevisao(data);
    }

    // editar ou remover itens (um por vez ou em lote)
    const { data: rev } = await admin.from("planos_revisao").select("tipo, aluno_id, tenant_id")
      .eq("id", rota.id!).eq("tenant_id", chave.tenant_id).maybeSingle();
    if (!rev) return erro(404, "nao_encontrado", "Plano não encontrado.");

    let analise: Awaited<ReturnType<typeof restricoesDoAluno>> | null = null;
    // Confere os campos de um item; devolve os campos limpos ou a resposta de erro.
    const conferirItem = async (bruto: unknown): Promise<Record<string, unknown> | Response> => {
      const esquema = rev.tipo === "treino" ? CorpoItemTreino : CorpoItemDieta;
      const p = esquema.safeParse(bruto);
      if (!p.success) return erro(400, "corpo_invalido", "Campos inválidos para este tipo de plano.", { campos: p.error.flatten() });
      const campos = filtrarCampos(rev.tipo, p.data);
      if (Object.keys(campos).length === 0) return erro(400, "sem_campos", "Nenhum campo editável foi enviado.");
      // Trava clínica: o revisor não pode colocar exercício contraindicado para as lesões do aluno.
      if (rev.tipo === "treino" && typeof campos.exercicio === "string") {
        analise ??= await restricoesDoAluno(admin, rev.aluno_id, rev.tenant_id);
        const { bloqueados } = aplicarFiltroRestricoes({ dias: [{ dia: "", exercicios: [{ nome: campos.exercicio }] }] }, analise);
        if (bloqueados.length > 0) {
          return erro(422, "exercicio_contraindicado", `${bloqueados[0].motivo}. Sugestão segura: ${bloqueados[0].substituto}.`, {
            sugestao: bloqueados[0].substituto,
          });
        }
      }
      return campos;
    };
    const aplicar = async (itemId: string, campos: Record<string, unknown>, remover: boolean) => {
      const { data, error } = await admin.rpc("revisao_editar_item", {
        _id: rota.id!, _tenant: chave.tenant_id, _item: itemId, _campos: campos, _remover: remover, ...autor,
      });
      if (error) throw error;
      return data as any;
    };

    if (rota.nome === "revisao_editar") {
      const p = CorpoLote.safeParse(corpo);
      if (!p.success) return erro(400, "corpo_invalido", 'Envie "itens" (cada um com item_id e os campos a mudar) e/ou "remover" (lista de item_id).', { campos: p.error.flatten() });
      const itens = p.data.itens ?? [], remover = p.data.remover ?? [];
      if (itens.length + remover.length === 0) return erro(400, "sem_campos", "Nenhuma alteração foi enviada.");
      // Confere tudo antes de aplicar qualquer coisa.
      const prontos: { itemId: string; campos: Record<string, unknown> }[] = [];
      for (const { item_id, ...resto } of itens) {
        const c = await conferirItem(resto);
        if (c instanceof Response) {
          const corpoErro = await c.json();
          return json({ erro: { ...corpoErro.erro, item_id, aplicados: 0 } }, c.status);
        }
        prontos.push({ itemId: item_id, campos: c });
      }
      const aplicados: unknown[] = [];
      for (const passo of [...prontos.map((x) => ({ ...x, remover: false })), ...remover.map((itemId) => ({ itemId, campos: {}, remover: true }))]) {
        const data = await aplicar(passo.itemId, passo.campos, passo.remover);
        if (data?.erro) {
          const [status, msg] = ERROS_REVISAO[data.erro] ?? [400, "Não foi possível concluir."];
          return erro(status, data.erro, msg, { item_id: passo.itemId, aplicados: aplicados.length, itens_aplicados: aplicados });
        }
        aplicados.push(passo.remover ? { item_id: passo.itemId, removido: true } : data.item ?? { item_id: passo.itemId });
      }
      return json({ id: rota.id, aplicados: aplicados.length, itens: aplicados });
    }

    let campos: Record<string, unknown> = {};
    if (rota.nome === "revisao_item_editar") {
      const c = await conferirItem(corpo);
      if (c instanceof Response) return c;
      campos = c;
    }
    return respostaRevisao(await aplicar(rota.itemId!, campos, rota.nome === "revisao_item_remover"));
  } catch (e) {
    if (e instanceof ErroApi) return erro(e.status, e.codigo, e.message, e.extra);
    console.error("[api] erro", e);
    return erro(500, "erro_interno", "Erro interno. Tente novamente.");
  }
});
