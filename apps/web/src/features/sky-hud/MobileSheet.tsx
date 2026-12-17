import { HudButton } from "@skyra/ui";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence.ts";

export interface MobileSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly ariaLabel: string;
  readonly icon?: ReactNode;
  readonly headerRight?: ReactNode;
  readonly panelRef?: RefObject<HTMLDivElement | null>;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

const SHEET_EXIT_MS = 380;
const DISMISS_DRAG_PX = 72;
const SPRING_CURVE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Viewport-level mobile bottom sheet with smooth slide-up/down spring animation and swipe-to-dismiss.
 */
export function MobileSheet({
  open,
  title,
  ariaLabel,
  icon,
  headerRight,
  panelRef,
  onClose,
  children
}: MobileSheetProps) {
  const { mounted, visible } = useAnimatedPresence(open, SHEET_EXIT_MS);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartYRef = useRef<number | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, open]);

  if (!mounted) return null;

  const beginSwipe = (clientY: number) => {
    dragStartYRef.current = clientY;
    setIsDragging(true);
    setDragOffsetY(0);
  };

  const handleHeaderTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    beginSwipe(touch.clientY);
  };

  const handleBodyTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const body = scrollBodyRef.current;
    if (body && body.scrollTop > 2) return;
    const touch = e.touches[0];
    if (!touch) return;
    beginSwipe(touch.clientY);
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const touch = e.touches[0];
    if (!touch) return;
    const delta = touch.clientY - dragStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(delta);
    } else if (dragOffsetY > 0) {
      setDragOffsetY(0);
    }
  };

  const handleTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    setIsDragging(false);
    if (dragOffsetY >= DISMISS_DRAG_PX) {
      setDragOffsetY(0);
      onClose();
      return;
    }
    setDragOffsetY(0);
  };

  const sheetTransform = !visible
    ? "translate3d(0, 100%, 0)"
    : dragOffsetY > 0
      ? `translate3d(0, ${String(dragOffsetY)}px, 0)`
      : "translate3d(0, 0, 0)";

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{
          transition: `opacity ${String(SHEET_EXIT_MS - 40)}ms ease-out`,
          opacity: visible ? 1 : 0
        }}
        className="absolute inset-0 bg-slate-950/70"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: sheetTransform,
          transition: isDragging ? "none" : `transform ${String(SHEET_EXIT_MS)}ms ${SPRING_CURVE}`
        }}
        className="relative z-10 flex max-h-[84dvh] w-full flex-col rounded-t-2xl border-t border-(--skyra-border-strong) bg-(--skyra-surface-solid)/95 px-4 pt-2.5 pb-[max(1.125rem,env(safe-area-inset-bottom))] text-xs shadow-2xl backdrop-blur-md will-change-transform"
      >
        <div onTouchStart={handleHeaderTouchStart} className="touch-none">
          <div
            aria-hidden="true"
            className="mx-auto mb-2.5 h-1 w-10 shrink-0 rounded-full bg-(--skyra-border-strong)"
          />
          <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {icon}
              <h2 className="truncate text-xs font-semibold tracking-wider uppercase text-(--skyra-text-primary)">
                {title}
              </h2>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {headerRight}
              <HudButton
                variant="ghost"
                onClick={onClose}
                aria-label={`Close ${title}`}
                className="min-h-9 min-w-9 rounded-full p-0"
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </HudButton>
            </div>
          </div>
        </div>
        <div
          ref={scrollBodyRef}
          onTouchStart={handleBodyTouchStart}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
