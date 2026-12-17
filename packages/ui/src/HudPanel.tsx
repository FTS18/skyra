import type { HTMLAttributes, ReactNode } from "react";

export type HudPanelVariant = "panel" | "control" | "pill";

export interface HudPanelProps extends HTMLAttributes<HTMLDivElement> {
  readonly children: ReactNode;
  readonly variant?: HudPanelVariant;
}

export function HudPanel({
  children,
  className = "",
  variant = "panel",
  ...props
}: HudPanelProps) {
  const radiusClass =
    variant === "pill"
      ? "rounded-(--skyra-radius-pill)"
      : variant === "control"
        ? "rounded-(--skyra-radius-control)"
        : "rounded-(--skyra-radius-panel)";

  return (
    <div
      className={`${radiusClass} border border-(--skyra-border) bg-(--skyra-surface) shadow-(--skyra-shadow-panel) backdrop-blur-xl ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
