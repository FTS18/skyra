import type { FramingConfig } from "@skyra/astro-core";
import { HudButton, HudPanel } from "@skyra/ui";
import { Aperture, Bell, BellRing, Satellite, X } from "lucide-react";
import { useState } from "react";
import type { SeeingHour } from "../../hooks/useAstroWeather.ts";
import type { SearchableTarget, UpcomingStationPass } from "../../hooks/useSkyraEngine.ts";
import { FramingReticleSection } from "./FramingReticleSection.tsx";
import { SeeingConditionsSection } from "./SeeingConditionsSection.tsx";
import {
  TonightHighlightsSection,
  type TonightHighlightItem
} from "./TonightHighlightsSection.tsx";

export interface AstroPlannerPanelProps {
  readonly framing: FramingConfig;
  readonly weatherLoading: boolean;
  readonly weatherHours: readonly SeeingHour[];
  readonly weatherUnavailable: boolean;
  readonly moonPhaseFraction: number | null;
  readonly moonAltitudeDeg: number | null;
  readonly stationPasses: readonly UpcomingStationPass[];
  readonly highlights: readonly TonightHighlightItem[];
  readonly alertsActive: boolean;
  readonly onEnablePassAlerts: () => Promise<boolean>;
  readonly onChangeFraming: (next: FramingConfig) => void;
  readonly onFitFramingFov: (fovDeg: number) => void;
  readonly onJumpToPass: (noradId: number) => void;
  readonly onSelectHighlight: (target: SearchableTarget) => void;
  readonly onClose: () => void;
}

function formatTimeHm(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function AstroPlannerPanel({
  framing,
  weatherLoading,
  weatherHours,
  weatherUnavailable,
  moonPhaseFraction,
  moonAltitudeDeg,
  stationPasses,
  highlights,
  alertsActive,
  onEnablePassAlerts,
  onChangeFraming,
  onFitFramingFov,
  onJumpToPass,
  onSelectHighlight,
  onClose
}: AstroPlannerPanelProps) {
  const [alertBusy, setAlertBusy] = useState(false);
  return (
    <HudPanel
      role="dialog"
      aria-label="Astrophotography and night sky planner"
      className="pointer-events-auto flex max-h-[min(70vh,560px)] w-[calc(100vw-2rem)] select-text flex-col overflow-hidden sm:w-96"
    >
      <div className="flex items-center justify-between border-b border-(--skyra-border) px-4 py-3">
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
          className="min-h-7 min-w-7 rounded-(--skyra-radius-item) px-1.5 py-1"
        >
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </HudButton>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-[11px]">
        <SeeingConditionsSection
          weatherLoading={weatherLoading}
          weatherHours={weatherHours}
          weatherUnavailable={weatherUnavailable}
          moonPhaseFraction={moonPhaseFraction}
          moonAltitudeDeg={moonAltitudeDeg}
        />

        <FramingReticleSection
          framing={framing}
          onChangeFraming={onChangeFraming}
          onFitFramingFov={onFitFramingFov}
        />

        <TonightHighlightsSection
          highlights={highlights}
          onSelectTarget={(target) => {
            onSelectHighlight(target);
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
      </div>
    </HudPanel>
  );
}
