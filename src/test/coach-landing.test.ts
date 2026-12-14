import { describe, expect, it } from "vitest";
import { splitHeadline } from "@/lib/coach-landing";

describe("splitHeadline", () => {
  it("quebra na primeira frase", () => {
    expect(splitHeadline("O ferro não mente. Eu também não.")).toEqual([
      "O ferro não mente.",
      "Eu também não.",
    ]);
  });
  it("quebra no meio quando não há pontuação", () => {
    expect(splitHeadline("Treino de força para a vida real")).toEqual([
      "Treino de força para",
      "a vida real",
    ]);
  });
  it("mantém frases curtas em uma linha", () => {
    expect(splitHeadline("Team Junior")).toEqual(["Team Junior", ""]);
  });
});

import { externalUrl, formatCounter, normalizeLandingConfig, parseCounter, safeUrl, youtubeId } from "@/lib/coach-landing";

describe("conteúdo editável do site do coach", () => {
  it("devolve uma configuração completa quando nada foi salvo", () => {
    const c = normalizeLandingConfig(null);
    expect(c.links).toEqual([]);
    expect(c.emblema).toBe("logo");
    expect(c.secoes.app).toBe(true);
    expect(c.metodo.ativo).toBe(true);
  });

  it("descarta itens incompletos e respeita os limites", () => {
    const c = normalizeLandingConfig({
      links: [{ titulo: "" }, { titulo: "Instagram", tipo: "instagram", valor: "@coach" }, { titulo: "X", tipo: "inventado" }],
      stats: [{ valor: "1" }, { valor: "2" }, { valor: "3" }, { valor: "4" }],
      videos: [{ url: "https://exemplo.com/video" }, { url: "https://youtu.be/dQw4w9WgXcQ" }],
      parceiros: [{ nome: "" }, { nome: "Marca", cupom: "COACH10" }],
    });
    expect(c.links.map((l) => l.tipo)).toEqual(["instagram", "externo"]);
    expect(c.stats).toHaveLength(3);
    expect(c.videos).toHaveLength(1);
    expect(c.parceiros).toHaveLength(1);
  });

  it("só aceita endereços http e https", () => {
    expect(safeUrl("javascript:alert(1)")).toBe("");
    expect(safeUrl("data:text/html,x")).toBe("");
    expect(safeUrl("loja.com.br/promo")).toBe("https://loja.com.br/promo");
    expect(externalUrl("externo", "javascript:alert(1)")).toBe("");
  });

  it("monta os endereços de WhatsApp e Instagram", () => {
    expect(externalUrl("whatsapp", "(27) 99916-6265")).toBe("https://wa.me/5527999166265");
    expect(externalUrl("whatsapp", "5527999166265")).toBe("https://wa.me/5527999166265");
    expect(externalUrl("whatsapp", "123")).toBe("");
    expect(externalUrl("instagram", "@meu.coach")).toBe("https://www.instagram.com/meu.coach/");
    expect(externalUrl("planos", "qualquer")).toBe("");
  });

  it("reconhece links do YouTube", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=JaPNG-Ld6A8")).toBe("JaPNG-Ld6A8");
    expect(youtubeId("https://youtu.be/JaPNG-Ld6A8?t=3")).toBe("JaPNG-Ld6A8");
    expect(youtubeId("https://www.youtube.com/shorts/JaPNG-Ld6A8")).toBe("JaPNG-Ld6A8");
    expect(youtubeId("https://vimeo.com/123")).toBeNull();
  });

  it("separa o número do texto para a contagem", () => {
    expect(parseCounter("370 kg")).toEqual({ prefix: "", number: 370, suffix: " kg", decimals: 0, grouped: false });
    expect(formatCounter(1998, 0, parseCounter("1998").grouped)).toBe("1998");
    expect(formatCounter(1200, 0, parseCounter("1.200").grouped)).toBe("1.200");
    expect(parseCounter("+1.200")).toMatchObject({ prefix: "+", number: 1200, suffix: "" });
    expect(parseCounter("32,4 mil")).toMatchObject({ number: 32.4, decimals: 1, suffix: " mil" });
    expect(parseCounter("Sem").number).toBeNull();
  });
});
