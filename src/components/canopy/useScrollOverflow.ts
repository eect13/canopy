import { useEffect, useState, type CSSProperties, type RefObject } from "react";

export type ScrollOverflow = {
  top: boolean;
  bottom: boolean;
  hasOverflow: boolean;
};

const EMPTY_OVERFLOW: ScrollOverflow = { top: false, bottom: false, hasOverflow: false };

export function useScrollOverflow(ref: RefObject<HTMLElement | null>, depsKey: string | number): ScrollOverflow {
  const [state, setState] = useState<ScrollOverflow>(EMPTY_OVERFLOW);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      const top = el.scrollTop > 4;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 4;
      const hasOverflow = el.scrollHeight > el.clientHeight + 4;
      setState((prev) =>
        prev.top === top && prev.bottom === bottom && prev.hasOverflow === hasOverflow
          ? prev
          : { top, bottom, hasOverflow },
      );
    };

    const raf = window.requestAnimationFrame(measure);
    el.addEventListener("scroll", measure, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    return () => {
      window.cancelAnimationFrame(raf);
      el.removeEventListener("scroll", measure);
      ro?.disconnect();
    };
  }, [ref, depsKey]);

  return state;
}

export function scrollFadeMaskStyle(top: boolean, bottom: boolean): CSSProperties | undefined {
  if (!top && !bottom) return undefined;
  const stops = [
    top ? "transparent 0px, #000 12px" : "#000 0px",
    bottom ? "#000 calc(100% - 20px), transparent 100%" : "#000 100%",
  ].join(", ");
  const grad = `linear-gradient(to bottom, ${stops})`;
  return { maskImage: grad, WebkitMaskImage: grad };
}
