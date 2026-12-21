import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import type { PlateSolveStatus } from "../../hooks/usePlateSolver.ts";
import { SOLVER_STAGE_LABELS } from "./matcherUtils.ts";

export interface SolverProgressBannerProps {
  readonly status: PlateSolveStatus;
}

export function SolverProgressBanner({ status }: SolverProgressBannerProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [status]);

  const isCloud = status === "cloud-solving";
  const subtitle = isCloud
    ? elapsedSec >= 5
      ? "Waking scale-to-zero solver or scanning Tycho-2 / Gaia DR3 packs (photo stays on device)."
      : "Matching ~15 KB extracted star pattern on Skyra Cloud (photo stays on device)."
    : "Running purely in a background Web Worker — your sky view remains interactive.";

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-xl bg-(--skyra-surface-hover)/35 p-3"
    >
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-(--skyra-accent)">
        <span className="flex items-center gap-2">
          <Sparkles size={14} strokeWidth={1.6} className="animate-pulse shrink-0" aria-hidden="true" />
          <span>{SOLVER_STAGE_LABELS[status]}</span>
        </span>
        <span className="tabular-nums text-[11px] text-(--skyra-text-muted)">
          {String(elapsedSec)}s
        </span>
      </div>
      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-(--skyra-bg-canvas)/60">
        <div className="skyra-skeleton h-full w-full rounded-full" />
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-(--skyra-text-muted)">
        {subtitle}
      </p>
    </div>
  );
}
