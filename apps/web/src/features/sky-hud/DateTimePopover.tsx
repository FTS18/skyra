import { HudButton, HudPanel } from "@skyra/ui";
import { Calendar } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import { useIsMobile } from "../../hooks/useIsMobile.ts";
import { MobileSheet } from "./MobileSheet.tsx";

export interface DateTimePopoverProps {
  readonly open: boolean;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly simulationTimeMs: number;
  readonly lstHours?: number;
  readonly onUpdateTime: (config: {
    readonly simulationTimeMs?: number;
    readonly timeScale?: number;
    readonly paused?: boolean;
  }) => void;
  readonly onClose: () => void;
}

function formatLst(hours: number): string {
  const wholeHours = Math.floor(hours);
  const mins = Math.floor((hours - wholeHours) * 60);
  return `${String(wholeHours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function toLocalDateTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DateTimePopover({
  open,
  triggerRef,
  simulationTimeMs,
  lstHours,
  onUpdateTime,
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

  if (!open) return null;

  const jumpToLocalHour = (hour: number) => {
    const target = new Date(simulationTimeMs);
    target.setHours(hour, 0, 0, 0);
    onUpdateTime({ simulationTimeMs: target.getTime() });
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
        jumpToLocalHour(21);
      }
    },
    {
      label: "Dawn",
      onClick: () => {
        jumpToLocalHour(5);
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
        const next = new Date(simulationTimeMs);
        next.setMonth(next.getMonth() + 1);
        onUpdateTime({ simulationTimeMs: next.getTime() });
      }
    }
  ];

  const controls = (
    <div className="space-y-3 text-xs">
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
            data-tip={`Jump simulation clock to ${step.label}`}
            className="min-h-10 px-2 py-1.5 text-xs sm:min-h-7 sm:py-1 sm:text-[10px]"
          >
            {step.label}
          </HudButton>
        ))}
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
      className="absolute right-0 bottom-full z-40 mb-2 w-72 max-w-[calc(100vw-1.5rem)]"
    >
      <HudPanel role="dialog" aria-label="Observation date and time" className="space-y-3 p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase text-(--skyra-text-muted)">
            <Calendar size={12} strokeWidth={1.5} aria-hidden="true" />
            <span>Date &amp; Time</span>
          </span>
          {lstHours !== undefined && (
            <span
              data-tip="Local Sidereal Time (RA currently crossing meridian)"
              className="text-[10px] font-medium tabular-nums text-(--skyra-text-secondary)"
            >
              LST {formatLst(lstHours)}
            </span>
          )}
        </div>
        {controls}
      </HudPanel>
    </div>
  );
}
