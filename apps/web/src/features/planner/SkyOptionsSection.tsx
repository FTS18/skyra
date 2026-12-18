import type { SkyCultureMode } from "@skyra/astro-core";
import type { GridMode, GroundMode, HipsSurveyBand, HorizonProfile, SkyViewMode } from "@skyra/sky-engine";
import { Compass, Orbit, Sparkles } from "lucide-react";
import { StarLimitSliders } from "../sky-hud/StarLimitSliders.tsx";

export interface SkyOptionsSectionProps {
  readonly skyCulture: SkyCultureMode;
  readonly constellationArtEnabled: boolean;
  readonly horizonProfile: HorizonProfile;
  readonly groundMode: GroundMode;
  readonly gridMode: GridMode;
  readonly viewMode: SkyViewMode;
  readonly hipsBand: HipsSurveyBand;
  readonly starMagOffset: number;
  readonly starBrightnessScale: number;
  readonly embedded?: boolean;
  readonly onChangeStarMagOffset: (offset: number) => void;
  readonly onChangeStarBrightnessScale: (scale: number) => void;
  readonly onChangeSkyCulture: (culture: SkyCultureMode) => void;
  readonly onToggleConstellationArt: () => void;
  readonly onChangeHorizonProfile: (profile: HorizonProfile) => void;
  readonly onChangeGroundMode: (mode: GroundMode) => void;
  readonly onChangeGridMode: (mode: GridMode) => void;
  readonly onChangeViewMode: (mode: SkyViewMode) => void;
  readonly onChangeHipsBand: (band: HipsSurveyBand) => void;
}

const SKY_CULTURE_OPTIONS: readonly { readonly id: SkyCultureMode; readonly label: string }[] = [
  { id: "western", label: "Western" },
  { id: "nakshatras", label: "Nakshatras" },
  { id: "chinese", label: "Chinese" },
  { id: "classical", label: "Greek" },
  { id: "both", label: "West + Vedic" }
];

const HORIZON_OPTIONS: readonly { readonly id: HorizonProfile; readonly label: string }[] = [
  { id: "rural", label: "Trees" },
  { id: "mountain", label: "Mountain" },
  { id: "urban", label: "Urban" },
  { id: "flat", label: "Flat 0°" }
];

const GROUND_MODE_OPTIONS: readonly { readonly id: GroundMode; readonly label: string }[] = [
  { id: "translucent", label: "Translucent" },
  { id: "solid", label: "Solid" },
  { id: "off", label: "Off" }
];

const GRID_OPTIONS: readonly { readonly id: Exclude<GridMode, "off">; readonly label: string }[] = [
  { id: "altaz", label: "Alt/Az" },
  { id: "equatorial", label: "RA/Dec" },
  { id: "both", label: "Both + Meridian" }
];

const HIPS_BAND_OPTIONS: readonly { readonly id: HipsSurveyBand; readonly label: string }[] = [
  { id: "dss", label: "Optical DSS2" },
  { id: "halpha", label: "H-alpha Gas" },
  { id: "nir", label: "IR 2MASS" },
  { id: "mellinger", label: "Milky Way" }
];

function segmentClass(active: boolean): string {
  return `min-h-7 rounded px-2 py-1 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
    active
      ? "bg-sky-400/18 text-(--skyra-text-primary)"
      : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
  }`;
}

export function SkyOptionsSection({
  skyCulture,
  constellationArtEnabled,
  horizonProfile,
  groundMode,
  gridMode,
  viewMode,
  hipsBand,
  starMagOffset,
  starBrightnessScale,
  embedded = false,
  onChangeStarMagOffset,
  onChangeStarBrightnessScale,
  onChangeSkyCulture,
  onToggleConstellationArt,
  onChangeHorizonProfile,
  onChangeGroundMode,
  onChangeGridMode,
  onChangeViewMode,
  onChangeHipsBand
}: SkyOptionsSectionProps) {
  const isOrrery = viewMode === "orrery";
  const artworkSupported = skyCulture === "western" || skyCulture === "both";

  return (
    <section
      aria-label="Sky culture, coordinate grid, and horizon options"
      className={embedded ? "space-y-3" : "space-y-2.5 border-t border-(--skyra-border) pt-3"}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          View Mode
        </span>
        <div
          role="group"
          aria-label="Sky view mode"
          className="grid grid-cols-2 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5"
        >
          <button
            type="button"
            onClick={() => {
              onChangeViewMode("sky");
            }}
            aria-pressed={viewMode === "sky"}
            data-tip="Earth-centered interactive night sky dome"
            className={segmentClass(viewMode === "sky")}
          >
            Sky Dome
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeViewMode("orrery");
            }}
            aria-pressed={viewMode === "orrery"}
            data-tip="3D heliocentric solar system & comet orbit view"
            className={`inline-flex items-center justify-center gap-1 ${segmentClass(viewMode === "orrery")}`}
          >
            <Orbit size={10} strokeWidth={1.5} aria-hidden="true" />
            <span>3D Orrery</span>
          </button>
        </div>
      </div>

      {isOrrery && (
        <p className="rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/50 px-2.5 py-2 text-[10px] text-(--skyra-text-muted)">
          Sky Dome layers (culture, grid, HiPS, horizon, stars) apply when viewing Sky Dome.
        </p>
      )}

      <div className={isOrrery ? "pointer-events-none space-y-3 opacity-45" : "space-y-3"} aria-disabled={isOrrery}>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-(--skyra-text-muted)">Constellation Culture</span>
            <button
              type="button"
              onClick={onToggleConstellationArt}
              disabled={!artworkSupported}
              aria-pressed={artworkSupported && constellationArtEnabled}
              data-tip={
                artworkSupported
                  ? "Toggle classical constellation illustrations"
                  : "Illustrations apply to Western / West + Vedic cultures"
              }
              className={`min-h-6 rounded px-2 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                !artworkSupported
                  ? "cursor-not-allowed bg-(--skyra-surface-hover)/25 text-(--skyra-text-muted) opacity-45"
                  : constellationArtEnabled
                    ? "bg-sky-400/18 text-(--skyra-accent)"
                    : "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              Artwork {artworkSupported && constellationArtEnabled ? "On" : "Off"}
            </button>
          </div>
          <div className="grid grid-cols-6 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
            {SKY_CULTURE_OPTIONS.map((opt, idx) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onChangeSkyCulture(opt.id);
                }}
                aria-pressed={skyCulture === opt.id}
                data-tip={
                  opt.id === "western"
                    ? "88 modern IAU constellations"
                    : opt.id === "nakshatras"
                      ? "27 Indian Vedic lunar mansions"
                      : opt.id === "chinese"
                        ? "28 traditional Chinese lunar mansions"
                        : opt.id === "classical"
                          ? "Classical Ptolemaic Greek asterisms"
                          : "Overlay Western + Vedic Nakshatra traditions"
                }
                className={`${idx < 3 ? "col-span-2" : "col-span-3"} ${segmentClass(skyCulture === opt.id)}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[10px] text-(--skyra-text-muted)">
              <Compass size={10} strokeWidth={1.5} aria-hidden="true" />
              <span>Grid Type</span>
            </span>
            {gridMode === "off" && (
              <span className="text-[10px] text-(--skyra-text-muted)">Off</span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
            {GRID_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onChangeGridMode(opt.id);
                }}
                aria-pressed={gridMode === opt.id}
                className={segmentClass(gridMode === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <span className="flex items-center gap-1 text-[10px] text-(--skyra-text-muted)">
            <Sparkles size={10} strokeWidth={1.5} aria-hidden="true" />
            <span>Deep Sky Survey (HiPS)</span>
          </span>
          <div className="grid grid-cols-2 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
            {HIPS_BAND_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onChangeHipsBand(opt.id);
                }}
                aria-pressed={hipsBand === opt.id}
                data-tip={
                  opt.id === "dss"
                    ? "Visible-light sky survey imagery when zoomed in"
                    : opt.id === "halpha"
                      ? "Ionized hydrogen emission nebulae overlay"
                      : opt.id === "nir"
                        ? "Near-infrared 2MASS dust-penetrating survey"
                        : "All-sky optical Milky Way panorama"
                }
                className={segmentClass(hipsBand === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <span className="text-[10px] text-(--skyra-text-muted)">Horizon Profile</span>
          <div className="grid grid-cols-4 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
            {HORIZON_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onChangeHorizonProfile(opt.id);
                }}
                aria-pressed={horizonProfile === opt.id}
                className={segmentClass(horizonProfile === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <span className="text-[10px] text-(--skyra-text-muted)">Ground Mode</span>
          <div className="grid grid-cols-3 gap-0.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-0.5">
            {GROUND_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onChangeGroundMode(opt.id);
                }}
                aria-pressed={groundMode === opt.id}
                data-tip={
                  opt.id === "translucent"
                    ? "Semi-transparent earth with dimmed stars below horizon"
                    : opt.id === "solid"
                      ? "Opaque earth ground with ghost reticle for selected targets"
                      : "Full 360° transparent celestial sphere"
                }
                className={segmentClass(groundMode === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <StarLimitSliders
          magOffset={starMagOffset}
          brightnessScale={starBrightnessScale}
          onChangeMagOffset={onChangeStarMagOffset}
          onChangeBrightnessScale={onChangeStarBrightnessScale}
        />
      </div>
    </section>
  );
}
