import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface ActiveTooltip {
  readonly text: string;
  readonly rect: DOMRect;
}

const OPEN_DELAY_MS = 160;
const EDGE_MARGIN_PX = 10;
const GAP_PX = 8;

function isFinePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function findTipElement(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>("[data-tip]");
  if (!el) return null;
  const text = el.getAttribute("data-tip")?.trim();
  return text ? el : null;
}

/**
 * Single portal tooltip host driven by `[data-tip]` attributes across the app so tooltips never clip inside scroll/overflow containers.
 */
export function GlobalTooltipLayer() {
  const [active, setActive] = useState<ActiveTooltip | null>(null);
  const timerRef = useRef<number | null>(null);
  const currentElRef = useRef<HTMLElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hide = () => {
      clearTimer();
      currentElRef.current = null;
      setActive(null);
    };

    const scheduleShow = (el: HTMLElement, delayMs: number) => {
      const text = el.getAttribute("data-tip")?.trim();
      if (!text) return;
      clearTimer();
      currentElRef.current = el;
      timerRef.current = window.setTimeout(() => {
        if (!el.isConnected) {
          hide();
          return;
        }
        setActive({ text, rect: el.getBoundingClientRect() });
      }, delayMs);
    };

    const onMouseOver = (e: MouseEvent) => {
      if (!isFinePointer()) return;
      const el = findTipElement(e.target);
      if (!el || el === currentElRef.current) return;
      scheduleShow(el, OPEN_DELAY_MS);
    };

    const onMouseOut = (e: MouseEvent) => {
      const cur = currentElRef.current;
      if (!cur) return;
      const related = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (related && cur.contains(related)) return;
      const next = findTipElement(related);
      if (next === cur) return;
      hide();
    };

    const onFocusIn = (e: FocusEvent) => {
      const el = findTipElement(e.target);
      if (!el?.matches(":focus-visible")) return;
      scheduleShow(el, 80);
    };

    const onFocusOut = () => {
      hide();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };

    document.addEventListener("mouseover", onMouseOver);
    document.addEventListener("mouseout", onMouseOut);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      clearTimer();
      document.removeEventListener("mouseover", onMouseOver);
      document.removeEventListener("mouseout", onMouseOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!active || !el) return;

    const box = el.getBoundingClientRect();
    const { rect } = active;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const centeredLeft = rect.left + rect.width * 0.5 - box.width * 0.5;
    const left = Math.max(EDGE_MARGIN_PX, Math.min(vw - box.width - EDGE_MARGIN_PX, centeredLeft));

    const fitsAbove = rect.top - box.height - GAP_PX >= EDGE_MARGIN_PX;
    const rawTop = fitsAbove ? rect.top - box.height - GAP_PX : rect.bottom + GAP_PX;
    const top = Math.max(EDGE_MARGIN_PX, Math.min(vh - box.height - EDGE_MARGIN_PX, rawTop));

    el.style.left = `${String(left)}px`;
    el.style.top = `${String(top)}px`;
    el.style.opacity = "1";
  }, [active]);

  if (!active || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={boxRef}
      role="tooltip"
      style={{ left: "-9999px", top: "-9999px", opacity: 0 }}
      className="pointer-events-none fixed z-50 max-w-64 rounded-(--skyra-radius-item) border border-(--skyra-border-strong) bg-(--skyra-surface-solid)/95 px-2.5 py-1.5 text-[11px] leading-snug font-medium text-(--skyra-text-primary) shadow-lg backdrop-blur-xl transition-opacity duration-100"
    >
      {active.text}
    </div>,
    document.body
  );
}
