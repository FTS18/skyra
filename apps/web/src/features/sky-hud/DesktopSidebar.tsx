import type { ObserverLocation, SkyCultureMode } from "@skyra/astro-core";
import type { GridMode, GroundMode, HipsSurveyBand, HorizonProfile, SkyViewMode } from "@skyra/sky-engine";
import { HudButton } from "@skyra/ui";
import {
  Calendar,
  Check,
  CloudSun,
  EyeOff,
  Globe,
  Grid3X3,
  LayoutGrid,
  Moon,
  Mountain,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Satellite,
  Share2,
  Sparkles,
  Tag
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { triggerHaptic } from "../../lib/haptics.ts";
import type { DesktopHudLayout } from "../../lib/urlState.ts";
import {
  PlannerWorkspaceContent,
  type PlannerCoreTab,
  type PlannerWorkspaceProps
} from "../planner/PlannerWorkspaceContent.tsx";
import { SkyOptionsSection } from "../planner/SkyOptionsSection.tsx";
import { DateTimePopover } from "./DateTimePopover.tsx";
import { LocationPopover } from "./LocationPopover.tsx";
import { ObjectInfoCard, type ObjectInfoCardProps } from "./ObjectInfoCard.tsx";

type SidebarTab = "inspect" | PlannerCoreTab | "layers";

const TIME_SCALES = [1, 60, 1000, 10000] as const;

export interface DesktopSidebarProps extends Omit<PlannerWorkspaceProps, "activeTab" | "onAfterNavigate"> {
  readonly labelsEnabled: boolean;
  readonly constellationsEnabled: boolean;
  readonly constellationArtEnabled: boolean;
  readonly gridEnabled: boolean;
  readonly atmosphereEnabled: boolean;
  readonly satellitesEnabled: boolean;
  readonly atlasEnabled?: boolean;
  readonly nightMode: boolean;
  readonly isDaylight: boolean;
  readonly paused: boolean;
  readonly scaleIdx: number;
  readonly simulationTimeMs: number;
  readonly lstHours: number;
  readonly skyCulture: SkyCultureMode;
  readonly horizonProfile: HorizonProfile;
  readonly groundMode: GroundMode;
  readonly gridMode: GridMode;
  readonly viewMode: SkyViewMode;
  readonly hipsBand: HipsSurveyBand;
  readonly starMagOffset: number;
  readonly starBrightnessScale: number;
  readonly locationLabel: string;
  readonly bortleClass: number;
  readonly observerLocation: ObserverLocation;
  readonly shareCopied: boolean;
  readonly objectInfoProps: Omit<ObjectInfoCardProps, "selection" | "embedded"> | null;
  readonly onChangeLocation: (location: ObserverLocation, label: string) => void;
  readonly onChangeBortle: (bortle: number) => void;
  readonly onShareLink: () => void;
  readonly onChangeDesktopLayout: (layout: DesktopHudLayout) => void;
  readonly onToggleLabels: () => void;
  readonly onToggleConstellations: () => void;
  readonly onToggleConstellationArt: () => void;
  readonly onToggleGrid: () => void;
  readonly onToggleAtmosphere: () => void;
  readonly onCycleGroundMode: () => void;
  readonly onToggleSatellites: () => void;
  readonly onToggleAtlas?: () => void;
  readonly onOpenCosmos?: () => void;
  readonly onToggleNightMode: () => void;
  readonly onToggleImmersiveHud: () => void;
  readonly onChangeStarMagOffset: (offset: number) => void;
  readonly onChangeStarBrightnessScale: (scale: number) => void;
  readonly onChangeSkyCulture: (culture: SkyCultureMode) => void;
  readonly onChangeHorizonProfile: (profile: HorizonProfile) => void;
  readonly onChangeGroundMode: (mode: GroundMode) => void;
  readonly onChangeGridMode: (mode: GridMode) => void;
  readonly onChangeViewMode: (mode: SkyViewMode) => void;
  readonly onChangeHipsBand: (band: HipsSurveyBand) => void;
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
 * Right-side desktop workstation housing location/share controls, object inspector, overlays, planner workspaces, and time transport.
 */
export function DesktopSidebar(props: DesktopSidebarProps) {
  const {
    labelsEnabled,
    constellationsEnabled,
    constellationArtEnabled,
    gridEnabled,
    atmosphereEnabled,
    groundMode,
    satellitesEnabled,
    atlasEnabled = false,
    nightMode,
    isDaylight,
    paused,
    scaleIdx,
    simulationTimeMs,
    lstHours,
    skyCulture,
    horizonProfile,
    gridMode,
    viewMode,
    hipsBand,
    starMagOffset,
    starBrightnessScale,
    framing,
    observationEntries,
    selection,
    bortleClass,
    locationLabel,
    observerLocation,
    shareCopied,
    objectInfoProps,
    onChangeLocation,
    onChangeBortle,
    onShareLink,
    onChangeDesktopLayout,
    onToggleLabels,
    onToggleConstellations,
    onToggleConstellationArt,
    onToggleGrid,
    onToggleAtmosphere,
    onCycleGroundMode,
    onToggleSatellites,
    onToggleAtlas,
    onOpenCosmos,
    onToggleNightMode,
    onToggleImmersiveHud,
    onChangeStarMagOffset,
    onChangeStarBrightnessScale,
    onChangeSkyCulture,
    onChangeHorizonProfile,
    onChangeGroundMode,
    onChangeGridMode,
    onChangeViewMode,
    onChangeHipsBand,
    onUpdateTime,
    onResetToNow
  } = props;

  const [activeTab, setActiveTab] = useState<SidebarTab>("tonight");
  const [timePopoverOpen, setTimePopoverOpen] = useState(false);
  const timeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const lastWorkspaceTabRef = useRef<Exclude<SidebarTab, "inspect">>("tonight");
  const prevSelectionIdRef = useRef<string | null>(null);
  const currentScale = TIME_SCALES[scaleIdx] ?? 1;

  const selectedId = selection?.target.id ?? null;
  useEffect(() => {
    const prevId = prevSelectionIdRef.current;
    prevSelectionIdRef.current = selectedId;
    if (selectedId && selectedId !== prevId) {
      setActiveTab("inspect");
    } else if (!selectedId && prevId) {
      setActiveTab((curr) => (curr === "inspect" ? lastWorkspaceTabRef.current : curr));
    }
  }, [selectedId]);

  const selectTab = (tab: SidebarTab) => {
    if (tab !== "inspect") {
      lastWorkspaceTabRef.current = tab;
    }
    setActiveTab(tab);
  };

  const groundButtonLabel =
    groundMode === "solid" ? "Solid" : groundMode === "off" ? "360°" : "Horizon";
  const quickToggles = [
    { label: "Labels", active: labelsEnabled, icon: Tag, onClick: onToggleLabels, shortcut: "L" },
    { label: "Lines", active: constellationsEnabled, icon: Orbit, onClick: onToggleConstellations, shortcut: "C" },
    { label: "Grid", active: gridEnabled, icon: Grid3X3, onClick: onToggleGrid, shortcut: "G" },
    { label: "Atmo", active: atmosphereEnabled, icon: CloudSun, onClick: onToggleAtmosphere, shortcut: "A" },
    { label: groundButtonLabel, active: groundMode !== "off", icon: Mountain, onClick: onCycleGroundMode, shortcut: "U" },
    { label: "Sats", active: satellitesEnabled, icon: Satellite, onClick: onToggleSatellites, shortcut: "S" },
    ...(onToggleAtlas ? [{ label: "Atlas", active: atlasEnabled, icon: Globe, onClick: onToggleAtlas, shortcut: "Live" }] : [])
  ] as const;

  const tabs: ReadonlyArray<{ readonly id: SidebarTab; readonly label: string; readonly dotHex?: string }> = [
    ...(selection
      ? [{ id: "inspect" as const, label: "Inspect", dotHex: selection.colorHex }]
      : []),
    { id: "tonight", label: "Tonight" },
    { id: "log", label: observationEntries.length > 0 ? `Log (${String(observationEntries.length)})` : "Log" },
    { id: "optics", label: framing.enabled ? "Optics •" : "Optics" },
    { id: "mount", label: "Mount" },
    { id: "layers", label: "Layers" }
  ];

  const cycleSpeed = () => {
    triggerHaptic("light");
    const nextIdx = (scaleIdx + 1) % TIME_SCALES.length;
    const nextScale = TIME_SCALES[nextIdx] ?? 1;
    onUpdateTime({ timeScale: nextScale });
  };

  return (
    <aside
      aria-label="Desktop observatory sidebar"
      className="relative z-20 hidden h-dvh w-92 shrink-0 select-text flex-col border-l border-(--skyra-border) bg-(--skyra-surface-elevated) text-xs backdrop-blur-xl lg:flex xl:w-96"
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col">
          <header className="relative z-30 flex shrink-0 items-center justify-between gap-1.5 px-3 pt-3 pb-2.5">
            <LocationPopover
              bortleClass={bortleClass}
              initialLabel={locationLabel}
              initialLocation={observerLocation}
              compact
              popoverAlign="left"
              onChangeLocation={onChangeLocation}
              onChangeBortle={onChangeBortle}
            />

            <div className="flex shrink-0 items-center gap-1">
              {onOpenCosmos && (
                <HudButton
                  variant="surface"
                  shape="control"
                  onClick={() => {
                    triggerHaptic("light");
                    onOpenCosmos();
                  }}
                  aria-label="Open Skyra Cosmos hub"
                  data-tip="Daily APOD, Live Sun/Earth, Multi-Band Compare & Reels"
                  className="h-7 min-h-0 w-7 px-0 text-(--skyra-accent)"
                >
                  <Sparkles size={12} strokeWidth={1.5} aria-hidden="true" />
                </HudButton>
              )}

              <HudButton
                variant="surface"
                shape="control"
                onClick={onShareLink}
                aria-label={shareCopied ? "Share link copied" : "Copy shareable sky link"}
                data-tip={shareCopied ? "Link copied!" : "Copy shareable deep link"}
                className="h-7 min-h-0 w-7 px-0"
              >
                {shareCopied ? (
                  <Check size={12} strokeWidth={1.5} className="text-emerald-400" aria-hidden="true" />
                ) : (
                  <Share2 size={12} strokeWidth={1.5} aria-hidden="true" />
                )}
              </HudButton>

              <HudButton
                variant="surface"
                shape="control"
                onClick={() => {
                  triggerHaptic("light");
                  setTimePopoverOpen(false);
                  onChangeDesktopLayout("dock");
                }}
                aria-label="Switch to floating bottom dock mode"
                data-tip="Switch to floating bottom dock layout"
                className="h-7 min-h-0 gap-1 px-2 py-0.5 text-[10px]"
              >
                <LayoutGrid size={11} strokeWidth={1.5} aria-hidden="true" />
                <span>Dock</span>
              </HudButton>

              {isDaylight && (
                <HudButton
                  variant="surface"
                  shape="control"
                  active={nightMode}
                  onClick={onToggleNightMode}
                  aria-pressed={nightMode}
                  aria-label="Preview normal night sky during daytime (N)"
                  data-tip="Preview dark night sky during daytime (N)"
                  className="h-7 min-h-0 w-7 px-0"
                >
                  <Moon size={12} strokeWidth={1.5} aria-hidden="true" />
                </HudButton>
              )}

              <HudButton
                variant="surface"
                shape="control"
                onClick={onToggleImmersiveHud}
                aria-label="Hide sky HUD controls (H)"
                data-tip="Hide HUD controls (H)"
                className="h-7 min-h-0 w-7 px-0 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              >
                <EyeOff size={12} strokeWidth={1.5} aria-hidden="true" />
              </HudButton>
            </div>
          </header>

          <div
            role="toolbar"
            aria-label="Quick sky overlays"
            className={`grid shrink-0 gap-1 px-3 pb-2.5 ${onToggleAtlas ? "grid-cols-7" : "grid-cols-6"}`}
          >
            {quickToggles.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    item.onClick();
                  }}
                  aria-pressed={item.active}
                  data-tip={`Toggle ${item.label} (${item.shortcut})`}
                  className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-(--skyra-radius-item) px-1 py-1.5 text-[10px] leading-none font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                    item.active
                      ? "bg-sky-400/16 text-(--skyra-accent)"
                      : "bg-(--skyra-surface-hover)/25 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/60 hover:text-(--skyra-text-primary)"
                  }`}
                >
                  <Icon size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div
            role="tablist"
            aria-label="Observatory workspace sections"
            className={`grid shrink-0 ${selection ? "grid-cols-6" : "grid-cols-5"} border-b border-(--skyra-border) px-2.5`}
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-tip={
                    tab.id === "inspect"
                      ? "Inspect selected object"
                      : tab.id === "tonight"
                        ? "Weather, Moon, Panchang, Tonight's picks & passes"
                        : tab.id === "log"
                          ? "Saved targets & CSV / N.I.N.A export"
                          : tab.id === "optics"
                            ? "Camera sensor, eyepiece, Telrad & polar reticles"
                            : tab.id === "mount"
                              ? "ASCOM Alpaca / LX200 telescope mount bridge"
                              : "Sky cultures, coordinate grids, HiPS & star limits"
                  }
                  onClick={() => {
                    selectTab(tab.id);
                  }}
                  className={`-mb-px flex items-center justify-center gap-1 border-b-2 px-1 py-2 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                    active
                      ? "border-(--skyra-accent) font-semibold text-(--skyra-text-primary)"
                      : "border-transparent font-medium text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  {tab.dotHex && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: tab.dotHex }}
                    />
                  )}
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-3.5 text-[11px]">
            {activeTab === "inspect" && selection && objectInfoProps ? (
              <ObjectInfoCard
                {...objectInfoProps}
                selection={selection}
                embedded
              />
            ) : activeTab === "layers" ? (
              <SkyOptionsSection
                skyCulture={skyCulture}
                constellationArtEnabled={constellationArtEnabled}
                horizonProfile={horizonProfile}
                groundMode={groundMode}
                gridMode={gridMode}
                viewMode={viewMode}
                hipsBand={hipsBand}
                starMagOffset={starMagOffset}
                starBrightnessScale={starBrightnessScale}
                onChangeStarMagOffset={onChangeStarMagOffset}
                onChangeStarBrightnessScale={onChangeStarBrightnessScale}
                onChangeSkyCulture={onChangeSkyCulture}
                onToggleConstellationArt={onToggleConstellationArt}
                onChangeHorizonProfile={onChangeHorizonProfile}
                onChangeGroundMode={onChangeGroundMode}
                onChangeGridMode={onChangeGridMode}
                onChangeViewMode={onChangeViewMode}
                onChangeHipsBand={onChangeHipsBand}
                embedded
              />
            ) : (
              <PlannerWorkspaceContent {...props} activeTab={activeTab === "inspect" ? "tonight" : activeTab} />
            )}
          </div>

          <div className="relative shrink-0">
            <div className="pointer-events-none absolute inset-x-3 top-0 z-40">
              <div className="pointer-events-auto relative">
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
              </div>
            </div>

            <footer className="flex items-center justify-between gap-1 border-t border-(--skyra-border) bg-(--skyra-surface-solid)/45 px-3 py-2">
              <HudButton
                variant="surface"
                shape="control"
                active={paused}
                onClick={() => {
                  triggerHaptic("light");
                  onUpdateTime({ paused: !paused });
                }}
                aria-pressed={paused}
                aria-label={paused ? "Resume simulation time" : "Pause simulation time"}
                data-tip={paused ? "Resume sky time (Space)" : "Pause sky time (Space)"}
                className="h-7 min-h-0 w-7 shrink-0 px-0"
              >
                {paused ? (
                  <Play size={12} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Pause size={12} strokeWidth={1.5} aria-hidden="true" />
                )}
              </HudButton>

              <button
                ref={timeTriggerRef}
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  setTimePopoverOpen((prev) => !prev);
                }}
                aria-expanded={timePopoverOpen}
                aria-label="Open date and time controls"
                data-tip="Edit simulation date/time or jump forward/back"
                className="inline-flex h-7 min-w-0 flex-1 items-center justify-between gap-1.5 overflow-hidden rounded-(--skyra-radius-control) border border-(--skyra-border) bg-(--skyra-surface) px-2.5 text-[11px] font-medium tabular-nums text-(--skyra-text-primary) transition-colors hover:border-(--skyra-border-strong) hover:bg-(--skyra-surface-hover) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${paused ? "bg-amber-400/80" : "bg-emerald-400/90"}`}
                  />
                  <span className="truncate">{formatClockCompact(simulationTimeMs)}</span>
                  <span className="shrink-0 text-[10px] text-(--skyra-text-muted)">
                    LST {formatLst(lstHours)}
                  </span>
                </span>
                <Calendar size={11} strokeWidth={1.5} className="shrink-0 text-(--skyra-text-secondary)" aria-hidden="true" />
              </button>

              <div className="flex shrink-0 items-center gap-1">
                <HudButton
                  variant="surface"
                  shape="control"
                  active={currentScale > 1}
                  onClick={cycleSpeed}
                  aria-label={`Simulation speed ${formatScale(currentScale)}, click to cycle`}
                  data-tip="Cycle simulation speed (1×, 60×, 1kx, 10kx)"
                  className="h-7 min-h-0 px-2 text-[11px] tabular-nums"
                >
                  {formatScale(currentScale)}
                </HudButton>
                <HudButton
                  variant="surface"
                  shape="control"
                  onClick={() => {
                    triggerHaptic("medium");
                    onUpdateTime({ simulationTimeMs: Date.now(), timeScale: 1, paused: false });
                    onResetToNow?.();
                  }}
                  aria-label="Reset to current time"
                  data-tip="Reset clock to live time"
                  className="h-7 min-h-0 w-7 px-0"
                >
                  <RotateCcw size={12} strokeWidth={1.5} aria-hidden="true" />
                </HudButton>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </aside>
  );
}
