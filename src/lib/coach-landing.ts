/**
 * Divide a frase de destaque do site do coach em duas linhas:
 * na primeira pontuação forte, ou no meio quando não há pontuação.
 */
export function splitHeadline(text: string): [string, string] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return ["", ""];
  const sentence = clean.match(/^(.+?[.!?…])\s+(.+)$/);
  if (sentence) return [sentence[1], sentence[2]];
  const words = clean.split(" ");
  if (words.length < 3) return [clean, ""];
  const half = Math.ceil(words.length / 2);
  return [words.slice(0, half).join(" "), words.slice(half).join(" ")];
}

/* ===== Conteúdo editável do site do coach (tenants.landing_config) ===== */

export const LINK_TIPOS = [
  "planos", "codigo", "entrar", "sobre", "app", "como", "duvidas", "metodo", "parceiros",
  "whatsapp", "instagram", "youtube", "externo",
] as const;
export type LinkTipo = (typeof LINK_TIPOS)[number];

export const LINK_TIPO_LABEL: Record<LinkTipo, string> = {
  planos: "Planos / quero ser aluno",
  codigo: "Código de acesso",
  entrar: "Entrar no app (já sou aluno)",
  sobre: "Seção Sobre o coach",
  app: "Seção O app",
  como: "Seção Como funciona",
  duvidas: "Seção Dúvidas",
  metodo: "Seção Vídeo do método",
  parceiros: "Seção Parceiros",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  youtube: "YouTube",
  externo: "Outro site",
};

/** Tipos que abrem um endereço de fora e por isso pedem um valor. */
export const LINK_TIPOS_EXTERNOS: LinkTipo[] = ["whatsapp", "instagram", "youtube", "externo"];

export interface LandingLink { id: string; titulo: string; subtitulo: string; tipo: LinkTipo; valor: string; destaque: boolean; selo: string }
export interface LandingStat { id: string; valor: string; rotulo: string }
export interface LandingDestaque { id: string; titulo: string; legenda: string; midia_url: string }
export interface LandingParceiro { id: string; nome: string; categoria: string; descricao: string; cupom: string; selo: string; url: string; cta: string; logo_url: string }
export interface LandingCaminho { id: string; tag: string; titulo: string; texto: string; imagem_url: string; cta: string; tipo: LinkTipo; valor: string; selo: string }
export interface LandingVideo { id: string; url: string; titulo: string; descricao: string }
export interface LandingDepoimento { id: string; nome: string; detalhe: string; texto: string }
export interface LandingFaq { id: string; pergunta: string; resposta: string }

export interface LandingConfig {
  emblema: "logo" | "foto";
  arco_direito: string;
  arco_esquerdo: string;
  titulo_1: string;
  titulo_2: string;
  texto: string;
  aviso_texto: string;
  aviso_acao: string;
  aviso_tipo: LinkTipo;
  aviso_valor: string;
  stats: LandingStat[];
  links: LandingLink[];
  metodo: { ativo: boolean; chamada: string; titulo: string; texto: string; video_url: string; capa_url: string };
  destaques_titulo: string;
  destaques: LandingDestaque[];
  frase: { rotulo: string; texto: string; assinatura: string };
  numeros: LandingStat[];
  caminhos_chamada: string;
  caminhos_titulo: string;
  caminhos: LandingCaminho[];
  parceiros_chamada: string;
  parceiros_titulo: string;
  parceiros: LandingParceiro[];
  videos_chamada: string;
  videos_titulo: string;
  videos: LandingVideo[];
  depoimentos: LandingDepoimento[];
  faq: LandingFaq[];
  secoes: { sobre: boolean; app: boolean; como: boolean; depoimentos: boolean; duvidas: boolean };
}

export const newId = () => Math.random().toString(36).slice(2, 10);

const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = <T>(v: unknown, max: number, map: (o: Record<string, unknown>) => T | null): T[] =>
  (Array.isArray(v) ? v : []).map((i) => map(obj(i))).filter((i): i is T => i !== null).slice(0, max);
const tipo = (v: unknown, fallback: LinkTipo = "externo"): LinkTipo =>
  (LINK_TIPOS as readonly string[]).includes(v as string) ? (v as LinkTipo) : fallback;
const id = (o: Record<string, unknown>) => str(o.id, 24) || newId();

/**
 * Aceita apenas endereços http(s). Completa com https:// quando falta e
 * devolve "" para qualquer outro esquema (javascript:, data: etc.).
 */
export function safeUrl(value: string | null | undefined): string {
  const raw = (value || "").trim();
  if (!raw) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

/** Endereço de fora para um botão; "" quando o tipo é interno ou o valor é inválido. */
export function externalUrl(t: LinkTipo, valor: string): string {
  const v = (valor || "").trim();
  if (!v) return "";
  if (t === "whatsapp") {
    if (/^https?:\/\//i.test(v) || /^(wa\.me|api\.whatsapp\.com)\//i.test(v)) return safeUrl(v);
    let digits = v.replace(/\D/g, "");
    if (digits.length < 10) return "";
    if (digits.length <= 11) digits = `55${digits}`;
    return `https://wa.me/${digits}`;
  }
  if (t === "instagram") {
    if (/^https?:\/\//i.test(v) || /instagram\.com/i.test(v)) return safeUrl(v);
    const handle = v.replace(/^@/, "").replace(/[^a-zA-Z0-9._]/g, "");
    return handle ? `https://www.instagram.com/${handle}/` : "";
  }
  if (t === "youtube" || t === "externo") return safeUrl(v);
  return "";
}

/** ID de um vídeo do YouTube a partir do link (watch, youtu.be, shorts, embed, live). */
export function youtubeId(url: string | null | undefined): string | null {
  const safe = safeUrl(url);
  if (!safe) return null;
  try {
    const u = new URL(safe);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    let found: string | null = null;
    if (host === "youtu.be") found = u.pathname.split("/")[1] || null;
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      const parts = u.pathname.split("/").filter(Boolean);
      if (u.pathname === "/watch") found = u.searchParams.get("v");
      else if (["shorts", "embed", "live", "v"].includes(parts[0])) found = parts[1] || null;
    }
    return found && /^[A-Za-z0-9_-]{6,20}$/.test(found) ? found : null;
  } catch {
    return null;
  }
}

/** Diz se o endereço é um arquivo de vídeo (e não uma imagem). */
export const isVideoFile = (url: string) => /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url || "");

/** Separa "370 kg", "30+" ou "1.200 alunos" em prefixo, número e sufixo para a contagem animada. */
export function parseCounter(valor: string): { prefix: string; number: number | null; suffix: string; decimals: number; grouped: boolean } {
  const m = (valor || "").match(/^(\D*?)(\d[\d.]*(?:,\d+)?)(.*)$/s);
  if (!m) return { prefix: valor || "", number: null, suffix: "", decimals: 0, grouped: false };
  const [int, dec = ""] = m[2].split(",");
  const number = Number(`${int.replace(/\./g, "")}${dec ? `.${dec}` : ""}`);
  if (!Number.isFinite(number)) return { prefix: valor, number: null, suffix: "", decimals: 0, grouped: false };
  return { prefix: m[1], number, suffix: m[3], decimals: dec.length, grouped: int.includes(".") };
}

/** Mantém o jeito que o coach escreveu: "1998" continua sem ponto, "1.200" continua com ponto. */
export const formatCounter = (n: number, decimals: number, grouped = false) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped });

/** Lê o que está salvo e devolve sempre uma configuração completa e limpa. */
export function normalizeLandingConfig(raw: unknown): LandingConfig {
  const c = obj(raw);
  const metodo = obj(c.metodo);
  const frase = obj(c.frase);
  const secoes = obj(c.secoes);
  const stat = (o: Record<string, unknown>): LandingStat | null => {
    const s = { id: id(o), valor: str(o.valor, 16), rotulo: str(o.rotulo, 40) };
    return s.valor || s.rotulo ? s : null;
  };
  return {
    emblema: c.emblema === "foto" ? "foto" : "logo",
    arco_direito: str(c.arco_direito, 24),
    arco_esquerdo: str(c.arco_esquerdo, 22),
    titulo_1: str(c.titulo_1, 40),
    titulo_2: str(c.titulo_2, 40),
    texto: str(c.texto, 320),
    aviso_texto: str(c.aviso_texto, 90),
    aviso_acao: str(c.aviso_acao, 40),
    aviso_tipo: tipo(c.aviso_tipo, "codigo"),
    aviso_valor: str(c.aviso_valor, 300),
    stats: list(c.stats, 3, stat),
    links: list(c.links, 12, (o) => {
      const l: LandingLink = {
        id: id(o), titulo: str(o.titulo, 60), subtitulo: str(o.subtitulo, 110), tipo: tipo(o.tipo),
        valor: str(o.valor, 300), destaque: bool(o.destaque, false), selo: str(o.selo, 18),
      };
      return l.titulo ? l : null;
    }),
    metodo: {
      ativo: bool(metodo.ativo, true),
      chamada: str(metodo.chamada, 70),
      titulo: str(metodo.titulo, 120),
      texto: str(metodo.texto, 500),
      video_url: str(metodo.video_url, 500),
      capa_url: str(metodo.capa_url, 500),
    },
    destaques_titulo: str(c.destaques_titulo, 60),
    destaques: list(c.destaques, 8, (o) => {
      const d: LandingDestaque = { id: id(o), titulo: str(o.titulo, 50), legenda: str(o.legenda, 140), midia_url: str(o.midia_url, 500) };
      return d.midia_url ? d : null;
    }),
    frase: { rotulo: str(frase.rotulo, 60), texto: str(frase.texto, 500), assinatura: str(frase.assinatura, 60) },
    numeros: list(c.numeros, 4, stat),
    caminhos_chamada: str(c.caminhos_chamada, 60),
    caminhos_titulo: str(c.caminhos_titulo, 90),
    caminhos: list(c.caminhos, 6, (o) => {
      const w: LandingCaminho = {
        id: id(o), tag: str(o.tag, 40), titulo: str(o.titulo, 60), texto: str(o.texto, 260), imagem_url: str(o.imagem_url, 500),
        cta: str(o.cta, 40), tipo: tipo(o.tipo, "planos"), valor: str(o.valor, 300), selo: str(o.selo, 18),
      };
      return w.titulo ? w : null;
    }),
    parceiros_chamada: str(c.parceiros_chamada, 90),
    parceiros_titulo: str(c.parceiros_titulo, 50),
    parceiros: list(c.parceiros, 24, (o) => {
      const p: LandingParceiro = {
        id: id(o), nome: str(o.nome, 50), categoria: str(o.categoria, 36), descricao: str(o.descricao, 240), cupom: str(o.cupom, 24),
        selo: str(o.selo, 18), url: str(o.url, 500), cta: str(o.cta, 36), logo_url: str(o.logo_url, 500),
      };
      return p.nome ? p : null;
    }),
    videos_chamada: str(c.videos_chamada, 60),
    videos_titulo: str(c.videos_titulo, 60),
    videos: list(c.videos, 12, (o) => {
      const v: LandingVideo = { id: id(o), url: str(o.url, 300), titulo: str(o.titulo, 90), descricao: str(o.descricao, 220) };
      return youtubeId(v.url) ? v : null;
    }),
    depoimentos: list(c.depoimentos, 12, (o) => {
      const d: LandingDepoimento = { id: id(o), nome: str(o.nome, 40), detalhe: str(o.detalhe, 50), texto: str(o.texto, 320) };
      return d.nome && d.texto ? d : null;
    }),
    faq: list(c.faq, 12, (o) => {
      const f: LandingFaq = { id: id(o), pergunta: str(o.pergunta, 120), resposta: str(o.resposta, 500) };
      return f.pergunta && f.resposta ? f : null;
    }),
    secoes: {
      sobre: bool(secoes.sobre, true),
      app: bool(secoes.app, true),
      como: bool(secoes.como, true),
      depoimentos: bool(secoes.depoimentos, true),
      duvidas: bool(secoes.duvidas, true),
    },
  };
}
