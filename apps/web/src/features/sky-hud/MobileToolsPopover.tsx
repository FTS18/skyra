import { HudButton } from "@skyra/ui";
import { Aperture, Camera, CloudSun, Compass, EyeOff, Layers, Satellite, Sparkles } from "lucide-react";
import type { RefObject } from "react";
import { MobileSheet } from "./MobileSheet.tsx";
import { StarLimitSliders } from "./StarLimitSliders.tsx";

export interface MobileToolsPopoverProps {
  readonly open: boolean;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly gridEnabled: boolean;
  readonly atmosphereEnabled: boolean;
  readonly constellationArtEnabled: boolean;
  readonly satellitesEnabled: boolean;
  readonly arEnabled: boolean;
  readonly immersiveHudHidden: boolean;
  readonly plannerOpen: boolean;
  readonly starMagOffset: number;
  readonly starBrightnessScale: number;
  readonly onChangeStarMagOffset: (offset: number) => void;
  readonly onChangeStarBrightnessScale: (scale: number) => void;
  readonly onToggleGrid: () => void;
  readonly onToggleAtmosphere: () => void;
  readonly onToggleConstellationArt: () => void;
  readonly onToggleSatellites: () => void;
  readonly onToggleAr: () => void;
  readonly onToggleImmersiveHud: () => void;
  readonly onTogglePlanner: () => void;
  readonly onClose: () => void;
}

export function MobileToolsPopover({
  open,
  gridEnabled,
  atmosphereEnabled,
  constellationArtEnabled,
  satellitesEnabled,
  arEnabled,
  immersiveHudHidden,
  plannerOpen,
  starMagOffset,
  starBrightnessScale,
  onChangeStarMagOffset,
  onChangeStarBrightnessScale,
  onToggleGrid,
  onToggleAtmosphere,
  onToggleConstellationArt,
  onToggleSatellites,
  onToggleAr,
  onToggleImmersiveHud,
  onTogglePlanner,
  onClose
}: MobileToolsPopoverProps) {
  const items = [
    {
      label: "Horizon Grid",
      hint: "Alt/Az & RA circles",
      active: gridEnabled,
      icon: Compass,
      onClick: onToggleGrid
    },
    {
      label: "Atmosphere",
      hint: "Twilight & airglow",
      active: atmosphereEnabled,
      icon: CloudSun,
      onClick: onToggleAtmosphere
    },
    {
      label: "Constellation Art",
      hint: "Celestial figure wash",
      active: constellationArtEnabled,
      icon: Sparkles,
      onClick: onToggleConstellationArt
    },
    {
      label: "Satellites",
      hint: "ISS & LEO passes",
      active: satellitesEnabled,
      icon: Satellite,
      onClick: onToggleSatellites
    },
    {
      label: "Camera AR",
      hint: "Live sky overlay",
      active: arEnabled,
      icon: Camera,
      onClick: onToggleAr
    },
    {
      label: "Immersive Sky",
      hint: "Hide HUD bars",
      active: immersiveHudHidden,
      icon: EyeOff,
      onClick: () => {
        onToggleImmersiveHud();
        onClose();
      }
    },
    {
      label: "Astro Planner",
      hint: "Wizard, reticle, targets & mount",
      active: plannerOpen,
      icon: Aperture,
      spanTwo: true,
      onClick: () => {
        onTogglePlanner();
        onClose();
      }
    }
  ] as const;

  return (
    <div className="md:hidden">
      <MobileSheet
        open={open}
        title="Sky Layers & Tools"
        ariaLabel="Additional sky layers and tools"
        icon={<Layers size={15} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />}
        onClose={onClose}
      >
        <div className="grid grid-cols-2 gap-2">
          {items.map((item) => {
            const Icon = item.icon;
            const spanClass = "spanTwo" in item ? "col-span-2" : "";
            return (
              <HudButton
                key={item.label}
                variant="surface"
                shape="control"
                active={item.active}
                onClick={item.onClick}
                aria-pressed={item.active}
                className={`${spanClass} min-h-16 w-full flex-col items-start justify-between gap-1.5 px-3.5 py-2.5 text-left transition-transform active:scale-[0.98]`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <Icon
                    size={17}
                    strokeWidth={1.5}
                    className={item.active ? "text-(--skyra-accent)" : "text-(--skyra-text-secondary)"}
                    aria-hidden="true"
                  />
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wider uppercase ${
                      item.active
                        ? "bg-sky-400/20 text-sky-300"
                        : "bg-(--skyra-surface-hover) text-(--skyra-text-muted)"
                    }`}
                  >
                    {item.active ? "On" : "Off"}
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-(--skyra-text-primary)">
                    {item.label}
                  </p>
                  <p className="truncate text-[10px] font-normal text-(--skyra-text-muted)">
                    {item.hint}
                  </p>
                </div>
              </HudButton>
            );
          })}
        </div>

        <div className="mt-3">
          <StarLimitSliders
            magOffset={starMagOffset}
            brightnessScale={starBrightnessScale}
            onChangeMagOffset={onChangeStarMagOffset}
            onChangeBrightnessScale={onChangeStarBrightnessScale}
          />
        </div>
      </MobileSheet>
    </div>
  );
}
