import { describe, expect, it } from "vitest";
import {
  PREFIXO_CHAVE, chavePode, extrairChave, filtrarCampos, gerarChave, hashChave, parsePeriodo,
  planoNaFila, resolverRota, validarUrlWebhook,
} from "../../supabase/functions/_shared/api-externa";
import { ENDERECOS } from "@/lib/api-externa-docs";

const ID = "7b0c1a52-2f0e-4c5b-9a55-0d2f3f6f1c11";
const ITEM = "f231dba6-3d03-476c-b162-aa5546dcb94a";

describe("chave da API", () => {
  it("gera chave própria do app e guarda só o código embaralhado", async () => {
    const chave = gerarChave();
    expect(chave).toMatch(/^ac_live_[A-Za-z0-9]{40}$/);
    expect(gerarChave()).not.toBe(chave);
    const hash = await hashChave(chave);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(chave.slice(PREFIXO_CHAVE.length));
    expect(await hashChave(chave)).toBe(hash);
  });

  it("aceita a chave no Authorization ou no X-API-Key e recusa chaves do banco", () => {
    const chave = gerarChave();
    expect(extrairChave(new Headers({ Authorization: `Bearer ${chave}` }))).toBe(chave);
    expect(extrairChave(new Headers({ "X-API-Key": chave }))).toBe(chave);
    expect(extrairChave(new Headers({ Authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.x.y" }))).toBeNull();
    expect(extrairChave(new Headers())).toBeNull();
  });
});

describe("permissões por endereço", () => {
  it("contagens são somente leitura: só GET existe", () => {
    for (const caminho of ["/resumo", "/usuarios", "/cadastros", "/alunos/atividade", "/assinaturas", "/planos-gerados"]) {
      expect(resolverRota("GET", caminho)?.escopo).toBe("leitura");
      for (const metodo of ["POST", "PUT", "PATCH", "DELETE"]) expect(resolverRota(metodo, caminho)).toBeNull();
    }
  });

  it("tudo da fila de revisão exige a permissão de revisão, inclusive ler", () => {
    expect(resolverRota("GET", "/revisoes")?.escopo).toBe("revisao");
    expect(resolverRota("GET", `/revisoes/${ID}`)).toMatchObject({ nome: "revisao_detalhe", escopo: "revisao", id: ID });
    expect(resolverRota("POST", `/revisoes/${ID}/aprovar`)).toMatchObject({ nome: "revisao_aprovar", escopo: "revisao" });
    expect(resolverRota("POST", `/revisoes/${ID}/solicitar-ajustes`)).toMatchObject({ nome: "revisao_ajustes" });
    expect(resolverRota("PATCH", `/revisoes/${ID}/itens/${ITEM}`)).toMatchObject({ nome: "revisao_item_editar", itemId: ITEM });
    expect(resolverRota("DELETE", `/revisoes/${ID}/itens/${ITEM}`)).toMatchObject({ nome: "revisao_item_remover" });
    expect(resolverRota("POST", "/revisoes/nao-e-id/aprovar")).toBeNull();
  });

  it("chave só de leitura não revisa", () => {
    expect(chavePode(["leitura"], "leitura")).toBe(true);
    expect(chavePode(["leitura"], "revisao")).toBe(false);
    expect(chavePode(["leitura", "revisao"], "revisao")).toBe(true);
    expect(chavePode(null, "leitura")).toBe(false);
  });

  it("todo endereço documentado existe na API com a permissão informada", () => {
    for (const e of ENDERECOS) {
      const caminho = e.caminho.replace("{id}", ID).replace("{item_id}", ITEM);
      expect(resolverRota(e.metodo, caminho)?.escopo, `${e.metodo} ${e.caminho}`).toBe(e.permissao);
    }
  });
});

describe("revisão de planos", () => {
  it("só plano na fila pode ser aprovado, devolvido ou editado", () => {
    expect(planoNaFila("aguardando_revisao")).toBe(true);
    expect(planoNaFila("ajustes_solicitados")).toBe(true);
    expect(planoNaFila("aprovado")).toBe(false);
    expect(planoNaFila("substituido")).toBe(false);
  });

  it("o revisor só mexe nos campos do item, nunca em status ou dono do plano", () => {
    expect(filtrarCampos("treino", { series: "4", status: "ativo", aluno_id: "x", tenant_id: "y", item_id: "z" })).toEqual({ series: "4" });
    expect(filtrarCampos("dieta", { descricao_ia: "Ovos", is_published: true, exercicio: "Supino" })).toEqual({ descricao_ia: "Ovos" });
    expect(filtrarCampos("treino", null)).toEqual({});
  });
});

describe("período das consultas", () => {
  const agora = new Date("2026-12-31T15:00:00Z");

  it("sem datas usa os últimos 30 dias, com o dia final incluído, no horário de Brasília", () => {
    expect(parsePeriodo(null, null, agora)).toEqual({
      inicio: "2026-12-02", fim: "2026-12-31",
      inicioTs: "2026-12-02T00:00:00-03:00", fimTs: "2027-01-01T00:00:00-03:00",
    });
  });

  it("recusa data inválida, ordem invertida e mais de 366 dias", () => {
    expect(parsePeriodo("2026-13-01", null, agora)).toHaveProperty("erro");
    expect(parsePeriodo("2026-02-30", "2026-03-01", agora)).toHaveProperty("erro");
    expect(parsePeriodo("2026-12-10", "2026-12-01", agora)).toHaveProperty("erro");
    expect(parsePeriodo("2025-01-01", "2026-12-31", agora)).toHaveProperty("erro");
    expect(parsePeriodo("2026-01-01", "2026-12-31", agora)).not.toHaveProperty("erro");
  });
});

describe("endereço dos avisos", () => {
  it("só aceita https público", () => {
    expect(validarUrlWebhook("https://muse.exemplo.com/hooks/alpha")).toBeNull();
    expect(validarUrlWebhook("http://muse.exemplo.com/hook")).not.toBeNull();
    expect(validarUrlWebhook("https://localhost/hook")).not.toBeNull();
    expect(validarUrlWebhook("https://10.0.0.5/hook")).not.toBeNull();
    expect(validarUrlWebhook("https://servico.internal/hook")).not.toBeNull();
    expect(validarUrlWebhook("https://user:pass@exemplo.com/hook")).not.toBeNull();
    expect(validarUrlWebhook("nada")).not.toBeNull();
  });
});

describe("API ampliada — regras de segurança", () => {
  it("admin não inclui leitura ou revisão implicitamente", () => {
    expect(chavePode(["admin"], "leitura")).toBe(false);
    expect(chavePode(["admin"], "revisao")).toBe(false);
    expect(chavePode(["admin"], "admin")).toBe(true);
  });
  it("listas só exigem leitura; dados pessoais e todas as escritas exigem admin", () => {
    for (const path of ["/planos", "/usuarios", "/assinaturas/lista", "/metricas"]) expect(resolverRota("GET", path)?.escopo).toBe("leitura");
    for (const [method, path] of [["POST", "/planos"], ["PATCH", `/planos/${ID}`], ["GET", `/usuarios/${ID}`], ["DELETE", `/usuarios/${ID}`], ["POST", `/assinaturas/${ID}/cancelar`], ["POST", "/notificacoes"]]) {
      expect(resolverRota(method, path)?.escopo).toBe("admin");
    }
    expect(resolverRota("PATCH", `/revisoes/${ID}`)?.escopo).toBe("revisao");
  });
});
