import type { GroundMode } from "@skyra/sky-engine";
import { HudButton, HudPanel } from "@skyra/ui";
import {
  Aperture,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Compass,
  EyeOff,
  Globe,
  Moon,
  Mountain,
  Navigation,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Satellite,
  Search,
  SlidersHorizontal,
  Sparkles,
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
import { triggerHaptic } from "../../lib/haptics.ts";
import { DateTimePopover } from "./DateTimePopover.tsx";
import { MobileToolsPopover } from "./MobileToolsPopover.tsx";

const TIME_SCALES = [1, 60, 1000, 10000] as const;

export interface ObservatoryDockProps {
  readonly labelsEnabled: boolean;
  readonly constellationsEnabled: boolean;
  readonly gridEnabled: boolean;
  readonly atmosphereEnabled: boolean;
  readonly groundMode: GroundMode;
  readonly satellitesEnabled: boolean;
  readonly atlasEnabled?: boolean;
  readonly gyroEnabled: boolean;
  readonly arEnabled: boolean;
  readonly plannerOpen: boolean;
  readonly nightMode: boolean;
  readonly isDaylight?: boolean;
  readonly simulationTimeMs: number;
  readonly lstHours: number;
  readonly paused: boolean;
  readonly scaleIdx: number;
  readonly onOpenSearch?: () => void;
  readonly onResetToNow?: () => void;
  readonly onToggleLabels: () => void;
  readonly onToggleConstellations: () => void;
  readonly onToggleGrid: () => void;
  readonly onToggleAtmosphere: () => void;
  readonly onCycleGroundMode: () => void;
  readonly onToggleSatellites: () => void;
  readonly onToggleAtlas?: () => void;
  readonly onOpenCosmos?: () => void;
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
  gridEnabled,
  atmosphereEnabled,
  groundMode,
  satellitesEnabled,
  atlasEnabled = false,
  gyroEnabled,
  arEnabled,
  plannerOpen,
  nightMode,
  isDaylight = false,
  simulationTimeMs,
  lstHours,
  paused,
  scaleIdx,
  onOpenSearch,
  onResetToNow,
  onToggleLabels,
  onToggleConstellations,
  onToggleGrid,
  onToggleAtmosphere,
  onCycleGroundMode,
  onToggleSatellites,
  onToggleAtlas,
  onOpenCosmos,
  onToggleGyro,
  onToggleAr,
  onToggleImmersiveHud,
  onTogglePlanner,
  onToggleNightMode,
  onUpdateTime
}: ObservatoryDockProps) {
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

  const scrollDockBy = (deltaPx: number) => {
    scrollContainerRef.current?.scrollBy({ left: deltaPx, behavior: "smooth" });
  };

  return (
    <div className="pointer-events-auto relative w-full max-w-full md:w-auto">
      <MobileToolsPopover
        open={mobileToolsOpen}
        triggerRef={toolsTriggerRef}
        gridEnabled={gridEnabled}
        atmosphereEnabled={atmosphereEnabled}
        groundMode={groundMode}
        satellitesEnabled={satellitesEnabled}
        atlasEnabled={atlasEnabled}
        arEnabled={arEnabled}
        nightMode={nightMode}
        isDaylight={isDaylight}
        onToggleGrid={onToggleGrid}
        onToggleAtmosphere={onToggleAtmosphere}
        onCycleGroundMode={onCycleGroundMode}
        onToggleSatellites={onToggleSatellites}
        {...(onToggleAtlas ? { onToggleAtlas } : {})}
        {...(onOpenCosmos ? { onOpenCosmos } : {})}
        onToggleAr={onToggleAr}
        onToggleNightMode={onToggleNightMode}
        onToggleImmersiveHud={onToggleImmersiveHud}
        onClose={() => {
          setMobileToolsOpen(false);
        }}
      />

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
        role="toolbar"
        aria-label="Observatory sky and time controls"
        variant="panel"
        className="w-full overflow-hidden p-1.5 md:w-auto md:rounded-(--skyra-radius-pill) md:px-2.5 md:py-1.5"
      >
        <div className="flex w-full flex-col items-center md:flex-row md:flex-nowrap md:gap-1.5">
        <div className="order-2 flex w-full min-w-0 items-center md:order-1 md:w-auto">
          {scrollEdges.left && (
            <button
              type="button"
              onClick={() => {
                scrollDockBy(-120);
              }}
              aria-label="Scroll sky controls left"
              className="hidden h-7 w-6 shrink-0 items-center justify-center rounded-full text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) md:inline-flex"
            >
              <ChevronLeft size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        <div
          ref={scrollContainerRef}
          onScroll={updateScrollEdges}
          onWheel={handleHorizontalWheel}
          style={scrollMaskStyle}
          className="grid w-full min-w-0 grid-cols-5 items-center gap-1 pt-1.5 md:flex md:w-auto md:max-w-none md:snap-x md:snap-proximity md:justify-start md:overflow-x-auto md:overscroll-x-contain md:pt-0 md:touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:[&>button]:snap-start"
        >
          <HudButton
            variant="dock"
            shape="control"
            active={labelsEnabled}
            onClick={onToggleLabels}
            aria-pressed={labelsEnabled}
            aria-label="Toggle star and planet labels (L)"
            data-tip="Toggle star & object labels (L)"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:min-h-8 md:w-auto md:flex-row md:gap-1.5 md:rounded-(--skyra-radius-pill) md:px-2.5 md:py-1.5 xl:px-3"
          >
            <Tag size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none md:hidden">Labels</span>
            <span className="hidden xl:inline">Labels</span>
          </HudButton>

          <HudButton
            variant="dock"
            shape="control"
            active={constellationsEnabled}
            onClick={onToggleConstellations}
            aria-pressed={constellationsEnabled}
            aria-label="Toggle constellation lines (C)"
            data-tip="Toggle constellation & culture lines (C)"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:min-h-8 md:w-auto md:flex-row md:gap-1.5 md:rounded-(--skyra-radius-pill) md:px-2.5 md:py-1.5 xl:px-3"
          >
            <Orbit size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none md:hidden">Lines</span>
            <span className="hidden xl:inline">Lines</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={gridEnabled}
            onClick={onToggleGrid}
            aria-pressed={gridEnabled}
            aria-label="Toggle horizon grid (G)"
            data-tip="Toggle Alt/Az & RA/Dec coordinate grid (G)"
            className="hidden md:inline-flex md:px-2.5 xl:px-3"
          >
            <Compass size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden xl:inline">Grid</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={atmosphereEnabled}
            onClick={onToggleAtmosphere}
            aria-pressed={atmosphereEnabled}
            aria-label="Toggle atmospheric sky glow (A)"
            data-tip="Toggle twilight glow & refraction (A)"
            className="hidden md:inline-flex md:px-2.5 xl:px-3"
          >
            <CloudSun size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden xl:inline">Atmo</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={groundMode !== "off"}
            onClick={onCycleGroundMode}
            aria-pressed={groundMode !== "off"}
            aria-label={`Horizon ground mode: ${groundMode} (U)`}
            data-tip={
              groundMode === "translucent"
                ? "Horizon: Translucent (dimmed below-horizon sky · click for Solid) (U)"
                : groundMode === "solid"
                  ? "Horizon: Solid opaque earth (click for Off / 360° sky) (U)"
                  : "Horizon: Off / 360° sky (click for Translucent) (U)"
            }
            className="hidden md:inline-flex md:px-2.5 xl:px-3"
          >
            <Mountain size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden xl:inline">
              {groundMode === "solid" ? "Solid" : groundMode === "off" ? "Sky 360°" : "Horizon"}
            </span>
          </HudButton>

          <HudButton
            variant="dock"
            active={satellitesEnabled}
            onClick={onToggleSatellites}
            aria-pressed={satellitesEnabled}
            aria-label="Toggle live satellites overlay (S)"
            data-tip="Toggle live satellites & space stations (S)"
            className="hidden md:inline-flex md:px-2.5 xl:px-3"
          >
            <Satellite size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden xl:inline">Sats</span>
          </HudButton>

          {onToggleAtlas && (
            <HudButton
              variant="dock"
              active={atlasEnabled}
              onClick={onToggleAtlas}
              aria-pressed={atlasEnabled}
              aria-label="Toggle Skyra Live Atlas community footprints"
              data-tip="Toggle Live Atlas community photos on 3D sky"
              className="hidden md:inline-flex md:px-2.5 xl:px-3"
            >
              <Globe size={15} strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden xl:inline">Atlas</span>
            </HudButton>
          )}

          {onOpenCosmos && (
            <HudButton
              variant="dock"
              onClick={onOpenCosmos}
              aria-label="Open Skyra Cosmos hub"
              data-tip="Daily APOD, 4K wallpapers, Live Sun/Earth, Multi-Band Compare & Reels"
              className="hidden md:inline-flex md:px-2.5 xl:px-3"
            >
              <Sparkles size={15} strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden xl:inline">Cosmos</span>
            </HudButton>
          )}

          <HudButton
            variant="dock"
            shape="control"
            active={gyroEnabled}
            onClick={onToggleGyro}
            aria-pressed={gyroEnabled}
            aria-label="Toggle gyroscope sky pointing (Y)"
            data-tip="Toggle gyroscope pointing (Y)"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:min-h-8 md:w-auto md:flex-row md:gap-1.5 md:rounded-(--skyra-radius-pill) md:px-2.5 md:py-1.5 lg:hidden"
          >
            <Navigation size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none md:hidden">Gyro</span>
          </HudButton>

          <HudButton
            variant="dock"
            active={arEnabled}
            onClick={onToggleAr}
            aria-pressed={arEnabled}
            aria-label="Toggle live camera AR mode (R)"
            data-tip="Toggle live camera AR overlay (R)"
            className="hidden md:inline-flex md:px-2.5 lg:hidden"
          >
            <Camera size={15} strokeWidth={1.5} aria-hidden="true" />
          </HudButton>

          <HudButton
            variant="dock"
            shape="control"
            active={plannerOpen}
            onClick={onTogglePlanner}
            aria-pressed={plannerOpen}
            aria-label="Toggle astrophotography and seeing planner (P)"
            data-tip="Open Astro Planner, Optics, Mount & Sky Layers (P)"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:min-h-8 md:w-auto md:flex-row md:gap-1.5 md:rounded-(--skyra-radius-pill) md:px-2.5 md:py-1.5 xl:px-3"
          >
            <Aperture size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none md:hidden">Plan</span>
            <span className="hidden xl:inline">Plan</span>
          </HudButton>

          {isDaylight && (
            <HudButton
              variant="dock"
              active={nightMode}
              onClick={onToggleNightMode}
              aria-pressed={nightMode}
              aria-label="Preview normal night sky during daytime (N)"
              data-tip="Preview dark night sky during daytime (N)"
              className="hidden md:inline-flex md:px-2.5 xl:px-3"
            >
              <Moon size={15} strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden xl:inline">Night</span>
            </HudButton>
          )}

          <HudButton
            variant="dock"
            onClick={onToggleImmersiveHud}
            aria-label="Hide sky HUD controls (H)"
            data-tip="Hide HUD controls for full-screen sky (H)"
            className="hidden md:inline-flex md:px-2"
          >
            <EyeOff size={15} strokeWidth={1.5} aria-hidden="true" />
          </HudButton>

          <HudButton
            ref={toolsTriggerRef}
            variant="dock"
            shape="control"
            active={mobileToolsOpen || arEnabled || (isDaylight && nightMode)}
            onClick={() => {
              setMobileToolsOpen((prev) => !prev);
            }}
            aria-expanded={mobileToolsOpen}
            aria-label="Quick overlay and display controls"
            data-tip="Quick sky controls"
            className="min-h-12 w-full flex-col gap-1 px-1 py-1.5 transition-transform active:scale-[0.97] md:hidden"
          >
            <SlidersHorizontal size={15} strokeWidth={1.5} aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none">More</span>
          </HudButton>
        </div>
        {scrollEdges.right && (
          <button
            type="button"
            onClick={() => {
              scrollDockBy(120);
            }}
            aria-label="Scroll sky controls right"
            className="hidden h-7 w-6 shrink-0 items-center justify-center rounded-full text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) md:inline-flex"
          >
            <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </button>
        )}
        </div>

        <div className="order-1 flex w-full shrink-0 items-center justify-between gap-1.5 border-b border-(--skyra-border) pb-1.5 md:hidden">
          <div className="flex min-w-0 flex-1 items-center gap-1 md:flex-none">
            <HudButton
              variant="dock"
              shape="control"
              active={paused}
              onClick={() => {
                triggerHaptic("light");
                onUpdateTime({ paused: !paused });
              }}
              aria-pressed={paused}
              aria-label={paused ? "Resume simulation time" : "Pause simulation time"}
              data-tip={paused ? "Resume sky time (Space)" : "Pause sky time (Space)"}
              className="h-9 min-h-0 min-w-9 shrink-0 border border-(--skyra-border) bg-(--skyra-surface-hover)/45 px-0 transition-transform active:scale-95 md:h-auto md:min-h-8 md:min-w-0 md:rounded-(--skyra-radius-pill) md:border-transparent md:bg-transparent md:px-3"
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
              data-tip="Click to pick date/time or drag horizontally to scrub"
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
              shape="control"
              active={currentScale > 1}
              onClick={cycleSpeed}
              aria-label={`Simulation speed ${formatScale(currentScale)}, click to cycle`}
              data-tip="Cycle simulation speed (1×, 60×, 1kx, 10kx)"
              className="h-9 min-h-0 min-w-10 shrink-0 border border-(--skyra-border) bg-(--skyra-surface-hover)/45 px-2 text-[11px] tabular-nums transition-transform active:scale-95 md:h-auto md:min-h-8 md:min-w-0 md:rounded-(--skyra-radius-pill) md:border-transparent md:bg-transparent md:px-3 md:text-xs"
            >
              {formatScale(currentScale)}
            </HudButton>

            <HudButton
              variant="dock"
              shape="control"
              onClick={() => {
                triggerHaptic("medium");
                onUpdateTime({ simulationTimeMs: Date.now(), timeScale: 1, paused: false });
                onResetToNow?.();
              }}
              aria-label="Reset to current time"
              data-tip="Reset clock to live time"
              className="h-9 min-h-0 min-w-9 shrink-0 border border-(--skyra-border) bg-(--skyra-surface-hover)/45 px-0 transition-transform active:scale-95 md:h-auto md:min-h-8 md:min-w-0 md:rounded-(--skyra-radius-pill) md:border-transparent md:bg-transparent md:px-3"
            >
              <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
            </HudButton>

            {onOpenSearch && (
              <HudButton
                variant="dock"
                shape="control"
                onClick={onOpenSearch}
                aria-label="Search celestial objects"
                data-tip="Search stars, planets, DSOs & satellites"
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
