// Fila de avisos da API externa. Só o banco chama (com a chave de serviço),
// logo depois de registrar o evento. Responde na hora e envia em segundo plano.
import { createClient } from "npm:@supabase/supabase-js@2.105.1";
import { z } from "npm:zod@3.23.8";
import { enviarEntrega } from "../_shared/api-webhook-envio.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const isServiceRole = (token: string, serviceKey: string) => {
  if (!token) return false;
  if (serviceKey && token === serviceKey) return true;
  try {
    const part = token.split(".")[1];
    if (!part) return false;
    const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return claims?.role === "service_role"; // assinatura validada na borda (verify_jwt)
  } catch {
    return false;
  }
};

const Body = z.object({ entrega_ids: z.array(z.string().uuid()).min(1).max(50) });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "metodo_nao_permitido" }, 405);
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!isServiceRole(token, serviceKey)) return json({ erro: "nao_autorizado" }, 401);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ erro: parsed.error.flatten().fieldErrors }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  const trabalho = (async () => {
    for (const id of parsed.data.entrega_ids) {
      try { await enviarEntrega(admin, id); } catch (e) { console.error("[api-webhooks] entrega", id, e); }
    }
  })();
  // @ts-ignore EdgeRuntime existe no ambiente das funções
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(trabalho); else await trabalho;
  return json({ aceito: parsed.data.entrega_ids.length }, 202);
});
