// Regras puras da API externa (Muse). Sem dependências de Deno: o app importa
// este arquivo nos testes e na tela de documentação, então nada aqui pode divergir.

export const PREFIXO_CHAVE = "ac_live_";
export const ESCOPOS = ["leitura", "revisao"] as const;
export type Escopo = (typeof ESCOPOS)[number];

export const EVENTOS_WEBHOOK = [
  "cadastro.novo",
  "assinatura.nova",
  "assinatura.cancelada",
  "plano.aguardando_revisao",
  "plano.revisao_atrasada",
] as const;
export type EventoWebhook = (typeof EVENTOS_WEBHOOK)[number];

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Chave nova: prefixo + 40 caracteres aleatórios. Só é mostrada uma vez. */
export function gerarChave(): string {
  const bytes = new Uint8Array(40);
  crypto.getRandomValues(bytes);
  let s = "";
  // 248 = maior múltiplo de 62 abaixo de 256: descarta o resto para não enviesar
  for (let i = 0; s.length < 40; i++) {
    if (i >= bytes.length) { crypto.getRandomValues(bytes); i = 0; }
    if (bytes[i] < 248) s += ALFABETO[bytes[i] % 62];
  }
  return PREFIXO_CHAVE + s;
}

/** O banco guarda só este código embaralhado, nunca a chave. */
export async function hashChave(chave: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chave));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const prefixoVisivel = (chave: string) => chave.slice(0, PREFIXO_CHAVE.length + 6);

export function extrairChave(headers: { get(name: string): string | null }): string | null {
  const auth = headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim();
  const chave = bearer || headers.get("x-api-key")?.trim() || "";
  return chave.startsWith(PREFIXO_CHAVE) && chave.length === PREFIXO_CHAVE.length + 40 ? chave : null;
}

export type Rota =
  | { nome: "indice" | "resumo" | "usuarios" | "cadastros" | "atividade" | "assinaturas" | "planos_gerados" | "revisoes"; escopo: Escopo }
  | { nome: "revisao_detalhe" | "revisao_aprovar" | "revisao_ajustes"; escopo: Escopo; id: string }
  | { nome: "revisao_item_editar" | "revisao_item_remover"; escopo: Escopo; id: string; itemId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ehUuid = (s: string) => UUID.test(s);

/**
 * Decide a rota e o que a chave precisa poder fazer.
 * Contagens pedem "leitura"; tudo da fila de revisão (inclusive ler, porque traz
 * dados de saúde do aluno) pede "revisao". `caminho` já vem sem o prefixo /v1.
 */
export function resolverRota(metodo: string, caminho: string): Rota | null {
  const p = caminho.replace(/\/+$/, "").split("/").filter(Boolean);
  const m = metodo.toUpperCase();
  if (m === "GET") {
    if (p.length === 0) return { nome: "indice", escopo: "leitura" };
    if (p.length === 1) {
      const simples: Record<string, Rota["nome"]> = {
        resumo: "resumo", usuarios: "usuarios", cadastros: "cadastros",
        assinaturas: "assinaturas", "planos-gerados": "planos_gerados",
      };
      if (simples[p[0]]) return { nome: simples[p[0]] as "resumo", escopo: "leitura" };
      if (p[0] === "revisoes") return { nome: "revisoes", escopo: "revisao" };
    }
    if (p.length === 2 && p[0] === "alunos" && p[1] === "atividade") return { nome: "atividade", escopo: "leitura" };
    if (p.length === 2 && p[0] === "revisoes" && ehUuid(p[1])) return { nome: "revisao_detalhe", escopo: "revisao", id: p[1] };
    return null;
  }
  if (p[0] !== "revisoes" || !p[1] || !ehUuid(p[1])) return null;
  if (m === "POST" && p.length === 3 && p[2] === "aprovar") return { nome: "revisao_aprovar", escopo: "revisao", id: p[1] };
  if (m === "POST" && p.length === 3 && p[2] === "solicitar-ajustes") return { nome: "revisao_ajustes", escopo: "revisao", id: p[1] };
  if (p.length === 4 && p[2] === "itens" && ehUuid(p[3])) {
    if (m === "PATCH") return { nome: "revisao_item_editar", escopo: "revisao", id: p[1], itemId: p[3] };
    if (m === "DELETE") return { nome: "revisao_item_remover", escopo: "revisao", id: p[1], itemId: p[3] };
  }
  return null;
}

export const chavePode = (escopos: readonly string[] | null | undefined, necessario: Escopo) =>
  Array.isArray(escopos) && escopos.includes(necessario);

/** Um plano só pode ser aprovado, devolvido ou editado enquanto está na fila. */
export const STATUS_NA_FILA = ["aguardando_revisao", "ajustes_solicitados"] as const;
export const planoNaFila = (status: string) => (STATUS_NA_FILA as readonly string[]).includes(status);

export const CAMPOS_EDITAVEIS = {
  treino: ["exercicio", "series", "repeticoes", "cadencia", "observacao", "detalhes_execucao", "tempo_descanso_segundos", "tecnica_avancada"],
  dieta: ["nome", "horario", "descricao_ia"],
} as const;

/** Mantém só os campos que o revisor pode mexer; o resto é ignorado. */
export function filtrarCampos(tipo: "treino" | "dieta", corpo: unknown): Record<string, unknown> {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return {};
  const permitidos = CAMPOS_EDITAVEIS[tipo] as readonly string[];
  return Object.fromEntries(Object.entries(corpo as Record<string, unknown>).filter(([k]) => permitidos.includes(k)));
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const diaUtc = (d: string) => new Date(`${d}T00:00:00Z`).getTime();
const somaDias = (d: string, n: number) => new Date(diaUtc(d) + n * 86400_000).toISOString().slice(0, 10);

/** Hoje no horário de Brasília (UTC-3, sem horário de verão). */
export const hojeBrasilia = (agora = new Date()) => new Date(agora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);

export const MAX_DIAS_PERIODO = 366;

export type Periodo = { inicio: string; fim: string; inicioTs: string; fimTs: string };

/**
 * Período pedido em datas de Brasília, com `fim` incluído.
 * Sem datas: últimos 30 dias até hoje. Devolve também os instantes exatos
 * (meia-noite de Brasília) que o banco usa para filtrar.
 */
export function parsePeriodo(inicio?: string | null, fim?: string | null, agora = new Date()): Periodo | { erro: string } {
  const hoje = hojeBrasilia(agora);
  const f = fim || hoje;
  const i = inicio || somaDias(f, -29);
  for (const d of [i, f]) {
    if (!DATA.test(d) || Number.isNaN(diaUtc(d)) || new Date(diaUtc(d)).toISOString().slice(0, 10) !== d) {
      return { erro: "Use datas no formato AAAA-MM-DD." };
    }
  }
  if (diaUtc(f) < diaUtc(i)) return { erro: "A data final não pode ser anterior à inicial." };
  const dias = (diaUtc(f) - diaUtc(i)) / 86400_000 + 1;
  if (dias > MAX_DIAS_PERIODO) return { erro: `O período máximo é de ${MAX_DIAS_PERIODO} dias.` };
  return { inicio: i, fim: f, inicioTs: `${i}T00:00:00-03:00`, fimTs: `${somaDias(f, 1)}T00:00:00-03:00` };
}

/** Só endereços https públicos recebem avisos (nada de rede interna). */
export function validarUrlWebhook(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return "Endereço inválido."; }
  if (u.protocol !== "https:") return "O endereço precisa começar com https://";
  if (u.username || u.password) return "O endereço não pode conter usuário e senha.";
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return "Endereço interno não é aceito.";
  if (/^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return "Use um nome de site, não um número de IP.";
  if (!h.includes(".")) return "Endereço inválido.";
  return null;
}

export function idadeEmAnos(nascimento: string | null | undefined, agora = new Date()): number | null {
  if (!nascimento || !DATA.test(nascimento.slice(0, 10))) return null;
  const [a, m, d] = nascimento.slice(0, 10).split("-").map(Number);
  const [ha, hm, hd] = hojeBrasilia(agora).split("-").map(Number);
  let idade = ha - a;
  if (hm < m || (hm === m && hd < d)) idade--;
  return idade >= 0 && idade < 130 ? idade : null;
}
