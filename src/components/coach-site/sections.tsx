import type { CSSProperties } from "react";
import { ArrowRight, ChevronDown, Copy } from "lucide-react";
import { toast } from "sonner";
import { externalUrl, isVideoFile, safeUrl, youtubeId, type LandingConfig, type LinkTipo } from "@/lib/coach-landing";
import { Counter, Highlights, LoopVideo, ScrollWords, YouTubeCard } from "./effects";

type RunAction = (tipo: LinkTipo, valor: string) => void;
const delay = (i: number) => ({ "--d": i } as CSSProperties);

async function copyCoupon(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    toast.success(`Cupom ${code} copiado`);
  } catch {
    toast.error("Não foi possível copiar. Copie o cupom manualmente.");
  }
}

/** Parceiros do coach: cartões com categoria, cupom para copiar e botão de acesso. */
export function PartnersSection({ cfg, nome }: { cfg: LandingConfig; nome: string }) {
  if (cfg.parceiros.length === 0) return null;
  return (
    <section id="parceiros" className="cl-section cl-partners">
      <div className="cl-container cl-narrow">
        <div className="cl-head" data-reveal>
          <p className="cl-eyebrow cl-eyebrow-accent">
            {cfg.parceiros_chamada || `Quem treina com ${nome} compra com quem ele confia`}
          </p>
          <h2 className="cl-h2">
            {cfg.parceiros_titulo ? (
              <span className="cl-steel">{cfg.parceiros_titulo}</span>
            ) : (
              <>
                <span className="cl-steel">Parceiros</span> <span className="cl-accent">oficiais</span>
              </>
            )}
          </h2>
        </div>
        <ul className="cl-partner-list">
          {cfg.parceiros.map((p, i) => {
            const href = safeUrl(p.url);
            const logo = safeUrl(p.logo_url);
            return (
              <li key={p.id} className="cl-card cl-partner" data-reveal style={delay(i % 3)}>
                <div className="cl-partner-head">
                  <span className="cl-partner-logo">
                    {logo ? <img src={logo} alt="" loading="lazy" /> : p.nome.charAt(0).toUpperCase()}
                  </span>
                  <div>
                    {p.categoria && <small>{p.categoria}</small>}
                    <b>{p.nome}</b>
                  </div>
                  {p.selo && <span className="cl-badge">{p.selo}</span>}
                </div>
                {p.descricao && <p>{p.descricao}</p>}
                {p.cupom && (
                  <div className="cl-coupon">
                    <span>Cupom</span>
                    <code>{p.cupom}</code>
                    <button type="button" onClick={() => copyCoupon(p.cupom)}>
                      <Copy /> Copiar
                    </button>
                  </div>
                )}
                {href && (
                  <a className="cl-white-btn" href={href} target="_blank" rel="noopener noreferrer">
                    {p.cta || "Acessar o site"} <ArrowRight />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** Vídeo do método: vídeo grande com título por cima, texto e dois botões. */
export function MethodSection({ cfg, nome, onPrimary, primaryLabel, onSecondary, secondaryLabel }: {
  cfg: LandingConfig; nome: string; onPrimary: () => void; primaryLabel: string; onSecondary: () => void; secondaryLabel: string;
}) {
  const m = cfg.metodo;
  const videoUrl = safeUrl(m.video_url);
  const capa = safeUrl(m.capa_url);
  if (!m.ativo || (!videoUrl && !capa && !m.titulo && !m.texto)) return null;
  const yt = youtubeId(videoUrl);
  const file = !yt && isVideoFile(videoUrl) ? videoUrl : "";
  const hasBackdrop = !!file || (!yt && !!capa);
  return (
    <section id="metodo" className="cl-method">
      <a className="cl-scroll-hint" href="#metodo-conteudo" onClick={(e) => {
        e.preventDefault();
        document.getElementById("metodo-conteudo")?.scrollIntoView({ behavior: "smooth" });
      }}>
        Conheça o método <ChevronDown />
      </a>
      <div id="metodo-conteudo" className={`cl-method-stage ${hasBackdrop ? "has-media" : ""}`}>
        {file ? (
          <LoopVideo src={file} poster={capa} className="cl-method-media" />
        ) : !yt && capa ? (
          <div className="cl-method-media"><img src={capa} alt="" loading="lazy" /></div>
        ) : null}
        <div className="cl-method-copy">
          <p className="cl-eyebrow cl-eyebrow-accent" data-reveal>{m.chamada || nome}</p>
          <h2 className="cl-method-title" data-reveal style={delay(1)}>
            <span className="cl-steel">{m.titulo || "O método que guia cada treino."}</span>
          </h2>
        </div>
      </div>
      <div className="cl-container cl-narrow cl-method-body">
        {yt && (
          <div data-reveal>
            <YouTubeCard url={videoUrl} title={m.titulo || "Vídeo do método"} />
          </div>
        )}
        {m.texto && <p className="cl-method-text" data-reveal>{m.texto}</p>}
        <div className="cl-method-actions" data-reveal style={delay(1)}>
          <button type="button" className="cl-cta cl-full" onClick={onPrimary}>{primaryLabel}</button>
          <button type="button" className="cl-ghost cl-full" onClick={onSecondary}>{secondaryLabel}</button>
        </div>
      </div>
    </section>
  );
}

export function HighlightsSection({ cfg }: { cfg: LandingConfig }) {
  if (cfg.destaques.length === 0) return null;
  return (
    <section id="destaques" className="cl-section">
      <div className="cl-container cl-narrow">
        <h2 className="cl-h2-plain" data-reveal>{cfg.destaques_titulo || "Veja os destaques."}</h2>
        <div data-reveal style={delay(1)}>
          <Highlights items={cfg.destaques} />
        </div>
      </div>
    </section>
  );
}

export function QuoteSection({ cfg }: { cfg: LandingConfig }) {
  if (!cfg.frase.texto) return null;
  return (
    <section className="cl-section cl-quote-section">
      <div className="cl-container cl-narrow">
        {cfg.frase.rotulo && <p className="cl-eyebrow cl-eyebrow-accent cl-left">{cfg.frase.rotulo}</p>}
        <ScrollWords text={cfg.frase.texto} />
        {cfg.frase.assinatura && <p className="cl-signature" data-reveal>{cfg.frase.assinatura}</p>}
      </div>
    </section>
  );
}

export function NumbersSection({ cfg }: { cfg: LandingConfig }) {
  if (cfg.numeros.length === 0) return null;
  return (
    <section className="cl-section cl-section-alt">
      <div className="cl-container cl-narrow">
        <ul className="cl-numbers">
          {cfg.numeros.map((n, i) => (
            <li key={n.id} data-reveal style={delay(i)}>
              <Counter valor={n.valor} />
              <span>{n.rotulo}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Formas de acompanhamento: cartões com foto, selo, texto e botão. */
export function WaysSection({ cfg, run }: { cfg: LandingConfig; run: RunAction }) {
  if (cfg.caminhos.length === 0) return null;
  return (
    <section id="caminhos" className="cl-section">
      <div className="cl-container">
        <div className="cl-head" data-reveal>
          <p className="cl-eyebrow cl-eyebrow-accent">{cfg.caminhos_chamada || "Treine comigo"}</p>
          <h2 className="cl-h2">
            <span className="cl-steel">{cfg.caminhos_titulo || "Escolha como vamos trabalhar juntos"}</span>
          </h2>
        </div>
        <div className="cl-ways">
          {cfg.caminhos.map((w, i) => {
            const img = safeUrl(w.imagem_url);
            const href = externalUrl(w.tipo, w.valor);
            return (
              <article key={w.id} className="cl-card cl-way" data-reveal style={delay(i % 3)}>
                {img && (
                  <div className="cl-way-media">
                    <img src={img} alt="" loading="lazy" />
                    {w.selo && <span className="cl-badge">{w.selo}</span>}
                  </div>
                )}
                <div className="cl-way-body">
                  {w.tag && <small>{w.tag}</small>}
                  {!img && w.selo && <span className="cl-badge">{w.selo}</span>}
                  <h3>{w.titulo}</h3>
                  {w.texto && <p>{w.texto}</p>}
                  {href ? (
                    <a className="cl-white-btn" href={href} target="_blank" rel="noopener noreferrer">
                      {w.cta || "Saiba mais"} <ArrowRight />
                    </a>
                  ) : (
                    <button type="button" className="cl-white-btn" onClick={() => run(w.tipo, w.valor)}>
                      {w.cta || "Saiba mais"} <ArrowRight />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function VideosSection({ cfg }: { cfg: LandingConfig }) {
  if (cfg.videos.length === 0) return null;
  return (
    <section id="videos" className="cl-section cl-section-alt">
      <div className="cl-container">
        <div className="cl-head" data-reveal>
          <p className="cl-eyebrow cl-eyebrow-accent">{cfg.videos_chamada || "Vídeos"}</p>
          <h2 className="cl-h2">
            <span className="cl-steel">{cfg.videos_titulo || "Onde você já me viu"}</span>
          </h2>
        </div>
        <ul className="cl-videos">
          {cfg.videos.map((v, i) => (
            <li key={v.id} className="cl-card cl-video" data-reveal style={delay(i % 3)}>
              <YouTubeCard url={v.url} title={v.titulo} />
              {(v.titulo || v.descricao) && (
                <div className="cl-video-body">
                  {v.titulo && <h3>{v.titulo}</h3>}
                  {v.descricao && <p>{v.descricao}</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
