import { HudButton, HudPanel } from "@skyra/ui";
import {
  Aperture,
  Calendar,
  Camera,
  CloudSun,
  Compass,
  Moon,
  Navigation,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Satellite,
  Search,
  SlidersHorizontal,
  Tag
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent
} from "react";
import { useIsMobile } from "../../hooks/useIsMobile.ts";
import { triggerHaptic } from "../../lib/haptics.ts";
import { DateTimePopover } from "./DateTimePopover.tsx";
import { MobileToolsPopover } from "./MobileToolsPopover.tsx";

const TIME_SCALES = [1, 60, 1000, 10000] as const;

export interface ObservatoryDockProps {
  readonly labelsEnabled: boolean;
  readonly constellationsEnabled: boolean;
  readonly constellationArtEnabled: boolean;
  readonly gridEnabled: boolean;
  readonly atmosphereEnabled: boolean;
  readonly satellitesEnabled: boolean;
  readonly gyroEnabled: boolean;
  readonly arEnabled: boolean;
  readonly immersiveHudHidden: boolean;
  readonly plannerOpen: boolean;
  readonly nightMode: boolean;
  readonly isDaylight?: boolean;
  readonly simulationTimeMs: number;
  readonly lstHours: number;
  readonly starMagOffset: number;
  readonly starBrightnessScale: number;
  readonly onChangeStarMagOffset: (offset: number) => void;
  readonly onChangeStarBrightnessScale: (scale: number) => void;
  readonly onOpenSearch?: () => void;
  readonly onResetToNow?: () => void;
  readonly onToggleLabels: () => void;
  readonly onToggleConstellations: () => void;
  readonly onToggleConstellationArt: () => void;
  readonly onToggleGrid: () => void;
  readonly onToggleAtmosphere: () => void;
  readonly onToggleSatellites: () => void;
  readonly onToggleGyro: () => void;
  readonly onToggleAr: () => void;
  readonly onToggleImmersiveHud: () => void;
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
    hour12: false,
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
  constellationArtEnabled,
  gridEnabled,
  atmosphereEnabled,
  satellitesEnabled,
  gyroEnabled,
  arEnabled,
  immersiveHudHidden,
  plannerOpen,
  nightMode,
  isDaylight = false,
  simulationTimeMs,
  lstHours,
  starMagOffset,
  starBrightnessScale,
  onChangeStarMagOffset,
  onChangeStarBrightnessScale,
  onOpenSearch,
  onResetToNow,
  onToggleLabels,
  onToggleConstellations,
  onToggleConstellationArt,
  onToggleGrid,
  onToggleAtmosphere,
  onToggleSatellites,
  onToggleGyro,
  onToggleAr,
  onToggleImmersiveHud,
  onTogglePlanner,
  onToggleNightMode,
  onUpdateTime
}: ObservatoryDockProps) {
  const [paused, setPaused] = useState(false);
  const [scaleIdx, setScaleIdx] = useState(0);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [timePopoverOpen, setTimePopoverOpen] = useState(false);
  const [scrubbingTime, setScrubbingTime] = useState(false);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
  const toolsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const timeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrubRef = useRef<{
    pointerId: number;
    startX: number;
    startTimeMs: number;
    didDrag: boolean;
    lastHourBucket: number;
  } | null>(null);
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

  const isMobile = useIsMobile();
  const dockShape = isMobile ? "control" : "pill";

  const cycleSpeed = () => {
    triggerHaptic("light");
    const nextIdx = (scaleIdx + 1) % TIME_SCALES.length;
    const nextScale = TIME_SCALES[nextIdx] ?? 1;
    setScaleIdx(nextIdx);
    setPaused(false);
    onUpdateTime({ timeScale: nextScale, paused: false });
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
      setPaused(true);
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
    <div className="pointer-events-auto relative w-full max-w-full md:w-auto">
      <MobileToolsPopover
        open={mobileToolsOpen}
        triggerRef={toolsTriggerRef}
        gridEnabled={gridEnabled}
        atmosphereEnabled={atmosphereEnabled}
        constellationArtEnabled={constellationArtEnabled}
        satellitesEnabled={satellitesEnabled}
        arEnabled={arEnabled}
        immersiveHudHidden={immersiveHudHidden}
        plannerOpen={plannerOpen}
        starMagOffset={starMagOffset}
        starBrightnessScale={starBrightnessScale}
        onChangeStarMagOffset={onChangeStarMagOffset}
        onChangeStarBrightnessScale={onChangeStarBrightnessScale}
        onToggleGrid={onToggleGrid}
        onToggleAtmosphere={onToggleAtmosphere}
        onToggleConstellationArt={onToggleConstellationArt}
        onToggleSatellites={onToggleSatellites}
        onToggleAr={onToggleAr}
        onToggleImmersiveHud={onToggleImmersiveHud}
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
        variant={isMobile ? "panel" : "pill"}
        className="w-full overflow-hidden p-1.5 md:w-auto md:px-2.5 md:py-1.5"
      >
        <div className="flex w-full flex-col items-center md:flex-row md:flex-nowrap md:gap-1.5">
        <div
          ref={scrollContainerRef}
          onScroll={updateScrollEdges}
          onWheel={handleHorizontalWheel}
          style={scrollMaskStyle}
          className={`order-2 grid w-full min-w-0 ${
            isDaylight ? "grid-cols-5" : "grid-cols-4"
          } items-center gap-1 pt-1.5 md:order-1 md:flex md:w-auto md:max-w-44 md:snap-x md:snap-proximity md:justify-start md:overflow-x-auto md:overscroll-x-contain md:pt-0 md:touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:[&>button]:snap-start lg:max-w-84 xl:max-w-84 2xl:max-w-84`}
        >
          <HudButton
            variant="dock"
            shape={dockShape}
            active={labelsEnabled}
            onClick={onToggleLabels}
            aria-pressed={labelsEnabled}
            aria-label="Toggle star and planet labels (L)"
            title="Labels (L)"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:min-h-8 md:w-auto md:flex-row md:gap-1.5 md:px-3 md:py-1.5"
          >
            <Tag size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none md:hidden">Labels</span>
            <span className="hidden lg:inline">Labels</span>
          </HudButton>

          <HudButton
            variant="dock"
            shape={dockShape}
            active={constellationsEnabled}
            onClick={onToggleConstellations}
            aria-pressed={constellationsEnabled}
            aria-label="Toggle constellation lines (C)"
            title="Constellations (C)"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:min-h-8 md:w-auto md:flex-row md:gap-1.5 md:px-3 md:py-1.5"
          >
            <Orbit size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none md:hidden">Lines</span>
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
            shape={dockShape}
            active={gyroEnabled}
            onClick={onToggleGyro}
            aria-pressed={gyroEnabled}
            aria-label="Toggle gyroscope sky pointing (Y)"
            title="Gyroscope (Y)"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:min-h-8 md:w-auto md:flex-row md:gap-1.5 md:px-3 md:py-1.5"
          >
            <Navigation size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none md:hidden">Gyro</span>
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

          {isDaylight && (
            <HudButton
              variant="dock"
              shape={dockShape}
              active={nightMode}
              onClick={onToggleNightMode}
              aria-pressed={nightMode}
              aria-label="Preview normal night sky during daytime (N)"
              title="Night Sky (N)"
              className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:min-h-8 md:w-auto md:flex-row md:gap-1.5 md:px-3 md:py-1.5"
            >
              <Moon size={15} strokeWidth={1.5} aria-hidden="true" />
              <span className="text-[10px] font-medium leading-none md:hidden">Night</span>
              <span className="hidden lg:inline">Night</span>
            </HudButton>
          )}

          <HudButton
            ref={toolsTriggerRef}
            variant="dock"
            shape={dockShape}
            active={mobileToolsOpen || arEnabled || plannerOpen}
            onClick={() => {
              setMobileToolsOpen((prev) => !prev);
            }}
            aria-expanded={mobileToolsOpen}
            aria-label="More sky layers and tools"
            title="Layers & Tools"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:hidden"
          >
            <SlidersHorizontal size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none">More</span>
          </HudButton>
        </div>

        <span
          aria-hidden="true"
          className="order-2 mx-1 hidden h-4 w-px shrink-0 bg-(--skyra-border-strong) md:inline-block"
        />

        <div className="order-1 flex w-full shrink-0 items-center justify-between gap-1.5 border-b border-(--skyra-border) pb-1.5 md:order-3 md:w-auto md:justify-start md:gap-1 md:border-b-0 md:pb-0">
          <div className="flex min-w-0 flex-1 items-center gap-1 md:flex-none">
            <HudButton
              variant="dock"
              shape={dockShape}
              active={paused}
              onClick={() => {
                triggerHaptic("light");
                const next = !paused;
                setPaused(next);
                onUpdateTime({ paused: next });
              }}
              aria-pressed={paused}
              aria-label={paused ? "Resume simulation time" : "Pause simulation time"}
              title={paused ? "Resume" : "Pause"}
              className="h-9 min-h-0 min-w-9 shrink-0 border border-(--skyra-border) bg-(--skyra-surface-hover)/45 px-0 transition-transform active:scale-95 md:h-auto md:min-h-8 md:min-w-0 md:border-transparent md:bg-transparent md:px-3"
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
              aria-label="Open date picker or slide horizontally to scrub time"
              title="Tap for date/time or drag left/right to scrub"
              className={`inline-flex h-9 min-w-0 flex-1 touch-none items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-(--skyra-radius-control) border px-2 py-1 text-[11px] font-medium tabular-nums text-(--skyra-text-primary) transition-all hover:bg-(--skyra-surface-hover) active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) md:h-auto md:min-h-0 md:flex-none md:shrink-0 md:justify-start md:gap-1.5 md:px-1.5 md:py-0.5 ${
                scrubbingTime
                  ? "scale-[1.03] border-sky-400/60 bg-sky-500/20"
                  : "border-(--skyra-border) bg-(--skyra-surface-hover)/45 md:border-transparent md:bg-transparent"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  paused ? "bg-amber-400/80" : "bg-emerald-400/90"
                }`}
              />
              <span className="truncate md:hidden">{formatClock(simulationTimeMs, true)}</span>
              <Calendar
                size={11}
                strokeWidth={1.5}
                className="shrink-0 text-(--skyra-text-muted) md:hidden"
                aria-hidden="true"
              />
              <span className="hidden md:inline">{formatClock(simulationTimeMs, false)}</span>
            </button>
            <span className="hidden pr-1 text-[10px] tabular-nums text-(--skyra-text-muted) xl:inline">
              LST {formatLst(lstHours)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <HudButton
              variant="dock"
              shape={dockShape}
              active={currentScale > 1}
              onClick={cycleSpeed}
              aria-label={`Simulation speed ${formatScale(currentScale)}, click to cycle`}
              title="Cycle time speed"
              className="h-9 min-h-0 min-w-10 shrink-0 border border-(--skyra-border) bg-(--skyra-surface-hover)/45 px-2 text-[11px] tabular-nums transition-transform active:scale-95 md:h-auto md:min-h-8 md:min-w-0 md:border-transparent md:bg-transparent md:px-3 md:text-xs"
            >
              {formatScale(currentScale)}
            </HudButton>

            <HudButton
              variant="dock"
              shape={dockShape}
              onClick={() => {
                triggerHaptic("medium");
                setScaleIdx(0);
                setPaused(false);
                onUpdateTime({ simulationTimeMs: Date.now(), timeScale: 1, paused: false });
                onResetToNow?.();
              }}
              aria-label="Reset to current time"
              title="Reset to now"
              className="h-9 min-h-0 min-w-9 shrink-0 border border-(--skyra-border) bg-(--skyra-surface-hover)/45 px-0 transition-transform active:scale-95 md:h-auto md:min-h-8 md:min-w-0 md:border-transparent md:bg-transparent md:px-3"
            >
              <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
            </HudButton>

            {onOpenSearch && (
              <HudButton
                variant="dock"
                shape={dockShape}
                onClick={onOpenSearch}
                aria-label="Search celestial objects"
                title="Search sky"
                className="h-9 min-h-0 min-w-9 shrink-0 border border-(--skyra-border) bg-(--skyra-surface-hover)/45 px-0 transition-transform active:scale-95 sm:hidden"
              >
                <Search size={14} strokeWidth={1.5} aria-hidden="true" />
              </HudButton>
            )}
          </div>
        </div>
        </div>
      </HudPanel>
    </div>
  );
}
