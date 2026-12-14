import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Copy, Grid2X2, Maximize, Minimize, StickyNote, Printer, Presentation, X } from 'lucide-react';
import { toast } from 'sonner';
import { partnerSlides, deckIndex, moveDeck } from '@/lib/partner-deck';
import PartnerSlide from '@/components/presentation/PartnerSlide';
import { ScaledSlide } from '@/components/presentation/SlideLayout';
export default function ApresentacaoParceria() {
  const [params, setParams] = useSearchParams();
  const index = deckIndex(params.get('slide'));
  const print = params.has('print');
  const presenter = params.has('presenter');
  const [grid, setGrid] = useState(false);
  const [notes, setNotes] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [cursor, setCursor] = useState(true);
  const channel = useRef<BroadcastChannel>();
  const touch = useRef<{ x: number; y: number }>();
  const [seconds, setSeconds] = useState(0);
  const go = useCallback((value: number) => {
    const next = moveDeck(value, 0);
    setParams(previous => { const p = new URLSearchParams(previous); p.set('slide', String(next + 1)); return p; }, { replace: true });
    if (!presenter) channel.current?.postMessage(next);
  }, [setParams, presenter]);
  useEffect(() => {
    const old = document.title;
    document.title = `${index + 1}/${partnerSlides.length} — ${partnerSlides[index].title}`;
    return () => { document.title = old; };
  }, [index]);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const c = new BroadcastChannel('alpha-partner-deck'); channel.current = c;
    if (presenter) c.onmessage = e => { if (Number.isInteger(e.data)) go(e.data); };
    return () => c.close();
  }, [presenter, go]);
  useEffect(() => {
    if (!presenter) return;
    const start = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [presenter]);
  useEffect(() => {
    if (!print) return;
    const frame = requestAnimationFrame(() => { void document.fonts.ready.then(() => window.print()); });
    return () => cancelAnimationFrame(frame);
  }, [print]);
  useEffect(() => {
    const onFull = () => setPresenting(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFull);
    return () => document.removeEventListener('fullscreenchange', onFull);
  }, []);
  useEffect(() => {
    if (!presenting) return;
    let timer: ReturnType<typeof setTimeout>;
    const onMove = () => { setCursor(true); clearTimeout(timer); timer = setTimeout(() => setCursor(false), 2500); };
    onMove(); window.addEventListener('pointermove', onMove);
    return () => { clearTimeout(timer); window.removeEventListener('pointermove', onMove); setCursor(true); };
  }, [presenting]);
  const fullscreen = useCallback(async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else { setGrid(false); await document.documentElement.requestFullscreen(); } }
    catch { toast.error('Não foi possível abrir a tela cheia neste navegador.'); }
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, [contenteditable="true"]')) return;
      if (['ArrowRight', ' ', 'ArrowLeft', 'F5'].includes(e.key)) e.preventDefault();
      if (e.key === 'ArrowRight' || e.key === ' ') go(index + 1);
      if (e.key === 'ArrowLeft') go(index - 1);
      if (e.key.toLowerCase() === 'g') setGrid(v => !v);
      if (e.key === 'F5') void fullscreen();
      if (e.key === 'Escape') { setGrid(false); setNotes(false); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [index, go, fullscreen]);
  const openMode = (mode: string) => { const p = new URLSearchParams(); p.set(mode, '1'); p.set('slide', String(index + 1)); window.open(`${window.location.pathname}?${p}`, '_blank', 'noopener,noreferrer'); };
  const copy = async () => {
    try { const u = new URL(window.location.href); u.search = `?slide=${index + 1}`; await navigator.clipboard.writeText(u.toString()); toast.success('Link da apresentação copiado.'); }
    catch { toast.error('Não foi possível copiar. Copie o endereço do navegador.'); }
  };
  if (print) return <div className="partner-deck deck-print">{partnerSlides.map((_, i) => <div className="slide-print-page" key={i}><PartnerSlide index={i} /></div>)}</div>;
  return <div className={`partner-deck ${presenting ? 'deck-presenting' : ''}`} style={{ cursor: presenting && !cursor ? 'none' : undefined }}>
    {!presenting && <header className="deck-toolbar"><div className="deck-brand">ALPHA<span>COACH</span><small>APRESENTAÇÃO DE PARCERIA</small></div><nav aria-label="Ferramentas da apresentação">
      <button onClick={() => setGrid(v => !v)} aria-label="Visão geral" aria-pressed={grid}><Grid2X2 size={18} /><span>Visão geral</span></button>
      <button onClick={() => setNotes(v => !v)} aria-label="Notas" aria-pressed={notes}><StickyNote size={18} /><span>Notas</span></button>
      <button onClick={copy} aria-label="Copiar link"><Copy size={18} /><span>Copiar link</span></button>
      <button onClick={() => openMode('print')} aria-label="Exportar PDF"><Printer size={18} /><span>Exportar PDF</span></button>
      <button onClick={() => openMode('presenter')} aria-label="Abrir visão do apresentador"><Presentation size={18} /></button>
      <button className="deck-primary" onClick={fullscreen} aria-label="Apresentar"><Maximize size={18} /><span>Apresentar</span></button>
    </nav></header>}
    {grid ? <main className="deck-overview" aria-label="Visão geral dos slides">{partnerSlides.map((slide, i) => <button key={i} aria-label={`Abrir slide ${i + 1}: ${slide.title}`} onClick={() => { go(i); setGrid(false); }}><div className="deck-thumbnail"><ScaledSlide><PartnerSlide index={i} /></ScaledSlide></div><div className="deck-thumb-label"><span>{String(i + 1).padStart(2, '0')}</span>{slide.kicker}</div></button>)}</main> : <main className={`deck-workspace ${presenter ? 'deck-presenter' : ''}`}>
      <div className="deck-stage" aria-label="Slide atual" onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }} onTouchEnd={e => { if (!touch.current) return; const dx = e.changedTouches[0].clientX - touch.current.x; const dy = e.changedTouches[0].clientY - touch.current.y; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(index + (dx < 0 ? 1 : -1)); touch.current = undefined; }}><ScaledSlide><PartnerSlide index={index} /></ScaledSlide></div>
      {presenter && <aside className="deck-presenter-panel"><p>Tempo de apresentação: {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</p><h2>Próximo slide</h2><div className="deck-thumbnail"><ScaledSlide><PartnerSlide index={Math.min(index + 1, partnerSlides.length - 1)} /></ScaledSlide></div><h2>Notas do apresentador</h2><p>{partnerSlides[index].notes}</p></aside>}
    </main>}
    {!grid && <footer className={`deck-navigation ${presenting && !cursor ? 'deck-hidden' : ''}`}><span className="deck-nav-hint">{presenting ? 'Use as setas ou deslize para navegar' : 'Uma parceria para ampliar o alcance da marca'}</span><div><button onClick={() => go(index - 1)} disabled={index === 0} aria-label="Slide anterior"><ArrowLeft size={20} /></button><span aria-live="polite">{String(index + 1).padStart(2, '0')} <span className="deck-counter-total">/ {partnerSlides.length}</span></span><button onClick={() => go(index + 1)} disabled={index === partnerSlides.length - 1} aria-label="Próximo slide"><ArrowRight size={20} /></button>{presenting && <button onClick={fullscreen} aria-label="Sair da tela cheia"><Minimize size={20} /></button>}</div></footer>}
    {notes && !presenting && <aside className="deck-notes"><button onClick={() => setNotes(false)} aria-label="Fechar notas"><X size={18} /></button><h2>Notas do apresentador · Slide {index + 1}</h2><p>{partnerSlides[index].notes}</p></aside>}
  </div>;
}
