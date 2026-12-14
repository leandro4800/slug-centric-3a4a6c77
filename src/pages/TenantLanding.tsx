import { useEffect, useState, type CSSProperties } from "react";
import { useParams, Link, useNavigate, useSearchParams, Navigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { splitHeadline } from "@/lib/coach-landing";
import { StoreBadges } from "@/components/StoreBadges";
import {
  Check,
  BadgeCheck,
  Dumbbell,
  Apple,
  LineChart,
  Brain,
  ShieldCheck,
  Smartphone,
  Star,
  Quote,
  Target,
  Trophy,
  MessageCircle,
} from "lucide-react";
import { formatBRL } from "@/lib/body-metrics";
import { blocksExternalPayments, isNativeApp } from "@/lib/native-platform";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Loader2, KeyRound } from "lucide-react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import cardTreino from "@/assets/card-treino.jpg";
import cardDieta from "@/assets/card-dieta.jpg";
import cardEvolucao from "@/assets/card-evolucao.jpg";
import macroHero from "@/assets/macro-hero.jpg";
import alphaLandingHero from "@/assets/alpha-landing-hero.png.asset.json";


interface Tenant {
  id: string;
  slug: string;
  nome: string;
  tagline: string | null;
  bio: string | null;
  foto_url: string | null;
  hero_url: string | null;
  especialidades: string[] | null;
  status: string;
  stripe_onboarding_completed?: boolean;
  cidade: string | null;
  estado: string | null;
  permite_aula_avulsa: boolean | null;
  preco_aula_avulsa: number | null;
  free_access?: boolean | null;
}
interface Plano {
  id: string;
  nome: string;
  descricao: string | null;
  preco_centavos: number;
  intervalo: "mensal" | "trimestral" | "semestral" | "anual";
  ordem: number;
  stripe_price_id: string | null;
}

const intervaloLabel = {
  mensal: "/mês",
  trimestral: "/trimestre",
  semestral: "/semestre",
  anual: "/ano",
};

const TENANT_PUBLIC_COLUMNS =
  "id, slug, nome, tagline, bio, foto_url, hero_url, especialidades, status, cidade, estado, permite_aula_avulsa, preco_aula_avulsa, free_access, app_preview_url";


const FEATURES = [
  {
    img: cardTreino,
    icon: Dumbbell,
    title: "Treinos Inteligentes",
    desc: "Periodização adaptativa: cargas, séries e técnicas ajustadas automaticamente ao seu nível e evolução.",
  },
  {
    img: cardDieta,
    icon: Apple,
    title: "Dieta Personalizada",
    desc: "Cardápio com macros calculados pelo seu objetivo. Substitua alimentos com 1 toque, sem perder a meta.",
  },
  {
    img: cardEvolucao,
    icon: LineChart,
    title: "Evolução Visual",
    desc: "Fotos, medidas e gráficos lado a lado. Acompanhe ganho de massa, perda de gordura e PRs em tempo real.",
  },
  {
    img: macroHero,
    icon: Brain,
    title: "IA 24/7",
    desc: "Tire dúvida de treino, troca de exercício ou ajuste de dieta a qualquer hora — direto no app.",
  },
];

const TESTIMONIALS = [
  {
    nome: "Ricardo M.",
    detail: "12kg em 5 meses",
    text: "Nunca consegui manter dieta. O app simplifica tanto que vira hábito. Os treinos parecem feitos pra mim mesmo.",
  },
  {
    nome: "Juliana S.",
    detail: "Recomp em 4 meses",
    text: "A evolução em fotos lado a lado me motiva todo dia. Os ajustes de treino e dieta parecem feitos sob medida.",
  },
  {
    nome: "André T.",
    detail: "+18kg supino em 3 meses",
    text: "Os ajustes automáticos de carga são absurdos. A IA responde dúvida de execução na hora — parece coach pessoal.",
  },
  {
    nome: "Camila R.",
    detail: "BF 28% → 19%",
    text: "Já testei 3 apps. Esse é outro nível. As substituições de refeição salvam quando estou na rua.",
  },
];

const FAQ_BASE = [
  {
    q: "Posso cancelar quando quiser?",
    a: "Sim. O cancelamento é feito direto no app, em 2 toques. Você mantém acesso até o fim do período pago.",
  },
  {
    q: "Funciona em iPhone e Android?",
    a: "Sim, o app está disponível nas lojas Apple e Google, além de funcionar no navegador.",
  },
  {
    q: "Preciso já ter experiência com academia?",
    a: "Não. Os treinos se adaptam do iniciante ao avançado, com vídeo demonstrativo e explicação de execução para cada exercício.",
  },
  {
    q: "Os planos de dieta consideram alergias e restrições?",
    a: "Sim. Você informa restrições no cadastro e a dieta exclui automaticamente. Pode substituir qualquer refeição também.",
  },
];

export default function TenantLanding() {
  const { slug } = useParams<{ slug: string }>();
  // No app nativo nunca exibimos a landing de vendas do coach.
  if (isNativeApp()) {
    return <Navigate to={slug ? `/${slug}/login` : "/"} replace />;
  }
  return <TenantLandingContent />;
}

function TenantLandingContent() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasSubscription, setHasSubscription] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherLoading, setVoucherLoading] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [freeName, setFreeName] = useState("");
  const [freeEmail, setFreeEmail] = useState("");
  const iosBlocksPayments = blocksExternalPayments();
  const coachImage = tenant?.foto_url || tenant?.hero_url || null;
  const heroImage = tenant?.hero_url || tenant?.foto_url || alphaLandingHero.url;

  const faqItems = [
    {
      q: "Como funciona a assinatura?",
      a: iosBlocksPayments
        ? "No app iOS, solicite um código de acesso ao seu coach. A assinatura com pagamento online está disponível em alpha-coach.app pelo navegador."
        : "Você escolhe um plano, faz o pagamento pelo checkout seguro e libera acesso total ao app do coach imediatamente. Sem letra miúda.",
    },
    ...FAQ_BASE,
  ];

  const handleCheckout = async (plano_id: string) => {
    if (blocksExternalPayments()) {
      toast({
        title: "Assinatura pelo site",
        description: "No app iOS, peça ao seu coach um código de acesso ou assine pelo navegador em alpha-coach.app.",
      });
      setVoucherOpen(true);
      return;
    }
    setCheckoutLoading(plano_id);
    try {
      const { data, error } = await supabase.functions.invoke("stripe-checkout", {
        body: { plano_id, type: "subscription" },
      });
      if (error) throw error;
      if (!data?.url) throw new Error("URL de checkout não retornada");
      window.location.href = data.url;
    } catch (e: any) {
      toast({ title: "Erro ao iniciar checkout", description: e.message, variant: "destructive" });
      setCheckoutLoading(null);
    }
  };

  const buildFreePassword = (nome: string) => {
    const first = nome
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().trim().split(/\s+/)[0].replace(/[^a-z0-9]/g, "");
    return `${first || "aluno"}2026`;
  };

  const handleJoinFree = async () => {
    // Se ainda não está logado, cria a conta com padrão nome+2026
    if (!user) {
      const nome = freeName.trim();
      const email = freeEmail.trim().toLowerCase();
      if (!nome || !email) {
        toast({ title: "Preencha nome e e-mail", variant: "destructive" });
        return;
      }
      setCheckoutLoading("__free__");
      const password = buildFreePassword(nome);
      try {
        // Cria a conta pelo backend (service role) para não depender do e-mail
        // de confirmação do Supabase, que tem rate limit baixo e derrubava o
        // cadastro com "email rate limit exceeded".
        const { data: signupData, error: signupErr } = await supabase.functions.invoke(
          "landing-signup",
          { body: { email, nome, slug: tenant?.slug || slug, password } },
        );
        if (signupErr) throw signupErr;
        if (!(signupData as any)?.ok) throw new Error((signupData as any)?.error || "Falha ao criar conta");


        // Tenta logar imediatamente (funciona se e-mail já confirmado ou signup auto-loga)
        const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
        if (signInErr) {
          toast({
            title: "Conta criada!",
            description: `Sua senha é: ${password}. Enviamos também por e-mail. Faça login para continuar.`,
          });
          sessionStorage.setItem("pending_free_join", slug || "");
          navigate(`/${slug}/login`);
          setCheckoutLoading(null);
          return;
        }
        toast({
          title: "Conta criada!",
          description: `Senha: ${password}. Enviamos os dados de acesso para o seu e-mail.`,
        });

      } catch (e: any) {
        toast({ title: "Erro ao criar conta", description: e.message, variant: "destructive" });
        setCheckoutLoading(null);
        return;
      }
    } else {
      setCheckoutLoading("__free__");
    }
    try {
      const { data, error } = await supabase.functions.invoke("join-free-tenant", {
        body: { tenant_slug: slug },
      });
      if (error) throw error;
      if (!(data as any)?.ok) throw new Error((data as any)?.error || "Falha ao liberar acesso");
      toast({ title: "Acesso liberado!", description: "Bem-vindo(a) 🎉" });
      navigate(`/${slug}/app`, { replace: true });
    } catch (e: any) {
      toast({ title: "Erro ao entrar", description: e.message, variant: "destructive" });
      setCheckoutLoading(null);
    }
  };


  const handleRedeemVoucher = async (codeOverride?: string) => {
    const code = (codeOverride || voucherCode).trim();
    if (!code) {
      toast({ title: "Digite o código", variant: "destructive" });
      return;
    }
    if (!user) {
      sessionStorage.setItem("pending_voucher", code);
      navigate(`/${slug}/login`);
      return;
    }
    setVoucherLoading(true);
    try {
      const { data, error } = await supabase.rpc("redeem_voucher", { _code: code });
      if (error) throw error;
      const result = data as { ok: boolean; error?: string };
      if (!result?.ok) {
        const msg =
          result?.error === "invalid_code"
            ? "Código inválido"
            : result?.error === "already_used"
              ? "Código já utilizado"
              : result?.error === "expired"
                ? "Código expirado"
                : result?.error === "not_authenticated"
                  ? "Faça login primeiro"
                  : "Não foi possível resgatar o código";
        toast({ title: msg, variant: "destructive" });
        return;
      }
      toast({ title: "Acesso liberado!", description: "Redirecionando para o app..." });
      setVoucherOpen(false);
      sessionStorage.removeItem("pending_voucher");
      if (searchParams.has("voucher") || searchParams.has("codigo")) {
        searchParams.delete("voucher");
        searchParams.delete("codigo");
        setSearchParams(searchParams, { replace: true });
      }
      setTimeout(() => window.location.assign(`/${slug}/app`), 800);
    } catch (e: any) {
      toast({ title: "Erro", description: e.message, variant: "destructive" });
    } finally {
      setVoucherLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("confirmed") === "1") {
      toast({
        title: "E-mail confirmado!",
        description: "Acesse o app para começar.",
      });
      const url = new URL(window.location.href);
      url.searchParams.delete("confirmed");
      window.history.replaceState({}, "", url.toString());
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [slug]);

  useEffect(() => {
    if (!loading && user && !hasSubscription) {
      const isVoucherRequested = searchParams.get("voucher") === "1";
      const pendingCode = sessionStorage.getItem("pending_voucher");
      const pendingFree = sessionStorage.getItem("pending_free_join");
      if (pendingFree && pendingFree === slug && tenant?.free_access) {
        sessionStorage.removeItem("pending_free_join");
        void handleJoinFree();
      } else if (isVoucherRequested) {
        setVoucherOpen(true);
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("voucher");
        setSearchParams(nextParams, { replace: true });
      } else if (pendingCode && pendingCode !== "1") {
        void handleRedeemVoucher(pendingCode);
      }
    }
  }, [loading, user, hasSubscription, searchParams, navigate, slug, tenant?.free_access]);


  const load = async () => {
    if (!slug) return;
    setLoading(true);

    const { data: { user: currentUser } } = await supabase.auth.getUser();
    setUser(currentUser);

    const temCodigo = searchParams.get("codigo") !== null || searchParams.get("voucher") !== null;
    if (temCodigo && !currentUser) {
      navigate(`/${slug}/login`, { replace: true });
      return;
    }

    const { data: t } = await supabase
      .from("tenants")
      .select(TENANT_PUBLIC_COLUMNS)
      .eq("slug", slug)
      .maybeSingle();
    setTenant(t as Tenant);

    if (t) {
      if (currentUser) {
        const { data: sub } = await supabase
          .from("assinaturas")
          .select("status")
          .eq("aluno_id", currentUser.id)
          .eq("tenant_id", t.id)
          .in("status", ["active", "trialing"])
          .maybeSingle();

        setHasSubscription(!!sub);
        const previewMode = searchParams.get("preview") !== null;
        if (sub && !previewMode) {
          navigate(`/${slug}/app`, { replace: true });
          return;
        }
      }

      const { data: p } = await supabase
        .from("planos")
        .select("id, nome, descricao, preco_centavos, intervalo, ordem, stripe_price_id")
        .eq("tenant_id", t.id)
        .eq("ativo", true)
        .order("ordem");
      setPlanos((p as Plano[]) ?? []);

      // Convite do coach: ?plano=<id> destaca e rola até o plano indicado
      const planoParam = searchParams.get("plano");
      if (planoParam && (p as Plano[] | null)?.some((pl) => pl.id === planoParam)) {
        setTimeout(() => {
          document.getElementById("planos")?.scrollIntoView({ behavior: "smooth" });
        }, 400);
      }

    }
    setLoading(false);
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-foreground font-display uppercase tracking-widest">
        Carregando...
      </div>
    );
  }
  if (!tenant || tenant.status !== "approved") {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-background text-center">
        <h1 className="font-display text-4xl uppercase">Coach indisponível</h1>
        <Link to="/site">
          <Button>Voltar para o site</Button>
        </Link>
      </div>
    );
  }

  const goTo = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  const tagline = tenant.tagline?.trim() || "";
  const taglineIsHeadline = tagline.length > 0 && tagline.length <= 60;
  const [headA, headB] = splitHeadline(taglineIsHeadline ? tagline : "Seu treino. Sua evolução.");
  const heroText =
    !taglineIsHeadline && tagline
      ? tagline
      : `Treino, dieta e evolução acompanhados por ${tenant.nome.trim()}, direto no app.`;
  const local = [tenant.cidade, tenant.estado].filter(Boolean).join(" · ");
  const tickerItems =
    tenant.especialidades && tenant.especialidades.length > 0
      ? tenant.especialidades
      : FEATURES.map((f) => f.title);
  const arcName = tenant.nome.toUpperCase().slice(0, 24);
  const arcSide = (tenant.cidade || "Coach verificado").toUpperCase().slice(0, 22);
  const primaryAction = () => (iosBlocksPayments ? setVoucherOpen(true) : goTo("planos"));
  const primaryLabel = iosBlocksPayments
    ? "Tenho código"
    : tenant.free_access
      ? "Entrar grátis"
      : "Quero ser aluno";

  const quickLinks: {
    key: string;
    icon: typeof Dumbbell;
    title: string;
    sub: string;
    onClick: () => void;
    featured?: boolean;
  }[] = [
    {
      key: "aluno",
      icon: iosBlocksPayments ? KeyRound : Dumbbell,
      title: iosBlocksPayments
        ? "Tenho código de acesso"
        : tenant.free_access
          ? "Entrar grátis"
          : `Quero ser aluno de ${tenant.nome}`,
      sub: iosBlocksPayments
        ? "Use o código enviado pelo seu coach"
        : tenant.free_access
          ? "Crie sua conta e libere o app agora"
          : "Veja os planos e comece hoje",
      onClick: primaryAction,
      featured: true,
    },
    {
      key: "app",
      icon: Smartphone,
      title: "Conhecer o app",
      sub: "Treino, dieta e evolução em um só lugar",
      onClick: () => goTo("features"),
    },
    ...(tenant.bio
      ? [
          {
            key: "sobre",
            icon: Trophy,
            title: "Sobre o coach",
            sub: "O método e os focos do trabalho",
            onClick: () => goTo("sobre"),
          },
        ]
      : []),
    {
      key: "como",
      icon: Target,
      title: "Como funciona",
      sub: "Do cadastro ao primeiro treino",
      onClick: () => goTo("como"),
    },
    ...(!iosBlocksPayments
      ? [
          {
            key: "codigo",
            icon: KeyRound,
            title: "Tenho código de acesso",
            sub: "Resgate o código enviado pelo coach",
            onClick: () => setVoucherOpen(true),
          },
        ]
      : []),
    {
      key: "login",
      icon: ShieldCheck,
      title: "Já sou aluno",
      sub: "Entrar no app",
      onClick: () => navigate(`/${slug}/login`),
    },
    {
      key: "duvidas",
      icon: MessageCircle,
      title: "Dúvidas frequentes",
      sub: "Cancelamento, aparelhos e restrições",
      onClick: () => goTo("duvidas"),
    },
  ];

  return (
    <div className="coach-site min-h-screen">
      {/* ===== NAV ===== */}
      <header className="cl-nav">
        <div className="cl-nav-inner">
          <button type="button" className="cl-brand" onClick={() => goTo("topo")}>
            {coachImage && <img src={coachImage} alt="" />}
            <span>{tenant.nome}</span>
          </button>
          <nav aria-label="Seções do site">
            {tenant.bio && (
              <button type="button" onClick={() => goTo("sobre")}>Sobre</button>
            )}
            <button type="button" onClick={() => goTo("features")}>O app</button>
            <button type="button" onClick={() => goTo("como")}>Como funciona</button>
            <button type="button" onClick={() => goTo("planos")}>Planos</button>
            <button type="button" onClick={() => goTo("duvidas")}>Dúvidas</button>
          </nav>
          <button type="button" className="cl-pill" onClick={primaryAction}>
            {primaryLabel}
          </button>
        </div>
      </header>

      <button type="button" className="cl-notice" onClick={() => setVoucherOpen(true)}>
        <span className="cl-notice-dot" aria-hidden="true" />
        <span>
          <b>Recebeu um código do coach?</b>
        </span>
        <span className="cl-notice-action">Resgatar acesso</span>
      </button>

      {/* ===== HERO ===== */}
      <section id="topo" className="cl-hero" aria-label={`Links de ${tenant.nome}`}>
        <div className="cl-glow" aria-hidden="true" />
        <div className="cl-sparks" aria-hidden="true">
          {Array.from({ length: 14 }).map((_, i) => (
            <i key={i} style={{ "--i": i } as CSSProperties} />
          ))}
        </div>

        <div className="cl-wrap">
          <div className="cl-emblem">
            <svg className="cl-emblem-ring" viewBox="0 0 600 600" aria-hidden="true">
              <defs>
                <linearGradient id="cl-steel" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#F2F2F0" />
                  <stop offset=".5" stopColor="#9DA1A5" />
                  <stop offset="1" stopColor="#55595D" />
                </linearGradient>
                <path id="cl-arc-right" d="M 413.1,74.7 A 252,252 0 0 1 413.1,525.3" />
                <path id="cl-arc-left" d="M 186.9,525.3 A 252,252 0 0 1 186.9,74.7" />
              </defs>
              <circle cx="300" cy="300" r="294" fill="none" stroke="url(#cl-steel)" strokeWidth="3" />
              <circle className="cl-ring-accent" cx="300" cy="300" r="234" fill="none" strokeWidth="5" />
              <circle cx="300" cy="300" r="224" fill="none" stroke="#55595D" strokeWidth="1" />
              <g className="cl-arc-text">
                <text>
                  <textPath href="#cl-arc-right" startOffset="50%" textAnchor="middle">
                    {arcName}
                  </textPath>
                </text>
                <text>
                  <textPath href="#cl-arc-left" startOffset="50%" textAnchor="middle">
                    {arcSide}
                  </textPath>
                </text>
              </g>
              {[
                [390.3, 51.9],
                [390.3, 548.1],
                [209.7, 548.1],
                [209.7, 51.9],
              ].map(([cx, cy]) => (
                <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="8" fill="url(#cl-steel)" />
              ))}
            </svg>
            {coachImage ? (
              <img className="cl-emblem-photo" src={coachImage} alt={tenant.nome} />
            ) : (
              <div className="cl-emblem-photo cl-emblem-initial" aria-hidden="true">
                {tenant.nome.trim().charAt(0).toUpperCase()}
              </div>
            )}
          </div>

          <p className="cl-name">
            {tenant.nome}
            <BadgeCheck aria-label="Coach verificado" />
          </p>

          <h1 className="cl-title">
            <span className="cl-steel">{headA}</span>
            {headB && <span className="cl-accent">{headB}</span>}
          </h1>

          <p className="cl-text">{heroText}</p>
          {local && <p className="cl-local">{local}</p>}

          <ul className="cl-stats">
            {[
              { v: "24/7", l: "IA disponível" },
              { v: "Sem", l: "Fidelidade" },
              { v: "iOS · Android", l: "Apps nativos" },
            ].map((s) => (
              <li key={s.l}>
                <b>{s.v}</b>
                <span>{s.l}</span>
              </li>
            ))}
          </ul>

          <ul className="cl-links">
            {quickLinks.map((l) => {
              const Icon = l.icon;
              return (
                <li key={l.key}>
                  <button
                    type="button"
                    onClick={l.onClick}
                    className={`cl-link ${l.featured ? "cl-link-featured" : ""}`}
                  >
                    <span className="cl-link-icon">
                      <Icon />
                    </span>
                    <span className="cl-link-text">
                      <b>{l.title}</b>
                      <small>{l.sub}</small>
                    </span>
                    <span className="cl-link-arrow" aria-hidden="true">›</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="cl-stores">
            <p className="cl-eyebrow">Baixe o app</p>
            <StoreBadges size="sm" className="justify-center gap-2" />
          </div>
        </div>
      </section>

      {/* ===== FAIXA ===== */}
      <div className="cl-ticker" aria-hidden="true">
        <div className="cl-ticker-track">
          {[0, 1, 2, 3].map((n) =>
            tickerItems.map((item) => (
              <span key={`${n}-${item}`}>
                {item} <i>✦</i>
              </span>
            )),
          )}
        </div>
      </div>

      {/* ===== SOBRE O COACH ===== */}
      {tenant.bio && (() => {
        const raw = tenant.bio.replace(/\s+/g, " ").trim();
        const parts = raw.split("*").map((p) => p.trim()).filter(Boolean);
        const bullets = parts.filter((p) => p.length > 0 && p.length < 80);
        const longs = parts.filter((p) => p.length >= 80);
        const intro = longs[0] || parts[0] || "";
        const closing = longs.slice(1).join(" ").trim();
        return (
          <section id="sobre" className="cl-section">
            <div className="cl-container cl-narrow">
              <div className="cl-head">
                <p className="cl-eyebrow">Sobre o coach</p>
                <h2 className="cl-h2">
                  <span className="cl-steel">O método por trás</span>{" "}
                  <span className="cl-accent">dos resultados</span>
                </h2>
              </div>

              {intro && (
                <div className="cl-card cl-quote">
                  <Quote />
                  <p>{intro}</p>
                </div>
              )}

              {bullets.length > 0 && (
                <>
                  <p className="cl-eyebrow cl-center cl-gap">Focos do trabalho</p>
                  <ul className="cl-focus">
                    {bullets.map((b, i) => (
                      <li key={i} className="cl-link cl-static">
                        <span className="cl-link-icon">
                          <Target />
                        </span>
                        <span className="cl-link-text">
                          <b>{b}</b>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {closing && (
                <div className="cl-card cl-quote cl-quote-accent">
                  <MessageCircle />
                  <p>{closing}</p>
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {/* ===== FEATURES ===== */}
      <section id="features" className="cl-section cl-section-alt">
        <div className="cl-container">
          <div className="cl-head">
            <p className="cl-eyebrow">O que você recebe</p>
            <h2 className="cl-h2">
              <span className="cl-steel">Tudo em</span>{" "}
              <span className="cl-accent">um único app</span>
            </h2>
            <p className="cl-sub">
              Treino, dieta e evolução integrados, com IA para ajustar tudo conforme você evolui.
            </p>
          </div>

          <Carousel opts={{ align: "start", loop: true }} className="mt-10">
            <CarouselContent className="-ml-4">
              {FEATURES.map((f) => {
                const Icon = f.icon;
                return (
                  <CarouselItem key={f.title} className="basis-[85%] pl-4 md:basis-1/2 lg:basis-1/3">
                    <article className="cl-card cl-feature">
                      <div className="cl-feature-media">
                        <img src={f.img} alt={f.title} loading="lazy" />
                        <span className="cl-link-icon">
                          <Icon />
                        </span>
                      </div>
                      <div className="cl-feature-body">
                        <h3>{f.title}</h3>
                        <p>{f.desc}</p>
                      </div>
                    </article>
                  </CarouselItem>
                );
              })}
            </CarouselContent>
            <CarouselPrevious className="hidden md:flex" />
            <CarouselNext className="hidden md:flex" />
          </Carousel>
        </div>
      </section>

      {/* ===== COMO FUNCIONA ===== */}
      <section id="como" className="cl-section">
        <div className="cl-container cl-how">
          <div>
            <div className="cl-head cl-head-left">
              <p className="cl-eyebrow">Como funciona</p>
              <h2 className="cl-h2">
                <span className="cl-steel">Do cadastro ao</span>{" "}
                <span className="cl-accent">primeiro treino</span>
              </h2>
            </div>
            <ol className="cl-steps">
              {[
                {
                  n: "01",
                  t: iosBlocksPayments ? "Resgate seu código" : "Assine um plano",
                  d: iosBlocksPayments
                    ? "Solicite ao seu coach um código de acesso ou assine pelo navegador em alpha-coach.app."
                    : "Escolha o plano que combina com você, faça o checkout seguro e libere acesso total ao app imediatamente.",
                },
                {
                  n: "02",
                  t: "Conte seu objetivo",
                  d: "Anamnese rápida: objetivo, restrições, frequência. A IA monta treino e dieta sob medida.",
                },
                {
                  n: "03",
                  t: "Treine e evolua",
                  d: "App te guia em cada série, cada refeição, cada check-in. Ajustes acontecem automaticamente.",
                },
              ].map((s) => (
                <li key={s.n}>
                  <span className="cl-step-n">{s.n}</span>
                  <div>
                    <h3>{s.t}</h3>
                    <p>{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="cl-phone-wrap">
            <div className="cl-phone">
              <img
                src={(tenant as any)?.app_preview_url || coachImage || cardTreino}
                alt={`App do ${tenant.nome}`}
                loading="lazy"
              />
              <div className="cl-phone-shade" />
              <div className="cl-phone-caption">
                <span>Perfil do coach</span>
                <b>{tenant.nome}</b>
                {tenant.tagline && <small>{tenant.tagline}</small>}
              </div>
            </div>
            <p className="cl-eyebrow cl-center">App personalizado do {tenant.nome}</p>
          </div>
        </div>
      </section>

      {/* ===== PLANOS ===== */}
      <section id="planos" className="cl-section cl-section-alt">
        <div className="cl-container">
          {tenant?.free_access ? (
            <div className="cl-card cl-free">
              <p className="cl-eyebrow">Acesso liberado · Fase de testes</p>
              <h2 className="cl-h2">
                <span className="cl-steel">Entrar</span> <span className="cl-accent">grátis</span>
              </h2>
              <p className="cl-sub">
                Este coach está com acesso 100% gratuito no momento. Crie sua conta e libere o app imediatamente, sem cartão.
              </p>
              {!user && (
                <div className="mx-auto mt-6 grid max-w-md gap-3 text-left">
                  <Input
                    placeholder="Seu nome completo"
                    value={freeName}
                    onChange={(e) => setFreeName(e.target.value)}
                  />
                  <Input
                    type="email"
                    placeholder="Seu melhor e-mail"
                    value={freeEmail}
                    onChange={(e) => setFreeEmail(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Sua senha será gerada automaticamente no padrão <strong>primeironome2026</strong> (ex.: joao2026) e enviada para o seu e-mail. Você pode trocá-la depois no perfil ou{" "}
                    <a href="/forgot-password" className="text-primary underline underline-offset-2">
                      redefinir sua senha aqui
                    </a>
                    .
                  </p>
                </div>
              )}
              <button
                type="button"
                className="cl-cta mt-6"
                disabled={!!checkoutLoading}
                onClick={handleJoinFree}
              >
                {checkoutLoading === "__free__" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Entrar grátis agora"
                )}
              </button>
              <div className="cl-code">
                <p>Tem um código do coach?</p>
                <button type="button" className="cl-ghost" onClick={() => setVoucherOpen(true)}>
                  <KeyRound /> Resgatar código
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="cl-head">
                <p className="cl-eyebrow">Sem fidelidade · Cancele quando quiser</p>
                <h2 className="cl-h2">
                  <span className="cl-steel">Escolha</span>{" "}
                  <span className="cl-accent">seu plano</span>
                </h2>
                <p className="cl-sub">
                  {iosBlocksPayments
                    ? "No app iOS, use o código de acesso fornecido pelo seu coach. Pagamentos online estão disponíveis em alpha-coach.app pelo navegador."
                    : "Acesso total ao app do coach com pagamento seguro. Sem fidelidade. Cancele quando quiser."}
                </p>
              </div>

              {planos.length === 0 ? (
                <p className="cl-sub cl-center mt-10">Nenhum plano disponível no momento.</p>
              ) : (
                <div className="cl-plans">
                  {planos.map((p, idx) => {
                    const sugerido = searchParams.get("plano") === p.id;
                    const destacado = sugerido || ((idx === 1 || planos.length === 1) && !searchParams.get("plano"));
                    return (
                      <article key={p.id} className={`cl-card cl-plan ${destacado ? "cl-plan-featured" : ""}`}>
                        {destacado && (
                          <span className="cl-tag">
                            {sugerido ? "Indicado pelo seu coach" : "Mais popular"}
                          </span>
                        )}
                        <h3>{p.nome}</h3>
                        {p.descricao && <p className="cl-plan-desc">{p.descricao}</p>}
                        <div className="cl-price">
                          <b>{formatBRL(p.preco_centavos)}</b>
                          <span>{intervaloLabel[p.intervalo]}</span>
                        </div>
                        <ul className="cl-checks">
                          {[
                            "Acesso imediato ao app",
                            "Treinos + dieta + IA 24/7",
                            "Evolução visual e métricas",
                            "Cancele quando quiser",
                          ].map((item) => (
                            <li key={item}>
                              <Check /> {item}
                            </li>
                          ))}
                        </ul>
                        {iosBlocksPayments ? (
                          <button type="button" className="cl-ghost cl-full" onClick={() => setVoucherOpen(true)}>
                            <KeyRound /> Resgatar código
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`cl-full ${destacado ? "cl-cta" : "cl-ghost"}`}
                            disabled={!!checkoutLoading}
                            onClick={() => handleCheckout(p.id)}
                          >
                            {checkoutLoading === p.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              "Assinar plano"
                            )}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="cl-code">
                <p>Tem um código de acesso do coach?</p>
                <button type="button" className="cl-ghost" onClick={() => setVoucherOpen(true)}>
                  <KeyRound /> Resgatar código
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      {/* ===== DEPOIMENTOS ===== */}
      <section className="cl-section">
        <div className="cl-container">
          <div className="cl-head">
            <p className="cl-eyebrow">Resultados reais</p>
            <h2 className="cl-h2">
              <span className="cl-steel">Quem treina,</span>{" "}
              <span className="cl-accent">transforma</span>
            </h2>
          </div>

          <Carousel opts={{ align: "start", loop: true }} className="mt-10">
            <CarouselContent className="-ml-4">
              {TESTIMONIALS.map((t) => (
                <CarouselItem key={t.nome} className="basis-[85%] pl-4 md:basis-1/2 lg:basis-1/3">
                  <article className="cl-card cl-testimonial">
                    <div className="cl-stars" aria-hidden="true">
                      {[0, 1, 2, 3, 4].map((n) => (
                        <Star key={n} />
                      ))}
                    </div>
                    <p>"{t.text}"</p>
                    <footer>
                      <span className="cl-link-icon">{t.nome[0]}</span>
                      <div>
                        <b>{t.nome}</b>
                        <small>{t.detail}</small>
                      </div>
                    </footer>
                  </article>
                </CarouselItem>
              ))}
            </CarouselContent>
            <CarouselPrevious className="hidden md:flex" />
            <CarouselNext className="hidden md:flex" />
          </Carousel>
        </div>
      </section>

      {/* ===== FAQ ===== */}
      <section id="duvidas" className="cl-section cl-section-alt">
        <div className="cl-container cl-narrow">
          <div className="cl-head">
            <p className="cl-eyebrow">Perguntas frequentes</p>
            <h2 className="cl-h2">
              <span className="cl-steel">Dúvidas?</span>
            </h2>
          </div>

          <Accordion type="single" collapsible className="cl-faq">
            {faqItems.map((item, i) => (
              <AccordionItem key={i} value={`item-${i}`} className="cl-faq-item">
                <AccordionTrigger className="text-left hover:no-underline">
                  {item.q}
                </AccordionTrigger>
                <AccordionContent>{item.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* ===== CTA FINAL ===== */}
      <section className="cl-section cl-final">
        <div className="cl-glow" aria-hidden="true" />
        <div className="cl-container cl-narrow cl-head">
          <h2 className="cl-h2 cl-h2-big">
            <span className="cl-steel">Pronto para</span>{" "}
            <span className="cl-accent">começar?</span>
          </h2>
          <p className="cl-sub">Acesso imediato. Sem fidelidade. Cancele quando quiser.</p>
          <button type="button" className="cl-cta mt-8" onClick={primaryAction}>
            {iosBlocksPayments ? (
              <>
                <KeyRound /> Resgatar código
              </>
            ) : (
              "Começar agora"
            )}
          </button>
        </div>
      </section>

      <footer className="cl-footer">
        <p className="cl-eyebrow">Baixe o app</p>
        <StoreBadges className="justify-center" />
        <p className="mt-6">© {new Date().getFullYear()} {tenant.nome}. Todos os direitos reservados.</p>
        <Link to="/site" className="cl-footer-link">Conheça a Alpha Coach</Link>
      </footer>

      <Dialog open={voucherOpen} onOpenChange={setVoucherOpen}>
        <DialogContent className="bg-card border border-border">
          <DialogHeader>
            <DialogTitle className="font-display uppercase text-xl flex items-center gap-2">
              <KeyRound className="h-5 w-5" /> Código de acesso
            </DialogTitle>
            <DialogDescription>
              {user
                ? "Digite o código fornecido pelo coach para liberar acesso ilimitado."
                : "Faça login ou cadastre-se primeiro. Depois volte aqui para resgatar seu código."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
              placeholder="EX: ALPHA-XXXXXX"
              className="uppercase tracking-widest"
              disabled={!user || voucherLoading}
            />
            {user ? (
              <Button
                onClick={() => handleRedeemVoucher()}
                disabled={voucherLoading || !voucherCode}
                className="w-full font-bold uppercase tracking-widest"
              >
                {voucherLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Resgatar acesso"
                )}
              </Button>
            ) : (
              <Link to={`/${slug}/login?voucher=1`} className="block">
                <Button className="w-full font-bold uppercase tracking-widest">
                  Entrar para resgatar
                </Button>
              </Link>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
