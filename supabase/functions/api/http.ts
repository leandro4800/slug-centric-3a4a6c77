// Respostas da API externa: sempre JSON, erros no formato { erro: { codigo, mensagem } }.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.105.1";
import type { Rota } from "../_shared/api-externa.ts";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-api-key, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
};
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", ...headers } });
export const erro = (status: number, codigo: string, mensagem: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  json({ erro: { codigo, mensagem, ...extra } }, status, headers);

/** Erro de regra de negócio: vira uma resposta JSON clara em vez de erro interno. */
export class ErroApi extends Error {
  constructor(public status: number, public codigo: string, mensagem: string, public extra: Record<string, unknown> = {}) {
    super(mensagem);
  }
}

export type Chave = { id: string; nome: string; tenant_id: string | null; escopos: string[] };
export type Ctx = { admin: SupabaseClient; chave: Chave; tenantId: string; rota: Rota; q: URLSearchParams; corpo: unknown };

export const brl = (centavos: number | null | undefined) =>
  centavos == null ? null : `R$ ${(centavos / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
