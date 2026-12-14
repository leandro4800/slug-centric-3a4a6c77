import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { normalizeLandingConfig, type LandingConfig } from "@/lib/coach-landing";
import { LandingConfigEditor, type LandingTab } from "@/components/site-admin/landing/ConfigEditor";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

function Harness({ tab, onChange }: { tab: LandingTab; onChange?: (c: LandingConfig) => void }) {
  const [cfg, setCfg] = useState(() => normalizeLandingConfig(null));
  return (
    <LandingConfigEditor
      tab={tab}
      cfg={cfg}
      setCfg={(u) => setCfg((p) => { const n = u(p); onChange?.(n); return n; })}
      upload={async () => null}
      tenantId="t1"
      nome="Coach Teste"
    />
  );
}

describe("editor do site do coach", () => {
  it.each(["topo", "botoes", "videos", "parceiros", "conteudo"] as LandingTab[])("abre a aba %s", (tab) => {
    const { container } = render(<Harness tab={tab} />);
    expect(container.querySelector("section")).not.toBeNull();
  });

  it("adiciona um parceiro com cupom e o mantém depois de limpar para salvar", () => {
    let last: LandingConfig | null = null;
    render(<Harness tab="parceiros" onChange={(c) => (last = c)} />);
    fireEvent.click(screen.getByRole("button", { name: /Adicionar parceiro/ }));
    fireEvent.change(screen.getByLabelText("Nome da marca"), { target: { value: "Marca X" } });
    const saved = normalizeLandingConfig(last);
    expect(saved.parceiros).toHaveLength(1);
    expect(saved.parceiros[0].nome).toBe("Marca X");
  });

  it("começa os botões pela lista padrão com um destaque", () => {
    let last: LandingConfig | null = null;
    render(<Harness tab="botoes" onChange={(c) => (last = c)} />);
    fireEvent.click(screen.getByRole("button", { name: /lista padrão/ }));
    expect(last!.links.length).toBeGreaterThan(3);
    expect(last!.links.filter((l) => l.destaque)).toHaveLength(1);
  });
});
