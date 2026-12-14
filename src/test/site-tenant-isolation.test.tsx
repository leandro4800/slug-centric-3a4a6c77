import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  user: { id: "admin-user-1", email: "alphacoachapp@gmail.com" },
  roles: [
    { role: "admin" as const, tenant_id: null },
    { role: "coach" as const, tenant_id: "tenant-alphateam" },
  ],
  brandingTenant: {
    id: "tenant-alphateam",
    slug: "alphateam",
    nome: "Alphacoachpro",
    owner_user_id: "admin-user-1",
  },
  dbTenant: {
    id: "tenant-alphateam",
    slug: "alphateam",
    nome: "Alphacoachpro",
    is_partner: true,
  },
}));

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({
    user: mocks.user,
    sessionReady: true,
    rolesReady: true,
    isLoading: false,
    roles: mocks.roles,
    hasRole: (role: string, tenantId?: string | null) =>
      mocks.roles.some((r) => (r.role === "admin" && r.tenant_id === null) || (r.role === role && (tenantId === undefined || r.tenant_id === tenantId))),
    signOut: vi.fn(),
  }),
}));

vi.mock("@/contexts/BrandingProvider", () => ({
  useBranding: () => ({
    tenant: mocks.brandingTenant,
    loading: false,
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => ({
              maybeSingle: async () => ({ data: mocks.dbTenant, error: null }),
            }),
          }),
          maybeSingle: async () => ({ data: null, error: null }),
          in: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
        }),
      }),
    }),
    rpc: async () => ({ data: [{ tenant_slug: "alphateam" }], error: null }),
    auth: { refreshSession: async () => ({ data: { session: null }, error: null }) },
  },
}));

import { SiteTenantProvider, useSiteTenant } from "@/hooks/use-site-tenant";
import { RequireAuth } from "@/components/RequireAuth";
import { clearSessionTenantMemory } from "@/lib/startup-branding";

const TenantProbe = () => {
  const { tenant, loading } = useSiteTenant();
  if (loading) return <div>carregando</div>;
  return <div data-testid="panel-tenant">{tenant?.slug ?? "nenhum"}</div>;
};

describe("Isolamento de painel por coach e limpeza de cache", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("SiteTenantProvider ignora e apaga cache antigo de outro tenant no localStorage", async () => {
    localStorage.setItem(
      `site_tenant_${mocks.user.id}`,
      JSON.stringify({ id: "tenant-pablo", slug: "pabloandrebrunosouza", nome: "Pablo André Bruno Souza" }),
    );

    render(
      <SiteTenantProvider>
        <TenantProbe />
      </SiteTenantProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("panel-tenant")).toHaveTextContent("alphateam"));
    expect(localStorage.getItem(`site_tenant_${mocks.user.id}`)).toBeNull();
  });

  it("RequireAuth redireciona admin global que tenta abrir painel de outro coach para o próprio tenant", async () => {
    render(
      <MemoryRouter initialEntries={["/pabloandrebrunosouza/admin/atletas"]}>
        <Routes>
          <Route
            path="/:slug/admin/atletas"
            element={
              <RequireAuth requireRole="coach" checkTenant>
                <div>Painel de outro coach</div>
              </RequireAuth>
            }
          />
          <Route path="/alphateam/app" element={<div>Meu app Alphateam</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("Meu app Alphateam")).toBeInTheDocument());
    expect(screen.queryByText("Painel de outro coach")).not.toBeInTheDocument();
  });

  it("clearSessionTenantMemory remove chaves de cache do painel e vínculo de tenant", () => {
    localStorage.setItem("site_tenant_abc", "1");
    localStorage.setItem("tenant_member:abc:def", "1");
    localStorage.setItem("subscription_guard:abc:def", "1");
    localStorage.setItem("last_tenant_slug", "pabloandrebrunosouza");

    clearSessionTenantMemory();

    expect(localStorage.getItem("site_tenant_abc")).toBeNull();
    expect(localStorage.getItem("tenant_member:abc:def")).toBeNull();
    expect(localStorage.getItem("subscription_guard:abc:def")).toBeNull();
    expect(localStorage.getItem("last_tenant_slug")).toBeNull();
  });
});