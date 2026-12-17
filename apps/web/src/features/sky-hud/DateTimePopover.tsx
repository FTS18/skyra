import { HudButton, HudPanel } from "@skyra/ui";
import { Calendar, Clock, RotateCcw } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import { useIsMobile } from "../../hooks/useIsMobile.ts";
import { MobileSheet } from "./MobileSheet.tsx";

export interface DateTimePopoverProps {
  readonly open: boolean;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly simulationTimeMs: number;
  readonly currentScale: number;
  readonly paused: boolean;
  readonly onUpdateTime: (config: {
    readonly simulationTimeMs?: number;
    readonly timeScale?: number;
    readonly paused?: boolean;
  }) => void;
  readonly onSelectScaleIndex: (idx: number) => void;
  readonly onClose: () => void;
}

const SPEED_OPTIONS = [
  { label: "1x", scale: 1, index: 0 },
  { label: "60x", scale: 60, index: 1 },
  { label: "1kx", scale: 1000, index: 2 },
  { label: "10kx", scale: 10000, index: 3 }
] as const;

function toLocalDateTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DateTimePopover({
  open,
  triggerRef,
  simulationTimeMs,
  currentScale,
  paused,
  onUpdateTime,
  onSelectScaleIndex,
  onClose
}: DateTimePopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const isMobile = useIsMobile();

  useEffect(() => {
    if (!open || isMobile) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobile, onClose, open, triggerRef]);

  if (!isMobile && !open) return null;

  const setLocalHour = (hour: number, addDays = 0) => {
    const d = new Date(simulationTimeMs);
    d.setDate(d.getDate() + addDays);
    d.setHours(hour, 0, 0, 0);
    onUpdateTime({ simulationTimeMs: d.getTime() });
  };

  const quickSteps = [
    {
      label: "-1 Hour",
      onClick: () => {
        onUpdateTime({ simulationTimeMs: simulationTimeMs - 3_600_000 });
      }
    },
    {
      label: "+1 Hour",
      onClick: () => {
        onUpdateTime({ simulationTimeMs: simulationTimeMs + 3_600_000 });
      }
    },
    {
      label: "9 PM",
      onClick: () => {
        setLocalHour(21);
      }
    },
    {
      label: "Dawn",
      onClick: () => {
        setLocalHour(5, 1);
      }
    },
    {
      label: "+1 Week",
      onClick: () => {
        onUpdateTime({ simulationTimeMs: simulationTimeMs + 7 * 86_400_000 });
      }
    },
    {
      label: "+1 Month",
      onClick: () => {
        onUpdateTime({ simulationTimeMs: simulationTimeMs + 30 * 86_400_000 });
      }
    }
  ] as const;

  const nowButton = (
    <HudButton
      variant="dock"
      onClick={() => {
        onSelectScaleIndex(0);
        onUpdateTime({ simulationTimeMs: Date.now(), timeScale: 1, paused: false });
      }}
      className={isMobile ? "min-h-9 px-3 py-1 text-xs" : "min-h-6 px-2 py-0.5 text-[10px]"}
    >
      <RotateCcw size={isMobile ? 13 : 11} strokeWidth={1.5} aria-hidden="true" />
      <span>Now</span>
    </HudButton>
  );

  const controls = (
    <div className="space-y-3.5 text-xs">
      <label className="block">
        <span className="sr-only">Simulation date and time</span>
        <input
          type="datetime-local"
          value={toLocalDateTimeInputValue(simulationTimeMs)}
          onChange={(e) => {
            if (!e.target.value) return;
            const parsed = new Date(e.target.value).getTime();
            if (Number.isFinite(parsed)) {
              onUpdateTime({ simulationTimeMs: parsed });
            }
          }}
          className="min-h-11 w-full rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid) px-3 py-2 text-base tabular-nums text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) sm:min-h-0 sm:px-2.5 sm:py-1.5 sm:text-xs"
        />
      </label>

      <div className="grid grid-cols-3 gap-1.5 sm:gap-1">
        {quickSteps.map((step) => (
          <HudButton
            key={step.label}
            variant="surface"
            shape="control"
            onClick={step.onClick}
            className="min-h-10 px-2 py-1.5 text-xs sm:min-h-7 sm:py-1 sm:text-[10px]"
          >
            {step.label}
          </HudButton>
        ))}
      </div>

      <div className="border-t border-(--skyra-border) pt-2.5 sm:pt-2">
        <div className="mb-2 flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted) sm:mb-1.5">
          <Clock size={11} strokeWidth={1.5} aria-hidden="true" />
          <span>Simulation Rate</span>
        </div>
        <div className="grid grid-cols-5 gap-1.5 sm:gap-1">
          <HudButton
            variant="surface"
            shape="control"
            active={paused}
            onClick={() => {
              onUpdateTime({ paused: !paused });
            }}
            className="min-h-10 px-1.5 py-1 text-xs sm:min-h-7 sm:py-0.5 sm:text-[10px]"
          >
            Pause
          </HudButton>
          {SPEED_OPTIONS.map((opt) => (
            <HudButton
              key={opt.label}
              variant="surface"
              shape="control"
              active={!paused && currentScale === opt.scale}
              onClick={() => {
                onSelectScaleIndex(opt.index);
                onUpdateTime({ timeScale: opt.scale, paused: false });
              }}
              className="min-h-10 px-1.5 py-1 text-xs tabular-nums sm:min-h-7 sm:py-0.5 sm:text-[10px]"
            >
              {opt.label}
            </HudButton>
          ))}
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <MobileSheet
        open={open}
        title="Date & Time"
        ariaLabel="Observation date and time"
        icon={<Calendar size={15} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />}
        headerRight={nowButton}
        panelRef={panelRef}
        onClose={onClose}
      >
        {controls}
      </MobileSheet>
    );
  }

  return (
    <div
      ref={panelRef}
      className="absolute right-0 bottom-full z-30 mb-2 w-72 max-w-[calc(100vw-1.5rem)]"
    >
      <HudPanel role="dialog" aria-label="Observation date and time" className="space-y-3 p-3.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase text-(--skyra-text-muted)">
            <Calendar size={12} strokeWidth={1.5} aria-hidden="true" />
            <span>Date &amp; Time</span>
          </span>
          {nowButton}
        </div>
        {controls}
      </HudPanel>
    </div>
  );
}
