// Callback público da Meta (Instagram Login). Protegido pela assinatura do signed_request.
import { handleMetaCallback } from "../_shared/instagram-meta-callbacks.ts";

Deno.serve((req) => handleMetaCallback(req, "data_deletion"));
