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
