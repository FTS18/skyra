import type { SkyCultureMode } from "@skyra/astro-core";
import type { GridMode, HipsSurveyBand, HorizonProfile, SkyViewMode } from "@skyra/sky-engine";
import { HudButton } from "@skyra/ui";
import { Compass, Layers, Orbit, Sparkles } from "lucide-react";
import { StarLimitSliders } from "../sky-hud/StarLimitSliders.tsx";

export interface SkyOptionsSectionProps {
  readonly skyCulture: SkyCultureMode;
  readonly constellationArtEnabled: boolean;
  readonly horizonProfile: HorizonProfile;
  readonly gridMode: GridMode;
  readonly viewMode: SkyViewMode;
  readonly hipsBand: HipsSurveyBand;
  readonly starMagOffset: number;
  readonly starBrightnessScale: number;
  readonly onChangeStarMagOffset: (offset: number) => void;
  readonly onChangeStarBrightnessScale: (scale: number) => void;
  readonly onChangeSkyCulture: (culture: SkyCultureMode) => void;
  readonly onToggleConstellationArt: () => void;
  readonly onChangeHorizonProfile: (profile: HorizonProfile) => void;
  readonly onChangeGridMode: (mode: GridMode) => void;
  readonly onChangeViewMode: (mode: SkyViewMode) => void;
  readonly onChangeHipsBand: (band: HipsSurveyBand) => void;
}

const SKY_CULTURE_OPTIONS: readonly { readonly id: SkyCultureMode; readonly label: string }[] = [
  { id: "western", label: "Western IAU" },
  { id: "nakshatras", label: "Nakshatras" },
  { id: "chinese", label: "Chinese 28 Xiu" },
  { id: "classical", label: "Classical Greek" },
  { id: "both", label: "Western + Vedic" }
];

const HORIZON_OPTIONS: readonly { readonly id: HorizonProfile; readonly label: string }[] = [
  { id: "rural", label: "Trees" },
  { id: "mountain", label: "Mountain" },
  { id: "urban", label: "Urban" },
  { id: "flat", label: "Flat 0°" }
];

const GRID_OPTIONS: readonly { readonly id: GridMode; readonly label: string }[] = [
  { id: "off", label: "Off" },
  { id: "altaz", label: "Alt/Az" },
  { id: "equatorial", label: "RA/Dec" },
  { id: "both", label: "Both + Meridian" }
];

const HIPS_BAND_OPTIONS: readonly { readonly id: HipsSurveyBand; readonly label: string }[] = [
  { id: "dss", label: "Optical DSS2" },
  { id: "halpha", label: "H-alpha Gas" },
  { id: "nir", label: "IR 2MASS" },
  { id: "mellinger", label: "Deep Milky Way" }
];

export function SkyOptionsSection({
  skyCulture,
  constellationArtEnabled,
  horizonProfile,
  gridMode,
  viewMode,
  hipsBand,
  starMagOffset,
  starBrightnessScale,
  onChangeStarMagOffset,
  onChangeStarBrightnessScale,
  onChangeSkyCulture,
  onToggleConstellationArt,
  onChangeHorizonProfile,
  onChangeGridMode,
  onChangeViewMode,
  onChangeHipsBand
}: SkyOptionsSectionProps) {
  return (
    <section
      aria-label="Sky culture, coordinate grid, and horizon options"
      className="space-y-2.5 border-t border-(--skyra-border) pt-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Layers size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>Sky Culture &amp; View</span>
        </span>
        <div className="flex items-center gap-1">
          <HudButton
            variant="dock"
            active={viewMode === "sky"}
            onClick={() => {
              onChangeViewMode("sky");
            }}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            Sky Dome
          </HudButton>
          <HudButton
            variant="dock"
            active={viewMode === "orrery"}
            onClick={() => {
              onChangeViewMode("orrery");
            }}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            <Orbit size={10} strokeWidth={1.5} aria-hidden="true" />
            <span>3D Orrery</span>
          </HudButton>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-(--skyra-text-muted)">Constellation Culture</span>
          <HudButton
            variant="dock"
            active={constellationArtEnabled}
            onClick={onToggleConstellationArt}
            aria-pressed={constellationArtEnabled}
            className="min-h-6 px-2 py-0.5 text-[10px]"
          >
            Artwork {constellationArtEnabled ? "On" : "Off"}
          </HudButton>
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          {SKY_CULTURE_OPTIONS.map((opt) => (
            <HudButton
              key={opt.id}
              variant="dock"
              active={skyCulture === opt.id}
              onClick={() => {
                onChangeSkyCulture(opt.id);
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              {opt.label}
            </HudButton>
          ))}
        </div>
      </div>

      <div>
        <span className="flex items-center gap-1 text-[10px] text-(--skyra-text-muted)">
          <Compass size={10} strokeWidth={1.5} aria-hidden="true" />
          <span>Coordinate Grid &amp; Meridian</span>
        </span>
        <div className="mt-1 flex flex-wrap gap-1">
          {GRID_OPTIONS.map((opt) => (
            <HudButton
              key={opt.id}
              variant="dock"
              active={gridMode === opt.id}
              onClick={() => {
                onChangeGridMode(opt.id);
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              {opt.label}
            </HudButton>
          ))}
        </div>
      </div>

      <div>
        <span className="flex items-center gap-1 text-[10px] text-(--skyra-text-muted)">
          <Sparkles size={10} strokeWidth={1.5} aria-hidden="true" />
          <span>Deep Sky Survey Band (HiPS)</span>
        </span>
        <div className="mt-1 flex flex-wrap gap-1">
          {HIPS_BAND_OPTIONS.map((opt) => (
            <HudButton
              key={opt.id}
              variant="dock"
              active={hipsBand === opt.id}
              onClick={() => {
                onChangeHipsBand(opt.id);
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              {opt.label}
            </HudButton>
          ))}
        </div>
      </div>

      <div>
        <span className="text-[10px] text-(--skyra-text-muted)">Horizon Profile</span>
        <div className="mt-1 flex flex-wrap gap-1">
          {HORIZON_OPTIONS.map((opt) => (
            <HudButton
              key={opt.id}
              variant="dock"
              active={horizonProfile === opt.id}
              onClick={() => {
                onChangeHorizonProfile(opt.id);
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              {opt.label}
            </HudButton>
          ))}
        </div>
      </div>

      <StarLimitSliders
        magOffset={starMagOffset}
        brightnessScale={starBrightnessScale}
        onChangeMagOffset={onChangeStarMagOffset}
        onChangeBrightnessScale={onChangeStarBrightnessScale}
      />
    </section>
  );
}
