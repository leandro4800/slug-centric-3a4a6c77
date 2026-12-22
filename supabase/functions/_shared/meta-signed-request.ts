// Validação do signed_request que a Meta envia nos callbacks de desautorização e exclusão.
const encoder = new TextEncoder();

const fromBase64Url = (value: string) => {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") +
    "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};

/** Mesma precedência de segredo usada no OAuth (resolveInstagramAppCredentials). */
export function instagramAppSecret(): string | null {
  return Deno.env.get("INSTAGRAM_APP_SECRET")?.trim() ||
    Deno.env.get("META_APP_SECRET")?.trim() || null;
}

/** Retorna o user_id (como texto) ou null se o signed_request for inválido. */
export async function verifySignedRequest(signed: string, secret: string): Promise<string | null> {
  const parts = signed.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [sig, payload] = parts;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    // crypto.subtle.verify compara o HMAC em tempo constante.
    const ok = await crypto.subtle.verify("HMAC", key, fromBase64Url(sig), encoder.encode(payload));
    if (!ok) return null;

    // IDs do Instagram passam de 2^53: põe aspas antes do JSON.parse para não arredondar.
    const raw = new TextDecoder().decode(fromBase64Url(payload))
      .replace(/("user_id"\s*:\s*)(\d+)/, '$1"$2"');
    const data = JSON.parse(raw);
    if (data.algorithm && String(data.algorithm).toUpperCase() !== "HMAC-SHA256") return null;
    return typeof data.user_id === "string" && /^\d+$/.test(data.user_id) ? data.user_id : null;
  } catch {
    return null;
  }
}
