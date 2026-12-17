import { HudButton, HudPanel } from "@skyra/ui";
import {
  Aperture,
  Camera,
  CloudSun,
  Compass,
  Eye,
  Navigation,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Satellite,
  SlidersHorizontal,
  Tag
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type WheelEvent } from "react";
import { DateTimePopover } from "./DateTimePopover.tsx";
import { MobileToolsPopover } from "./MobileToolsPopover.tsx";

const TIME_SCALES = [1, 60, 1000, 10000] as const;

export interface ObservatoryDockProps {
  readonly labelsEnabled: boolean;
  readonly constellationsEnabled: boolean;
  readonly gridEnabled: boolean;
  readonly atmosphereEnabled: boolean;
  readonly satellitesEnabled: boolean;
  readonly gyroEnabled: boolean;
  readonly arEnabled: boolean;
  readonly plannerOpen: boolean;
  readonly nightMode: boolean;
  readonly simulationTimeMs: number;
  readonly lstHours: number;
  readonly onToggleLabels: () => void;
  readonly onToggleConstellations: () => void;
  readonly onToggleGrid: () => void;
  readonly onToggleAtmosphere: () => void;
  readonly onToggleSatellites: () => void;
  readonly onToggleGyro: () => void;
  readonly onToggleAr: () => void;
  readonly onTogglePlanner: () => void;
  readonly onToggleNightMode: () => void;
  readonly onUpdateTime: (config: {
    readonly simulationTimeMs?: number;
    readonly timeScale?: number;
    readonly paused?: boolean;
  }) => void;
}

function formatClock(ms: number, compact = false): string {
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(compact ? {} : { second: "2-digit" })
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

export function ObservatoryDock({
  labelsEnabled,
  constellationsEnabled,
  gridEnabled,
  atmosphereEnabled,
  satellitesEnabled,
  gyroEnabled,
  arEnabled,
  plannerOpen,
  nightMode,
  simulationTimeMs,
  lstHours,
  onToggleLabels,
  onToggleConstellations,
  onToggleGrid,
  onToggleAtmosphere,
  onToggleSatellites,
  onToggleGyro,
  onToggleAr,
  onTogglePlanner,
  onToggleNightMode,
  onUpdateTime
}: ObservatoryDockProps) {
  const [paused, setPaused] = useState(false);
  const [scaleIdx, setScaleIdx] = useState(0);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [timePopoverOpen, setTimePopoverOpen] = useState(false);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
  const toolsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const timeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const currentScale = TIME_SCALES[scaleIdx] ?? 1;

  const updateScrollEdges = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const nextLeft = el.scrollLeft > 4;
    const nextRight = maxScroll > 4 && el.scrollLeft < maxScroll - 4;
    setScrollEdges((prev) =>
      prev.left === nextLeft && prev.right === nextRight
        ? prev
        : { left: nextLeft, right: nextRight }
    );
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    updateScrollEdges();
    const observer = new ResizeObserver(updateScrollEdges);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [updateScrollEdges]);

  const scrollMaskStyle: CSSProperties | undefined =
    scrollEdges.left && scrollEdges.right
      ? {
          maskImage: "linear-gradient(to right, transparent, black 28px, black calc(100% - 28px), transparent)",
          WebkitMaskImage:
            "linear-gradient(to right, transparent, black 28px, black calc(100% - 28px), transparent)"
        }
      : scrollEdges.right
        ? {
            maskImage: "linear-gradient(to right, black 0px, black calc(100% - 32px), transparent)",
            WebkitMaskImage:
              "linear-gradient(to right, black 0px, black calc(100% - 32px), transparent)"
          }
        : scrollEdges.left
          ? {
              maskImage: "linear-gradient(to right, transparent, black 32px, black 100%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent, black 32px, black 100%)"
            }
          : undefined;

  const handleHorizontalWheel = (e: WheelEvent<HTMLDivElement>) => {
    const el = scrollContainerRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (scaleIdx + 1) % TIME_SCALES.length;
    const nextScale = TIME_SCALES[nextIdx] ?? 1;
    setScaleIdx(nextIdx);
    setPaused(false);
    onUpdateTime({ timeScale: nextScale, paused: false });
  };

  return (
    <div className="relative max-w-full pointer-events-auto">
      <MobileToolsPopover
        open={mobileToolsOpen}
        triggerRef={toolsTriggerRef}
        gridEnabled={gridEnabled}
        atmosphereEnabled={atmosphereEnabled}
        satellitesEnabled={satellitesEnabled}
        arEnabled={arEnabled}
        plannerOpen={plannerOpen}
        onToggleGrid={onToggleGrid}
        onToggleAtmosphere={onToggleAtmosphere}
        onToggleSatellites={onToggleSatellites}
        onToggleAr={onToggleAr}
        onTogglePlanner={onTogglePlanner}
        onClose={() => {
          setMobileToolsOpen(false);
        }}
      />

      <DateTimePopover
        open={timePopoverOpen}
        triggerRef={timeTriggerRef}
        simulationTimeMs={simulationTimeMs}
        currentScale={currentScale}
        paused={paused}
        onUpdateTime={(cfg) => {
          if (cfg.paused !== undefined) setPaused(cfg.paused);
          onUpdateTime(cfg);
        }}
        onSelectScaleIndex={setScaleIdx}
        onClose={() => {
          setTimePopoverOpen(false);
        }}
      />

      <HudPanel
        role="toolbar"
        aria-label="Observatory sky and time controls"
        variant="pill"
        className="max-w-full overflow-hidden rounded-2xl px-2 py-1 md:rounded-(--skyra-radius-pill) md:px-2.5 md:py-1.5"
      >
        <div className="flex w-full flex-col items-center md:flex-row md:flex-nowrap md:gap-1.5">
        <div
          ref={scrollContainerRef}
          onScroll={updateScrollEdges}
          onWheel={handleHorizontalWheel}
          style={scrollMaskStyle}
          className="order-2 flex w-full min-w-0 items-center justify-around gap-1 overflow-x-auto overscroll-x-contain pt-1 touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:order-1 md:w-auto md:max-w-44 md:snap-x md:snap-proximity md:[&>button]:snap-start md:justify-start md:pt-0 lg:max-w-84 xl:max-w-84 2xl:max-w-84"
        >
          <HudButton
            variant="dock"
            active={labelsEnabled}
            onClick={onToggleLabels}
            aria-pressed={labelsEnabled}
            aria-label="Toggle star and planet labels (L)"
            title="Labels (L)"
            className="min-h-10 min-w-10 md:min-h-8 md:min-w-0"
          >
            <Tag size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">Labels</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={constellationsEnabled}
            onClick={onToggleConstellations}
            aria-pressed={constellationsEnabled}
            aria-label="Toggle constellation lines (C)"
            title="Constellations (C)"
            className="min-h-10 min-w-10 md:min-h-8 md:min-w-0"
          >
            <Orbit size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">Lines</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={gridEnabled}
            onClick={onToggleGrid}
            aria-pressed={gridEnabled}
            aria-label="Toggle horizon grid (G)"
            title="Horizon Grid (G)"
            className="hidden md:inline-flex"
          >
            <Compass size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">Grid</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={atmosphereEnabled}
            onClick={onToggleAtmosphere}
            aria-pressed={atmosphereEnabled}
            aria-label="Toggle atmospheric sky glow (A)"
            title="Atmosphere (A)"
            className="hidden md:inline-flex"
          >
            <CloudSun size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">Atmo</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={satellitesEnabled}
            onClick={onToggleSatellites}
            aria-pressed={satellitesEnabled}
            aria-label="Toggle live satellites overlay (S)"
            title="Satellites (S)"
            className="hidden md:inline-flex"
          >
            <Satellite size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">Sats</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={gyroEnabled}
            onClick={onToggleGyro}
            aria-pressed={gyroEnabled}
            aria-label="Toggle gyroscope sky pointing (Y)"
            title="Gyroscope (Y)"
            className="min-h-10 min-w-10 md:min-h-8 md:min-w-0"
          >
            <Navigation size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">Gyro</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={arEnabled}
            onClick={onToggleAr}
            aria-pressed={arEnabled}
            aria-label="Toggle live camera AR mode (R)"
            title="Camera AR (R)"
            className="hidden md:inline-flex"
          >
            <Camera size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">AR</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={plannerOpen}
            onClick={onTogglePlanner}
            aria-pressed={plannerOpen}
            aria-label="Toggle astrophotography and seeing planner (P)"
            title="Astro Planner (P)"
            className="hidden md:inline-flex"
          >
            <Aperture size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">Plan</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={nightMode}
            onClick={onToggleNightMode}
            aria-pressed={nightMode}
            aria-label="Toggle red night vision mode (N)"
            title="Night Vision (N)"
            className="min-h-10 min-w-10 md:min-h-8 md:min-w-0"
          >
            <Eye size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden lg:inline">Night</span>
          </HudButton>

          <HudButton
            ref={toolsTriggerRef}
            variant="dock"
            active={mobileToolsOpen || arEnabled || plannerOpen}
            onClick={() => {
              setMobileToolsOpen((prev) => !prev);
            }}
            aria-expanded={mobileToolsOpen}
            aria-label="More sky layers and tools"
            title="Layers & Tools"
            className="min-h-10 min-w-10 md:hidden"
          >
            <SlidersHorizontal size={15} strokeWidth={1.5} aria-hidden="true" />
          </HudButton>
        </div>

        <span
          aria-hidden="true"
          className="order-2 mx-1 hidden h-4 w-px shrink-0 bg-(--skyra-border-strong) md:inline-block"
        />

        <div className="order-1 flex w-full shrink-0 items-center justify-between gap-1 border-b border-(--skyra-border) pb-1 md:order-3 md:w-auto md:justify-start md:border-b-0 md:pb-0">
          <div className="flex items-center gap-1">
            <HudButton
              variant="dock"
              active={paused}
              onClick={() => {
                const next = !paused;
                setPaused(next);
                onUpdateTime({ paused: next });
              }}
              aria-pressed={paused}
              aria-label={paused ? "Resume simulation time" : "Pause simulation time"}
              title={paused ? "Resume" : "Pause"}
            >
              {paused ? (
                <Play size={14} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Pause size={14} strokeWidth={1.5} aria-hidden="true" />
              )}
            </HudButton>

            <span
              aria-hidden="true"
              className={`ml-0.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                paused ? "bg-amber-400/80" : "bg-emerald-400/90"
              }`}
            />
            <button
              ref={timeTriggerRef}
              type="button"
              onClick={() => {
                setTimePopoverOpen((prev) => !prev);
              }}
              aria-expanded={timePopoverOpen}
              aria-label="Open date and time picker"
              title="Set date & time"
              className="rounded-(--skyra-radius-item) px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-(--skyra-text-primary) transition-colors hover:bg-(--skyra-surface-hover) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
            >
              <span className="md:hidden">{formatClock(simulationTimeMs, true)}</span>
              <span className="hidden md:inline">{formatClock(simulationTimeMs, false)}</span>
            </button>
            <span className="hidden pr-1 text-[10px] tabular-nums text-(--skyra-text-muted) xl:inline">
              LST {formatLst(lstHours)}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <HudButton
              variant="dock"
              active={currentScale > 1}
              onClick={cycleSpeed}
              aria-label={`Simulation speed ${formatScale(currentScale)}, click to cycle`}
              title="Cycle time speed"
              className="tabular-nums"
            >
              {formatScale(currentScale)}
            </HudButton>

            <HudButton
              variant="dock"
              onClick={() => {
                setScaleIdx(0);
                setPaused(false);
                onUpdateTime({ simulationTimeMs: Date.now(), timeScale: 1, paused: false });
              }}
              aria-label="Reset to current time"
              title="Reset to now"
            >
              <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
            </HudButton>
          </div>
        </div>
        </div>
      </HudPanel>
    </div>
  );
}
