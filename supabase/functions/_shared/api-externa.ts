// Regras puras da API externa (Muse). Sem dependências de Deno: o app importa
// este arquivo nos testes e na tela de documentação, então nada aqui pode divergir.

export const PREFIXO_CHAVE = "ac_live_";
export const ESCOPOS = ["leitura", "revisao", "admin"] as const;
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

export type Rota = { nome: string; escopo: Escopo | null; id?: string; itemId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ehUuid = (s: string) => UUID.test(s);

/**
 * Todas as rotas da API e o que a chave precisa poder fazer em cada uma.
 * "leitura": contagens e listas. "revisao": tudo da fila de planos (inclusive ler,
 * porque traz dados de saúde do aluno). "admin": toda escrita em planos, alunos,
 * assinaturas e avisos, e o detalhe do aluno (que também traz dados de saúde).
 */
export const ROTAS: readonly (readonly [metodo: string, caminho: string, nome: string, escopo: Escopo | null])[] = [
  ["GET", "", "indice", null],
  ["GET", "resumo", "resumo", "leitura"],
  ["GET", "metricas", "metricas", "leitura"],
  ["GET", "cadastros", "cadastros", "leitura"],
  ["GET", "alunos/atividade", "atividade", "leitura"],
  ["GET", "assinaturas", "assinaturas", "leitura"],
  ["GET", "planos-gerados", "planos_gerados", "leitura"],
  ["GET", "planos", "planos", "leitura"],
  ["POST", "planos", "plano_criar", "admin"],
  ["PATCH", "planos/:id", "plano_editar", "admin"],
  ["GET", "usuarios", "usuarios", "leitura"],
  ["GET", "usuarios/:id", "usuario_detalhe", "admin"],
  ["PATCH", "usuarios/:id", "usuario_editar", "admin"],
  ["POST", "usuarios/:id/desativar", "usuario_desativar", "admin"],
  ["POST", "usuarios/:id/reativar", "usuario_reativar", "admin"],
  ["DELETE", "usuarios/:id", "usuario_excluir", "admin"],
  ["GET", "assinaturas/lista", "assinaturas_lista", "leitura"],
  ["POST", "assinaturas/:id/cancelar", "assinatura_cancelar", "admin"],
  ["POST", "assinaturas/:id/estender", "assinatura_estender", "admin"],
  ["GET", "revisoes", "revisoes", "revisao"],
  ["GET", "revisoes/:id", "revisao_detalhe", "revisao"],
  ["PATCH", "revisoes/:id", "revisao_editar", "revisao"],
  ["POST", "revisoes/:id/aprovar", "revisao_aprovar", "revisao"],
  ["POST", "revisoes/:id/solicitar-ajustes", "revisao_ajustes", "revisao"],
  ["PATCH", "revisoes/:id/itens/:itemId", "revisao_item_editar", "revisao"],
  ["DELETE", "revisoes/:id/itens/:itemId", "revisao_item_remover", "revisao"],
  ["POST", "notificacoes", "notificacao_enviar", "admin"],
  ["GET", "auditoria", "auditoria", "admin"],
];

/** Decide a rota. `caminho` já vem sem o prefixo /v1; ids precisam ser UUID. */
export function resolverRota(metodo: string, caminho: string): Rota | null {
  const p = caminho.replace(/\/+$/, "").split("/").filter(Boolean);
  const m = metodo.toUpperCase();
  for (const [met, molde, nome, escopo] of ROTAS) {
    if (met !== m) continue;
    const partes = molde.split("/").filter(Boolean);
    if (partes.length !== p.length) continue;
    const rota: Rota = { nome, escopo };
    const bate = partes.every((parte, i) => {
      if (!parte.startsWith(":")) return parte === p[i];
      if (!ehUuid(p[i])) return false;
      rota[parte.slice(1) as "id" | "itemId"] = p[i];
      return true;
    });
    if (bate) return rota;
  }
  return null;
}

/** Sem permissão exigida (só o índice), qualquer chave válida passa. */
export const chavePode = (escopos: readonly string[] | null | undefined, necessario: Escopo | null) =>
  Array.isArray(escopos) && (necessario === null || escopos.includes(necessario));

/**
 * Ações destrutivas só rodam com a palavra de confirmação no corpo:
 * { "confirmacao": "EXCLUIR" }. Sem ela nada é alterado.
 */
export const CONFIRMACOES = {
  excluir_usuario: "EXCLUIR",
  cancelar_assinatura: "CANCELAR",
  alterar_preco: "ALTERAR PRECO",
} as const;
export type AcaoDestrutiva = keyof typeof CONFIRMACOES;
export const confirmacaoValida = (acao: AcaoDestrutiva, corpo: unknown) =>
  !!corpo && typeof corpo === "object" && (corpo as Record<string, unknown>).confirmacao === CONFIRMACOES[acao];

/** Mudar preço ou período de cobrança de um plano é a parte que exige confirmação. */
export const mudaCobranca = (
  atual: { preco_centavos: number; intervalo: string },
  novo: { preco_centavos?: number; periodo?: string },
) =>
  (novo.preco_centavos !== undefined && novo.preco_centavos !== atual.preco_centavos) ||
  (novo.periodo !== undefined && novo.periodo !== atual.intervalo);

export const PERIODOS_PLANO = ["mensal", "trimestral", "semestral", "anual"] as const;
/** Cobrança no cartão: mesma regra do cadastro de planos do painel (taxa de 2,99% repassada ao aluno). */
export const TAXA_ALUNO_PCT = 2.99;
export const valorCobradoNoCartao = (precoCentavos: number) => Math.round(precoCentavos * (1 + TAXA_ALUNO_PCT / 100));
export const INTERVALO_COBRANCA: Record<string, { interval: "month" | "year"; interval_count: number }> = {
  mensal: { interval: "month", interval_count: 1 },
  trimestral: { interval: "month", interval_count: 3 },
  semestral: { interval: "month", interval_count: 6 },
  anual: { interval: "year", interval_count: 1 },
};

/** Benefícios ficam guardados como texto do plano, um por linha. */
export const beneficiosDoTexto = (descricao: string | null | undefined): string[] =>
  (descricao ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
export const textoDosBeneficios = (beneficios: readonly string[]) =>
  beneficios.map((b) => b.trim()).filter(Boolean).join("\n");

/** Mesmos valores do seletor de objetivo do app (src/lib/training-goals.ts). */
export const OBJETIVOS_TREINO = ["hipertrofia", "cutting", "manutencao", "forca"] as const;

export const MAX_POR_PAGINA = 100;
export function parsePaginacao(pagina?: string | null, porPagina?: string | null) {
  const pg = pagina ? Number(pagina) : 1;
  const pp = porPagina ? Number(porPagina) : 50;
  if (!Number.isInteger(pg) || pg < 1 || pg > 10000) return { erro: "Use pagina a partir de 1." };
  if (!Number.isInteger(pp) || pp < 1 || pp > MAX_POR_PAGINA) return { erro: `Use por_pagina entre 1 e ${MAX_POR_PAGINA}.` };
  return { pagina: pg, porPagina: pp, offset: (pg - 1) * pp };
}

/**
 * Churn do período: cancelamentos ÷ assinaturas ativas no início.
 * A base do início é reconstruída a partir das ativas de hoje (ativas − entradas + saídas).
 */
export function churnPct(ativasHoje: number, entradas: number, saidas: number): number | null {
  const base = ativasHoje - entradas + saidas;
  if (base <= 0) return null;
  return Math.round((saidas / base) * 1000) / 10;
}

/** Nova data de vencimento ao estender: conta a partir do vencimento atual, ou de agora se já passou. */
export function novoVencimento(atual: string | null | undefined, dias: number, agora = new Date()): string {
  const base = atual && new Date(atual).getTime() > agora.getTime() ? new Date(atual) : agora;
  return new Date(base.getTime() + dias * 86400_000).toISOString();
}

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

/** Limite de chamadas por chave, por minuto. Passou disso, a API responde 429 até o minuto virar. */
export const LIMITE_POR_MINUTO = 60;
