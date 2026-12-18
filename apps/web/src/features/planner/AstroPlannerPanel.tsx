import type {
  FramingConfig,
  PolarScopeAlignment,
  SkyCultureMode,
  UpcomingAstroEvent
} from "@skyra/astro-core";
import type { GridMode, HipsSurveyBand, HorizonProfile, SkyViewMode } from "@skyra/sky-engine";
import { HudButton, HudPanel } from "@skyra/ui";
import { Aperture, Bell, BellRing, Satellite, X } from "lucide-react";
import { useState } from "react";
import type { SeeingHour } from "../../hooks/useAstroWeather.ts";
import type {
  EnrichedSelection,
  SearchableTarget,
  UpcomingStationPass
} from "../../hooks/useSkyraEngine.ts";
import type { ObservationEntry } from "../../lib/observationLog.ts";
import { FramingReticleSection } from "./FramingReticleSection.tsx";
import { MountControlSection } from "./MountControlSection.tsx";
import { ObservationLogSection } from "./ObservationLogSection.tsx";
import { SeeingConditionsSection } from "./SeeingConditionsSection.tsx";
import { SkyOptionsSection } from "./SkyOptionsSection.tsx";
import {
  TonightHighlightsSection,
  type TonightHighlightItem
} from "./TonightHighlightsSection.tsx";
import type { ObservingEquipment } from "./tonightHighlights.ts";
import { UpcomingEventsSection } from "./UpcomingEventsSection.tsx";

export interface AstroPlannerPanelProps {
  readonly framing: FramingConfig;
  readonly polarAlignment: PolarScopeAlignment;
  readonly selection: EnrichedSelection | null;
  readonly observationEntries: readonly ObservationEntry[];
  readonly weatherLoading: boolean;
  readonly weatherHours: readonly SeeingHour[];
  readonly weatherUnavailable: boolean;
  readonly moonPhaseFraction: number | null;
  readonly moonAltitudeDeg: number | null;
  readonly stationPasses: readonly UpcomingStationPass[];
  readonly highlights: readonly TonightHighlightItem[];
  readonly equipment: ObservingEquipment;
  readonly bortleClass: number;
  readonly upcomingEvents: readonly UpcomingAstroEvent[];
  readonly skyCulture: SkyCultureMode;
  readonly constellationArtEnabled: boolean;
  readonly horizonProfile: HorizonProfile;
  readonly gridMode: GridMode;
  readonly viewMode: SkyViewMode;
  readonly hipsBand: HipsSurveyBand;
  readonly starMagOffset: number;
  readonly starBrightnessScale: number;
  readonly alertsActive: boolean;
  readonly onChangeStarMagOffset: (offset: number) => void;
  readonly onChangeStarBrightnessScale: (scale: number) => void;
  readonly onChangeEquipment: (equipment: ObservingEquipment) => void;
  readonly onEnablePassAlerts: () => Promise<boolean>;
  readonly onChangeFraming: (next: FramingConfig) => void;
  readonly onFitFramingFov: (fovDeg: number) => void;
  readonly onAimAtPole: () => void;
  readonly onChangeSkyCulture: (culture: SkyCultureMode) => void;
  readonly onToggleConstellationArt: () => void;
  readonly onChangeHorizonProfile: (profile: HorizonProfile) => void;
  readonly onChangeGridMode: (mode: GridMode) => void;
  readonly onChangeViewMode: (mode: SkyViewMode) => void;
  readonly onChangeHipsBand: (band: HipsSurveyBand) => void;
  readonly onMountPointerChange: (raHours: number | null, decDeg: number | null) => void;
  readonly onUpdateObservationNote: (id: string, note: string) => void;
  readonly onDeleteObservation: (id: string) => void;
  readonly onCenterObservation: (entry: ObservationEntry) => void;
  readonly onJumpToPass: (noradId: number) => void;
  readonly onJumpToEvent: (event: UpcomingAstroEvent) => void;
  readonly onSelectHighlight: (target: SearchableTarget) => void;
  readonly onClose: () => void;
}

type PlannerTab = "all" | "weather" | "optics" | "sky" | "targets" | "mount";

const PLANNER_TABS: ReadonlyArray<{ readonly id: PlannerTab; readonly label: string }> = [
  { id: "all", label: "All" },
  { id: "weather", label: "Weather" },
  { id: "optics", label: "Optics" },
  { id: "sky", label: "Sky" },
  { id: "targets", label: "Targets" },
  { id: "mount", label: "Mount" }
];

function formatTimeHm(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function AstroPlannerPanel({
  framing,
  polarAlignment,
  selection,
  observationEntries,
  weatherLoading,
  weatherHours,
  weatherUnavailable,
  moonPhaseFraction,
  moonAltitudeDeg,
  stationPasses,
  highlights,
  equipment,
  bortleClass,
  upcomingEvents,
  skyCulture,
  constellationArtEnabled,
  horizonProfile,
  gridMode,
  viewMode,
  hipsBand,
  starMagOffset,
  starBrightnessScale,
  alertsActive,
  onChangeStarMagOffset,
  onChangeStarBrightnessScale,
  onChangeEquipment,
  onEnablePassAlerts,
  onChangeFraming,
  onFitFramingFov,
  onAimAtPole,
  onChangeSkyCulture,
  onToggleConstellationArt,
  onChangeHorizonProfile,
  onChangeGridMode,
  onChangeViewMode,
  onChangeHipsBand,
  onMountPointerChange,
  onUpdateObservationNote,
  onDeleteObservation,
  onCenterObservation,
  onJumpToPass,
  onJumpToEvent,
  onSelectHighlight,
  onClose
}: AstroPlannerPanelProps) {
  const [alertBusy, setAlertBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<PlannerTab>("all");

  const showSection = (tab: Exclude<PlannerTab, "all">) => activeTab === "all" || activeTab === tab;

  return (
    <HudPanel
      role="dialog"
      aria-label="Astrophotography and night sky planner"
      className="pointer-events-auto relative z-10 flex max-h-[84dvh] w-full select-text flex-col overflow-hidden rounded-t-2xl rounded-b-none pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:max-h-[min(70vh,560px)] sm:w-96 sm:rounded-(--skyra-radius-panel) sm:pb-0"
    >
      <div
        aria-hidden="true"
        className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-(--skyra-border-strong) sm:hidden"
      />
      <div className="flex shrink-0 items-center justify-between border-b border-(--skyra-border) px-4 py-2.5 sm:py-3">
        <div className="flex items-center gap-2">
          <Aperture size={15} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
          <h2 className="text-xs font-semibold tracking-wider uppercase text-(--skyra-text-primary)">
            Astro Planner
          </h2>
        </div>
        <HudButton
          variant="ghost"
          onClick={onClose}
          aria-label="Close Astro Planner"
          className="min-h-9 min-w-9 rounded-full p-0 sm:min-h-7 sm:min-w-7 sm:rounded-(--skyra-radius-item) sm:px-1.5 sm:py-1"
        >
          <X size={15} strokeWidth={1.5} aria-hidden="true" />
        </HudButton>
      </div>

      <div
        role="tablist"
        aria-label="Planner sections"
        className="skyra-no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-(--skyra-border) px-3.5 py-2"
      >
        {PLANNER_TABS.map((tab) => (
          <HudButton
            key={tab.id}
            role="tab"
            aria-selected={activeTab === tab.id}
            variant="dock"
            active={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
            }}
            className="min-h-8 px-2.5 py-1 text-[11px] sm:min-h-6 sm:px-2 sm:py-0.5 sm:text-[10px]"
          >
            {tab.label}
          </HudButton>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-[11px]">
        {showSection("weather") && (
          <SeeingConditionsSection
            weatherLoading={weatherLoading}
            weatherHours={weatherHours}
            weatherUnavailable={weatherUnavailable}
            moonPhaseFraction={moonPhaseFraction}
            moonAltitudeDeg={moonAltitudeDeg}
          />
        )}

        {showSection("optics") && (
          <FramingReticleSection
            framing={framing}
            polarAlignment={polarAlignment}
            onChangeFraming={onChangeFraming}
            onFitFramingFov={onFitFramingFov}
            onAimAtPole={onAimAtPole}
          />
        )}

        {showSection("sky") && (
          <SkyOptionsSection
            skyCulture={skyCulture}
            constellationArtEnabled={constellationArtEnabled}
            horizonProfile={horizonProfile}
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
            onChangeGridMode={onChangeGridMode}
            onChangeViewMode={onChangeViewMode}
            onChangeHipsBand={onChangeHipsBand}
          />
        )}

        {showSection("targets") && (
          <ObservationLogSection
            entries={observationEntries}
            framing={framing}
            onUpdateNote={onUpdateObservationNote}
            onDeleteEntry={onDeleteObservation}
            onCenterEntry={(entry) => {
              onCenterObservation(entry);
              onClose();
            }}
          />
        )}

        {showSection("mount") && (
          <MountControlSection
            selection={selection}
            onMountPointerChange={onMountPointerChange}
          />
        )}

        {showSection("targets") && (
          <>
            <TonightHighlightsSection
              highlights={highlights}
              equipment={equipment}
              bortleClass={bortleClass}
              onChangeEquipment={onChangeEquipment}
              onSelectTarget={(target) => {
                onSelectHighlight(target);
                onClose();
              }}
            />

            <UpcomingEventsSection
              events={upcomingEvents}
              onJumpToEvent={(event) => {
                onJumpToEvent(event);
                onClose();
              }}
            />

            <section aria-label="Upcoming station passes" className="border-t border-(--skyra-border) pt-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
              <Satellite size={12} strokeWidth={1.5} aria-hidden="true" />
              <span>Upcoming Bright Passes (72h)</span>
            </span>
            <HudButton
              variant="dock"
              active={alertsActive}
              disabled={alertBusy}
              onClick={() => {
                setAlertBusy(true);
                void onEnablePassAlerts().finally(() => {
                  setAlertBusy(false);
                });
              }}
              aria-pressed={alertsActive}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              {alertsActive ? (
                <BellRing size={11} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Bell size={11} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{alertsActive ? "Alerts On" : "Notify"}</span>
            </HudButton>
          </div>
          {stationPasses.length > 0 ? (
            <ul className="mt-2 space-y-1.5">
              {stationPasses.map((item) => (
                <li
                  key={`${String(item.noradId)}-${String(item.peakTimeMs)}`}
                  className="flex items-center justify-between rounded-(--skyra-radius-item) border border-(--skyra-border) px-2.5 py-1.5"
                >
                  <div>
                    <p className="font-medium text-(--skyra-text-primary)">{item.name}</p>
                    <p className="text-[10px] tabular-nums text-(--skyra-text-muted)">
                      Peak {formatTimeHm(item.peakTimeMs)} · Max {item.maxAltitudeDeg.toFixed(0)}°
                    </p>
                  </div>
                  <HudButton
                    variant="dock"
                    onClick={() => {
                      onJumpToPass(item.noradId);
                    }}
                    className="min-h-6 px-2 py-0.5 text-[10px]"
                  >
                    Jump
                  </HudButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-(--skyra-text-muted)">No passes above 10° in next 72 hours.</p>
          )}
        </section>
          </>
        )}
      </div>
    </HudPanel>
  );
}
