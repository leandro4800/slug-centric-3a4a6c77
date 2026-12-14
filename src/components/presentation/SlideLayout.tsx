import { ReactNode, useLayoutEffect, useRef, useState } from 'react';
export function ScaledSlide({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(entry.contentRect.width / 1920, entry.contentRect.height / 1080)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div className="slide-container" ref={ref}><div className="slide-wrapper" style={{ transform: `scale(${scale})` }}>{children}</div></div>;
}
export default function SlideLayout({ children }: { children: ReactNode }) {
  return <article className="slide-content">{children}</article>;
}
