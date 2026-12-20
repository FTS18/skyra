import type {
  FramingConfig,
  NightDarknessSummary,
  PolarScopeAlignment,
  UpcomingAstroEvent,
  VedicPanchangSnapshot
} from "@skyra/astro-core";
import { HudButton } from "@skyra/ui";
import { Bell, BellRing, ChevronRight, RefreshCw, Satellite } from "lucide-react";
import { useState } from "react";
import type { SeeingHour } from "../../hooks/useAstroWeather.ts";
import type { SpaceWeatherData } from "../../hooks/useSpaceWeather.ts";
import type {
  EnrichedSelection,
  SearchableTarget,
  TleSyncStatus,
  UpcomingStationPass
} from "../../hooks/useSkyraEngine.ts";
import type { ObservationEntry } from "../../lib/observationLog.ts";
import { FramingReticleSection } from "./FramingReticleSection.tsx";
import { MountControlSection } from "./MountControlSection.tsx";
import { ObservationLogSection } from "./ObservationLogSection.tsx";
import { SeeingConditionsSection } from "./SeeingConditionsSection.tsx";
import {
  TonightHighlightsSection,
  type TonightHighlightItem
} from "./TonightHighlightsSection.tsx";
import type { ObservingEquipment } from "./tonightHighlights.ts";
import { UpcomingEventsSection } from "./UpcomingEventsSection.tsx";
import { VedicPanchangSection } from "./VedicPanchangSection.tsx";

export type PlannerCoreTab = "tonight" | "log" | "optics" | "mount";
export type PassAlertsMode = "off" | "server" | "local";

export interface PlannerWorkspaceProps {
  readonly activeTab: PlannerCoreTab;
  readonly framing: FramingConfig;
  readonly polarAlignment: PolarScopeAlignment;
  readonly selection: EnrichedSelection | null;
  readonly observationEntries: readonly ObservationEntry[];
  readonly weatherLoading: boolean;
  readonly weatherHours: readonly SeeingHour[];
  readonly weatherUnavailable: boolean;
  readonly weatherStale?: boolean;
  readonly weatherUpdatedAtMs: number | null;
  readonly onRetryWeather: () => void;
  readonly moonPhaseFraction: number | null;
  readonly moonAltitudeDeg: number | null;
  readonly bortleClass?: number;
  readonly observerLatitudeDeg?: number;
  readonly darknessSummary?: NightDarknessSummary | null;
  readonly spaceWeather?: SpaceWeatherData;
  readonly customCatalogCount?: number;
  readonly onImportCustomCatalog?: (rawText: string) => {
    readonly totalCount: number;
    readonly addedCount: number;
    readonly skippedLines: number;
  };
  readonly onClearCustomCatalog?: () => void;
  readonly indiaMode?: boolean;
  readonly panchang?: VedicPanchangSnapshot | null;
  readonly onLocatePanchangNode?: (node: "rahu" | "ketu") => void;
  readonly onLocateMoonNakshatra?: () => void;
  readonly tleStatus?: TleSyncStatus;
  readonly onRefreshTles?: () => Promise<void>;
  readonly stationPasses: readonly UpcomingStationPass[];
  readonly highlights: readonly TonightHighlightItem[];
  readonly equipment: ObservingEquipment;
  readonly upcomingEvents: readonly UpcomingAstroEvent[];
  readonly alertsActive: boolean;
  readonly alertsMode?: PassAlertsMode;
  readonly onChangeEquipment: (equipment: ObservingEquipment) => void;
  readonly onEnablePassAlerts: () => Promise<boolean>;
  readonly onChangeFraming: (next: FramingConfig) => void;
  readonly onFitFramingFov: (fovDeg: number) => void;
  readonly onAimAtPole: () => void;
  readonly onMountPointerChange: (raHours: number | null, decDeg: number | null) => void;
  readonly onUpdateObservationNote: (id: string, note: string) => void;
  readonly onDeleteObservation: (id: string) => void;
  readonly onCenterObservation: (entry: ObservationEntry) => void;
  readonly onJumpToPass: (noradId: number) => void;
  readonly onJumpToEvent: (event: UpcomingAstroEvent) => void;
  readonly onSelectHighlight: (target: SearchableTarget) => void;
  readonly onAfterNavigate?: () => void;
}

function formatTimeHm(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/**
 * Shared tab bodies for both the floating Astro Planner sheet and the Desktop Right Sidebar.
 */
export function PlannerWorkspaceContent({
  activeTab,
  framing,
  polarAlignment,
  selection,
  observationEntries,
  weatherLoading,
  weatherHours,
  weatherUnavailable,
  weatherStale = false,
  weatherUpdatedAtMs,
  onRetryWeather,
  moonPhaseFraction,
  moonAltitudeDeg,
  bortleClass = 5,
  observerLatitudeDeg = 0,
  darknessSummary = null,
  spaceWeather,
  customCatalogCount = 0,
  onImportCustomCatalog,
  onClearCustomCatalog,
  indiaMode = false,
  panchang = null,
  onLocatePanchangNode,
  onLocateMoonNakshatra,
  tleStatus,
  onRefreshTles,
  stationPasses,
  highlights,
  equipment,
  upcomingEvents,
  alertsActive,
  alertsMode = alertsActive ? "server" : "off",
  onChangeEquipment,
  onEnablePassAlerts,
  onChangeFraming,
  onFitFramingFov,
  onAimAtPole,
  onMountPointerChange,
  onUpdateObservationNote,
  onDeleteObservation,
  onCenterObservation,
  onJumpToPass,
  onJumpToEvent,
  onSelectHighlight,
  onAfterNavigate
}: PlannerWorkspaceProps) {
  const [alertBusy, setAlertBusy] = useState(false);
  const [tleRefreshing, setTleRefreshing] = useState(false);
  const tleAgeHours =
    tleStatus?.updatedAtMs !== null && tleStatus?.updatedAtMs !== undefined
      ? Math.max(0, (Date.now() - tleStatus.updatedAtMs) / 3_600_000)
      : null;
  const tleIsStale =
    tleStatus !== undefined &&
    (tleStatus.source === "fallback" || (tleAgeHours !== null && tleAgeHours > 48));
  const panchangSummary = panchang
    ? `${panchang.paksha} ${panchang.tithiName} · ${panchang.moonNakshatra.name} (${panchang.moonRashi.name})`
    : null;

  if (activeTab === "log") {
    return (
      <ObservationLogSection
        entries={observationEntries}
        framing={framing}
        customCatalogCount={customCatalogCount}
        {...(onImportCustomCatalog ? { onImportCustomCatalog } : {})}
        {...(onClearCustomCatalog ? { onClearCustomCatalog } : {})}
        onUpdateNote={onUpdateObservationNote}
        onDeleteEntry={onDeleteObservation}
        onCenterEntry={(entry) => {
          onCenterObservation(entry);
          onAfterNavigate?.();
        }}
      />
    );
  }

  if (activeTab === "optics") {
    return (
      <FramingReticleSection
        framing={framing}
        polarAlignment={polarAlignment}
        bortleClass={bortleClass}
        {...(selection ? { selectedTargetName: selection.target.name } : {})}
        {...(selection?.angularSize ? { selectedTargetAngularSize: selection.angularSize } : {})}
        onChangeFraming={onChangeFraming}
        onFitFramingFov={onFitFramingFov}
        onAimAtPole={onAimAtPole}
      />
    );
  }

  if (activeTab === "mount") {
    return (
      <MountControlSection
        selection={selection}
        onMountPointerChange={onMountPointerChange}
      />
    );
  }

  return (
    <>
      <SeeingConditionsSection
        weatherLoading={weatherLoading}
        weatherHours={weatherHours}
        weatherUnavailable={weatherUnavailable}
        weatherStale={weatherStale}
        weatherUpdatedAtMs={weatherUpdatedAtMs}
        onRetryWeather={onRetryWeather}
        moonPhaseFraction={moonPhaseFraction}
        moonAltitudeDeg={moonAltitudeDeg}
        panchangSummary={panchangSummary}
        darknessSummary={darknessSummary}
        {...(spaceWeather ? { spaceWeather } : {})}
        observerLatitudeDeg={observerLatitudeDeg}
      />

      {indiaMode && panchang && onLocatePanchangNode && onLocateMoonNakshatra && (
        <VedicPanchangSection
          panchang={panchang}
          onLocateNode={(node) => {
            onLocatePanchangNode(node);
            onAfterNavigate?.();
          }}
          onLocateNakshatra={() => {
            onLocateMoonNakshatra();
            onAfterNavigate?.();
          }}
        />
      )}

      <TonightHighlightsSection
        highlights={highlights}
        equipment={equipment}
        onChangeEquipment={onChangeEquipment}
        onSelectTarget={(target) => {
          onSelectHighlight(target);
          onAfterNavigate?.();
        }}
      />

      <UpcomingEventsSection
        events={upcomingEvents}
        indiaMode={indiaMode}
        onJumpToEvent={(event) => {
          onJumpToEvent(event);
          onAfterNavigate?.();
        }}
      />

      <section aria-label="Upcoming station passes" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
            <Satellite size={12} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
            <span className="truncate">
              {indiaMode ? "Station & ISRO Passes" : "Bright Station Passes"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onRefreshTles && (
              <button
                type="button"
                disabled={tleRefreshing}
                onClick={() => {
                  setTleRefreshing(true);
                  void onRefreshTles().finally(() => {
                    setTleRefreshing(false);
                  });
                }}
                data-tip={
                  tleIsStale
                    ? "Satellite orbital data is stale — click to refresh live TLEs"
                    : "Refresh live satellite orbital data (TLE)"
                }
                className={`inline-flex min-h-6 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition-colors hover:bg-(--skyra-surface-hover)/60 disabled:opacity-50 ${
                  tleIsStale ? "text-amber-300" : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                }`}
              >
                <RefreshCw
                  size={10}
                  strokeWidth={1.5}
                  aria-hidden="true"
                  className={tleRefreshing ? "animate-spin" : ""}
                />
                {tleIsStale && (
                  <span>
                    {tleStatus.source === "fallback"
                      ? "Offline TLE"
                      : `${String(Math.floor((tleAgeHours ?? 48) / 24))}d old`}
                  </span>
                )}
              </button>
            )}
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
              data-tip={
                alertsMode === "server"
                  ? "Server pass alerts active — click to disable"
                  : alertsMode === "local"
                    ? "Local browser pass alert active — click to disable"
                    : "Enable overhead pass alert notifications"
              }
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              {alertsActive ? (
                <BellRing size={11} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Bell size={11} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {alertsMode === "server"
                  ? "Alerts On"
                  : alertsMode === "local"
                    ? "Local Alerts"
                    : "Notify"}
              </span>
            </HudButton>
          </div>
        </div>
        {stationPasses.length > 0 ? (
          <ul className="space-y-1">
            {stationPasses.map((item) => (
              <li key={`${String(item.noradId)}-${String(item.peakTimeMs)}`}>
                <button
                  type="button"
                  onClick={() => {
                    onJumpToPass(item.noradId);
                    onAfterNavigate?.();
                  }}
                  className="group flex w-full items-center justify-between gap-2 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/25 px-2.5 py-2 text-left transition-colors hover:bg-(--skyra-surface-hover)/65 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate font-medium text-(--skyra-text-primary)">{item.name}</p>
                      {item.isIsro && (
                        <span className="shrink-0 rounded bg-amber-400/20 px-1 py-0.5 text-[9px] font-semibold text-amber-200">
                          ISRO
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] tabular-nums text-(--skyra-text-muted)">
                      Peak {formatTimeHm(item.peakTimeMs)} · Max {item.maxAltitudeDeg.toFixed(0)}°
                    </p>
                  </div>
                  <ChevronRight
                    size={13}
                    strokeWidth={1.5}
                    aria-hidden="true"
                    className="shrink-0 text-(--skyra-text-muted) opacity-45 transition-all group-hover:translate-x-0.5 group-hover:text-(--skyra-accent) group-hover:opacity-100"
                  />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-(--skyra-text-muted)">No passes above 10° in next 72 hours.</p>
        )}
      </section>
    </>
  );
}
