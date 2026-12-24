import { Contrast, Film, Radio, Sparkles, Sun, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus.ts";
import type { SpaceWeatherData } from "../../hooks/useSpaceWeather.ts";
import type { SpaceMediaItem } from "../../lib/spaceMediaClient.ts";
import type { CompareTargetSpec, CosmosTab } from "./cosmosCatalog.ts";
import { CosmicReelsTab } from "./CosmicReelsTab.tsx";
import { LiveSpaceTab } from "./LiveSpaceTab.tsx";
import { MediaLightboxModal } from "./MediaLightboxModal.tsx";
import { MultiBandCompareTab } from "./MultiBandCompareTab.tsx";
import { TodayHubTab } from "./TodayHubTab.tsx";

export interface CosmosModalProps {
  readonly open: boolean;
  readonly initialTab?: CosmosTab;
  readonly initialCompareTarget?: CompareTargetSpec | null;
  readonly spaceWeather?: SpaceWeatherData;
  readonly onClose: () => void;
  readonly onJumpToCoords?: (raHours: number, decDeg: number, fovDeg: number, label: string) => void;
}

const COSMOS_TABS: readonly {
  readonly id: CosmosTab;
  readonly label: string;
  readonly icon: typeof Sparkles;
}[] = [
  { id: "today", label: "Today & 4K", icon: Sun },
  { id: "live", label: "Live", icon: Radio },
  { id: "compare", label: "Compare", icon: Contrast },
  { id: "reels", label: "Reels", icon: Film }
];

export function CosmosModal({
  open,
  initialTab = "today",
  initialCompareTarget = null,
  spaceWeather,
  onClose,
  onJumpToCoords
}: CosmosModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<CosmosTab>(initialTab);
  const [activeMedia, setActiveMedia] = useState<SpaceMediaItem | null>(null);

  useDialogFocus(open, dialogRef, onClose);

  useEffect(() => {
    if (!open) {
      setActiveMedia(null);
      return;
    }
    setTab(initialTab);
  }, [initialTab, open]);

  if (!open) return null;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="skyra-cosmos-title"
        className="fixed inset-0 z-60 flex items-center justify-center bg-(--skyra-overlay-backdrop) p-2 backdrop-blur-sm sm:p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          className="flex h-[90dvh] max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) p-3 shadow-2xl focus:outline-none sm:p-4"
        >
          <div className="flex shrink-0 flex-col gap-2.5 border-b border-(--skyra-border) pb-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Sparkles size={16} strokeWidth={1.6} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
                <div className="min-w-0">
                  <h3 id="skyra-cosmos-title" className="truncate text-sm font-semibold text-(--skyra-text-primary)">
                    Skyra Cosmos
                  </h3>
                  <p className="truncate text-[11px] text-(--skyra-text-muted)">
                    Daily NASA imagery, live Sun &amp; Earth, multi-band sky compare, and space reels.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Skyra Cosmos"
                className="skyra-touch-btn shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div role="tablist" aria-label="Cosmos sections" className="skyra-scroll-x flex items-center gap-1">
              {COSMOS_TABS.map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setTab(t.id);
                    }}
                    className={`skyra-touch-btn -mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs whitespace-nowrap transition-colors ${
                      active
                        ? "border-(--skyra-accent) font-semibold text-(--skyra-text-primary)"
                        : "border-transparent font-medium text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                    }`}
                  >
                    <Icon size={13} strokeWidth={1.5} aria-hidden="true" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl bg-(--skyra-bg-canvas)/40 p-2.5 sm:p-3">
            {tab === "today" && <TodayHubTab onSelectMedia={setActiveMedia} />}
            {tab === "live" && <LiveSpaceTab {...(spaceWeather ? { spaceWeather } : {})} />}
            {tab === "compare" && (
              <MultiBandCompareTab
                initialTarget={initialCompareTarget}
                {...(onJumpToCoords
                  ? {
                      onJumpToCoords: (ra, dec, fov, label) => {
                        onJumpToCoords(ra, dec, fov, label);
                        onClose();
                      }
                    }
                  : {})}
              />
            )}
            {tab === "reels" && <CosmicReelsTab onSelectReel={setActiveMedia} />}
          </div>
        </div>
      </div>

      <MediaLightboxModal
        item={activeMedia}
        onClose={() => {
          setActiveMedia(null);
        }}
      />
    </>
  );
}
