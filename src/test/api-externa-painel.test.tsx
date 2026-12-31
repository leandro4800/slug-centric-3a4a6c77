import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  roles: [] as any[],
  chamadas: [] as any[],
  resposta: {
    base_url: "https://exemplo.supabase.co/functions/v1/api/v1",
    chaves: [{ id: "k1", nome: "Muse", prefixo: "ac_live_AbCdEf", escopos: ["leitura", "revisao"], created_at: "2026-12-31T10:00:00Z", ultimo_uso_em: null, revogada_em: null }],
    webhooks: [], entregas: [],
    revisao: { ativa: true, horas_aviso: 24 },
    fila: [{
      id: "p1", tipo: "treino", status: "aguardando_revisao", aluno: "Juliana", created_at: new Date().toISOString(),
      revisado_por: null, revisado_em: null, observacoes_revisor: null, avisado_atraso_em: null, auditoria: [],
    }],
  },
}));

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ roles: estado.roles, rolesReady: true }) }));
vi.mock("@/hooks/use-site-tenant", () => ({ useSiteTenant: () => ({ tenant: { id: "tenant-1", nome: "Alpha Team", slug: "alphateam" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: async (_nome: string, { body }: any) => {
  estado.chamadas.push(body);
  if (body.acao === "estado") return { data: estado.resposta, error: null };
  if (body.acao === "criar_chave") return { data: { id: "k2", chave: "ac_live_" + "x".repeat(40) }, error: null };
  return { data: { ok: true }, error: null };
} } } }));

import ApiExterna from "@/pages/site-admin/ApiExterna";

const abrir = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ApiExterna /></MemoryRouter>
  </QueryClientProvider>,
);

describe("painel da API", () => {
  beforeEach(() => { estado.chamadas = []; });
  afterEach(cleanup);

  it("coach que não é administrador da plataforma não vê nem carrega nada", async () => {
    estado.roles = [{ role: "coach", tenant_id: "tenant-1" }, { role: "admin", tenant_id: "tenant-1" }];
    abrir();
    expect(await screen.findByText("Esta área é só do administrador da plataforma.")).toBeInTheDocument();
    expect(estado.chamadas).toHaveLength(0);
  });

  it("o administrador vê o endereço, a fila e gera uma chave que aparece uma única vez", async () => {
    estado.roles = [{ role: "admin", tenant_id: null }];
    abrir();
    expect(await screen.findByText("https://exemplo.supabase.co/functions/v1/api/v1")).toBeInTheDocument();
    expect(screen.getByText("Treino · Juliana")).toBeInTheDocument();
    expect(screen.getByText("Na fila (1)")).toBeInTheDocument();
    expect(screen.queryByText(/x{40}/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Gerar chave" }));
    expect(await screen.findByText("ac_live_" + "x".repeat(40))).toBeInTheDocument();
    await waitFor(() => expect(estado.chamadas.find((c) => c.acao === "criar_chave")).toMatchObject({
      tenant_id: "tenant-1", nome: "Muse", escopos: ["leitura", "revisao"],
    }));
  });
  it("permite incluir admin na chave e alterar permissões de uma chave existente", async () => {
    estado.roles = [{ role: "admin", tenant_id: null }];
    abrir();
    await screen.findByText("https://exemplo.supabase.co/functions/v1/api/v1");
    fireEvent.click(screen.getByRole("checkbox", { name: "Admin — gerenciar alunos, planos e assinaturas" }));
    fireEvent.click(screen.getByRole("button", { name: "Gerar chave" }));
    await screen.findByText("ac_live_" + "x".repeat(40));
    expect(estado.chamadas.find((c) => c.acao === "criar_chave").escopos).toEqual(["leitura", "revisao", "admin"]);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByText("Sua chave de API")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /^Permissões$/ }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(dialog.querySelector('[aria-label="Admin — gerenciar alunos, planos e assinaturas"]')!);
    fireEvent.click(screen.getByRole("button", { name: "Salvar permissões" }));
    await waitFor(() => expect(estado.chamadas.find((c) => c.acao === "alterar_escopos")).toMatchObject({ id: "k1", escopos: ["leitura", "revisao", "admin"] }));
  });

});
