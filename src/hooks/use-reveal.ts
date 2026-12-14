import { useEffect, type RefObject } from "react";

/**
 * Faz os elementos marcados com data-reveal dentro de `root` entrarem
 * deslizando quando aparecem na tela. O atraso em cascata vem de --d no próprio elemento.
 * Sem IntersectionObserver (ou com movimento reduzido), tudo fica visível desde o início.
 */
export function useReveal(root: RefObject<HTMLElement>, deps: unknown[] = []) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const targets = Array.from(el.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)"));
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof IntersectionObserver === "undefined") {
      targets.forEach((t) => t.classList.add("is-in"));
      return;
    }
    el.classList.add("rv-on");
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const target = entry.target as HTMLElement;
          target.classList.add("is-in");
          io.unobserve(target);
          // Depois da entrada, devolve ao elemento as transições próprias (hover etc.).
          window.setTimeout(() => target.classList.add("rv-done"), 1600);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
