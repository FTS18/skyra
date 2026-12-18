import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

export type HudButtonVariant = "surface" | "dock" | "ghost";
export type HudButtonShape = "control" | "pill";

export interface HudButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly active?: boolean;
  readonly variant?: HudButtonVariant;
  readonly shape?: HudButtonShape;
  readonly children: ReactNode;
}

const DISPLAY_UTILITIES = new Set([
  "hidden",
  "block",
  "inline-block",
  "flex",
  "inline-flex",
  "grid",
  "inline-grid"
]);

export const HudButton = forwardRef<HTMLButtonElement, HudButtonProps>(
  function HudButton(
    {
      active = false,
      variant = "surface",
      shape,
      children,
      className = "",
      type = "button",
      ...props
    },
    ref
  ) {
    const resolvedShape = shape ?? (variant === "dock" ? "pill" : "control");
    const tokens = className.trim().split(/\s+/);
    const hasExplicitDisplay = tokens.some((token) => DISPLAY_UTILITIES.has(token));
    const hasCustomPadX = tokens.some((token) => /^(?:p|px|pl|pr)-/.test(token));
    const hasCustomPadY = tokens.some((token) => /^(?:p|py|pt|pb)-/.test(token));

    const base = `${hasExplicitDisplay ? "" : "inline-flex "}shrink-0 items-center justify-center gap-1.5 whitespace-nowrap text-xs font-medium tracking-wide transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--skyra-focus-ring) disabled:pointer-events-none disabled:opacity-50`;

    const shapeClass =
      resolvedShape === "pill"
        ? `min-h-8 rounded-(--skyra-radius-pill)${hasCustomPadX ? "" : " px-3"}${hasCustomPadY ? "" : " py-1.5"}`
        : `min-h-9 rounded-(--skyra-radius-control)${hasCustomPadX ? "" : " px-3.5"}${hasCustomPadY ? "" : " py-2"}`;

    const stateClass =
      variant === "surface"
        ? active
          ? "border border-sky-400/55 bg-sky-400/24 text-(--skyra-text-primary) backdrop-blur-xl"
          : "border border-(--skyra-border) bg-(--skyra-surface) text-(--skyra-text-secondary) hover:border-(--skyra-border-strong) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) backdrop-blur-xl"
        : active
          ? "border border-sky-400/48 bg-sky-400/22 text-(--skyra-text-primary)"
          : "border border-transparent text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)";

    return (
      <button
        ref={ref}
        type={type}
        className={`${base} ${shapeClass} ${stateClass} ${className}`}
        {...props}
      >
        {children}
      </button>
    );
  }
);
