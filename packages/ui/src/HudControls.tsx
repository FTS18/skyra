import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";

export type HudInputProps = InputHTMLAttributes<HTMLInputElement>;

export const HudInput = forwardRef<HTMLInputElement, HudInputProps>(
  function HudInput({ className = "", ...props }, ref) {
    return (
      <input
        ref={ref}
        className={`min-h-9 w-full rounded-(--skyra-radius-control) border border-(--skyra-border) bg-(--skyra-surface) px-3.5 py-2 text-xs text-(--skyra-text-primary) placeholder:text-(--skyra-text-muted) backdrop-blur-xl focus:border-(--skyra-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--skyra-focus-ring) ${className}`}
        {...props}
      />
    );
  }
);

export type HudSelectProps = SelectHTMLAttributes<HTMLSelectElement>;

export function HudSelect({ className = "", children, ...props }: HudSelectProps) {
  return (
    <select
      className={`min-h-9 rounded-(--skyra-radius-control) border border-(--skyra-border) bg-(--skyra-surface) px-3 py-2 text-xs text-(--skyra-text-primary) backdrop-blur-xl focus:border-(--skyra-border-strong) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--skyra-focus-ring) ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}
