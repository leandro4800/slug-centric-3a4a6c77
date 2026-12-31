// Envio assinado dos avisos (Standard Webhooks). Usado pela fila e pelo teste do painel.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.105.1";
import { Webhook } from "npm:standardwebhooks@1.0.0";
import { validarUrlWebhook } from "./api-externa.ts";

const ESPERAS_MS = [0, 1500, 4000];

export async function enviarEntrega(admin: SupabaseClient, entregaId: string) {
  const { data: entrega } = await admin
    .from("api_webhook_entregas")
    .select("id, evento, payload, status, tentativas, api_webhooks(url, segredo, ativo)")
    .eq("id", entregaId)
    .maybeSingle();
  const hook = (entrega as any)?.api_webhooks;
  if (!entrega || !hook || entrega.status === "entregue") return { ok: false, erro: "entrega_indisponivel" };

  const corpo = JSON.stringify({ id: entrega.id, ...(entrega.payload as Record<string, unknown>) });
  let tentativas = entrega.tentativas ?? 0;
  let httpStatus: number | null = null;
  let erro: string | null = validarUrlWebhook(hook.url);

  if (!erro) {
    for (const espera of ESPERAS_MS) {
      if (espera) await new Promise((r) => setTimeout(r, espera));
      tentativas++;
      erro = null;
      try {
        const agora = new Date();
        const assinatura = new Webhook(hook.segredo).sign(entrega.id, agora, corpo);
        const resp = await fetch(hook.url, {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(10_000),
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "AlphaCoach-Webhooks/1",
            "webhook-id": entrega.id,
            "webhook-timestamp": String(Math.floor(agora.getTime() / 1000)),
            "webhook-signature": assinatura,
          },
          body: corpo,
        });
        httpStatus = resp.status;
        await resp.body?.cancel();
        if (resp.ok) break;
        erro = `Resposta ${resp.status}`;
      } catch (e) {
        httpStatus = null;
        erro = e instanceof Error ? e.message.slice(0, 300) : "Falha de rede";
      }
    }
  }

  const entregue = !erro;
  await admin.from("api_webhook_entregas").update({
    status: entregue ? "entregue" : "falhou",
    tentativas,
    http_status: httpStatus,
    erro,
    entregue_em: entregue ? new Date().toISOString() : null,
  }).eq("id", entrega.id);
  return { ok: entregue, http_status: httpStatus, erro };
}
