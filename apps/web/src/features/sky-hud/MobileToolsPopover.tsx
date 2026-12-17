import { HudButton, HudPanel } from "@skyra/ui";
import { Aperture, Camera, CloudSun, Compass, Satellite } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";

export interface MobileToolsPopoverProps {
  readonly open: boolean;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly gridEnabled: boolean;
  readonly atmosphereEnabled: boolean;
  readonly satellitesEnabled: boolean;
  readonly arEnabled: boolean;
  readonly plannerOpen: boolean;
  readonly onToggleGrid: () => void;
  readonly onToggleAtmosphere: () => void;
  readonly onToggleSatellites: () => void;
  readonly onToggleAr: () => void;
  readonly onTogglePlanner: () => void;
  readonly onClose: () => void;
}

export function MobileToolsPopover({
  open,
  triggerRef,
  gridEnabled,
  atmosphereEnabled,
  satellitesEnabled,
  arEnabled,
  plannerOpen,
  onToggleGrid,
  onToggleAtmosphere,
  onToggleSatellites,
  onToggleAr,
  onTogglePlanner,
  onClose
}: MobileToolsPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, open, triggerRef]);

  if (!open) return null;

  const items = [
    { label: "Horizon Grid", active: gridEnabled, icon: Compass, onClick: onToggleGrid },
    { label: "Atmosphere", active: atmosphereEnabled, icon: CloudSun, onClick: onToggleAtmosphere },
    { label: "Satellites", active: satellitesEnabled, icon: Satellite, onClick: onToggleSatellites },
    { label: "Camera AR", active: arEnabled, icon: Camera, onClick: onToggleAr },
    {
      label: "Astro Planner",
      active: plannerOpen,
      icon: Aperture,
      onClick: () => {
        onTogglePlanner();
        onClose();
      }
    }
  ] as const;

  return (
    <div ref={panelRef} className="absolute right-0 bottom-full z-30 mb-2 w-52 md:hidden">
      <HudPanel role="menu" aria-label="Additional sky layers and tools" className="p-1.5">
        <div className="flex flex-col gap-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <HudButton
                key={item.label}
                variant="ghost"
                active={item.active}
                onClick={item.onClick}
                aria-pressed={item.active}
                className="min-h-10 w-full justify-between rounded-(--skyra-radius-item) px-3 py-2 text-xs"
              >
                <span className="flex items-center gap-2.5">
                  <Icon size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    item.active ? "bg-sky-400" : "bg-(--skyra-border-strong)"
                  }`}
                />
              </HudButton>
            );
          })}
        </div>
      </HudPanel>
    </div>
  );
}
