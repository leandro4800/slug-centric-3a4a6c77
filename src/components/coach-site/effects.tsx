import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { formatCounter, isVideoFile, parseCounter, safeUrl, youtubeId, type LandingDestaque } from "@/lib/coach-landing";

/** Emblema redondo: anel metálico, textos em arco e a logo (ou foto) do coach no centro. */
export function CoachEmblem({ image, contain, nome, arcRight, arcLeft }: {
  image: string | null; contain: boolean; nome: string; arcRight: string; arcLeft: string;
}) {
  return (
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
          <text><textPath href="#cl-arc-right" startOffset="50%" textAnchor="middle">{arcRight}</textPath></text>
          <text><textPath href="#cl-arc-left" startOffset="50%" textAnchor="middle">{arcLeft}</textPath></text>
        </g>
        {[[390.3, 51.9], [390.3, 548.1], [209.7, 548.1], [209.7, 51.9]].map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="8" fill="url(#cl-steel)" />
        ))}
      </svg>
      {image ? (
        <img className={`cl-emblem-photo ${contain ? "cl-emblem-logo" : ""}`} src={image} alt={nome} />
      ) : (
        <div className="cl-emblem-photo cl-emblem-initial" aria-hidden="true">{nome.trim().charAt(0).toUpperCase()}</div>
      )}
    </div>
  );
}

/** Frase em que as palavras acendem conforme a pessoa rola a página. */
export function ScrollWords({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = text.split(/\s+/).filter(Boolean);
  const [lit, setLit] = useState(0);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setLit(words.length);
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const progress = Math.min(1, Math.max(0, (vh * 0.88 - r.top) / (r.height + vh * 0.42)));
      setLit(Math.round(progress * words.length));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [words.length]);

  return (
    <p ref={ref} className="cl-words">
      {words.map((w, i) => (
        <span key={i} className={i < lit ? "is-lit" : ""}>{w} </span>
      ))}
    </p>
  );
}

/** Número que conta de zero até o valor quando entra na tela. */
export function Counter({ valor }: { valor: string }) {
  const ref = useRef<HTMLElement>(null);
  const parsed = parseCounter(valor);
  const [shown, setShown] = useState<number | null>(parsed.number === null ? null : 0);

  useEffect(() => {
    const target = parsed.number;
    const el = ref.current;
    if (target === null || !el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || typeof IntersectionObserver === "undefined") {
      setShown(target);
      return;
    }
    let frame = 0;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / 1600);
        setShown(target * (1 - Math.pow(1 - t, 3)));
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }, { threshold: 0.4 });
    io.observe(el);
    return () => { io.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [parsed.number]);

  if (parsed.number === null || shown === null) return <b ref={ref}>{valor}</b>;
  return <b ref={ref}>{parsed.prefix}{formatCounter(shown, parsed.decimals, parsed.grouped)}{parsed.suffix}</b>;
}

/** Vídeo do YouTube que só carrega o player depois do toque. */
export function YouTubeCard({ url, title }: { url: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  const id = youtubeId(url);
  if (!id) return null;
  return (
    <div className="cl-yt">
      {playing ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`}
          title={title || "Vídeo"}
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <button type="button" onClick={() => setPlaying(true)} aria-label={`Assistir: ${title || "vídeo"}`}>
          <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" />
          <span className="cl-yt-play"><Play /></span>
        </button>
      )}
    </div>
  );
}

/** Vídeo de fundo (arquivo enviado) com botão de som; fica mudo e em repetição. */
export function LoopVideo({ src, poster, className }: { src: string; poster?: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const v = ref.current;
    if (!v || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void v.play().catch(() => {});
      else v.pause();
    }, { threshold: 0.25 });
    io.observe(v);
    return () => io.disconnect();
  }, [src]);

  return (
    <div className={className}>
      <video ref={ref} src={src} poster={poster || undefined} muted={muted} loop playsInline preload="metadata" />
      <button type="button" className="cl-sound" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Ativar som" : "Desativar som"}>
        {muted ? <VolumeX /> : <Volume2 />}
      </button>
    </div>
  );
}

const SLIDE_MS = 5500;

/** Destaques no formato de stories: troca sozinho, com barrinhas de progresso e pausa. */
export function Highlights({ items }: { items: LandingDestaque[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const current = items[Math.min(index, items.length - 1)];
  const src = safeUrl(current?.midia_url);
  const video = isVideoFile(src);
  const running = visible && !paused;
  const next = () => setIndex((i) => (i + 1) % items.length);
  const prev = () => setIndex((i) => (i - 1 + items.length) % items.length);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!running || video || items.length < 2) return;
    const t = window.setTimeout(next, SLIDE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, running, video, items.length]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (running) void v.play().catch(() => {});
    else v.pause();
  }, [running, index]);

  if (!current) return null;
  return (
    <div className="cl-stories" ref={rootRef}>
      <div className="cl-story">
        {video ? (
          <video
            key={current.id}
            ref={videoRef}
            src={src}
            muted
            playsInline
            preload="metadata"
            loop={items.length < 2}
            onEnded={next}
          />
        ) : (
          <img key={current.id} src={src} alt={current.titulo} loading="lazy" />
        )}
        <div className="cl-story-shade" />
        {items.length > 1 && (
          <>
            <button type="button" className="cl-story-tap cl-story-prev" onClick={prev} aria-label="Destaque anterior" />
            <button type="button" className="cl-story-tap cl-story-next" onClick={next} aria-label="Próximo destaque" />
          </>
        )}
        <div className="cl-story-caption" key={`c-${current.id}`}>
          {current.titulo && <b>{current.titulo}</b>}
          {current.legenda && <span>{current.legenda}</span>}
        </div>
      </div>
      {items.length > 1 && (
        <div className="cl-story-controls">
          <div className="cl-story-dots" role="tablist" aria-label="Destaques">
            {items.map((it, i) => (
              <button
                key={it.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={`Destaque ${i + 1}`}
                className={i === index ? "is-current" : ""}
                onClick={() => setIndex(i)}
              >
                {i === index && !video && (
                  <i style={{ animationDuration: `${SLIDE_MS}ms`, animationPlayState: running ? "running" : "paused" } as CSSProperties} />
                )}
              </button>
            ))}
          </div>
          <button type="button" className="cl-story-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Continuar" : "Pausar"}>
            {paused ? <Play /> : <Pause />}
          </button>
        </div>
      )}
    </div>
  );
}
