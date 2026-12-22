// Lógica comum dos callbacks instagram-deauthorize e instagram-data-deletion.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.2";
import { instagramAppSecret, verifySignedRequest } from "./meta-signed-request.ts";

/** Itens de Vlogs que vieram da API do Instagram (sincronização e publicação pelo app). */
const INSTAGRAM_SOURCES = ["instagram_sync", "graph_api"];
const REQUESTS = "instagram_meta_requests";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const log = (event: string, data: Record<string, unknown>) =>
  console.log(JSON.stringify({ event, ...data }));

const check = <T>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

async function connectedTenants(db: SupabaseClient, userId: string): Promise<string[]> {
  const find = async (id: string) =>
    (check(await db.from("tenants_private").select("tenant_id")
      .eq("instagram_business_account_id", id)) ?? []).map((r) => r.tenant_id as string);

  const exact = await find(userId);
  if (exact.length) return exact;
  // O callback do OAuth converte user_id numérico para texto e pode ter gravado o valor arredondado.
  const rounded = String(Number(userId));
  return rounded === userId ? [] : await find(rounded);
}

/** Mesmos campos que o botão DESCONECTAR limpa. */
async function disconnect(db: SupabaseClient, tenantIds: string[]) {
  if (!tenantIds.length) return;
  check(await db.from("tenants_private").update({
    instagram_access_token: null,
    instagram_business_account_id: null,
    instagram_token_expires_at: null,
    instagram_auth_flow: null,
  }).in("tenant_id", tenantIds));
}

async function deauthorize(db: SupabaseClient, userId: string): Promise<Response> {
  const tenantIds = await connectedTenants(db, userId);
  if (tenantIds.length) {
    // Grava o vínculo ANTES de limpar, para uma exclusão posterior achar o tenant.
    check(await db.from(REQUESTS).insert({
      kind: "deauthorize",
      ig_user_id: userId,
      tenant_ids: tenantIds,
      status: "completed",
    }));
    await disconnect(db, tenantIds);
  }
  log("instagram_deauthorize", {
    user_id: userId,
    result: tenantIds.length ? "disconnected" : "not_found",
    tenants: tenantIds.length,
  });
  return json(200, { ok: true });
}

async function deleteData(db: SupabaseClient, userId: string): Promise<Response> {
  const connected = await connectedTenants(db, userId);
  const history = check(await db.from(REQUESTS).select("tenant_ids").eq("ig_user_id", userId)) ?? [];
  const tenantIds = [...new Set([...connected, ...history.flatMap((r) => r.tenant_ids as string[])])];

  const code = crypto.randomUUID().replaceAll("-", "");
  check(await db.from(REQUESTS).insert({
    kind: "data_deletion",
    confirmation_code: code,
    ig_user_id: userId,
    tenant_ids: tenantIds,
    status: "received",
  }));

  let removed = 0;
  if (tenantIds.length) {
    // Itens primeiro: se falhar, a conexão continua lá e a nova tentativa acha o tenant.
    removed = (check(await db.from("vlog_posts").delete()
      .in("tenant_id", tenantIds).in("source", INSTAGRAM_SOURCES).select("id")) ?? []).length;
    await disconnect(db, connected);
  }

  const status = tenantIds.length ? "completed" : "not_found";
  check(await db.from(REQUESTS).update({ status }).eq("confirmation_code", code));
  log("instagram_data_deletion", {
    user_id: userId,
    result: status,
    tenants: tenantIds.length,
    vlogs_removed: removed,
    confirmation_code: code,
  });

  const base = (Deno.env.get("APP_BASE_URL") || "https://alpha-coach.app").trim().replace(/\/+$/, "");
  return json(200, { url: `${base}/?codigo_exclusao=${code}`, confirmation_code: code });
}

export async function handleMetaCallback(
  req: Request,
  kind: "deauthorize" | "data_deletion",
): Promise<Response> {
  const event = `instagram_${kind}`;
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const secret = instagramAppSecret();
  if (!secret) {
    log(event, { result: "missing_app_secret" });
    return json(500, { error: "not configured" });
  }

  let signed = "";
  try {
    signed = String((await req.formData()).get("signed_request") ?? "");
  } catch { /* corpo que não é formulário cai no 400 abaixo */ }

  const userId = signed ? await verifySignedRequest(signed, secret) : null;
  if (!userId) {
    log(event, { result: "invalid_signed_request" });
    return json(400, { error: "invalid signed_request" });
  }

  try {
    const db = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    return kind === "deauthorize" ? await deauthorize(db, userId) : await deleteData(db, userId);
  } catch (err) {
    log(event, { user_id: userId, result: "error", message: err instanceof Error ? err.message : "unknown" });
    return json(500, { error: "internal error" });
  }
}
