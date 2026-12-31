import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, useLocation, useParams } from "react-router-dom";
import { useEffect, useState, lazy, Suspense } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { BrandingProvider, useBranding } from "@/contexts/BrandingProvider";
import { readTenantBrandingCache } from "@/lib/tenant-branding-cache";
import { RequireAuth } from "@/components/RequireAuth";
import { SubscriptionGuard } from "@/components/SubscriptionGuard";
import { SplashScreen } from "@/components/SplashScreen";
import { GlobalErrorBoundary } from "@/components/GlobalErrorBoundary";
import { supabase } from "@/integrations/supabase/client";
import { buildTenantLoginPath, readFallbackTenantSlug } from "@/lib/tenant-slug";
import { readStartupBranding } from "@/lib/startup-branding";
import { Loader2 } from "lucide-react";
import PushNotificationManager from "@/components/PushNotificationManager";
import AthleteWriteSync from "@/components/AthleteWriteSync";
import { PortraitLock } from "@/components/PortraitLock";
import AtletaDashboard from "./pages/atleta/AtletaDashboard";
import AtletaMetricas from "./pages/atleta/AtletaMetricas";
import AtletaDieta from "./pages/atleta/AtletaDieta";
import AtletaConta from "./pages/atleta/AtletaConta";
import AtletaAccountGuard from "./pages/atleta/AtletaAccountGuard";
import { toAthletePanelDestination } from "@/lib/athlete-panel";

import Landing from "./pages/Landing";
import IndexRedirect from "./pages/IndexRedirect";
import Marketplace from "./pages/Marketplace";
import TenantLanding from "./pages/TenantLanding";
import SejaCoach from "./pages/SejaCoach";
import Onboarding from "./pages/Onboarding";
import Login from "./pages/Login";
import SiteLogin from "./pages/SiteLogin";
import OAuthConsent from "./pages/OAuthConsent";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import AlunoLayout from "./pages/aluno/AlunoLayout";
import AlunoHome from "./pages/aluno/AlunoHome";
import Treino from "./pages/aluno/TreinoScreen";
import Dieta from "./pages/aluno/Dieta";
import Evolucao from "./pages/aluno/Evolucao";
import CompararEvolucao from "./pages/aluno/CompararEvolucao";
import Clinica from "./pages/aluno/Clinica";
import Comunidade from "./pages/aluno/Comunidade";
import AnalisePostural from "./pages/aluno/AnalisePostural";
const ApresentacaoParceria = lazy(() => import("./pages/ApresentacaoParceria"));
const Perfil = lazy(() => import("./pages/aluno/Perfil"));
import ControleCentral from "./pages/aluno/ControleCentral";
import Parceiros from "./pages/aluno/Parceiros";
import Biblioteca from "./pages/aluno/Biblioteca";
import DrIA from "./pages/aluno/DrIA";
import Anamnese from "./pages/aluno/Anamnese";
import AdminPanel from "./pages/admin/AdminPanel";
import AdminVlogs from "./pages/admin/AdminVlogs";
import AdminMontarTreino from "./pages/admin/AdminMontarTreino";
import AdminMontarDieta from "./pages/admin/AdminMontarDieta";
import MeusAtletas from "./pages/admin/MeusAtletas";
import AtletaDetalhe from "./pages/admin/AtletaDetalhe";
import AtletaEvolucao from "./pages/admin/AtletaEvolucao";
import AtletaCarta from "./pages/admin/AtletaCarta";
import Carta from "./pages/aluno/Carta";
import Scheduling from "./pages/aluno/Scheduling";
import AdminCoaches from "./pages/admin/AdminCoaches";
import AdminDebugPush from "./pages/admin/AdminDebugPush";
import AdminBaseConhecimento from "./pages/admin/AdminBaseConhecimento";
import AdminVideosTecnicos from "./pages/admin/AdminVideosTecnicos";
import NotFound from "./pages/NotFound";
import PoliticaPrivacidade from "./pages/PoliticaPrivacidade";
import Suporte from "./pages/Suporte";
import CheckoutSucesso from "./pages/CheckoutSucesso";
import AdminAgendaPresencial from "./pages/admin/AdminAgendaPresencial";
import AdminFaturamento from "./pages/admin/AdminFaturamento";
import Hub from "./pages/coach/Hub";
import CoachDashboard from "./pages/coach/CoachDashboard";
import LinkDivulgacao, { LinkDivulgacaoContent } from "./pages/coach/LinkDivulgacao";
import RedeemPlan from "./pages/coach/RedeemPlan";
import SiteAdminLayout from "./pages/site-admin/SiteAdminLayout";
import SiteAdminDashboard from "./pages/site-admin/Dashboard";
import SiteAdminAlunos from "./pages/site-admin/Alunos";
import SiteAdminNovoAluno from "./pages/site-admin/NovoAluno";
import SiteAdminPlaceholder from "./pages/site-admin/Placeholder";
import SiteAdminAparencia from "./pages/site-admin/Aparencia";
import SiteAdminLandingEditor from "./pages/site-admin/LandingEditor";
import SiteAdminFinanceiro from "./pages/site-admin/Financeiro";
import SiteAdminMeuNegocio from "./pages/site-admin/MeuNegocio";
import SiteAdminDespesas from "./pages/site-admin/Despesas";
import SiteAdminResumoDetalhe from "./pages/site-admin/ResumoDetalhe";
import SiteAdminMontarTreino from "./pages/site-admin/MontarTreino";
import SiteAdminVideosTecnicos from "./pages/site-admin/VideosTecnicos";
import SiteAdminBaseConhecimento from "./pages/site-admin/BaseConhecimento";
import SiteAdminMontarDieta from "./pages/site-admin/MontarDieta";
import SiteAdminAvaliacaoFisica from "./pages/site-admin/AvaliacaoFisica";
import SiteAdminMetricas from "./pages/site-admin/Metricas";
import SiteAdminSaudeLesoes from "./pages/site-admin/SaudeLesoes";
import SiteAdminFerramentas from "./pages/site-admin/Ferramentas";
import SiteAdminMinhaConta from "./pages/site-admin/MinhaConta";
import SiteAdminMeuPerfil from "./pages/site-admin/MeuPerfil";
import SiteAdminSuporte from "./pages/site-admin/Suporte";
import SiteAdminPlanos from "./pages/site-admin/Planos";
import SiteAdminIntegracaoIA from "./pages/site-admin/IntegracaoIA";
import SiteAdminApiExterna from "./pages/site-admin/ApiExterna";
import SiteAdminCoaches from "./pages/site-admin/Coaches";
import SiteAdminVips from "./pages/site-admin/Vips";
import { Calendar as CalendarIcon, Palette, Wallet } from "lucide-react";
import SiteAdminCtCamps from "./pages/site-admin/ct/Camps";
import SiteAdminCtDojo from "./pages/site-admin/ct/DojoVirtual";
import SiteAdminCtNutricao from "./pages/site-admin/ct/NutricaoCombate";

import AlunoCtHome from "./pages/aluno/ct/CtVirtual";
import BoxHome from "./pages/aluno/box/BoxHome";
import BoxTurmas from "./pages/site-admin/box/BoxTurmas";
import BoxProgramacao from "./pages/site-admin/box/BoxProgramacao";
import BoxResultados from "./pages/site-admin/box/BoxResultados";
import CtDojoAdmin from "./pages/aluno/ct/CtDojoAdmin";
import defaultLogoAsset from "@/assets/alphacoach-pro-logo.jpg.asset.json";
import { resolvePublicAssetUrl } from "@/lib/app-url";

const DEFAULT_LOGO = resolvePublicAssetUrl(defaultLogoAsset.url);

const queryClient = new QueryClient();

const SlugRedirect = ({ to }: { to: string }) => {
  const { slug } = useParams();
  return <Navigate to={`/${slug}/${to}`} replace />;
};

const IndexTenantRedirect = ({ children }: { children: JSX.Element }) => {
  const { tenant, loading } = useBranding();
  const { user, isLoading: authLoading } = useAuth();
  const [isOwner, setIsOwner] = useState<boolean | null>(null);

  useEffect(() => {
    if (!user || !tenant?.id) { setIsOwner(false); return; }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("tenants")
        .select("id")
        .eq("id", tenant.id)
        .eq("owner_user_id", user.id)
        .maybeSingle();
      if (!cancelled) setIsOwner(!!data);
    })();
    return () => { cancelled = true; };
  }, [user?.id, tenant?.id]);

  if (loading || authLoading || (tenant?.id && isOwner === null)) return null;
  if (tenant?.slug) {
    const target = isOwner ? `/${tenant.slug}/app` : `/${tenant.slug}/app`;
    return <Navigate to={target} replace />;
  }
  return children;
};

const AtletaEntry = () => {
  const { user, sessionReady } = useAuth();
  const [destination, setDestination] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase.rpc("get_my_app_destination");
      if (cancelled) return;
      const slug = data?.[0]?.tenant_slug;
      if (error || !slug || !/^[a-z0-9-]+$/i.test(slug)) { setFailed(true); return; }
      setDestination(toAthletePanelDestination(`/${slug}/app`));
    })();
    return () => { cancelled = true; };
  }, [user?.id]);
  if (sessionReady && !user) return <Navigate to="/login?painel=atleta" replace />;
  if (destination) return <Navigate to={destination} replace />;
  if (failed) return <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center"><p>Não foi possível encontrar seu painel.</p><a className="text-primary underline" href="/login?painel=atleta">Entrar novamente</a></div>;
  return <div className="flex min-h-screen items-center justify-center bg-background"><Loader2 className="h-8 w-8 animate-spin text-primary" /><span className="sr-only">Carregando painel</span></div>;
};

const NativeStartupRedirect = () => {
  const location = useLocation();
  const { user, sessionReady } = useAuth();
  const search = location.search || window.location.search;
  const rememberedSlug = readFallbackTenantSlug();
  const startupBranding = readStartupBranding();
  const cachedTenant = rememberedSlug ? readTenantBrandingCache(rememberedSlug) : null;
  const startupLogo = cachedTenant?.logo_url ?? startupBranding?.logo_url ?? null;
  const startupName = cachedTenant?.nome ?? startupBranding?.nome ?? null;

  if (!sessionReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 bg-background px-6">
        {startupLogo ? (
          <>
            <img
              src={startupLogo}
              alt={startupName || "Coach"}
              className="h-24 w-auto max-w-[220px] object-contain"
            />
            {startupName ? (
              <p className="font-display text-sm uppercase tracking-[0.25em] text-muted-foreground">
                {startupName}
              </p>
            ) : null}
          </>
        ) : (
          <img src={DEFAULT_LOGO} alt="AlphaCoach" className="h-20 w-20 object-contain" />
        )}
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="sr-only">Carregando...</span>
      </div>
    );
  }

  if (user) return <IndexRedirect />;

  return <Navigate to={buildTenantLoginPath(search)} replace />;
};

/**
 * O app já está publicado nas lojas (App Store + Google Play).
 * Suprime o prompt nativo de instalação PWA do Chrome/Edge para não
 * confundir o usuário com uma opção de "instalar" concorrente.
 */
const SuppressPwaInstallPrompt = () => {
  useEffect(() => {
    const onBIP = (e: Event) => e.preventDefault();
    window.addEventListener("beforeinstallprompt", onBIP);
    return () => window.removeEventListener("beforeinstallprompt", onBIP);
  }, []);
  return null;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <GlobalErrorBoundary>
      <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <BrandingProvider>
            <SplashScreen />
            <SuppressPwaInstallPrompt />
            
            <PushNotificationManager />
            <AthleteWriteSync />
            <PortraitLock />
            <Routes>
            {/* Redirecionamentos de Raiz */}
             <Route path="/" element={<IndexRedirect />} />
             <Route path="/site" element={<Landing />} />
             <Route path="/site/apresentacao" element={<Suspense fallback={<div className="min-h-screen bg-background" />}><ApresentacaoParceria /></Suspense>} />
             <Route path="/marketplace" element={<Navigate to="/" replace />} />
             <Route path="/atleta" element={<AtletaEntry />} />

            <Route path="/seja-coach" element={<SejaCoach />} />
            <Route path="/login" element={<Login />} />
            <Route path="/site/login" element={<SiteLogin />} />
            <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
            <Route path="/politica-de-privacidade" element={<PoliticaPrivacidade />} />
             <Route path="/checkout/sucesso" element={<CheckoutSucesso />} />
             <Route path="/suporte" element={<Suporte />} />
            <Route path="/support" element={<Navigate to="/suporte" replace />} />
            <Route path="/privacy" element={<Navigate to="/politica-de-privacidade" replace />} />

            {/* Site admin (painel do coach, isolado do app) */}
            <Route path="/site/admin" element={<SiteAdminLayout />}>
              <Route index element={<Navigate to="/site/admin/dashboard" replace />} />
              <Route path="dashboard" element={<SiteAdminDashboard />} />
              <Route path="meu-negocio" element={<SiteAdminMeuNegocio />} />
              <Route path="despesas" element={<SiteAdminDespesas />} />
              <Route path="resumo/:tema" element={<SiteAdminResumoDetalhe />} />
              <Route path="alunos" element={<SiteAdminAlunos />} />
              <Route path="alunos/novo" element={<SiteAdminNovoAluno />} />
              <Route path="link-divulgacao" element={<LinkDivulgacaoContent />} />
              <Route path="treinos" element={<SiteAdminMontarTreino />} />
              <Route path="videos-tecnicos" element={<SiteAdminVideosTecnicos />} />
              <Route path="biblioteca" element={<Biblioteca />} />
              <Route path="base-conhecimento" element={<SiteAdminBaseConhecimento />} />
              <Route path="dieta" element={<SiteAdminMontarDieta />} />
              <Route path="avaliacao-fisica" element={<SiteAdminAvaliacaoFisica />} />
              <Route path="metricas" element={<SiteAdminMetricas />} />
              <Route path="saude-lesoes" element={<SiteAdminSaudeLesoes />} />

              <Route path="agenda" element={<SiteAdminPlaceholder icon={CalendarIcon} title="Agenda" description="Em breve: agenda de aulas presenciais e online." />} />
              <Route path="ferramentas" element={<SiteAdminFerramentas />} />
              <Route path="aparencia" element={<SiteAdminAparencia />} />
              <Route path="landing" element={<SiteAdminLandingEditor />} />
              <Route path="faturamento" element={<SiteAdminFinanceiro />} />
              <Route path="planos" element={<SiteAdminPlanos />} />
              <Route path="minha-conta" element={<SiteAdminMinhaConta />} />
              <Route path="meu-perfil" element={<SiteAdminMeuPerfil />} />
              <Route path="integracao-ia" element={<SiteAdminIntegracaoIA />} />
              <Route path="api" element={<SiteAdminApiExterna />} />
              <Route path="coaches" element={<SiteAdminCoaches />} />
              <Route path="vips" element={<SiteAdminVips />} />

              <Route path="suporte" element={<SiteAdminSuporte />} />
              <Route path="ct/camps" element={<SiteAdminCtCamps />} />
              <Route path="box" element={<Navigate to="/site/admin/box/programacao" replace />} />
              <Route path="box/turmas" element={<BoxTurmas />} />
              <Route path="box/programacao" element={<BoxProgramacao />} />
              <Route path="box/resultados" element={<BoxResultados />} />
              <Route path="ct/dojo" element={<SiteAdminCtDojo />} />
              <Route path="ct/nutricao" element={<SiteAdminCtNutricao />} />

              <Route path="resumo" element={<Navigate to="/site/admin/dashboard" replace />} />
            </Route>
            <Route path="/:slug/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/join/:token" element={<RedeemPlan />} />
            <Route path="/:slug/join/:token" element={<RedeemPlan />} />

            {/* Onboarding obrigatório */}
            <Route path="/onboarding" element={<RequireAuth><Onboarding /></RequireAuth>} />
            <Route path="/:slug/onboarding" element={<RequireAuth><Onboarding /></RequireAuth>} />


            {/* Admin AlphaCoach (super admin) */}
            <Route path="/admin/coaches" element={<RequireAuth requireRole="admin"><AdminCoaches /></RequireAuth>} />
            <Route path="/admin/debug-push" element={<RequireAuth requireRole="admin"><AdminDebugPush /></RequireAuth>} />

            {/* Landing pública do coach (Vendas) */}
            <Route path="/:slug" element={<TenantLanding />} />
            <Route path="/:slug/site" element={<TenantLanding />} />


            {/* App do aluno */}
            <Route path="/index.html" element={<NativeStartupRedirect />} />
            <Route path="/index" element={<NativeStartupRedirect />} />
            <Route path="/:slug/index" element={<NativeStartupRedirect />} />

            <Route
              path="/:slug/app"
              element={
                <RequireAuth checkTenant>
                  <SubscriptionGuard>
                    <AlunoLayout />
                  </SubscriptionGuard>
                </RequireAuth>
              }
            >
              <Route index element={<AlunoHome />} />
              <Route path="treino" element={<Treino />} />
              <Route path="dieta" element={<Dieta />} />
              <Route path="evolucao" element={<Evolucao />} />
              <Route path="evolucao/comparar" element={<CompararEvolucao />} />
              <Route path="clinica" element={<Clinica />} />
              <Route path="analise-postural" element={<AnalisePostural />} />
              <Route path="dr-ia" element={<DrIA />} />
              <Route path="comunidade" element={<Comunidade />} />
              <Route path="perfil" element={
                <Suspense fallback={
                  <div className="min-h-[50vh] flex items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  </div>
                }>
                  <Perfil />
                </Suspense>
              } />
              <Route path="anamnese" element={<Anamnese />} />
              <Route path="controle" element={<ControleCentral />} />
              <Route path="parceiros" element={<Parceiros />} />
              <Route path="biblioteca" element={<Biblioteca />} />
              <Route path="carta" element={<Carta />} />
              <Route path="presencial" element={<Scheduling />} />
              <Route path="ct" element={<AlunoCtHome />} />
              <Route path="box" element={<BoxHome />} />
            </Route>


            {/* Painel do coach */}
            <Route path="/:slug/atleta" element={<AtletaAccountGuard><RequireAuth checkTenant><SubscriptionGuard><AlunoLayout panel /></SubscriptionGuard></RequireAuth></AtletaAccountGuard>}>
              <Route index element={<AtletaDashboard />} />
              <Route path="treino" element={<Navigate to="../metricas" replace />} />
              <Route path="metricas" element={<AtletaMetricas />} />
              <Route path="dieta" element={<AtletaDieta />} />
              <Route path="evolucao" element={<Navigate to="../metricas" replace />} />
              <Route path="evolucao/comparar" element={<Navigate to="../../metricas" replace />} />
              <Route path="perfil" element={<AtletaConta />} />
              <Route path="carta" element={<Navigate to="../metricas" replace />} />
              <Route path="presencial" element={<Scheduling />} />
              <Route path="anamnese" element={<Anamnese />} />
              <Route path="*" element={<Navigate to=".." relative="path" replace />} />
            </Route>
            <Route path="/:slug/admin" element={<SlugRedirect to="app/controle" />} />
            <Route path="/:slug/admin/controle" element={<SlugRedirect to="app/controle" />} />
            <Route path="/:slug/admin/atletas" element={<RequireAuth requireRole="coach" checkTenant><MeusAtletas /></RequireAuth>} />
            <Route path="/:slug/admin/link-divulgacao" element={<RequireAuth requireRole="coach" checkTenant><LinkDivulgacao /></RequireAuth>} />
            <Route path="/:slug/admin/aparencia" element={<RequireAuth requireRole="coach" checkTenant><AdminPanel /></RequireAuth>} />
            <Route path="/:slug/admin/montar-treino" element={<RequireAuth requireRole="coach" checkTenant><AdminMontarTreino /></RequireAuth>} />
            <Route path="/:slug/admin/montar-dieta" element={<RequireAuth requireRole="coach" checkTenant><AdminMontarDieta /></RequireAuth>} />
            <Route path="/:slug/admin/atleta/:atletaId" element={<RequireAuth requireRole="coach" checkTenant><AtletaDetalhe /></RequireAuth>} />
            <Route path="/:slug/admin/atleta/:atletaId/evolucao" element={<RequireAuth requireRole="coach" checkTenant><AtletaEvolucao /></RequireAuth>} />
            <Route path="/:slug/admin/atleta/:atletaId/carta" element={<RequireAuth requireRole="coach" checkTenant><AtletaCarta /></RequireAuth>} />
            <Route path="/:slug/admin/base-conhecimento" element={<RequireAuth requireRole="coach" checkTenant><AdminBaseConhecimento /></RequireAuth>} />
            <Route path="/:slug/admin/vlogs" element={<RequireAuth requireRole="coach" checkTenant><AdminVlogs /></RequireAuth>} />
            <Route path="/:slug/admin/videos-tecnicos" element={<RequireAuth requireRole="coach" checkTenant><AdminVideosTecnicos /></RequireAuth>} />
            <Route path="/:slug/admin/agenda-presencial" element={<RequireAuth requireRole="coach" checkTenant><AdminAgendaPresencial /></RequireAuth>} />
            <Route path="/:slug/admin/faturamento" element={<RequireAuth requireRole="coach" checkTenant><AdminFaturamento /></RequireAuth>} />
            <Route path="/:slug/admin/hub" element={<RequireAuth requireRole="coach" checkTenant><Hub /></RequireAuth>} />
            <Route path="/:slug/admin/dashboard" element={<RequireAuth requireRole="coach" checkTenant><CoachDashboard /></RequireAuth>} />
            <Route path="/:slug/app/ct/dojo-admin" element={<RequireAuth requireRole="coach" checkTenant><CtDojoAdmin /></RequireAuth>} />

            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrandingProvider>
      </AuthProvider>
      </BrowserRouter>
      </TooltipProvider>
    </GlobalErrorBoundary>
  </QueryClientProvider>
);

export default App;
