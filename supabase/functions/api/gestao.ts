// Gestão pelo agente externo: planos, alunos, assinaturas, avisos e auditoria.
// Tudo fica preso ao perfil do coach dono da chave. Toda escrita grava antes um
// registro em api_auditoria (quem, o quê, antes e depois); sem registro, não há ação.
import { z } from "npm:zod@3.23.8";
import {
  CONFIRMACOES, INTERVALO_COBRANCA, OBJETIVOS_TREINO, PERIODOS_PLANO,
  beneficiosDoTexto, confirmacaoValida, idadeEmAnos, mudaCobranca, novoVencimento, parsePaginacao,
  textoDosBeneficios, valorCobradoNoCartao, type AcaoDestrutiva,
} from "../_shared/api-externa.ts";
import { brl, ErroApi, json, type Ctx } from "./http.ts";

const lista = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : v ? [String(v).trim()].filter(Boolean) : [];

function validar<T extends z.ZodTypeAny>(esquema: T, corpo: unknown): z.infer<T> {
  const p = esquema.safeParse(corpo ?? {});
  if (!p.success) throw new ErroApi(400, "corpo_invalido", "Corpo da requisição inválido.", { campos: p.error.flatten() });
  return p.data;
}

function exigirConfirmacao(acao: AcaoDestrutiva, corpo: unknown) {
  if (!confirmacaoValida(acao, corpo)) {
    throw new ErroApi(400, "confirmacao_obrigatoria",
      `Ação destrutiva: repita a chamada com "confirmacao": "${CONFIRMACOES[acao]}" no corpo. Nada foi alterado.`,
      { confirmacao_esperada: CONFIRMACOES[acao] });
  }
}

function paginacao(ctx: Ctx) {
  const p = parsePaginacao(ctx.q.get("pagina"), ctx.q.get("por_pagina"));
  if ("erro" in p) throw new ErroApi(400, "paginacao_invalida", p.erro!);
  return p as { pagina: number; porPagina: number; offset: number };
}

type Registro = { acao: string; alvo_tipo: string; alvo_id?: string | null; antes?: unknown; depois?: unknown; destrutiva?: boolean };

/** Grava o registro antes de agir; depois marca se deu certo ou falhou. */
async function comAuditoria<T>(ctx: Ctx, reg: Registro, fn: () => Promise<{ resposta: T; alvo_id?: string; depois?: unknown }>): Promise<T> {
  const { data: linha, error } = await ctx.admin.from("api_auditoria").insert({
    tenant_id: ctx.tenantId, chave_id: ctx.chave.id, autor_nome: `Chave ${ctx.chave.nome}`,
    acao: reg.acao, alvo_tipo: reg.alvo_tipo, alvo_id: reg.alvo_id ?? null,
    antes: reg.antes ?? null, depois: reg.depois ?? null, destrutiva: !!reg.destrutiva,
  }).select("id").single();
  if (error) throw error;
  try {
    const r = await fn();
    const fim: Record<string, unknown> = { resultado: "ok" };
    if (r.alvo_id) fim.alvo_id = r.alvo_id;
    if (r.depois !== undefined) fim.depois = r.depois;
    const { error: fimErr } = await ctx.admin.from("api_auditoria").update(fim).eq("id", linha.id);
    if (fimErr) throw fimErr;
    return r.resposta;
  } catch (e) {
    await ctx.admin.from("api_auditoria").update({
      resultado: "falhou", erro: String((e as Error)?.message ?? e).slice(0, 300),
    }).eq("id", linha.id);
    throw e;
  }
}

// ---------- Cobrança no cartão (Stripe), sem expor nenhuma chave ----------
async function stripe(metodo: "POST" | "DELETE", caminho: string, params: Record<string, string> = {}) {
  const chave = Deno.env.get("STRIPE_SECRET_KEY");
  if (!chave) throw new ErroApi(503, "cobranca_indisponivel", "A cobrança no cartão não está configurada. Nada foi alterado.");
  const r = await fetch(`https://api.stripe.com/v1/${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: metodo === "POST" ? new URLSearchParams(params).toString() : undefined,
  });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("[api] cobrança recusou", caminho, corpo?.error?.code, corpo?.error?.message);
    throw new ErroApi(502, "cobranca_falhou", "A operadora de cobrança recusou a operação. Nada foi alterado.");
  }
  return corpo as Record<string, any>;
}

/** Cria o preço de cobrança do plano (e o produto, se ainda não existir). */
async function criarPrecoCobranca(ctx: Ctx, plano: { id: string; nome: string; preco_centavos: number; intervalo: string; stripe_product_id: string | null }) {
  let produto = plano.stripe_product_id;
  if (!produto) {
    const { data: t } = await ctx.admin.from("tenants").select("nome").eq("id", ctx.tenantId).maybeSingle();
    produto = (await stripe("POST", "products", {
      name: `${t?.nome ?? "Alpha Coach"} — ${plano.nome}`,
      "metadata[plano_id]": plano.id, "metadata[tenant_id]": ctx.tenantId,
    })).id as string;
  }
  const rec = INTERVALO_COBRANCA[plano.intervalo] ?? INTERVALO_COBRANCA.mensal;
  const preco = await stripe("POST", "prices", {
    product: produto, currency: "brl", unit_amount: String(valorCobradoNoCartao(plano.preco_centavos)),
    "recurring[interval]": rec.interval, "recurring[interval_count]": String(rec.interval_count),
    "metadata[plano_id]": plano.id, "metadata[tenant_id]": ctx.tenantId,
    "metadata[base_amount]": String(plano.preco_centavos), "metadata[student_fee_pct]": "2.99",
  });
  return { stripe_product_id: produto, stripe_price_id: preco.id as string };
}

// ---------- Planos ----------
const COLUNAS_PLANO = "id, nome, descricao, preco_centavos, intervalo, ativo, ordem, stripe_product_id, stripe_price_id, created_at";
const planoPublico = (p: any) => ({
  id: p.id, nome: p.nome, preco_centavos: p.preco_centavos, preco: brl(p.preco_centavos), periodo: p.intervalo,
  beneficios: beneficiosDoTexto(p.descricao), ativo: p.ativo, venda_no_cartao: !!p.stripe_price_id, criado_em: p.created_at,
});
const resumoPlano = (p: any) => ({ nome: p.nome, preco_centavos: p.preco_centavos, periodo: p.intervalo, beneficios: beneficiosDoTexto(p.descricao), ativo: p.ativo });

const Beneficios = z.array(z.string().trim().min(1).max(200)).max(20);
const CorpoPlano = z.object({
  nome: z.string().trim().min(2).max(80),
  preco_centavos: z.number().int().min(100).max(5_000_000),
  periodo: z.enum(PERIODOS_PLANO),
  beneficios: Beneficios.optional(),
  ativo: z.boolean().optional(),
}).strict();
const CorpoPlanoEdicao = CorpoPlano.partial().extend({ confirmacao: z.string().optional() }).strict();

async function planos(ctx: Ctx) {
  const ativo = ctx.q.get("ativo");
  if (ativo && !["true", "false"].includes(ativo)) throw new ErroApi(400, "ativo_invalido", "Use ativo=true ou ativo=false.");
  let busca = ctx.admin.from("planos").select(COLUNAS_PLANO).eq("tenant_id", ctx.tenantId).order("ordem").order("created_at");
  if (ativo) busca = busca.eq("ativo", ativo === "true");
  const { data, error } = await busca;
  if (error) throw error;
  return json({ total: data.length, planos: data.map(planoPublico) });
}

async function planoCriar(ctx: Ctx) {
  const b = validar(CorpoPlano, ctx.corpo);
  const novo = { nome: b.nome, preco_centavos: b.preco_centavos, periodo: b.periodo, beneficios: b.beneficios ?? [], ativo: b.ativo ?? true };
  const resposta = await comAuditoria(ctx, { acao: "plano.criado", alvo_tipo: "plano", depois: novo }, async () => {
    const { data: t } = await ctx.admin.from("tenants").select("vertical").eq("id", ctx.tenantId).maybeSingle();
    // Nasce desativado e só é ligado depois que a cobrança no cartão existe.
    const { data: p, error } = await ctx.admin.from("planos").insert({
      tenant_id: ctx.tenantId, nome: b.nome, preco_centavos: b.preco_centavos, intervalo: b.periodo,
      descricao: textoDosBeneficios(b.beneficios ?? []) || null, ativo: false, ...(t?.vertical ? { vertical: t.vertical } : {}),
    }).select(COLUNAS_PLANO).single();
    if (error) throw error;
    try {
      const ids = await criarPrecoCobranca(ctx, p);
      const { data: pronto, error: e2 } = await ctx.admin.from("planos").update({ ...ids, ativo: novo.ativo })
        .eq("id", p.id).select(COLUNAS_PLANO).single();
      if (e2) throw e2;
      return { resposta: planoPublico(pronto), alvo_id: p.id as string };
    } catch (e) {
      await ctx.admin.from("planos").delete().eq("id", p.id);
      throw e;
    }
  });
  return json(resposta, 201);
}

async function planoEditar(ctx: Ctx) {
  const b = validar(CorpoPlanoEdicao, ctx.corpo);
  const { data: atual } = await ctx.admin.from("planos").select(COLUNAS_PLANO).eq("id", ctx.rota.id!).eq("tenant_id", ctx.tenantId).maybeSingle();
  if (!atual) throw new ErroApi(404, "nao_encontrado", "Plano não encontrado.");

  const mudancas: Record<string, unknown> = {};
  if (b.nome !== undefined && b.nome !== atual.nome) mudancas.nome = b.nome;
  if (b.preco_centavos !== undefined && b.preco_centavos !== atual.preco_centavos) mudancas.preco_centavos = b.preco_centavos;
  if (b.periodo !== undefined && b.periodo !== atual.intervalo) mudancas.intervalo = b.periodo;
  if (b.beneficios !== undefined && textoDosBeneficios(b.beneficios) !== textoDosBeneficios(beneficiosDoTexto(atual.descricao))) {
    mudancas.descricao = textoDosBeneficios(b.beneficios) || null;
  }
  if (b.ativo !== undefined && b.ativo !== atual.ativo) mudancas.ativo = b.ativo;
  const semConfirmacao = { ...b }; delete semConfirmacao.confirmacao;
  if (Object.keys(semConfirmacao).length === 0) throw new ErroApi(400, "sem_campos", "Envie ao menos um campo: nome, preco_centavos, periodo, beneficios ou ativo.");
  if (Object.keys(mudancas).length === 0) return json({ ...planoPublico(atual), alterado: false });

  const cobranca = mudaCobranca(atual, b);
  if (cobranca) exigirConfirmacao("alterar_preco", ctx.corpo);

  const resposta = await comAuditoria(ctx, {
    acao: cobranca ? "plano.preco_alterado" : "plano.editado", alvo_tipo: "plano", alvo_id: atual.id,
    antes: resumoPlano(atual), depois: resumoPlano({ ...atual, ...mudancas }), destrutiva: cobranca,
  }, async () => {
    // Cobrança primeiro: se a operadora recusar, o preço do app não muda.
    const ids = cobranca ? await criarPrecoCobranca(ctx, { ...atual, ...mudancas } as any) : {};
    const { data: p, error } = await ctx.admin.from("planos").update({ ...mudancas, ...ids }).eq("id", atual.id).select(COLUNAS_PLANO).single();
    if (error) throw error;
    return { resposta: { ...planoPublico(p), alterado: true } };
  });
  return json(resposta);
}

// ---------- Usuários ----------
type UsuarioBase = { id: string; nome: string | null; email: string | null; tipo: string; status: string; cadastrado_em: string; ultimo_acesso: string | null };

async function carregarUsuario(ctx: Ctx, id: string): Promise<UsuarioBase> {
  const { data, error } = await ctx.admin.rpc("api_v1_usuarios", { p_tenant: ctx.tenantId, p_id: id, p_limite: 1 });
  if (error) throw error;
  const u = (data as any)?.usuarios?.[0];
  if (!u) throw new ErroApi(404, "nao_encontrado", "Usuário não encontrado neste perfil de coach.");
  return u;
}

/** A API só altera alunos: coach, dono do perfil e administrador ficam fora. */
function exigirAluno(u: UsuarioBase) {
  if (u.tipo !== "aluno") throw new ErroApi(403, "usuario_protegido", "Só contas de aluno podem ser alteradas pela API.");
}

async function temOutrosVinculos(ctx: Ctx, id: string) {
  const [roles, dono, subs] = await Promise.all([
    ctx.admin.from("user_roles").select("id").eq("user_id", id).or(`tenant_id.is.null,tenant_id.neq.${ctx.tenantId}`).limit(1),
    ctx.admin.from("tenants").select("id").eq("owner_user_id", id).limit(1),
    ctx.admin.from("assinaturas").select("id").eq("aluno_id", id).neq("tenant_id", ctx.tenantId).limit(1),
  ]);
  return !!(roles.data?.length || dono.data?.length || subs.data?.length);
}

async function definirAcesso(ctx: Ctx, id: string, ativo: boolean) {
  const { error } = await (ctx.admin.auth as any).admin.updateUserById(id, { ban_duration: ativo ? "none" : "876000h" });
  if (error) throw error;
}

async function usuarios(ctx: Ctx) {
  const pg = paginacao(ctx);
  const tipo = ctx.q.get("tipo") ?? "todos";
  if (!["aluno", "coach", "admin", "todos"].includes(tipo)) throw new ErroApi(400, "tipo_invalido", "Use tipo=aluno, coach, admin ou todos.");
  const status = ctx.q.get("status") ?? "todos";
  if (!["ativo", "desativado", "todos"].includes(status)) throw new ErroApi(400, "status_invalido", "Use status=ativo, desativado ou todos.");
  const busca = (ctx.q.get("busca") ?? "").trim();
  if (busca.length > 100) throw new ErroApi(400, "busca_invalida", "A busca aceita até 100 caracteres.");
  const { data, error } = await ctx.admin.rpc("api_v1_usuarios", {
    p_tenant: ctx.tenantId, p_busca: busca || null, p_tipo: tipo === "todos" ? null : tipo,
    p_status: status === "todos" ? null : status, p_limite: pg.porPagina, p_offset: pg.offset,
  });
  if (error) throw error;
  return json({ total: (data as any).total, pagina: pg.pagina, por_pagina: pg.porPagina, usuarios: (data as any).usuarios });
}

const assinaturaPublica = (a: any, plano: any) => {
  const semFim = !a.current_period_end || new Date(a.current_period_end).getTime() > Date.now() + 50 * 365 * 86400_000;
  return {
    id: a.id, status: a.status, origem: a.origem,
    plano: plano ? { id: plano.id, nome: plano.nome, periodo: plano.intervalo } : null,
    valor_centavos: a.origem === "gratuito" ? 0 : plano?.preco_centavos ?? null,
    valor: a.origem === "gratuito" ? brl(0) : brl(plano?.preco_centavos),
    vencimento: semFim ? null : a.current_period_end,
    cancelada_em: a.cancelada_em, criada_em: a.created_at,
  };
};

async function usuarioDetalhe(ctx: Ctx) {
  const u = await carregarUsuario(ctx, ctx.rota.id!);
  const { data: proprio } = await ctx.admin.from("perfis").select("id").eq("id", u.id).eq("tenant_id", ctx.tenantId).maybeSingle();
  if (!proprio) throw new ErroApi(403, "outro_coach", "Os dados pessoais deste usuário pertencem a outro coach.");
  const [{ data: pf }, { data: pt }, { data: an }, { data: ass }] = await Promise.all([
    ctx.admin.from("perfis").select("telefone, data_nascimento, sexo, onboarding_completo, primeiro_acesso_em").eq("id", u.id).maybeSingle(),
    ctx.admin.from("perfis_treino").select("idade, sexo, peso_kg, altura_cm, bf_pct, objetivo, frequencia_semanal, tempo_treino, lesoes, limitacoes")
      .eq("aluno_id", u.id).eq("tenant_id", ctx.tenantId).maybeSingle(),
    ctx.admin.from("anamnese_aluno").select("nivel_experiencia, anos_treino, lesoes_atuais, cirurgias, doencas, medicamentos, restricoes_alimentares, alimentos_evita")
      .eq("aluno_id", u.id).maybeSingle(),
    ctx.admin.from("assinaturas").select("id, status, origem, plano_id, current_period_end, cancelada_em, created_at")
      .eq("aluno_id", u.id).eq("tenant_id", ctx.tenantId).maybeSingle(),
  ]);
  const { data: plano } = ass?.plano_id
    ? await ctx.admin.from("planos").select("id, nome, intervalo, preco_centavos").eq("id", ass.plano_id).maybeSingle()
    : { data: null };
  return json({
    ...u,
    telefone: pf?.telefone ?? null,
    data_nascimento: pf?.data_nascimento ?? null,
    idade: pt?.idade ?? idadeEmAnos(pf?.data_nascimento),
    sexo: pt?.sexo ?? pf?.sexo ?? null,
    cadastro_inicial_completo: !!pf?.onboarding_completo,
    primeiro_acesso_em: pf?.primeiro_acesso_em ?? null,
    peso_kg: pt?.peso_kg ?? null, altura_cm: pt?.altura_cm ?? null, gordura_pct: pt?.bf_pct ?? null,
    objetivo: pt?.objetivo ?? null,
    nivel: an?.nivel_experiencia ?? pt?.tempo_treino ?? null,
    anos_de_treino: an?.anos_treino ?? null,
    frequencia_semanal: pt?.frequencia_semanal ?? null,
    lesoes: [...lista(pt?.lesoes), ...lista(an?.lesoes_atuais)],
    limitacoes: lista(pt?.limitacoes),
    cirurgias: an?.cirurgias ?? null,
    doencas: lista(an?.doencas),
    medicamentos: an?.medicamentos ?? null,
    restricoes_alimentares: lista(an?.restricoes_alimentares),
    alimentos_que_evita: an?.alimentos_evita ?? null,
    assinatura: ass ? assinaturaPublica(ass, plano) : null,
  });
}

const CorpoUsuario = z.object({
  nome: z.string().trim().min(2).max(120),
  telefone: z.string().trim().max(30).nullable(),
  data_nascimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD").nullable(),
  sexo: z.enum(["M", "F"]).nullable(),
  objetivo: z.enum(OBJETIVOS_TREINO),
  status: z.enum(["ativo", "desativado"]),
}).partial().strict();

async function usuarioEditar(ctx: Ctx) {
  const b = validar(CorpoUsuario, ctx.corpo);
  if (Object.keys(b).length === 0) throw new ErroApi(400, "sem_campos", "Envie ao menos um campo: nome, telefone, data_nascimento, sexo, objetivo ou status.");
  const u = await carregarUsuario(ctx, ctx.rota.id!);
  exigirAluno(u);
  if (b.data_nascimento && (idadeEmAnos(b.data_nascimento) === null || new Date(b.data_nascimento + "T00:00:00Z").toISOString().slice(0, 10) !== b.data_nascimento)) {
    throw new ErroApi(400, "data_invalida", "Informe uma data de nascimento válida, não futura.");
  }
  const { data: proprio } = await ctx.admin.from("perfis").select("id").eq("id", u.id).eq("tenant_id", ctx.tenantId).maybeSingle();
  if (!proprio) throw new ErroApi(403, "outro_coach", "Os dados pessoais deste usuário pertencem a outro coach.");
  const [{ data: pf }, { data: pt }] = await Promise.all([
    ctx.admin.from("perfis").select("nome_completo, telefone, data_nascimento, sexo").eq("id", u.id).maybeSingle(),
    ctx.admin.from("perfis_treino").select("id, objetivo, tenant_id").eq("aluno_id", u.id).maybeSingle(),
  ]);
  if (pt && pt.tenant_id !== ctx.tenantId && b.objetivo !== undefined) {
    throw new ErroApi(409, "outro_coach", "O perfil de treino deste aluno pertence a outro coach.");
  }
  const atual = { nome: pf?.nome_completo ?? null, telefone: pf?.telefone ?? null, data_nascimento: pf?.data_nascimento ?? null, sexo: pf?.sexo ?? null, objetivo: pt?.objetivo ?? null, status: u.status };
  const antes: Record<string, unknown> = {}, depois: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b)) {
    if (v !== (atual as any)[k]) { antes[k] = (atual as any)[k]; depois[k] = v; }
  }
  if (Object.keys(depois).length === 0) return json({ id: u.id, alterado: false });
  if (depois.status === "desativado" && await temOutrosVinculos(ctx, u.id)) {
    throw new ErroApi(409, "outros_vinculos", "Este usuário também está ligado a outro coach; o acesso dele não pode ser desativado por aqui.");
  }

  const resposta = await comAuditoria(ctx, { acao: "usuario.editado", alvo_tipo: "usuario", alvo_id: u.id, antes, depois }, async () => {
    const perfil: Record<string, unknown> = {};
    if ("nome" in depois) perfil.nome_completo = depois.nome;
    for (const k of ["telefone", "data_nascimento", "sexo"]) if (k in depois) perfil[k] = depois[k];
    if (Object.keys(perfil).length) {
      const { error } = await ctx.admin.from("perfis").update(perfil).eq("id", u.id);
      if (error) throw error;
    }
    if ("objetivo" in depois) {
      const { error } = pt
        ? await ctx.admin.from("perfis_treino").update({ objetivo: depois.objetivo }).eq("id", pt.id)
        : await ctx.admin.from("perfis_treino").insert({ tenant_id: ctx.tenantId, aluno_id: u.id, objetivo: depois.objetivo });
      if (error) throw error;
    }
    if ("status" in depois) await definirAcesso(ctx, u.id, depois.status === "ativo");
    return { resposta: { id: u.id, alterado: true, campos: depois } };
  });
  return json(resposta);
}

async function usuarioAcesso(ctx: Ctx, ativo: boolean) {
  const u = await carregarUsuario(ctx, ctx.rota.id!);
  exigirAluno(u);
  const alvo = ativo ? "ativo" : "desativado";
  if (u.status === alvo) return json({ id: u.id, status: alvo, alterado: false });
  if (!ativo && await temOutrosVinculos(ctx, u.id)) {
    throw new ErroApi(409, "outros_vinculos", "Este usuário também está ligado a outro coach; o acesso dele não pode ser desativado por aqui.");
  }
  const resposta = await comAuditoria(ctx, {
    acao: ativo ? "usuario.reativado" : "usuario.desativado", alvo_tipo: "usuario", alvo_id: u.id,
    antes: { status: u.status }, depois: { status: alvo },
  }, async () => {
    await definirAcesso(ctx, u.id, ativo);
    return { resposta: { id: u.id, status: alvo, alterado: true } };
  });
  return json(resposta);
}

async function usuarioExcluir(ctx: Ctx) {
  exigirConfirmacao("excluir_usuario", ctx.corpo);
  validar(z.object({ confirmacao: z.string(), motivo: z.string().trim().max(300).optional() }).strict(), ctx.corpo);
  const u = await carregarUsuario(ctx, ctx.rota.id!);
  exigirAluno(u);
  const { data: ass } = await ctx.admin.from("assinaturas").select("id, status, origem, stripe_subscription_id, asaas_subscription_id")
    .eq("aluno_id", u.id).eq("tenant_id", ctx.tenantId).maybeSingle();
  if (ass && (ass.stripe_subscription_id || ass.asaas_subscription_id) && ["active", "trialing", "past_due", "unpaid"].includes(ass.status)) {
    throw new ErroApi(409, "assinatura_ativa", "Este aluno tem assinatura paga em andamento. Cancele a assinatura antes de excluir.", { assinatura_id: ass.id });
  }
  const outros = await temOutrosVinculos(ctx, u.id);

  const resposta = await comAuditoria(ctx, {
    acao: "usuario.excluido", alvo_tipo: "usuario", alvo_id: u.id, destrutiva: true,
    antes: { nome: u.nome, email: u.email, status: u.status, cadastrado_em: u.cadastrado_em, motivo: (ctx.corpo as any)?.motivo ?? null },
    depois: { conta_removida: !outros },
  }, async () => {
    const passos = [
      await ctx.admin.from("user_roles").delete().eq("user_id", u.id).eq("tenant_id", ctx.tenantId).eq("role", "aluno"),
      await ctx.admin.from("assinaturas").delete().eq("aluno_id", u.id).eq("tenant_id", ctx.tenantId),
    ];
    for (const p of passos) if (p.error) throw p.error;
    if (outros) {
      // Tem vínculo com outro coach: só sai deste perfil, a conta continua existindo.
      const { error } = await ctx.admin.from("perfis").update({ tenant_id: null, onboarding_completo: false }).eq("id", u.id).eq("tenant_id", ctx.tenantId);
      if (error) throw error;
    } else {
      const { error } = await (ctx.admin.auth as any).admin.deleteUser(u.id);
      if (error) throw error;
      const { error: perfilErr } = await ctx.admin.from("perfis").delete().eq("id", u.id);
      if (perfilErr) throw perfilErr;
    }
    return { resposta: { id: u.id, excluido: true, conta_removida: !outros } };
  });
  return json(resposta);
}

// ---------- Assinaturas ----------
const STATUS_ASSINATURA: Record<string, string[]> = {
  ativa: ["active", "trialing"], cancelada: ["canceled"], inadimplente: ["past_due", "unpaid"], incompleta: ["incomplete"],
};

async function assinaturasLista(ctx: Ctx) {
  const pg = paginacao(ctx);
  const status = ctx.q.get("status") ?? "todas";
  if (status !== "todas" && !STATUS_ASSINATURA[status]) throw new ErroApi(400, "status_invalido", "Use status=ativa, cancelada, inadimplente, incompleta ou todas.");
  let busca = ctx.admin.from("assinaturas")
    .select("id, aluno_id, plano_id, status, origem, current_period_end, cancelada_em, created_at", { count: "exact" })
    .eq("tenant_id", ctx.tenantId).order("created_at", { ascending: false }).order("id")
    .range(pg.offset, pg.offset + pg.porPagina - 1);
  if (status !== "todas") busca = busca.in("status", STATUS_ASSINATURA[status]);
  const { data, count, error } = await busca;
  if (error) throw error;
  const alunoIds = [...new Set(data.map((a: any) => a.aluno_id))];
  const planoIds = [...new Set(data.map((a: any) => a.plano_id).filter(Boolean))];
  const [perfis, planosLidos] = await Promise.all([
    alunoIds.length ? ctx.admin.from("perfis").select("id, nome_completo, email").in("id", alunoIds) : Promise.resolve({ data: [] as any[] }),
    planoIds.length ? ctx.admin.from("planos").select("id, nome, intervalo, preco_centavos").in("id", planoIds) : Promise.resolve({ data: [] as any[] }),
  ]);
  const pessoa = new Map((perfis.data ?? []).map((p: any) => [p.id, p]));
  const plano = new Map((planosLidos.data ?? []).map((p: any) => [p.id, p]));
  return json({
    total: count ?? 0, pagina: pg.pagina, por_pagina: pg.porPagina,
    assinaturas: data.map((a: any) => ({
      ...assinaturaPublica(a, plano.get(a.plano_id)),
      aluno: { id: a.aluno_id, nome: pessoa.get(a.aluno_id)?.nome_completo ?? null, email: pessoa.get(a.aluno_id)?.email ?? null },
    })),
  });
}

async function carregarAssinatura(ctx: Ctx) {
  const { data } = await ctx.admin.from("assinaturas")
    .select("id, aluno_id, status, origem, current_period_end, cancelada_em, stripe_subscription_id, asaas_subscription_id")
    .eq("id", ctx.rota.id!).eq("tenant_id", ctx.tenantId).maybeSingle();
  if (!data) throw new ErroApi(404, "nao_encontrado", "Assinatura não encontrada.");
  if (data.asaas_subscription_id && !data.stripe_subscription_id) {
    throw new ErroApi(409, "nao_suportado", "Esta assinatura é cobrada por outro meio de pagamento e não pode ser alterada pela API.");
  }
  return data;
}

async function assinaturaCancelar(ctx: Ctx) {
  exigirConfirmacao("cancelar_assinatura", ctx.corpo);
  const b = validar(z.object({
    confirmacao: z.string(), quando: z.enum(["fim_do_periodo", "agora"]).optional(), motivo: z.string().trim().max(300).optional(),
  }).strict(), ctx.corpo);
  const a = await carregarAssinatura(ctx);
  if (a.status === "canceled") throw new ErroApi(409, "ja_cancelada", "Esta assinatura já está cancelada.");
  // No cartão, o padrão é encerrar no fim do período já pago; sem cartão, o cancelamento é imediato.
  const agendar = !!a.stripe_subscription_id && (b.quando ?? "fim_do_periodo") === "fim_do_periodo";

  const resposta = await comAuditoria(ctx, {
    acao: "assinatura.cancelada", alvo_tipo: "assinatura", alvo_id: a.id, destrutiva: true,
    antes: { status: a.status, vencimento: a.current_period_end, aluno_id: a.aluno_id },
    depois: { status: agendar ? "cancelamento_agendado" : "canceled", motivo: b.motivo ?? null },
  }, async () => {
    if (agendar) {
      await stripe("POST", `subscriptions/${a.stripe_subscription_id}`, { cancel_at_period_end: "true" });
      return { resposta: { id: a.id, status: a.status, cancelamento: "agendado", acesso_ate: a.current_period_end } };
    }
    if (a.stripe_subscription_id) await stripe("DELETE", `subscriptions/${a.stripe_subscription_id}`);
    const agora = new Date().toISOString();
    const { error } = await ctx.admin.from("assinaturas").update({ status: "canceled", cancelada_em: agora }).eq("id", a.id);
    if (error) throw error;
    return { resposta: { id: a.id, status: "canceled", cancelamento: "imediato", cancelada_em: agora } };
  });
  return json(resposta);
}

async function assinaturaEstender(ctx: Ctx) {
  const b = validar(z.object({ dias: z.number().int().min(1).max(365), motivo: z.string().trim().max(300).optional() }).strict(), ctx.corpo);
  const a = await carregarAssinatura(ctx);
  if (!["active", "trialing"].includes(a.status)) throw new ErroApi(409, "assinatura_inativa", "Só assinaturas ativas podem receber dias de cortesia.");
  const semFim = !a.current_period_end || new Date(a.current_period_end).getTime() > Date.now() + 50 * 365 * 86400_000;
  if (semFim) throw new ErroApi(409, "sem_vencimento", "Esta assinatura é gratuita e não tem data de vencimento; não há o que estender.");
  const novo = novoVencimento(a.current_period_end, b.dias);

  const resposta = await comAuditoria(ctx, {
    acao: "assinatura.estendida", alvo_tipo: "assinatura", alvo_id: a.id,
    antes: { vencimento: a.current_period_end }, depois: { vencimento: novo, dias: b.dias, motivo: b.motivo ?? null },
  }, async () => {
    if (a.stripe_subscription_id) {
      // Adia a próxima cobrança do cartão, sem cobrar diferença.
      await stripe("POST", `subscriptions/${a.stripe_subscription_id}`, {
        trial_end: String(Math.floor(new Date(novo).getTime() / 1000)), proration_behavior: "none",
      });
    }
    const { error } = await ctx.admin.from("assinaturas").update({ current_period_end: novo }).eq("id", a.id);
    if (error) throw error;
    return { resposta: { id: a.id, status: a.status, vencimento_anterior: a.current_period_end, vencimento: novo, dias_adicionados: b.dias } };
  });
  return json(resposta);
}

// ---------- Avisos no app ----------
async function notificacaoEnviar(ctx: Ctx) {
  const b = validar(z.object({
    titulo: z.string().trim().min(2).max(80),
    mensagem: z.string().trim().min(2).max(500),
    usuario_id: z.string().uuid().optional(),
    todos: z.literal(true).optional(),
  }).strict(), ctx.corpo);
  if (!!b.usuario_id === !!b.todos) throw new ErroApi(400, "destino_invalido", 'Informe "usuario_id" (um aluno) ou "todos": true, nunca os dois.');
  if (b.usuario_id) exigirAluno(await carregarUsuario(ctx, b.usuario_id));

  const resposta = await comAuditoria(ctx, {
    acao: "aviso.enviado", alvo_tipo: b.usuario_id ? "usuario" : "todos_os_alunos", alvo_id: b.usuario_id ?? null,
    depois: { titulo: b.titulo, mensagem: b.mensagem },
  }, async () => {
    const { data, error } = await ctx.admin.rpc("api_enviar_aviso", {
      p_tenant: ctx.tenantId, p_usuario: b.usuario_id ?? null, p_titulo: b.titulo, p_mensagem: b.mensagem,
    });
    if (error) throw error;
    return { resposta: { para: b.usuario_id ? "um_aluno" : "todos_os_alunos", ...(data as object) }, depois: { titulo: b.titulo, mensagem: b.mensagem, ...(data as object) } };
  });
  return json(resposta);
}

async function auditoria(ctx: Ctx) {
  const pg = paginacao(ctx);
  const { data, count, error } = await ctx.admin.from("api_auditoria")
    .select("id, acao, alvo_tipo, alvo_id, autor_nome, antes, depois, destrutiva, resultado, created_at", { count: "exact" })
    .eq("tenant_id", ctx.tenantId).order("created_at", { ascending: false }).range(pg.offset, pg.offset + pg.porPagina - 1);
  if (error) throw error;
  return json({ total: count ?? 0, pagina: pg.pagina, por_pagina: pg.porPagina, registros: data });
}

const GESTAO: Record<string, (ctx: Ctx) => Promise<Response>> = {
  planos, plano_criar: planoCriar, plano_editar: planoEditar,
  usuarios, usuario_detalhe: usuarioDetalhe, usuario_editar: usuarioEditar,
  usuario_desativar: (c) => usuarioAcesso(c, false), usuario_reativar: (c) => usuarioAcesso(c, true),
  usuario_excluir: usuarioExcluir,
  assinaturas_lista: assinaturasLista, assinatura_cancelar: assinaturaCancelar, assinatura_estender: assinaturaEstender,
  notificacao_enviar: notificacaoEnviar, auditoria,
};

export const rotaDeGestao = (nome: string) => GESTAO[nome] ?? null;
