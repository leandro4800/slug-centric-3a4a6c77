import { describe, expect, it } from "vitest";
import { confirmacaoValida, mudaCobranca, novoVencimento, parsePaginacao, beneficiosDoTexto, textoDosBeneficios, valorCobradoNoCartao, LIMITE_POR_MINUTO, OBJETIVOS_TREINO } from "../../supabase/functions/_shared/api-externa";
import { TRAINING_GOALS } from "@/lib/training-goals";

describe("gestão externa", () => {
  it("excluir usuário exige EXCLUIR, cancelar assinatura exige CANCELAR e mudar preço exige ALTERAR PRECO", () => {
    for (const [acao, palavra] of [["excluir_usuario", "EXCLUIR"], ["cancelar_assinatura", "CANCELAR"], ["alterar_preco", "ALTERAR PRECO"]] as const) {
      expect(confirmacaoValida(acao, {})).toBe(false);
      expect(confirmacaoValida(acao, { confirmacao: true })).toBe(false);
      expect(confirmacaoValida(acao, { confirmacao: palavra })).toBe(true);
    }
  });
  it("alterar preço ou período muda cobrança; nome/benefícios não", () => {
    const atual = { preco_centavos: 1990, intervalo: "mensal" };
    expect(mudaCobranca(atual, { preco_centavos: 2990 })).toBe(true);
    expect(mudaCobranca(atual, { periodo: "anual" })).toBe(true);
    expect(mudaCobranca(atual, { preco_centavos: 1990 })).toBe(false);
    expect(mudaCobranca(atual, {})).toBe(false);
  });
  it("dias de cortesia contam do vencimento, ou de agora se já venceu", () => {
    const agora = new Date("2026-12-31T12:00:00Z");
    expect(novoVencimento("2027-01-31T12:00:00Z", 7, agora)).toBe("2027-02-07T12:00:00.000Z");
    expect(novoVencimento("2026-12-01T12:00:00Z", 7, agora)).toBe("2027-01-07T12:00:00.000Z");
  });
  it("benefícios são linhas de texto do plano", () => {
    expect(beneficiosDoTexto("Treino\n\nDieta")).toEqual(["Treino", "Dieta"]);
    expect(textoDosBeneficios([" Treino ", "Dieta"])).toBe("Treino\nDieta");
  });
  it("limita paginação a 100, sem perder a segunda página", () => {
    expect(parsePaginacao("2", "50")).toEqual({ pagina: 2, porPagina: 50, offset: 50 });
    expect(parsePaginacao("0", "50")).toHaveProperty("erro");
    expect(parsePaginacao("1", "101")).toHaveProperty("erro");
  });
  it("taxa do cartão mantém a regra atual de 2,99% e limite escolhido é 60", () => {
    expect(valorCobradoNoCartao(1990)).toBe(2050);
    expect(LIMITE_POR_MINUTO).toBe(60);
    expect(OBJETIVOS_TREINO).toEqual(TRAINING_GOALS.map(g => g.value));
  });
});
