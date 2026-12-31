import { Outlet, Navigate, useLocation, useNavigate, NavLink } from "react-router-dom";
import { Loader2, Home, Users, UserPlus, Dumbbell, Apple, Ruler, Palette, Wallet, Menu, Wrench, UserCog, LifeBuoy, Calendar, Activity, Swords, GraduationCap, Utensils, ArrowLeft, BookOpen, Timer, ListOrdered } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { SiteTenantProvider, useSiteTenant } from "@/hooks/use-site-tenant";
import { SiteAdminSidebar } from "@/components/site-admin/SiteAdminSidebar";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Link as LinkIcon, BriefcaseBusiness, Receipt, KeyRound } from "lucide-react";

const mobileItems = [
  { to: "/site/admin/dashboard", label: "Resumo", icon: Home },
  { to: "/site/admin/alunos", label: "Alunos", icon: Users },
  { to: "/site/admin/alunos/novo", label: "Cadastrar", icon: UserPlus },
  { to: "/site/admin/link-divulgacao", label: "Link de divulgação", icon: LinkIcon },
  { to: "/site/admin/agenda", label: "Agenda", icon: Calendar },
  { to: "/site/admin/treinos", label: "Treino", icon: Dumbbell },
  { to: "/site/admin/biblioteca", label: "Biblioteca", icon: BookOpen },
  { to: "/site/admin/dieta", label: "Dieta", icon: Apple },
  { to: "/site/admin/avaliacao-fisica", label: "Avaliação", icon: Ruler },
  { to: "/site/admin/metricas", label: "Métricas", icon: Activity },
  { to: "/site/admin/ferramentas", label: "Ferramentas", icon: Wrench },
  { to: "/site/admin/meu-negocio", label: "Meu negócio", icon: BriefcaseBusiness },
  { to: "/site/admin/despesas", label: "Despesas", icon: Receipt },
  { to: "/site/admin/faturamento", label: "Financeiro", icon: Wallet },
  { to: "/site/admin/aparencia", label: "Aparência", icon: Palette },
  { to: "/site/admin/meu-perfil", label: "Meu perfil", icon: UserCog },
  { to: "/site/admin/minha-conta", label: "Minha conta", icon: UserCog },
  { to: "/site/admin/suporte", label: "Suporte", icon: LifeBuoy },
];

const fightMobileItems = [
  { to: "/site/admin/ct/camps", label: "Camps", icon: Swords },
  { to: "/site/admin/ct/dojo", label: "CT Virtual", icon: GraduationCap },
  { to: "/site/admin/ct/nutricao", label: "Nutri. combate", icon: Utensils },
];

const boxMobileItems = [
  { to: "/site/admin/box/turmas", label: "Turmas", icon: Users },
  { to: "/site/admin/box/programacao", label: "Programação WOD", icon: Timer },
  { to: "/site/admin/box/resultados", label: "Resultados", icon: ListOrdered },
];

// Só o perfil da plataforma (alphateam) tem a área da API e da revisão de planos
const plataformaMobileItems = [
  { to: "/site/admin/api", label: "API e revisão", icon: KeyRound },
];

const Inner = () => {
  const { tenant, loading, error, accessBlocked, reload } = useSiteTenant();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6 text-center">
        <div className="max-w-sm space-y-3">
          <p className="text-sm uppercase tracking-widest text-primary font-bold">
            {error ? "Falha ao carregar" : "Acesso restrito"}
          </p>
          <p className="text-sm text-muted-foreground">
            {error
              ? "Não conseguimos carregar seu painel agora. Verifique sua conexão e tente novamente."
              : "Este painel é exclusivo para coaches. Você ainda não tem um painel de coach ativo."}
          </p>
          <div className="flex flex-col gap-2">
            <button
              onClick={reload}
              className="inline-flex h-10 items-center justify-center rounded-md border border-white/20 px-4 text-sm font-bold"
            >
              Tentar novamente
            </button>
            {!error && (
              <a href="/seja-coach" className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-bold text-primary-foreground">
                Testar por R$ 1
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (accessBlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6 text-center">
        <div className="max-w-sm space-y-3">
          <p className="text-sm uppercase tracking-widest text-primary font-bold">Assinatura necessária</p>
          <p className="text-sm text-muted-foreground">
            Seu painel de coach está bloqueado porque não encontramos uma assinatura ativa da plataforma Alpha Coach Pro.
            Ative sua assinatura para voltar a gerenciar seus alunos.
          </p>
          <div className="flex flex-col gap-2">
            <a href="/seja-coach" className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-bold text-primary-foreground">
              Assinar a plataforma
            </a>
            <button onClick={reload} className="inline-flex h-10 items-center justify-center rounded-md border border-white/20 px-4 text-sm font-bold">
              Já assinei, atualizar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-background">
      <SiteAdminSidebar />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile header */}
        <header className="md:hidden sticky top-0 z-40 flex items-center justify-between border-b border-white/10 bg-black/80 backdrop-blur px-4 py-3">
          {location.pathname.startsWith("/site/admin/ct/dojo") ? (
            <button onClick={() => navigate("/site/admin")} aria-label="Voltar" className="p-2">
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : (
            <button onClick={() => setMobileOpen((v) => !v)} aria-label="Abrir menu" className="p-2">
              <Menu className="h-5 w-5" />
            </button>
          )}
          <p className="font-display text-sm tracking-widest">ALPHA<span className="text-primary">COACH</span> PRO</p>
          <div className="w-9" />
        </header>

        {/* Mobile menu drawer */}
        {mobileOpen && (
          <div className="md:hidden border-b border-white/10 bg-black/95 backdrop-blur">
            <nav className="grid grid-cols-2 gap-1 p-2">
              {[...mobileItems, ...(tenant?.slug === "alphateam" ? plataformaMobileItems : []), ...((tenant as any)?.vertical === "fight" ? fightMobileItems : []), ...((tenant as any)?.vertical === "crossfit" ? boxMobileItems : [])].map((item) => {
                const active = location.pathname === item.to || (item.to !== "/site/admin/alunos/novo" && location.pathname.startsWith(item.to));
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/site/admin/alunos"}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-2 px-3 py-2 rounded text-xs",
                      active ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </NavLink>
                );
              })}
            </nav>
          </div>
        )}

        <main className="flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

const SiteAdminLayout = () => {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!user) return <Navigate to="/site/login" replace />;

  return (
    <SiteTenantProvider>
      <Inner />
    </SiteTenantProvider>
  );
};

export default SiteAdminLayout;
