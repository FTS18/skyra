import { HudButton, HudPanel } from "@skyra/ui";
import { Aperture, X } from "lucide-react";
import {
  PlannerWorkspaceContent,
  type PlannerCoreTab,
  type PlannerWorkspaceProps
} from "./PlannerWorkspaceContent.tsx";
import { SkyOptionsSection, type SkyOptionsSectionProps } from "./SkyOptionsSection.tsx";

export type UnifiedPlannerTab = PlannerCoreTab | "layers";

export interface AstroPlannerPanelProps extends Omit<PlannerWorkspaceProps, "activeTab" | "onAfterNavigate"> {
  readonly activeTab: UnifiedPlannerTab;
  readonly skyOptions: Omit<SkyOptionsSectionProps, "embedded">;
  readonly onChangeTab: (tab: UnifiedPlannerTab) => void;
  readonly onClose: () => void;
}

export function AstroPlannerPanel(props: AstroPlannerPanelProps) {
  const { activeTab, skyOptions, observationEntries, framing, onChangeTab, onClose } = props;

  const tabs: ReadonlyArray<{ readonly id: UnifiedPlannerTab; readonly label: string }> = [
    { id: "tonight", label: "Tonight" },
    {
      id: "log",
      label: observationEntries.length > 0 ? `Log (${String(observationEntries.length)})` : "Log"
    },
    { id: "optics", label: framing.enabled ? "Optics •" : "Optics" },
    { id: "mount", label: "Mount" },
    { id: "layers", label: "Layers" }
  ];

  return (
    <HudPanel
      role="dialog"
      aria-label="Observatory planner and sky layers"
      className="pointer-events-auto relative z-10 flex max-h-[84dvh] w-full select-text flex-col overflow-hidden rounded-t-2xl rounded-b-none pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:max-h-[calc(100dvh-9.5rem)] sm:w-96 sm:rounded-(--skyra-radius-panel) sm:pb-0"
    >
      <div
        aria-hidden="true"
        className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-(--skyra-border-strong) sm:hidden"
      />
      <div className="flex shrink-0 items-center justify-between border-b border-(--skyra-border) px-4 py-2.5 sm:py-3">
        <div className="flex items-center gap-2">
          <Aperture size={15} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
          <h2 className="text-xs font-semibold tracking-wider uppercase text-(--skyra-text-primary)">
            {activeTab === "layers" ? "Sky Layers" : "Astro Planner"}
          </h2>
        </div>
        <HudButton
          variant="ghost"
          onClick={onClose}
          aria-label="Close observatory panel"
          data-tip="Close planner panel"
          className="min-h-9 min-w-9 rounded-full p-0 sm:min-h-7 sm:min-w-7 sm:rounded-(--skyra-radius-item) sm:px-1.5 sm:py-1"
        >
          <X size={15} strokeWidth={1.5} aria-hidden="true" />
        </HudButton>
      </div>

      <div
        role="tablist"
        aria-label="Observatory panel sections"
        className="grid shrink-0 grid-cols-5 border-b border-(--skyra-border) px-3"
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
                tab.id === "tonight"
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
                onChangeTab(tab.id);
              }}
              className={`-mb-px border-b-2 py-2.5 text-center text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) sm:py-2 ${
                active
                  ? "border-(--skyra-accent) font-semibold text-(--skyra-text-primary)"
                  : "border-transparent font-medium text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-[11px]">
        {activeTab === "layers" ? (
          <SkyOptionsSection {...skyOptions} embedded />
        ) : (
          <PlannerWorkspaceContent
            {...props}
            activeTab={activeTab}
            onAfterNavigate={onClose}
          />
        )}
      </div>
    </HudPanel>
  );
}
