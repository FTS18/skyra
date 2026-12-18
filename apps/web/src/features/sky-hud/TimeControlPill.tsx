import { HudButton, HudPanel } from "@skyra/ui";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { triggerHaptic } from "../../lib/haptics.ts";
import { DateTimePopover } from "./DateTimePopover.tsx";

const TIME_SCALES = [1, 60, 1000, 10000] as const;

export interface TimeControlPillProps {
  readonly simulationTimeMs: number;
  readonly lstHours: number;
  readonly paused: boolean;
  readonly scaleIdx: number;
  readonly onUpdateTime: (config: {
    readonly simulationTimeMs?: number;
    readonly timeScale?: number;
    readonly paused?: boolean;
  }) => void;
  readonly onResetToNow?: () => void;
}

function formatClockCompact(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function formatLst(hours: number): string {
  const wholeHours = Math.floor(hours);
  const mins = Math.floor((hours - wholeHours) * 60);
  return `${String(wholeHours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function formatScale(scale: number): string {
  return scale >= 1000 ? `${String(scale / 1000)}kx` : `${String(scale)}x`;
}

/**
 * Compact detached time-transport pill for tablet and desktop Dock mode.
 */
export function TimeControlPill({
  simulationTimeMs,
  lstHours,
  paused,
  scaleIdx,
  onUpdateTime,
  onResetToNow
}: TimeControlPillProps) {
  const [timePopoverOpen, setTimePopoverOpen] = useState(false);
  const [scrubbingTime, setScrubbingTime] = useState(false);
  const timeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const scrubRef = useRef<{
    pointerId: number;
    startX: number;
    startTimeMs: number;
    didDrag: boolean;
    lastHourBucket: number;
  } | null>(null);

  const currentScale = TIME_SCALES[scaleIdx] ?? 1;

  const cycleSpeed = () => {
    triggerHaptic("light");
    const nextIdx = (scaleIdx + 1) % TIME_SCALES.length;
    const nextScale = TIME_SCALES[nextIdx] ?? 1;
    onUpdateTime({ timeScale: nextScale });
  };

  const handleClockPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startTimeMs: simulationTimeMs,
      didDrag: false,
      lastHourBucket: Math.floor(simulationTimeMs / 3_600_000)
    };
  };

  const handleClockPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const scrub = scrubRef.current;
    if (!scrub || scrub.pointerId !== e.pointerId) return;
    const dx = e.clientX - scrub.startX;
    if (!scrub.didDrag && Math.abs(dx) < 8) return;
    if (!scrub.didDrag) {
      scrub.didDrag = true;
      setScrubbingTime(true);
      setTimePopoverOpen(false);
      triggerHaptic("light");
    }
    const nextMs = scrub.startTimeMs + dx * 120_000;
    const hourBucket = Math.floor(nextMs / 3_600_000);
    if (hourBucket !== scrub.lastHourBucket) {
      scrub.lastHourBucket = hourBucket;
      triggerHaptic("light");
    }
    onUpdateTime({ simulationTimeMs: nextMs, paused: true });
  };

  const handleClockPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const scrub = scrubRef.current;
    if (!scrub || scrub.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasScrub = scrub.didDrag;
    scrubRef.current = null;
    setScrubbingTime(false);
    if (!wasScrub) {
      triggerHaptic("light");
      setTimePopoverOpen((prev) => !prev);
    }
  };

  return (
    <div className="pointer-events-auto relative hidden shrink-0 md:block">
      <DateTimePopover
        open={timePopoverOpen}
        triggerRef={timeTriggerRef}
        simulationTimeMs={simulationTimeMs}
        lstHours={lstHours}
        onUpdateTime={onUpdateTime}
        onClose={() => {
          setTimePopoverOpen(false);
        }}
      />

      <HudPanel
        role="group"
        aria-label="Simulation time controls"
        variant="pill"
        className="flex items-center gap-0.5 p-1.5"
      >
        <HudButton
          variant="dock"
          active={paused}
          onClick={() => {
            triggerHaptic("light");
            onUpdateTime({ paused: !paused });
          }}
          aria-pressed={paused}
          aria-label={paused ? "Resume simulation time" : "Pause simulation time"}
          data-tip={paused ? "Resume sky time (Space)" : "Pause sky time (Space)"}
          className="px-2"
        >
          {paused ? (
            <Play size={14} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Pause size={14} strokeWidth={1.5} aria-hidden="true" />
          )}
        </HudButton>

        <button
          ref={timeTriggerRef}
          type="button"
          onPointerDown={handleClockPointerDown}
          onPointerMove={handleClockPointerMove}
          onPointerUp={handleClockPointerUp}
          onPointerCancel={() => {
            scrubRef.current = null;
            setScrubbingTime(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setTimePopoverOpen((prev) => !prev);
            }
          }}
          aria-expanded={timePopoverOpen}
          aria-label={`Simulation time, LST ${formatLst(lstHours)}. Tap for picker or drag to scrub.`}
          data-tip={`LST ${formatLst(lstHours)} · Click for date/time or drag to scrub`}
          className={`inline-flex min-h-8 touch-none items-center gap-1.5 whitespace-nowrap rounded-(--skyra-radius-pill) px-2 py-1 text-[11px] font-medium tabular-nums text-(--skyra-text-primary) transition-all hover:bg-(--skyra-surface-hover) active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
            scrubbingTime ? "scale-[1.03] bg-sky-500/20" : ""
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              paused ? "bg-amber-400/80" : "bg-emerald-400/90"
            }`}
          />
          <span>{formatClockCompact(simulationTimeMs)}</span>
        </button>

        <HudButton
          variant="dock"
          active={currentScale > 1}
          onClick={cycleSpeed}
          aria-label={`Simulation speed ${formatScale(currentScale)}, click to cycle`}
          data-tip="Cycle simulation speed (1×, 60×, 1kx, 10kx)"
          className="px-2.5 text-[11px] tabular-nums"
        >
          {formatScale(currentScale)}
        </HudButton>

        <HudButton
          variant="dock"
          onClick={() => {
            triggerHaptic("medium");
            onUpdateTime({ simulationTimeMs: Date.now(), timeScale: 1, paused: false });
            onResetToNow?.();
          }}
          aria-label="Reset to current time"
          data-tip="Reset clock to live time"
          className="px-2"
        >
          <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
        </HudButton>
      </HudPanel>
    </div>
  );
}
