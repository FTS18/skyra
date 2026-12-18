import type { OffscreenTargetGuide } from "@skyra/sky-engine";
import { triggerHaptic } from "../../lib/haptics.ts";

export interface OffscreenTargetArrowProps {
  readonly guide: OffscreenTargetGuide;
  readonly onFocusTarget: () => void;
}

/**
 * Floating screen-edge directional pill guiding pan/aim toward a selected off-screen celestial object.
 */
export function OffscreenTargetArrow({ guide, onFocusTarget }: OffscreenTargetArrowProps) {
  const angleDeg = (guide.angleRad * 180) / Math.PI;
  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic("medium");
        onFocusTarget();
      }}
      style={{
        left: `${String(guide.x)}px`,
        top: `${String(guide.y)}px`,
        transform: "translate3d(-50%, -50%, 0)"
      }}
      aria-label={`Center view on ${guide.label}, ${String(guide.angularDeg)} degrees away`}
      title={`Tap to jump to ${guide.label}`}
      className="pointer-events-auto fixed z-20 inline-flex items-center gap-1.5 rounded-full border border-sky-400/50 bg-slate-950/88 px-3 py-1.5 text-[11px] font-medium whitespace-nowrap text-slate-100 shadow-lg backdrop-blur-xl transition-transform active:scale-95 hover:border-sky-300/80 hover:bg-slate-900/95 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
    >
      <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-sky-400" aria-hidden="true" />
      <span className="max-w-32 truncate">{guide.label}</span>
      <span className="tabular-nums text-sky-300">{guide.angularDeg}°</span>
      <svg
        width="13"
        height="13"
        viewBox="0 0 14 14"
        fill="none"
        aria-hidden="true"
        style={{ transform: `rotate(${String(angleDeg)}deg)` }}
        className="shrink-0 text-sky-300"
      >
        <path
          d="M2.5 7H11.5M11.5 7L7.5 3.2M11.5 7L7.5 10.8"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
