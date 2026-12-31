// Gestão da API externa pelo painel: chaves, avisos automáticos e fila de revisão.
// Só o administrador da plataforma usa (JWT conferido aqui + has_role no banco com o
// cliente do próprio usuário). A chave de serviço só é usada depois dessa conferência.
import { createClient } from "npm:@supabase/supabase-js@2.105.1";
import { corsHeaders } from "npm:@supabase/supabase-js@2.105.1/cors";
import { z } from "npm:zod@3.23.8";
import {
  ESCOPOS, EVENTOS_WEBHOOK, LIMITE_POR_MINUTO, gerarChave, hashChave, prefixoVisivel, validarUrlWebhook,
} from "../_shared/api-externa.ts";
import { enviarEntrega } from "../_shared/api-webhook-envio.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const uuid = z.string().uuid();
const Body = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("estado"), tenant_id: uuid }),
  z.object({
    acao: z.literal("criar_chave"), tenant_id: uuid,
    nome: z.string().trim().min(2).max(60),
    escopos: z.array(z.enum(ESCOPOS)).min(1).max(ESCOPOS.length),
  }),
  z.object({ acao: z.literal("alterar_escopos"), id: uuid, escopos: z.array(z.enum(ESCOPOS)).min(1).max(ESCOPOS.length) }),
  z.object({ acao: z.literal("revogar_chave"), id: uuid }),
  z.object({
    acao: z.literal("criar_webhook"), tenant_id: uuid,
    nome: z.string().trim().min(2).max(60),
    url: z.string().trim().max(500),
    eventos: z.array(z.enum(EVENTOS_WEBHOOK)).min(1),
    todos_coaches: z.boolean().optional(),
  }),
  z.object({ acao: z.literal("alternar_webhook"), id: uuid, ativo: z.boolean() }),
  z.object({ acao: z.literal("remover_webhook"), id: uuid }),
  z.object({ acao: z.literal("testar_webhook"), id: uuid }),
  z.object({
    acao: z.literal("salvar_revisao"), tenant_id: uuid,
    ativa: z.boolean(), horas_aviso: z.number().int().min(1).max(720),
  }),
]);

const primeiroNome = (n?: string | null) => (n ?? "").trim().split(/\s+/)[0] || "Aluno";

function novoSegredo() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return "whsec_" + btoa(String.fromCharCode(...bytes));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Faça login para continuar." }, 401);

    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: { user } } = await caller.auth.getUser(token);
    if (!user) return json({ error: "Sessão inválida. Entre de novo." }, 401);

    const { data: ehAdmin, error: roleErr } = await caller.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (roleErr || ehAdmin !== true) return json({ error: "Só o administrador da plataforma acessa esta área." }, 403);

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Dados inválidos.", campos: parsed.error.flatten().fieldErrors }, 400);
    const b = parsed.data;

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    if ("tenant_id" in b) {
      const { data: t } = await admin.from("tenants").select("id").eq("id", b.tenant_id).maybeSingle();
      if (!t) return json({ error: "Perfil de coach não encontrado." }, 404);
    }

    if (b.acao === "estado") {
      const [chaves, webhooks, config, fila, acoes] = await Promise.all([
        admin.from("api_chaves").select("id, nome, prefixo, escopos, created_at, ultimo_uso_em, revogada_em")
          .eq("tenant_id", b.tenant_id).order("created_at", { ascending: false }),
        admin.from("api_webhooks").select("id, nome, url, eventos, ativo, tenant_id, created_at")
          .or(`tenant_id.eq.${b.tenant_id},tenant_id.is.null`).order("created_at", { ascending: false }),
        admin.from("revisao_config").select("ativa, horas_aviso").eq("tenant_id", b.tenant_id).maybeSingle(),
        admin.from("planos_revisao")
          .select("id, tipo, status, aluno_id, created_at, revisado_por, revisado_em, observacoes_revisor, avisado_atraso_em")
          .eq("tenant_id", b.tenant_id).neq("status", "substituido")
          .order("created_at", { ascending: false }).limit(30),
        admin.from("api_auditoria")
          .select("id, acao, alvo_tipo, alvo_id, autor_nome, antes, depois, destrutiva, resultado, created_at")
          .eq("tenant_id", b.tenant_id).order("created_at", { ascending: false }).limit(50),
      ]);
      const hookIds = (webhooks.data ?? []).map((w: any) => w.id);
      const filaIds = (fila.data ?? []).map((f: any) => f.id);
      const alunoIds = [...new Set((fila.data ?? []).map((f: any) => f.aluno_id))];
      const [entregas, auditoria, perfis] = await Promise.all([
        hookIds.length
          ? admin.from("api_webhook_entregas").select("id, webhook_id, evento, status, tentativas, http_status, erro, created_at")
              .in("webhook_id", hookIds).order("created_at", { ascending: false }).limit(20)
          : Promise.resolve({ data: [] as any[] }),
        filaIds.length
          ? admin.from("planos_revisao_auditoria").select("revisao_id, acao, autor_tipo, autor_nome, detalhes, created_at")
              .in("revisao_id", filaIds).order("created_at", { ascending: false }).limit(200)
          : Promise.resolve({ data: [] as any[] }),
        alunoIds.length
          ? admin.from("perfis").select("id, nome_completo").in("id", alunoIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      const nomes = new Map((perfis.data ?? []).map((p: any) => [p.id, primeiroNome(p.nome_completo)]));
      return json({
        base_url: `${url}/functions/v1/api/v1`,
        limite_por_minuto: LIMITE_POR_MINUTO,
        chaves: chaves.data ?? [],
        acoes: acoes.data ?? [],
        webhooks: (webhooks.data ?? []).map((w: any) => ({ ...w, todos_coaches: w.tenant_id === null })),
        entregas: entregas.data ?? [],
        revisao: config.data ?? { ativa: false, horas_aviso: 24 },
        fila: (fila.data ?? []).map((f: any) => ({
          ...f, aluno: nomes.get(f.aluno_id) ?? "Aluno",
          auditoria: (auditoria.data ?? []).filter((a: any) => a.revisao_id === f.id),
        })),
      });
    }

    if (b.acao === "criar_chave") {
      const chave = gerarChave();
      const { data, error } = await admin.from("api_chaves").insert({
        nome: b.nome, prefixo: prefixoVisivel(chave), hash_chave: await hashChave(chave),
        criada_por: user.id, tenant_id: b.tenant_id, escopos: [...new Set(b.escopos)],
      }).select("id").single();
      if (error) throw error;
      // A chave completa só aparece nesta resposta; depois disso não há como recuperá-la.
      return json({ id: data.id, chave });
    }

    if (b.acao === "alterar_escopos") {
      const { data, error } = await admin.from("api_chaves").update({ escopos: [...new Set(b.escopos)] })
        .eq("id", b.id).is("revogada_em", null).select("id").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Chave não encontrada ou já revogada." }, 404);
      return json({ ok: true });
    }

    if (b.acao === "revogar_chave") {
      const { error } = await admin.from("api_chaves").update({ revogada_em: new Date().toISOString() })
        .eq("id", b.id).is("revogada_em", null);
      if (error) throw error;
      return json({ ok: true });
    }

    if (b.acao === "criar_webhook") {
      const problema = validarUrlWebhook(b.url);
      if (problema) return json({ error: problema }, 400);
      const segredo = novoSegredo();
      const { data, error } = await admin.from("api_webhooks").insert({
        nome: b.nome, url: b.url, eventos: [...new Set(b.eventos)], segredo,
        criado_por: user.id, tenant_id: b.todos_coaches ? null : b.tenant_id,
      }).select("id").single();
      if (error) throw error;
      return json({ id: data.id, segredo });
    }

    if (b.acao === "alternar_webhook") {
      const { error } = await admin.from("api_webhooks").update({ ativo: b.ativo }).eq("id", b.id);
      if (error) throw error;
      return json({ ok: true });
    }

    if (b.acao === "remover_webhook") {
      const { error } = await admin.from("api_webhooks").delete().eq("id", b.id);
      if (error) throw error;
      return json({ ok: true });
    }

    if (b.acao === "testar_webhook") {
      const { data: entrega, error } = await admin.from("api_webhook_entregas").insert({
        webhook_id: b.id, evento: "teste",
        payload: { evento: "teste", ocorrido_em: new Date().toISOString(), dados: { mensagem: "Aviso de teste do Alpha Coach" } },
      }).select("id").single();
      if (error) throw error;
      return json(await enviarEntrega(admin, entrega.id));
    }

    if (b.acao === "salvar_revisao") {
      const { error } = await admin.from("revisao_config").upsert({
        tenant_id: b.tenant_id, ativa: b.ativa, horas_aviso: b.horas_aviso, updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error("[api-admin] erro", e);
    return json({ error: "Erro interno. Tente novamente." }, 500);
  }
});
