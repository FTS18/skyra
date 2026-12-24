import type { GroundMode } from "@skyra/sky-engine";
import { Camera, CloudSun, Compass, EyeOff, Globe, Layers, Moon, Mountain, Satellite, Sparkles } from "lucide-react";
import type { RefObject } from "react";
import { MobileSheet } from "./MobileSheet.tsx";

export interface MobileToolsPopoverProps {
  readonly open: boolean;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly gridEnabled: boolean;
  readonly atmosphereEnabled: boolean;
  readonly groundMode: GroundMode;
  readonly satellitesEnabled: boolean;
  readonly atlasEnabled?: boolean;
  readonly arEnabled: boolean;
  readonly nightMode: boolean;
  readonly isDaylight: boolean;
  readonly onToggleGrid: () => void;
  readonly onToggleAtmosphere: () => void;
  readonly onCycleGroundMode: () => void;
  readonly onToggleSatellites: () => void;
  readonly onToggleAtlas?: () => void;
  readonly onOpenCosmos?: () => void;
  readonly onToggleAr: () => void;
  readonly onToggleNightMode: () => void;
  readonly onToggleImmersiveHud: () => void;
  readonly onClose: () => void;
}

export function MobileToolsPopover({
  open,
  gridEnabled,
  atmosphereEnabled,
  groundMode,
  satellitesEnabled,
  atlasEnabled = false,
  arEnabled,
  nightMode,
  isDaylight,
  onToggleGrid,
  onToggleAtmosphere,
  onCycleGroundMode,
  onToggleSatellites,
  onToggleAtlas,
  onOpenCosmos,
  onToggleAr,
  onToggleNightMode,
  onToggleImmersiveHud,
  onClose
}: MobileToolsPopoverProps) {
  const groundLabel =
    groundMode === "translucent" ? "Ground Glass" : groundMode === "solid" ? "Ground Solid" : "Ground Off";
  const items = [
    {
      label: "Grid",
      active: gridEnabled,
      icon: Compass,
      onClick: onToggleGrid
    },
    {
      label: "Atmo",
      active: atmosphereEnabled,
      icon: CloudSun,
      onClick: onToggleAtmosphere
    },
    {
      label: groundLabel,
      active: groundMode !== "off",
      icon: Mountain,
      onClick: onCycleGroundMode
    },
    {
      label: "Sats",
      active: satellitesEnabled,
      icon: Satellite,
      onClick: onToggleSatellites
    },
    ...(onToggleAtlas
      ? [
          {
            label: "Atlas",
            active: atlasEnabled,
            icon: Globe,
            onClick: onToggleAtlas
          }
        ]
      : []),
    ...(onOpenCosmos
      ? [
          {
            label: "Cosmos",
            active: false,
            icon: Sparkles,
            onClick: () => {
              onClose();
              onOpenCosmos();
            }
          }
        ]
      : []),
    {
      label: "AR",
      active: arEnabled,
      icon: Camera,
      onClick: onToggleAr
    },
    ...(isDaylight
      ? [
          {
            label: "Night",
            active: nightMode,
            icon: Moon,
            onClick: onToggleNightMode
          }
        ]
      : []),
    {
      label: "Hide HUD",
      active: false,
      icon: EyeOff,
      onClick: () => {
        onToggleImmersiveHud();
        onClose();
      }
    }
  ] as const;

  return (
    <div className="md:hidden">
      <MobileSheet
        open={open}
        title="Quick Controls"
        ariaLabel="Quick sky overlay and view controls"
        icon={<Layers size={15} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />}
        onClose={onClose}
      >
        <div className="grid grid-cols-3 gap-1.5">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                aria-pressed={item.active}
                className={`flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-(--skyra-radius-item) px-2 py-2.5 text-[11px] font-medium transition-colors active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                  item.active
                    ? "bg-sky-400/18 text-(--skyra-accent)"
                    : "bg-(--skyra-surface-hover)/35 text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/70 hover:text-(--skyra-text-primary)"
                }`}
              >
                <Icon size={17} strokeWidth={1.5} aria-hidden="true" />
                <span className="truncate leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </MobileSheet>
    </div>
  );
}
